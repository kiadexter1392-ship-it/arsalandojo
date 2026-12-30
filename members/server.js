'use strict';
/*
 * سایت شماره ۲ — پنل شاگردان «باشگاه آنلاین ارسلان دوجو»
 * پورت داخلی پیش‌فرض: ۴۱۷۳؛ ورودی عمومی شاگردان: ۸۰۸۰
 */

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { readPorts } = require('../shared/ports');
const { createServer, rateLimit, setRateLimitStore, sanitize, getClientIp, parseId } = require('../shared/server');
const db = require('../shared/db');
setRateLimitStore(db.consumeRateLimit);
const storage = require('../shared/storage');
const authSession = require('../shared/auth-session');
const { seedIfEmpty } = require('../shared/seed');
const { JALALI_MONTHS, todayJalali, formatJalali, faNum, enNum, pad2 } = require('../shared/jalali');
const { isAccountLocked, recordFailedLogin, clearFailedLogins, logSecurityEvent, setSecurityEventSink, setSecurityAlertSink, setLockoutStore, validateNewPassword, isBotTrapTriggered, isSafeExternalHttpsUrl } = require('../shared/security');
const alerts = require('../shared/alerts');
setSecurityEventSink(db.recordSecurityEvent);
setSecurityAlertSink(alerts.maybeSendSecurityAlert);
setLockoutStore({ get: db.getLockout, set: db.setLockout, del: db.clearLockout });
const cache = require('../shared/cache');

const { member: PORT, coach: COACH_PORT } = readPorts();
const SITE = 'member';
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_PUBLIC = path.join(__dirname, '..', 'shared', 'public');

seedIfEmpty();

const app = createServer({
  name: 'members-site',
  cookieName: 'arslan_member_session',
  publicDirs: [PUBLIC_DIR, SHARED_PUBLIC]
});

/* -------------------------------- ابزارها -------------------------------- */

function member(ctx) {
  const u = authSession.restore(ctx, app.cookieName, SITE, user => user.role === 'member');
  if (u && !u.impersonated) {
    u.last_seen_at = db.touchUserPresence(u.id) || u.last_seen_at;
  }
  return u;
}

function needMember(ctx) {
  const u = member(ctx);
  if (!u) {
    ctx.json({ ok: false, error: 'ابتدا وارد پنل کاربری شوید' }, 401);
    return null;
  }
  return u;
}

function bad(ctx, msg, status = 400) {
  ctx.json({ ok: false, error: msg }, status);
  return null;
}

function parseYearParam(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1200 || n > 2200) return null;
  return n;
}

require('../shared/member-wellness').mount(app, needMember);

/* ------------------------------ صفحه‌های HTML ----------------------------- */

