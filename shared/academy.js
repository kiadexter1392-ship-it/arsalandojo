'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('./db');
const authSession = require('./auth-session');
const totp = require('./totp');
const schema = require('./academy-schema');
const { todayJalali, toJalali, enNum, parseAnyToIso, formatJalaliShort, formatJalaliDateTime, JALALI_MONTHS, faNum } = require('./jalali');
const { rateLimit, sanitize, getClientIp, parseId, isValidHostHeader } = require('./server');
const { isAccountLocked, recordFailedLogin, clearFailedLogins, logSecurityEvent, setSecurityEventSink, setSecurityAlertSink, setLockoutStore, validateNewPassword, isBotTrapTriggered } = require('./security');
const alerts = require('./alerts');
const backup = require('./backup');
setSecurityEventSink(db.recordSecurityEvent);
setSecurityAlertSink(alerts.maybeSendSecurityAlert);
setLockoutStore({ get: db.getLockout, set: db.setLockout, del: db.clearLockout });
const cache = require('./cache');
const SPORTS = ['کاراته','کراسفیت','بوکس','ژیمناستیک','موی تای'];
// Administrative operations never appear in student/coach services, even read-only.
const ADMIN_ONLY = new Set(['attendance','meetings','discounts']);
const PUBLIC = new Set(['sports','coaches','honours','competitions','classes','challenges','exams','products']);
const REF = { challenge_id: 'challenges', exam_id: 'exams', class_id: 'classes', product_id: 'products' };
const ADMIN_COOKIE = 'dojo_admin_session';
function coachDisc(actor) { return String(actor?.discipline || actor?.style || '').trim(); }
function fmtDateJalali(v) {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) return formatJalaliShort(String(v).slice(0, 10) + 'T12:00:00Z');
  return String(v);
}
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function transaction(fn) {
  db.execWithRetry('BEGIN IMMEDIATE');
  try { const result = fn(); db.db.exec('COMMIT'); return result; }
  catch (error) { db.db.exec('ROLLBACK'); throw error; }
}
function init() {
  db.execWithRetry(`
    CREATE TABLE IF NOT EXISTS academy_admins (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS academy_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, user_id INTEGER REFERENCES users(id),
      slot TEXT, data TEXT NOT NULL, author_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(kind, slot));
    CREATE INDEX IF NOT EXISTS academy_kind ON academy_records(kind, user_id);
    CREATE TABLE IF NOT EXISTS academy_links (record_id INTEGER NOT NULL REFERENCES academy_records(id) ON DELETE CASCADE,
      target_id INTEGER NOT NULL REFERENCES academy_records(id) ON DELETE RESTRICT, PRIMARY KEY(record_id,target_id));
    CREATE TABLE IF NOT EXISTS academy_record_people (record_id INTEGER NOT NULL REFERENCES academy_records(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT, PRIMARY KEY(record_id,user_id));
    CREATE TABLE IF NOT EXISTS academy_audit (id INTEGER PRIMARY KEY, actor_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL, record_id INTEGER, kind TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS coach_invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_hash TEXT NOT NULL UNIQUE,
      code_prefix TEXT NOT NULL,
      label TEXT,
      discipline TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      used_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_coach_invites_hash ON coach_invites(code_hash);
  `);
}
init();

function hashInviteCode(code) {
  return crypto.createHash('sha256').update(String(code || '').trim().toUpperCase()).digest('hex');
}

function inviteStatus(row, nowIso = db.now()) {
  if (row.used_at) return 'استفاده‌شده';
  if (row.revoked_at) return 'لغوشده';
  if (row.expires_at <= nowIso) return 'منقضی';
  return 'فعال';
}

function ensureBootstrapAdmin() {
  const username = String(process.env.ADMIN_USERNAME || '').trim();
  const password = process.env.ADMIN_PASSWORD;
  const full_name = sanitize(String(process.env.ADMIN_NAME || 'مدیریت باشگاه').trim(), 120) || 'مدیریت باشگاه';
  if (!username || typeof password !== 'string' || !password) return null;
  if (!/^[-a-zA-Z0-9._]{3,30}$/.test(username) || password.length < 8 || password.length > 512) return null;
  return transaction(() => {
    const existing = db.findByUsername(username);
    if (!existing) {
      const user = db.createUser({ username, password, full_name }, 'coach');
      db.run('INSERT OR IGNORE INTO academy_admins(user_id) VALUES (?)', user.id);
      db.logActivity(user.id, user.full_name, 'ایجاد حساب مدیریت از پیکربندی سرور', username);
      return user;
    }
    const isAdmin = !!db.get('SELECT user_id FROM academy_admins WHERE user_id=?', existing.id);
    if (isAdmin && process.env.ADMIN_SYNC_PASSWORD === '1' && !db.verifyPassword(password, existing.password_hash, existing.password_salt)) {
      db.setPassword(existing.id, password);
      db.logActivity(existing.id, existing.full_name, 'همگام‌سازی رمز مدیریت از پیکربندی سرور', username);
    }
    return existing;
  });
}

