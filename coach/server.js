'use strict';
/*
 * سایت شماره ۱ — پنل مربی «باشگاه آنلاین ارسلان دوجو»
 * پورت پیش‌فرض: ۴۱۷۴
 */

const path = require('node:path');
const { readPorts } = require('../shared/ports');
const { proxy } = require('../shared/proxy');
const { createServer, rateLimit, setRateLimitStore, sanitize, getClientIp, parseId } = require('../shared/server');
const db = require('../shared/db');
setRateLimitStore(db.consumeRateLimit);
const totp = require('../shared/totp');
const authSession = require('../shared/auth-session');
const { seedIfEmpty } = require('../shared/seed');
const academy = require('../shared/academy');
const { JALALI_MONTHS, todayJalali, formatJalali, formatJalaliShort, parseAnyToIso, faNum, enNum } = require('../shared/jalali');
const { isAccountLocked, recordFailedLogin, clearFailedLogins, logSecurityEvent, setSecurityEventSink, setSecurityAlertSink, setLockoutStore, validateNewPassword, isBotTrapTriggered } = require('../shared/security');
const alerts = require('../shared/alerts');
const backup = require('../shared/backup');
setSecurityEventSink(db.recordSecurityEvent);
setSecurityAlertSink(alerts.maybeSendSecurityAlert);
setLockoutStore({ get: db.getLockout, set: db.setLockout, del: db.clearLockout });

function todayISODate() {
  return new Date().toISOString().slice(0, 10);
}

function isValidIsoDate(d) {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const ms = Date.parse(d + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === d;
}

function csvRow(cells) {
  return cells.map((c) => {
    let s = String(c === null || c === undefined ? '' : c);
    if (/^[\s\uFEFF]*[=+\-@]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  }).join(',');
}

const { coach: PORT, member: MEMBER_PORT } = readPorts();
const SITE = 'coach';
const memberUrl = (process.env.MEMBERS_SITE_URL || '').trim();
const MEMBERS_SITE_URL = ['', 'null', 'undefined'].includes(memberUrl) ? null : memberUrl;
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_PUBLIC = path.join(__dirname, '..', 'shared', 'public');

seedIfEmpty();
academy.ensureBootstrapAdmin();

const app = createServer({
  name: 'coach-site',
  cookieName: 'arslan_coach_session',
  publicDirs: [PUBLIC_DIR, SHARED_PUBLIC],
  onRequest(req, res) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return false; }
    if (url.pathname === '/member') {
      res.writeHead(302, { Location: '/member/' + url.search });
      res.end();
      return true;
    }
    if (url.pathname.startsWith('/member/')) {
      req.url = '/' + req.url.slice('/member'.length).replace(/^\/+/, '');
      proxy(MEMBER_PORT, { prefix: '/member' })(req, res);
      return true;
    }
    // Keep previously saved /coach links working on the dedicated coach domain.
    if (url.pathname === '/coach' || url.pathname.startsWith('/coach/')) {
      const target = '/' + url.pathname.slice('/coach'.length).replace(/^\/+/, '');
      res.writeHead(307, { Location: target + url.search });
      res.end();
      return true;
    }
    return false;
  }
});

/* -------------------------------- ابزارها -------------------------------- */

function coach(ctx) {
  return authSession.restore(ctx, app.cookieName, SITE, u => u.role === 'coach' && !db.get('SELECT user_id FROM academy_admins WHERE user_id=?',u.id));
}

function needCoach(ctx) {
  const u = coach(ctx);
  if (!u) {
    ctx.json({ ok: false, error: 'ابتدا وارد پنل مربی شوید' }, 401);
    return null;
  }
  return u;
}

function coachDisc(u) {
  return String(u?.discipline || u?.style || '').trim();
}

function memberMatchesCoach(u, m) {
  if (!m || m.role !== 'member') return false;
  const disc = coachDisc(u);
  if (!disc) return true;
  return String(m.discipline || m.style || '').trim() === disc;
}

function filterMembersForCoach(u, members) {
  const disc = coachDisc(u);
  if (!disc) return members;
  return members.filter((m) => String(m.discipline || m.style || '').trim() === disc);
}

function bad(ctx, msg, status = 400) {
  ctx.json({ ok: false, error: msg }, status);
  return null;
}

function numOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw Object.assign(new Error('مقدار عددی معتبر نیست'),{status:400});
  return n;
}

function clampScore(v) {
  const n = numOrNull(v);
  if (n === null) return null;
  if (n < 0 || n > 100) throw Object.assign(new Error('نمره باید بین صفر و صد باشد'), { status: 400 });
  return n;
}

function parseYearParam(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1200 || n > 2200) return null;
  return n;
}

function pickMemberFields(b) {
  const patch = {};
  if (b.full_name !== undefined) patch.full_name = sanitize(String(b.full_name || ''), 120);
  if (b.phone !== undefined) {
    const ph = String(b.phone || '').trim();
    if (ph && !/^[+0-9\s-]{7,20}$/.test(ph)) {
      throw Object.assign(new Error('شماره موبایل معتبر نیست'), { status: 400 });
    }
    patch.phone = ph || null;
  }
  if (b.gender !== undefined) patch.gender = b.gender === null ? null : sanitize(String(b.gender), 20);
  if (b.birth_date !== undefined) patch.birth_date = b.birth_date === null ? null : sanitize(String(b.birth_date), 20);
  if (b.blood_group !== undefined) patch.blood_group = b.blood_group === null ? null : sanitize(String(b.blood_group), 10);
  for (const [k, min, max] of [['age', 1, 120], ['weight_kg', 10, 400], ['height_cm', 40, 260]]) {
    if (b[k] !== undefined) {
      if (b[k] === '' || b[k] === null) {
        patch[k] = null;
      } else {
        const n = Number(b[k]);
        if (!Number.isFinite(n) || n < min || n > max) {
          throw Object.assign(new Error('مقدار عددی مشخصات بدنی معتبر نیست'), { status: 400 });
        }
        patch[k] = n;
      }
    }
  }
  if (b.belt !== undefined) patch.belt = b.belt === null ? null : sanitize(String(b.belt), 40);
  if (b.discipline !== undefined) patch.discipline = b.discipline === null ? null : sanitize(String(b.discipline), 60);
  if (b.style !== undefined) patch.style = b.style === null ? null : sanitize(String(b.style), 60);
  if (b.experience !== undefined) patch.experience = b.experience === null ? null : sanitize(String(b.experience), 160);
  if (b.notes !== undefined) patch.notes = b.notes === null ? null : sanitize(String(b.notes), 1000);
  if (b.active !== undefined) patch.active = Boolean(b.active);
  if (b.email !== undefined) patch.email = b.email;
  if (b.avatar_color !== undefined) {
    if (b.avatar_color === null || b.avatar_color === '') {
      patch.avatar_color = null;
    } else {
      const c = String(b.avatar_color).trim();
      if (!/^#[0-9a-fA-F]{6}$/.test(c)) {
        throw Object.assign(new Error('کد رنگ آواتار نامعتبر است'), { status: 400 });
      }
      patch.avatar_color = c.toLowerCase();
    }
  }
  return patch;
}

/* ------------------------------ صفحه‌های HTML ----------------------------- */

app.get('/', (ctx) => {
  if (coach(ctx)) return ctx.redirect('/dashboard');
  ctx.file(path.join(PUBLIC_DIR, 'index.html'));
});

// Old bookmarks from the former student site must not strand users after the port swap.
app.get('/panel', (ctx) => ctx.redirect('/dashboard'));

app.get('/dashboard', (ctx) => {
  if (!coach(ctx)) return ctx.redirect('/');
  ctx.file(path.join(PUBLIC_DIR, 'dashboard.html'));
});

app.get('/healthz', (ctx) => {
  try {
    db.get('SELECT 1 AS ok');
    const stats = db.storage.storageStats();
    ctx.json({ ok: true, status: 'healthy', site: SITE, storageSeparate: true, storedFiles: stats.files });
  } catch {
    ctx.json({ ok: false, status: 'unhealthy', site: SITE }, 503);
  }
});

app.get('/health', (ctx) => {
  try {
    db.get('SELECT 1 AS ok');
    const stats = db.storage.storageStats();
    ctx.json({ ok: true, status: 'healthy', site: SITE, storageSeparate: true, storedFiles: stats.files });
  } catch {
    ctx.json({ ok: false, status: 'unhealthy', site: SITE }, 503);
  }
});

/* -------------------------------- پیکربندی -------------------------------- */

app.get('/api/config', (ctx) => {
  const j = todayJalali();
  const hasGemini = Boolean(String(process.env.GEMINI_API_KEY || '').trim());
  ctx.json({
    ok: true,
    features: { academy: 'v1', independentAdmin: true, sampleData: false, isolatedStorage: true },
    release: process.env.RENDER_GIT_COMMIT_SHA || 'local',
    site: 'coach',
    club: 'باشگاه آنلاین ارسلان دوجو',
    jalaliYear: j.jy,
    jalaliMonth: j.jm,
    memberPort: MEMBER_PORT,
    peerSiteUrl: null,
    membersSiteUrl: null,
    months: JALALI_MONTHS,
    belts: ['سفید', 'زرد', 'نارنجی', 'سبز', 'آبی', 'قهوه‌ای', 'مشکی دان ۱', 'مشکی دان ۲', 'مشکی دان ۳', 'مشکی دان ۴'],
    disciplines: ['کاراته', 'کراسفیت', 'بوکس', 'ژیمناستیک', 'موی تای'],
    supportPhone: '+989016399804',
    baleChannelId: '@ArsalanDojosportsacademy',
    baleLink: 'https://ble.ir/ArsalanDojosportsacademy',
    address: 'تهران، باغستان، خادم‌آباد، میدان خاتم‌النبیین، جنب فروشگاه ۷',
    geminiConfigured: hasGemini,
    geminiStatus: hasGemini ? 'پیکربندی شده' : 'تنظیم نشده'
  });
});

/* ------------------------------ ورود و خروج ------------------------------ */