function serveMemberHtml(ctx, filename) {
  const file = path.join(PUBLIC_DIR, filename);
  if (ctx.req.headers['x-dojo-mount'] !== '/member') return ctx.file(file);
  // Root-absolute asset URLs need the mount too; API calls use UI.PATH_PREFIX.
  const html = fs.readFileSync(file, 'utf8').replace(/\b(src|href|action)="\/(?!\/)/g, '$1="/member/');
  ctx.text(html, 200, 'text/html; charset=utf-8');
}

app.get('/manifest.json', (ctx) => {
  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.json'), 'utf8'));
  if (ctx.req.headers['x-dojo-mount'] === '/member') {
    manifest.id = manifest.start_url = manifest.scope = '/member/';
    if (Array.isArray(manifest.icons)) {
      manifest.icons.forEach(icon => { icon.src = '/member' + icon.src; });
    }
    if (Array.isArray(manifest.shortcuts)) {
      manifest.shortcuts.forEach(sc => {
        if (sc && typeof sc.url === 'string' && sc.url.startsWith('/')) {
          sc.url = '/member' + sc.url;
        }
        if (Array.isArray(sc && sc.icons)) {
          sc.icons.forEach(icon => { icon.src = '/member' + icon.src; });
        }
      });
    }
  }
  ctx.json(manifest);
});

app.get('/', (ctx) => {
  if (member(ctx)) return ctx.redirect('/panel');
  serveMemberHtml(ctx, 'index.html');
});

app.get('/panel', (ctx) => {
  if (!member(ctx)) return ctx.redirect('/');
  serveMemberHtml(ctx, 'panel.html');
});

app.get('/healthz', (ctx) => {
  try {
    db.get('SELECT 1 AS ok');
    const stats = storage.storageStats();
    ctx.json({ ok: true, status: 'healthy', site: SITE, storageSeparate: true, storedFiles: stats.files });
  } catch {
    ctx.json({ ok: false, status: 'unhealthy', site: SITE }, 503);
  }
});

app.get('/health', (ctx) => {
  try {
    db.get('SELECT 1 AS ok');
    const stats = storage.storageStats();
    ctx.json({ ok: true, status: 'healthy', site: SITE, storageSeparate: true, storedFiles: stats.files });
  } catch {
    ctx.json({ ok: false, status: 'unhealthy', site: SITE }, 503);
  }
});

/* ورود مربی به پنل یک شاگرد (از سایت اول) */
app.get('/impersonate', (ctx) => {
  if (!rateLimit('imp:' + getClientIp(ctx.req), 20, 300000)) {
    return ctx.redirect('/?error=rate-limit');
  }
  const token = String(ctx.query.token || '').trim();
  if (!/^[a-f0-9]{24,128}$/i.test(token)) return ctx.redirect('/?error=bad-token');
  const row = db.get('SELECT * FROM impersonations WHERE token = ?', token);
  if (!row || row.used_at) return ctx.redirect('/?error=bad-token');
  if (Date.now() - new Date(row.created_at).getTime() > 5 * 60 * 1000) return ctx.redirect('/?error=expired');
  const u = db.findById(row.user_id);
  if (!u || u.role !== 'member' || !u.active) return ctx.redirect('/?error=bad-token');
  const claim = db.run('UPDATE impersonations SET used_at = ? WHERE token = ? AND used_at IS NULL', db.now(), token);
  if (!claim || Number(claim.changes) !== 1) return ctx.redirect('/?error=bad-token');
  const { token: sessionToken } = db.createSession(u.id, SITE, 1);
  db.run('UPDATE sessions SET impersonated=1 WHERE token=?', sessionToken);
  ctx.setCookie(sessionToken, { maxAgeSeconds: 86400 }); /* 1 day for coach impersonation */
  ctx.redirect('/panel');
});

app.get('/api/config', (ctx) => {
  const j = todayJalali();
  ctx.json({
    ok: true,
    features: { academy: 'v1', independentAdmin: true, sampleData: false, isolatedStorage: true },
    release: process.env.RENDER_GIT_COMMIT_SHA || 'local',
    site: 'member',
    club: 'باشگاه آنلاین ارسلان دوجو',
    jalaliYear: j.jy,
    jalaliMonth: j.jm,
    coachPort: COACH_PORT,
    peerSiteUrl: ctx.req.headers['x-dojo-proxy'] === '1'
      ? (ctx.req.headers['x-dojo-mount'] === '/member' ? '/' : '/coach/') : null,
    months: JALALI_MONTHS,
    belts: ['سفید', 'زرد', 'نارنجی', 'سبز', 'آبی', 'قهوه‌ای', 'مشکی دان ۱', 'مشکی دان ۲'],
    disciplines: ['کاراته', 'کراسفیت', 'بوکس', 'ژیمناستیک', 'موی تای'],
    supportPhone: '+989016399804',
    baleLink: 'https://ble.ir/ArsalanDojosportsacademy',
    baleChannelId: '@ArsalanDojosportsacademy',
    address: 'تهران، باغستان، خادم‌آباد، میدان خاتم‌النبیین، جنب فروشگاه ۷',
    googleClientId: PUBLIC_GOOGLE_CLIENT_ID,
    geminiConfigured: Boolean(String(process.env.GEMINI_API_KEY || '').trim()),
    geminiStatus: String(process.env.GEMINI_API_KEY || '').trim() ? 'پیکربندی شده' : 'تنظیم نشده'
  });
});

/* --------------------------- اطلاعات پرداخت و شهریه --------------------------- */

app.get('/api/payment', (ctx) => {
  ctx.res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
  let payload = cache.get('public:payment');
  if (!payload) {
    payload = {
      ok: true,
      cards: [
        { number: '6219861938986279', holder: 'نوید احمدی', label: 'شماره کارت شهریه آقایان' },
        { number: '6219861903417334', holder: 'خانم توکلی شانجانی', label: 'شماره کارت شهریه بانوان' }
      ],
      pricing: [
        { discipline: 'کاراته جوانان و بزرگسالان', price: 'یک میلیون و نهصد هزار تومان', priceNum: 1900 },
        { discipline: 'کاراته نونهالان', price: 'یک میلیون و هشتصد هزار تومان', priceNum: 1800 },
        { discipline: 'کراسفیت کودک', price: 'یک میلیون و هشتصد هزار تومان', priceNum: 1800 },
        { discipline: 'کراسفیت بزرگسالان و نوجوانان', price: 'یک میلیون و هشتصد هزار تومان', priceNum: 1800 },
        { discipline: 'بوکس', price: 'یک میلیون و هشتصد هزار تومان', priceNum: 1800 },
        { discipline: 'ژیمناستیک', price: 'یک میلیون و پانصد هزار تومان', priceNum: 1500 },
        { discipline: 'موی تای بانوان', price: 'یک میلیون و پانصد هزار تومان', priceNum: 1500 }
      ],
      supportPhone: '+989016399804',
      baleLink: 'https://ble.ir/ArsalanDojosportsacademy',
      baleChannelId: '@ArsalanDojosportsacademy',
      address: 'تهران، باغستان، خادم‌آباد، میدان خاتم‌النبیین، جنب فروشگاه ۷'
    };
    cache.set('public:payment', payload, 300000);
  }
  ctx.json(payload);
});

/* --------------------------- ویترین افتخارات مربیان --------------------------- */

app.get('/api/honours-showcase', (ctx) => {
  ctx.res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  let items = cache.get('honours:showcase');
  if (!items) {
    const rows = db.all("SELECT id, data, created_at FROM academy_records WHERE kind = 'coaches' ORDER BY id DESC LIMIT 30");
    const parsed = rows.map((r) => {
      let data = {};
      try { data = JSON.parse(r.data || '{}'); } catch { data = {}; }
      return { id: r.id, data };
    });
    const coachIds = [...new Set(parsed.map((p) => Number(p.data.coach_id)).filter((id) => Number.isSafeInteger(id) && id > 0))];
    const coachMap = new Map();
    if (coachIds.length) {
      const ph = coachIds.map(() => '?').join(',');
      for (const c of db.all(`SELECT id, full_name, discipline, style, avatar_color FROM users WHERE id IN (${ph})`, ...coachIds)) {
        coachMap.set(c.id, c);
      }
    }
    items = parsed.map(({ id, data }) => {
      const coach = data.coach_id ? coachMap.get(Number(data.coach_id)) || null : null;
      return {
        id,
        title: data.title || 'افتخار مربی',
        discipline: data.discipline || (coach && (coach.discipline || coach.style)) || 'عمومی',
        bio: data.bio || '',
        honours: data.honours || '',
        video_url: isSafeExternalHttpsUrl(data.video_url) ? data.video_url : '',
        coach_name: coach ? coach.full_name : 'مربی آکادمی',
        avatar_color: (coach && coach.avatar_color) || '#c9a462'
      };
    });
    cache.set('honours:showcase', items, 30000);
  }
  ctx.json({ ok: true, items });
});

/* --------------------------- سوالات متداول --------------------------- */

app.get('/api/faq', (ctx) => {
  ctx.res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
  let payload = cache.get('public:faq');
  if (!payload) {
    payload = {
      ok: true,
      faqs: [
        {
          q: 'شهریه ماهانه چقدر است؟',
          a: 'کاراته جوانان و بزرگسالان: یک میلیون و نهصد هزار تومان · کاراته نونهالان، کراسفیت کودک، کراسفیت بزرگسالان و نوجوانان و بوکس: یک میلیون و هشتصد هزار تومان · ژیمناستیک و موی تای بانوان: یک میلیون و پانصد هزار تومان.'
        },
        {
          q: 'چطور می‌توانم شهریه را پرداخت کنم؟',
          a: 'مبلغ شهریه را به شماره کارت ۶۲۱۹-۸۶۱۹-۳۸۹۸-۶۲۷۹ به نام نوید احمدی (آقایان) یا ۶۲۱۹-۸۶۱۹-۰۳۴۱-۷۳۳۴ به نام خانم توکلی شانجانی (بانوان) واریز کنید و رسید آن را از بخش «ارسال فیش واریزی» در پنل کاربری ثبت نمایید؛ در صورت نیاز با مدیریت یا کانال بله @ArsalanDojosportsacademy در ارتباط باشید.'
        },
        {
          q: 'ساعت کلاس‌های باشگاه چگونه است؟',
          a: 'روزها و ساعات فقط از برنامهٔ ثبت‌شده توسط مربی در بخش «زمان‌بندی کلاس‌ها» مشخص می‌شود. اگر برنامه‌ای ثبت نشده باشد، با باشگاه تماس بگیرید.'
        },
        {
          q: 'آیا امکان شرکت در جلسه آزمایشی وجود دارد؟',
          a: 'هماهنگی جلسه آزمایشی فقط با تأیید مدیر باشگاه انجام می‌شود.'
        },
        {
          q: 'آیا امکان تغییر رشته وجود دارد؟',
          a: 'بله، شما می‌توانید با هماهنگی مربی و اطلاع به مدیریت باشگاه، رشته ورزشی خود را تغییر دهید. برای اطلاع‌رسانی از طریق کانال بله @ArsalanDojosportsacademy نیز در دسترس هستیم.'
        },
        {
          q: 'چگونه جدول پیشرفت من پر می‌شود؟',
          a: 'جدول پیشرفت ماهانه توسط مربی و بر اساس عملکرد شما در تمرینات پر می‌شود. شاخص‌هایی مانند استقامت، قدرت، تکنیک، انضباط و انعطاف به همراه آیتم‌های تخصصی مربی هر ماه ارزیابی و نمره‌دهی می‌شوند.'
        },
        {
          q: 'اگر تمرین را نتوانم به‌موقع انجام دهم چه کنم؟',
          a: 'در صورت عدم امکان انجام تمرین در مهلت مقرر، می‌توانید از طریق یادداشت در پنل کاربری یا هماهنگی با مربی موضوع را اطلاع دهید تا مهلت تمدید یا برنامه جایگزین ارائه شود.'
        }
      ]
    };
    cache.set('public:faq', payload, 300000);
  }
  ctx.json(payload);
});

/* --------------------------- ثبت‌نام و ورود --------------------------- */

const DEFAULT_GOOGLE_CLIENT_ID = '5918828036-9eq5ut53ujmrub4i1t7039gep5s9a6vi.apps.googleusercontent.com';
const PUBLIC_GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID).trim() || DEFAULT_GOOGLE_CLIENT_ID;
const ALLOWED_GOOGLE_CLIENT_IDS = new Set(
  String(process.env.GOOGLE_CLIENT_IDS || process.env.GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

async function verifyGoogleIdToken(idToken) {
  const token = String(idToken || '').trim();
  if (!token || token.length > 4096) {
    throw Object.assign(new Error('توکن گوگل معتبر نیست'), { status: 400 });
  }
  const baseUrl = String(process.env.ARSLAN_GOOGLE_VERIFY_URL || 'https://oauth2.googleapis.com/tokeninfo').trim();
  const sep = baseUrl.includes('?') ? '&' : '?';
  const url = `${baseUrl}${sep}id_token=${encodeURIComponent(token)}`;
  let res;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
  } catch (err) {
    throw Object.assign(new Error('امکان تایید حساب گوگل در سرور وجود ندارد؛ اتصال اینترنت را بررسی کنید'), { status: 502 });
  }
  let info = {};
  try { info = await res.json(); } catch { info = {}; }
  if (!res.ok || !info || info.error) {
    throw Object.assign(new Error('توکن گوگل نامعتبر یا منقضی شده است'), { status: 401 });
  }
  const iss = info.iss !== undefined ? String(info.iss).trim() : '';
  if ((info.iss !== undefined || !process.env.ARSLAN_GOOGLE_VERIFY_URL) &&
      iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
    throw Object.assign(new Error('صادرکننده توکن گوگل معتبر نیست'), { status: 401 });
  }
  const aud = String(info.aud || '').trim();
  if (!ALLOWED_GOOGLE_CLIENT_IDS.has(aud)) {
    throw Object.assign(new Error('توکن گوگل متعلق به این برنامه نیست'), { status: 401 });
  }
  const verified = info.email_verified === true || info.email_verified === 'true';
  const email = String(info.email || '').trim().toLowerCase();
  if (!verified || !email) {
    throw Object.assign(new Error('جیمیل حساب گوگل تایید نشده است'), { status: 401 });
  }
  if ((!info.exp && !process.env.ARSLAN_GOOGLE_VERIFY_URL) ||
      (info.exp && Number(info.exp) * 1000 < Date.now() - 60000)) {
    throw Object.assign(new Error('اعتبار ورود گوگل منقضی شده است؛ لطفاً دوباره تلاش کنید'), { status: 401 });
  }
  return {
    email,
    name: sanitize(String(info.name || '')).slice(0, 120)
  };
}

function doRegister(ctx, b) {
  const full_name = sanitize(String(b.full_name || ''));
  const username = String(b.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
  const password = b.password;

  if (full_name.length < 3) return 'نام و نام خانوادگی را کامل وارد کنید';
  if (!/^[a-zA-Z0-9._-]{3,20}$/.test(username)) return 'نام کاربری باید انگلیسی، بدون فاصله و حداقل ۳ حرف باشد';
  if (db.findByUsername(username)) return 'این نام کاربری قبلاً ثبت شده است';
  let email = null;
  if (b.email !== undefined && b.email !== null && String(b.email).trim() !== '') {
    try {
      email = db.normalizeEmail(b.email);
    } catch (err) {
      return err.message || 'آدرس جیمیل معتبر نیست';
    }
    if (email && db.findByEmail(email)) return 'این جیمیل قبلاً ثبت شده است';
  }
  const pwErr = validateNewPassword(password, { username });
  if (pwErr) return pwErr;
  if (b.phone && !/^[0-9+\-\s]{7,15}$/.test(String(b.phone))) return 'شماره موبایل معتبر نیست';
  if (password !== b.password2) return 'تکرار رمز عبور مطابقت ندارد';

  const user = db.createUser({
    full_name,
    username,
    email,
    password,
    phone: b.phone ? sanitize(String(b.phone), 20) : null,
    gender: b.gender ? sanitize(String(b.gender), 20) : null,
    birth_date: b.birth_date || null,
    blood_group: b.blood_group ? sanitize(String(b.blood_group), 10) : null,
    age: b.age,
    weight_kg: b.weight_kg,
    height_cm: b.height_cm,
    belt: db.isKarateDiscipline(b.discipline || b.style) ? (b.belt ? sanitize(String(b.belt), 40) : 'سفید') : null,
    discipline: b.discipline || b.style ? sanitize(String(b.discipline || b.style), 60) : null,
    style: b.discipline || b.style ? sanitize(String(b.discipline || b.style), 60) : null,
    experience: b.experience ? sanitize(String(b.experience), 160) : null,
    join_date: new Date().toISOString().slice(0, 10)
  }, 'member');

  authSession.signIn(ctx, user.id, SITE, app.cookieName);
  db.touchUserPresence(user.id, true);

  db.pushNotification(user.id, {
    type: 'welcome',
    title: 'حساب شما ساخته شد',
    body: 'برنامه‌های تمرینی مربی و اطلاعیه‌های باشگاه در همین پنل ثبت می‌شود.'
  });
  for (const coach of db.all("SELECT id, full_name FROM users WHERE role = 'coach' AND active = 1")) {
    db.pushNotification(coach.id, {
      type: 'new_member',
      title: 'ثبت‌نام شاگرد جدید',
      body: `${full_name} (@${username}) در سایت ثبت‌نام کرد.`
    });
    db.logActivity(coach.id, coach.full_name, 'ثبت‌نام جدید دریافت شد', `${full_name} (@${username})`);
  }
  for (const plan of db.all('SELECT * FROM plans WHERE verified=1 AND target_all = 1')) {
    db.run('INSERT OR IGNORE INTO plan_assignments (plan_id, user_id, status, assigned_at) VALUES (?,?,?,?)',
      plan.id, user.id, 'todo', db.now());
  }
  return null;
}

app.post('/api/register', (ctx) => {
  const ip = getClientIp(ctx.req);
  if (!rateLimit('reg-api:' + ip, 12, 600000)) {
    return bad(ctx, 'تعداد ثبت‌نام بیش از حد — لطفاً ۱۰ دقیقه صبر کنید', 429);
  }
  const b = ctx.body || {};
  if (isBotTrapTriggered(b)) {
    logSecurityEvent('honeypot_triggered', { scope: 'member', ip, route: '/api/register', method: 'POST', status: 400 });
    return bad(ctx, 'درخواست نامعتبر است', 400);
  }
  const err = doRegister(ctx, b);
  if (err) return bad(ctx, err);
  ctx.json({ ok: true, user: db.publicUser(db.findByUsername(String(b.username || '').trim().toLowerCase())) });
});

/* ثبت‌نام مستقیم (فرم HTML → ریدایرکت) — مرورگر خودش کوکی رو مدیریت می‌کنه */
app.post('/register', (ctx) => {
  const ip = getClientIp(ctx.req);
  if (!rateLimit('reg:' + ip, 5, 600000)) {
    ctx.redirect('/?error=' + encodeURIComponent('تعداد ثبت‌نام بیش از حد — لطفاً ۱۰ دقیقه صبر کنید'));
    return;
  }
  const b = ctx.body || {};
  if (isBotTrapTriggered(b)) {
    logSecurityEvent('honeypot_triggered', { scope: 'member', ip, route: '/register', method: 'POST', status: 400 });
    ctx.redirect('/?error=' + encodeURIComponent('درخواست نامعتبر است'));
    return;
  }
  const err = doRegister(ctx, b);
  if (err) {
    ctx.redirect('/?error=' + encodeURIComponent(err));
    return;
  }
  ctx.redirect('/panel');
});

app.post('/login', (ctx) => {
  const ip = getClientIp(ctx.req);
  if (!rateLimit('login:' + ip, 10, 300000)) {
    logSecurityEvent('rate_limited', { scope: 'member', ip, route: '/login', method: 'POST', status: 429 });
    ctx.redirect('/?error=' + encodeURIComponent('تعداد تلاش بیش از حد — لطفاً ۵ دقیقه صبر کنید'));
    return;
  }
  const b = ctx.body || {};
  if (isBotTrapTriggered(b)) {
    logSecurityEvent('honeypot_triggered', { scope: 'member', ip, route: '/login', method: 'POST', status: 400 });
    ctx.redirect('/?error=' + encodeURIComponent('درخواست نامعتبر است'));
    return;
  }
  const uname = String(b.username || '').trim().toLowerCase();
  const lock = isAccountLocked('member', uname);
  if (lock.locked) {
    logSecurityEvent('login_blocked_locked', { scope: 'member', username: uname, ip, route: '/login', status: 429 });
    ctx.redirect('/?error=' + encodeURIComponent('این حساب موقتاً به دلیل تلاش ناموفق متعدد قفل شده است؛ لطفاً ۱۵ دقیقه بعد تلاش کنید'));
    return;
  }
  const u = db.findByUsername(uname);
  const passwordOk = (u && u.role === 'member')
    ? db.verifyPasswordWithDigitFallback(b.password, u.password_hash, u.password_salt)
    : db.dummyVerifyPassword(b.password);
  if (!passwordOk) {
    recordFailedLogin('member', uname, { ip });
    logSecurityEvent('login_failed', { scope: 'member', username: uname, ip, route: '/login', status: 401 });
    ctx.redirect('/?error=' + encodeURIComponent('نام کاربری یا رمز عبور اشتباه است'));
    return;
  }
  if (!u.active) {
    ctx.redirect('/?error=' + encodeURIComponent('حساب شما غیرفعال است'));
    return;
  }
  clearFailedLogins('member', uname);
  authSession.signIn(ctx, u.id, SITE, app.cookieName);
  u.last_seen_at = db.touchUserPresence(u.id, true);
  db.logActivity(u.id, u.full_name, 'وارد پنل کاربری شد', null);
  logSecurityEvent('login_success', { scope: 'member', userId: u.id, ip, route: '/login', status: 302 });
  ctx.redirect('/panel');
});

app.post('/api/login', (ctx) => {
  const ip = getClientIp(ctx.req);
  if (!rateLimit('login-api:' + ip, 12, 300000)) {
    logSecurityEvent('rate_limited', { scope: 'member', ip, route: '/api/login', method: 'POST', status: 429 });
    return bad(ctx, 'تعداد تلاش بیش از حد — لطفاً ۵ دقیقه صبر کنید', 429);
  }
  const body = ctx.body || {};
  if (isBotTrapTriggered(body)) {
    logSecurityEvent('honeypot_triggered', { scope: 'member', ip, route: '/api/login', method: 'POST', status: 400 });
    return bad(ctx, 'درخواست نامعتبر است', 400);
  }
  const { username, password } = body;
  const uname = String(username || '').trim().toLowerCase();
  const lock = isAccountLocked('member', uname);
  if (lock.locked) {
    logSecurityEvent('login_blocked_locked', { scope: 'member', username: uname, ip, route: '/api/login', status: 429 });
    return bad(ctx, 'این حساب موقتاً به دلیل تلاش ناموفق متعدد قفل شده است؛ لطفاً ۱۵ دقیقه بعد تلاش کنید', 429);
  }
  const u = db.findByUsername(uname);
  const passwordOk = (u && u.role === 'member')
    ? db.verifyPasswordWithDigitFallback(password, u.password_hash, u.password_salt)
    : db.dummyVerifyPassword(password);
  if (!passwordOk) {
    recordFailedLogin('member', uname, { ip });
    logSecurityEvent('login_failed', { scope: 'member', username: uname, ip, route: '/api/login', status: 401 });
    return bad(ctx, 'نام کاربری یا رمز عبور اشتباه است', 401);
  }
  if (!u.active) return bad(ctx, 'حساب کاربری شما غیرفعال است؛ با مربی تماس بگیرید', 403);
  clearFailedLogins('member', uname);
  authSession.signIn(ctx, u.id, SITE, app.cookieName);
  u.last_seen_at = db.touchUserPresence(u.id, true);
  db.logActivity(u.id, u.full_name, 'وارد پنل کاربری شد', null);
  logSecurityEvent('login_success', { scope: 'member', userId: u.id, ip, route: '/api/login', status: 200 });
  ctx.json({
    ok: true,
    user: db.publicUser(u),
    ...(typeof password === 'string' && password.length < 8 ? { password_upgrade_recommended: true } : {})
  });
});

app.post('/api/auth/google', async (ctx) => {
  const ip = getClientIp(ctx.req);
  if (!rateLimit('google-auth:' + ip, 30, 300000)) {
    return bad(ctx, 'تعداد تلاش بیش از حد — لطفاً چند دقیقه صبر کنید', 429);
  }
  const { idToken } = ctx.body || {};
  let verified;
  try {
    verified = await verifyGoogleIdToken(idToken);
  } catch (err) {
    logSecurityEvent('google_login_failed', { scope: 'member', ip, route: '/api/auth/google', status: (err && err.status) || 401 });
    return bad(ctx, (err && err.message) || 'خطا در ورود با گوگل', (err && err.status) || 401);
  }
  const u = db.findByEmail(verified.email);
  if (!u) {
    return ctx.json({
      ok: true,
      registered: false,
      email: verified.email,
      name: verified.name
    });
  }
  if (u.role !== 'member') {
    return bad(ctx, 'این جیمیل به پنل مربی یا مدیریت متصل است؛ لطفاً با نام کاربری وارد شوید', 403);
  }
  if (!u.active) {
    return bad(ctx, 'حساب کاربری شما غیرفعال است؛ با مربی تماس بگیرید', 403);
  }
  authSession.signIn(ctx, u.id, SITE, app.cookieName);
  u.last_seen_at = db.touchUserPresence(u.id, true);
  db.logActivity(u.id, u.full_name, 'با گوگل وارد پنل کاربری شد', verified.email);
  logSecurityEvent('google_login_success', { scope: 'member', userId: u.id, ip, route: '/api/auth/google', status: 200 });
  ctx.json({
    ok: true,
    registered: true,
    redirect: '/panel',
    user: db.publicUser(u)
  });
});

app.post('/api/logout', (ctx) => {
  const u = member(ctx);
  if (u && !u.impersonated) db.clearUserPresence(u.id);
  authSession.signOut(ctx, app.cookieName, SITE);
  ctx.json({ ok: true });
});

app.get('/api/sessions', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  const sessions = db.listUserSessions(u.id, SITE, ctx.cookies[app.cookieName]);
  ctx.json({ ok: true, sessions });
});

app.delete('/api/sessions/:id', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  if (u.impersonated) return bad(ctx, 'این عملیات در حالت مشاهدهٔ مربی مجاز نیست', 403);
  const removed = db.revokeUserSessionById(u.id, SITE, ctx.params.id);
  if (!removed) return bad(ctx, 'نشست پیدا نشد', 404);
  logSecurityEvent('session_revoked', { scope: 'member', userId: u.id, ip: getClientIp(ctx.req), route: '/api/sessions/:id', status: 200 });
  ctx.json({ ok: true, removed });
});

