'use strict';
process.env.DOJO_TEST_FIXTURES = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

async function freePort() {
  const s = net.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}

const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const FAKE_PNG = 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>', 'utf8').toString('base64');
const FAKE_PDF = 'data:application/pdf;base64,' + Buffer.from('not-actually-a-pdf', 'utf8').toString('base64');
const VALID_PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8').toString('base64');

async function spawnDojo(env) {
  const child = spawn(process.execPath, ['start.js'], {
    env,
    cwd: path.join(__dirname, '..'),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await new Promise((resolve, reject) => {
    let logs = '';
    const timer = setTimeout(() => reject(new Error('Startup timeout:\n' + logs)), 15000);
    const read = (chunk) => {
      logs += chunk;
      if (
        logs.includes('[storage] آماده') &&
        logs.includes('[coach-site] آماده') &&
        logs.includes('[members-site] آماده')
      ) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Exited (${code}):\n${logs}`));
    });
  });
  return child;
}

function rawHttpGet(urlStr, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method: 'GET',
      headers
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks)
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

(async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dojo-sec-'));
  const storageDir = path.join(rootDir, 'isolated-storage');
  const dbPath = path.join(rootDir, 'test.db');
  const storagePort = await freePort();
  const env = {
    ...process.env,
    RESET_DB: '0',
    ARSLAN_DATA_DIR: rootDir,
    ARSLAN_STORAGE_DIR: storageDir,
    ARSLAN_DB: dbPath,
    PORT: String(await freePort()),
    COACH_PORT: String(await freePort()),
    MEMBER_PORT: String(await freePort()),
    STORAGE_PORT: String(storagePort),
    STORAGE_PUBLIC_URL: `http://127.0.0.1:${storagePort}`,
    ADMIN_USERNAME: 'sec_admin',
    ADMIN_PASSWORD: 'SecAdminPass#2026',
    ADMIN_NAME: 'مدیر امنیت'
  };

  let child = await spawnDojo(env);
  const base = 'http://127.0.0.1:' + env.PORT;
  const storageBase = 'http://127.0.0.1:' + storagePort;

  async function api(route, body, cookie, method = body ? 'POST' : 'GET', extraHeaders = {}) {
    const res = await fetch(base + route, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { cookie } : {}),
        ...extraHeaders
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const text = await res.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch { /* raw */ }
    return { status: res.status, body: parsed, headers: res.headers, cookie: res.headers.getSetCookie()[0]?.split(';')[0] };
  }

  try {
    // 1. Two-part split health checks & directory isolation
    const gwHealth = await api('/healthz');
    assert.equal(gwHealth.status, 200);
    assert.equal(gwHealth.body.ok, true);
    assert.equal(gwHealth.body.storagePort, storagePort);

    const storageHealth = await fetch(storageBase + '/healthz');
    assert.equal(storageHealth.status, 200);
    const storageJson = await storageHealth.json();
    assert.equal(storageJson.service, 'storage');

    const unauthInternal = await fetch(storageBase + '/internal/stats');
    assert.equal(unauthInternal.status, 401);

    // Ensure storageDir is outside public webdirs and mode 0700
    assert.equal(storageDir.includes('public'), false);
    const stStat = fs.statSync(storageDir);
    assert.equal(stStat.mode & 0o777, 0o700);

    // Log in users
    const kiaLogin = await api('/api/login', { username: 'kia', password: '123456' });
    assert.equal(kiaLogin.status, 200);
    const kiaCookie = kiaLogin.cookie;
    const kiaId = kiaLogin.body.user.id;

    const reg = await api('/api/register', {
      username: 'sec_student2',
      full_name: 'شاگرد تست امنیت',
      password: 'DojoTest#2026',
      password2: 'DojoTest#2026',
      discipline: 'کاراته'
    });
    assert.equal(reg.status, 200);
    const secondCookie = reg.cookie;

    const coachLogin = await api('/coach/api/login', { username: 'arsalan', password: 'arsalan123' });
    assert.equal(coachLogin.status, 200);
    const coachCookie = coachLogin.cookie;

    const adminLogin = await api('/admin/api/login', { username: 'sec_admin', password: 'SecAdminPass#2026' }, null, 'POST', { 'X-Academy-Request': '1' });
    assert.equal(adminLogin.status, 200);
    const adminCookie = adminLogin.cookie;

    // 2. Magic-byte & structure rejection for spoofed MIME/data URLs & active PDFs
    assert.equal((await api('/api/me/photo', { photo_data: FAKE_PNG }, kiaCookie)).status, 400);
    assert.equal((await api('/api/me/insurance', { file_data: FAKE_PDF, file_name: 'fake.pdf' }, kiaCookie)).status, 400);
    const ACTIVE_JS_PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj\n<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8').toString('base64');
    assert.equal((await api('/api/me/insurance', { file_data: ACTIVE_JS_PDF, file_name: 'js.pdf' }, kiaCookie)).status, 400);
    assert.equal((await api('/api/tuition/receipts', {
      amount_toman: 1500000,
      tracking_code: 'TRK-FAKE',
      receipt_image: FAKE_PNG
    }, kiaCookie)).status, 400);

    // 2b. Image metadata (tEXt/EXIF/XMP/COM) & trailing polyglot payload stripping
    const storageMod = require('../shared/storage');
    // Build PNG with injected tEXt chunk and trailing <?php payload after IEND
    const pngBase = Buffer.from(PNG_1PX.split(',')[1], 'base64');
    const textPayload = Buffer.from('Comment\0SECRET_GPS_EXIF_DATA', 'ascii');
    const textChunk = Buffer.alloc(12 + textPayload.length);
    textChunk.writeUInt32BE(textPayload.length, 0);
    textChunk.write('tEXt', 4, 'ascii');
    textPayload.copy(textChunk, 8);
    const polyPng = Buffer.concat([
      pngBase.subarray(0, 33),
      textChunk,
      pngBase.subarray(33),
      Buffer.from('<?php system($_GET["c"]); ?>', 'ascii')
    ]);
    const polyPngUrl = 'data:image/png;base64,' + polyPng.toString('base64');
    const strippedPngUp = await api('/api/me/photo', { photo_data: polyPngUrl }, kiaCookie);
    assert.equal(strippedPngUp.status, 200);
    const fetchedPng = Buffer.from(await (await fetch(base + '/api/me/photo', { headers: { cookie: kiaCookie } })).arrayBuffer());
    assert.equal(fetchedPng.includes(Buffer.from('SECRET_GPS_EXIF_DATA')), false, 'PNG tEXt metadata must be stripped');
    assert.equal(fetchedPng.includes(Buffer.from('<?php')), false, 'Trailing polyglot payload after IEND must be stripped');

    // Verify JPEG EXIF APP1 & COM stripping
    const fakeJpg = Buffer.concat([
      Buffer.from([0xFF, 0xD8]),
      Buffer.from([0xFF, 0xE1, 0x00, 0x0C]), Buffer.from('Exif\0\0GPS1', 'ascii'),
      Buffer.from([0xFF, 0xFE, 0x00, 0x08]), Buffer.from('SECRET', 'ascii'),
      Buffer.from([0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00]),
      Buffer.from([0xFF, 0xDA, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3F, 0x00, 0x00, 0xFF, 0xD9]),
      Buffer.from('TRAILING_PHP', 'ascii')
    ]);
    const cleanedJpg = storageMod.stripJpegMetadata(fakeJpg);
    assert.equal(cleanedJpg.includes(Buffer.from('Exif')), false, 'JPEG APP1 EXIF must be stripped');
    assert.equal(cleanedJpg.includes(Buffer.from('SECRET')), false, 'JPEG COM comment must be stripped');
    assert.equal(cleanedJpg.includes(Buffer.from('TRAILING_PHP')), false, 'JPEG trailing payload must be stripped');

    // Verify WebP EXIF & XMP chunk stripping + VP8X flag clearing
    const vp8xChunk = Buffer.from([0x56, 0x50, 0x38, 0x58, 0x0A, 0x00, 0x00, 0x00, 0x2C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const exifChunk = Buffer.concat([Buffer.from('EXIF'), Buffer.from([0x04, 0x00, 0x00, 0x00]), Buffer.from('GPS!')]);
    const xmpChunk = Buffer.concat([Buffer.from('XMP '), Buffer.from([0x04, 0x00, 0x00, 0x00]), Buffer.from('XMP!')]);
    const vp8Chunk = Buffer.concat([Buffer.from('VP8 '), Buffer.from([0x04, 0x00, 0x00, 0x00]), Buffer.from([1, 2, 3, 4])]);
    const webpBody = Buffer.concat([vp8xChunk, exifChunk, xmpChunk, vp8Chunk]);
    const webpHdr = Buffer.alloc(12);
    webpHdr.write('RIFF', 0, 'ascii');
    webpHdr.writeUInt32LE(4 + webpBody.length, 4);
    webpHdr.write('WEBP', 8, 'ascii');
    const cleanedWebp = storageMod.stripWebpMetadata(Buffer.concat([webpHdr, webpBody]));
    assert.equal(cleanedWebp.includes(Buffer.from('GPS!')), false, 'WebP EXIF chunk must be stripped');
    assert.equal(cleanedWebp.includes(Buffer.from('XMP!')), false, 'WebP XMP chunk must be stripped');
    assert.equal(cleanedWebp[20] & (0x20 | 0x08 | 0x04), 0, 'WebP VP8X metadata flags must be cleared');

    // Verify path traversal key check
    assert.equal(storageMod.resolveSafeKey('../../etc/passwd'), null);
    assert.equal(storageMod.resolveSafeKey('avatars/202601/../../x.png'), null);

    // 3. Valid uploads stored off-domain & out of SQLite blobs
    const photoUp = await api('/api/me/photo', { photo_data: PNG_1PX }, kiaCookie);
    assert.equal(photoUp.status, 200);
    assert.equal(photoUp.body.user.has_photo, true);

    const insUp = await api('/api/me/insurance', { file_data: VALID_PDF, file_name: '../../evil/ins-1405.php' }, kiaCookie);
    assert.equal(insUp.status, 200);
    assert.equal(insUp.body.user.has_insurance, true);

    const insGet = await api('/api/me/insurance', null, kiaCookie);
    assert.equal(insGet.status, 200);
    assert.equal(insGet.body.file_name, 'ins-1405.pdf', 'uploaded file_name must strip path traversal and match verified extension');
    assert.ok(insGet.body.file_data.startsWith('data:application/pdf;base64,'));
    assert.ok(insGet.body.storage_url.startsWith(storageBase + '/s/'));

    // Signed URL on separate storage server returns PDF with strict CSP & nosniff
    const signedRes = await fetch(insGet.body.storage_url);
    assert.equal(signedRes.status, 200);
    assert.equal(signedRes.headers.get('content-type'), 'application/pdf');
    assert.equal(signedRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(signedRes.headers.get('content-security-policy').includes("default-src 'none'"));

    // Tampered token on storage server fails 403
    const badTokenRes = await fetch(insGet.body.storage_url + 'tampered');
    assert.equal(badTokenRes.status, 403);

    // Tuition receipt stored externally, omitted from list payload, streamed via /image endpoint
    const recCreate = await api('/api/tuition/receipts', {
      amount_toman: 1900000,
      tracking_code: 'TRK-OFFDOMAIN',
      receipt_image: PNG_1PX,
      note: 'رسید تست'
    }, kiaCookie);
    assert.equal(recCreate.status, 201);
    const recId = recCreate.body.receipt.id;
    assert.equal(recCreate.body.receipt.has_receipt_image, true);
    assert.equal(recCreate.body.receipt.receipt_image, undefined);

    const recList = await api('/api/tuition/receipts', null, kiaCookie);
    assert.equal(recList.status, 200);
    const listed = recList.body.receipts.find((r) => r.id === recId);
    assert.equal(listed.has_receipt_image, true);
    assert.equal(listed.receipt_image, undefined);

    // Member binary endpoint works for owner, blocked (404) for other student (IDOR check)
    const ownImgRes = await fetch(base + `/api/tuition/receipts/${recId}/image`, { headers: { cookie: kiaCookie } });
    assert.equal(ownImgRes.status, 200);
    assert.equal(ownImgRes.headers.get('content-type'), 'image/png');
    const idorImgRes = await fetch(base + `/api/tuition/receipts/${recId}/image`, { headers: { cookie: secondCookie } });
    assert.equal(idorImgRes.status, 404);

    // Coach is strictly blocked from tuition endpoints (management-only); Admin binary endpoint works
    assert.equal((await api('/coach/api/tuition/receipts', null, coachCookie)).status, 403);
    assert.equal((await fetch(base + `/coach/api/tuition/receipts/${recId}/image`, { headers: { cookie: coachCookie } })).status, 403);
    const adminRecList = await api('/admin/api/tuition/receipts', null, adminCookie);
    assert.equal(adminRecList.status, 200);
    const adminListed = adminRecList.body.receipts.find((r) => r.id === recId);
    assert.equal(adminListed.has_receipt_image, true);
    assert.equal(adminListed.receipt_image, undefined);
    const adminImgRes = await fetch(base + `/admin/api/tuition/receipts/${recId}/image`, { headers: { cookie: adminCookie } });
    assert.equal(adminImgRes.status, 200);

    // Verify SQLite cleared inline blobs & uses keys
    const sqlDb = new DatabaseSync(dbPath, { readOnly: true });
    const userRow = sqlDb.prepare('SELECT avatar_photo, avatar_key, insurance_file, insurance_key FROM users WHERE id = ?').get(kiaId);
    assert.equal(userRow.avatar_photo, null);
    assert.ok(userRow.avatar_key && userRow.avatar_key.startsWith('avatars/'));
    assert.equal(userRow.insurance_file, null);
    assert.ok(userRow.insurance_key && userRow.insurance_key.startsWith('insurance/'));
    const recRow = sqlDb.prepare('SELECT receipt_image, receipt_key FROM tuition_receipts WHERE id = ?').get(recId);
    assert.equal(recRow.receipt_image, null);
    assert.ok(recRow.receipt_key && recRow.receipt_key.startsWith('receipts/'));
    sqlDb.close();

    // 4. Security hardening: CSRF, spoofed proxy headers, invalid IDs, empty announcement orphan prevention, CSV injection, rate limiting
    assert.equal((await api('/api/profile', { full_name: 'X' }, kiaCookie, 'PUT', { origin: 'https://evil.ir' })).status, 403);
    assert.equal((await api('/api/profile', { full_name: 'X' }, kiaCookie, 'PUT', { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await api('/api/profile', { full_name: 'X' }, kiaCookie, 'PUT', { origin: 'null' })).status, 403);

    // Invalid IDs return 400
    assert.equal((await api('/coach/api/members/abc', null, coachCookie)).status, 400);
    assert.equal((await api('/api/announcements/notanid/read', {}, kiaCookie)).status, 400);

    // Empty announcement target fails BEFORE inserting orphan row
    const annBefore = await api('/coach/api/announcements', null, coachCookie);
    const emptyAnn = await api('/coach/api/announcements', { title: 'اعلان تست', body: 'متن اعلان تست', member_ids: [] }, coachCookie);
    assert.equal(emptyAnn.status, 400);
    const annAfter = await api('/coach/api/announcements', null, coachCookie);
    assert.equal(annAfter.body.announcements.length, annBefore.body.announcements.length);

    // CSV formula injection escaping
    const injMember = await api('/coach/api/members', {
      full_name: '=CMD|calc!A0',
      username: 'csv_inj_user',
      password: 'DojoTest#2026',
      discipline: 'کاراته'
    }, coachCookie);
    assert.equal(injMember.status, 200);
    assert.equal((await api('/coach/api/export/members', null, coachCookie)).status, 403);
    assert.equal((await api('/coach/api/security/confirm', { password: 'arsalan123' }, coachCookie)).status, 200);
    const csvRes = await api('/coach/api/export/members', null, coachCookie);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.body.includes(`"'=CMD|calc!A0"`));

    // 4b. Prototype pollution stripping, Host header injection, X-XSS-Protection: 0, sensitive artifact blocking, verifyPassword safety
    const { stripUnsafeKeys, isValidHostHeader } = require('../shared/server');
    const cleanedObj = stripUnsafeKeys(JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"p":1}},"ok":"yes"}'));
    assert.equal(({}).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(cleanedObj, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(cleanedObj, 'constructor'), false);
    assert.equal(cleanedObj.ok, 'yes');
    assert.equal(isValidHostHeader('arsalandojo.onrender.com'), true);
    assert.equal(isValidHostHeader('evil.com/@trusted'), false);
    assert.equal(isValidHostHeader('evil.com/path'), false);

    // Spoofed x-forwarded-host or invalid host must be rejected with 403/400
    assert.equal((await api('/api/profile', { full_name: 'X' }, kiaCookie, 'PUT', {
      origin: 'https://evil.com',
      'x-forwarded-host': 'evil.com/@trusted'
    })).status, 403);
    assert.equal((await rawHttpGet(base + '/ui/ui.js', { Host: 'evil.com/@bad' })).status, 400);

    // Sensitive dotfiles, source maps, and DB backups must return 404/400
    for (const blockedPath of ['/.env', '/.git/config', '/ui/ui.js.map', '/arslan-dojo.db', '/backup.sql', '/ui/ui.js;evil']) {
      const br = await fetch(base + blockedPath);
      assert.ok([400, 404].includes(br.status), `Expected 400/404 for ${blockedPath}, got ${br.status}`);
    }

    // verifyPassword safely rejects objects and oversized strings
    const dbMod = require('../shared/db');
    assert.equal(dbMod.verifyPassword({}, 'abcd', 'efgh'), false);
    assert.equal(dbMod.verifyPassword('a'.repeat(1000), 'abcd', 'efgh'), false);

    // Rate limiting on login (10 attempts/15m on member /api/login)
    let got429 = false;
    for (let i = 0; i < 14; i++) {
      const r = await api('/api/login', { username: 'kia', password: 'wrong-password' });
      if (r.status === 429) { got429 = true; break; }
    }
    assert.equal(got429, true);

    // 5. Performance: gzip compression, X-XSS-Protection: 0, & 304 Not Modified ETag on static assets
    const uiRes1 = await rawHttpGet(base + '/ui/ui.js', { 'Accept-Encoding': 'gzip' });
    assert.equal(uiRes1.status, 200);
    assert.equal(uiRes1.headers['x-xss-protection'], '0');
    assert.equal(uiRes1.headers['content-encoding'], 'gzip');
    assert.ok(uiRes1.headers.etag);

    const uiRes304 = await rawHttpGet(base + '/ui/ui.js', {
      'Accept-Encoding': 'gzip',
      'If-None-Match': uiRes1.headers.etag
    });
    assert.equal(uiRes304.status, 304);

    // 6. Legacy inline blob automatic startup migration test
    child.kill('SIGTERM');
    await once(child, 'exit');

    const rwDb = new DatabaseSync(dbPath);
    rwDb.prepare('UPDATE users SET avatar_photo = ?, avatar_key = NULL WHERE id = ?').run(PNG_1PX, kiaId);
    rwDb.close();

    child = await spawnDojo(env);

    const migratedPhoto = await fetch(base + '/api/me/photo', { headers: { cookie: kiaCookie } });
    assert.equal(migratedPhoto.status, 200);
    assert.equal(migratedPhoto.headers.get('content-type'), 'image/png');

    const verifyDb = new DatabaseSync(dbPath, { readOnly: true });
    const migratedRow = verifyDb.prepare('SELECT avatar_photo, avatar_key FROM users WHERE id = ?').get(kiaId);
    assert.equal(migratedRow.avatar_photo, null);
    assert.ok(migratedRow.avatar_key && migratedRow.avatar_key.startsWith('avatars/'));
    verifyDb.close();

    console.log('✓ Security, off-domain storage & performance test suite passed');
  } finally {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
})();
