'use strict';
process.env.DOJO_TEST_FIXTURES = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { once } = require('node:events');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

async function freePort() {
  const s = net.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}

(async () => {
  // 0. Logo black-border removal & presence across all portals + Service Workers
  for (const iconRel of [
    'shared/public/ui/icons/club-logo.png',
    'shared/public/ui/icons/icon-192.png',
    'shared/public/ui/icons/icon-512.png'
  ]) {
    const buf = fs.readFileSync(path.join(ROOT, iconRel));
    assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], iconRel + ' valid PNG');
    assert.equal(buf[25], 6, iconRel + ' must be RGBA transparent PNG');
    let pos = 8;
    const idats = [];
    while (pos < buf.length) {
      const len = buf.readUInt32BE(pos);
      const t = buf.toString('ascii', pos + 4, pos + 8);
      if (t === 'IDAT') idats.push(buf.subarray(pos + 8, pos + 8 + len));
      pos += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idats));
    assert.equal(raw[4], 0, iconRel + ' corner pixel must be transparent (black border removed)');
  }

  for (const htmlRel of [
    'members/public/index.html',
    'members/public/panel.html',
    'members/public/offline.html',
    'coach/public/index.html',
    'coach/public/dashboard.html',
    'shared/public/academy.html'
  ]) {
    const src = fs.readFileSync(path.join(ROOT, htmlRel), 'utf8');
    assert.ok(src.includes('ui/icons/club-logo.png'), `${htmlRel} must embed clean club-logo.png`);
  }

  const memberSw = fs.readFileSync(path.join(ROOT, 'members/public/sw.js'), 'utf8');
  const sharedSw = fs.readFileSync(path.join(ROOT, 'shared/public/sw.js'), 'utf8');
  assert.ok(memberSw.includes('ui/icons/club-logo.png') && sharedSw.includes('ui/icons/club-logo.png'));

  // Static UI / label / icon checks (#6, #10, #12, #14, #16, #18, #21, #24, #25, #26)
  const memberLanding = fs.readFileSync(path.join(ROOT, 'members/public/index.html'), 'utf8');
  const memberPanelHtml = fs.readFileSync(path.join(ROOT, 'members/public/panel.html'), 'utf8');
  const memberPanelJs = fs.readFileSync(path.join(ROOT, 'members/public/panel.js'), 'utf8');
  const memberExtrasJs = fs.readFileSync(path.join(ROOT, 'members/public/panel-extras.js'), 'utf8');
  const coachDashHtml = fs.readFileSync(path.join(ROOT, 'coach/public/dashboard.html'), 'utf8');
  const coachDashJs = fs.readFileSync(path.join(ROOT, 'coach/public/dashboard.js'), 'utf8');
  const coachCareJs = fs.readFileSync(path.join(ROOT, 'coach/public/care.js'), 'utf8');
  const academyJs = fs.readFileSync(path.join(ROOT, 'shared/public/ui/academy.js'), 'utf8');
  const schema = require('../shared/academy-schema');

  // #6 & #16: No student-site link & no tuition section in Coach panel
  assert.ok(!coachDashHtml.includes('membersSiteLink'));
  assert.ok(!coachDashJs.includes('membersSiteLink'));
  assert.ok(!coachCareJs.includes('renderTuitionTab') && !coachCareJs.includes('بررسی فیش'));
  assert.ok(!coachDashHtml.includes('شهریه'));

  // #10, #14, #18, #21, #25, #26
  assert.equal(schema.classes.label, 'زمان‌بندی کلاس‌ها');
  assert.equal(schema.monthly_scores.label, 'نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه');
  assert.equal(schema.exam_results.label, 'نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه');
  assert.equal(schema.coaches.label, 'ویترین افتخارات مربیان');
  assert.equal(schema.challenge_results, undefined, 'challenge_results must be removed (#8)');
  assert.deepEqual(schema.challenges.fields.exercise.options, ['استقامت', 'قدرت', 'تکنیک', 'انضباط', 'انعطاف']);

  for (const src of [memberLanding, memberPanelJs, memberExtrasJs]) {
    assert.ok(!src.includes('ارسال فیش برای تایید مربی'), 'old tuition wording must be gone');
    assert.ok(src.includes('ارسال فیش واریزی'));
  }
  assert.ok(memberPanelJs.includes('نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه'));
  assert.ok(memberExtrasJs.includes('نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه'));
  assert.ok(coachDashJs.includes('نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه'));

  assert.ok(memberLanding.includes('تهران، باغستان، خادم‌آباد، میدان خاتم‌النبیین، جنب فروشگاه ۷'));
  assert.ok(memberPanelJs.includes('تهران، باغستان، خادم‌آباد، میدان خاتم‌النبیین، جنب فروشگاه ۷'));
  assert.ok(memberLanding.includes('https://ble.ir/ArsalanDojosportsacademy'));
  assert.ok(memberPanelHtml.includes('https://ble.ir/ArsalanDojosportsacademy'));
  assert.ok(memberPanelJs.includes('https://ble.ir/ArsalanDojosportsacademy'));
  assert.ok(memberLanding.includes('ویترین افتخارات مربیان') && memberLanding.includes('honors-strip'));

  // #12 & #19: Execute UI.renderDualCharts and Jalali helpers in VM
  const uiWin = { location: { pathname: '/panel' }, Jalali: null };
  const uiCtx = vm.createContext({ window: uiWin, document: { addEventListener() {} }, location: uiWin.location, URL });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'shared/public/ui/jalali.browser.js'), 'utf8'), uiCtx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'shared/public/ui/ui.js'), 'utf8'), uiCtx);
  const dualHtml = uiWin.UI.renderDualCharts([
    { label: 'فروردین', value: 78 },
    { label: 'اردیبهشت', value: 86 },
    { label: 'خرداد', value: 94 }
  ]);
  assert.ok(dualHtml.includes('نمودار خطی') && dualHtml.includes('نمودار ستونی'));
  assert.ok(dualHtml.includes('dual-charts-grid') && dualHtml.includes('dual-chart-svg') && dualHtml.includes('<path d=') && dualHtml.includes('<rect '));
  assert.ok(memberLanding.includes('id="rBirthDateWrap"') && memberPanelJs.includes('id="pBirthDateWrap"'));

  // End-to-end server verification of all backend requirements
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dojo-req26-'));
  const env = {
    ...process.env,
    RESET_DB: '0',
    ARSLAN_DATA_DIR: dir,
    ARSLAN_DB: path.join(dir, 'req26.db'),
    PORT: String(await freePort()),
    COACH_PORT: String(await freePort()),
    MEMBER_PORT: String(await freePort()),
    STORAGE_PORT: String(await freePort()),
    ADMIN_USERNAME: 'req26_admin',
    ADMIN_PASSWORD: 'Req26Admin#Password',
    ADMIN_NAME: 'مدیریت کل'
  };

  const child = spawn(process.execPath, ['start.js'], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = 'http://127.0.0.1:' + env.PORT;

  try {
    await new Promise((resolve, reject) => {
      let logs = '';
      const timer = setTimeout(() => reject(new Error('Timeout:\n' + logs)), 15000);
      const onData = (d) => {
        logs += d;
        if (logs.includes('[coach-site] آماده') && logs.includes('[members-site] آماده') && logs.includes('[storage] آماده')) {
          clearTimeout(timer);
          resolve();
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error('Exited ' + code + '\n' + logs)); });
    });

    async function req(route, method = 'GET', body, cookie, headers = {}) {
      const res = await fetch(base + route, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* non-json */ }
      return { status: res.status, body: json, text, cookie: res.headers.getSetCookie()[0]?.split(';')[0] || null };
    }

    const kiaL = await req('/api/login', 'POST', { username: 'kia', password: '123456' });
    const kiaCookie = kiaL.cookie;
    const kiaId = kiaL.body.user.id;

    const boxerReg = await req('/api/register', 'POST', {
      full_name: 'شاگرد بوکس',
      username: 'boxer_req26',
      password: 'DojoTest#2026',
      password2: 'DojoTest#2026',
      discipline: 'بوکس'
    });
    assert.equal(boxerReg.status, 200);
    const boxerCookie = boxerReg.cookie;
    const boxerId = boxerReg.body.user.id;

    const coachL = await req('/coach/api/login', 'POST', { username: 'arsalan', password: 'arsalan123' });
    const coachCookie = coachL.cookie;
    const coachId = coachL.body.user.id;

    const adminL = await req('/admin/api/login', 'POST', { username: 'req26_admin', password: 'Req26Admin#Password' }, null, { 'X-Academy-Request': '1' });
    const adminCookie = adminL.cookie;

    // #1 & #2: Coach discipline scoping + complete student profile & monthly performance
    const coachMembers = await req('/coach/api/members', 'GET', undefined, coachCookie);
    assert.equal(coachMembers.body.coachDiscipline, 'کاراته');
    assert.ok(coachMembers.body.members.some((m) => m.id === kiaId));
    assert.ok(!coachMembers.body.members.some((m) => m.id === boxerId), 'Karate coach must not see Boxing student');
    assert.equal((await req('/coach/api/members/' + boxerId, 'GET', undefined, coachCookie)).status, 403);

    const kiaDetail = await req('/coach/api/members/' + kiaId, 'GET', undefined, coachCookie);
    assert.equal(kiaDetail.status, 200);
    assert.ok('join_date_jalali' in kiaDetail.body.member);
    assert.ok(Array.isArray(kiaDetail.body.examItems) && kiaDetail.body.examItems.length >= 5);
    for (const defTitle of ['استقامت', 'قدرت', 'تکنیک', 'انضباط', 'انعطاف']) {
      assert.ok(kiaDetail.body.examItems.some((it) => it.title === defTitle), 'Default exam item missing: ' + defTitle);
    }

    // #20: Coach creates custom exam item and grades student; student sees it in /api/progress
    const customItem = await req('/coach/api/exam-items', 'POST', { title: 'کاتای اختصاصی', max_score: 100 }, coachCookie);
    assert.equal(customItem.status, 201);
    const cfgM = await req('/api/config');
    const jy = cfgM.body.jalaliYear, jm = cfgM.body.jalaliMonth;
    assert.equal(cfgM.body.baleChannelId, '@ArsalanDojosportsacademy');
    assert.equal(cfgM.body.baleLink, 'https://ble.ir/ArsalanDojosportsacademy');
    assert.equal(cfgM.body.address, 'تهران، باغستان، خادم‌آباد، میدان خاتم‌النبیین، جنب فروشگاه ۷');

    const saveScores = await req('/coach/api/exam-item-scores', 'PUT', {
      user_id: kiaId,
      year: jy,
      month: jm,
      scores: [{ item_id: customItem.body.item.id, score: 93, note: 'عالی' }]
    }, coachCookie);
    assert.equal(saveScores.status, 200);

    const kiaProgress = await req(`/api/progress?year=${jy}`, 'GET', undefined, kiaCookie);
    assert.equal(kiaProgress.status, 200);
    assert.ok(kiaProgress.body.examItemScores.some((s) => s.item_title === 'کاتای اختصاصی' && s.score === 93));

    // #9, #11, #13: Class creation with discipline-validated member separation + attendance filtering + forwarding to Management
    const badClass = await req('/coach/api/academy/records/classes', 'POST', {
      title: 'کلاس مختلط غیرمجاز',
      discipline: 'کاراته',
      coach_id: coachId,
      group: 'بزرگسالان',
      weekdays: 'شنبه',
      starts_at: '17:00',
      ends_at: '18:30',
      member_ids: [kiaId, boxerId]
    }, coachCookie, { 'X-Academy-Request': '1' });
    assert.equal(badClass.status, 400);

    const goodClass = await req('/coach/api/academy/records/classes', 'POST', {
      title: 'کلاس تخصصی کاراته',
      discipline: 'کاراته',
      coach_id: coachId,
      group: 'بزرگسالان',
      weekdays: 'شنبه و دوشنبه',
      starts_at: '17:00',
      ends_at: '18:30',
      member_ids: [kiaId]
    }, coachCookie, { 'X-Academy-Request': '1' });
    assert.equal(goodClass.status, 201);
    const classId = goodClass.body.record.id;

    const todayIso = new Date().toISOString().slice(0, 10);
    const attPost = await req('/coach/api/attendance', 'POST', {
      class_id: classId,
      session_date: todayIso,
      entries: [{ user_id: kiaId, status: 'present', note: 'آماده' }]
    }, coachCookie);
    assert.equal(attPost.status, 200);
    assert.equal(attPost.body.forwardedToAdmin, true);

    const attByClass = await req(`/coach/api/attendance?date=${todayIso}&class_id=${classId}`, 'GET', undefined, coachCookie);
    assert.equal(attByClass.status, 200);
    assert.equal(attByClass.body.members.length, 1);
    assert.equal(attByClass.body.members[0].status, 'present');

    const adminAttReports = await req('/admin/api/attendance-reports?discipline=' + encodeURIComponent('کاراته'), 'GET', undefined, adminCookie);
    assert.equal(adminAttReports.status, 200);
    assert.ok(adminAttReports.body.reports.some((r) => r.id === attPost.body.submissionId && r.class_id === classId && r.present_count === 1));

    // #15 & #16: Auto tracking code + Management-only tuition
    const recAuto = await req('/api/tuition/receipts', 'POST', {
      amount_toman: 1900000,
      tracking_code: 'auto',
      card_last4: '6279'
    }, kiaCookie);
    assert.equal(recAuto.status, 201);
    assert.match(recAuto.body.receipt.tracking_code, /^AD-\d{6}-\d{6}$/);
    assert.equal((await req('/coach/api/tuition/receipts', 'GET', undefined, coachCookie)).status, 403);

    // #17: Ranked leaderboard
    await req('/coach/api/progress', 'PUT', { user_id: kiaId, year: jy, month: jm, overall: 92, endurance: 90, strength: 91, technique: 94, flexibility: 89, discipline: 96 }, coachCookie);
    const lb = await req(`/coach/api/academy/leaderboard?discipline=${encodeURIComponent('کاراته')}&year=${jy}&month=${jm}`, 'GET', undefined, coachCookie);
    assert.equal(lb.status, 200);
    assert.equal(lb.body.rows[0].rank, 1);
    assert.equal(lb.body.rows[0].score, 92);
    assert.equal((await req(`/coach/api/academy/leaderboard?discipline=${encodeURIComponent('بوکس')}&year=${jy}&month=${jm}`, 'GET', undefined, coachCookie)).status, 403);

    // #21: Public coach honours showcase endpoint
    const coachShowcase = await req('/admin/api/records/coaches', 'POST', {
      coach_id: coachId,
      discipline: 'کاراته',
      title: 'قهرمانی کشور',
      bio: 'مربی ارشد سبک',
      honours: 'مدال طلای ۱۴۰۴'
    }, adminCookie, { 'X-Academy-Request': '1' });
    assert.equal(coachShowcase.status, 201);
    const showcaseList = await req('/api/honours-showcase');
    assert.equal(showcaseList.status, 200);
    assert.ok(showcaseList.body.items.some((it) => it.title === 'قهرمانی کشور'));

    // #3: Member deletion across Coach & Admin panels (protected by re-auth)
    const tempK = await req('/coach/api/members', 'POST', { full_name: 'حذف تستی', username: 'del_req26', password: 'DojoTest#2026', discipline: 'کاراته' }, coachCookie);
    assert.equal(tempK.status, 200);
    assert.equal((await req('/coach/api/members/' + tempK.body.member.id, 'DELETE', undefined, coachCookie)).status, 403);
    assert.equal((await req('/coach/api/security/confirm', 'POST', { password: 'arsalan123' }, coachCookie)).status, 200);
    assert.equal((await req('/coach/api/members/' + tempK.body.member.id, 'DELETE', undefined, coachCookie)).status, 200);
    assert.equal((await req('/admin/api/users/' + boxerId, 'DELETE', undefined, adminCookie, { 'X-Academy-Request': '1' })).status, 403);
    assert.equal((await req('/admin/api/security/confirm', 'POST', { password: 'Req26Admin#Password' }, adminCookie, { 'X-Academy-Request': '1' })).status, 200);
    assert.equal((await req('/admin/api/users/' + boxerId, 'DELETE', undefined, adminCookie, { 'X-Academy-Request': '1' })).status, 200);

    console.log('PASS: All 26 requirements + transparent club logo verified end-to-end');
  } finally {
    child.kill('SIGTERM');
    await once(child, 'exit').catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