app.post('/api/sessions/revoke-others', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  if (u.impersonated) return bad(ctx, 'این عملیات در حالت مشاهدهٔ مربی مجاز نیست', 403);
  const removed = db.revokeOtherSessions(u.id, SITE, ctx.cookies[app.cookieName]);
  logSecurityEvent('sessions_revoked_others', { scope: 'member', userId: u.id, ip: getClientIp(ctx.req), route: '/api/sessions/revoke-others', count: removed, status: 200 });
  ctx.json({ ok: true, removed });
});

app.post('/api/presence', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  const status = ctx.body && ctx.body.status === 'offline' ? 'offline' : 'online';
  let lastSeen = u.last_seen_at || null;
  if (!u.impersonated) {
    if (status === 'offline') {
      db.clearUserPresence(u.id);
      lastSeen = null;
    } else {
      lastSeen = db.touchUserPresence(u.id, true);
    }
  }
  ctx.json({ ok: true, is_online: db.isUserOnline(lastSeen), last_seen_at: lastSeen });
});

app.get('/api/me', (ctx) => {
  const u = member(ctx);
  if (!u) return ctx.json({ ok: false, user: null });
  const j = todayJalali();
  ctx.json({
    ok: true,
    user: db.publicUser(u),
    unread: db.unreadCount(u.id),
    unreadAnnouncements: db.announcementsFor(u.id).filter((a) => !a.read).length,
    pending: db.get('SELECT COUNT(*) AS c FROM plan_assignments WHERE verified=1 AND plan_id IN (SELECT id FROM plans WHERE verified=1) AND user_id = ? AND status != ?', u.id, 'done').c,
    today: formatJalali(new Date()),
    jalali: { year: j.jy, month: j.jm, day: j.jd, monthName: JALALI_MONTHS[j.jm - 1] },
    care: db.memberCareStatus(u.id, j.jy, j.jm, j.jd)
  });
});

