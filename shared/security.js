'use strict';
/*
 * ابزارهای امنیت مرکزی:
 * - قفل موقت حساب پس از تلاش‌های ناموفق متوالی (ذخیره‌سازی پایدار در SQLite با fallback حافظه)
 * - بررسی قدرت رمز عبور جدید و جلوگیری از رمزهای بسیار رایج/ساده
 * - لاگ ساختاریافتهٔ رویدادهای امنیتی (بدون ثبت رمز، توکن، کوکی یا دادهٔ حساس)
 * - اعتبارسنجی امن مسیر ریدایرکت و نشانی‌های HTTPS
 */

const crypto = require('node:crypto');

const MAX_LOCKOUT_ENTRIES = 10000;
const _failedLogins = new Map();
let _lockoutStore = null;

function setLockoutStore(store) {
  if (store && typeof store.get === 'function' && typeof store.set === 'function' && typeof store.del === 'function') {
    _lockoutStore = store;
  } else {
    _lockoutStore = null;
  }
}

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '87654321', '987654321',
  '00000000', '11111111', '22222222', '33333333', '44444444',
  '55555555', '66666666', '77777777', '88888888', '99999999',
  'password', 'password1', 'password12', 'password123', 'pass1234',
  'qwerty12', 'qwerty123', 'qwertyui', 'asdfghjk', 'zxcvbnm1',
  'admin123', 'admin1234', 'root1234', 'letmein1', 'welcome1',
  'abc12345', 'abcdef12', 'abcdefgh', 'iloveyou', '1q2w3e4r',
  'arsalan1', 'arsalan12', 'arsalan123', 'karate12', 'karate123',
  'dojo1234', 'dojo12345', 'iran1234', 'iran12345', 'tehran123'
]);

function isSequentialRun(str) {
  const s = str.toLowerCase();
  const asc = '0123456789abcdefghijklmnopqrstuvwxyz';
  const desc = 'zyxwvutsrqponmlkjihgfedcba9876543210';
  return asc.includes(s) || desc.includes(s);
}

function validateNewPassword(password, { username = '' } = {}) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 512) {
    return 'رمز عبور باید بین ۸ تا ۵۱۲ کاراکتر باشد';
  }
  const lower = password.trim().toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    return 'این رمز عبور بسیار ساده و رایج است؛ رمز قوی‌تری انتخاب کنید';
  }
  if (/^(.)\1+$/.test(password)) {
    return 'رمز عبور نباید فقط از تکرار یک کاراکتر ساخته شده باشد';
  }
  if (password.length <= 12 && isSequentialRun(password)) {
    return 'رمز عبور نباید یک ترتیب ساده از اعداد یا حروف باشد';
  }
  const uname = String(username || '').trim().toLowerCase();
  if (uname.length >= 4 && (lower === uname || lower.includes(uname))) {
    return 'رمز عبور نباید شامل نام کاربری باشد';
  }
  return null;
}

function maskIdentifier(raw) {
  const s = String(raw || '').trim().toLowerCase().slice(0, 64);
  if (!s) return 'unknown';
  if (s.length <= 2) return '**';
  return s.slice(0, 2) + '***' + (s.length > 4 ? s.slice(-1) : '');
}

let _securityEventSink = null;
let _alertSink = null;

function setSecurityEventSink(fn) {
  _securityEventSink = typeof fn === 'function' ? fn : null;
}

function setSecurityAlertSink(fn) {
  _alertSink = typeof fn === 'function' ? fn : null;
}

function logSecurityEvent(event, details = {}) {
  const safe = {
    ts: new Date().toISOString(),
    level: 'security',
    event: String(event || 'unknown').slice(0, 64)
  };
  const allowed = ['ip', 'scope', 'status', 'reason', 'userId', 'route', 'method', 'count'];
  for (const k of allowed) {
    if (details[k] !== undefined && details[k] !== null) {
      safe[k] = typeof details[k] === 'number' ? details[k] : String(details[k]).slice(0, 160);
    }
  }
  if (details.username !== undefined) safe.account = maskIdentifier(details.username);
  if (_securityEventSink) {
    try { _securityEventSink(safe); } catch { /* never block request flow */ }
  }
  if (_alertSink) {
    try { _alertSink(safe); } catch { /* never block request flow */ }
  }
  if (process.env.DOJO_QUIET_SECURITY_LOG !== '1') {
    console.warn('[SECURITY]', JSON.stringify(safe));
  }
}

function lockoutKey(scope, username) {
  const cleanUser = String(username || '').trim().toLowerCase().slice(0, 64);
  return `${scope}:${crypto.createHash('sha256').update(cleanUser).digest('hex').slice(0, 24)}`;
}

