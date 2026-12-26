/* ابزارهای مشترک رابط کاربری دو سایت */
(function (root) {
  'use strict';

  const fa = (v) => root.Jalali.faNum(v);
  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  /* ----------------------------- درخواست HTTP ---------------------------- */

  /* تشخیص پیشوند مسیر (برای Railway: پنل مربی زیر /coach) */
  const mount = location.pathname.match(/^\/(coach|member)(?:\/|$)/);
  const PATH_PREFIX = mount ? '/' + mount[1] : '';

  async function requestApi(path, options = {}) {
    const opts = { method: options.method || 'GET', headers: {}, credentials: 'include' };
    if (options.body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(options.body);
    }
    let res;
    try {
      res = await fetch(PATH_PREFIX + path, opts);
    } catch (netErr) {
      if (netErr && typeof netErr === 'object') {
        netErr.status = netErr.status || 0;
        netErr.offline = true;
        throw netErr;
      }
      const offlineErr = new Error('اتصال اینترنت برقرار نیست؛ لطفاً شبکه خود را بررسی کنید');
      offlineErr.status = 0;
      offlineErr.offline = true;
      throw offlineErr;
    }
    let data = {};
    try { data = await res.json(); } catch { data = {}; }
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || `خطای سرور (${res.status})`);
      err.status = res.status;
      err.offline = Boolean(data.offline);
      if (data.code) err.code = data.code;
      if (data.has2fa !== undefined) err.has2fa = Boolean(data.has2fa);
      throw err;
    }
    return data;
  }

  // Share only concurrent GETs. Never cache private responses between visits or
  // across mutations; logout/password updates immediately invalidate sharing.
  const pendingReads = new Map();
  function api(path, options = {}) {
    const method=options.method || 'GET';
    if(method!=='GET')pendingReads.clear();
    if(method==='GET' && pendingReads.has(path))return pendingReads.get(path);
    const request=requestApi(path,options);
    if(method==='GET'){
      pendingReads.set(path,request);
      request.finally(()=>{if(pendingReads.get(path)===request)pendingReads.delete(path);}).catch(()=>{});
    }
    return request;
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('offline', () => {
      toast('اتصال اینترنت قطع شد؛ محتوای ذخیره‌شده در دسترس است.', 'warn', 4500);
    });
    window.addEventListener('online', () => {
      toast('اتصال اینترنت برقرار شد.', 'ok', 3000);
    });
  }

  /* -------------------------------- توست --------------------------------- */

  function toast(message, kind = 'info', ms = 3600) {
    let box = document.getElementById('toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toasts';
      document.body.appendChild(box);
    }
    const t = document.createElement('div');
    t.className = 'toast ' + (kind === 'ok' ? 'ok' : kind === 'warn' ? 'warn' : '');
    t.textContent = message;
    box.appendChild(t);
    setTimeout(() => {
      t.style.transition = '0.25s';
      t.style.opacity = '0';
      t.style.transform = 'translateX(-12px)';
      setTimeout(() => t.remove(), 260);
    }, ms);
  }

  /* -------------------------------- مودال -------------------------------- */

  function modal({ title, body, actions = [], wide = false, onMount }) {
    closeModal();
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `
      <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
        <div class="row between" style="margin-bottom:12px">
          <h3>${esc(title || '')}</h3>
          <button class="btn icon ghost" data-close aria-label="بستن">✕</button>
        </div>
        <div class="modal-body">${body || ''}</div>
        <div class="modal-actions"></div>
      </div>`;
    const actionsBox = overlay.querySelector('.modal-actions');
    actions.forEach((a) => {
      const b = document.createElement('button');
      b.className = 'btn ' + (a.class || '');
      b.textContent = a.label;
      b.onclick = () => a.onClick && a.onClick(overlay);
      actionsBox.appendChild(b);
    });
    if (!actions.length) actionsBox.remove();
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
    overlay.querySelector('[data-close]').onclick = closeModal;
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    if (onMount) onMount(overlay);
    return overlay;
  }

  function closeModal() {
    document.querySelectorAll('.overlay').forEach((o) => o.remove());
    document.body.style.overflow = '';
  }

  function confirmBox(message, onYes, yesLabel = 'تأیید') {
    modal({
      title: 'تأیید عملیات',
      body: `<p class="muted">${esc(message)}</p>`,
      actions: [
        { label: 'انصراف', class: 'ghost', onClick: closeModal },
        { label: yesLabel, class: 'danger', onClick: () => { closeModal(); onYes(); } }
      ]
    });
  }

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  /* ------------------------------- نمایش داده ----------------------------- */

  function heatClass(score) {
    if (score === null || score === undefined || score === '') return 'h0';
    const v = Number(score);
    if (!Number.isFinite(v)) return 'h0';
    if (v < 40) return 'h1';
    if (v < 60) return 'h2';
    if (v < 80) return 'h3';
    return 'h4';
  }

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/);
    return parts.length > 1 ? parts[0].slice(0, 1) + parts[1].slice(0, 1) : String(name || '?').slice(0, 2);
  }

  function avatar(user, size = '') {
    const rawColor = user && user.avatar_color ? String(user.avatar_color).trim() : '';
    const c = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#e2483d';
    let img = '';
    if (user && user.has_photo) {
      const isCoach = typeof document !== 'undefined' && document.body && document.body.classList.contains('coach-panel');
      const ver = user.photo_updated_at ? '?v=' + encodeURIComponent(user.photo_updated_at) : '';
      let src = '';
      if (isCoach && user.role !== 'coach' && (user.user_id || user.id)) {
        src = PATH_PREFIX + '/api/members/' + encodeURIComponent(user.user_id || user.id) + '/photo' + ver;
      } else if (!isCoach && user.role !== 'coach') {
        src = PATH_PREFIX + '/api/me/photo' + ver;
      }
      if (src) img = `<img class="avatar-img" decoding="async" src="${esc(src)}" alt="${esc((user && user.full_name) || 'تصویر پروفایل')}">`;
    }
    return `<span class="avatar ${size}" style="--c:${c}">${esc(initials(user && user.full_name))}${img}</span>`;
  }

  const STATUS = {
    todo: { label: 'انجام نشده', cls: 'red' },
    doing: { label: 'در حال انجام', cls: 'gold' },
    done: { label: 'تکمیل شده', cls: 'green' }
  };

  const METRICS = [
    { key: 'sessions', label: 'جلسات تمرین', unit: 'جلسه', max: 31, score: false },
    { key: 'endurance', label: 'استقامت', unit: '٪', max: 100, score: true },
    { key: 'strength', label: 'قدرت', unit: '٪', max: 100, score: true },
    { key: 'technique', label: 'تکنیک', unit: '٪', max: 100, score: true },
    { key: 'flexibility', label: 'انعطاف', unit: '٪', max: 100, score: true },
    { key: 'discipline', label: 'انضباط', unit: '٪', max: 100, score: true },
    { key: 'weight_kg', label: 'وزن', unit: 'کیلوگرم', max: 200, score: false },
    { key: 'overall', label: 'نمره کل', unit: '٪', max: 100, score: true }
  ];

  /* --------------------------- آدرس سایت دیگر ---------------------------- */
  /* در محیط پیش‌نمایش، نام میزبان با شماره پورت شروع می‌شود: 4174-xxxx.e2b.app */
  function peerUrl(port) {
    if (root.CLUB && root.CLUB.peerSiteUrl) return new URL(root.CLUB.peerSiteUrl, root.location.origin).href;
    const host = root.location.hostname;
    const match = host.match(/^(\d+)-(.+)$/);
    if (match) return `${root.location.protocol}//${port}-${match[2]}`;
    return `${root.location.protocol}//${host}:${port}`;
  }

  async function loadConfig() {
    const cfg = await api('/api/config');
    root.CLUB = cfg;
    return cfg;
  }

  function nl2br(text) {
    return esc(text).replace(/\n/g, '<br>');
  }

  const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
  function birthDateValue(value) {
    if (!value) return '';
    const date = new Date(value + 'T12:00:00');
    if (Number.isNaN(date.getTime())) return '';
    const j = root.Jalali.toJalali(date);
    return j.jy + '/' + String(j.jm).padStart(2, '0') + '/' + String(j.jd).padStart(2, '0');
  }

  function downloadFile(pathOrUrl, filename = 'download.csv') {
    const clean = String(pathOrUrl || '').trim();
    if (!clean || clean.startsWith('//')) return;
    if (/^[a-z][a-z0-9+.-]*:/i.test(clean) && !/^(https?:|blob:)/i.test(clean)) return;
    const href = /^(https?:|blob:)/i.test(clean) || (PATH_PREFIX && clean.startsWith(PATH_PREFIX + '/'))
      ? clean
      : (PATH_PREFIX + '/' + clean.replace(/^\/+/, ''));
    const a = document.createElement('a');
    a.href = href;
    if (filename) a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 1500);
  }

  const SVG_ICONS = {
    dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    plans: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 12h6M9 17h4"/>',
    progress: '<path d="M3 3v18h18"/><path d="m7 14 4-4 4 3 5-6"/>',
    care: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    announcements: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15 9a4 4 0 0 1 0 6"/><path d="M18 6a8 8 0 0 1 0 12"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    bale: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
    award: '<circle cx="12" cy="8" r="5"/><path d="m8.21 13.89-1.21 7.11 5-3 5 3-1.21-7.11"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    shield: '<path d="m12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    chart: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/>'
  };

  function svg(name, size = 18, cls = '') {
    const body = SVG_ICONS[name] || SVG_ICONS.dashboard;
    return `<svg class="dojo-ico ${esc(cls)}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function renderJalaliPicker(name, isoValue, opts = {}) {
    const J = root.Jalali;
    const nowJ = J.toJalali(new Date());
    const minYear = opts.minYear || 1320;
    const maxYear = opts.maxYear || (nowJ.jy + 5);
    const parsedIso = isoValue ? J.parseAnyToIso(isoValue) : (opts.defaultToday ? J.toGregorianISO(nowJ.jy, nowJ.jm, nowJ.jd) : '');
    let sel = { jy: '', jm: '', jd: '' };
    if (parsedIso) {
      const d = new Date(parsedIso + 'T12:00:00');
      if (!Number.isNaN(d.getTime())) sel = J.toJalali(d);
    }
    const years = [];
    for (let y = maxYear; y >= minYear; y--) years.push(y);
    const maxDays = sel.jy && sel.jm ? J.jalaliMonthLength(sel.jy, sel.jm) : 31;
    return `
      <div class="jalali-picker" data-jalali-picker="${esc(name)}" data-min-year="${minYear}" data-max-year="${maxYear}">
        <input type="hidden" name="${esc(name)}" value="${esc(parsedIso)}"${opts.required ? ' required' : ''}>
        <select class="jp-day" aria-label="روز">
          <option value="">روز</option>
          ${Array.from({ length: maxDays }, (_, i) => i + 1).map((d) => `<option value="${d}" ${sel.jd === d ? 'selected' : ''}>${fa(d)}</option>`).join('')}
        </select>
        <select class="jp-month" aria-label="ماه">
          <option value="">ماه</option>
          ${J.MONTHS.map((m, idx) => `<option value="${idx + 1}" ${sel.jm === (idx + 1) ? 'selected' : ''}>${esc(m)}</option>`).join('')}
        </select>
        <select class="jp-year" aria-label="سال">
          <option value="">سال</option>
          ${years.map((y) => `<option value="${y}" ${sel.jy === y ? 'selected' : ''}>${fa(y)}</option>`).join('')}
        </select>
      </div>`;
  }

  function bindJalaliPickers(container = document) {
    const J = root.Jalali;
    container.querySelectorAll('[data-jalali-picker]').forEach((wrap) => {
      if (wrap.dataset.jpBound) return;
      wrap.dataset.jpBound = '1';
      const hidden = wrap.querySelector('input[type="hidden"]');
      const dSel = wrap.querySelector('.jp-day');
      const mSel = wrap.querySelector('.jp-month');
      const ySel = wrap.querySelector('.jp-year');
      const sync = () => {
        const jy = Number(ySel.value), jm = Number(mSel.value);
        if (jy && jm) {
          const maxD = J.jalaliMonthLength(jy, jm);
          const curD = Number(dSel.value);
          dSel.innerHTML = '<option value="">روز</option>' + Array.from({ length: maxD }, (_, i) => i + 1)
            .map((d) => `<option value="${d}">${fa(d)}</option>`).join('');
          if (curD && curD <= maxD) dSel.value = String(curD);
        }
        const jd = Number(dSel.value);
        if (jy && jm && jd) {
          hidden.value = J.toGregorianISO(jy, jm, jd);
          hidden.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          hidden.value = '';
        }
      };
      ySel.addEventListener('change', sync);
      mSel.addEventListener('change', sync);
      dSel.addEventListener('change', sync);
    });
  }

  function renderDualCharts(points, opts = {}) {
    const valid = (points || []).filter((p) => p && p.value !== null && p.value !== undefined && Number.isFinite(Number(p.value)));
    if (!valid.length) return `<div class="muted" style="padding:16px 0">${esc(opts.emptyText || 'برای نمایش نمودار هنوز نمره‌ای ثبت نشده است.')}</div>`;
    const maxVal = Math.max(opts.maxValue || 100, ...valid.map((p) => Number(p.value)));
    const w = 520, h = 190, padL = 28, padR = 24, padT = 26, padB = 34;
    const plotW = w - padL - padR, plotH = h - padT - padB;
    const step = valid.length > 1 ? plotW / (valid.length - 1) : 0;
    const pts = valid.map((p, i) => {
      const x = valid.length === 1 ? padL + plotW / 2 : (w - padR - i * step);
      const y = padT + plotH - (Math.max(0, Number(p.value)) / maxVal) * plotH;
      return { x, y, label: p.label, val: Number(p.value) };
    });
    const linePath = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${padT + plotH} L${pts[0].x.toFixed(1)},${padT + plotH} Z`;
    const gridLines = [0, 25, 50, 75, 100].map((v) => {
      const gy = padT + plotH - (v / maxVal) * plotH;
      return `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${w - padR}" y2="${gy.toFixed(1)}" stroke="rgba(124,58,237,0.12)" stroke-dasharray="3 3"/><text x="${padL - 4}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#6b7280">${fa(v)}</text>`;
    }).join('');
    const lineSvg = `
      <svg viewBox="0 0 ${w} ${h}" class="dual-chart-svg" role="img" aria-label="نمودار خطی">
        <defs><linearGradient id="dualGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#8b5cf6" stop-opacity=".28"/><stop offset="100%" stop-color="#8b5cf6" stop-opacity="0"/></linearGradient></defs>
        ${gridLines}
        <path d="${areaPath}" fill="url(#dualGrad)"/>
        <path d="${linePath}" fill="none" stroke="#7c3aed" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        ${pts.map((pt) => `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="4.2" fill="#f59e0b" stroke="#fff" stroke-width="1.5"/><text x="${pt.x.toFixed(1)}" y="${(pt.y - 9).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#1e1b4b">${fa(pt.val)}</text><text x="${pt.x.toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#5b5370">${esc(pt.label)}</text>`).join('')}
      </svg>`;

    const bw = Math.min(34, Math.max(14, Math.floor(plotW / Math.max(valid.length, 1) * 0.56)));
    const bStep = plotW / Math.max(valid.length, 1);
    const barSvg = `
      <svg viewBox="0 0 ${w} ${h}" class="dual-chart-svg" role="img" aria-label="نمودار ستونی">
        ${gridLines}
        ${valid.map((p, i) => {
          const val = Math.max(0, Number(p.value));
          const bh = Math.max(3, (val / maxVal) * plotH);
          const bx = w - padR - (i + 0.5) * bStep - bw / 2;
          const by = padT + plotH - bh;
          return `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw}" height="${bh.toFixed(1)}" rx="6" fill="url(#barGoldGrad)"/><text x="${(bx + bw / 2).toFixed(1)}" y="${(by - 6).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#1e1b4b">${fa(val)}</text><text x="${(bx + bw / 2).toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#5b5370">${esc(p.label)}</text>`;
        }).join('')}
        <defs><linearGradient id="barGoldGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c9a462"/><stop offset="100%" stop-color="#8b5cf6"/></linearGradient></defs>
      </svg>`;

    return `
      <div class="dual-charts-grid">
        <div class="dual-chart-box"><div class="dual-chart-title">نمودار خطی</div>${lineSvg}</div>
        <div class="dual-chart-box"><div class="dual-chart-title">نمودار ستونی</div>${barSvg}</div>
      </div>`;
  }

  root.UI = {
    fa, esc, api, toast, modal, closeModal, confirmBox, BLOOD_GROUPS, birthDateValue,
    heatClass, initials, avatar, STATUS, METRICS, peerUrl, loadConfig, nl2br, downloadFile, PATH_PREFIX,
    svg, renderJalaliPicker, bindJalaliPickers, renderDualCharts
  };
}(window));