app.put('/api/me', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  if (u.impersonated) return bad(ctx, 'برای ویرایش پروفایل باید مستقیماً وارد حساب خود شوید', 403);
  const b = ctx.body || {};
  if (b.phone && !/^[0-9+\-\s]{7,15}$/.test(String(b.phone))) return bad(ctx, 'شماره موبایل معتبر نیست');
  const effDisc = b.discipline !== undefined
    ? sanitize(String(b.discipline), 60)
    : (b.style !== undefined ? sanitize(String(b.style), 60) : (u.discipline || u.style || ''));
  const updated = db.updateUser(u.id, {
    full_name: b.full_name !== undefined ? sanitize(String(b.full_name), 120) : undefined,
    email: b.email,
    phone: b.phone !== undefined ? sanitize(String(b.phone), 20) : undefined,
    gender: b.gender !== undefined ? sanitize(String(b.gender), 20) : undefined,
    birth_date: b.birth_date,
    blood_group: b.blood_group !== undefined ? sanitize(String(b.blood_group), 10) : undefined,
    age: b.age,
    weight_kg: b.weight_kg,
    height_cm: b.height_cm,
    belt: db.isKarateDiscipline(effDisc) ? (b.belt !== undefined ? sanitize(String(b.belt), 40) : undefined) : null,
    style: b.discipline !== undefined || b.style !== undefined ? sanitize(String(b.discipline || b.style), 60) : undefined,
    discipline: b.discipline !== undefined ? sanitize(String(b.discipline), 60) : undefined,
    experience: b.experience !== undefined ? sanitize(String(b.experience), 160) : undefined
  });
  ctx.json({ ok: true, user: db.publicUser(updated) });
});