app.post('/api/login', (ctx) => {
  const ip = getClientIp(ctx.req);
  if (!rateLimit('coach-login:' + ip, 10, 300000)) {
    logSecurityEvent('rate_limited', { scope: 'coach', ip, route: '/api/login', method: 'POST', status: 429 });
    return bad(ctx, 'تعداد تلاش بیش از حد — لطفاً ۵ دقیقه صبر کنید', 429);
  }
  const body = ctx.body || {};
  if (isBotTrapTriggered(body)) {
    logSecurityEvent('honeypot_triggered', { scope: 'coach', ip, route: '/api/login', method: 'POST', status: 400 });
    return bad(ctx, 'درخواست نامعتبر است', 400);
  }
  const { username, password } = body;
  const uname = String(username || '').trim().toLowerCase();
  const lock = isAccountLocked('coach', uname);
  if (lock.locked) {
    logSecurityEvent('login_blocked_locked', { scope: 'coach', username: uname, ip, route: '/api/login', status: 429 });
    return bad(ctx, 'این حساب موقتاً به دلیل تلاش ناموفق متعدد قفل شده است؛ لطفاً ۱۵ دقیقه بعد تلاش کنید', 429);
  }
  const user = db.findByUsername(uname);
  const isAdminAccount = user && !!db.get('SELECT user_id FROM academy_admins WHERE user_id=?', user.id);
  const passwordOk = (user && user.role === 'coach' && !isAdminAccount)
    ? db.verifyPasswordWithDigitFallback(password, user.password_hash, user.password_salt)
    : db.dummyVerifyPassword(password);
  if (!passwordOk) {
    recordFailedLogin('coach', uname, { ip });
    logSecurityEvent('login_failed', { scope: 'coach', username: uname, ip, route: '/api/login', status: 401 });
    return bad(ctx, 'نام کاربری یا رمز عبور اشتباه است', 401);
  }
  if (!user.active) return bad(ctx, 'این حساب غیرفعال شده است', 403);
  clearFailedLogins('coach', uname);
  if (totp.isEnabled(db, user.id)) {
    const challengeToken = totp.createChallenge(db, user.id, 'coach');
    logSecurityEvent('login_2fa_required', { scope: 'coach', userId: user.id, ip, route: '/api/login', status: 200 });
    return ctx.json({ ok: true, requires_2fa: true, challengeToken });
  }
  authSession.signIn(ctx, user.id, SITE, app.cookieName);
  db.logActivity(user.id, user.full_name, 'وارد پنل مربی شد', null);
  logSecurityEvent('login_success', { scope: 'coach', userId: user.id, ip, route: '/api/login', status: 200 });
  ctx.json({
    ok: true,
    user: db.publicUser(user),
    ...(typeof password === 'string' && password.length < 8 ? { password_upgrade_recommended: true } : {})
  });
});

app.post('/login', (ctx) => {
  const ip = getClientIp(ctx.req);
  if (!rateLimit('coach-login:' + ip, 10, 300000)) {
    logSecurityEvent('rate_limited', { scope: 'coach', ip, route: '/login', method: 'POST', status: 429 });
    ctx.redirect('/?error=' + encodeURIComponent('تعداد تلاش بیش از حد — لطفاً ۵ دقیقه صبر کنید'));
    return;
  }
  const b = ctx.body || {};
  if (isBotTrapTriggered(b)) {
    logSecurityEvent('honeypot_triggered', { scope: 'coach', ip, route: '/login', method: 'POST', status: 400 });
    ctx.redirect('/?error=' + encodeURIComponent('درخواست نامعتبر است'));
    return;
  }
  const uname = String(b.username || '').trim().toLowerCase();
  const lock = isAccountLocked('coach', uname);
  if (lock.locked) {
    logSecurityEvent('login_blocked_locked', { scope: 'coach', username: uname, ip, route: '/login', status: 429 });
    ctx.redirect('/?error=' + encodeURIComponent('این حساب موقتاً به دلیل تلاش ناموفق متعدد قفل شده است؛ لطفاً ۱۵ دقیقه بعد تلاش کنید'));
    return;
  }
  const user = db.findByUsername(uname);
  const isAdminAccount = user && !!db.get('SELECT user_id FROM academy_admins WHERE user_id=?', user.id);
  const passwordOk = (user && user.role === 'coach' && !isAdminAccount)
    ? db.verifyPasswordWithDigitFallback(b.password, user.password_hash, user.password_salt)
    : db.dummyVerifyPassword(b.password);
  if (!passwordOk) {
    recordFailedLogin('coach', uname, { ip });
    logSecurityEvent('login_failed', { scope: 'coach', username: uname, ip, route: '/login', status: 401 });
    ctx.redirect('/?error=' + encodeURIComponent('نام کاربری یا رمز عبور اشتباه است'));
    return;
  }
  if (!user.active) {
    ctx.redirect('/?error=' + encodeURIComponent('این حساب غیرفعال شده است'));
    return;
  }
  clearFailedLogins('coach', uname);
  if (totp.isEnabled(db, user.id)) {
    const challengeToken = totp.createChallenge(db, user.id, 'coach');
    logSecurityEvent('login_2fa_required', { scope: 'coach', userId: user.id, ip, route: '/login', status: 302 });
    ctx.redirect('/?2fa=' + encodeURIComponent(challengeToken));
    return;
  }
  authSession.signIn(ctx, user.id, SITE, app.cookieName);
  db.logActivity(user.id, user.full_name, 'وارد پنل مربی شد', null);
  logSecurityEvent('login_success', { scope: 'coach', userId: user.id, ip, route: '/login', status: 302 });
  ctx.redirect('/dashboard');
});

app.post('/api/login/2fa', (ctx) => {
  const ip = getClientIp(ctx.req);
  if (!rateLimit('coach-2fa:' + ip, 12, 300000)) {
    logSecurityEvent('rate_limited', { scope: 'coach', ip, route: '/api/login/2fa', method: 'POST', status: 429 });
    return bad(ctx, 'تعداد تلاش تأیید دومرحله‌ای بیش از حد است؛ ۵ دقیقه صبر کنید', 429);
  }
  const { challengeToken, code } = ctx.body || {};
  const verified = totp.verifyChallenge(db, challengeToken, 'coach', code);
  if (!verified.ok) {
    logSecurityEvent('login_2fa_failed', { scope: 'coach', ip, route: '/api/login/2fa', status: 401 });
    return bad(ctx, verified.error || 'کد تأیید نامعتبر است', 401);
  }
  const user = db.findById(verified.userId);
  const isAdminAccount = user && !!db.get('SELECT user_id FROM academy_admins WHERE user_id=?', user.id);
  if (!user || !user.active || user.role !== 'coach' || isAdminAccount) {
    return bad(ctx, 'حساب مربی معتبر نیست', 401);
  }
  authSession.signIn(ctx, user.id, SITE, app.cookieName);
  db.logActivity(user.id, user.full_name, verified.usedRecovery ? 'وارد پنل مربی شد (کد بازیابی)' : 'وارد پنل مربی شد (تأیید دومرحله‌ای)', null);
  logSecurityEvent('login_success', { scope: 'coach', userId: user.id, ip, route: '/api/login/2fa', status: 200 });
  ctx.json({
    ok: true,
    redirect: '/dashboard',
    user: db.publicUser(user),
    usedRecovery: verified.usedRecovery,
    remainingRecovery: verified.remainingRecovery
  });
});

app.get('/api/2fa/status', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  ctx.json({ ok: true, ...totp.getStatus(db, u.id) });
});

app.post('/api/2fa/setup', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!rateLimit('coach-2fa-setup:' + u.id, 10, 600000)) {
    return bad(ctx, 'تعداد درخواست بیش از حد است؛ کمی صبر کنید', 429);
  }
  const data = totp.beginSetup(db, u.id, u.username, 'Arslan Dojo Coach');
  ctx.json({ ok: true, ...data });
});

app.post('/api/2fa/enable', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!rateLimit('coach-2fa-enable:' + u.id, 10, 600000)) {
    return bad(ctx, 'تعداد تلاش بیش از حد است؛ کمی صبر کنید', 429);
  }
  const { code } = ctx.body || {};
  const res = totp.enableWithCode(db, u.id, code);
  logSecurityEvent('2fa_enabled', { scope: 'coach', userId: u.id, ip: getClientIp(ctx.req), route: '/api/2fa/enable', status: 200 });
  ctx.json({ ok: true, enabled: true, recoveryCodes: res.recoveryCodes });
});

app.post('/api/2fa/disable', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!rateLimit('coach-2fa-disable:' + u.id, 8, 600000)) {
    return bad(ctx, 'تعداد تلاش بیش از حد است؛ کمی صبر کنید', 429);
  }
  const { password, code } = ctx.body || {};
  if (!db.verifyPassword(password, u.password_hash, u.password_salt)) {
    return bad(ctx, 'رمز عبور فعلی نادرست است', 401);
  }
  totp.disable(db, u.id, code);
  logSecurityEvent('2fa_disabled', { scope: 'coach', userId: u.id, ip: getClientIp(ctx.req), route: '/api/2fa/disable', status: 200 });
  ctx.json({ ok: true, enabled: false });
});

function requireCoachReauth(ctx, u) {
  const st = authSession.getReauthStatus(ctx, app.cookieName, SITE);
  if (st.valid) return true;
  ctx.json({
    ok: false,
    error: 'برای انجام این کار حساس ابتدا رمز عبور خود را دوباره تأیید کنید',
    code: 'reauth_required',
    has2fa: totp.isEnabled(db, u.id)
  }, 403);
  return false;
}

app.get('/api/security/status', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const st = authSession.getReauthStatus(ctx, app.cookieName, SITE);
  ctx.json({
    ok: true,
    reauthValid: st.valid,
    reauthUntil: st.until,
    reauthRemainingSec: st.remainingSec,
    has2fa: totp.isEnabled(db, u.id)
  });
});

