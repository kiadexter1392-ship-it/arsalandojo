'use strict';
/*
 * پشتیبان‌گیری خودکار و رمزنگاری‌شده از دیتابیس SQLite (AES-256-GCM):
 * - استفاده از VACUUM INTO برای گرفتن اسنپ‌شات یکدست حتی در حالت WAL
 * - رمزنگاری فوری با crypto-box و حذف کامل فایل موقت متنی
 * - نگهداری چرخشی ۱۴ بکاپ آخر و جلوگیری از پیمایش مسیر (Path Traversal)
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cryptoBox = require('./crypto-box');
const { logSecurityEvent } = require('./security');

const BACKUP_FILE_RE = /^backup-\d{4}-\d{2}-\d{2}-\d{6}-[a-f0-9]{6}\.db\.enc$/;
const MAX_BACKUPS = 14;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function getKeyStatus() {
  const envKey = String(process.env.ARSLAN_ENCRYPTION_KEY || '').trim();
  if (envKey.length >= 16) {
    return { separate: true, source: 'env', label: 'کلید اختصاصی از متغیر محیطی فعال است' };
  }
  const altEnv = String(process.env.ARSLAN_STORAGE_SECRET || process.env.ARSLAN_INTERNAL_PROXY_TOKEN || '').trim();
  if (altEnv.length >= 16) {
    return { separate: true, source: 'env_secondary', label: 'کلید از متغیر محیطی جانبی خوانده می‌شود (پیشنهاد: ARSLAN_ENCRYPTION_KEY اختصاصی)' };
  }
  return {
    separate: false,
    source: 'db_fallback',
    label: 'هشدار: کلید فعلی کنار دیتابیس نگهداری می‌شود. ARSLAN_ENCRYPTION_KEY را در تنظیمات Render تعریف کنید.'
  };
}

function resolveBackupEncryptionKey(db) {
  const envKey = String(
    process.env.ARSLAN_ENCRYPTION_KEY ||
    process.env.ARSLAN_STORAGE_SECRET ||
    process.env.ARSLAN_INTERNAL_PROXY_TOKEN ||
    ''
  ).trim();
  if (envKey.length >= 16) return envKey;
  let row = db.get("SELECT value FROM security_config WHERE key = 'totp_master_key'");
  if (!row || !row.value || row.value.length < 32) {
    const generated = crypto.randomBytes(32).toString('hex');
    db.run(
      "INSERT OR REPLACE INTO security_config (key, value, updated_at) VALUES ('totp_master_key', ?, ?)",
      generated, db.now()
    );
    row = { value: generated };
  }
  return row.value;
}

function backupDirFor(db) {
  const dir = path.join(db.DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function stampForFile(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

function pruneOldBackups(dir) {
  const items = fs.readdirSync(dir)
    .filter((name) => BACKUP_FILE_RE.test(name))
    .map((name) => {
      const full = path.join(dir, name);
      try { return { name, full, mtime: fs.statSync(full).mtimeMs }; } catch { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => b.mtime - a.mtime);

  for (const old of items.slice(MAX_BACKUPS)) {
    try { fs.unlinkSync(old.full); } catch { /* ignore */ }
  }
}

function createEncryptedBackup(db, { reason = 'manual', actorUserId = null, ip = 'system' } = {}) {
  const dir = backupDirFor(db);
  const stamp = stampForFile();
  const suffix = crypto.randomBytes(3).toString('hex');
  const tmpPlain = path.join(dir, `.tmp-${stamp}-${suffix}-${process.pid}.db`);
  const encName = `backup-${stamp}-${suffix}.db.enc`;
  const encPath = path.join(dir, encName);

  try {
    db.execWithRetry("VACUUM INTO '" + tmpPlain.replace(/'/g, "''") + "'");
    const raw = fs.readFileSync(tmpPlain);
    const key = resolveBackupEncryptionKey(db);
    const encrypted = cryptoBox.encryptBuffer(raw, key);
    const tmpEnc = encPath + '.tmp';
    fs.writeFileSync(tmpEnc, encrypted, { mode: 0o600 });
    fs.renameSync(tmpEnc, encPath);
    fs.chmodSync(encPath, 0o600);
    pruneOldBackups(dir);
    const st = fs.statSync(encPath);
    logSecurityEvent('backup_created', {
      scope: reason === 'auto' ? 'system' : 'admin',
      userId: actorUserId,
      ip,
      reason,
      status: 200
    });
    return {
      name: encName,
      sizeBytes: st.size,
      createdAt: st.mtime.toISOString(),
      reason
    };
  } finally {
    try { if (fs.existsSync(tmpPlain)) fs.unlinkSync(tmpPlain); } catch { /* ignore */ }
    try { if (fs.existsSync(encPath + '.tmp')) fs.unlinkSync(encPath + '.tmp'); } catch { /* ignore */ }
  }
}

function listEncryptedBackups(db) {
  const dir = backupDirFor(db);
  return fs.readdirSync(dir)
    .filter((name) => BACKUP_FILE_RE.test(name))
    .map((name) => {
      const full = path.join(dir, name);
      try {
        const st = fs.statSync(full);
        return {
          name,
          sizeBytes: st.size,
          createdAt: st.mtime.toISOString()
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

function resolveBackupPath(db, fileName) {
  const clean = String(fileName || '').trim();
  if (!BACKUP_FILE_RE.test(clean)) return null;
  const dir = path.resolve(backupDirFor(db));
  const full = path.resolve(dir, clean);
  if (!full.startsWith(dir + path.sep)) return null;
  if (!fs.existsSync(full)) return null;
  return { name: clean, path: full };
}

function decryptBackupBuffer(db, fileName) {
  const resolved = resolveBackupPath(db, fileName);
  if (!resolved) return null;
  const enc = fs.readFileSync(resolved.path);
  return cryptoBox.decryptBuffer(enc, resolveBackupEncryptionKey(db));
}

function startDailyBackupScheduler(db) {
  if (process.env.DOJO_DISABLE_AUTO_BACKUP === '1' || process.env.DOJO_TEST_FIXTURES === '1') {
    return null;
  }
  const runIfDue = () => {
    try {
      const list = listEncryptedBackups(db);
      const latestMs = list.length ? Date.parse(list[0].createdAt) : 0;
      if (!latestMs || Date.now() - latestMs >= ONE_DAY_MS) {
        createEncryptedBackup(db, { reason: 'auto' });
      }
    } catch (err) {
      console.error('[backup] خطا در تهیه بکاپ خودکار:', err && err.message ? err.message : err);
    }
  };
  const initial = setTimeout(runIfDue, 15000);
  if (initial.unref) initial.unref();
  const interval = setInterval(runIfDue, ONE_DAY_MS);
  if (interval.unref) interval.unref();
  return () => {
    clearTimeout(initial);
    clearInterval(interval);
  };
}

module.exports = {
  BACKUP_FILE_RE,
  MAX_BACKUPS,
  getKeyStatus,
  createEncryptedBackup,
  listEncryptedBackups,
  resolveBackupPath,
  decryptBackupBuffer,
  startDailyBackupScheduler
};