app.get('/api/me/insurance', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  const ins = db.getUserInsurance(u.id);
  ctx.json({ ok: true, ...(ins || { has_insurance: false, file_data: null, file_name: null, storage_url: null, updated_at: null }) });
});

function saveInsuranceHandler(ctx) {
  const u = needMember(ctx);
  if (!u) return;
  if (u.impersonated) return bad(ctx, 'برای تغییر فایل بیمه ورزشی باید مستقیماً وارد حساب خود شوید', 403);
  if (!rateLimit('ins-up:' + u.id, 15, 300000)) return bad(ctx, 'تعداد ارسال فایل بیش از حد است؛ کمی صبر کنید', 429);
  const b = ctx.body || {};
  const fileData = String(b.file_data || '').trim();
  if (!fileData) return bad(ctx, 'لطفاً یک فایل انتخاب کنید');
  if (fileData.length > 2500000) {
    return bad(ctx, 'حجم فایل بیمه نباید بیشتر از ۱.۸ مگابایت باشد');
  }
  let parsed;
  try {
    parsed = storage.parseDataUrl(fileData, {
      allowedMimes: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'],
      maxBytes: 1850000
    });
  } catch (err) {
    return bad(ctx, 'فرمت فایل مجاز نیست؛ فقط تصویر (PNG، JPG، WEBP) یا PDF معتبر مجاز است');
  }
  const fileName = storage.sanitizeFileName(b.file_name || 'insurance-card', parsed.ext);
  const updated = db.setUserInsurance(u.id, { fileData, fileName });
  db.logActivity(u.id, u.full_name, 'فایل بیمه ورزشی ثبت کرد', fileName);
  ctx.json({ ok: true, user: db.publicUser(updated) });
}
app.post('/api/me/insurance', saveInsuranceHandler);
app.put('/api/me/insurance', saveInsuranceHandler);