app.post('/api/security/confirm', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const ip = getClientIp(ctx.req);
  if (!rateLimit('coach-reauth:' + u.id, 10, 600000)) {
    logSecurityEvent('rate_limited', { scope: 'coach', userId: u.id, ip, route: '/api/security/confirm', method: 'POST', status: 429 });
    return bad(ctx, 'تعداد تلاش تأیید بیش از حد است؛ کمی صبر کنید', 429);
  }
  const { password, code } = ctx.body || {};
  if (!db.verifyPassword(password, u.password_hash, u.password_salt)) {
    logSecurityEvent('reauth_failed', { scope: 'coach', userId: u.id, ip, route: '/api/security/confirm', status: 401 });
    return bad(ctx, 'رمز عبور نادرست است', 401);
  }
  if (totp.isEnabled(db, u.id)) {
    const t = totp.verifyCodeOrRecovery(db, u.id, code);
    if (!t.ok) {
      logSecurityEvent('reauth_2fa_failed', { scope: 'coach', userId: u.id, ip, route: '/api/security/confirm', status: 401 });
      return bad(ctx, t.replayed ? 'این کد قبلاً استفاده شده است؛ منتظر کد بعدی بمانید' : 'کد تأیید دومرحله‌ای نادرست است', 401);
    }
  }
  const until = authSession.markReauth(ctx, app.cookieName, SITE);
  logSecurityEvent('reauth_confirmed', { scope: 'coach', userId: u.id, ip, route: '/api/security/confirm', status: 200 });
  ctx.json({ ok: true, reauthValid: true, reauthUntil: until });
});

app.get('/api/sessions', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const sessions = db.listUserSessions(u.id, SITE, ctx.cookies[app.cookieName]);
  ctx.json({ ok: true, sessions });
});

app.delete('/api/sessions/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const removed = db.revokeUserSessionById(u.id, SITE, ctx.params.id);
  if (!removed) return bad(ctx, 'نشست پیدا نشد', 404);
  logSecurityEvent('session_revoked', { scope: 'coach', userId: u.id, ip: getClientIp(ctx.req), route: '/api/sessions/:id', status: 200 });
  ctx.json({ ok: true, removed });
});

app.post('/api/sessions/revoke-others', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const removed = db.revokeOtherSessions(u.id, SITE, ctx.cookies[app.cookieName]);
  logSecurityEvent('sessions_revoked_others', { scope: 'coach', userId: u.id, ip: getClientIp(ctx.req), route: '/api/sessions/revoke-others', count: removed, status: 200 });
  ctx.json({ ok: true, removed });
});

app.post('/api/register-coach', (ctx) => {
  const ip = getClientIp(ctx.req);
  if (!rateLimit('coach-reg:' + ip, 12, 600000)) {
    logSecurityEvent('rate_limited', { scope: 'coach', ip, route: '/api/register-coach', method: 'POST', status: 429 });
    return bad(ctx, 'تعداد ثبت‌نام بیش از حد — لطفاً ۱۰ دقیقه صبر کنید', 429);
  }
  const b = ctx.body || {};
  if (isBotTrapTriggered(b)) {
    logSecurityEvent('honeypot_triggered', { scope: 'coach', ip, route: '/api/register-coach', method: 'POST', status: 400 });
    return bad(ctx, 'درخواست نامعتبر است', 400);
  }
  const user = academy.registerCoachWithInvite(b.invite_code, b);
  authSession.signIn(ctx, user.id, SITE, app.cookieName);
  ctx.json({ ok: true, redirect: '/dashboard', user: db.publicUser(user) }, 201);
});

app.post('/api/logout', (ctx) => {
  authSession.signOut(ctx, app.cookieName, SITE);
  ctx.json({ ok: true });
});

/* --------------------------- API Key Management --------------------------- */

/* middleware: احراز هویت با API key یا session */
function coachOrApiKey(ctx) {
  /* اول session */
  const u = coach(ctx);
  if (u) return u;
  /* بعد API key */
  if (!rateLimit('v1-api:' + getClientIp(ctx.req), 120, 60000)) {
    return null;
  }
  const authHeader = ctx.req.headers['authorization'] || '';
  const apiKey = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ctx.req.headers['x-api-key'];
  if (apiKey) {
    const keyUser = db.apiKeyUser(apiKey);
    if (keyUser && keyUser.role === 'coach' && !db.get('SELECT user_id FROM academy_admins WHERE user_id=?', keyUser.id)) return keyUser;
  }
  return null;
}

app.get('/api/api-keys', (ctx) => {
  const u = coach(ctx);
  if (!u) return ctx.json({ ok: false, error: 'unauthorized' }, 401);
  ctx.json({ ok: true, keys: db.listApiKeys(u.id) });
});

app.post('/api/api-keys', (ctx) => {
  const u = coach(ctx);
  if (!u) return ctx.json({ ok: false, error: 'unauthorized' }, 401);
  if (!rateLimit('apikey-create:' + u.id, 10, 600000)) return bad(ctx, 'تعداد ساخت کلید API بیش از حد است؛ کمی صبر کنید', 429);
  if (db.listApiKeys(u.id).length >= 20) return bad(ctx, 'حداکثر ۲۰ کلید API فعال مجاز است؛ ابتدا کلیدهای بلااستفاده را حذف کنید', 400);
  const b = ctx.body || {};
  const cleanName = sanitize(String(b.name || 'default'), 80) || 'default';
  const perm = b.permissions === undefined ? 'read' : String(b.permissions).trim();
  if (!['read', 'write'].includes(perm)) return bad(ctx, 'سطح دسترسی کلید معتبر نیست');
  const result = db.createApiKey(u.id, cleanName, perm);
  db.logActivity(u.id, u.full_name, 'API key جدید ساخت', cleanName);
  ctx.json({ ok: true, key: result }); /* فقط همین‌بار key کامل نشون داده می‌شه */
});

app.delete('/api/api-keys/:id', (ctx) => {
  const u = coach(ctx);
  if (!u) return ctx.json({ ok: false, error: 'unauthorized' }, 401);
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه نامعتبر است');
  db.deleteApiKey(id, u.id);
  ctx.json({ ok: true });
});

app.get('/api/me', (ctx) => {
  const u = coach(ctx);
  if (!u) return ctx.json({ ok: false, user: null });
  ctx.json({ ok: true, user: db.publicUser(u) });
});

app.put('/api/me', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const b = ctx.body || {};
  let cleanPhone;
  if (b.phone !== undefined) {
    const ph = b.phone === null ? '' : String(b.phone).trim();
    if (ph && !/^[+0-9\s-]{7,20}$/.test(ph)) {
      return bad(ctx, 'شماره موبایل معتبر نیست');
    }
    cleanPhone = ph || null;
  }
  const effDisc = b.style !== undefined ? sanitize(String(b.style), 60) : (u.discipline || u.style || '');
  const updated = db.updateUser(u.id, {
    full_name: b.full_name !== undefined ? sanitize(String(b.full_name), 120) : undefined,
    phone: cleanPhone,
    belt: db.isKarateDiscipline(effDisc) ? (b.belt !== undefined ? sanitize(String(b.belt), 40) : undefined) : null,
    notes: b.notes !== undefined ? sanitize(String(b.notes), 1000) : undefined,
    style: b.style !== undefined ? sanitize(String(b.style), 60) : undefined
  });
  ctx.json({ ok: true, user: db.publicUser(updated) });
});

app.post('/api/password', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!rateLimit('pass-coach:' + u.id + ':' + getClientIp(ctx.req), 8, 600000)) {
    return bad(ctx, 'تعداد تلاش تغییر رمز بیش از حد است؛ ۱۰ دقیقه صبر کنید', 429);
  }
  const { current, next } = ctx.body || {};
  if (!db.verifyPassword(current, u.password_hash, u.password_salt)) return bad(ctx, 'رمز فعلی درست نیست');
  const pwErr = validateNewPassword(next, { username: u.username });
  if (pwErr) return bad(ctx, pwErr);
  db.setPassword(u.id, next);
  authSession.signIn(ctx, u.id, SITE, app.cookieName);
  ctx.json({ ok: true });
});

/* -------------------------------- نمای کلی -------------------------------- */

app.get('/api/overview', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const j = todayJalali();
  const disc = coachDisc(u);
  const allScopedMembers = filterMembersForCoach(u, db.listMembers());
  const allowedIds = new Set(allScopedMembers.map((m) => m.id));
  const doneFeed = db.all(
    `SELECT pa.*, u.full_name, u.avatar_color, (u.avatar_key IS NOT NULL OR (u.avatar_photo IS NOT NULL AND u.avatar_photo != '')) AS has_photo, u.avatar_updated_at AS photo_updated_at, u.belt, p.title AS plan_title
     FROM plan_assignments pa JOIN users u ON u.id = pa.user_id JOIN plans p ON p.id = pa.plan_id
     WHERE pa.verified=1 AND p.verified=1 AND u.verified=1 AND pa.status = 'done' ORDER BY pa.completed_at DESC LIMIT 30`
  ).filter((r) => allowedIds.has(r.user_id)).slice(0, 8);
  const selfReports = db.all(
    `SELECT sr.*, u.full_name FROM self_reports sr JOIN users u ON u.id = sr.user_id
     WHERE sr.verified=1 AND u.verified=1 ORDER BY sr.created_at DESC LIMIT 30`
  ).filter((r) => allowedIds.has(r.user_id)).slice(0, 8);
  const latestMembers = filterMembersForCoach(u, db.all(
    "SELECT id, full_name, username, belt, discipline, style, avatar_color, (avatar_key IS NOT NULL OR (avatar_photo IS NOT NULL AND avatar_photo != '')) AS has_photo, avatar_updated_at AS photo_updated_at, last_seen_at, join_date, created_at FROM users WHERE verified=1 AND role='member' ORDER BY created_at DESC LIMIT 40"
  )).slice(0, 5).map((m) => ({
    ...m,
    has_photo: !!m.has_photo,
    is_online: db.isUserOnline(m.last_seen_at)
  }));
  const activeMembers = filterMembersForCoach(u, db.listMembers({ active: 1 }));
  const onlineCount = activeMembers.filter((m) => db.isUserOnline(m.last_seen_at)).length;
  const careAlerts = activeMembers.map((m) => {
    const abs = db.consecutiveAbsences(m.id);
    return {
      id: m.id,
      full_name: m.full_name,
      username: m.username,
      discipline: m.discipline || m.style || '',
      belt: db.isKarateDiscipline(m.discipline || m.style) ? (m.belt || '') : '',
      avatar_color: m.avatar_color,
      has_photo: !!(m.avatar_key || m.avatar_photo),
      photo_updated_at: m.avatar_updated_at || null,
      last_seen_at: m.last_seen_at || null,
      is_online: db.isUserOnline(m.last_seen_at),
      consecutive_absences: abs,
      needs_absence_followup: abs >= 2
    };
  }).filter((m) => m.needs_absence_followup);
  const baseStats = db.stats();
  const scopedProgressThisMonth = allScopedMembers.filter((m) => {
    const row = db.progressRow(m.id, j.jy, j.jm);
    return row && row.verified;
  }).length;
  const stats = disc
    ? {
        ...baseStats,
        members: allScopedMembers.length,
        activeMembers: activeMembers.length,
        thisMonth: scopedProgressThisMonth,
        onlineMembers: onlineCount
      }
    : { ...baseStats, onlineMembers: onlineCount };
  ctx.json({
    ok: true,
    coachDiscipline: disc || null,
    stats,
    careAlerts,
    today: formatJalali(new Date()),
    jalali: { year: j.jy, month: j.jm, day: j.jd, monthName: JALALI_MONTHS[j.jm - 1] },
    activity: disc
      ? db.recentActivity(40).filter((a) => a.actor_id === u.id || allowedIds.has(a.actor_id)).slice(0, 12)
      : db.recentActivity(12),
    doneFeed,
    selfReports,
    latestMembers,
    plans: db.listPlans().filter((p) => !disc || !p.sport || p.sport === disc || p.author_id === u.id).slice(0, 5),
    announcements: db.listAnnouncements().slice(0, 5),
    notifications: db.notificationsFor(u.id, 15)
  });
});