function registerCoachWithInvite(rawCode, payload) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (code.length < 6 || code.length > 64 || !/^[A-Z0-9_-]+$/.test(code)) {
    fail('کد مخصوص مربی معتبر نیست');
  }
  const b = payload && typeof payload === 'object' ? payload : {};
  const full_name = sanitize(String(b.full_name || '').trim(), 120);
  const username = String(b.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
  const password = b.password;
  if (full_name.length < 3) fail('نام و نام خانوادگی کامل را وارد کنید');
  if (!/^[a-zA-Z0-9._-]{3,20}$/.test(username)) fail('نام کاربری باید انگلیسی، بدون فاصله و بین ۳ تا ۲۰ حرف باشد');
  const pwErr = validateNewPassword(password, { username });
  if (pwErr) fail(pwErr);
  if (b.password2 !== undefined && password !== b.password2) fail('تکرار رمز عبور مطابقت ندارد');
  const phone = b.phone ? sanitize(String(b.phone).trim(), 20) : null;
  if (phone && !/^[+0-9\s-]{7,20}$/.test(phone)) fail('شماره تماس معتبر نیست');
  const style = b.style ? sanitize(String(b.style).trim(), 60) : null;

  return transaction(() => {
    const ts = db.now();
    const invite = db.get('SELECT * FROM coach_invites WHERE code_hash = ?', hashInviteCode(code));
    if (!invite) fail('کد مخصوص مربی معتبر نیست', 401);
    if (invite.revoked_at) fail('این کد دعوت لغو شده است', 403);
    if (invite.used_at) fail('این کد دعوت قبلاً استفاده شده است', 409);
    if (invite.expires_at <= ts) fail('مهلت اعتبار این کد به پایان رسیده است', 400);
    if (db.findByUsername(username)) fail('این نام کاربری قبلاً ثبت شده است', 409);

    let discipline = invite.discipline || (b.discipline ? sanitize(String(b.discipline).trim(), 60) : null);
    if (discipline && !SPORTS.includes(discipline)) fail('رشته ورزشی معتبر نیست');
    if (invite.discipline && b.discipline && String(b.discipline).trim() && String(b.discipline).trim() !== invite.discipline) {
      fail(`این کد فقط برای رشتهٔ ${invite.discipline} صادر شده است`);
    }

    const claim = db.run(
      'UPDATE coach_invites SET used_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?',
      ts, invite.id, ts
    );
    if (!claim || Number(claim.changes) !== 1) fail('این کد دعوت قبلاً استفاده شده است', 409);

    const user = db.createUser({
      full_name,
      username,
      password,
      phone,
      discipline: discipline || null,
      style: style || discipline || null,
      join_date: ts.slice(0, 10)
    }, 'coach');

    db.run('UPDATE coach_invites SET used_by = ? WHERE id = ?', user.id, invite.id);
    db.logActivity(user.id, user.full_name, 'ثبت‌نام مربی با کد مخصوص', invite.code_prefix);
    db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)', user.id, 'coach_register_invite', invite.id, 'coach_invites', ts);
    return user;
  });
}
function record(id, kind) {
  if (!Number.isSafeInteger(Number(id)) || Number(id)<1) fail('شناسه نامعتبر است');
  const row = db.get('SELECT * FROM academy_records WHERE id=?', Number(id));
  if (!row || (kind && row.kind !== kind)) fail('رکورد مرجع پیدا نشد', 404);
  return { ...row, data: JSON.parse(row.data) };
}
function records(kind, userId) {
  const rows=userId===undefined?db.all('SELECT * FROM academy_records WHERE kind=? ORDER BY id DESC',kind):db.all('SELECT * FROM academy_records WHERE kind=? AND user_id=? ORDER BY id DESC',kind,userId);
  return rows.map(r => ({ ...r, data: JSON.parse(r.data) }));
}
function staff(role) { return role === 'coach' || role === 'admin'; }
function canRead(kind, role) {
  if (!Object.hasOwn(schema, kind)) return false;
  if (role === 'admin') return true;
  if (ADMIN_ONLY.has(kind)) return false;
  return (role === 'coach' && !['nutrition','orders','invoices','coaches','sports','products'].includes(kind)) || role === 'member';
}
function visible(kind, actor, role) {
  if (!Object.hasOwn(schema, kind) || !canRead(kind, role)) fail('دسترسی مجاز نیست', 403);
  if (role === 'coach' && kind === 'evaluations') {
    const own = records(kind).filter(r => r.data.coach_id === actor.id);
    const groups = new Map();
    for (const r of own) {
      const key = `${r.data.year}/${r.data.month}`;
      const g = groups.get(key) || { period: key, count: 0, total: 0 };
      g.count++; g.total += r.data.score; groups.set(key, g);
    }
    // No individual reviews or names are revealed to the evaluated coach.
    return [...groups.values()].map(g => ({ period: g.period, count: g.count, average: g.total / g.count }));
  }
  const disc = role === 'coach' ? coachDisc(actor) : '';
  const own=role==='member' && !PUBLIC.has(kind);
  let rows = kind === 'monthly_scores' ? (own?db.all('SELECT * FROM progress WHERE verified=1 AND user_id=? ORDER BY year DESC,month DESC',actor.id):db.all('SELECT * FROM progress WHERE verified=1 ORDER BY year DESC,month DESC')).map(r => ({ id:r.id, user_id:r.user_id, data:{...r, overall:db.computeOverall(r)}, created_at:r.updated_at, updated_at:r.updated_at })) : records(kind,own?actor.id:undefined);
  if (role === 'coach' && disc) {
    if (kind === 'monthly_scores') {
      const allowedIds = new Set(db.all("SELECT id FROM users WHERE verified=1 AND role='member' AND COALESCE(discipline,style,'')=?", disc).map(u => u.id));
      rows = rows.filter(r => allowedIds.has(r.user_id));
    } else if (['honours','competitions','classes','challenges','exams'].includes(kind)) {
      rows = rows.filter(r => r.data.discipline === disc);
    } else if (kind === 'exam_results') {
      const allowedExamIds = new Set(records('exams').filter(e => e.data.discipline === disc).map(e => e.id));
      rows = rows.filter(r => allowedExamIds.has(r.data.exam_id));
    }
  }
  const coachNames=new Map();
  return rows.map(r => {
    const output = { id: r.id, data: { ...r.data }, created_at: r.created_at, updated_at: r.updated_at };
    if (r.data.coach_id) {
      if(!coachNames.has(r.data.coach_id))coachNames.set(r.data.coach_id,db.findById(r.data.coach_id)?.full_name || 'ثبت نشده');
      output.data.coach_name=coachNames.get(r.data.coach_id);
    }
    if (role === 'member' && kind === 'classes') delete output.data.member_ids;
    return output;
  });
}
function validate(kind, raw, actor, role) {
  const def = Object.hasOwn(schema, kind) ? schema[kind] : null;
  if (!def || !def.write.includes(role)) fail('اجازهٔ ثبت این بخش را ندارید', 403);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('فرم نامعتبر است');
  const data = {}, people = new Set(), links = new Set();
  for (const [key, field] of Object.entries(def.fields)) {
    let value = raw[key];
    if (field.type === 'checkbox') {
      if (value !== true && value !== false && value !== undefined) fail('مقدار تأیید نامعتبر است');
      value = value === true;
      if (field.required && !value) fail('تأیید رضایت لازم است');
    } else if (field.type === 'members') {
      value = value || [];
      if (!Array.isArray(value) || value.length > 500) fail('فهرست شاگردان معتبر نیست');
      value = [...new Set(value.map(Number))];
      for (const id of value) {
        const u = db.findById(id);
        if (!u || u.role !== 'member' || !u.active || !u.verified) fail('شاگرد کلاس معتبر نیست');
        people.add(id);
      }
    } else if (['number','member','coach','person',...Object.values(REF)].includes(field.type)) {
      if (value === '' || value === undefined || value === null) { if (field.required) fail(`${field.label} لازم است`); value = null; }
      else {
        value = Number(enNum(String(value)));
        if (!Number.isFinite(value)) fail(`${field.label} باید عدد باشد`);
        if (field.type === 'number') {
          if (value < field.min || value > field.max) fail(`${field.label} خارج از بازه است`);
          if (['year','month','top_rank','percent','quantity','stock','discount_percent','amount','price','age'].includes(key) && !Number.isInteger(value)) fail(`${field.label} باید صحیح باشد`);
        } else {
          if (!Number.isSafeInteger(value) || value < 1) fail('شناسه نامعتبر است');
          if (['member','coach','person'].includes(field.type)) {
            const u = db.findById(value);
            if (!u || !u.active || !u.verified || db.get('SELECT user_id FROM academy_admins WHERE user_id=?',u.id) || (field.type !== 'person' && u.role !== field.type)) fail(`${field.label} معتبر نیست`);
            people.add(value);
          } else { record(value, field.type); links.add(value); }
        }
      }
    } else {
      if (value !== undefined && value !== null && typeof value !== 'string') fail(`${field.label} معتبر نیست`);
      value = String(value || '').trim();
      if (value.length > (field.type === 'textarea' ? 5000 : 1000)) fail(`${field.label} طولانی است`);
      if (field.required && !value) fail(`${field.label} لازم است`);
      if (value && field.type === 'date') {
        value = parseAnyToIso(value);
      }
      if (value && field.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) fail('ساعت معتبر نیست');
      if (field.type === 'select' && !field.options.includes(value)) fail('گزینه معتبر نیست');
      if (field.type === 'sport' && !SPORTS.includes(value)) fail('رشته معتبر نیست');
      if (value && field.type === 'url') {
        if (key === 'image_url' && /^\/images\/[a-zA-Z0-9._/-]+$/.test(value) && !value.includes('..')) { /* local approved asset */ }
        else {
          let parsed; try { parsed = new URL(value); } catch { fail('نشانی وب معتبر نیست'); }
          if (parsed.protocol !== 'https:' || parsed.username || parsed.password) fail('فقط نشانی امن HTTPS مجاز است');
          if (['video_url','basics_url'].includes(key) && !['youtube.com','www.youtube.com','youtu.be'].includes(parsed.hostname)) fail('ویدیو باید لینک یوتیوب باشد');
        }
      }
      if (field.type === 'tel' && !/^[+\d\s-]{7,20}$/.test(enNum(value))) fail('تلفن معتبر نیست');
    }
    data[key] = value;
  }
  const disc = role === 'coach' ? coachDisc(actor) : '';
  if (role === 'coach' && disc) {
    if (['honours','competitions','classes','challenges','exams'].includes(kind) && data.discipline !== disc) {
      fail(`مربی فقط مجاز به ثبت اطلاعات در رشتهٔ ${disc} است`, 403);
    }
    if (kind === 'monthly_scores') {
      const target = db.findById(data.user_id);
      if (!target || (target.discipline || target.style || '') !== disc) {
        fail(`مربی فقط مجاز به ثبت نمره برای شاگردان رشتهٔ ${disc} است`, 403);
      }
    }
  }
  if (kind === 'coaches' && role === 'coach' && data.coach_id !== actor.id) fail('فقط معرفی خودتان قابل ثبت است',403);
  if (kind === 'classes') {
    if (data.starts_at >= data.ends_at) fail('ساعت پایان باید پس از شروع باشد');
    if (role === 'coach' && data.coach_id !== actor.id) fail('فقط کلاس‌های خودتان قابل ثبت است', 403);
    for (const mid of data.member_ids) {
      const mu = db.findById(mid);
      if ((mu.discipline || mu.style || '') !== data.discipline) {
        fail(`شاگرد ${mu.full_name} در رشتهٔ ${data.discipline} نیست و نمی‌تواند به این کلاس اضافه شود`);
      }
    }
  }
  if (kind === 'challenges' && data.starts_on > data.ends_on) fail('تاریخ پایان باید پس از شروع باشد');
  const today=new Date().toISOString().slice(0,10);
  if (['honours','attendance'].includes(kind) && data.event_date>today) fail('ثبت نتیجه یا حضور برای تاریخ آینده مجاز نیست');
  if (kind === 'monthly_scores') { const j=todayJalali(); if(data.year>j.jy||(data.year===j.jy&&data.month>j.jm))fail('نمرهٔ ماه آینده هنوز قابل ثبت نیست'); }
  if (kind === 'invoices' && data.status === 'تأیید دستی' && !data.reference) fail('برای تأیید پرداخت شماره پیگیری لازم است');
  if (kind === 'evaluations') {
    const j = todayJalali();
    if (data.year !== j.jy || data.month !== j.jm || !Number.isInteger(data.score)) fail('ارزیابی فقط برای ماه جاری و امتیاز صحیح مجاز است');
    const assigned = records('classes').some(r => r.data.coach_id === data.coach_id && r.data.member_ids.includes(actor.id));
    if (!assigned) fail('فقط مربی کلاس خودتان قابل ارزیابی است', 403);
  }
  if (kind === 'exam_results') {
    const exam = record(data.exam_id, 'exams').data;
    if (exam.event_date>today)fail('آزمون هنوز برگزار نشده است');
    if (role === 'coach' && disc && exam.discipline !== disc) fail(`فقط مجاز به ثبت نمره آزمون رشتهٔ ${disc} هستید`, 403);
    const student = db.findById(data.user_id);
    if ((student.discipline || student.style || '') !== exam.discipline) fail('رشتهٔ آزمون و شاگرد باید یکسان باشد');
  }
  if (kind === 'attendance') {
    const c = record(data.class_id, 'classes').data;
    if (data.user_id !== c.coach_id && !c.member_ids.includes(data.user_id)) fail('این فرد عضو کلاس نیست');
  }
  return { data, people, links };
}
function save(kind, raw, actor, role, id) {
  return transaction(() => {
    if (kind === 'monthly_scores') {
      const { data } = validate(kind,raw,actor,role);
      if (!Number.isInteger(data.year) || !Number.isInteger(data.month)) fail('ماه و سال باید صحیح باشند');
      const existing = db.progressRow(data.user_id,data.year,data.month);
      if (!id && existing && existing.verified) fail('این ماه قبلاً ثبت شده؛ رکورد قبلی را ویرایش کنید',409);
      if (id && (!existing || existing.id !== id)) fail('شاگرد و دوره در ویرایش قابل تغییر نیستند',409);
      const saved=db.saveProgress(data,actor.id);
      db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',actor.id,id?'update':'create',saved.id,kind,db.now());
      return {id:saved.id,data:saved};
    }
    let old;
    if (id) {
      old = record(id, kind);
      if (role === 'coach' && kind === 'coaches' && old.data.coach_id !== actor.id) fail('ویرایش معرفی مربی دیگر مجاز نیست',403);
      if (role === 'coach' && coachDisc(actor) && old.data.discipline && old.data.discipline !== coachDisc(actor)) fail('ویرایش رکورد سایر رشته‌ها مجاز نیست', 403);
      if (role === 'member' && old.user_id !== actor.id) fail('دسترسی مجاز نیست', 403);
      if (kind === 'orders') fail('سفارش پس از ثبت فقط توسط مدیر تعیین وضعیت می‌شود', 409);
    }
    const { data, people, links } = validate(kind, raw, actor, role);
    const userId = schema[kind].own && role === 'member' ? actor.id : (data.user_id || null);
    let slot = null;
    if (kind === 'evaluations') slot = `${actor.id}:${data.coach_id}:${data.year}:${data.month}`;
    if (kind === 'exam_results') slot = `${data.user_id}:${data.exam_id}`;
    if (kind === 'attendance') slot = `${data.user_id}:${data.class_id}:${data.event_date}`;
    if (kind === 'sports') slot = data.title;
    if (kind === 'coaches') slot = `${data.coach_id}:${data.discipline}`;
    if (slot && db.get('SELECT id FROM academy_records WHERE kind=? AND slot=? AND id!=?', kind, slot, id || 0)) fail('این ثبت تکراری است؛ رکورد قبلی را ویرایش کنید', 409);
    if (kind === 'invoices') data.payable = Math.round(data.amount * (100-data.discount_percent) / 100);
    if (kind === 'orders') {
      const product = record(data.product_id, 'products');
      if (data.quantity > product.data.stock) fail('موجودی کافی نیست', 409);
      data.product_title = product.data.title; data.unit_price = product.data.price;
      data.total = data.quantity * product.data.price; data.status = 'درخواست‌شده';
      product.data.stock -= data.quantity;
      db.run('UPDATE academy_records SET data=?,updated_at=? WHERE id=?', JSON.stringify(product.data), db.now(), product.id);
    }
    const ts = db.now();
    if (id) db.run('UPDATE academy_records SET user_id=?,slot=?,data=?,updated_at=? WHERE id=?', userId, slot, JSON.stringify(data), ts, id);
    else id = Number(db.run('INSERT INTO academy_records(kind,user_id,slot,data,author_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', kind,userId,slot,JSON.stringify(data),actor.id,ts,ts).lastInsertRowid);
    db.run('DELETE FROM academy_links WHERE record_id=?', id);
    db.run('DELETE FROM academy_record_people WHERE record_id=?', id);
    for (const target of links) db.run('INSERT INTO academy_links VALUES (?,?)', id, target);
    if (userId) people.add(userId);
    for (const user of people) db.run('INSERT INTO academy_record_people VALUES (?,?)', id, user);
    db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',actor.id,old ? 'update' : 'create',id,kind,ts);
    if (kind === 'coaches') cache.clearByPrefix('honours:');
    return { id, data };
  });
}
const MONTH_NAMES = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
function monthShift(year, month, delta) {
  const total = year * 12 + (month - 1) + delta;
  return [Math.floor(total / 12), total % 12 + 1];
}
function lastMonths(count) {
  const j = todayJalali();
  const out = [];
  for (let i = count - 1; i >= 0; i--) out.push(monthShift(j.jy, j.jm, -i));
  return out;
}
function verifiedProgress(userId) {
  const rows = userId === undefined
    ? db.all('SELECT * FROM progress WHERE verified=1 ORDER BY year,month')
    : db.all('SELECT * FROM progress WHERE verified=1 AND user_id=? ORDER BY year,month', userId);
  return rows.map(r => ({ ...r, overall: db.computeOverall(r) })).filter(r => r.overall !== null);
}
function average(values) {
  const list = values.filter(v => v !== null && v !== undefined);
  return list.length ? Math.round(list.reduce((s, v) => s + v, 0) / list.length) : null;
}
function trendOf(current, previous) {
  if (current === null || previous === null) return null;
  return { value: current - previous, up: current >= previous };
}
// Overview aggregates for the dashboard. Every number is computed from real
// rows; a missing period yields null (rendered as "no data"), never zero.
function dashboardData(actor, role) {
  const j = todayJalali();
  const todayIso = new Date().toISOString().slice(0, 10);
  const users = db.all(`SELECT * FROM users WHERE verified=1 AND active=1 AND id NOT IN (SELECT user_id FROM academy_admins)`);
  const userNames = new Map(users.map(u => [u.id, u.full_name]));
  const nameOf = id => userNames.get(id) || db.findById(id)?.full_name || 'ثبت نشده';
  const allClasses = records('classes');
  const progress = verifiedProgress();
  const months = lastMonths(6);
  const [prevY, prevM] = monthShift(j.jy, j.jm, -1);
  const thisMonth = progress.filter(r => r.year === j.jy && r.month === j.jm);
  const prevMonthRows = progress.filter(r => r.year === prevY && r.month === prevM);
  const metric = (key, label, value, series, trend) => ({ key, label, value, series, trend });
  const data = { role, today: { jy: j.jy, jm: j.jm, jd: j.jd, iso: todayIso }, metrics: [], chart: null, load: [], table: [], performance: [], capacity: [] };

  if (role === 'admin') {
    const members = users.filter(u => u.role === 'member');
    const att = records('attendance').map(r => r.data);
    const weekStartIso = iso => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
    const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const fmtDay = iso => new Intl.DateTimeFormat('fa-IR', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));
    const thisWeekStart = weekStartIso(todayIso);
    const lastWeekStart = addDays(thisWeekStart, -7);
    const inRange = (rows, from, to) => rows.filter(r => r.event_date >= from && r.event_date <= to);
    const present = rows => rows.filter(r => r.status === 'حاضر').length;
    const thisWeek = inRange(att, thisWeekStart, todayIso);
    const lastWeek = inRange(att, lastWeekStart, addDays(thisWeekStart, -1));
    const daySeries = [];
    for (let i = 5; i >= 0; i--) daySeries.push(present(att.filter(r => r.event_date === addDays(todayIso, -i))));
    const memberCreatedYm = members.map(u => {
      if (!u.created_at) return null;
      const d = new Date(u.created_at);
      if (Number.isNaN(d.getTime())) return null;
      const dj = toJalali(d);
      return dj.jy * 12 + dj.jm;
    }).filter(v => v !== null);
    const memberSeries = months.map(([y, m]) => {
      const target = y * 12 + m;
      return memberCreatedYm.filter(ym => ym <= target).length;
    });
    const scoreSeries = months.map(([y, m]) => average(progress.filter(r => r.year === y && r.month === m).map(r => r.overall)));
    data.metrics = [
      metric('members', 'شاگردان فعال', members.length, memberSeries, null),
      metric('classes', 'کلاس‌های فعال', allClasses.length, SPORTS.map(s => allClasses.filter(c => c.data.discipline === s).length), null),
      metric('attendance', 'حضور این هفته', present(thisWeek), daySeries, trendOf(present(thisWeek), present(lastWeek))),
      metric('score', 'میانگین نمرهٔ ماه جاری', average(thisMonth.map(r => r.overall)), scoreSeries, trendOf(average(thisMonth.map(r => r.overall)), average(prevMonthRows.map(r => r.overall)))),
    ];
    const weeks = [];
    for (let i = 7; i >= 0; i--) {
      const from = addDays(thisWeekStart, -i * 7);
      const rows = inRange(att, from, addDays(from, 6));
      weeks.push({ label: fmtDay(from), present: present(rows), absent: rows.filter(r => r.status === 'غایب').length, excused: rows.filter(r => r.status === 'موجه').length });
    }
    const attByJalaliYm = new Map();
    for (const r of att) {
      if (!r.event_date) continue;
      const d = new Date(String(r.event_date).slice(0, 10) + 'T12:00:00Z');
      if (Number.isNaN(d.getTime())) continue;
      const dj = toJalali(d);
      const k = `${dj.jy}-${dj.jm}`;
      let list = attByJalaliYm.get(k);
      if (!list) { list = []; attByJalaliYm.set(k, list); }
      list.push(r);
    }
    const monthAtt = months.map(([y, m]) => attByJalaliYm.get(`${y}-${m}`) || []);
    data.chart = {
      title: 'حضور هفتگی', kind: 'attendance', weeks,
      months: months.map(([y, m], i) => ({ label: MONTH_NAMES[m - 1], present: present(monthAtt[i]), absent: monthAtt[i].filter(r => r.status === 'غایب').length, excused: monthAtt[i].filter(r => r.status === 'موجه').length })),
      stats: [
        { value: present(thisWeek), label: 'حضور این هفته' },
        { value: present(lastWeek), label: 'حضور هفتهٔ قبل' },
        { value: att.filter(r => r.status === 'غایب').length, label: 'غیبت ثبت‌شده' },
      ],
    };
    const total = members.length || 1;
    data.load = SPORTS.map(s => { const count = members.filter(u => u.discipline === s).length; return { label: s, value: count, percent: Math.round(count / total * 100) }; }).filter(r => r.value > 0);
    const todayAtt = att.filter(r => r.event_date === todayIso);
    const classById = new Map(allClasses.map(c => [c.id, c.data]));
    data.table = {
      title: 'جلسات امروز',
      filterable: 'status',
      columns: ['ساعت', 'کلاس', 'شاگرد', 'وضعیت'],
      rows: todayAtt.map(r => {
        const c = classById.get(r.class_id) || {};
        return [c.starts_at || '—', c.title || 'ثبت نشده', nameOf(r.user_id), r.status];
      }),
    };
    const evals = records('evaluations');
    data.performance = {
      title: 'عملکرد مربیان',
      rows: users.filter(u => u.role === 'coach').map(c => {
        const mine = evals.filter(r => r.data.coach_id === c.id);
        return { id: c.id, name: c.full_name, discipline: c.discipline || 'ثبت نشده', avg: average(mine.map(r => r.data.score)), count: mine.length };
      }).filter(r => r.count > 0).sort((a, b) => (b.avg || 0) - (a.avg || 0)),
    };
    data.capacity = {
      title: 'تعداد شاگردان کلاس‌ها',
      rows: allClasses.map(c => ({ id: c.id, label: c.data.title, value: (c.data.member_ids || []).length })).sort((a, b) => b.value - a.value),
    };
  } else if (role === 'coach') {
    const disc = coachDisc(actor);
    const myClasses = allClasses.filter(c => c.data.coach_id === actor.id && (!disc || c.data.discipline === disc));
    const discMembers = users.filter(u => u.role === 'member' && (!disc || (u.discipline || u.style || '') === disc));
    const classMemberIds = new Set(myClasses.flatMap(c => c.data.member_ids || []));
    const myMembers = disc ? discMembers : discMembers.filter(u => classMemberIds.has(u.id));
    const myMemberIds = new Set(myMembers.map(u => u.id));
    const myProgress = progress.filter(r => myMemberIds.has(r.user_id));
    const myThis = myProgress.filter(r => r.year === j.jy && r.month === j.jm);
    const myPrev = myProgress.filter(r => r.year === prevY && r.month === prevM);
    const evals = records('evaluations').filter(r => r.data.coach_id === actor.id);
    const evalThis = evals.filter(r => r.data.year === j.jy && r.data.month === j.jm);
    const scoreSeries = months.map(([y, m]) => average(myProgress.filter(r => r.year === y && r.month === m).map(r => r.overall)));
    data.metrics = [
      metric('members', disc ? `شاگردان ${disc}` : 'شاگردان من', myMembers.length, SPORTS.map(s => myMembers.filter(u => (u.discipline || u.style) === s).length), null),
      metric('classes', 'زمان‌بندی کلاس‌های من', myClasses.length, SPORTS.map(s => myClasses.filter(c => c.data.discipline === s).length), null),
      metric('score', 'میانگین نمرهٔ شاگردانم', average(myThis.map(r => r.overall)), scoreSeries, trendOf(average(myThis.map(r => r.overall)), average(myPrev.map(r => r.overall)))),
      metric('evals', 'ارزیابی‌های این ماه', evalThis.length, months.map(([y, m]) => evals.filter(r => r.data.year === y && r.data.month === m).length), null),
    ];
    data.chart = {
      title: 'نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه', kind: 'scores',
      months: months.map(([y, m]) => ({ label: MONTH_NAMES[m - 1], value: average(myProgress.filter(r => r.year === y && r.month === m).map(r => r.overall)) })),
      stats: [
        { value: average(myThis.map(r => r.overall)), label: 'میانگین ماه جاری' },
        { value: average(myPrev.map(r => r.overall)), label: 'میانگین ماه قبل' },
        { value: myMembers.length, label: 'شاگرد تحت آموزش' },
      ],
    };
    const total = myMembers.length || 1;
    data.load = SPORTS.map(s => { const count = myMembers.filter(u => (u.discipline || u.style) === s).length; return { label: s, value: count, percent: Math.round(count / total * 100) }; }).filter(r => r.value > 0);
    data.table = {
      title: 'زمان‌بندی کلاس‌های من',
      columns: ['ساعت', 'کلاس', 'رشته', 'شاگردان'],
      rows: myClasses.map(c => [c.data.starts_at || '—', c.data.title, c.data.discipline, String((c.data.member_ids || []).length)]),
    };
    data.performance = {
      title: 'ارزیابی‌های من',
      rows: months.map(([y, m]) => {
        const mine = evals.filter(r => r.data.year === y && r.data.month === m);
        return { id: null, name: `${MONTH_NAMES[m - 1]} ${y}`, discipline: 'ارزیابی شاگردان', avg: average(mine.map(r => r.data.score)), count: mine.length };
      }).filter(r => r.count > 0).reverse(),
    };
    data.capacity = {
      title: 'تعداد شاگردان کلاس‌های من',
      rows: myClasses.map(c => ({ id: c.id, label: c.data.title, value: (c.data.member_ids || []).length })).sort((a, b) => b.value - a.value),
    };
  } else {
    const mine = progress.filter(r => r.user_id === actor.id);
    const myThis = mine.filter(r => r.year === j.jy && r.month === j.jm);
    const myPrev = mine.filter(r => r.year === prevY && r.month === prevM);
    const myClasses = allClasses.filter(c => (c.data.member_ids || []).includes(actor.id));
    const myExams = records('exam_results').filter(r => r.data.user_id === actor.id);
    const myEvals = records('evaluations').filter(r => r.user_id === actor.id);
    const scoreSeries = months.map(([y, m]) => { const row = mine.find(r => r.year === y && r.month === m); return row ? row.overall : null; });
    data.metrics = [
      metric('score', 'میانگین نمرهٔ من', average(myThis.map(r => r.overall)), scoreSeries, trendOf(average(myThis.map(r => r.overall)), average(myPrev.map(r => r.overall)))),
      metric('sessions', 'جلسات این ماه', myThis.length ? (myThis[0].sessions ?? null) : null, months.map(([y, m]) => { const row = mine.find(r => r.year === y && r.month === m); return row ? (row.sessions ?? null) : null; }), null),
      metric('exams', 'آزمون‌های ثبت‌شدهٔ من', myExams.length, null, null),
      metric('evals', 'ارزیابی‌های ثبت‌شدهٔ من', myEvals.length, null, null),
    ];
    data.chart = {
      title: 'نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه', kind: 'scores',
      months: months.map(([y, m]) => ({ label: MONTH_NAMES[m - 1], value: scoreSeries[months.findIndex(([yy, mm]) => yy === y && mm === m)] })),
      stats: [
        { value: average(myThis.map(r => r.overall)), label: 'نمرهٔ ماه جاری' },
        { value: average(myPrev.map(r => r.overall)), label: 'نمرهٔ ماه قبل' },
        { value: mine.length, label: 'ماه دارای نمره' },
      ],
    };
    const current = myThis[0];
    data.load = current ? [
      { label: 'استقامت', value: current.endurance, percent: current.endurance },
      { label: 'قدرت', value: current.strength, percent: current.strength },
      { label: 'تکنیک', value: current.technique, percent: current.technique },
      { label: 'انعطاف', value: current.flexibility, percent: current.flexibility },
      { label: 'انضباط', value: current.discipline, percent: current.discipline },
    ].filter(r => r.value !== null && r.value !== undefined) : [];
    data.loadTitle = 'مؤلفه‌های نمرهٔ ماه جاری';
    data.table = {
      title: 'زمان‌بندی کلاس‌های من',
      columns: ['ساعت', 'کلاس', 'رشته', 'مربی'],
      rows: myClasses.map(c => [c.data.starts_at || '—', c.data.title, c.data.discipline, nameOf(c.data.coach_id)]),
    };
    data.performance = {
      title: 'مربیان من',
      rows: myClasses.map(c => {
        const ev = myEvals.find(r => r.data.coach_id === c.data.coach_id && r.data.year === j.jy && r.data.month === j.jm);
        return { id: c.data.coach_id, name: nameOf(c.data.coach_id), discipline: c.data.discipline, avg: ev ? ev.data.score : null, count: ev ? 1 : 0 };
      }),
    };
    data.capacity = null;
  }
  return data;
}
function personDetail(actor, role, id) {
  const u = db.findById(id);
  if (!u || !u.verified || !u.active || db.get('SELECT user_id FROM academy_admins WHERE user_id=?', id)) fail('کاربر پیدا نشد', 404);
  if (role === 'member' && id !== actor.id) fail('دسترسی مجاز نیست', 403);
  if (role === 'coach' && id !== actor.id) {
    if (u.role !== 'member') fail('دسترسی مجاز نیست', 403);
    const disc = coachDisc(actor);
    const sameDisc = disc ? (u.discipline || u.style || '') === disc : records('classes').some(r => r.data.coach_id === actor.id && (r.data.member_ids || []).includes(id));
    if (!sameDisc) fail('دسترسی مجاز نیست', 403);
  }
  const j = todayJalali();
  const periodList = lastMonths(6);
  const yearsNeeded = [...new Set([...periodList.map(([y]) => y), j.jy])];
  const yearPh = yearsNeeded.map(() => '?').join(',');
  const progRows = db.all(`SELECT * FROM progress WHERE verified=1 AND user_id=? AND year IN (${yearPh})`, id, ...yearsNeeded);
  const progMap = new Map(progRows.map(r => [`${r.year}-${r.month}`, r]));
  const months = periodList.map(([y, m]) => {
    const row = progMap.get(`${y}-${m}`);
    return { label: MONTH_NAMES[m - 1], value: row ? db.computeOverall(row) : null };
  });
  const info = [
    ['رشته', u.discipline], ['جنسیت', u.gender], ['تاریخ تولد', fmtDateJalali(u.birth_date)], ['سن', u.age],
    ['وزن (کیلوگرم)', u.weight_kg], ['قد (سانتی‌متر)', u.height_cm],
    ...(db.isKarateDiscipline(u.discipline || u.style) ? [['کمربند', u.belt]] : []),
    ['گروه خونی', u.blood_group], ['سابقه تمرین', u.experience],
    ['تلفن', u.phone], ['تاریخ عضویت', fmtDateJalali(u.join_date)],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');
  const detail = { id: u.id, name: u.full_name, role: u.role, discipline: u.discipline || 'ثبت نشده', months, info };
  // Skills tab: the member's current-month score components, or the coach's classes.
  const currentRow = progMap.get(`${j.jy}-${j.jm}`);
  detail.components = currentRow ? [
    ['استقامت', currentRow.endurance], ['قدرت', currentRow.strength], ['تکنیک', currentRow.technique],
    ['انعطاف', currentRow.flexibility], ['انضباط', currentRow.discipline],
  ].filter(([, v]) => v !== null && v !== undefined) : [];
  detail.classesList = records('classes')
    .filter(r => (role !== 'coach' || r.data.coach_id === actor.id) && (u.role === 'coach' ? r.data.coach_id === id : (r.data.member_ids || []).includes(id)))
    .map(r => ({ title: r.data.title, discipline: r.data.discipline, starts_at: r.data.starts_at, enrolled: (r.data.member_ids || []).length }));
  // Activity tab: the person's own recent audit trail (never other people's).
  detail.activity = role === 'admin' ? db.all('SELECT action,kind,created_at FROM academy_audit WHERE actor_id=? ORDER BY id DESC LIMIT 10', id).map(a => ({ ...a, created_at_jalali: formatJalaliDateTime(a.created_at) })) : null;
  if (u.role === 'coach') {
    const evals = records('evaluations').filter(r => r.data.coach_id === id);
    detail.classes = detail.classesList.length;
    detail.evalAvg = average(evals.map(r => r.data.score));
    detail.evalCount = evals.length;
  } else {
    detail.classes = detail.classesList.length;
  }
  return detail;
}
function adminUser(ctx) {
  return authSession.restore(ctx, ADMIN_COOKIE, 'admin', user => !!db.get('SELECT user_id FROM academy_admins WHERE user_id=?',user.id));
}
function paymentPortal() {
  const raw = process.env.PAYMENT_PORTAL_URL || '';
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; }
}
function mount(app, options) {
  const admin = options.admin === true;
  const base = admin ? '/admin/api' : '/api/academy';
  const roleFor = () => admin ? 'admin' : options.role;
  function auth(ctx) {
    const user = admin ? adminUser(ctx) : options.user(ctx);
    if (!user || (!admin && user.role !== options.role)) fail('ابتدا وارد پنل مربوط شوید', 401);
    if (!admin && user.impersonated) fail('برای خدمات آکادمی و اطلاعات خصوصی، ورود مستقیم شاگرد لازم است',403);
    return user;
  }
  function mutating(ctx) {
    const secFetchSite = String(ctx.req.headers['sec-fetch-site'] || '').toLowerCase();
    if (secFetchSite === 'cross-site' || ctx.req.headers['x-academy-request'] !== '1') fail('درخواست امن معتبر نیست', 403);
    const forwardedHost = String(ctx.req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const originHostHdr = String(ctx.req.headers['x-dojo-origin-host'] || '').trim();
    const rawHostHdr = String(ctx.req.headers.host || '').trim();
    if ((forwardedHost && !isValidHostHeader(forwardedHost)) ||
        (originHostHdr && !isValidHostHeader(originHostHdr)) ||
        (rawHostHdr && !isValidHostHeader(rawHostHdr))) {
      fail('درخواست امن معتبر نیست', 403);
    }
    const expectedHost = (originHostHdr || forwardedHost || rawHostHdr).toLowerCase();
    if (!expectedHost) fail('درخواست امن معتبر نیست', 403);
    const origin = ctx.req.headers.origin;
    if (origin) {
      if (origin === 'null') fail('درخواست امن معتبر نیست', 403);
      try {
        if (new URL(origin).host.toLowerCase() !== expectedHost) fail('درخواست امن معتبر نیست', 403);
      } catch { fail('درخواست امن معتبر نیست', 403); }
      return;
    }
    const referer = ctx.req.headers.referer;
    if (referer) {
      try {
        if (new URL(referer).host.toLowerCase() !== expectedHost) fail('درخواست امن معتبر نیست', 403);
      } catch { fail('درخواست امن معتبر نیست', 403); }
    }
  }
  const pagePath = admin ? '/admin' : '/academy';
  function page(ctx) {
    if (!admin && !options.user(ctx)) return ctx.redirect('./');
    const requestedPrefix = ctx.req.headers['x-dojo-mount'] || '';
    const prefix = ['', '/coach', '/member'].includes(requestedPrefix) ? requestedPrefix : '';
    const html = fs.readFileSync(path.join(__dirname,'public','academy.html'),'utf8').replaceAll('__ASSET_BASE__', prefix);
    ctx.text(html,200,'text/html; charset=utf-8');
  }
  function requireAdminReauth(ctx, u) {
    const st = authSession.getReauthStatus(ctx, ADMIN_COOKIE, 'admin');
    if (st.valid) return true;
    ctx.json({
      ok: false,
      error: 'برای انجام این کار حساس ابتدا رمز عبور خود را دوباره تأیید کنید',
      code: 'reauth_required',
      has2fa: totp.isEnabled(db, u.id)
    }, 403);
    return false;
  }
  app.get(pagePath, page); app.get(pagePath+'/',page);
  if (admin) {
    app.post(base+'/login', ctx => {
      mutating(ctx);
      const ip = getClientIp(ctx.req);
      if (!rateLimit('academy-admin:' + ip, 5, 300000)) {
        logSecurityEvent('rate_limited', { scope: 'admin', ip, route: base + '/login', method: 'POST', status: 429 });
        fail('تعداد تلاش زیاد است؛ بعداً تلاش کنید', 429);
      }
      if (isBotTrapTriggered(ctx.body)) {
        logSecurityEvent('honeypot_triggered', { scope: 'admin', ip, route: base + '/login', method: 'POST', status: 400 });
        fail('درخواست نامعتبر است', 400);
      }
      const uname = String((ctx.body && ctx.body.username) || '').trim().toLowerCase();
      const lock = isAccountLocked('admin', uname);
      if (lock.locked) {
        logSecurityEvent('login_blocked_locked', { scope: 'admin', username: uname, ip, route: base + '/login', status: 429 });
        fail('این حساب موقتاً به دلیل تلاش ناموفق متعدد قفل شده است؛ لطفاً ۱۵ دقیقه بعد تلاش کنید', 429);
      }
      const user = db.findByUsername(uname);
      const isAdminAccount = user && !!db.get('SELECT user_id FROM academy_admins WHERE user_id=?',user.id);
      const passwordOk = (user && user.active && isAdminAccount)
        ? db.verifyPassword(ctx.body && ctx.body.password,user.password_hash,user.password_salt)
        : db.dummyVerifyPassword(ctx.body && ctx.body.password);
      if (!passwordOk) {
        recordFailedLogin('admin', uname, { ip, maxAttempts: 5 });
        logSecurityEvent('login_failed', { scope: 'admin', username: uname, ip, route: base + '/login', status: 401 });
        fail('نام کاربری یا رمز مدیر صحیح نیست',401);
      }
      clearFailedLogins('admin', uname);
      if (totp.isEnabled(db, user.id)) {
        const challengeToken = totp.createChallenge(db, user.id, 'admin');
        logSecurityEvent('login_2fa_required', { scope: 'admin', userId: user.id, ip, route: base + '/login', status: 200 });
        return ctx.json({ ok: true, requires_2fa: true, challengeToken });
      }
      authSession.signIn(ctx, user.id, 'admin', ADMIN_COOKIE);
      logSecurityEvent('login_success', { scope: 'admin', userId: user.id, ip, route: base + '/login', status: 200 });
      ctx.json({ok:true});
    });
    app.post(base+'/login/2fa', ctx => {
      mutating(ctx);
      const ip = getClientIp(ctx.req);
      if (!rateLimit('academy-admin-2fa:' + ip, 8, 300000)) {
        logSecurityEvent('rate_limited', { scope: 'admin', ip, route: base + '/login/2fa', method: 'POST', status: 429 });
        fail('تعداد تلاش زیاد است؛ ۵ دقیقه بعد تلاش کنید', 429);
      }
      const { challengeToken, code } = ctx.body || {};
      const verified = totp.verifyChallenge(db, challengeToken, 'admin', code);
      if (!verified.ok) {
        logSecurityEvent('login_2fa_failed', { scope: 'admin', ip, route: base + '/login/2fa', status: 401 });
        fail(verified.error || 'کد تأیید نامعتبر است', 401);
      }
      const user = db.findById(verified.userId);
      const isAdminAccount = user && !!db.get('SELECT user_id FROM academy_admins WHERE user_id=?', user.id);
      if (!user || !user.active || !isAdminAccount) fail('حساب مدیر معتبر نیست', 401);
      authSession.signIn(ctx, user.id, 'admin', ADMIN_COOKIE);
      logSecurityEvent('login_success', { scope: 'admin', userId: user.id, ip, route: base + '/login/2fa', status: 200 });
      ctx.json({ ok: true, usedRecovery: verified.usedRecovery, remainingRecovery: verified.remainingRecovery });
    });
    app.get(base+'/2fa/status', ctx => {
      const u = auth(ctx);
      ctx.json({ ok: true, ...totp.getStatus(db, u.id) });
    });
    app.post(base+'/2fa/setup', ctx => {
      mutating(ctx);
      const u = auth(ctx);
      if (!rateLimit('admin-2fa-setup:' + u.id, 10, 600000)) fail('تعداد درخواست زیاد است؛ کمی صبر کنید', 429);
      ctx.json({ ok: true, ...totp.beginSetup(db, u.id, u.username, 'Arslan Dojo Admin') });
    });
    app.post(base+'/2fa/enable', ctx => {
      mutating(ctx);
      const u = auth(ctx);
      if (!rateLimit('admin-2fa-enable:' + u.id, 10, 600000)) fail('تعداد تلاش زیاد است؛ کمی صبر کنید', 429);
      const res = totp.enableWithCode(db, u.id, ctx.body && ctx.body.code);
      logSecurityEvent('2fa_enabled', { scope: 'admin', userId: u.id, ip: getClientIp(ctx.req), route: base + '/2fa/enable', status: 200 });
      ctx.json({ ok: true, enabled: true, recoveryCodes: res.recoveryCodes });
    });
    app.post(base+'/2fa/disable', ctx => {
      mutating(ctx);
      const u = auth(ctx);
      if (!rateLimit('admin-2fa-disable:' + u.id, 8, 600000)) fail('تعداد تلاش زیاد است؛ کمی صبر کنید', 429);
      const { password, code } = ctx.body || {};
      if (!db.verifyPassword(password, u.password_hash, u.password_salt)) fail('رمز عبور فعلی نادرست است', 401);
      totp.disable(db, u.id, code);
      logSecurityEvent('2fa_disabled', { scope: 'admin', userId: u.id, ip: getClientIp(ctx.req), route: base + '/2fa/disable', status: 200 });
      ctx.json({ ok: true, enabled: false });
    });
    app.get(base+'/security/status', ctx => {
      const u = auth(ctx);
      const st = authSession.getReauthStatus(ctx, ADMIN_COOKIE, 'admin');
      ctx.json({
        ok: true,
        reauthValid: st.valid,
        reauthUntil: st.until,
        reauthRemainingSec: st.remainingSec,
        has2fa: totp.isEnabled(db, u.id),
        keyStatus: backup.getKeyStatus()
      });
    });
    app.post(base+'/security/confirm', ctx => {
      mutating(ctx);
      const u = auth(ctx);
      const ip = getClientIp(ctx.req);
      if (!rateLimit('admin-reauth:' + u.id, 10, 600000)) {
        logSecurityEvent('rate_limited', { scope: 'admin', userId: u.id, ip, route: base + '/security/confirm', method: 'POST', status: 429 });
        fail('تعداد تلاش تأیید بیش از حد است؛ کمی صبر کنید', 429);
      }
      const { password, code } = ctx.body || {};
      if (!db.verifyPassword(password, u.password_hash, u.password_salt)) {
        logSecurityEvent('reauth_failed', { scope: 'admin', userId: u.id, ip, route: base + '/security/confirm', status: 401 });
        fail('رمز عبور نادرست است', 401);
      }
      if (totp.isEnabled(db, u.id)) {
        const t = totp.verifyCodeOrRecovery(db, u.id, code);
        if (!t.ok) {
          logSecurityEvent('reauth_2fa_failed', { scope: 'admin', userId: u.id, ip, route: base + '/security/confirm', status: 401 });
          fail(t.replayed ? 'این کد قبلاً استفاده شده است؛ منتظر کد بعدی بمانید' : 'کد تأیید دومرحله‌ای نادرست است', 401);
        }
      }
      const until = authSession.markReauth(ctx, ADMIN_COOKIE, 'admin');
      logSecurityEvent('reauth_confirmed', { scope: 'admin', userId: u.id, ip, route: base + '/security/confirm', status: 200 });
      ctx.json({ ok: true, reauthValid: true, reauthUntil: until });
    });
    app.get(base+'/sessions', ctx => {
      const u = auth(ctx);
      const sessions = db.listUserSessions(u.id, 'admin', ctx.cookies[ADMIN_COOKIE]);
      ctx.json({ ok: true, sessions });
    });
    app.delete(base+'/sessions/:id', ctx => {
      mutating(ctx);
      const u = auth(ctx);
      const removed = db.revokeUserSessionById(u.id, 'admin', ctx.params.id);
      if (!removed) fail('نشست پیدا نشد', 404);
      logSecurityEvent('session_revoked', { scope: 'admin', userId: u.id, ip: getClientIp(ctx.req), route: base + '/sessions/:id', status: 200 });
      ctx.json({ ok: true, removed });
    });
    app.post(base+'/sessions/revoke-others', ctx => {
      mutating(ctx);
      const u = auth(ctx);
      const removed = db.revokeOtherSessions(u.id, 'admin', ctx.cookies[ADMIN_COOKIE]);
      logSecurityEvent('sessions_revoked_others', { scope: 'admin', userId: u.id, ip: getClientIp(ctx.req), route: base + '/sessions/revoke-others', count: removed, status: 200 });
      ctx.json({ ok: true, removed });
    });
    app.get(base+'/security/events', ctx => {
      auth(ctx);
      const event = ctx.query && ctx.query.event ? String(ctx.query.event).trim() : '';
      const limit = ctx.query && ctx.query.limit ? Number(ctx.query.limit) : 150;
      const rows = db.listSecurityEvents({ limit, event }).map(r => ({ ...r, created_at_jalali: formatJalaliDateTime(r.created_at) }));
      ctx.json({ ok: true, stats: db.securityEventStats(), rows });
    });
    app.get(base+'/security/alerts-status', ctx => {
      auth(ctx);
      ctx.json({ ok: true, ...alerts.getAlertsStatus() });
    });
    app.get(base+'/security/oauth-status', ctx => {
      auth(ctx);
      const defaultClientId = '5918828036-9eq5ut53ujmrub4i1t7039gep5s9a6vi.apps.googleusercontent.com';
      const envClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
      const activeClientId = envClientId || defaultClientId;
      const allowedList = String(process.env.GOOGLE_CLIENT_IDS || envClientId || defaultClientId)
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      const host = isValidHostHeader(ctx.req.headers.host) ? String(ctx.req.headers.host).trim() : '';
      const proto = String(ctx.req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'http' && !process.env.FORCE_HTTPS ? 'http' : 'https';
      ctx.json({
        ok: true,
        source: envClientId ? 'env' : 'default',
        renderEnvSet: Boolean(envClientId),
        clientId: activeClientId,
        allowedClientIdsCount: new Set(allowedList).size,
        suggestedOrigin: host ? `${proto}://${host}` : 'https://arsalandojo.onrender.com',
        canonicalOrigin: 'https://arsalandojo.onrender.com',
        firebaseProjectId: 'gen-lang-client-0845955527',
        androidPackageName: 'com.aistudio.arslandojo.kxmpzq'
      });
    });
    app.post(base+'/security/alerts-test', async ctx => {
      mutating(ctx);
      const u = auth(ctx);
      if (!requireAdminReauth(ctx, u)) return;
      if (!rateLimit('admin-alert-test:' + u.id, 4, 300000)) {
        fail('تعداد ارسال پیام تست زیاد است؛ کمی صبر کنید', 429);
      }
      const res = await alerts.sendTestAlert(u.full_name || u.username);
      if (!res.ok) return ctx.json({ ok: false, error: res.error }, 400);
      logSecurityEvent('alert_test_sent', { scope: 'admin', userId: u.id, ip: getClientIp(ctx.req), route: base + '/security/alerts-test', status: 200 });
      ctx.json({ ok: true });
    });
    app.get(base+'/backups', ctx => {
      auth(ctx);
      const backups = backup.listEncryptedBackups(db).map(b => ({ ...b, created_at_jalali: formatJalaliDateTime(b.createdAt) }));
      ctx.json({ ok: true, keyStatus: backup.getKeyStatus(), offsiteStatus: backup.getOffsiteStatus(), backups });
    });
    app.post(base+'/backups', ctx => {
      mutating(ctx);
      const u = auth(ctx);
      if (!requireAdminReauth(ctx, u)) return;
      const ip = getClientIp(ctx.req);
      if (!rateLimit('admin-backup:' + u.id, 6, 300000)) fail('تعداد درخواست بکاپ زیاد است؛ کمی صبر کنید', 429);
      const created = backup.createEncryptedBackup(db, { reason: 'manual', actorUserId: u.id, ip });
      db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)', u.id, 'create_backup', 0, 'backups', db.now());
      ctx.json({ ok: true, backup: { ...created, created_at_jalali: formatJalaliDateTime(created.createdAt) } }, 201);
    });
    app.post(base+'/backups/:name/verify', ctx => {
      mutating(ctx);
      const u = auth(ctx);
      if (!requireAdminReauth(ctx, u)) return;
      if (!rateLimit('admin-backup-verify:' + u.id, 10, 300000)) fail('تعداد بررسی بکاپ زیاد است؛ کمی صبر کنید', 429);
      let result;
      try {
        result = backup.verifyEncryptedBackup(db, ctx.params.name);
      } catch (err) {
        logSecurityEvent('backup_verify_failed', { scope: 'admin', userId: u.id, ip: getClientIp(ctx.req), route: base + '/backups/:name/verify', status: 500 });
        fail('رمزگشایی یا بررسی سلامت فایل بکاپ ناموفق بود', 500);
      }
      if (!result) fail('فایل بکاپ پیدا نشد', 404);
      logSecurityEvent('backup_verified', { scope: 'admin', userId: u.id, ip: getClientIp(ctx.req), route: base + '/backups/:name/verify', status: result.ok ? 200 : 500 });
      ctx.json(result);
    });
    app.get(base+'/backups/:name', ctx => {
      const u = auth(ctx);
      if (!requireAdminReauth(ctx, u)) return;
      const resolved = backup.resolveBackupPath(db, ctx.params.name);
      if (!resolved) fail('فایل بکاپ پیدا نشد', 404);
      const buf = fs.readFileSync(resolved.path);
      logSecurityEvent('backup_downloaded', { scope: 'admin', userId: u.id, ip: getClientIp(ctx.req), route: base + '/backups/:name', status: 200 });
      ctx.res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${resolved.name}"`,
        'Content-Length': buf.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      ctx.res.end(buf);
    });
    app.post(base+'/logout', ctx => { mutating(ctx); authSession.signOut(ctx, ADMIN_COOKIE, 'admin'); ctx.json({ok:true}); });
  }
  app.get(base+'/config', ctx => {
    const user = auth(ctx), role = roleFor();
    const defs = Object.fromEntries(Object.entries(schema).filter(([k]) => canRead(k,role)).map(([k,v]) => [k,{ ...v, writable:v.write.includes(role) }]));
    ctx.json({ ok:true, user: {id:user.id,full_name:user.full_name,discipline:user.discipline||user.style||null}, role, schema:defs, sports:SPORTS, ...todayJalali(), paymentPortal:paymentPortal() });
  });
  app.get(base+'/dashboard', ctx => { const u=auth(ctx); ctx.json({ok:true,dashboard:dashboardData(u,roleFor())}); });
  app.get(base+'/dashboard/person/:id', ctx => {
    const u=auth(ctx), pid=parseId(ctx.params.id);
    if(!pid) fail('شناسه نامعتبر است');
    ctx.json({ok:true,person:personDetail(u,roleFor(),pid)});
  });
  app.get(base+'/people', ctx => {
    const user = auth(ctx), role = roleFor();
    let people = db.all(`SELECT * FROM users WHERE verified=1 ${role==='admin'?'':'AND active=1'} AND id NOT IN (SELECT user_id FROM academy_admins) ORDER BY full_name`);
    if (role === 'member') {
      const coaches = new Set(records('classes').filter(r => r.data.member_ids.includes(user.id)).map(r => r.data.coach_id));
      people = people.filter(p => p.id === user.id || (p.role === 'coach' && coaches.has(p.id)));
      ctx.json({ok:true,people:people.map(p => ({id:p.id,full_name:p.full_name,role:p.role,discipline:p.discipline}))});
    } else if (role === 'coach') {
      const disc = coachDisc(user);
      people = people.filter(p => p.role === 'member' && (!disc || (p.discipline || p.style || '') === disc));
      ctx.json({ok:true,people:people.map(db.publicUser)});
    } else {
      ctx.json({ok:true,people:people.map(db.publicUser)});
    }
  });
  app.get(base+'/records/:kind',ctx => { const u=auth(ctx); ctx.json({ok:true,records:visible(ctx.params.kind,u,roleFor())}); });
  app.post(base+'/records/:kind',ctx => { mutating(ctx); const u=auth(ctx); ctx.json({ok:true,record:save(ctx.params.kind,ctx.body,u,roleFor())},201); });
  app.put(base+'/records/:kind/:id',ctx => {
    mutating(ctx); const u=auth(ctx), rid=parseId(ctx.params.id);
    if(!rid) fail('شناسه نامعتبر است');
    ctx.json({ok:true,record:save(ctx.params.kind,ctx.body,u,roleFor(),rid)});
  });
  app.delete(base+'/records/:kind/:id',ctx => {
    mutating(ctx); const u=auth(ctx), kind=ctx.params.kind, role=roleFor(), rid=parseId(ctx.params.id);
    if (!rid) fail('شناسه نامعتبر است');
    const def = Object.hasOwn(schema, kind) ? schema[kind] : null;
    if (!def || !def.write.includes(role) || !staff(role)) fail('حذف مجاز نیست',403);
    if (kind==='monthly_scores') {
      const existingScore = db.get('SELECT id, user_id FROM progress WHERE id=?',rid);
      if (!existingScore) fail('نتیجه پیدا نشد',404);
      if (role === 'coach' && coachDisc(u)) {
        const targetMember = db.findById(existingScore.user_id);
        if (!targetMember || String(targetMember.discipline || targetMember.style || '').trim() !== coachDisc(u)) {
          fail('حذف نمرهٔ شاگردان سایر رشته‌ها مجاز نیست',403);
        }
      }
      transaction(()=>{db.deleteProgress(rid);db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',u.id,'delete',rid,kind,db.now());});
      return ctx.json({ok:true});
    }
    const r=record(rid,kind);
    if (role === 'coach' && coachDisc(u) && r.data.discipline && r.data.discipline !== coachDisc(u)) fail('حذف رکورد سایر رشته‌ها مجاز نیست',403);
    if (kind==='invoices' && r.data.status==='تأیید دستی') fail('حذف سابقهٔ پرداخت مجاز نیست',409);
    if (db.get('SELECT record_id FROM academy_links WHERE target_id=?',r.id)) fail('این رکورد در بخش دیگری استفاده شده است',409);
    transaction(() => { db.run('DELETE FROM academy_records WHERE id=?',r.id); db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',u.id,'delete',r.id,kind,db.now()); });
    if (kind === 'coaches') cache.clearByPrefix('honours:');
    ctx.json({ok:true});
  });
  app.get(base+'/leaderboard',ctx => {
    const u=auth(ctx), role=roleFor(), year=Number(ctx.query.year), month=Number(ctx.query.month), discipline=ctx.query.discipline;
    if (!Number.isInteger(year)||year<1300||year>1600||!Number.isInteger(month)||month<1||month>12||!SPORTS.includes(discipline)) fail('دوره و رشته را انتخاب کنید');
    if (role==='coach' && coachDisc(u) && discipline !== coachDisc(u)) fail(`دسترسی مربی فقط به رتبه‌بندی رشتهٔ ${coachDisc(u)} مجاز است`, 403);
    const rows=db.all(`SELECT p.*,u.full_name FROM progress p JOIN users u ON u.id=p.user_id WHERE p.verified=1 AND u.verified=1 AND u.active=1 AND u.role='member' AND COALESCE(u.discipline,u.style)=? AND p.year=? AND p.month=?`,discipline,year,month)
      .map(r=>({...r,score:db.computeOverall(r)})).filter(r=>r.score!==null).sort((a,b)=>b.score-a.score||a.user_id-b.user_id);
    let rank=0, prev=null;
    const rules=records('discounts').filter(r=>r.data.discipline===discipline&&r.data.year===year&&r.data.month===month);
    const topScore = rows.length ? rows[0].score : 0;
    ctx.json({ok:true,total_participants:rows.length,top_score:topScore,source:'نمرهٔ کل ثبت‌شده و تأییدشدهٔ آزمون ماهانه؛ رتبه‌های مساوی مشترک‌اند',rows:rows.map((r,i)=>{
      if(prev!==r.score) rank=i+1; prev=r.score;
      const percent=Math.max(0,...rules.filter(rule=>rank<=rule.data.top_rank).map(rule=>rule.data.percent));
      return {
        rank,
        participant:role==='member'?(r.user_id===u.id?'شما':`ورزشکار ${i+1}`):r.full_name,
        is_me: r.user_id === u.id,
        score:r.score,
        endurance:r.endurance,
        strength:r.strength,
        technique:r.technique,
        flexibility:r.flexibility,
        discipline:r.discipline,
        discount_percent:percent
      };
    })});
  });
  if (admin) {
    app.get(base+'/review',ctx=>{auth(ctx); const tables=['users','progress','plans','plan_assignments','announcements','announcement_reads','activity','notifications','self_reports']; ctx.json({ok:true,groups:tables.map(table=>({table,count:db.get(`SELECT COUNT(*) AS c FROM ${table} WHERE verified=0`).c,rows:db.all(`SELECT * FROM ${table} WHERE verified=0 LIMIT 100`).map(row=>{delete row.password_hash; delete row.password_salt; delete row.avatar_photo; delete row.avatar_key; delete row.insurance_file; delete row.insurance_key; return row;})}))});});
    app.post(base+'/review/:table/:id',ctx=>{
      mutating(ctx);const u=auth(ctx);const table=ctx.params.table;const rid=parseId(ctx.params.id);
      if(!rid) fail('شناسه نامعتبر است');
      if(!['users','progress','plans','plan_assignments','announcements','announcement_reads','activity','notifications','self_reports'].includes(table)) fail('بخش نامعتبر');
      if(!db.get(`SELECT id FROM ${table} WHERE id=? AND verified=0`,rid)) fail('رکورد پیدا نشد',404);
      transaction(()=>{db.run(`UPDATE ${table} SET verified=1 WHERE id=?`,rid);db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',u.id,'verify',rid,table,db.now());});ctx.json({ok:true});
    });
    app.post(base+'/users',ctx=>{
      mutating(ctx);const actor=auth(ctx),b=ctx.body;
      if(!['member','coach'].includes(b.role)||!/^[-a-zA-Z0-9._]{3,30}$/.test(b.username||'')||typeof b.full_name!=='string'||b.full_name.trim().length<3) fail('نام، نقش و نام کاربری معتبر لازم است');
      const pwErr = validateNewPassword(b.password, { username: b.username });
      if (pwErr) fail(pwErr);
      if(db.findByUsername(b.username))fail('نام کاربری تکراری است',409);
      if(b.discipline&&!SPORTS.includes(b.discipline)) fail('رشته نامعتبر');
      if(b.phone&&!/^[+0-9 -]{7,20}$/.test(b.phone)) fail('تلفن معتبر نیست');
      const user=db.createUser({full_name:b.full_name,username:b.username,password:b.password,phone:b.phone||null,discipline:b.discipline||null},b.role);
      db.logActivity(actor.id,actor.full_name,'ساخت حساب',user.username);ctx.json({ok:true,user:db.publicUser(user)},201);
    });
    app.put(base+'/users/:id',ctx=>{
      mutating(ctx); const actor=auth(ctx), uid=parseId(ctx.params.id);
      if(!uid) fail('شناسه نامعتبر است');
      const user=db.findById(uid),b=ctx.body;
      if(!user || db.get('SELECT user_id FROM academy_admins WHERE user_id=?',user.id)) fail('حساب قابل ویرایش نیست',404);
      if(typeof b.full_name!=='string'||b.full_name.trim().length<3||b.full_name.length>150)fail('نام کامل معتبر نیست');
      if(b.discipline&&!SPORTS.includes(b.discipline))fail('رشته نامعتبر');
      if(b.phone&&!/^[+0-9 -]{7,20}$/.test(b.phone))fail('تلفن معتبر نیست');
      if(typeof b.active!=='boolean')fail('وضعیت حساب معتبر نیست');
      if(b.password!==undefined&&b.password!==null&&b.password!==''){
        const pwErr = validateNewPassword(b.password, { username: user.username });
        if (pwErr) fail(pwErr);
      }
      for(const key of ['age','weight_kg','height_cm'])if(b[key]!==''&&b[key]!==undefined&&b[key]!==null&&(!Number.isFinite(Number(b[key]))||Number(b[key])<0||Number(b[key])>400))fail('مقدار بدنی معتبر نیست');
      const patch={};for(const key of ['full_name','phone','discipline','gender','birth_date','blood_group','age','weight_kg','height_cm','belt','notes','active'])if(b[key]!==undefined)patch[key]=b[key];
      transaction(()=>{db.updateUser(user.id,patch);if(b.password)db.setPassword(user.id,b.password);db.logActivity(actor.id,actor.full_name,'ویرایش حساب توسط مدیر',user.username);});
      ctx.json({ok:true,user:db.publicUser(db.findById(user.id))});
    });
    app.delete(base+'/users/:id',ctx=>{
      mutating(ctx); const actor=auth(ctx), uid=parseId(ctx.params.id);
      if (!requireAdminReauth(ctx, actor)) return;
      if(!uid) fail('شناسه نامعتبر است');
      const user=db.findById(uid);
      if(!user || uid===actor.id || db.get('SELECT user_id FROM academy_admins WHERE user_id=?',user.id)) fail('حساب قابل حذف نیست',404);
      db.deleteMemberCascade(user.id, actor.id);
      db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',actor.id,'delete_user',uid,user.role,db.now());
      db.logActivity(actor.id,actor.full_name,'حساب کاربر را حذف کرد',user.username);
      logSecurityEvent('admin_user_deleted', { scope: 'admin', userId: actor.id, ip: getClientIp(ctx.req), route: base + '/users/:id', status: 200 });
      ctx.json({ok:true});
    });
    app.get(base+'/attendance-reports',ctx=>{
      auth(ctx);
      const classById = new Map(records('classes').map(c => [c.id, c.data]));
      const rawSubs = db.listAttendanceSubmissions({
        coach_id: ctx.query.coach_id ? parseId(ctx.query.coach_id) : undefined,
        discipline: ctx.query.discipline ? String(ctx.query.discipline).trim() : undefined,
        limit: 150
      });
      const memberIds = [...new Set(rawSubs.flatMap(s => (s.entries || []).map(e => Number(e.user_id))).filter(id => Number.isSafeInteger(id) && id > 0))];
      const memberById = new Map();
      if (memberIds.length) {
        const ph = memberIds.map(() => '?').join(',');
        for (const u of db.all(`SELECT id, full_name FROM users WHERE id IN (${ph})`, ...memberIds)) {
          memberById.set(u.id, u.full_name);
        }
      }
      const rows = rawSubs.map(s => ({
        ...s,
        class_title: s.class_id ? (classById.get(s.class_id)?.title || null) : null,
        session_date_jalali: fmtDateJalali(s.session_date),
        created_at_jalali: formatJalaliDateTime(s.created_at),
        entries: (s.entries || []).map(e => ({ ...e, full_name: memberById.get(Number(e.user_id)) || 'شاگرد' }))
      }));
      ctx.json({ok:true,reports:rows});
    });
    app.get(base+'/tuition/receipts',ctx=>{
      auth(ctx);
      const status=['pending','approved','rejected'].includes(ctx.query.status)?ctx.query.status:undefined;
      const year=ctx.query.year!==undefined&&ctx.query.year!==''?Number(ctx.query.year):undefined;
      if(year!==undefined&&(!Number.isInteger(year)||year<1300||year>1600)) fail('سال شمسی معتبر نیست');
      const month=ctx.query.month!==undefined&&ctx.query.month!==''?Number(ctx.query.month):undefined;
      if(month!==undefined&&(!Number.isInteger(month)||month<1||month>12)) fail('ماه معتبر نیست');
      const receipts=db.listTuitionReceipts({status,year,month,limit:200}).map(r=>({
        ...r,
        created_at_jalali:formatJalaliDateTime(r.created_at),
        reviewed_at_jalali:r.reviewed_at?formatJalaliDateTime(r.reviewed_at):null
      }));
      const pendingCount=db.get("SELECT COUNT(*) AS c FROM tuition_receipts r JOIN users u ON u.id = r.user_id WHERE r.status = 'pending' AND u.verified = 1").c;
      ctx.json({ok:true,receipts,pendingCount});
    });
    app.get(base+'/tuition/receipts/:id/image',ctx=>{
      auth(ctx);
      const id=parseId(ctx.params.id);
      if(!id) fail('شناسه فیش نامعتبر است');
      const item=db.getTuitionReceiptImage(id);
      if(!item) fail('فیش پیدا نشد',404);
      if(item.buffer) return ctx.binary(item.buffer,item.mime,{etag:item.etag});
      if(item.dataUrl) return ctx.image(item.dataUrl);
      fail('تصویر فیش ثبت نشده است',404);
    });
    app.post(base+'/tuition/receipts/:id/review',ctx=>{
      mutating(ctx); const u=auth(ctx), id=parseId(ctx.params.id);
      if(!id) fail('شناسه فیش نامعتبر است');
      const b=ctx.body||{};
      const status=b.status;
      if(!['approved','rejected'].includes(status)) fail('وضعیت بررسی باید تایید یا رد باشد');
      const coach_note=b.coach_note?sanitize(String(b.coach_note).trim(),500):'';
      const updated=db.reviewTuitionReceipt(id,{status,coach_note},u.id);
      if(!updated) fail('فیش مورد نظر پیدا نشد',404);
      const member=db.findById(updated.user_id);
      const periodLabel=`${JALALI_MONTHS[updated.month-1]} ${faNum(updated.year)}`;
      db.pushNotification(updated.user_id,{
        type:'tuition_review',
        title:status==='approved'?`فیش شهریه ${periodLabel} توسط مدیریت تایید شد ✓`:`فیش شهریه ${periodLabel} تایید نشد`,
        body:coach_note||(status==='approved'?`پرداخت با کد پیگیری ${updated.tracking_code} توسط مدیریت تایید گردید.`:'لطفاً جزئیات فیش را بررسی و مجدداً ارسال کنید.')
      });
      db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',u.id,'tuition:'+status,id,'tuition_receipts',db.now());
      db.logActivity(u.id,u.full_name,status==='approved'?'فیش شهریه را تایید کرد':'فیش شهریه را رد کرد',`${member?member.full_name:'شاگرد'} — ${periodLabel}`);
      ctx.json({ok:true,receipt:updated});
    });
    app.get(base+'/tuition/export',ctx=>{
      auth(ctx);
      const j=todayJalali();
      const year=ctx.query.year!==undefined&&ctx.query.year!==''?Number(ctx.query.year):undefined;
      if(year!==undefined&&(!Number.isInteger(year)||year<1300||year>1600)) fail('سال شمسی معتبر نیست');
      const statusLabel={pending:'در انتظار بررسی مدیریت',approved:'تایید شده',rejected:'رد شده'};
      const csvCell=(c)=>{let s=String(c===null||c===undefined?'':c);if(/^[\s\uFEFF]*[=+\-@]/.test(s))s="'"+s;return `"${s.replace(/"/g,'""')}"`;};
      const receipts=db.listTuitionReceipts({year,limit:500});
      const header=['نام شاگرد','رشته','کمربند','سال','ماه','مبلغ (تومان)','۴ رقم کارت','کد پیگیری','وضعیت','یادداشت شاگرد','پاسخ مدیریت','تاریخ ثبت (شمسی)'];
      const lines=[header.map(csvCell).join(',')];
      for(const r of receipts){
        lines.push([r.full_name,r.discipline||'-',db.isKarateDiscipline(r.discipline)?(r.belt||'-'):'-',r.year,JALALI_MONTHS[r.month-1]||r.month,r.amount_toman,r.card_last4||'-',r.tracking_code,statusLabel[r.status]||r.status,r.note||'',r.coach_note||'',formatJalaliDateTime(r.created_at)].map(csvCell).join(','));
      }
      ctx.res.setHeader('Content-Disposition',`attachment; filename="tuition-receipts-${year||j.jy}.csv"`);
      ctx.text('\uFEFF'+lines.join('\r\n'),200,'text/csv; charset=utf-8');
    });
    app.get(base+'/coach-invites',ctx=>{
      auth(ctx);
      const nowIso=db.now();
      const invites=db.all(`
        SELECT ci.id,ci.code_prefix,ci.label,ci.discipline,ci.created_at,ci.expires_at,ci.used_at,ci.revoked_at,
               creator.full_name AS created_by_name,
               used.full_name AS used_by_name,used.username AS used_by_username
        FROM coach_invites ci
        LEFT JOIN users creator ON creator.id=ci.created_by
        LEFT JOIN users used ON used.id=ci.used_by
        ORDER BY ci.id DESC LIMIT 100
      `).map(r=>({ ...r, status:inviteStatus(r,nowIso), created_at_jalali:formatJalaliDateTime(r.created_at), expires_at_jalali:formatJalaliDateTime(r.expires_at) }));
      const coaches=db.all(`SELECT * FROM users WHERE role='coach' AND id NOT IN (SELECT user_id FROM academy_admins) ORDER BY id DESC`).map(db.publicUser);
      ctx.json({ok:true,invites,coaches});
    });
    app.post(base+'/coach-invites',ctx=>{
      mutating(ctx); const actor=auth(ctx), b=ctx.body||{};
      if (!requireAdminReauth(ctx, actor)) return;
      const label=b.label?sanitize(String(b.label).trim(),120):null;
      const discipline=b.discipline?String(b.discipline).trim():null;
      if(discipline && !SPORTS.includes(discipline)) fail('رشته نامعتبر است');
      const days=b.expires_days===undefined||b.expires_days===''?7:Number(enNum(String(b.expires_days)));
      if(!Number.isInteger(days)||days<1||days>90) fail('مدت اعتبار کد باید بین ۱ تا ۹۰ روز باشد');
      let code;
      if(b.custom_code!==undefined&&b.custom_code!==null&&String(b.custom_code).trim()!==''){
        code=String(b.custom_code).trim().toUpperCase();
        if(!/^[A-Z0-9_-]{6,32}$/.test(code)) fail('کد دلخواه باید بین ۶ تا ۳۲ کاراکتر انگلیسی، عدد، - یا _ باشد');
      } else {
        const hex=crypto.randomBytes(6).toString('hex').toUpperCase();
        code=`COACH-${hex.slice(0,4)}-${hex.slice(4,8)}-${hex.slice(8,12)}`;
      }
      const codeHash=hashInviteCode(code);
      if(db.get('SELECT id FROM coach_invites WHERE code_hash=?',codeHash)) fail('این کد قبلاً ثبت شده است؛ کد دیگری انتخاب کنید',409);
      const codePrefix=code.slice(0,Math.min(10,Math.max(4,code.length-3)))+'-****';
      const ts=db.now();
      const expiresAt=new Date(Date.now()+days*86400*1000).toISOString();
      const id=transaction(()=>{
        const ins=db.run('INSERT INTO coach_invites(code_hash,code_prefix,label,discipline,created_by,created_at,expires_at) VALUES (?,?,?,?,?,?,?)',codeHash,codePrefix,label,discipline,actor.id,ts,expiresAt);
        const recId=Number(ins.lastInsertRowid);
        db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',actor.id,'create_coach_invite',recId,'coach_invites',ts);
        db.logActivity(actor.id,actor.full_name,'ساخت کد مخصوص دعوت مربی',codePrefix);
        return recId;
      });
      ctx.json({ok:true,code,invite:{id,code_prefix:codePrefix,label,discipline,created_at:ts,created_at_jalali:formatJalaliDateTime(ts),expires_at:expiresAt,expires_at_jalali:formatJalaliDateTime(expiresAt),used_at:null,revoked_at:null,status:'فعال'}},201);
    });
    app.post(base+'/coach-invites/:id/revoke',ctx=>{
      mutating(ctx); const actor=auth(ctx), id=parseId(ctx.params.id);
      if(!id) fail('شناسه نامعتبر است');
      transaction(()=>{
        const row=db.get('SELECT * FROM coach_invites WHERE id=?',id);
        if(!row) fail('کد دعوت پیدا نشد',404);
        if(row.used_at||row.revoked_at) fail('این کد دیگر قابل لغو نیست',409);
        const ts=db.now();
        db.run('UPDATE coach_invites SET revoked_at=? WHERE id=?',ts,id);
        db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',actor.id,'revoke_coach_invite',id,'coach_invites',ts);
      });
      ctx.json({ok:true});
    });
    app.post(base+'/orders/:id/status',ctx=>{
      mutating(ctx); const u=auth(ctx), oid=parseId(ctx.params.id);
      if(!oid) fail('شناسه نامعتبر است');
      const r=record(oid,'orders');const status=ctx.body.status;
      if(!['تأییدشده','تحویل‌شده','لغوشده'].includes(status))fail('وضعیت نامعتبر');
      transaction(()=>{
        const current=record(r.id,'orders');
        if(current.data.status==='لغوشده'||current.data.status==='تحویل‌شده')fail('سفارش نهایی شده است',409);
        if(status==='لغوشده'){const p=record(current.data.product_id,'products');p.data.stock+=current.data.quantity;db.run('UPDATE academy_records SET data=? WHERE id=?',JSON.stringify(p.data),p.id);}
        current.data.status=status;db.run('UPDATE academy_records SET data=?,updated_at=? WHERE id=?',JSON.stringify(current.data),db.now(),r.id);
        db.run('INSERT INTO academy_audit(actor_id,action,record_id,kind,created_at) VALUES (?,?,?,?,?)',u.id,'order:'+status,r.id,'orders',db.now());
      });ctx.json({ok:true});
    });
    app.get(base+'/audit',ctx=>{
      auth(ctx);
      ctx.json({ok:true,rows:db.all('SELECT * FROM academy_audit ORDER BY id DESC LIMIT 200').map(r=>({...r,created_at_jalali:formatJalaliDateTime(r.created_at)}))});
    });
  }
}
module.exports={mount,init,save,records,record,adminUser,transaction,ensureBootstrapAdmin,registerCoachWithInvite};
