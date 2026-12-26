'use strict';
/*
 * ابزارهای امنیت مرکزی:
 * - قفل موقت حساب پس از تلاش‌های ناموفق متوالی (مستقل از IP، با حافظهٔ محدود)
 * - لاگ ساختاریافتهٔ رویدادهای امنیتی (بدون ثبت رمز، توکن، کوکی یا دادهٔ حساس)
 * - اعتبارسنجی امن مسیر ریدایرکت و نشانی‌های HTTPS
 */

const crypto = require('node:crypto');

const MAX_LOCKOUT_ENTRIES = 10000;
const _failedLogins = new Map();

function maskIdentifier(raw) {
  const s = String(raw || '').trim().toLowerCase().slice(0, 64);
  if (!s) return 'unknown';
  if (s.length <= 2) return '**';
  return s.slice(0, 2) + '***' + (s.length > 4 ? s.slice(-1) : '');
}

let _securityEventSink = null;

function setSecurityEventSink(fn) {
  _securityEventSink = typeof fn === 'function' ? fn : null;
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

function isAccountLocked(scope, username) {
  if (!username) return { locked: false, retryAfterSec: 0 };
  const key = lockoutKey(scope, username);
  const entry = _failedLogins.get(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (now > entry.resetAt) {
    _failedLogins.delete(key);
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordFailedLogin(scope, username, { maxAttempts = 8, windowMs = 15 * 60 * 1000, lockMs = 15 * 60 * 1000, ip = 'unknown' } = {}) {
  if (!username) return { locked: false, count: 0 };
  const now = Date.now();
  if (_failedLogins.size >= MAX_LOCKOUT_ENTRIES) pruneLockouts(now);
  const key = lockoutKey(scope, username);
  let entry = _failedLogins.get(key);
  if (!entry || (now > entry.resetAt && now > entry.lockedUntil)) {
    entry = { count: 0, resetAt: now + windowMs, lockedUntil: 0 };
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
  _failedLogins.set(key, entry);
  return { locked, count: entry.count };
}

function clearFailedLogins(scope, username) {
  if (!username) return;
  _failedLogins.delete(lockoutKey(scope, username));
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
  maskIdentifier,
  isAccountLocked,
  recordFailedLogin,
  clearFailedLogins,
  isSafeRedirectPath,
  isSafeExternalHttpsUrl,
  isBotTrapTriggered
};