/* -------------------------------- شاگردان -------------------------------- */

app.get('/api/members', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const disc = coachDisc(u);
  const rows = filterMembersForCoach(u, db.listMembers({ q: ctx.query.q, belt: ctx.query.belt }));
  const j = todayJalali();
  const discFilter = String(ctx.query.discipline || '').trim();
  const activeFilter = ctx.query.active;
  const members = rows
    .filter((m) => {
      if (discFilter && (m.discipline || m.style || '') !== discFilter) return false;
      if (activeFilter === '1' && !m.active) return false;
      if (activeFilter === '0' && m.active) return false;
      return true;
    })
    .map((m) => {
      const { rows: pr } = db.progressYear(m.id, j.jy);
      const filled = pr.filter((r) => r.overall !== null);
      const last = [...pr].sort((a, b) => b.month - a.month)[0] || null;
      const pending = db.get('SELECT COUNT(*) AS c FROM plan_assignments WHERE verified=1 AND plan_id IN (SELECT id FROM plans WHERE verified=1) AND user_id = ? AND status != ?', m.id, 'done').c;
      const abs = db.consecutiveAbsences(m.id);
      return {
        ...db.publicUser(m),
        avg: filled.length ? Math.round(filled.reduce((s, r) => s + r.overall, 0) / filled.length) : null,
        last_overall: last ? last.overall : null,
        last_month: last ? last.month : null,
        pending,
        consecutive_absences: abs,
        needs_absence_followup: abs >= 2
      };
    });
  ctx.json({
    ok: true,
    coachDiscipline: disc || null,
    members,
    belts: [...new Set(rows.filter((r) => db.isKarateDiscipline(r.discipline || r.style)).map((r) => r.belt).filter(Boolean))].sort(),
    disciplines: disc ? [disc] : db.all("SELECT DISTINCT COALESCE(discipline, style) AS d FROM users WHERE verified=1 AND role='member' AND COALESCE(discipline, style) IS NOT NULL AND COALESCE(discipline, style) != '' ORDER BY d").map((r) => r.d)
  });
});

app.get('/api/members/presence', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const rows = filterMembersForCoach(u, db.all("SELECT id, discipline, style, last_seen_at FROM users WHERE verified = 1 AND role = 'member'"));
  const members = rows.map((m) => ({
    id: m.id,
    last_seen_at: m.last_seen_at || null,
    is_online: db.isUserOnline(m.last_seen_at)
  }));
  const online_count = members.filter((m) => m.is_online).length;
  ctx.json({ ok: true, server_time: db.now(), window_ms: db.ONLINE_WINDOW_MS, online_count, members });
});

app.post('/api/members', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!rateLimit('coach-add-member:' + u.id, 40, 600000)) return bad(ctx, 'تعداد ثبت شاگرد بیش از حد است؛ کمی صبر کنید', 429);
  const b = ctx.body || {};
  const disc = coachDisc(u);
  const fullName = sanitize(String(b.full_name || ''), 120);
  const username = String(b.username || '').trim().toLowerCase();
  if (!fullName) return bad(ctx, 'نام و نام خانوادگی الزامی است');
  if (!username || !/^[a-zA-Z0-9._-]{3,30}$/.test(username)) {
    return bad(ctx, 'نام کاربری باید انگلیسی و حداقل ۳ حرف باشد');
  }
  if (db.findByUsername(username)) return bad(ctx, 'این نام کاربری قبلاً گرفته شده است');
  const password = b.password;
  const pwErr = validateNewPassword(password, { username });
  if (pwErr) return bad(ctx, pwErr);
  const fields = pickMemberFields(b);
  const reqDisc = String(fields.discipline || fields.style || '').trim();
  if (disc) {
    if (reqDisc && reqDisc !== disc) {
      return bad(ctx, `شما فقط مجاز به ثبت شاگرد در رشتهٔ ${disc} هستید`, 403);
    }
    fields.discipline = disc;
    fields.style = disc;
  }
  const member = db.createUser({
    ...fields,
    full_name: fullName,
    username,
    password
  }, 'member');
  db.logActivity(u.id, u.full_name, 'شاگرد جدید ثبت کرد', member.full_name);

  for (const plan of db.all('SELECT * FROM plans WHERE verified=1 AND target_all = 1')) {
    if (!plan.sport || !disc || plan.sport === disc) {
      db.run('INSERT OR IGNORE INTO plan_assignments (plan_id, user_id, status, assigned_at) VALUES (?,?,?,?)',
        plan.id, member.id, 'todo', db.now());
    }
  }
  db.pushNotification(member.id, {
    type: 'welcome',
    title: 'به باشگاه آنلاین ارسلان دوجو خوش آمدید',
    body: 'پنل کاربری شما ساخته شد. تمرینات و جدول پیشرفت در دسترس شماست.'
  });
  ctx.json({ ok: true, member: db.publicUser(member) });
});

app.get('/api/members/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه شاگرد نامعتبر است');
  const m = db.findById(id);
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const years = db.all('SELECT DISTINCT year FROM progress WHERE verified=1 ORDER BY year DESC').map((r) => r.year);
  const year = parseYearParam(ctx.query.year, todayJalali().jy);
  if (year === null) return bad(ctx, 'سال شمسی معتبر نیست');
  const prog = db.progressYear(m.id, year);
  const reports = db.all('SELECT * FROM self_reports WHERE verified=1 AND user_id = ? ORDER BY year DESC, month DESC', m.id);
  const plans = db.all(
    `SELECT pa.*, p.title, p.category, p.due_on FROM plan_assignments pa JOIN plans p ON p.id = pa.plan_id
     WHERE pa.verified=1 AND p.verified=1 AND pa.user_id = ? ORDER BY p.created_at DESC`, m.id
  );
  const attRows = db.all('SELECT session_date, status, note FROM member_attendance WHERE user_id = ? ORDER BY session_date DESC LIMIT 20', m.id)
    .map((r) => ({ ...r, session_date_jalali: formatJalaliShort(r.session_date + 'T12:00:00Z') }));
  const attendanceSummary = {
    present: attRows.filter((a) => a.status === 'present').length,
    absent: attRows.filter((a) => a.status === 'absent').length,
    excused: attRows.filter((a) => a.status === 'excused').length,
    consecutive_absences: db.consecutiveAbsences(m.id),
    recent: attRows.slice(0, 10)
  };
  const examItems = db.listCoachExamItems(u.id, coachDisc(u));
  const examItemScores = db.listCoachExamScores({ user_id: m.id, coach_id: u.id, year });
  const memberPublic = db.publicUser(m);
  memberPublic.birth_date_jalali = memberPublic.birth_date && /^\d{4}-\d{2}-\d{2}/.test(memberPublic.birth_date)
    ? formatJalaliShort(memberPublic.birth_date.slice(0, 10) + 'T12:00:00Z') : (memberPublic.birth_date || null);
  memberPublic.join_date_jalali = memberPublic.join_date && /^\d{4}-\d{2}-\d{2}/.test(memberPublic.join_date)
    ? formatJalaliShort(memberPublic.join_date.slice(0, 10) + 'T12:00:00Z') : (memberPublic.join_date || null);
  ctx.json({
    ok: true,
    member: memberPublic,
    years: years.includes(year) ? years : [year, ...years],
    year,
    progress: prog.months,
    reports,
    plans,
    attendanceSummary,
    examItems,
    examItemScores,
    activity: db.all('SELECT * FROM activity WHERE verified=1 AND actor_id = ? ORDER BY created_at DESC LIMIT 10', m.id)
      .map((a) => ({ ...a, created_at_jalali: formatJalaliShort(a.created_at) }))
  });
});

app.get('/api/members/:id/insurance', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه شاگرد نامعتبر است');
  const m = db.findById(id);
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const ins = db.getUserInsurance(m.id);
  ctx.json({ ok: true, ...(ins || { has_insurance: false, file_data: null, file_name: null, storage_url: null, updated_at: null }) });
});

