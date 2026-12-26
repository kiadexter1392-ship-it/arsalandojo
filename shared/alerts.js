'use strict';
/*
 * ارسال هشدارهای فوری امنیتی به ربات بله (Bale Bot API)
 * فقط زمانی فعال می‌شود که BALE_ALERT_BOT_TOKEN و BALE_ALERT_CHAT_ID
 * در متغیرهای محیطی سرور (مثل Render) تنظیم شده باشند.
 * برای جلوگیری از اسپم در هنگام حملات، هر نوع رویداد تا ۶۰ ثانیه ادغام می‌شود.
 */

const COOLDOWN_MS = 60 * 1000;
const _lastSent = new Map();

const ALERT_EVENTS = new Set([
  'account_locked',
  'login_2fa_failed',
  'reauth_failed',
  'reauth_2fa_failed',
  '2fa_enabled',
  '2fa_disabled',
  'csrf_blocked',
  'backup_failed',
  'admin_user_deleted',
  'sessions_revoked_others',
  'member_deleted'
]);

const EVENT_TITLES_FA = {
  account_locked: 'قفل موقت حساب کاربری',
  login_2fa_failed: 'کد تأیید دومرحله‌ای نادرست',
  reauth_failed: 'تأیید مجدد رمز عبور ناموفق',
  reauth_2fa_failed: 'کد 2FA تأیید مجدد نادرست',
  '2fa_enabled': 'تأیید دومرحله‌ای فعال شد',
  '2fa_disabled': 'تأیید دومرحله‌ای غیرفعال شد',
  csrf_blocked: 'درخواست مشکوک مسدود شد',
  backup_failed: 'خطا در تهیه بکاپ رمزنگاری‌شده',
  admin_user_deleted: 'حذف حساب توسط مدیریت',
  sessions_revoked_others: 'خروج از سایر دستگاه‌ها',
  member_deleted: 'حذف شاگرد توسط مربی',
  login_success: 'ورود مدیر به پنل مدیریت',
  test_alert: 'تست اتصال هشدار امنیتی ارسلان دوجو'
};

function getAlertsStatus() {
  const token = String(process.env.BALE_ALERT_BOT_TOKEN || '').trim();
  const chatId = String(process.env.BALE_ALERT_CHAT_ID || '').trim();
  const configured = token.length >= 10 && chatId.length >= 1;
  return {
    configured,
    provider: 'bale',
    label: configured
      ? 'هشدار فوری امنیتی از طریق ربات بله فعال است'
      : 'برای دریافت هشدار فوری در بله، متغیرهای BALE_ALERT_BOT_TOKEN و BALE_ALERT_CHAT_ID را در تنظیمات سرور قرار دهید.'
  };
}

function shouldAlert(safe) {
  if (!safe || !safe.event) return false;
  if (safe.event === 'login_success' && safe.scope === 'admin') return true;
  return ALERT_EVENTS.has(safe.event);
}

function formatAlertText(safe) {
  const title = EVENT_TITLES_FA[safe.event] || safe.event;
  const lines = [`⚠️ هشدار امنیتی ارسلان دوجو`, `رویداد: ${title}`];
  if (safe.scope) lines.push(`بخش: ${safe.scope}`);
  if (safe.account) lines.push(`حساب: ${safe.account}`);
  if (safe.ip) lines.push(`IP: ${safe.ip}`);
  if (safe.route) lines.push(`مسیر: ${safe.route}`);
  if (safe.count !== undefined && safe.count !== null) lines.push(`تعداد تلاش: ${safe.count}`);
  lines.push(`زمان: ${safe.ts || new Date().toISOString()}`);
  return lines.join('\n');
}

async function sendBaleMessage(text) {
  const token = String(process.env.BALE_ALERT_BOT_TOKEN || '').trim();
  const chatId = String(process.env.BALE_ALERT_CHAT_ID || '').trim();
  if (token.length < 10 || !chatId) {
    return { sent: false, reason: 'not_configured' };
  }
  const url = `https://tapi.bale.ai/bot${encodeURIComponent(token)}/sendMessage`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: String(text).slice(0, 1800) }),
      signal: controller.signal
    });
    if (!res.ok) {
      return { sent: false, reason: 'http_' + res.status };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err && err.name === 'AbortError' ? 'timeout' : 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

function maybeSendSecurityAlert(safe) {
  if (!shouldAlert(safe)) return;
  const status = getAlertsStatus();
  if (!status.configured) return;

  const dedupKey = `${safe.event}:${safe.scope || ''}:${safe.account || safe.ip || ''}`;
  const now = Date.now();
  const prev = _lastSent.get(dedupKey) || 0;
  if (now - prev < COOLDOWN_MS) return;
  if (_lastSent.size > 500) {
    for (const [k, t] of _lastSent) {
      if (now - t >= COOLDOWN_MS) _lastSent.delete(k);
    }
  }
  _lastSent.set(dedupKey, now);

  sendBaleMessage(formatAlertText(safe)).catch(() => { /* never crash app */ });
}

async function sendTestAlert(actorName = 'مدیر') {
  const status = getAlertsStatus();
  if (!status.configured) {
    return { ok: false, error: status.label };
  }
  const text = formatAlertText({
    event: 'test_alert',
    scope: 'admin',
    account: actorName,
    ts: new Date().toISOString()
  });
  const res = await sendBaleMessage(text);
  if (!res.sent) {
    return { ok: false, error: `ارسال پیام تست به بله انجام نشد (${res.reason})` };
  }
  return { ok: true };
}

module.exports = {
  getAlertsStatus,
  shouldAlert,
  formatAlertText,
  maybeSendSecurityAlert,
  sendTestAlert
};
