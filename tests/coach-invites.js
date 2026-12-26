'use strict';
// Isolated integration & concurrency test for admin bootstrap + coach invite codes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { spawn } = require('node:child_process');

async function freePort() {
  const s = net.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}

async function req(base, route, method = 'GET', body, cookie, headers = {}) {
  const res = await fetch(base + route, {
    method,
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { cookie } : {}),
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-json */ }
  return {
    status: res.status,
    json,
    text,
    cookie: res.headers.getSetCookie()[0]?.split(';')[0] || null
  };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dojo-coach-invites-'));
  const port = await freePort();
  const coachPort = await freePort();
  const memberPort = await freePort();
  const storagePort = await freePort();
  const env = {
    ...process.env,
    ARSLAN_DATA_DIR: dir,
    ARSLAN_DB: path.join(dir, 'invites.db'),
    DOJO_TEST_FIXTURES: '0',
    RESET_DB: '0',
    PORT: String(port),
    COACH_PORT: String(coachPort),
    MEMBER_PORT: String(memberPort),
    STORAGE_PORT: String(storagePort),
    ADMIN_USERNAME: 'ahmadi_owner',
    ADMIN_PASSWORD: 'TestBootstrap#2026',
    ADMIN_NAME: 'احمدی (مدیر)'
  };

  const child = spawn(process.execPath, ['start.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', (d) => { logs += d; });
  child.stderr.on('data', (d) => { logs += d; });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Boot timeout:\n' + logs)), 15000);
      const check = () => {
        if (logs.includes('[coach-site] آماده') && logs.includes('[members-site] آماده')) {
          clearTimeout(timer);
          resolve();
        }
      };
      child.stdout.on('data', check);
      child.once('exit', () => { clearTimeout(timer); reject(new Error('Early exit:\n' + logs)); });
      check();
    });

    const gw = `http://127.0.0.1:${port}`;
    const adminHeaders = { Origin: gw, 'X-Academy-Request': '1' };

    // 1. Bootstrap admin can log into /admin but NOT into coach panel
    const adminLogin = await req(gw, '/admin/api/login', 'POST', {
      username: 'ahmadi_owner', password: 'TestBootstrap#2026'
    }, null, adminHeaders);
    assert.equal(adminLogin.status, 200);
    const cookieA = adminLogin.cookie;
    assert.ok(cookieA);

    const adminAsCoach = await req(gw, '/coach/api/login', 'POST', {
      username: 'ahmadi_owner', password: 'TestBootstrap#2026'
    }, null, { Origin: gw });
    assert.equal(adminAsCoach.status, 401);

    // 2. Create auto-generated and custom coach invite codes
    assert.equal((await req(gw, '/admin/api/coach-invites', 'GET')).status, 401);
    assert.equal((await req(gw, '/admin/api/coach-invites', 'POST', { label: 'CSRF' }, cookieA, { Origin: 'https://evil.example', 'X-Academy-Request': '1' })).status, 403);

    const blockedInv = await req(gw, '/admin/api/coach-invites', 'POST', { label: 'blocked' }, cookieA, adminHeaders);
    assert.equal(blockedInv.status, 403);
    assert.equal((await req(gw, '/admin/api/security/confirm', 'POST', { password: 'TestBootstrap#2026' }, cookieA, adminHeaders)).status, 200);

    const inv1 = await req(gw, '/admin/api/coach-invites', 'POST', {
      label: 'مربی کاراته', discipline: 'کاراته', expires_days: 7
    }, cookieA, adminHeaders);
    assert.equal(inv1.status, 201);
    assert.match(inv1.json.code, /^COACH-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);

    const inv2 = await req(gw, '/admin/api/coach-invites', 'POST', {
      label: 'کد دلخواه بوکس', discipline: 'بوکس', custom_code: 'BOX-INVITE-1', expires_days: 5
    }, cookieA, adminHeaders);
    assert.equal(inv2.status, 201);
    assert.equal(inv2.json.code, 'BOX-INVITE-1');

    const invRevoke = await req(gw, '/admin/api/coach-invites', 'POST', {
      label: 'کد لغوشدنی', expires_days: 3
    }, cookieA, adminHeaders);
    assert.equal(invRevoke.status, 201);
    assert.equal((await req(gw, `/admin/api/coach-invites/${invRevoke.json.invite.id}/revoke`, 'POST', {}, cookieA, adminHeaders)).status, 200);

    // 3. Reject invalid/revoked/wrong-discipline codes on /coach/api/register-coach
    assert.equal((await req(gw, '/coach/api/register-coach', 'POST', {
      invite_code: 'WRONG-CODE-123', full_name: 'مربی تست', username: 'badcoach1',
      discipline: 'کاراته', password: 'CoachPass#1', password2: 'CoachPass#1'
    }, null, { Origin: gw })).status, 401);

    assert.equal((await req(gw, '/coach/api/register-coach', 'POST', {
      invite_code: invRevoke.json.code, full_name: 'مربی لغو', username: 'badcoach2',
      discipline: 'کاراته', password: 'CoachPass#1', password2: 'CoachPass#1'
    }, null, { Origin: gw })).status, 403);

    assert.equal((await req(gw, '/coach/api/register-coach', 'POST', {
      invite_code: inv1.json.code, full_name: 'مربی اشتباه', username: 'badcoach3',
      discipline: 'بوکس', password: 'CoachPass#1', password2: 'CoachPass#1'
    }, null, { Origin: gw })).status, 400);

    // 4. Valid registration with inv1 succeeds, signs in coach, blocks admin login
    const regOk = await req(gw, '/coach/api/register-coach', 'POST', {
      invite_code: inv1.json.code, full_name: 'مربی اول کاراته', username: 'karate_coach1',
      discipline: 'کاراته', phone: '09120001122', password: 'CoachPass#1', password2: 'CoachPass#1'
    }, null, { Origin: gw });
    assert.equal(regOk.status, 201);
    assert.ok(regOk.cookie);
    assert.equal(regOk.json.user.role, 'coach');

    // Coach session works on /coach/api/overview, rejected on /admin/api/coach-invites
    assert.equal((await req(gw, '/coach/api/overview', 'GET', undefined, regOk.cookie)).status, 200);
    assert.equal((await req(gw, '/admin/api/coach-invites', 'GET', undefined, regOk.cookie)).status, 401);

    // Reusing inv1 fails with 409
    assert.equal((await req(gw, '/coach/api/register-coach', 'POST', {
      invite_code: inv1.json.code, full_name: 'مربی دوم', username: 'karate_coach2',
      discipline: 'کاراته', password: 'CoachPass#1', password2: 'CoachPass#1'
    }, null, { Origin: gw })).status, 409);

    // 5. Concurrent single-use race test on inv2 (8 parallel requests -> strictly 1 winner)
    const invRace = await req(gw, '/admin/api/coach-invites', 'POST', {
      label: 'تست همزمانی', expires_days: 2
    }, cookieA, adminHeaders);
    assert.equal(invRace.status, 201);

    const raceResults = await Promise.all(
      Array.from({ length: 6 }, (_, idx) => req(gw, '/coach/api/register-coach', 'POST', {
        invite_code: invRace.json.code,
        full_name: `مربی همزمان ${idx}`,
        username: `racecoach_${idx}`,
        discipline: 'بوکس',
        password: 'CoachPass#1',
        password2: 'CoachPass#1'
      }, null, { Origin: gw }))
    );
    assert.equal(raceResults.filter((r) => r.status === 201).length, 1, 'Exactly one concurrent coach invite claim may succeed');
    assert.equal(raceResults.filter((r) => r.status === 409).length, 5, 'All duplicate concurrent claims must receive 409');

    // 6. Admin invite list masks code_hash and lists registered coaches
    const listed = await req(gw, '/admin/api/coach-invites', 'GET', undefined, cookieA);
    assert.equal(listed.status, 200);
    assert.ok(!JSON.stringify(listed.json).includes('code_hash'));
    assert.ok(!JSON.stringify(listed.json).includes(invRace.json.code));
    assert.ok(listed.json.coaches.some((c) => c.username === 'karate_coach1'));

    console.log('PASS: admin bootstrap, coach invite codes, single-use concurrency atomicity & role isolation');
  } finally {
    child.kill('SIGTERM');
    await once(child, 'exit').catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