app.get('/api/members/:id/photo', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه شاگرد نامعتبر است');
  const m = db.findById(id);
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const photo = db.getUserPhoto(m.id);
  if (!photo || (!photo.buffer && !photo.photo_data)) return bad(ctx, 'عکس پروفایل ثبت نشده است', 404);
  if (photo.buffer) return ctx.binary(photo.buffer, photo.mime, { etag: photo.etag });
  ctx.image(photo.photo_data);
});

app.put('/api/members/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه شاگرد نامعتبر است');
  const m = db.findById(id);
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const b = ctx.body || {};
  const patch = pickMemberFields(b);
  const disc = coachDisc(u);
  if (disc) {
    const newDisc = String(patch.discipline || patch.style || '').trim();
    if (newDisc && newDisc !== disc) return bad(ctx, `انتقال شاگرد به رشتهٔ دیگر از پنل مربی مجاز نیست`, 403);
  }
  const updated = db.updateUser(m.id, patch);
  db.logActivity(u.id, u.full_name, 'اطلاعات شاگرد را ویرایش کرد', updated.full_name);
  ctx.json({ ok: true, member: db.publicUser(updated) });
});

app.post('/api/members/:id/password', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!requireCoachReauth(ctx, u)) return;
  if (!rateLimit('reset-pw:' + u.id, 30, 300000)) return bad(ctx, 'تعداد درخواست بیش از حد است', 429);
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه شاگرد نامعتبر است');
  const m = db.findById(id);
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const next = (ctx.body || {}).password;
  const pwErr = validateNewPassword(next, { username: m.username });
  if (pwErr) return bad(ctx, pwErr);
  db.setPassword(m.id, next);
  db.logActivity(u.id, u.full_name, 'رمز عبور شاگرد را بازنشانی کرد', m.full_name);
  logSecurityEvent('member_password_reset', { scope: 'coach', userId: u.id, ip: getClientIp(ctx.req), route: '/api/members/:id/password', status: 200 });
  ctx.json({ ok: true });
});

app.delete('/api/members/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!requireCoachReauth(ctx, u)) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه شاگرد نامعتبر است');
  const m = db.findById(id);
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  db.deleteMemberCascade(m.id, u.id);
  db.logActivity(u.id, u.full_name, 'شاگرد را حذف کرد', m.full_name);
  logSecurityEvent('member_deleted', { scope: 'coach', userId: u.id, ip: getClientIp(ctx.req), route: '/api/members/:id', status: 200 });
  ctx.json({ ok: true });
});

app.post('/api/members/:id/impersonate', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!rateLimit('impersonate:' + u.id, 30, 300000)) return bad(ctx, 'تعداد درخواست بیش از حد است', 429);
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه شاگرد نامعتبر است');
  const m = db.findById(id);
  if (!m || m.role !== 'member' || !m.active) return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const token = require('node:crypto').randomBytes(24).toString('hex');
  db.run('INSERT INTO impersonations (token, user_id, created_at) VALUES (?,?,?)', token, m.id, db.now());
  db.logActivity(u.id, u.full_name, 'پنل شاگرد را مشاهده کرد', m.full_name);
  ctx.json({ ok: true, token });
});

app.post('/api/members/:id/remind', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!rateLimit('coach-remind:' + u.id, 30, 600000)) return bad(ctx, 'تعداد ارسال یادآوری بیش از حد است؛ کمی صبر کنید', 429);
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه شاگرد نامعتبر است');
  const m = db.findById(id);
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const b = ctx.body || {};
  const kind = ['absence', 'custom'].includes(b.kind) ? b.kind : 'custom';
  const defaults = {
    absence: {
      type: 'reminder_absence',
      title: 'پیگیری غیبت در کلاس‌های دوجو',
      body: `سلام ${m.full_name} عزیز، در چند جلسه اخیر غایب بودید. امیدواریم سلامت باشید؛ برای هماهنگی تمرین جایگزین یا زمان بازگشت با مربی در ارتباط باشید.`
    },
    custom: {
      type: 'message',
      title: 'پیام یادآوری از مربی',
      body: 'لطفاً وضعیت تمرین و برنامه خود را در پنل بررسی کنید.'
    }
  };
  const title = sanitize(String(b.title || defaults[kind].title).trim()).slice(0, 140);
  const body = sanitize(String(b.body || defaults[kind].body).trim()).slice(0, 600);
  if (!title) return bad(ctx, 'عنوان یادآوری الزامی است');
  db.pushNotification(m.id, { type: defaults[kind].type, title, body });
  db.logActivity(u.id, u.full_name, 'یادآوری ارسال کرد', `${m.full_name} — ${title}`);
  ctx.json({ ok: true });
});

/* --------------------------- حضور و غیاب (شهریه فقط برای مدیریت) -------------------------- */

app.get('/api/attendance', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  let date = todayISODate();
  if (ctx.query.date !== undefined && String(ctx.query.date).trim() !== '') {
    try {
      date = parseAnyToIso(ctx.query.date);
    } catch {
      return bad(ctx, 'تاریخ معتبر نیست');
    }
  }
  const disc = coachDisc(u);
  const myClasses = academy.records('classes').filter((c) => c.data.coach_id === u.id || (disc && c.data.discipline === disc));
  const classId = ctx.query.class_id ? parseId(ctx.query.class_id) : null;
  let classMemberSet = null;
  if (classId) {
    const cls = myClasses.find((c) => c.id === classId);
    if (!cls) return bad(ctx, 'کلاس انتخاب‌شده در دسترسی شما نیست', 403);
    classMemberSet = new Set(cls.data.member_ids || []);
  }
  const rows = db.listAttendanceByDate(date);
  const byUser = new Map(rows.map((r) => [r.user_id, r]));
  const scoped = filterMembersForCoach(u, db.listMembers({ active: 1 }))
    .filter((m) => !classMemberSet || classMemberSet.has(m.id));
  const members = scoped.map((m) => {
    const rec = byUser.get(m.id);
    return {
      id: m.id,
      full_name: m.full_name,
      username: m.username,
      discipline: m.discipline || m.style || '',
      belt: db.isKarateDiscipline(m.discipline || m.style) ? (m.belt || '') : '',
      avatar_color: m.avatar_color,
      has_photo: !!(m.avatar_key || m.avatar_photo),
      photo_updated_at: m.avatar_updated_at || null,
      last_seen_at: m.last_seen_at || null,
      is_online: db.isUserOnline(m.last_seen_at),
      status: rec ? rec.status : null,
      note: rec ? (rec.note || '') : '',
      class_id: rec ? (rec.class_id || null) : null,
      consecutive_absences: db.consecutiveAbsences(m.id)
    };
  });
  ctx.json({
    ok: true,
    date,
    date_jalali: formatJalaliShort(date + 'T12:00:00Z'),
    classes: myClasses.map((c) => ({ id: c.id, title: c.data.title, discipline: c.data.discipline, group: c.data.group })),
    members
  });
});

app.post('/api/attendance', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const b = ctx.body || {};
  let session_date = todayISODate();
  if (b.session_date !== undefined && b.session_date !== null && String(b.session_date).trim() !== '') {
    try {
      session_date = parseAnyToIso(b.session_date);
    } catch {
      return bad(ctx, 'تاریخ جلسه معتبر نیست');
    }
  }
  if (!isValidIsoDate(session_date)) return bad(ctx, 'تاریخ جلسه معتبر نیست');
  if (session_date > todayISODate()) return bad(ctx, 'امکان ثبت حضور و غیاب برای تاریخ آینده وجود ندارد');

  const classId = b.class_id ? parseId(b.class_id) : null;
  if (classId) {
    const disc = coachDisc(u);
    const cls = academy.records('classes').find((c) => c.id === classId && (c.data.coach_id === u.id || (disc && c.data.discipline === disc)));
    if (!cls) return bad(ctx, 'کلاس انتخاب‌شده در دسترسی شما نیست', 403);
  }
  const entries = Array.isArray(b.entries)
    ? b.entries
    : (b.user_id ? [{ user_id: b.user_id, status: b.status, note: b.note }] : []);
  if (!entries.length) return bad(ctx, 'حداقل یک وضعیت حضور ارسال کنید');
  if (entries.length > 500) return bad(ctx, 'تعداد ردیف‌های حضور و غیاب بیش از حد مجاز است');

  const normalized = [];
  for (const item of entries) {
    const uid = parseId(item && item.user_id);
    if (!uid) continue;
    const m = db.findById(uid);
    if (!m || m.role !== 'member') continue;
    if (!memberMatchesCoach(u, m)) {
      return bad(ctx, `مربی فقط مجاز به ثبت حضور و غیاب شاگردان رشتهٔ ${coachDisc(u)} است`, 403);
    }
    if (!['present', 'absent', 'excused'].includes(item.status)) {
      return bad(ctx, 'وضعیت حضور نامعتبر است');
    }
    normalized.push({
      user_id: m.id,
      session_date,
      status: item.status,
      note: item.note ? sanitize(String(item.note), 300) : null,
      class_id: classId
    });
  }
  if (!normalized.length) return bad(ctx, 'شاگرد معتبری در لیست یافت نشد', 404);

  let savedCount = 0;
  let submission = null;
  const dateFa = formatJalaliShort(session_date + 'T12:00:00Z');
  db.execWithRetry('BEGIN IMMEDIATE');
  try {
    for (const item of normalized) {
      db.recordAttendance(item, u.id);
      savedCount += 1;
    }
    submission = db.createAttendanceSubmission({
      coach_id: u.id,
      class_id: classId,
      discipline: coachDisc(u) || null,
      session_date,
      entries: normalized.map(({ user_id, status, note }) => ({ user_id, status, note })),
      note: b.note ? sanitize(String(b.note), 500) : null
    });
    for (const adm of db.all('SELECT u.id FROM academy_admins a JOIN users u ON u.id = a.user_id WHERE u.active = 1')) {
      db.pushNotification(adm.id, {
        type: 'attendance_report',
        title: `گزارش حضور و غیاب از ${u.full_name}`,
        body: `${coachDisc(u) || 'کلاس'} — ${dateFa} (حاضر: ${faNum(submission.present_count)}، غایب: ${faNum(submission.absent_count)}، موجه: ${faNum(submission.excused_count)})`
      });
    }
    db.db.exec('COMMIT');
  } catch (err) {
    try { db.db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
  db.logActivity(u.id, u.full_name, 'حضور و غیاب را ثبت و به مدیریت ارسال کرد', `${dateFa} (${faNum(savedCount)} نفر)`);
  ctx.json({
    ok: true,
    saved: savedCount,
    date: session_date,
    date_jalali: dateFa,
    forwardedToAdmin: true,
    submissionId: submission ? submission.id : null
  });
});

app.get('/api/tuition/receipts', (ctx) => {
  if (!needCoach(ctx)) return;
  return bad(ctx, 'بخش شهریه فقط در اختیار مدیریت است', 403);
});

app.get('/api/tuition/receipts/:id/image', (ctx) => {
  if (!needCoach(ctx)) return;
  return bad(ctx, 'بخش شهریه فقط در اختیار مدیریت است', 403);
});

app.post('/api/tuition/receipts/:id/review', (ctx) => {
  if (!needCoach(ctx)) return;
  return bad(ctx, 'بخش شهریه فقط در اختیار مدیریت است', 403);
});

/* -------------------------------- تمرینات -------------------------------- */

app.get('/api/plans', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const disc = coachDisc(u);
  const plans = db.listPlans().filter((p) => !disc || !p.sport || p.sport === disc || p.author_id === u.id);
  ctx.json({ ok: true, plans });
});