function pruneLockouts(now = Date.now()) {
  for (const [k, v] of _failedLogins) {
    if (now > v.resetAt && now > v.lockedUntil) _failedLogins.delete(k);
  }
  if (_failedLogins.size >= MAX_LOCKOUT_ENTRIES) {
    const drop = Math.ceil(MAX_LOCKOUT_ENTRIES * 0.2);
    let n = 0;
    for (const k of _failedLogins.keys()) {
      _failedLogins.delete(k);
      n += 1;
      if (n >= drop) break;
    }
  }
}

setInterval(() => pruneLockouts(Date.now()), 120000).unref();

function readLockEntry(key) {
  if (_lockoutStore) {
    try { return _lockoutStore.get(key) || null; } catch { /* fall back to memory */ }
  }
  return _failedLogins.get(key) || null;
}

function writeLockEntry(key, entry) {
  if (_lockoutStore) {
    try { _lockoutStore.set(key, entry.count, entry.resetAt, entry.lockedUntil); return; } catch { /* fall back */ }
  }
  if (_failedLogins.size >= MAX_LOCKOUT_ENTRIES) pruneLockouts(Date.now());
  _failedLogins.set(key, entry);
}

function deleteLockEntry(key) {
  if (_lockoutStore) {
    try { _lockoutStore.del(key); } catch { /* ignore */ }
  }
  _failedLogins.delete(key);
}

function isAccountLocked(scope, username) {
  if (!username) return { locked: false, retryAfterSec: 0 };
  const key = lockoutKey(scope, username);
  const entry = readLockEntry(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  const now = Date.now();
  if (Number(entry.lockedUntil) > now) {
    return { locked: true, retryAfterSec: Math.ceil((Number(entry.lockedUntil) - now) / 1000) };
  }
  if (now > Number(entry.resetAt)) {
    deleteLockEntry(key);
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordFailedLogin(scope, username, { maxAttempts = 8, windowMs = 15 * 60 * 1000, lockMs = 15 * 60 * 1000, ip = 'unknown' } = {}) {
  if (!username) return { locked: false, count: 0 };
  const now = Date.now();
  const key = lockoutKey(scope, username);
  let entry = readLockEntry(key);
  if (!entry || (now > Number(entry.resetAt) && now > Number(entry.lockedUntil))) {
    entry = { count: 0, resetAt: now + windowMs, lockedUntil: 0 };
  } else {
    entry = { count: Number(entry.count) || 0, resetAt: Number(entry.resetAt) || now + windowMs, lockedUntil: Number(entry.lockedUntil) || 0 };
  }
  entry.count += 1;
  let locked = false;
  if (entry.count >= maxAttempts) {
    entry.lockedUntil = now + lockMs;
    locked = true;
    logSecurityEvent('account_locked', { scope, username, ip, count: entry.count });
  } else if (entry.count >= 4) {
    logSecurityEvent('login_failed_repeated', { scope, username, ip, count: entry.count });
  }
  writeLockEntry(key, entry);
  return { locked, count: entry.count };
}

function clearFailedLogins(scope, username) {
  if (!username) return;
  deleteLockEntry(lockoutKey(scope, username));
}

function isSafeRedirectPath(target) {
  if (typeof target !== 'string') return false;
  const cleaned = target.replace(/[\r\n\t]/g, '').trim();
  if (!cleaned || cleaned.startsWith('//') || cleaned.includes('\\')) return false;
  return cleaned.startsWith('/') || cleaned.startsWith('./');
}

function isSafeExternalHttpsUrl(raw, allowedHosts = null) {
  try {
    const parsed = new URL(String(raw || ''));
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    if (Array.isArray(allowedHosts) && allowedHosts.length && !allowedHosts.includes(parsed.hostname.toLowerCase())) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * بررسی فیلد تله (Honeypot) برای شناسایی ربات‌های خودکار.
 * اگر فیلد مخفی «tale» پر شده باشد، ارسال فرم مسدود می‌شود.
 */
function isBotTrapTriggered(body) {
  if (!body || typeof body !== 'object') return false;
  const val = body.tale;
  if (val === undefined || val === null) return false;
  return String(val).trim().length > 0;
}

module.exports = {
  logSecurityEvent,
  setSecurityEventSink,
  setSecurityAlertSink,
  setLockoutStore,
  validateNewPassword,
  maskIdentifier,
  isAccountLocked,
  recordFailedLogin,
  clearFailedLogins,
  isSafeRedirectPath,
  isSafeExternalHttpsUrl,
  isBotTrapTriggered
};
