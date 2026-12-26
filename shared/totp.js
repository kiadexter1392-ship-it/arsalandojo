'use strict';
/*
 * تأیید دومرحله‌ای استاندارد TOTP (RFC 6238) بدون وابستگی خارجی:
 * - سازگار با Google Authenticator، Microsoft Authenticator، Authy و مشابه آن
 * - کدهای ۶ رقمی با بازه ۳۰ ثانیه و تلرانس ±۱ گام زمانی
 * - کدهای بازیابی یک‌بارمصرف هش‌شده با SHA-256
 * - رمزنگاری راز TOTP در دیتابیس با AES-256-GCM
 */

const crypto = require('node:crypto');
const cryptoBox = require('./crypto-box');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CHALLENGE_ATTEMPTS = 5;

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i += 1) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(raw) {
  const clean = String(raw || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateSecret(byteLength = 20) {
  return base32Encode(crypto.randomBytes(byteLength));
}

function formatSecretGrouped(secret) {
  return String(secret || '').replace(/(.{4})/g, '$1 ').trim();
}

function hotp(secretBase32, counter, digits = 6) {
  const key = base32Decode(secretBase32);
  const buf = Buffer.alloc(8);
  let c = BigInt(counter);
  for (let i = 7; i >= 0; i -= 1) {
    buf[i] = Number(c & 0xffn);
    c >>= 8n;
  }
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = (
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)
  ) % (10 ** digits);
  return String(code).padStart(digits, '0');
}

function totpCode(secretBase32, timestampMs = Date.now(), stepSec = 30, digits = 6) {
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  return hotp(secretBase32, counter, digits);
}

function safeEqualStr(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function matchTotpStep(secretBase32, inputCode, { window = 1, stepSec = 30, digits = 6, timestampMs = Date.now() } = {}) {
  const normalized = String(inputCode || '').replace(/[\s\-]/g, '').trim();
  if (!/^\d{6}$/.test(normalized)) return null;
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  let matchedStep = null;
  for (let offset = -window; offset <= window; offset += 1) {
    const step = counter + offset;
    const candidate = hotp(secretBase32, step, digits);
    if (safeEqualStr(candidate, normalized)) matchedStep = step;
  }
  return matchedStep;
}

function verifyTotp(secretBase32, inputCode, options = {}) {
  return matchTotpStep(secretBase32, inputCode, options) !== null;
}

function buildOtpAuthUri({ secret, accountName, issuer = 'Arslan Dojo' }) {
  const cleanIssuer = String(issuer || 'Arslan Dojo').trim();
  const cleanAccount = String(accountName || 'user').trim();
  const label = encodeURIComponent(`${cleanIssuer}:${cleanAccount}`);
  const params = new URLSearchParams({
    secret: String(secret || ''),
    issuer: cleanIssuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30'
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function hashRecoveryCode(code) {
  const norm = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update('dojo-recovery-v1:' + norm, 'utf8').digest('hex');
}

function generateRecoveryCodes(count = 8) {
  const codes = [];
  const hashes = [];
  for (let i = 0; i < count; i += 1) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    codes.push(formatted);
    hashes.push(hashRecoveryCode(formatted));
  }
  return { codes, hashes };
}

function resolveDbEncryptionKey(db) {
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

function encryptSecret(db, plainSecret) {
  return cryptoBox.encryptText(plainSecret, resolveDbEncryptionKey(db));
}

function decryptSecret(db, encSecret) {
  return cryptoBox.decryptText(encSecret, resolveDbEncryptionKey(db));
}

function getStatus(db, userId) {
  const row = db.get('SELECT enabled, recovery_hashes, updated_at FROM user_totp WHERE user_id = ?', Number(userId));
  if (!row) return { enabled: false, pending: false, recoveryRemaining: 0, updatedAt: null };
  let recoveryCount = 0;
  try {
    const arr = JSON.parse(row.recovery_hashes || '[]');
    if (Array.isArray(arr)) recoveryCount = arr.length;
  } catch { recoveryCount = 0; }
  return {
    enabled: Boolean(row.enabled),
    pending: !row.enabled,
    recoveryRemaining: row.enabled ? recoveryCount : 0,
    updatedAt: row.updated_at || null
  };
}

function isEnabled(db, userId) {
  const row = db.get('SELECT enabled FROM user_totp WHERE user_id = ?', Number(userId));
  return Boolean(row && row.enabled);
}

function beginSetup(db, userId, accountName, issuer = 'Arslan Dojo') {
  const existing = db.get('SELECT enabled FROM user_totp WHERE user_id = ?', Number(userId));
  if (existing && existing.enabled) {
    throw Object.assign(new Error('تأیید دومرحله‌ای از قبل فعال است'), { status: 409 });
  }
  const secret = generateSecret(20);
  const enc = encryptSecret(db, secret);
  const ts = db.now();
  db.run(
    `INSERT INTO user_totp (user_id, secret_enc, enabled, recovery_hashes, created_at, updated_at)
     VALUES (?, ?, 0, '[]', ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET secret_enc = excluded.secret_enc, enabled = 0, recovery_hashes = '[]', updated_at = excluded.updated_at`,
    Number(userId), enc, ts, ts
  );
  return {
    secret,
    secretFormatted: formatSecretGrouped(secret),
    otpauthUrl: buildOtpAuthUri({ secret, accountName, issuer })
  };
}

function enableWithCode(db, userId, code) {
  const row = db.get('SELECT secret_enc, enabled FROM user_totp WHERE user_id = ?', Number(userId));
  if (!row || !row.secret_enc) {
    throw Object.assign(new Error('ابتدا راه‌اندازی تأیید دومرحله‌ای را شروع کنید'), { status: 400 });
  }
  if (row.enabled) {
    throw Object.assign(new Error('تأیید دومرحله‌ای از قبل فعال است'), { status: 409 });
  }
  const secret = decryptSecret(db, row.secret_enc);
  const matchedStep = matchTotpStep(secret, code);
  if (matchedStep === null) {
    throw Object.assign(new Error('کد ۶ رقمی نادرست است یا زمان گوشی تنظیم نیست'), { status: 400 });
  }
  const { codes, hashes } = generateRecoveryCodes(8);
  db.run(
    'UPDATE user_totp SET enabled = 1, recovery_hashes = ?, last_used_step = ?, updated_at = ? WHERE user_id = ?',
    JSON.stringify(hashes), matchedStep, db.now(), Number(userId)
  );
  return { recoveryCodes: codes };
}

function verifyCodeOrRecovery(db, userId, inputCode) {
  const row = db.get('SELECT secret_enc, enabled, recovery_hashes, last_used_step FROM user_totp WHERE user_id = ?', Number(userId));
  if (!row || !row.enabled || !row.secret_enc) return { ok: false, usedRecovery: false };
  const secret = decryptSecret(db, row.secret_enc);
  const matchedStep = matchTotpStep(secret, inputCode);
  if (matchedStep !== null) {
    const lastUsed = row.last_used_step === null || row.last_used_step === undefined ? -1 : Number(row.last_used_step);
    if (matchedStep <= lastUsed) {
      return { ok: false, usedRecovery: false, replayed: true };
    }
    const info = db.run(
      'UPDATE user_totp SET last_used_step = ?, updated_at = ? WHERE user_id = ? AND (last_used_step IS NULL OR last_used_step < ?)',
      matchedStep, db.now(), Number(userId), matchedStep
    );
    if (Number(info && info.changes) !== 1) {
      return { ok: false, usedRecovery: false, replayed: true };
    }
    return { ok: true, usedRecovery: false };
  }
  // Check single-use recovery codes
  const norm = String(inputCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (norm.length >= 6) {
    const candidateHash = hashRecoveryCode(norm);
    let hashes = [];
    try { hashes = JSON.parse(row.recovery_hashes || '[]'); } catch { hashes = []; }
    if (Array.isArray(hashes)) {
      const idx = hashes.findIndex((h) => safeEqualStr(h, candidateHash));
      if (idx >= 0) {
        hashes.splice(idx, 1);
        db.run(
          'UPDATE user_totp SET recovery_hashes = ?, updated_at = ? WHERE user_id = ?',
          JSON.stringify(hashes), db.now(), Number(userId)
        );
        return { ok: true, usedRecovery: true, remainingRecovery: hashes.length };
      }
    }
  }
  return { ok: false, usedRecovery: false };
}

function disable(db, userId, code) {
  const row = db.get('SELECT enabled FROM user_totp WHERE user_id = ?', Number(userId));
  if (!row || !row.enabled) return { ok: true, alreadyDisabled: true };
  const res = verifyCodeOrRecovery(db, userId, code);
  if (!res.ok) {
    throw Object.assign(new Error('کد تأیید دومرحله‌ای یا کد بازیابی نامعتبر است'), { status: 400 });
  }
  db.run('DELETE FROM user_totp WHERE user_id = ?', Number(userId));
  return { ok: true };
}

function pruneChallenges(db) {
  try {
    db.run('DELETE FROM totp_challenges WHERE expires_at < ?', Date.now());
  } catch { /* ignore */ }
}

function createChallenge(db, userId, scope) {
  pruneChallenges(db);
  const token = crypto.randomBytes(24).toString('base64url');
  const expiresAt = Date.now() + CHALLENGE_TTL_MS;
  db.run(
    'INSERT INTO totp_challenges (token, user_id, scope, attempts, expires_at, created_at) VALUES (?, ?, ?, 0, ?, ?)',
    token, Number(userId), String(scope || 'coach'), expiresAt, db.now()
  );
  return token;
}

function verifyChallenge(db, token, scope, code) {
  pruneChallenges(db);
  const cleanToken = String(token || '').trim();
  if (!cleanToken || cleanToken.length > 128) {
    return { ok: false, error: 'نشست تأیید دومرحله‌ای نامعتبر یا منقضی است' };
  }
  const row = db.get(
    'SELECT * FROM totp_challenges WHERE token = ? AND scope = ?',
    cleanToken, String(scope || 'coach')
  );
  if (!row) {
    return { ok: false, error: 'نشست تأیید دومرحله‌ای نامعتبر یا منقضی است' };
  }
  if (Date.now() > Number(row.expires_at)) {
    db.run('DELETE FROM totp_challenges WHERE token = ?', cleanToken);
    return { ok: false, error: 'زمان تأیید دومرحله‌ای تمام شد؛ دوباره وارد شوید' };
  }
  if (Number(row.attempts) >= MAX_CHALLENGE_ATTEMPTS) {
    db.run('DELETE FROM totp_challenges WHERE token = ?', cleanToken);
    return { ok: false, error: 'تعداد تلاش ناموفق بیش از حد مجاز بود؛ دوباره وارد شوید' };
  }
  const res = verifyCodeOrRecovery(db, row.user_id, code);
  if (!res.ok) {
    const nextAttempts = Number(row.attempts) + 1;
    if (nextAttempts >= MAX_CHALLENGE_ATTEMPTS) {
      db.run('DELETE FROM totp_challenges WHERE token = ?', cleanToken);
      return { ok: false, error: 'تعداد تلاش ناموفق بیش از حد مجاز بود؛ دوباره وارد شوید' };
    }
    db.run('UPDATE totp_challenges SET attempts = ? WHERE token = ?', nextAttempts, cleanToken);
    if (res.replayed) {
      return { ok: false, error: 'این کد قبلاً استفاده شده است؛ منتظر کد ۶ رقمی بعدی بمانید' };
    }
    return { ok: false, error: 'کد تأیید دومرحله‌ای نادرست است' };
  }
  db.run('DELETE FROM totp_challenges WHERE token = ?', cleanToken);
  return { ok: true, userId: row.user_id, usedRecovery: res.usedRecovery, remainingRecovery: res.remainingRecovery };
}

module.exports = {
  base32Encode,
  base32Decode,
  generateSecret,
  formatSecretGrouped,
  totpCode,
  verifyTotp,
  buildOtpAuthUri,
  generateRecoveryCodes,
  getStatus,
  isEnabled,
  beginSetup,
  enableWithCode,
  verifyCodeOrRecovery,
  disable,
  createChallenge,
  verifyChallenge
};