app.post('/api/plans', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const b = ctx.body || {};
  const disc = coachDisc(u);
  const title = sanitize(String(b.title || ''), 160);
  if (!title) return bad(ctx, 'عنوان تمرین الزامی است');
  let targets = Array.isArray(b.member_ids) ? b.member_ids.map(parseId).filter(Boolean) : [];
  if (!targets.length && !b.all_members) return bad(ctx, 'حداقل یک شاگرد را انتخاب کنید');
  if (b.all_members) {
    targets = disc ? filterMembersForCoach(u, db.listMembers({ active: 1 })).map((m) => m.id) : [];
  } else {
    for (const uid of targets) {
      const m = db.findById(uid);
      if (!m || m.role !== 'member') continue;
      if (!memberMatchesCoach(u, m)) return bad(ctx, `شاگرد انتخابی در رشتهٔ ${disc} نیست`, 403);
    }
  }
  const plan = db.createPlan({
    author_id: u.id,
    title,
    body: b.body ? sanitize(String(b.body), 4000) : '',
    category: b.category ? sanitize(String(b.category), 50) : 'تمرین',
    difficulty: b.difficulty ? sanitize(String(b.difficulty), 30) : 'متوسط',
    starts_on: b.starts_on,
    due_on: b.due_on,
    duration: b.duration ? sanitize(String(b.duration), 60) : null,
    targets,
    all_members: !disc && !!b.all_members,
    sport: disc || (b.sport ? sanitize(String(b.sport), 60) : null)
  });
  db.logActivity(u.id, u.full_name, 'تمرین ارسال کرد', `${plan.title} — ${plan.total} شاگرد`);
  ctx.json({ ok: true, plan });
});

app.get('/api/plans/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه تمرین نامعتبر است');
  const plan = db.getPlan(id);
  if (!plan) return bad(ctx, 'تمرین پیدا نشد', 404);
  const disc = coachDisc(u);
  if (disc && plan.sport && plan.sport !== disc && plan.author_id !== u.id) {
    return bad(ctx, 'دسترسی به تمرین رشتهٔ دیگر مجاز نیست', 403);
  }
  ctx.json({ ok: true, plan });
});

app.put('/api/plans/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه تمرین نامعتبر است');
  const plan = db.getPlan(id);
  if (!plan) return bad(ctx, 'تمرین پیدا نشد', 404);
  const disc = coachDisc(u);
  if (disc && plan.sport && plan.sport !== disc && plan.author_id !== u.id) {
    return bad(ctx, 'دسترسی به تمرین رشتهٔ دیگر مجاز نیست', 403);
  }
  const b = ctx.body || {};
  const patch = {};
  if (b.title !== undefined) patch.title = sanitize(String(b.title), 160);
  if (b.body !== undefined) patch.body = sanitize(String(b.body), 4000);
  if (b.category !== undefined) patch.category = sanitize(String(b.category), 50);
  if (b.difficulty !== undefined) patch.difficulty = sanitize(String(b.difficulty), 30);
  if (b.starts_on !== undefined) patch.starts_on = b.starts_on;
  if (b.due_on !== undefined) patch.due_on = b.due_on;
  if (b.duration !== undefined) patch.duration = sanitize(String(b.duration), 60);
  const updated = db.updatePlan(plan.id, patch);
  db.logActivity(u.id, u.full_name, 'تمرین را ویرایش کرد', updated.title);
  ctx.json({ ok: true, plan: updated });
});

app.delete('/api/plans/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه تمرین نامعتبر است');
  const plan = db.getPlan(id);
  if (!plan) return bad(ctx, 'تمرین پیدا نشد', 404);
  const disc = coachDisc(u);
  if (disc && plan.sport && plan.sport !== disc && plan.author_id !== u.id) {
    return bad(ctx, 'دسترسی به تمرین رشتهٔ دیگر مجاز نیست', 403);
  }
  db.deletePlan(plan.id);
  db.logActivity(u.id, u.full_name, 'تمرین را حذف کرد', plan.title);
  ctx.json({ ok: true });
});

app.post('/api/plans/:id/assign', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه تمرین نامعتبر است');
  const plan = db.getPlan(id);
  if (!plan) return bad(ctx, 'تمرین پیدا نشد', 404);
  const disc = coachDisc(u);
  if (disc && plan.sport && plan.sport !== disc && plan.author_id !== u.id) {
    return bad(ctx, 'دسترسی به تمرین رشتهٔ دیگر مجاز نیست', 403);
  }
  const ids = Array.isArray((ctx.body || {}).member_ids) ? ctx.body.member_ids.map(parseId).filter(Boolean) : [];
  for (const uid of ids) {
    const m = db.findById(uid);
    if (!m || m.role !== 'member') continue;
    if (!memberMatchesCoach(u, m)) return bad(ctx, `شاگرد در رشتهٔ ${coachDisc(u)} نیست`, 403);
    const added = db.run('INSERT OR IGNORE INTO plan_assignments (plan_id, user_id, status, assigned_at) VALUES (?,?,?,?)',
      plan.id, uid, 'todo', db.now());
    if (added.changes > 0) {
      db.pushNotification(uid, { type: 'plan', title: `تمرین جدید: ${plan.title}`, body: 'به پنل تمرینات من سر بزنید.' });
    }
  }
  db.logActivity(u.id, u.full_name, 'تمرین را برای شاگردان بیشتری ارسال کرد', `${plan.title} — ${ids.length} نفر`);
  ctx.json({ ok: true, plan: db.getPlan(plan.id) });
});

app.put('/api/assignments/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه تخصیص نامعتبر است');
  const a = db.get('SELECT * FROM plan_assignments WHERE id = ?', id);
  if (!a) return bad(ctx, 'تخصیص پیدا نشد', 404);
  const targetMember = db.findById(a.user_id);
  if (!memberMatchesCoach(u, targetMember)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const { status, coach_note } = ctx.body || {};
  const cleanNote = coach_note === undefined ? undefined : (coach_note === null ? '' : sanitize(String(coach_note), 1000));
  const fields = [];
  const values = [];
  if (status && ['todo', 'doing', 'done'].includes(status)) { fields.push('status = ?'); values.push(status); }
  if (cleanNote !== undefined) { fields.push('coach_note = ?'); values.push(cleanNote); }
  if (fields.length) {
    values.push(a.id);
    db.run(`UPDATE plan_assignments SET ${fields.join(', ')} WHERE id = ?`, ...values);
  }
  if (cleanNote) {
    const p = db.get('SELECT title FROM plans WHERE id = ?', a.plan_id);
    db.pushNotification(a.user_id, {
      type: 'feedback',
      title: 'بازخورد مربی',
      body: `${p ? p.title : 'تمرین'}: ${cleanNote}`
    });
    db.logActivity(u.id, u.full_name, 'به تمرین شاگرد بازخورد داد', targetMember ? targetMember.full_name : null);
  }
  ctx.json({ ok: true, assignment: db.get('SELECT * FROM plan_assignments WHERE id = ?', a.id) });
});

/* ----------------------- آیتم‌های اختصاصی آزمون مربی ----------------------- */

app.get('/api/exam-items', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const items = db.listCoachExamItems(u.id, coachDisc(u));
  ctx.json({ ok: true, items });
});

app.post('/api/exam-items', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const b = ctx.body || {};
  const item = db.saveCoachExamItem(u.id, {
    title: sanitize(String(b.title || ''), 80),
    max_score: b.max_score === undefined || b.max_score === '' ? 100 : Number(enNum(b.max_score)),
    sort_order: b.sort_order ? Number(enNum(b.sort_order)) : 0,
    discipline: coachDisc(u) || null
  });
  db.logActivity(u.id, u.full_name, 'آیتم آزمون جدید افزود', item.title);
  ctx.json({ ok: true, item }, 201);
});

app.put('/api/exam-items/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه آیتم نامعتبر است');
  const b = ctx.body || {};
  const item = db.saveCoachExamItem(u.id, {
    id,
    title: sanitize(String(b.title || ''), 80),
    max_score: b.max_score === undefined || b.max_score === '' ? 100 : Number(enNum(b.max_score)),
    sort_order: b.sort_order ? Number(enNum(b.sort_order)) : 0,
    discipline: coachDisc(u) || null
  });
  if (!item) return bad(ctx, 'آیتم آزمون پیدا نشد', 404);
  ctx.json({ ok: true, item });
});

app.delete('/api/exam-items/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه آیتم نامعتبر است');
  if (!db.deleteCoachExamItem(id, u.id)) return bad(ctx, 'آیتم آزمون پیدا نشد', 404);
  db.logActivity(u.id, u.full_name, 'آیتم آزمون را حذف کرد', String(id));
  ctx.json({ ok: true });
});