app.delete('/api/me/insurance', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  if (u.impersonated) return bad(ctx, 'برای حذف فایل بیمه ورزشی باید مستقیماً وارد حساب خود شوید', 403);
  const updated = db.setUserInsurance(u.id, { fileData: null, fileName: null });
  db.logActivity(u.id, u.full_name, 'فایل بیمه ورزشی را حذف کرد', null);
  ctx.json({ ok: true, user: db.publicUser(updated) });
});

app.get('/api/me/photo', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  const photo = db.getUserPhoto(u.id);
  if (!photo || (!photo.buffer && !photo.photo_data)) return bad(ctx, 'عکس پروفایل ثبت نشده است', 404);
  if (photo.buffer) return ctx.binary(photo.buffer, photo.mime, { etag: photo.etag });
  ctx.image(photo.photo_data);
});

function savePhotoHandler(ctx) {
  const u = needMember(ctx);
  if (!u) return;
  if (u.impersonated) return bad(ctx, 'برای تغییر عکس پروفایل باید مستقیماً وارد حساب خود شوید', 403);
  if (!rateLimit('photo-up:' + u.id, 15, 300000)) return bad(ctx, 'تعداد تغییر عکس بیش از حد است؛ کمی صبر کنید', 429);
  const b = ctx.body || {};
  const photoData = String(b.photo_data || '').trim();
  if (!photoData) return bad(ctx, 'لطفاً یک تصویر انتخاب کنید');
  if (photoData.length > 1400000) {
    return bad(ctx, 'حجم عکس پروفایل نباید بیشتر از ۱ مگابایت باشد');
  }
  try {
    storage.parseDataUrl(photoData, {
      allowedMimes: ['image/png', 'image/jpeg', 'image/webp'],
      maxBytes: 1050000
    });
  } catch {
    return bad(ctx, 'فرمت تصویر مجاز نیست؛ فقط PNG، JPG یا WEBP معتبر مجاز است');
  }
  const updated = db.setUserPhoto(u.id, photoData);
  db.logActivity(u.id, u.full_name, 'عکس پروفایل خود را ذخیره کرد', null);
  ctx.json({ ok: true, user: db.publicUser(updated) });
}
app.post('/api/me/photo', savePhotoHandler);
app.put('/api/me/photo', savePhotoHandler);

