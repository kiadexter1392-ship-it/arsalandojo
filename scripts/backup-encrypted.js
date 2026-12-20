'use strict';
/*
 * اسکریپت پشتیبان‌گیری اتمیک و رمزشده (AES-256-GCM) از دیتابیس SQLite.
 * اجرا در سرور:
 *   ARSLAN_ENCRYPTION_KEY=<کلید امن ۶۴ کاراکتر هگز> node scripts/backup-encrypted.js
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { encryptBuffer, resolveKey } = require('../shared/crypto-box');

const DATA_DIR = process.env.ARSLAN_DATA_DIR || path.join(__dirname, '..', 'data');
const DB_PATH = process.env.ARSLAN_DB || path.join(DATA_DIR, 'arslan-dojo.db');
const BACKUP_DIR = process.env.ARSLAN_BACKUP_DIR || path.join(DATA_DIR, 'backups');

if (!resolveKey()) {
  console.error('Error: Set ARSLAN_ENCRYPTION_KEY (min 16 chars or 64 hex chars) before running backup.');
  process.exit(1);
}
if (!fs.existsSync(DB_PATH)) {
  console.error('Error: Database file not found at configured path.');
  process.exit(1);
}

fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const tmpDb = path.join(BACKUP_DIR, `.snapshot-${stamp}-${process.pid}.db`);
const outEnc = path.join(BACKUP_DIR, `arslan-dojo-${stamp}.db.enc`);

try {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  db.exec(`VACUUM INTO '${tmpDb.replace(/'/g, "''")}'`);
  db.close();
  const raw = fs.readFileSync(tmpDb);
  const encrypted = encryptBuffer(raw);
  fs.writeFileSync(outEnc, encrypted, { mode: 0o600 });
  console.log(`Encrypted backup saved: ${path.basename(outEnc)} (${encrypted.length} bytes)`);
} finally {
  try { fs.unlinkSync(tmpDb); } catch { /* ignore */ }
}