app.post('/api/exam-items/reset-defaults', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const existing = db.all('SELECT title FROM coach_exam_items WHERE coach_id = ? AND active = 1', u.id).map((r) => r.title);
  for (const title of db.DEFAULT_COACH_EXAM_ITEMS) {
    if (!existing.includes(title)) {
      db.saveCoachExamItem(u.id, { title, max_score: 100, discipline: coachDisc(u) || null });
    }
  }
  ctx.json({ ok: true, items: db.listCoachExamItems(u.id, coachDisc(u)) });
});

app.get('/api/exam-item-scores', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const userId = parseId(ctx.query.user_id);
  if (!userId) return bad(ctx, 'شناسه شاگرد معتبر نیست');
  const m = db.findById(userId);
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const year = parseYearParam(ctx.query.year, todayJalali().jy);
  if (year === null) return bad(ctx, 'سال شمسی معتبر نیست');
  const month = ctx.query.month ? Number(ctx.query.month) : null;
  const items = db.listCoachExamItems(u.id, coachDisc(u));
  const scores = db.listCoachExamScores({ user_id: m.id, coach_id: u.id, year, month });
  ctx.json({ ok: true, items, scores, year, month });
});

app.put('/api/exam-item-scores', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const b = ctx.body || {};
  const userId = parseId(b.user_id);
  const m = userId ? db.findById(userId) : null;
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const year = Number(enNum(b.year));
  const month = Number(enNum(b.month));
  if (!Number.isInteger(year) || year < 1300 || year > 1600 || !Number.isInteger(month) || month < 1 || month > 12) {
    return bad(ctx, 'سال و ماه معتبر وارد کنید');
  }
  const entries = Array.isArray(b.scores) ? b.scores : [];
  if (!entries.length) return bad(ctx, 'حداقل یک نمره وارد کنید');
  const ownedIds = new Set(db.listCoachExamItems(u.id, coachDisc(u)).map((i) => i.id));
  const saved = [];
  for (const entry of entries) {
    const itemId = parseId(entry && entry.item_id);
    if (!itemId || !ownedIds.has(itemId)) return bad(ctx, 'آیتم آزمون متعلق به شما نیست', 403);
    saved.push(db.saveCoachExamScore({
      item_id: itemId,
      user_id: m.id,
      year,
      month,
      score: entry.score === '' || entry.score === null || entry.score === undefined ? null : enNum(entry.score),
      note: entry.note ? sanitize(String(entry.note), 300) : null
    }, u.id));
  }
  db.logActivity(u.id, u.full_name, 'نمرات آیتم‌های آزمون را ثبت کرد', `${m.full_name} — ${JALALI_MONTHS[month - 1]} ${year}`);
  ctx.json({ ok: true, scores: saved });
});

/* ------------------------------ جدول پیشرفت ------------------------------ */

app.get('/api/progress', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const userId = parseId(ctx.query.user_id);
  if (!userId) return bad(ctx, 'شناسه شاگرد معتبر نیست');
  const m = db.findById(userId);
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const year = parseYearParam(ctx.query.year, todayJalali().jy);
  if (year === null) return bad(ctx, 'سال شمسی معتبر نیست');
  const prog = db.progressYear(m.id, year);
  const reports = db.all('SELECT * FROM self_reports WHERE verified=1 AND user_id = ? AND year = ? ORDER BY month', m.id, year);
  const examItems = db.listCoachExamItems(u.id, coachDisc(u));
  const examItemScores = db.listCoachExamScores({ user_id: m.id, coach_id: u.id, year });
  ctx.json({ ok: true, member: db.publicUser(m), year, progress: prog.months, selfReports: reports, examItems, examItemScores });
});

app.put('/api/progress', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const b = ctx.body || {};
  const userId = parseId(b.user_id);
  const m = userId ? db.findById(userId) : null;
  if (!m || m.role !== 'member') return bad(ctx, 'شاگرد پیدا نشد', 404);
  if (!memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const year = Number(b.year);
  const month = Number(b.month);
  if (!Number.isInteger(year) || year < 1300 || year > 1600 || !Number.isInteger(month) || month < 1 || month > 12) {
    return bad(ctx, 'سال و ماه معتبر وارد کنید');
  }
  const cleanNote = b.note === undefined ? undefined : (b.note === null ? null : sanitize(String(b.note), 1000));
  const row = db.saveProgress({
    user_id: m.id, year, month,
    sessions: b.sessions,
    endurance: clampScore(b.endurance),
    strength: clampScore(b.strength),
    technique: clampScore(b.technique),
    flexibility: clampScore(b.flexibility),
    discipline: clampScore(b.discipline),
    weight_kg: numOrNull(b.weight_kg),
    overall: clampScore(b.overall),
    note: cleanNote
  }, u.id);
  db.pushNotification(m.id, {
    type: 'progress',
    title: `نتایج آزمون ماهانه ${JALALI_MONTHS[month - 1]} ${faNum(year)} ثبت شد`,
    body: row.overall !== null ? `نمره کل: ${faNum(row.overall)} از ۱۰۰` : 'مربی مقادیر این ماه را ثبت کرد.'
  });
  db.logActivity(u.id, u.full_name, 'نتایج آزمون ماهانه را به‌روزرسانی کرد', `${m.full_name} — ${JALALI_MONTHS[month - 1]} ${year}`);
  ctx.json({ ok: true, progress: row });
});

app.delete('/api/progress/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه رکورد نامعتبر است');
  const row = db.get('SELECT * FROM progress WHERE id = ?', id);
  if (!row) return bad(ctx, 'رکورد پیدا نشد', 404);
  const m = db.findById(row.user_id);
  if (!m || !memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  db.deleteProgress(row.id);
  db.logActivity(u.id, u.full_name, 'یک رکورد پیشرفت را حذف کرد', null);
  ctx.json({ ok: true });
});

app.get('/api/progress/club', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const year = parseYearParam(ctx.query.year, todayJalali().jy);
  if (year === null) return bad(ctx, 'سال شمسی معتبر نیست');
  const disc = coachDisc(u);
  const rows = db.clubMatrix(year).filter((r) => !disc || String(r.member.discipline || r.member.style || '') === disc);
  ctx.json({ ok: true, year, rows });
});

app.get('/api/years', (ctx) => {
  if (!needCoach(ctx)) return;
  const years = db.all('SELECT DISTINCT year FROM progress WHERE verified=1 ORDER BY year DESC').map((r) => r.year);
  const current = todayJalali().jy;
  if (!years.includes(current)) years.unshift(current);
  ctx.json({ ok: true, years });
});

app.get('/api/export/progress', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const year = parseYearParam(ctx.query.year, todayJalali().jy);
  if (year === null) return bad(ctx, 'سال شمسی معتبر نیست');
  const disc = coachDisc(u);
  if (ctx.query.detail === 'full') {
    const members = filterMembersForCoach(u, db.listMembers());
    const header = ['نام شاگرد', 'رشته', 'کمربند', 'سال', 'ماه', 'شماره ماه', 'جلسات', 'استقامت', 'قدرت', 'تکنیک', 'انعطاف', 'انضباط', 'وزن (کیلوگرم)', 'نمره کل', 'یادداشت مربی'];
    const lines = [csvRow(header)];
    for (const m of members) {
      const { rows } = db.progressYear(m.id, year);
      for (const r of rows) {
        lines.push(csvRow([
          m.full_name,
          m.discipline || m.style || '-',
          db.isKarateDiscipline(m.discipline || m.style) ? (m.belt || '-') : '-',
          year,
          JALALI_MONTHS[r.month - 1] || String(r.month),
          r.month,
          r.sessions ?? '-',
          r.endurance ?? '-',
          r.strength ?? '-',
          r.technique ?? '-',
          r.flexibility ?? '-',
          r.discipline ?? '-',
          r.weight_kg ?? '-',
          r.overall ?? '-',
          r.note || ''
        ]));
      }
    }
    const csv = '\uFEFF' + lines.join('\r\n');
    ctx.res.setHeader('Content-Disposition', `attachment; filename="progress-full-${year}.csv"`);
    ctx.text(csv, 200, 'text/csv; charset=utf-8');
    return;
  }
  const rows = db.clubMatrix(year).filter((r) => !disc || String(r.member.discipline || r.member.style || '') === disc);
  const header = ['نام شاگرد', 'کمربند', ...JALALI_MONTHS.map((m) => m + ' ' + year), 'میانگین سال'];
  const lines = [csvRow(header)];
  for (const r of rows) {
    const cells = [r.member.full_name, db.isKarateDiscipline(r.member.discipline || r.member.style) ? (r.member.belt || '-') : '-'];
    for (let mth = 1; mth <= 12; mth += 1) {
      const p = r.months[mth];
      cells.push(p && p.overall !== null ? String(p.overall) : '-');
    }
    cells.push(r.avg === null ? '-' : String(r.avg));
    lines.push(csvRow(cells));
  }
  const csv = '\uFEFF' + lines.join('\r\n');
  ctx.res.setHeader('Content-Disposition', `attachment; filename="progress-${year}.csv"`);
  ctx.text(csv, 200, 'text/csv; charset=utf-8');
});