app.delete('/api/me/photo', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  if (u.impersonated) return bad(ctx, 'برای حذف عکس پروفایل باید مستقیماً وارد حساب خود شوید', 403);
  const updated = db.setUserPhoto(u.id, null);
  db.logActivity(u.id, u.full_name, 'عکس پروفایل را حذف کرد', null);
  ctx.json({ ok: true, user: db.publicUser(updated) });
});

app.post('/api/password', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  if (u.impersonated) return bad(ctx, 'برای تغییر رمز عبور باید مستقیماً وارد حساب خود شوید', 403);
  if (!rateLimit('pass-mem:' + u.id + ':' + getClientIp(ctx.req), 8, 600000)) {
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

/* ------------------------------ تمرینات من ------------------------------- */

app.get('/api/plans', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  ctx.json({ ok: true, plans: db.plansForUser(u.id) });
});

app.put('/api/assignments/:id', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  if (!rateLimit('assign-upd:' + u.id, 60, 300000)) return bad(ctx, 'تعداد درخواست بیش از حد است؛ کمی صبر کنید', 429);
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه تمرین نامعتبر است');
  const { status, note } = ctx.body || {};
  if (!['todo', 'doing', 'done'].includes(status)) return bad(ctx, 'وضعیت نامعتبر');
  const cleanNote = note === undefined ? undefined : (note === null ? null : sanitize(String(note), 1000));
  const a = db.setAssignmentStatus(id, u.id, status, cleanNote);
  if (!a) return bad(ctx, 'تمرین پیدا نشد', 404);
  ctx.json({ ok: true, assignment: a });
});

/* --------------------------- جدول پیشرفت من ---------------------------- */

app.get('/api/progress', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  const year = parseYearParam(ctx.query.year, todayJalali().jy);
  if (year === null) return bad(ctx, 'سال شمسی معتبر نیست');
  const prog = db.progressYear(u.id, year);
  const reports = db.all('SELECT * FROM self_reports WHERE verified=1 AND user_id = ? AND year = ? ORDER BY month', u.id, year);
  const years = db.all('SELECT DISTINCT year FROM progress WHERE verified=1 AND user_id = ? ORDER BY year DESC', u.id).map((r) => r.year);
  if (!years.includes(year)) years.unshift(year);
  const history = db.all(
    'SELECT year, month, sessions, overall, endurance, strength, technique, flexibility, discipline, weight_kg FROM progress WHERE verified=1 AND user_id = ? ORDER BY year, month',
    u.id
  ).map((r) => ({ ...r, overall: db.computeOverall(r) }));
  const examItemScores = db.all(`
    SELECT s.id, s.item_id, s.year, s.month, s.score, s.note, s.updated_at,
           i.title AS item_title, i.max_score, i.discipline
    FROM coach_exam_scores s
    JOIN coach_exam_items i ON i.id = s.item_id
    WHERE s.user_id = ? AND s.year = ? AND i.active = 1
    ORDER BY s.month ASC, i.sort_order ASC, i.id ASC
  `, u.id, year);
  ctx.json({ ok: true, year, years, progress: prog.months, selfReports: reports, history, examItemScores });
});

app.post('/api/self-report', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  if (!rateLimit('self-rep:' + u.id, 20, 600000)) return bad(ctx, 'تعداد ثبت خودارزیابی بیش از حد است؛ کمی صبر کنید', 429);
  const b = ctx.body || {};
  const year = b.year === undefined ? todayJalali().jy : Number(b.year);
  const month = b.month === undefined ? todayJalali().jm : Number(b.month);
  const sessions = b.sessions === '' || b.sessions === null || b.sessions === undefined ? NaN : Number(b.sessions);
  if (!Number.isInteger(year) || year < 1200 || year > 1600 || !Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(sessions) || sessions < 0 || sessions > 31) {
    return bad(ctx, 'سال، ماه و تعداد جلسات معتبر را وارد کنید');
  }
  const feeling = b.feeling ? sanitize(String(b.feeling), 40) : null;
  const note = b.note ? sanitize(String(b.note), 1000) : null;
  const row = db.saveSelfReport({
    user_id: u.id, year, month,
    sessions,
    feeling,
    note
  });
  ctx.json({ ok: true, report: row });
});

/* ------------------------------ اطلاعیه‌ها ------------------------------ */

app.get('/api/announcements', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  ctx.json({ ok: true, announcements: db.announcementsFor(u.id) });
});

app.post('/api/announcements/:id/read', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه اطلاعیه نامعتبر است');
  const allowed = db.get(
    `SELECT a.id FROM announcements a
     LEFT JOIN announcement_targets t ON t.announcement_id = a.id AND t.user_id = ?
     WHERE a.id = ? AND a.verified = 1 AND (a.target_all = 1 OR t.user_id IS NOT NULL)`,
    u.id, id
  );
  if (!allowed) return bad(ctx, 'اطلاعیه پیدا نشد', 404);
  db.markAnnouncementRead(id, u.id);
  ctx.json({ ok: true });
});

app.get('/api/notifications', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  ctx.json({ ok: true, notifications: db.notificationsFor(u.id, 40), unread: db.unreadCount(u.id) });
});