app.get('/api/export/members', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!requireCoachReauth(ctx, u)) return;
  logSecurityEvent('export_members', { scope: 'coach', userId: u.id, ip: getClientIp(ctx.req), route: '/api/export/members', status: 200 });
  const j = todayJalali();
  const rows = filterMembersForCoach(u, db.listMembers());
  const header = ['نام شاگرد', 'نام کاربری', 'رشته', 'کمربند', 'موبایل', 'وضعیت حساب', `میانگین ${j.jy}`, 'تمرین باز', 'غیبت متوالی', 'نیاز به پیگیری'];
  const lines = [csvRow(header)];
  for (const m of rows) {
    const { rows: pr } = db.progressYear(m.id, j.jy);
    const filled = pr.filter((r) => r.overall !== null);
    const avg = filled.length ? Math.round(filled.reduce((s, r) => s + r.overall, 0) / filled.length) : '-';
    const pending = db.get('SELECT COUNT(*) AS c FROM plan_assignments WHERE verified=1 AND plan_id IN (SELECT id FROM plans WHERE verified=1) AND user_id = ? AND status != ?', m.id, 'done').c;
    const abs = db.consecutiveAbsences(m.id);
    const needsFollow = abs >= 2 ? 'غیبت متوالی' : 'ندارد';
    lines.push(csvRow([
      m.full_name,
      m.username,
      m.discipline || m.style || '-',
      db.isKarateDiscipline(m.discipline || m.style) ? (m.belt || '-') : '-',
      m.phone || '-',
      m.active ? 'فعال' : 'غیرفعال',
      avg,
      pending,
      abs,
      needsFollow
    ]));
  }
  const csv = '\uFEFF' + lines.join('\r\n');
  ctx.res.setHeader('Content-Disposition', `attachment; filename="members-${j.jy}-${j.jm}.csv"`);
  ctx.text(csv, 200, 'text/csv; charset=utf-8');
});

app.get('/api/export/tuition', (ctx) => {
  if (!needCoach(ctx)) return;
  return bad(ctx, 'بخش شهریه فقط در اختیار مدیریت است', 403);
});

/* ------------------------------- اطلاع‌رسانی ------------------------------ */

app.get('/api/announcements', (ctx) => {
  if (!needCoach(ctx)) return;
  ctx.json({ ok: true, announcements: db.listAnnouncements() });
});

app.post('/api/announcements', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const b = ctx.body || {};
  const disc = coachDisc(u);
  const title = sanitize(String(b.title || ''), 180);
  const body = sanitize(String(b.body || ''), 4000);
  if (!title) return bad(ctx, 'عنوان اطلاعیه الزامی است');
  if (!body) return bad(ctx, 'متن اطلاعیه الزامی است');
  let targets = Array.isArray(b.member_ids) ? b.member_ids.map(parseId).filter(Boolean) : [];
  if (!targets.length && !b.all_members) return bad(ctx, 'حداقل یک شاگرد را انتخاب کنید');
  if (b.all_members && disc) {
    targets = filterMembersForCoach(u, db.listMembers({ active: 1 })).map((m) => m.id);
  } else if (!b.all_members) {
    for (const uid of targets) {
      const m = db.findById(uid);
      if (m && !memberMatchesCoach(u, m)) return bad(ctx, `شاگرد در رشتهٔ ${disc} نیست`, 403);
    }
  }
  const a = db.createAnnouncement({
    author_id: u.id,
    title,
    body,
    category: b.category ? sanitize(String(b.category), 50) : 'عمومی',
    pinned: b.pinned ? 1 : 0,
    targets: (b.all_members && !disc) ? [] : targets
  });
  db.logActivity(u.id, u.full_name, 'اطلاعیه منتشر کرد', a.title);
  ctx.json({ ok: true, announcement: a });
});

app.put('/api/announcements/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه اطلاعیه نامعتبر است');
  const a = db.getAnnouncement(id);
  if (!a) return bad(ctx, 'اطلاعیه پیدا نشد', 404);
  const disc = coachDisc(u);
  if (disc && a.author_id !== u.id) {
    return bad(ctx, 'فقط نویسندهٔ اطلاعیه یا مدیریت مجاز به ویرایش آن است', 403);
  }
  const b = ctx.body || {};
  const patch = {};
  if (b.title !== undefined) patch.title = sanitize(String(b.title), 180);
  if (b.body !== undefined) patch.body = sanitize(String(b.body), 4000);
  if (b.category !== undefined) patch.category = sanitize(String(b.category), 50);
  if (b.pinned !== undefined) patch.pinned = b.pinned ? 1 : 0;
  if (b.member_ids !== undefined) {
    const targets = Array.isArray(b.member_ids) ? b.member_ids.map(parseId).filter(Boolean) : [];
    for (const uid of targets) {
      const m = db.findById(uid);
      if (m && !memberMatchesCoach(u, m)) return bad(ctx, `شاگرد در رشتهٔ ${disc} نیست`, 403);
    }
    patch.targets = targets;
  }
  const updated = db.updateAnnouncement(a.id, patch);
  db.logActivity(u.id, u.full_name, 'اطلاعیه را ویرایش کرد', updated.title);
  ctx.json({ ok: true, announcement: updated });
});

app.delete('/api/announcements/:id', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه اطلاعیه نامعتبر است');
  const a = db.getAnnouncement(id);
  if (!a) return bad(ctx, 'اطلاعیه پیدا نشد', 404);
  const disc = coachDisc(u);
  if (disc && a.author_id !== u.id) {
    return bad(ctx, 'فقط نویسندهٔ اطلاعیه یا مدیریت مجاز به حذف آن است', 403);
  }
  db.deleteAnnouncement(a.id);
  db.logActivity(u.id, u.full_name, 'اطلاعیه را حذف کرد', a.title);
  ctx.json({ ok: true });
});

app.post('/api/messages', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  if (!rateLimit('coach-msg:' + u.id, 20, 300000)) return bad(ctx, 'تعداد ارسال پیام بیش از حد است؛ کمی صبر کنید', 429);
  const b = ctx.body || {};
  const title = sanitize(String(b.title || '').trim(), 160);
  if (!title) return bad(ctx, 'عنوان پیام الزامی است');
  const body = b.body ? sanitize(String(b.body), 1000) : null;
  let ids = Array.isArray(b.member_ids) ? b.member_ids.map(parseId).filter(Boolean) : [];
  if (b.all_members) ids = filterMembersForCoach(u, db.listMembers({ active: 1 })).map((m) => m.id);
  else {
    for (const id of ids) {
      const m = db.findById(id);
      if (m && !memberMatchesCoach(u, m)) return bad(ctx, `شاگرد در رشتهٔ ${coachDisc(u)} نیست`, 403);
    }
  }
  if (!ids.length) return bad(ctx, 'گیرنده‌ای انتخاب نشده است');
  for (const id of ids) {
    db.pushNotification(id, { type: 'message', title, body });
  }
  db.logActivity(u.id, u.full_name, 'پیام مستقیم فرستاد', `${title} — ${ids.length} نفر`);
  ctx.json({ ok: true, sent: ids.length });
});

app.get('/api/notifications', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  ctx.json({ ok: true, notifications: db.notificationsFor(u.id, 40), unread: db.unreadCount(u.id) });
});

app.post('/api/notifications/read', (ctx) => {
  const u = needCoach(ctx);
  if (!u) return;
  db.markNotificationsRead(u.id);
  ctx.json({ ok: true });
});

/* =========================== Public API (با API key) ========================= */
/* این endpoints برای دسترسی از بیرون (اپلیکیشن موبایل، integrations و...) با API key هستن */

app.get('/v1/members', (ctx) => {
  const u = coachOrApiKey(ctx);
  if (!u) return ctx.json({ ok: false, error: 'unauthorized' }, 401);
  ctx.json({ ok: true, members: filterMembersForCoach(u, db.listMembers()).map(m => db.publicUser(m)) });
});

app.get('/v1/plans', (ctx) => {
  const u = coachOrApiKey(ctx);
  if (!u) return ctx.json({ ok: false, error: 'unauthorized' }, 401);
  const disc = coachDisc(u);
  ctx.json({ ok: true, plans: db.listPlans().filter((p) => !disc || !p.sport || p.sport === disc || p.author_id === u.id) });
});

app.get('/v1/stats', (ctx) => {
  const u = coachOrApiKey(ctx);
  if (!u) return ctx.json({ ok: false, error: 'unauthorized' }, 401);
  const disc = coachDisc(u);
  const baseStats = db.stats();
  if (!disc) return ctx.json({ ok: true, stats: baseStats });
  const scopedMembers = filterMembersForCoach(u, db.listMembers());
  const activeMembers = scopedMembers.filter((m) => m.active);
  const j = todayJalali();
  const thisMonth = scopedMembers.filter((m) => {
    const r = db.progressRow(m.id, j.jy, j.jm);
    return r && r.verified;
  }).length;
  ctx.json({
    ok: true,
    stats: {
      ...baseStats,
      members: scopedMembers.length,
      activeMembers: activeMembers.length,
      thisMonth
    }
  });
});

app.get('/v1/progress/:userId', (ctx) => {
  const u = coachOrApiKey(ctx);
  if (!u) return ctx.json({ ok: false, error: 'unauthorized' }, 401);
  const uid = parseId(ctx.params.userId);
  if (!uid) return bad(ctx, 'شناسه شاگرد نامعتبر است');
  const m = db.findById(uid);
  if (!m || !memberMatchesCoach(u, m)) return bad(ctx, 'دسترسی مربی فقط به شاگردان رشتهٔ خود مجاز است', 403);
  const year = parseYearParam(ctx.query.year, todayJalali().jy);
  if (year === null) return bad(ctx, 'سال شمسی معتبر نیست');
  const prog = db.progressYear(uid, year);
  ctx.json({ ok: true, progress: prog });
});

app.get('/v1/announcements', (ctx) => {
  const u = coachOrApiKey(ctx);
  if (!u) return ctx.json({ ok: false, error: 'unauthorized' }, 401);
  ctx.json({ ok: true, announcements: db.all('SELECT * FROM announcements WHERE verified=1 ORDER BY created_at DESC LIMIT 50') });
});

academy.mount(app, { role: 'coach', user: coach });
academy.mount(app, { admin: true });

const stopBackupScheduler = backup.startDailyBackupScheduler(db);

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`پنل مربی: http://localhost:${PORT}`);
  console.log(`دیتابیس: ${db.DB_PATH}`);
  console.log(`API endpoints: /v1/members, /v1/plans, /v1/stats, /v1/progress/:id, /v1/announcements`);
});

function closeGracefully() {
  if (stopBackupScheduler) stopBackupScheduler();
  server.close(() => {
    db.closeDb();
    process.exit(0);
  });
  setTimeout(() => {
    db.closeDb();
    process.exit(0);
  }, 3000).unref();
}
process.on('SIGINT', closeGracefully);
process.on('SIGTERM', closeGracefully);