app.post('/api/notifications/read', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  db.markNotificationsRead(u.id);
  ctx.json({ ok: true, unread: 0 });
});

app.post('/api/notifications/:id/read', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه اعلان نامعتبر است');
  const changed = db.markNotificationRead(id, u.id);
  ctx.json({ ok: true, changed, unread: db.unreadCount(u.id) });
});

/* -------------------------- فیش پرداخت شهریه -------------------------- */

app.get('/api/tuition/receipts', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  const j = todayJalali();
  ctx.json({
    ok: true,
    receipts: db.listTuitionReceipts({ user_id: u.id, limit: 30 }),
    currentPeriod: { year: j.jy, month: j.jm, day: j.jd, monthName: JALALI_MONTHS[j.jm - 1] },
    care: db.memberCareStatus(u.id, j.jy, j.jm, j.jd)
  });
});

app.get('/api/tuition/receipts/:id/image', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  const id = parseId(ctx.params.id);
  if (!id) return bad(ctx, 'شناسه فیش نامعتبر است');
  const item = db.getTuitionReceiptImage(id);
  if (!item || item.receipt.user_id !== u.id) return bad(ctx, 'تصویر فیش پیدا نشد', 404);
  if (item.buffer) return ctx.binary(item.buffer, item.mime, { etag: item.etag });
  if (item.dataUrl) return ctx.image(item.dataUrl);
  return bad(ctx, 'تصویر فیش پیدا نشد', 404);
});

app.post('/api/tuition/receipts', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  if (u.impersonated) return bad(ctx, 'برای ارسال فیش باید مستقیماً وارد حساب خود شوید', 403);
  if (!rateLimit('receipt:' + u.id, 15, 600000)) return bad(ctx, 'تعداد ارسال فیش بیش از حد است؛ کمی صبر کنید', 429);
  const b = ctx.body || {};
  const j = todayJalali();
  const year = b.year === undefined || b.year === '' ? j.jy : Number(enNum(b.year));
  const month = b.month === undefined || b.month === '' ? j.jm : Number(enNum(b.month));
  const amountRaw = enNum(String(b.amount_toman || '').replace(/[,\s٬]/g, ''));
  const amount_toman = Number(amountRaw);
  const rawTracking = sanitize(enNum(String(b.tracking_code || '').trim()), 64);
  let tracking_code = rawTracking;
  if (!tracking_code || tracking_code.toLowerCase() === 'auto') {
    tracking_code = `AD-${j.jy}${pad2(j.jm)}-${crypto.randomInt(100000, 999999)}`;
  } else if (tracking_code.length < 3) {
    return bad(ctx, 'شماره پیگیری در صورت وارد کردن دستی باید حداقل ۳ کاراکتر باشد');
  }
  const cardLast4Raw = b.card_last4 ? enNum(String(b.card_last4).trim()) : '';

  if (!Number.isInteger(year) || year < 1300 || year > 1600 || !Number.isInteger(month) || month < 1 || month > 12) {
    return bad(ctx, 'سال و ماه انتخابی معتبر نیست');
  }
  if (!Number.isInteger(amount_toman) || amount_toman < 1000 || amount_toman > 500000000) {
    return bad(ctx, 'مبلغ واریزی را به تومان و به شکل صحیح وارد کنید');
  }
  if (cardLast4Raw && !/^\d{4}$/.test(cardLast4Raw)) {
    return bad(ctx, '۴ رقم آخر کارت مبدأ باید دقیقاً ۴ عدد باشد');
  }

  let receipt_image = null;
  if (b.receipt_image !== undefined && b.receipt_image !== null && String(b.receipt_image).trim() !== '') {
    const img = String(b.receipt_image).trim();
    if (img.length > 1800000) {
      return bad(ctx, 'حجم تصویر فیش نباید بیشتر از ۱.۲ مگابایت باشد');
    }
    try {
      storage.parseDataUrl(img, {
        allowedMimes: ['image/png', 'image/jpeg', 'image/webp'],
        maxBytes: 1350000
      });
    } catch {
      return bad(ctx, 'فرمت تصویر فیش مجاز نیست؛ فقط PNG، JPG یا WEBP معتبر مجاز است');
    }
    receipt_image = img;
  }

  const note = b.note ? sanitize(String(b.note).trim(), 500) : null;
  const receipt = db.createTuitionReceipt({
    user_id: u.id,
    year,
    month,
    amount_toman,
    card_last4: cardLast4Raw || null,
    tracking_code,
    receipt_image,
    note
  });

  const amountFa = faNum(amount_toman.toLocaleString('en-US'));
  for (const adminUser of db.all('SELECT u.id FROM academy_admins a JOIN users u ON u.id = a.user_id WHERE u.active = 1')) {
    db.pushNotification(adminUser.id, {
      type: 'tuition',
      title: `فیش واریزی جدید از ${u.full_name}`,
      body: `${JALALI_MONTHS[month - 1]} ${faNum(year)} — ${amountFa} تومان (پیگیری: ${tracking_code})`
    });
  }
  db.logActivity(u.id, u.full_name, 'فیش واریزی شهریه ثبت کرد', `${JALALI_MONTHS[month - 1]} ${year}`);
  ctx.json({ ok: true, receipt }, 201);
});

app.get('/api/club', (ctx) => {
  const u = needMember(ctx);
  if (!u) return;
  // نمای سالانه باشگاه (فقط نمره کل؛ برای انگیزه و مقایسه سالم)
  const year = parseYearParam(ctx.query.year, todayJalali().jy);
  if (year === null) return bad(ctx, 'سال شمسی معتبر نیست');
  const rows = db.clubMatrix(year).map((r) => ({
    name: r.member.full_name,
    belt: r.member.belt,
    color: r.member.avatar_color,
    avg: r.avg,
    last: r.last_overall,
    me: r.member.id === u.id
  }));
  ctx.json({ ok: true, year, rows });
});

require('../shared/academy').mount(app, { role: 'member', user: member });

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`سایت شاگردان: http://localhost:${PORT}`);
  console.log(`دیتابیس: ${db.DB_PATH}`);
});

function closeGracefully() {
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
