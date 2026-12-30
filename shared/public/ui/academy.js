(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fa = value => window.Jalali ? window.Jalali.faNum(value) : Number(value).toLocaleString('fa-IR');
  const J = window.Jalali;
  const isKarate = v => { const s = String(v || '').trim().toLowerCase(); return !!s && (s.includes('کاراته') || s.includes('karate')); };
  const empty = text => `<p class="academy-empty">${esc(text || 'هنوز اطلاعاتی ثبت نشده است.')}</p>`;
  const prefix = document.body.dataset.prefix;
  const admin = /\/admin\/?$/.test(location.pathname);
  const base = prefix + (admin ? '/admin/api' : '/api/academy');
  if (admin) { $('academyTitle').textContent = 'مدیریت آکادمی'; $('backLink').href = prefix + '/'; $('backLink').textContent = 'صفحهٔ اصلی'; }
  let config, people = [], current = '', editing = null, currentRows = [], version = 0;
  const store = {};

  const navigationGroups = [
    { label: 'نمای کلی', icon: 'grid', kinds: ['dashboard'] },
    { label: 'اعضا و آموزش', icon: 'people', kinds: ['add_coach', 'people', 'users', 'sports', 'coaches', 'classes', 'attendance', 'attendance_reports', 'meetings'] },
    { label: 'ارزیابی و پیشرفت', icon: 'chart', kinds: ['exams', 'monthly_scores', 'exam_results', 'evaluations', 'leaderboard'] },
    { label: 'رویدادها و افتخارات', icon: 'award', kinds: ['competitions', 'honours', 'challenges'] },
    { label: 'مالی و خدمات', icon: 'wallet', kinds: ['tuition_admin', 'invoices', 'discounts', 'products', 'orders', 'nutrition'] },
    { label: 'نظارت و سوابق', icon: 'shield', kinds: ['review', 'audit', 'security_log', 'security_2fa'] }
  ];
  const iconPaths = {
    people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M15 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
    chart: '<path d="M4 3v17h17M8 15v-4m5 4V6m5 9V9"/>',
    award: '<circle cx="12" cy="8" r="5"/><path d="m8 12-2 9 6-3 6 3-2-9"/>',
    wallet: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M17 12h4m-3-7V3H6a3 3 0 0 0 0 6h15"/>',
    shield: '<path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6z"/><path d="m8 12 3 3 5-6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 5h2m4 0h2"/>',
    grid: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>'
  };
  const groupFor = kind => navigationGroups.find(g => g.kinds.includes(kind)) || { label: 'بخش‌های آکادمی', icon: 'calendar' };
  const icon = kind => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[['classes', 'attendance', 'attendance_reports', 'meetings', 'exams'].includes(kind) ? 'calendar' : groupFor(kind).icon]}</svg>`;

  let sectionList = [];
  const normalizeSearch = value => value.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u064b-\u065f]/g, '').trim();
  function filterNavigation() {
    const query = normalizeSearch($('navSearch').value);
    document.querySelectorAll('#academyNav button[data-kind]').forEach(button => { button.hidden = !normalizeSearch(button.textContent).includes(query); });
    document.querySelectorAll('.academy-nav-group').forEach(group => {
      group.hidden = ![...group.querySelectorAll('button[data-kind]')].some(button => !button.hidden);
      if (query && !group.hidden) { group.classList.remove('collapsed'); group.querySelector('.academy-nav-toggle').setAttribute('aria-expanded', 'true'); }
    });
    $('navEmpty').hidden = !!document.querySelector('#academyNav button[data-kind]:not([hidden])');
  }
  function renderNavigation(sections) {
    sectionList = sections;
    const groups = [...navigationGroups, { label: 'بخش‌های آکادمی', icon: 'calendar', kinds: sections.map(([kind]) => kind).filter(kind => !navigationGroups.some(g => g.kinds.includes(kind))) }];
    $('academyNav').innerHTML = groups.map((group, index) => {
      const available = sections.filter(([kind]) => group.kinds.includes(kind));
      if (!available.length) return '';
      return `<section class="academy-nav-group" aria-labelledby="navGroup${index}"><h2 id="navGroup${index}"><button type="button" class="academy-nav-toggle" aria-expanded="true" aria-controls="navGroupBody${index}"><span>${esc(group.label)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button></h2><div class="academy-nav-body" id="navGroupBody${index}">${available.map(([kind, label]) => `<button type="button" data-kind="${kind}">${icon(kind)}<span>${esc(label)}</span></button>`).join('')}</div></section>`;
    }).join('');
    $('navSearch').value = ''; filterNavigation();
    document.querySelectorAll('.academy-nav-toggle').forEach(toggle => toggle.onclick = () => {
      const group = toggle.closest('.academy-nav-group');
      const collapsed = group.classList.toggle('collapsed');
      toggle.setAttribute('aria-expanded', String(!collapsed));
    });
    document.querySelectorAll('#academyNav button[data-kind]').forEach(button => button.onclick = () => {
      button.closest('.academy-nav-group')?.classList.remove('collapsed');
      button.closest('.academy-nav-group')?.querySelector('.academy-nav-toggle')?.setAttribute('aria-expanded', 'true');
      if (location.hash.slice(1) === button.dataset.kind) show(button.dataset.kind);
      else location.hash = button.dataset.kind;
    });
  }
  $('navSearch').oninput = filterNavigation;
  window.addEventListener('hashchange', () => {
    const raw = decodeURIComponent(location.hash.slice(1));
    const kind = raw === 'tuition' && sectionList.some(([k]) => k === 'tuition_admin') ? 'tuition_admin' : raw;
    if (sectionList.some(([key]) => key === kind)) show(kind);
  });

  function promptAdminReauth(has2fa) {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px';
      overlay.innerHTML = `<div style="background:#fff;color:#111;max-width:400px;width:100%;border-radius:14px;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,.25)" dir="rtl">
        <h3 style="margin:0 0 8px">تأیید مجدد هویت مدیر</h3>
        <p style="margin:0 0 12px;font-size:13px;opacity:.8">برای انجام این عملیات حساس، رمز عبور مدیر را دوباره وارد کنید (تا ۱۵ دقیقه معتبر می‌ماند).</p>
        <form id="adminReauthModalForm" style="display:flex;flex-direction:column;gap:10px">
          <label style="display:flex;flex-direction:column;gap:4px;font-size:13px">رمز عبور مدیر<input type="password" name="password" required dir="ltr" autocomplete="current-password" style="padding:8px;border:1px solid #cbd5e1;border-radius:8px"></label>
          ${has2fa ? '<label style="display:flex;flex-direction:column;gap:4px;font-size:13px">کد ۶ رقمی تأیید دومرحله‌ای<input type="text" name="code" required dir="ltr" inputmode="numeric" placeholder="123456" style="padding:8px;border:1px solid #cbd5e1;border-radius:8px"></label>' : ''}
          <div id="adminReauthModalErr" style="color:#dc2626;font-size:12px"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px">
            <button type="button" id="adminReauthCancelBtn" class="btn ghost">انصراف</button>
            <button type="submit" class="btn primary">تأیید و ادامه</button>
          </div>
        </form>
      </div>`;
      document.body.appendChild(overlay);
      const cleanup = (ok) => { overlay.remove(); resolve(ok); };
      overlay.querySelector('#adminReauthCancelBtn').onclick = () => cleanup(false);
      overlay.querySelector('#adminReauthModalForm').onsubmit = async (ev) => {
        ev.preventDefault();
        const form = ev.currentTarget;
        const errBox = overlay.querySelector('#adminReauthModalErr');
        errBox.textContent = '';
        try {
          const res = await fetch(base + '/security/confirm', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-Academy-Request': '1' },
            body: JSON.stringify({
              password: form.password.value,
              code: form.code ? form.code.value.trim() : undefined
            })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.ok === false) throw new Error(data.error || 'تأیید انجام نشد');
          cleanup(true);
        } catch (err) {
          errBox.textContent = err.message || 'تأیید انجام نشد';
        }
      };
    });
  }

  const pendingReads = new Map();
  function api(path, method = 'GET', body, retried = false) {
    if (method === 'GET' && !retried && pendingReads.has(path)) return pendingReads.get(path);
    if (method !== 'GET') pendingReads.clear();
    const request = (async () => {
      const response = await fetch(base + path, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Academy-Request': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok || data.ok === false) {
        if (data.code === 'reauth_required' && !retried) {
          const ok = await promptAdminReauth(Boolean(data.has2fa));
          if (ok) return api(path, method, body, true);
        }
        throw Object.assign(new Error(data.error || 'درخواست انجام نشد'), { status: response.status, code: data.code, has2fa: data.has2fa });
      }
      return data;
    })();
    if (method === 'GET') {
      pendingReads.set(path, request);
      request.finally(() => { if (pendingReads.get(path) === request) pendingReads.delete(path); }).catch(() => {});
    }
    return request;
  }
  function error(err) { $('academyError').textContent = err.message; }
  const referenceTypes = ['classes', 'challenges', 'exams', 'products'];
  let peopleIndex = new Map(), peopleTime = 0;
  const referenceTime = new Map(), referenceIndex = new Map();
  function setPeople(rows) { people = rows; peopleIndex = new Map(rows.map(p => [p.id, p])); peopleTime = Date.now(); }
  async function loadPeople(force = false) { if (force || !peopleTime || Date.now() - peopleTime > 30000) setPeople((await api('/people')).people); }
  function person(id) { return peopleIndex.get(Number(id)); }
  function setReference(kind, rows) { store[kind] = rows; referenceTime.set(kind, Date.now()); referenceIndex.set(kind, new Map(rows.map(r => [r.id, r]))); }
  function invalidateReferences(kind) { referenceTime.delete(kind); if (kind === 'orders') referenceTime.delete('products'); }
  function labelFor(kind, id) { const r = referenceIndex.get(kind)?.get(Number(id)); return r ? (r.data.title || r.data.product_title || `#${id}`) : `#${id}`; }

  function fmtJalaliDate(v) {
    if (!v) return 'ثبت نشده';
    const iso = J ? J.parseAnyToIso(v) : String(v).slice(0, 10);
    if (!iso) return String(v);
    return J ? J.formatJalali(iso + 'T12:00:00Z') : iso;
  }
  function fmtJalaliDateTime(v) {
    if (!v) return '—';
    return J ? J.formatDateTime(v) : String(v);
  }

  function format(field, value) {
    if (value === null || value === undefined || value === '') return 'ثبت نشده';
    if (field.type === 'checkbox') return value ? 'تأیید شده' : 'خیر';
    if (field.type === 'number') return fa(value);
    if (['member', 'coach', 'person'].includes(field.type)) return person(value)?.full_name || `#${value}`;
    if (field.type === 'members') return value.map(id => person(id)?.full_name || `#${id}`).join('، ') || 'هنوز عضوی تعیین نشده';
    if (referenceTypes.includes(field.type)) return labelFor(field.type, value);
    if (field.type === 'date') return fmtJalaliDate(value);
    return value;
  }
  function safeLink(value) {
    try { const u = new URL(value, location.origin); return (u.protocol === 'https:' || (u.origin === location.origin && value.startsWith('/images/'))) ? u.href : ''; } catch { return ''; }
  }
  function saveCsv(filename, content) {
    if (window.AndroidDojoBridge && typeof window.AndroidDojoBridge.saveDataUrlFile === 'function') {
      const bytes = new TextEncoder().encode(content);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      window.AndroidDojoBridge.saveDataUrlFile('data:text/csv;charset=utf-8;base64,' + btoa(bin), filename);
      return;
    }
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 3000);
  }
  function optionsFor(field) {
    if (field.type === 'sport') return config.sports.map(x => [x, x]);
    if (field.type === 'select') return field.options.map(x => [x, x]);
    if (['member', 'coach', 'person', 'members'].includes(field.type)) return people.filter(p => p.active !== false).filter(p => field.type === 'person' || (field.type === 'members' ? p.role === 'member' : p.role === field.type)).map(p => [p.id, p.full_name]);
    if (referenceTypes.includes(field.type)) return (store[field.type] || []).map(r => [r.id, r.data.title]);
    return null;
  }

  function renderJalaliPickerField(key, value, required) {
    const nowJ = J ? J.toJalali(new Date()) : { jy: 1405, jm: 1, jd: 1 };
    const iso = value && J ? J.parseAnyToIso(value) : '';
    let sel = { jy: '', jm: '', jd: '' };
    if (iso && J) {
      const d = new Date(iso + 'T12:00:00Z');
      if (!Number.isNaN(d.getTime())) sel = J.toJalali(d);
    }
    const years = [];
    for (let y = nowJ.jy + 3; y >= 1325; y--) years.push(y);
    const maxDays = sel.jy && sel.jm && J ? J.jalaliMonthLength(sel.jy, sel.jm) : 31;
    const months = J ? J.MONTHS : ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
    return `
      <div class="jalali-picker" data-jp-key="${esc(key)}">
        <input type="hidden" id="field-${esc(key)}" name="${esc(key)}" value="${esc(iso)}"${required ? ' required' : ''}>
        <select class="jp-day" aria-label="روز">
          <option value="">روز</option>
          ${Array.from({ length: maxDays }, (_, i) => i + 1).map(d => `<option value="${d}"${sel.jd === d ? ' selected' : ''}>${fa(d)}</option>`).join('')}
        </select>
        <select class="jp-month" aria-label="ماه">
          <option value="">ماه</option>
          ${months.map((m, idx) => `<option value="${idx + 1}"${sel.jm === idx + 1 ? ' selected' : ''}>${esc(m)}</option>`).join('')}
        </select>
        <select class="jp-year" aria-label="سال">
          <option value="">سال</option>
          ${years.map(y => `<option value="${y}"${sel.jy === y ? ' selected' : ''}>${fa(y)}</option>`).join('')}
        </select>
      </div>`;
  }

  function bindJalaliPickersInForm() {
    if (!J) return;
    $('formFields').querySelectorAll('[data-jp-key]').forEach(wrap => {
      const hidden = wrap.querySelector('input[type="hidden"]');
      const dSel = wrap.querySelector('.jp-day');
      const mSel = wrap.querySelector('.jp-month');
      const ySel = wrap.querySelector('.jp-year');
      const sync = () => {
        const jy = Number(ySel.value), jm = Number(mSel.value);
        if (jy && jm) {
          const maxD = J.jalaliMonthLength(jy, jm);
          const cur = Number(dSel.value);
          dSel.innerHTML = '<option value="">روز</option>' + Array.from({ length: maxD }, (_, i) => i + 1).map(d => `<option value="${d}">${fa(d)}</option>`).join('');
          if (cur && cur <= maxD) dSel.value = String(cur);
        }
        const jd = Number(dSel.value);
        hidden.value = (jy && jm && jd) ? J.toGregorianISO(jy, jm, jd) : '';
      };
      ySel.onchange = sync; mSel.onchange = sync; dSel.onchange = sync;
    });
  }

  function renderClassMembersPicker(selectedIds, discipline) {
    const selectedSet = new Set((selectedIds || []).map(Number));
    const members = people.filter(p => p.active !== false && p.role === 'member' && (!discipline || (p.discipline || p.style || '') === discipline));
    return `
      <div class="academy-members-box" id="classMembersBox">
        <div class="academy-members-tools">
          <input type="search" id="classMemberFilter" placeholder="جست‌وجوی شاگرد در همین رشته…" autocomplete="off">
          <button type="button" class="btn sm ghost" id="selectAllClassMembers">انتخاب همه</button>
          <button type="button" class="btn sm ghost" id="clearClassMembers">پاک کردن</button>
        </div>
        <div class="academy-members-list" id="classMembersList">
          ${members.length ? members.map(p => `<label class="academy-member-check"><input type="checkbox" name="member_ids" value="${p.id}"${selectedSet.has(p.id) ? ' checked' : ''}><span>${esc(p.full_name)} <small class="subtle">(${esc(p.discipline || p.style || 'بدون رشته')})</small></span></label>`).join('') : '<p class="subtle" style="margin:6px">شاگرد فعالی در این رشته ثبت نشده است.</p>'}
        </div>
      </div>`;
  }

  function input(key, field, value, formKind, rowData) {
    const opts = optionsFor(field), required = field.required ? ' required' : '', id = 'field-' + key;
    if (field.type === 'date') {
      return `<div class="academy-field-group"><label for="${id}">${esc(field.label)}${field.required ? ' *' : ''}</label>${renderJalaliPickerField(key, value, field.required)}</div>`;
    }
    if (field.type === 'members') {
      const disc = (rowData && rowData.discipline) || (config.role === 'coach' ? (config.user.discipline || '') : '');
      return `<div class="academy-wide"><label>${esc(field.label)}${field.required ? ' *' : ''}</label>${renderClassMembersPicker(Array.isArray(value) ? value : [], disc)}</div>`;
    }
    let html;
    if (opts) {
      let effectiveVal = value;
      if (config.role === 'coach') {
        if (key === 'coach_id' && !effectiveVal) effectiveVal = config.user.id;
        if (key === 'discipline' && !effectiveVal && config.user.discipline) effectiveVal = config.user.discipline;
      }
      html = `<select id="${id}" name="${key}"${required}>${'<option value="">انتخاب کنید</option>'}${opts.map(([v, label]) => `<option value="${esc(v)}"${String(effectiveVal) === String(v) ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
    } else if (field.type === 'textarea') {
      html = `<textarea id="${id}" name="${key}" maxlength="5000"${required}>${esc(value || '')}</textarea>`;
    } else {
      html = `<input id="${id}" name="${key}" type="${field.type === 'checkbox' ? 'checkbox' : field.type}"${field.type === 'checkbox' ? (value ? ' checked' : '') : ` value="${esc(value ?? '')}"`}${field.min !== undefined ? ` min="${field.min}" max="${field.max}" step="${['age', 'year', 'month', 'top_rank', 'quantity', 'stock', 'percent', 'discount_percent', 'amount', 'price'].includes(key) ? '1' : 'any'}"` : ''}${field.type === 'text' ? ' maxlength="1000"' : ''}${required}>`;
    }
    return `<label class="${field.type === 'textarea' ? 'academy-wide' : ''}" for="${id}">${esc(field.label)}${field.required ? ' *' : ''}${html}</label>`;
  }

  async function openForm(row) {
    const kind = current, request = version;
    try { await loadReferences(referencesFor(kind)); } catch (err) { error(err); return; }
    if (current !== kind || request !== version) return;
    editing = row || null;
    const fields = ['users', 'people'].includes(current) ? userFields(!!row) : config.schema[current].fields;
    $('formTitle').textContent = (row ? 'ویرایش ' : 'ثبت ') + (['users', 'people'].includes(current) ? 'حساب کاربری' : config.schema[current].label);
    const defaults = current === 'evaluations' ? { year: config.jy, month: config.jm } : current === 'invoices' ? { discount_percent: 0, status: 'پرداخت‌نشده' } : {};
    const rowData = row ? row.data : defaults;
    $('formFields').innerHTML = Object.entries(fields).map(([key, field]) => input(key, field, rowData[key], current, rowData)).join('');
    bindJalaliPickersInForm();
    if (['users', 'people'].includes(current)) {
      const discSel = $('field-discipline');
      const beltInp = $('field-belt');
      const beltWrap = beltInp ? beltInp.closest('label') : null;
      const syncBelt = () => {
        if (!beltWrap || !beltInp) return;
        const show = isKarate(discSel ? discSel.value : (rowData.discipline || rowData.style || ''));
        beltWrap.hidden = !show;
        beltInp.disabled = !show;
        if (!show) beltInp.value = '';
      };
      syncBelt();
      if (discSel) discSel.addEventListener('change', syncBelt);
    }
    if (current === 'classes') {
      const discSel = $('field-discipline');
      const bindMemberBox = () => {
        const list = $('classMembersList'), filter = $('classMemberFilter'), selAll = $('selectAllClassMembers'), clr = $('clearClassMembers');
        if (!list) return;
        if (filter) filter.oninput = () => {
          const q = normalizeSearch(filter.value);
          list.querySelectorAll('.academy-member-check').forEach(lbl => { lbl.hidden = !normalizeSearch(lbl.textContent).includes(q); });
        };
        if (selAll) selAll.onclick = () => list.querySelectorAll('.academy-member-check:not([hidden]) input').forEach(cb => { cb.checked = true; });
        if (clr) clr.onclick = () => list.querySelectorAll('input').forEach(cb => { cb.checked = false; });
      };
      bindMemberBox();
      if (discSel) discSel.onchange = () => {
        const checked = [...$('formFields').querySelectorAll('input[name="member_ids"]:checked')].map(el => Number(el.value));
        const box = $('classMembersBox');
        if (box) {
          box.outerHTML = renderClassMembersPicker(checked, discSel.value);
          bindMemberBox();
        }
      };
    }
    $('formError').textContent = ''; $('recordDialog').showModal();
  }

  function userFields(edit) {
    if (!edit) return { full_name: { label: 'نام کامل', type: 'text', required: true }, username: { label: 'نام کاربری', type: 'text', required: true }, password: { label: 'رمز حداقل ۸ کاراکتر', type: 'password', required: true }, role: { label: 'نوع حساب', type: 'select', options: ['member', 'coach'], required: true }, discipline: { label: 'رشته', type: 'sport' }, phone: { label: 'شماره تماس', type: 'tel' } };
    return { full_name: { label: 'نام کامل', type: 'text', required: true }, phone: { label: 'تلفن', type: 'tel' }, discipline: { label: 'رشته', type: 'sport' }, gender: { label: 'جنسیت', type: 'text' }, birth_date: { label: 'تاریخ تولد', type: 'date' }, blood_group: { label: 'گروه خونی', type: 'select', options: ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] }, age: { label: 'سن', type: 'number', min: 0, max: 120 }, weight_kg: { label: 'وزن', type: 'number', min: 0, max: 400 }, height_cm: { label: 'قد', type: 'number', min: 0, max: 250 }, belt: { label: 'کمربند ثبت‌شده', type: 'text' }, notes: { label: 'توضیحات', type: 'textarea' }, active: { label: 'حساب فعال است', type: 'checkbox' }, password: { label: 'رمز جدید (اختیاری؛ حداقل ۸ کاراکتر)', type: 'password' } };
  }
  $('closeDialog').onclick = () => $('recordDialog').close();
  $('recordForm').onsubmit = async event => {
    event.preventDefault(); const formKind = current, row = editing;
    const fields = ['users', 'people'].includes(formKind) ? userFields(!!row) : config.schema[formKind].fields;
    const fd = new FormData(event.currentTarget), body = {};
    for (const [key, field] of Object.entries(fields)) {
      if (field.type === 'checkbox') body[key] = fd.has(key);
      else if (field.type === 'members') body[key] = fd.getAll(key).map(Number);
      else {
        body[key] = fd.get(key);
        if (field.type === 'date' && field.required && !body[key]) {
          $('formError').textContent = `لطفاً ${field.label} را به صورت کامل انتخاب کنید`;
          return;
        }
      }
    }
    if (['users', 'people'].includes(formKind) && !isKarate(body.discipline)) body.belt = null;
    $('saveRecord').disabled = true; $('formError').textContent = '';
    try { await api(['users', 'people'].includes(formKind) ? '/users' + (row ? '/' + row.id : '') : `/records/${formKind}${row ? '/' + row.id : ''}`, row ? 'PUT' : 'POST', body); $('recordDialog').close(); invalidateReferences(formKind); if (['users', 'people'].includes(formKind)) await loadPeople(true); if (current === formKind) await show(formKind); }
    catch (err) { $('formError').textContent = err.message; } finally { $('saveRecord').disabled = false; }
  };

  function referencesFor(kind) { return [...new Set(Object.values(config.schema[kind]?.fields || {}).map(f => f.type).filter(type => referenceTypes.includes(type)))]; }
  async function loadReferences(kinds = []) {
    await Promise.all(kinds.map(async kind => { if (config.schema[kind] && (!referenceTime.has(kind) || Date.now() - referenceTime.get(kind) > 30000)) setReference(kind, (await api('/records/' + kind)).records); }));
  }
  function paymentNotice() {
    return config.paymentPortal ? `<div class="academy-notice"><a href="${esc(config.paymentPortal)}" target="_blank" rel="noopener noreferrer">ورود به سامانهٔ واقعی پرداخت شهریه</a><p>این لینک به سامانهٔ بیرونی است. بازگشت از آن به معنی تأیید خودکار پرداخت نیست؛ سابقهٔ بانکی باید تطبیق داده شود.</p></div>` : '<p class="academy-notice">درگاه بانکی هنوز پیکربندی نشده است. تأیید واریز فقط با بررسی فیش و شماره پیگیری توسط مدیریت انجام می‌شود.</p>';
  }

  async function show(kind) {
    current = kind; const request = ++version;
    $('sectionIcon').innerHTML = icon(kind); $('sectionGroup').textContent = groupFor(kind).label;
    $('sectionBody').setAttribute('aria-busy', 'true');
    $('academyError').textContent = ''; $('sectionTools').innerHTML = ''; $('sectionBody').innerHTML = empty('در حال دریافت اطلاعات…');
    const peopleTitle = config.role === 'coach' ? 'اطلاعات شاگردان' : 'اطلاعات شاگردان و مربیان';
    $('sectionTitle').textContent = config.schema[kind]?.label || ({ dashboard: 'داشبورد', leaderboard: 'لیدربورد هر رشته', add_coach: 'افزودن مربی', people: peopleTitle, review: 'بازبینی داده‌های قدیمی', audit: 'گزارش تغییرات', users: 'ایجاد حساب شاگرد یا مربی', tuition_admin: 'بررسی فیش‌های شهریه', attendance_reports: 'گزارش‌های حضور و غیاب مربیان', security_log: 'گزارش رویدادهای امنیتی', security_2fa: 'امنیت، دستگاه‌ها و بکاپ' }[kind]);
    $('addRecord').hidden = !(config.schema[kind]?.writable || kind === 'users');
    document.querySelectorAll('#academyNav button').forEach(b => { if (b.dataset.kind === kind) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    try {
      if (kind === 'dashboard') return await dashboardView();
      if (kind === 'leaderboard') return leaderboard();
      if (kind === 'add_coach') return await addCoachView();
      if (kind === 'people' || kind === 'users') return await peopleView();
      if (kind === 'tuition_admin') return await tuitionAdminView();
      if (kind === 'attendance_reports') return await attendanceReportsView();
      if (kind === 'security_log') return await securityLogView();
      if (kind === 'security_2fa') return await security2faView();
      if (kind === 'review') return await review();
      if (kind === 'audit') {
        const d = await api('/audit');
        if (request === version) $('sectionBody').innerHTML = d.rows.length ? `<div class="academy-scroll"><table><thead><tr><th>زمان (شمسی)</th><th>عملیات</th><th>بخش</th><th>شناسه</th></tr></thead><tbody>${d.rows.map(r => `<tr><td>${esc(r.created_at_jalali || fmtJalaliDateTime(r.created_at))}</td><td>${esc(r.action)}</td><td>${esc(r.kind)}</td><td>${fa(r.record_id)}</td></tr>`).join('')}</tbody></table></div>` : empty();
        return;
      }
      const [data] = await Promise.all([api('/records/' + kind), loadReferences(referencesFor(kind))]);
      if (request !== version) return; const rows = data.records; currentRows = rows;
      if (referenceTypes.includes(kind)) setReference(kind, rows);
      if (kind === 'evaluations' && config.role === 'coach') {
        $('sectionBody').innerHTML = rows.length ? rows.map(r => `<article class="academy-record"><h3>${esc(r.period)}</h3><p>تعداد ارزیابی: ${fa(r.count)} · میانگین واقعی: ${fa(r.average)} از ۵</p></article>`).join('') : empty('ارزیابی ماهانه‌ای برای شما ثبت نشده است.'); return;
      }
      let notice = kind === 'invoices' ? paymentNotice() : kind === 'orders' ? '<p class="academy-notice">ثبت سفارش، درخواست خرید است؛ به معنی پرداخت یا تحویل نیست.</p>' : kind === 'nutrition' ? '<p class="academy-notice">اطلاعات این فرم فقط برای خودتان و مدیر قابل مشاهده است. ثبت فرم به معنی ارائهٔ نسخه یا برنامهٔ تغذیه نیست؛ بررسی باید توسط فرد دارای صلاحیت انجام شود.</p>' : '';
      if (kind === 'evaluations') notice += '<p class="academy-notice">ارزیابی فقط برای ماه جاری و مربی کلاس ثبت‌شدهٔ خودتان است. هر ماه یک ارزیابی قابل ویرایش دارید. مربی فقط میانگین و تعداد را می‌بیند.</p>';
      if (kind === 'exam_results' || kind === 'monthly_scores') notice += '<div id="examChart"></div>';
      renderRecords(kind, rows, notice);
    } catch (err) { if (request === version) { $('sectionBody').innerHTML = empty('دریافت اطلاعات انجام نشد.'); error(err); } }
    finally { if (request === version) $('sectionBody').setAttribute('aria-busy', 'false'); }
  }

  function pageCards(rows, card, afterDraw, leading = '') {
    const size = 24; let page = 0;
    function draw() {
      const pages = Math.max(1, Math.ceil(rows.length / size));
      $('sectionBody').innerHTML = leading + (rows.length ? `<div class="academy-grid">${rows.slice(page * size, (page + 1) * size).map(card).join('')}</div>` : empty()) + (pages > 1 ? `<nav class="academy-pagination" aria-label="صفحه‌بندی رکوردها"><button class="btn" data-page-step="-1"${page === 0 ? ' disabled' : ''}>صفحهٔ قبل</button><span role="status">صفحهٔ ${fa(page + 1)} از ${fa(pages)} · ${fa(rows.length)} رکورد ثبت‌شده</span><button class="btn" data-page-step="1"${page === pages - 1 ? ' disabled' : ''}>صفحهٔ بعد</button></nav>` : '');
      $('sectionBody').querySelectorAll('[data-page-step]').forEach(button => button.onclick = () => { page += Number(button.dataset.pageStep); draw(); $('sectionTitle').focus({ preventScroll: true }); });
      afterDraw();
    }
    draw();
  }

  function renderRecords(kind, rows, notice) {
    const index = new Map(rows.map(row => [row.id, row]));
    if (kind === 'coaches') {
      $('sectionBody').innerHTML = notice + `
        <div class="honors-showcase-wrap">
          <div class="honors-showcase-head">
            <h3 style="margin:0">ویترین افتخارات مربیان</h3>
            <div class="honors-scroll-btns">
              <button type="button" class="btn sm ghost" id="honorsPrev" aria-label="اسکرول به راست">→</button>
              <button type="button" class="btn sm ghost" id="honorsNext" aria-label="اسکرول به چپ">←</button>
            </div>
          </div>
          ${rows.length ? `<div class="honors-strip" id="honorsStrip">${rows.map(row => recordCard(kind, row)).join('')}</div>` : empty('هنوز موردی در ویترین افتخارات مربیان ثبت نشده است.')}
        </div>`;
      const strip = $('honorsStrip');
      if (strip) {
        $('honorsPrev').onclick = () => strip.scrollBy({ left: 320, behavior: 'smooth' });
        $('honorsNext').onclick = () => strip.scrollBy({ left: -320, behavior: 'smooth' });
      }
      bindRecordButtons(kind, index);
      return;
    }
    pageCards(rows, row => recordCard(kind, row), () => {
      if (kind === 'exam_results') examChart(rows);
      if (kind === 'monthly_scores') monthlyChart(rows);
      bindRecordButtons(kind, index);
    }, notice);
  }

  function bindRecordButtons(kind, index) {
    $('sectionBody').querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openForm(index.get(Number(b.dataset.edit))));
    $('sectionBody').querySelectorAll('[data-delete]').forEach(b => b.onclick = async () => { if (!confirm('این رکورد حذف شود؟')) return; try { await api(`/records/${kind}/${b.dataset.delete}`, 'DELETE'); invalidateReferences(kind); if (current === kind) await show(kind); } catch (err) { error(err); } });
    $('sectionBody').querySelectorAll('[data-order]').forEach(b => b.onclick = async () => { try { await api(`/orders/${b.dataset.order}/status`, 'POST', { status: b.dataset.status }); invalidateReferences(kind); if (current === kind) await show(kind); } catch (err) { error(err); } });
  }

  function recordCard(kind, row) {
    const def = config.schema[kind];
    const display = Object.entries(def.fields).filter(([key]) => row.data[key] !== undefined).map(([key, field]) => {
      const value = row.data[key]; let rendered = esc(key === 'coach_id' && row.data.coach_name ? row.data.coach_name : format(field, value));
      if (field.type === 'url' && value) { const link = safeLink(value); rendered = link ? key === 'image_url' ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer"><img src="${esc(link)}" alt="${esc(row.data.title || 'تصویر')}" loading="lazy"></a>` : `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(key === 'basics_url' ? (row.data.basics_title || 'آموزش پایه در یوتیوب') : 'باز کردن لینک')}</a>` : 'نشانی قابل نمایش نیست'; }
      return `<dt>${esc(field.label)}</dt><dd>${rendered}</dd>`;
    }).join('');
    const extra = kind === 'invoices' ? `<p>مبلغ قابل پرداخت: <b>${fa(row.data.payable)} تومان</b></p>` : kind === 'orders' ? `<p>${esc(row.data.product_title)} · مبلغ زمان سفارش: ${fa(row.data.total)} تومان · ${esc(row.data.status)}</p>` : '';
    const editable = def.writable && kind !== 'orders';
    return `<article class="academy-record"><h3>${esc(row.data.title || labelFor(kind, row.id))}</h3><dl>${display}</dl>${extra}<div class="academy-actions">${editable ? `<button class="btn sm" data-edit="${row.id}">ویرایش</button>` : ''}${editable && config.role !== 'member' ? `<button class="btn sm ghost" data-delete="${row.id}">حذف</button>` : ''}${kind === 'orders' && config.role === 'admin' ? ['تأییدشده', 'تحویل‌شده', 'لغوشده'].map(status => `<button class="btn sm" data-order="${row.id}" data-status="${status}">${status}</button>`).join('') : ''}</div></article>`;
  }

  function renderAcademyDualCharts(points, emptyMsg) {
    const valid = (points || []).filter(p => p && p.value !== null && p.value !== undefined && Number.isFinite(Number(p.value)));
    if (!valid.length) return empty(emptyMsg);
    const maxVal = Math.max(100, ...valid.map(p => Number(p.value)));
    const w = 520, h = 190, padL = 28, padR = 24, padT = 26, padB = 34;
    const plotW = w - padL - padR, plotH = h - padT - padB;
    const step = valid.length > 1 ? plotW / (valid.length - 1) : 0;
    const pts = valid.map((p, i) => ({
      x: valid.length === 1 ? padL + plotW / 2 : (w - padR - i * step),
      y: padT + plotH - (Math.max(0, Number(p.value)) / maxVal) * plotH,
      label: p.label,
      val: Number(p.value)
    }));
    const linePath = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${padT + plotH} L${pts[0].x.toFixed(1)},${padT + plotH} Z`;
    const grid = [0, 25, 50, 75, 100].map(v => {
      const gy = padT + plotH - (v / maxVal) * plotH;
      return `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${w - padR}" y2="${gy.toFixed(1)}" stroke="rgba(124,58,237,.12)" stroke-dasharray="3 3"/><text x="${padL - 4}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#6b7280">${fa(v)}</text>`;
    }).join('');
    const lineSvg = `<svg viewBox="0 0 ${w} ${h}" class="dual-chart-svg" role="img" aria-label="نمودار خطی">${grid}<defs><linearGradient id="acArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#8b5cf6" stop-opacity=".28"/><stop offset="100%" stop-color="#8b5cf6" stop-opacity="0"/></linearGradient></defs><path d="${areaPath}" fill="url(#acArea)"/><path d="${linePath}" fill="none" stroke="#7c3aed" stroke-width="2.5" stroke-linecap="round"/>${pts.map(pt => `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="4" fill="#c9a462" stroke="#fff" stroke-width="1.5"/><text x="${pt.x.toFixed(1)}" y="${(pt.y - 8).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#1a1a2e">${fa(pt.val)}</text><text x="${pt.x.toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#5b5370">${esc(pt.label)}</text>`).join('')}</svg>`;

    const bw = Math.min(34, Math.max(14, Math.floor(plotW / Math.max(valid.length, 1) * 0.56)));
    const bStep = plotW / Math.max(valid.length, 1);
    const barSvg = `<svg viewBox="0 0 ${w} ${h}" class="dual-chart-svg" role="img" aria-label="نمودار ستونی">${grid}<defs><linearGradient id="acBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c9a462"/><stop offset="100%" stop-color="#8b5cf6"/></linearGradient></defs>${valid.map((p, i) => {
      const val = Math.max(0, Number(p.value)), bh = Math.max(3, (val / maxVal) * plotH), bx = w - padR - (i + 0.5) * bStep - bw / 2, by = padT + plotH - bh;
      return `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw}" height="${bh.toFixed(1)}" rx="6" fill="url(#acBar)"/><text x="${(bx + bw / 2).toFixed(1)}" y="${(by - 6).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#1a1a2e">${fa(val)}</text><text x="${(bx + bw / 2).toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#5b5370">${esc(p.label)}</text>`;
    }).join('')}</svg>`;

    return `<div class="dual-charts-grid"><div class="dual-chart-box"><div class="dual-chart-title">نمودار خطی</div>${lineSvg}</div><div class="dual-chart-box"><div class="dual-chart-title">نمودار ستونی</div>${barSvg}</div></div>`;
  }

  function examChart(rows) {
    const target = $('examChart');
    const yearly = r => {
      const iso = String(r.data.event_date || '').slice(0, 10);
      if (J && iso) return J.toJalali(new Date(iso + 'T12:00:00Z')).jy;
      return config.jy;
    };
    const exams = store.exams || [], years = [...new Set(exams.map(yearly))].sort((a, b) => b - a);
    if (!years.length) years.push(config.jy);
    const members = people.filter(p => p.role === 'member');
    target.innerHTML = `<h3>نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه</h3><div class="academy-tools"><label>سال شمسی<select id="chartYear">${years.map(y => `<option value="${y}">${fa(y)}</option>`).join('')}</select></label>${config.role !== 'member' ? `<label>شاگرد<select id="chartPerson">${members.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></label>` : ''}</div><div id="actualChart"></div><p class="subtle">هر نقطه یا ستون یک نتیجهٔ واقعی ثبت‌شده است؛ برای ماه‌های بدون آزمون نمرهٔ فرضی تولید نمی‌شود.</p>`;
    function draw() {
      const year = Number($('chartYear').value), uid = $('chartPerson') ? Number($('chartPerson').value) : config.user.id;
      const results = rows.map(r => ({ result: r, exam: exams.find(e => e.id === r.data.exam_id) })).filter(x => x.exam && x.result.data.user_id === uid && yearly(x.exam) === year).sort((a, b) => a.exam.data.event_date.localeCompare(b.exam.data.event_date));
      const pts = results.map(({ exam, result }) => ({ label: exam.data.title, value: result.data.score }));
      $('actualChart').innerHTML = renderAcademyDualCharts(pts, 'برای این شاگرد و سال نتیجه‌ای ثبت نشده است.');
    }
    $('chartYear').onchange = draw; if ($('chartPerson')) $('chartPerson').onchange = draw; draw();
  }

  function monthlyChart(rows) {
    const target = $('examChart'), years = [...new Set(rows.map(r => r.data.year))].sort((a, b) => b - a);
    if (!years.length) years.push(config.jy);
    const members = people.filter(p => p.role === 'member');
    target.innerHTML = `<h3>نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه</h3><div class="academy-tools"><label>سال شمسی<select id="monthlyYear">${years.map(y => `<option value="${y}">${fa(y)}</option>`).join('')}</select></label>${config.role !== 'member' ? `<label>شاگرد<select id="monthlyPerson">${members.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></label>` : ''}</div><div id="monthlyChart"></div><p class="subtle">فقط ماه‌های دارای نمره نمایش داده می‌شوند؛ ماه ثبت‌نشده صفر فرض نمی‌شود.</p>`;
    function draw() {
      const uid = $('monthlyPerson') ? Number($('monthlyPerson').value) : config.user.id, year = Number($('monthlyYear').value);
      const selected = rows.filter(r => r.data.user_id === uid && r.data.year === year && r.data.overall !== null).sort((a, b) => a.data.month - b.data.month);
      const pts = selected.map(r => ({ label: J ? J.MONTHS[r.data.month - 1] : `ماه ${r.data.month}`, value: r.data.overall }));
      $('monthlyChart').innerHTML = renderAcademyDualCharts(pts, 'در این سال نمره‌ای برای این شاگرد ثبت نشده است.');
    }
    $('monthlyYear').onchange = draw; if ($('monthlyPerson')) $('monthlyPerson').onchange = draw; draw();
  }

  async function peopleView() {
    await loadPeople(); if (!['people', 'users'].includes(current)) return;
    $('sectionTools').innerHTML = '<label>جست‌وجوی نام، رشته، شماره تماس<input id="peopleSearch" type="search"></label><button id="exportPeople" class="btn">خروجی اطلاعات شاگردان برای مسابقات (CSV)</button>';
    function draw() {
      const q = normalizeSearch($('peopleSearch').value);
      const list = people.filter(p => normalizeSearch(`${p.full_name} ${p.username} ${p.discipline || ''} ${p.phone || ''}`).includes(q));
      const fields = { full_name: 'نام کامل', active: 'حساب فعال است', username: 'نام کاربری', role: 'نقش', discipline: 'رشته', phone: 'تلفن', age: 'سن', height_cm: 'قد', weight_kg: 'وزن', style: 'سبک', experience: 'سابقه', join_date: 'تاریخ عضویت', gender: 'جنسیت', birth_date: 'تاریخ تولد', blood_group: 'گروه خونی', belt: 'کمربند', notes: 'توضیحات ثبت‌شده' };
      pageCards(list, p => `
        <article class="academy-record">
          <h3>${esc(p.full_name)}</h3>
          <dl>${Object.entries(fields).map(([k, label]) => {
            if (k === 'belt' && !isKarate(p.discipline || p.style)) return '';
            let v = p[k];
            if (k === 'active') v = v ? 'فعال' : 'غیرفعال';
            else if (k === 'role') v = v === 'coach' ? 'مربی' : 'شاگرد';
            else if (k === 'birth_date' || k === 'join_date') v = v ? fmtJalaliDate(v) : 'ثبت نشده';
            return `<dt>${label}</dt><dd>${esc(v ?? 'ثبت نشده')}</dd>`;
          }).join('')}</dl>
          ${config.role === 'admin' ? `<div class="academy-actions"><button class="btn sm" data-person-edit="${p.id}">ویرایش اطلاعات</button><button class="btn sm ghost" data-person-delete="${p.id}">حذف عضو</button></div>` : ''}
        </article>`, () => {
        document.querySelectorAll('[data-person-edit]').forEach(b => b.onclick = () => { const p = person(b.dataset.personEdit); openForm({ id: p.id, data: p }); });
        document.querySelectorAll('[data-person-delete]').forEach(b => b.onclick = async () => {
          const p = person(b.dataset.personDelete);
          if (!confirm(`آیا حساب و تمام سوابق ${p ? p.full_name : 'این عضو'} حذف شود؟`)) return;
          try { await api('/users/' + b.dataset.personDelete, 'DELETE'); await loadPeople(true); draw(); } catch (err) { error(err); }
        });
      });
    }
    $('exportPeople').onclick = () => {
      const fields = ['full_name', 'username', 'phone', 'discipline', 'gender', 'birth_date', 'blood_group', 'age', 'weight_kg', 'height_cm', 'belt'];
      const cell = v => '"' + String(v ?? '').replace(/^[\s\uFEFF]*[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
      const lines = [fields, ...people.filter(p => p.role === 'member').map(p => fields.map(k => k === 'birth_date' && p[k] ? fmtJalaliDate(p[k]) : (k === 'belt' && !isKarate(p.discipline || p.style) ? '' : p[k])))].map(row => row.map(cell).join(',')).join('\r\n');
      const content = '\uFEFF' + lines;
      saveCsv('academy-students.csv', content);
    };
    let searchFrame;
    $('peopleSearch').oninput = () => { cancelAnimationFrame(searchFrame); searchFrame = requestAnimationFrame(() => { if (['people', 'users'].includes(current)) draw(); }); }; draw();
  }

  async function tuitionAdminView() {
    $('sectionTools').innerHTML = `
      <form id="tuitionFilterForm" class="academy-tools">
        <label>وضعیت<select name="status"><option value="">همه</option><option value="pending" selected>در انتظار بررسی مدیریت</option><option value="approved">تایید شده</option><option value="rejected">رد شده</option></select></label>
        <label>سال شمسی<input name="year" type="number" min="1300" max="1600" value="${config.jy}"></label>
        <button type="submit" class="btn primary">نمایش</button>
        <button type="button" class="btn" id="tuitionExportBtn">خروجی CSV شهریه</button>
      </form>`;
    async function load() {
      const fd = new FormData($('tuitionFilterForm'));
      const q = new URLSearchParams();
      for (const [k, v] of fd.entries()) if (v) q.set(k, v);
      const d = await api('/tuition/receipts?' + q.toString());
      if (current !== 'tuition_admin') return;
      const stLabel = { pending: 'در انتظار بررسی مدیریت', approved: 'تایید شده', rejected: 'رد شده' };
      $('sectionBody').innerHTML = `
        <p class="academy-notice">فیش‌های واریزی شاگردان فقط در اختیار مدیریت است (تعداد فیش‌های در انتظار: <b>${fa(d.pendingCount || 0)}</b>).</p>
        ${d.receipts.length ? `<div class="academy-grid">${d.receipts.map(r => `
          <article class="academy-record">
            <h3>${esc(r.full_name)} · ${esc(J ? J.MONTHS[r.month - 1] : r.month)} ${fa(r.year)}</h3>
            <dl>
              <dt>رشته</dt><dd>${esc(r.discipline || 'ثبت نشده')}</dd>
              <dt>مبلغ واریزی</dt><dd><b>${fa(r.amount_toman)} تومان</b></dd>
              <dt>شماره پیگیری</dt><dd dir="ltr"><code>${esc(r.tracking_code)}</code></dd>
              <dt>۴ رقم کارت</dt><dd dir="ltr">${esc(r.card_last4 || '—')}</dd>
              <dt>وضعیت</dt><dd><span class="academy-role">${esc(stLabel[r.status] || r.status)}</span></dd>
              <dt>تاریخ ثبت</dt><dd>${esc(r.created_at_jalali || fmtJalaliDateTime(r.created_at))}</dd>
              ${r.note ? `<dt>توضیح شاگرد</dt><dd>${esc(r.note)}</dd>` : ''}
              ${r.coach_note ? `<dt>پاسخ مدیریت</dt><dd>${esc(r.coach_note)}</dd>` : ''}
            </dl>
            <div class="academy-actions">
              ${r.has_image ? `<a class="btn sm ghost" href="${esc(base + '/tuition/receipts/' + r.id + '/image')}" target="_blank" rel="noopener">مشاهده تصویر فیش</a>` : ''}
              <button type="button" class="btn sm primary" data-review-tuition="${r.id}" data-status="approved">تایید فیش</button>
              <button type="button" class="btn sm ghost" data-review-tuition="${r.id}" data-status="rejected">رد فیش</button>
            </div>
          </article>`).join('')}</div>` : empty('فیش واریزی برای این فیلتر ثبت نشده است.')}`;
      $('sectionBody').querySelectorAll('[data-review-tuition]').forEach(btn => btn.onclick = async () => {
        const note = prompt(btn.dataset.status === 'approved' ? 'یادداشت پاسخ مدیریت (اختیاری):' : 'دلیل رد فیش برای نمایش به شاگرد:');
        if (note === null) return;
        try {
          await api(`/tuition/receipts/${btn.dataset.reviewTuition}/review`, 'POST', { status: btn.dataset.status, coach_note: note });
          await load();
        } catch (err) { error(err); }
      });
    }
    $('tuitionFilterForm').onsubmit = e => { e.preventDefault(); load(); };
    $('tuitionExportBtn').onclick = async () => {
      try {
        const res = await fetch(base + '/tuition/export', { credentials: 'same-origin' });
        if (!res.ok) throw new Error('دریافت فایل CSV انجام نشد');
        saveCsv('tuition-receipts.csv', await res.text());
      } catch (err) { error(err); }
    };
    await load();
  }

  async function attendanceReportsView() {
    $('sectionTools').innerHTML = `<form id="attRepFilter" class="academy-tools"><label>رشته<select name="discipline"><option value="">همه رشته‌ها</option>${config.sports.map(s => `<option>${esc(s)}</option>`).join('')}</select></label><button type="submit" class="btn primary">نمایش</button></form>`;
    async function load() {
      const disc = new FormData($('attRepFilter')).get('discipline');
      const d = await api('/attendance-reports' + (disc ? '?discipline=' + encodeURIComponent(disc) : ''));
      if (current !== 'attendance_reports') return;
      $('sectionBody').innerHTML = d.reports.length ? `<div class="academy-grid">${d.reports.map(rep => `
        <article class="academy-record">
          <h3>${esc(rep.class_title || 'حضور و غیاب کلاس')} — ${esc(rep.session_date_jalali || fmtJalaliDate(rep.session_date))}</h3>
          <dl>
            <dt>مربی ثبت‌کننده</dt><dd>${esc(rep.coach_name || 'مربی')}</dd>
            <dt>رشته</dt><dd>${esc(rep.discipline || 'ثبت نشده')}</dd>
            <dt>حاضر / غایب / موجه</dt><dd>حاضر: ${fa(rep.present_count)} · غایب: ${fa(rep.absent_count)} · موجه: ${fa(rep.excused_count)}</dd>
            <dt>زمان ارسال</dt><dd>${esc(rep.created_at_jalali || fmtJalaliDateTime(rep.created_at))}</dd>
            ${rep.note ? `<dt>توضیح مربی</dt><dd>${esc(rep.note)}</dd>` : ''}
          </dl>
          <details><summary>جزئیات نفرات (${fa((rep.entries || []).length)})</summary>
            <ul>${(rep.entries || []).map(e => `<li>${esc(e.full_name)} — <b>${e.status === 'present' ? 'حاضر' : e.status === 'absent' ? 'غایب' : e.status === 'excused' ? 'موجه' : esc(e.status)}</b>${e.note ? ' (' + esc(e.note) + ')' : ''}</li>`).join('')}</ul>
          </details>
        </article>`).join('')}</div>` : empty('هنوز گزارش حضور و غیابی از مربیان ارسال نشده است.');
    }
    $('attRepFilter').onsubmit = e => { e.preventDefault(); load(); };
    await load();
  }

  const dashNum = value => value === null || value === undefined ? '—' : fa(value);
  function miniBars(series) {
    const values = (series || []).filter(v => v !== null && v !== undefined);
    if (!values.length) return '<span class="dash-mini-empty">داده‌ای ثبت نشده</span>';
    const max = Math.max(...values, 1);
    return `<span class="dash-mini" aria-hidden="true">${(series || []).map(v => `<i style="height:${v === null || v === undefined ? 0 : Math.max(8, v / max * 100)}%"></i>`).join('')}</span>`;
  }
  function trendText(trend) {
    if (!trend) return '';
    return `<span class="dash-trend ${trend.up ? 'up' : 'down'}">${trend.up ? '▲' : '▼'} ${fa(Math.abs(trend.value))}</span>`;
  }
  function areaChart(points) {
    const data = points.filter(p => p.value !== null && p.value !== undefined);
    if (!data.length) return empty('برای این بازه داده‌ای ثبت نشده است.');
    const w = 560, h = 190, pad = 26;
    const max = Math.max(...data.map(p => p.value), 1);
    const step = data.length > 1 ? (w - pad * 2) / (data.length - 1) : 0;
    const coords = data.map((p, i) => [w - pad - i * step, h - pad - (p.value / max) * (h - pad * 2)]);
    const line = coords.map((c, i) => `${i ? 'L' : 'M'}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
    const dots = coords.map((c, i) => `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="3.5"/><text x="${c[0].toFixed(1)}" y="${h - 6}" text-anchor="middle">${esc(data[i].label)}</text><text x="${c[0].toFixed(1)}" y="${(c[1] - 8).toFixed(1)}" text-anchor="middle" class="dash-chart-value">${fa(data[i].value)}</text>`).join('');
    return `<svg class="dash-area" viewBox="0 0 ${w} ${h}" role="img" aria-label="نمودار عملکرد ماهانه"><defs><linearGradient id="dashAreaFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c9a462" stop-opacity=".35"/><stop offset="100%" stop-color="#c9a462" stop-opacity="0"/></linearGradient></defs><path d="${line} L${coords[coords.length - 1][0]},${h - pad} L${coords[0][0]},${h - pad} Z" fill="url(#dashAreaFill)"/><path d="${line}" fill="none" stroke="#967137" stroke-width="2.5" stroke-linecap="round"/>${dots}</svg>`;
  }
  function barChart(rows, series) {
    const max = Math.max(1, ...rows.flatMap(r => series.map(s => r[s.key] || 0)));
    return `<div class="dash-bars" role="img" aria-label="نمودار میله‌ای">${rows.map(r => `<figure><span class="dash-bar-group">${series.map(s => `<i class="dash-bar ${s.key}" style="height:${Math.max(r[s.key] ? 3 : 0, (r[s.key] || 0) / max * 100)}%" title="${esc(s.label)}: ${fa(r[s.key] || 0)}"></i>`).join('')}</span><figcaption>${esc(r.label)}</figcaption></figure>`).join('')}</div>`;
  }
  async function dashboardView() {
    const d = await api('/dashboard');
    if (current !== 'dashboard') return;
    const dash = d.dashboard;
    const isAttendance = dash.chart && dash.chart.kind === 'attendance';
    const rangeOptions = isAttendance ? [['weeks', 'هفته‌های اخیر'], ['months', 'ماه‌های اخیر']] : [['6', '۶ ماه اخیر'], ['3', '۳ ماه اخیر']];
    const dateText = J ? J.formatJalali(dash.today.iso + 'T12:00:00Z') : dash.today.iso;
    const loadRows = dash.load || [];
    const loadTotal = loadRows.reduce((s, r) => s + (r.value || 0), 0);
    const capacity = dash.capacity;
    const capacityMax = capacity ? Math.max(1, ...capacity.rows.map(r => r.value)) : 1;
    $('sectionBody').innerHTML = `
      <div class="dash">
        <div class="dash-head">
          <div class="dash-greeting"><h3>سلام، ${esc(config.user.full_name)}</h3><p><time datetime="${esc(dash.today.iso)}">${esc(dateText)}</time></p></div>
          <div class="dash-actions"><button type="button" class="btn" id="dashExport">خروجی CSV</button><label class="dash-range">بازه<select id="dashRange">${rangeOptions.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label><button type="button" class="btn primary" id="dashAdd">ثبت جدید</button></div>
        </div>
        <div class="dash-metrics">${dash.metrics.map(m => `<article class="dash-metric"><div class="dash-metric-top"><h4>${esc(m.label)}</h4></div><div class="dash-metric-bottom"><div><p class="dash-metric-value">${dashNum(m.value)}</p><p class="dash-metric-trend">${trendText(m.trend)}</p></div>${miniBars(m.series)}</div></article>`).join('')}</div>
        <div class="dash-row">
          <section class="dash-card dash-chart-card"><div class="dash-card-head"><h4>${esc(dash.chart.title)}</h4><div class="dash-legend" id="dashLegend"></div></div><div class="dash-chart-stats">${dash.chart.stats.map(s => `<div><b>${dashNum(s.value)}</b><span>${esc(s.label)}</span></div>`).join('')}</div><div id="dashChart"></div></section>
          <section class="dash-card dash-load-card"><div class="dash-card-head"><h4>${esc(dash.loadTitle || 'شاگردان به تفکیک رشته')}</h4></div>${loadRows.length ? `<div class="dash-load-total"><span>مجموع</span><b>${fa(loadTotal)}</b></div><div class="dash-load-bar">${loadRows.map((r, i) => `<i style="--seg-width:${loadTotal ? (r.value || 0) / loadTotal * 100 : 0}%" class="dash-load-seg seg-${i % 5}"></i>`).join('')}</div><ul class="dash-load-list">${loadRows.map((r, i) => `<li><span class="dash-swatch seg-${i % 5}"></span><span class="dash-load-name">${esc(r.label)}</span><span class="dash-load-line"></span><b>${fa(r.value)}</b><span class="dash-load-pct">${fa(r.percent)}٪</span></li>`).join('')}</ul>` : empty('داده‌ای ثبت نشده است.')}</section>
        </div>
        <div class="dash-row">
          <section class="dash-card dash-table-card"><div class="dash-card-head"><h4>${esc(dash.table.title)}</h4>${dash.table.filterable === 'status' ? `<label class="dash-filter">وضعیت<select id="dashStatusFilter"><option value="">همه</option><option>حاضر</option><option>غایب</option><option>موجه</option></select></label>` : ''}</div>${dash.table.rows.length ? `<div class="academy-scroll"><table><thead><tr>${dash.table.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody id="dashTableBody">${dash.table.rows.map(r => `<tr data-status="${esc(r[r.length - 1])}">${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="dash-filter-empty" id="dashFilterEmpty" hidden>برای این وضعیت رکوردی نیست.</p>` : empty('برای نمایش چیزی ثبت نشده است.')}</section>
          <div class="dash-side">
            <section class="dash-card dash-perf-card"><div class="dash-card-head"><h4>${esc(dash.performance.title)}</h4></div>${dash.performance.rows.length ? `<ul class="dash-perf-list">${dash.performance.rows.map(r => `<li>${r.id ? `<button type="button" class="dash-perf-row" data-person="${r.id}">` : '<span class="dash-perf-row">'}<span class="dash-avatar">${esc(r.name.trim().slice(0, 1))}</span><span class="dash-perf-info"><b>${esc(r.name)}</b><small>${esc(r.discipline)}</small></span><span class="dash-perf-stats"><b>${dashNum(r.avg)}</b><small>از ۵ · ${fa(r.count)} ارزیابی</small></span>${r.id ? '</button>' : '</span>'}</li>`).join('')}</ul>` : empty('ارزیابی ثبت‌شده‌ای وجود ندارد.')}</section>
            ${capacity ? `<section class="dash-card dash-cap-card"><div class="dash-card-head"><h4>${esc(capacity.title)}</h4></div>${capacity.rows.length ? `<ul class="dash-cap-list">${capacity.rows.map(r => `<li><span class="dash-cap-name">${esc(r.label)}</span><span class="dash-cap-bar"><i style="--cap-width:${r.value / capacityMax * 100}%"></i></span><b>${fa(r.value)}</b></li>`).join('')}</ul>` : empty('کلاسی ثبت نشده است.')}</section>` : ''}
          </div>
        </div>
      </div>
      <dialog id="personDialog" aria-labelledby="personTitle"><div class="academy-dialog-head"><div><span class="academy-eyebrow">جزئیات</span><h2 id="personTitle">—</h2></div><button type="button" class="btn ghost" id="closePerson" aria-label="بستن">✕</button></div><div id="personBody"></div></dialog>`;
    const drawChart = () => {
      const range = $('dashRange').value;
      if (isAttendance) {
        const rows = range === 'months' ? dash.chart.months : dash.chart.weeks;
        const series = [{ key: 'present', label: 'حضور' }, { key: 'absent', label: 'غیبت' }, { key: 'excused', label: 'موجه' }];
        $('dashLegend').innerHTML = series.map(s => `<span><i class="dash-swatch ${s.key}"></i>${s.label}</span>`).join('');
        $('dashChart').innerHTML = barChart(rows, series);
      } else {
        const rows = dash.chart.months.slice(range === '3' ? -3 : undefined);
        $('dashLegend').innerHTML = '';
        $('dashChart').innerHTML = areaChart(rows);
      }
    };
    $('dashRange').onchange = drawChart; drawChart();
    $('dashExport').onclick = () => {
      const rows = isAttendance ? ($('dashRange').value === 'months' ? dash.chart.months : dash.chart.weeks).map(r => [r.label, r.present, r.absent, r.excused]) : dash.chart.months.map(r => [r.label, r.value ?? '']);
      const header = isAttendance ? ['بازه', 'حضور', 'غیبت', 'موجه'] : ['ماه', 'نمره'];
      const cell = v => '"' + String(v ?? '').replace(/^[\s\uFEFF]*[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
      const content = '\uFEFF' + [header, ...rows].map(row => row.map(cell).join(',')).join('\r\n');
      saveCsv('academy-dashboard.csv', content);
    };
    $('dashAdd').onclick = () => { const writable = Object.entries(config.schema).find(([, v]) => v.writable); if (writable) location.hash = writable[0]; };
    $('sectionBody').querySelectorAll('[data-person]').forEach(b => b.onclick = () => openPerson(Number(b.dataset.person)));
    $('closePerson').onclick = () => $('personDialog').close();
    const statusFilter = $('dashStatusFilter');
    if (statusFilter) statusFilter.onchange = () => {
      const value = statusFilter.value; let vis = 0;
      document.querySelectorAll('#dashTableBody tr').forEach(row => { const showRow = !value || row.dataset.status === value; row.hidden = !showRow; if (showRow) vis++; });
      if ($('dashFilterEmpty')) $('dashFilterEmpty').hidden = vis > 0;
    };
  }

  async function openPerson(id) {
    const dialog = $('personDialog');
    $('personBody').innerHTML = empty('در حال دریافت اطلاعات…');
    if (!dialog.open) dialog.showModal();
    try {
      const d = await api('/dashboard/person/' + id);
      if (!$('personBody')) return;
      const p = d.person;
      $('personTitle').textContent = p.name;
      const extra = p.role === 'coach'
        ? `<div class="dash-person-stats"><div><b>${fa(p.classes)}</b><span>کلاس فعال</span></div><div><b>${dashNum(p.evalAvg)}</b><span>میانگین ارزیابی از ۵</span></div><div><b>${fa(p.evalCount)}</b><span>تعداد ارزیابی</span></div></div>`
        : `<div class="dash-person-stats"><div><b>${fa(p.classes)}</b><span>کلاس فعال</span></div></div>`;
      const skills = p.components && p.components.length
        ? `<ul class="dash-skill-list">${p.components.map(([label, value]) => `<li><span class="dash-skill-name">${esc(label)}</span><span class="dash-skill-bar"><i style="--skill-width:${Math.min(100, value)}%"></i></span><b>${fa(value)}</b></li>`).join('')}</ul>`
        : p.classesList && p.classesList.length
          ? `<ul class="dash-skill-list">${p.classesList.map(c => `<li><span class="dash-skill-name">${esc(c.title)}</span><span class="dash-load-line"></span><span>${esc(c.discipline)} · ${esc(c.starts_at || '')}</span><b>${fa(c.enrolled)} شاگرد</b></li>`).join('')}</ul>`
          : empty('برای این بازه داده‌ای ثبت نشده است.');
      const activity = p.activity && p.activity.length
        ? `<ul class="dash-activity-list">${p.activity.map(a => `<li><span>${esc(a.action)}</span><span class="dash-load-line"></span><span>${esc(a.kind)}</span><time>${esc(fmtJalaliDateTime(a.created_at))}</time></li>`).join('')}</ul>`
        : empty(p.activity === null ? 'گزارش فعالیت فقط در دسترس مدیریت است.' : 'فعالیتی ثبت نشده است.');
      $('personBody').innerHTML = `
        <div class="dash-person-head"><span class="dash-avatar big">${esc(p.name.trim().slice(0, 1))}</span><div><h3>${esc(p.name)}</h3><p>${p.role === 'coach' ? 'مربی' : 'شاگرد'} · ${esc(p.discipline)}</p></div></div>
        <div class="dash-tabs" role="tablist" aria-label="بخش‌های جزئیات">
          <button type="button" class="dash-tab" role="tab" aria-selected="true" id="person-tab-overview" aria-controls="person-panel-overview" data-tab="overview">نمای کلی</button>
          <button type="button" class="dash-tab" role="tab" aria-selected="false" id="person-tab-skills" aria-controls="person-panel-skills" data-tab="skills">مهارت‌ها</button>
          <button type="button" class="dash-tab" role="tab" aria-selected="false" id="person-tab-activity" aria-controls="person-panel-activity" data-tab="activity">فعالیت</button>
        </div>
        <div class="dash-tab-panel" role="tabpanel" id="person-panel-overview" aria-labelledby="person-tab-overview" data-panel="overview">
          ${extra}<h4 class="dash-person-h">عملکرد ماهانه</h4>${renderAcademyDualCharts(p.months, 'داده‌ای برای عملکرد ماهانه ثبت نشده است.')}
          <h4 class="dash-person-h">اطلاعات ثبت‌شده</h4>
          ${p.info.length ? `<dl class="dash-person-info">${p.info.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : empty('اطلاعات تکمیلی ثبت نشده است.')}
        </div>
        <div class="dash-tab-panel" role="tabpanel" id="person-panel-skills" aria-labelledby="person-tab-skills" data-panel="skills" hidden>${skills}</div>
        <div class="dash-tab-panel" role="tabpanel" id="person-panel-activity" aria-labelledby="person-tab-activity" data-panel="activity" hidden>${activity}</div>`;
      $('personBody').querySelectorAll('.dash-tab').forEach(tab => tab.onclick = () => {
        $('personBody').querySelectorAll('.dash-tab').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
        $('personBody').querySelectorAll('.dash-tab-panel').forEach(panel => { panel.hidden = panel.dataset.panel !== tab.dataset.tab; });
      });
    } catch (err) { if ($('personBody')) $('personBody').innerHTML = empty(err.message); }
  }

  function leaderboard() {
    const coachDisc = config.role === 'coach' && config.user.discipline ? config.user.discipline : '';
    const sportList = coachDisc ? [coachDisc] : config.sports;
    const months = J ? J.MONTHS : ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
    $('sectionTools').innerHTML = `<form id="rankForm" class="academy-tools"><label>رشته<select name="discipline">${sportList.map(x => `<option>${esc(x)}</option>`).join('')}</select></label><label>سال شمسی<input name="year" type="number" min="1300" max="1600" value="${config.jy}" required></label><label>ماه<select name="month">${months.map((m, idx) => `<option value="${idx + 1}"${idx + 1 === config.jm ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label><button class="btn primary">نمایش رتبه‌بندی</button></form>`;
    const runLeaderboard = async () => {
      const query = new URLSearchParams(new FormData($('rankForm')));
      try {
        const d = await api('/leaderboard?' + query);
        if (current !== 'leaderboard') return;
        const top3 = d.rows.slice(0, 3);
        const medals = ['🥇', '🥈', '🥉'];
        const podiumHtml = top3.length ? `<div class="leaderboard-podium">${top3.map(r => `<div class="podium-card rank-${r.rank <= 3 ? r.rank : 3}"><div class="podium-medal">${medals[(r.rank - 1)] || '🏅'}</div><b>رتبه ${fa(r.rank)} · ${esc(r.participant)}</b><div class="podium-score">${fa(r.score)} / ۱۰۰</div></div>`).join('')}</div>` : '';
        $('sectionBody').innerHTML = `
          <div class="academy-notice"><b>لیدربورد رقابتی آکادمی</b> · تعداد شرکت‌کنندگان رتبه‌بندی‌شده: <b>${fa(d.total_participants ?? d.rows.length)}</b> · ${esc(d.source)}</div>
          ${podiumHtml}
          ${d.rows.length ? `<div class="academy-scroll"><table><thead><tr><th>رتبه</th><th>ورزشکار</th><th>نمودار امتیاز</th><th>نمره کل</th><th>استقامت</th><th>قدرت</th><th>تکنیک</th><th>تخفیف واجد شرایط</th></tr></thead><tbody>${d.rows.map(r => `<tr><td><b>${r.rank <= 3 ? medals[r.rank - 1] + ' ' : ''}${fa(r.rank)}</b></td><td>${esc(r.participant)}</td><td><span class="score-bar-track"><span class="score-bar-fill" style="width:${Math.min(100, Number(r.score) || 0)}%"></span></span></td><td><b>${fa(r.score)}</b></td><td>${r.endurance != null ? fa(r.endurance) : '—'}</td><td>${r.strength != null ? fa(r.strength) : '—'}</td><td>${r.technique != null ? fa(r.technique) : '—'}</td><td>${fa(r.discount_percent)}٪</td></tr>`).join('')}</tbody></table></div>` : empty('برای این رشته و ماه هیچ نمرهٔ تأییدشده‌ای ثبت نشده است.')}`;
      } catch (err) { error(err); }
    };
    $('rankForm').onsubmit = e => { e.preventDefault(); runLeaderboard(); };
    runLeaderboard();
  }

  async function addCoachView(createdBanner = null) {
    const d = await api('/coach-invites');
    if (current !== 'add_coach') return;
    const sportOpts = '<option value="">همه رشته‌ها (انتخاب توسط مربی)</option>' + config.sports.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    const sportRequired = '<option value="">انتخاب کنید</option>' + config.sports.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    const coachLoginBase = location.origin + '/coach/';
    const bannerHtml = createdBanner ? `
      <div class="academy-invite-box" id="inviteCreatedBox" role="status">
        <strong>کد مخصوص ثبت‌نام مربی ساخته شد (فقط همین یک‌بار نمایش داده می‌شود):</strong>
        <div class="academy-invite-code-row"><code dir="ltr" id="generatedInviteCode">${esc(createdBanner.code)}</code><button type="button" class="btn sm primary" id="copyInviteCode">کپی کد مخصوص</button><button type="button" class="btn sm" id="copyInviteLink">کپی لینک ثبت‌نام مربی</button></div>
        <p class="subtle">مربی با مراجعه به صفحهٔ ورود مربی و انتخاب تب «ثبت‌نام مربی (با کد مخصوص)» می‌تواند حساب مربی خودش را بسازد.</p>
      </div>` : '';
    $('sectionBody').innerHTML = `
      <p class="academy-notice">برای اضافه کردن مربیان باشگاه دو راه دارید: یا برای هر مربی یک <b>کد مخصوص</b> بسازید تا خود مربی ثبت‌نام کند، یا مستقیماً همین‌جا حساب مربی را بسازید.</p>
      ${bannerHtml}
      <div class="academy-grid">
        <article class="academy-record">
          <h3>ساخت کد مخصوص ثبت‌نام مربی</h3>
          <form id="coachInviteForm">
            <label>نام یا توضیح دعوت (اختیاری)<input name="label" maxlength="120" placeholder="مثلاً مربی بوکس نوبت عصر"></label>
            <label>رشته ورزشی<select name="discipline">${sportOpts}</select></label>
            <div class="academy-form-grid"><label>مدت اعتبار (روز)<input name="expires_days" type="number" min="1" max="90" value="7" required></label><label>کد دلخواه (اختیاری)<input name="custom_code" dir="ltr" maxlength="32" placeholder="خالی = ساخت خودکار"></label></div>
            <p class="academy-error" id="inviteFormError" role="alert"></p>
            <button type="submit" class="btn primary" id="createInviteBtn">ساخت کد مخصوص</button>
          </form>
        </article>
        <article class="academy-record">
          <h3>ثبت مستقیم مربی توسط مدیر</h3>
          <form id="directCoachForm">
            <label>نام و نام خانوادگی *<input name="full_name" required maxlength="120" placeholder="نام کامل مربی"></label>
            <div class="academy-form-grid"><label>نام کاربری (انگلیسی) *<input name="username" dir="ltr" required minlength="3" maxlength="30" placeholder="coach_karate"></label><label>رمز عبور (حداقل ۸ کاراکتر) *<input name="password" type="password" dir="ltr" required minlength="8" maxlength="512"></label></div>
            <div class="academy-form-grid"><label>رشته ورزشی<select name="discipline">${sportRequired}</select></label><label>شماره تماس<input name="phone" type="tel" dir="ltr" maxlength="20" placeholder="0912..."></label></div>
            <p class="academy-error" id="directCoachError" role="alert"></p><p class="subtle" id="directCoachOk" role="status"></p>
            <button type="submit" class="btn primary" id="createDirectCoachBtn">افزودن مستقیم مربی</button>
          </form>
        </article>
      </div>
      <h3 class="dash-person-h">کدهای مخصوص صادرشده</h3>
      ${d.invites.length ? `<div class="academy-scroll"><table><thead><tr><th>پیش‌نمایش کد</th><th>توضیح</th><th>رشته</th><th>وضعیت</th><th>ثبت‌نام‌شده</th><th>انقضا (شمسی)</th><th>عملیات</th></tr></thead><tbody>${d.invites.map(inv => `<tr><td dir="ltr"><code>${esc(inv.code_prefix)}</code></td><td>${esc(inv.label || '—')}</td><td>${esc(inv.discipline || 'همه رشته‌ها')}</td><td><span class="academy-role">${esc(inv.status)}</span></td><td>${inv.used_by_name ? esc(`${inv.used_by_name} (@${inv.used_by_username})`) : '—'}</td><td>${esc(inv.expires_at_jalali || fmtJalaliDate(inv.expires_at))}</td><td>${inv.status === 'فعال' ? `<button type="button" class="btn sm ghost" data-revoke-invite="${inv.id}">لغو کد</button>` : '—'}</td></tr>`).join('')}</tbody></table></div>` : empty('هنوز کد مخصوصی برای مربیان ساخته نشده است.')}
      <h3 class="dash-person-h">مربیان ثبت‌شده باشگاه (${fa(d.coaches.length)})</h3>
      ${d.coaches.length ? `<div class="academy-grid">${d.coaches.map(c => `<article class="academy-record"><h3>${esc(c.full_name)}</h3><dl><dt>نام کاربری</dt><dd dir="ltr">${esc(c.username)}</dd><dt>رشته</dt><dd>${esc(c.discipline || 'ثبت نشده')}</dd><dt>تلفن</dt><dd dir="ltr">${esc(c.phone || 'ثبت نشده')}</dd><dt>وضعیت</dt><dd>${c.active ? 'فعال' : 'غیرفعال'}</dd></dl><div class="academy-actions"><button type="button" class="btn sm" data-coach-edit="${c.id}">ویرایش اطلاعات</button><button type="button" class="btn sm ghost" data-coach-delete="${c.id}">حذف مربی</button></div></article>`).join('')}</div>` : empty('هنوز مربی‌ای ثبت نشده است.')}
    `;
    if (createdBanner) {
      const inviteLink = coachLoginBase + '?invite=' + encodeURIComponent(createdBanner.code);
      $('copyInviteCode').onclick = async () => { try { await navigator.clipboard.writeText(createdBanner.code); $('copyInviteCode').textContent = 'کپی شد ✓'; } catch { $('copyInviteCode').textContent = 'کد را دستی کپی کنید'; } };
      $('copyInviteLink').onclick = async () => { try { await navigator.clipboard.writeText(inviteLink); $('copyInviteLink').textContent = 'لینک کپی شد ✓'; } catch { $('copyInviteLink').textContent = 'لینک آماده است'; } };
    }
    $('coachInviteForm').onsubmit = async event => {
      event.preventDefault(); $('inviteFormError').textContent = ''; $('createInviteBtn').disabled = true;
      try { const res = await api('/coach-invites', 'POST', Object.fromEntries(new FormData(event.currentTarget))); if (current === 'add_coach') await addCoachView({ code: res.code }); }
      catch (err) { $('inviteFormError').textContent = err.message; } finally { if ($('createInviteBtn')) $('createInviteBtn').disabled = false; }
    };
    $('directCoachForm').onsubmit = async event => {
      event.preventDefault(); $('directCoachError').textContent = ''; $('directCoachOk').textContent = ''; $('createDirectCoachBtn').disabled = true;
      try { const payload = Object.fromEntries(new FormData(event.currentTarget)); payload.role = 'coach'; await api('/users', 'POST', payload); await loadPeople(true); if (current === 'add_coach') { await addCoachView(); $('directCoachOk').textContent = 'حساب مربی جدید با موفقیت ساخته شد.'; } }
      catch (err) { $('directCoachError').textContent = err.message; } finally { if ($('createDirectCoachBtn')) $('createDirectCoachBtn').disabled = false; }
    };
    $('sectionBody').querySelectorAll('[data-revoke-invite]').forEach(btn => btn.onclick = async () => {
      if (!confirm('این کد مخصوص لغو شود؟')) return;
      try { await api(`/coach-invites/${btn.dataset.revokeInvite}/revoke`, 'POST', {}); if (current === 'add_coach') await addCoachView(); } catch (err) { error(err); }
    });
    const coachMap = new Map(d.coaches.map(c => [c.id, c]));
    $('sectionBody').querySelectorAll('[data-coach-edit]').forEach(btn => btn.onclick = () => { const c = coachMap.get(Number(btn.dataset.coachEdit)); if (c) openForm({ id: c.id, data: c }); });
    $('sectionBody').querySelectorAll('[data-coach-delete]').forEach(btn => btn.onclick = async () => {
      const c = coachMap.get(Number(btn.dataset.coachDelete));
      if (!confirm(`آیا حساب ${c ? c.full_name : 'این مربی'} حذف شود؟`)) return;
      try { await api('/users/' + btn.dataset.coachDelete, 'DELETE'); await loadPeople(true); await addCoachView(); } catch (err) { error(err); }
    });
  }

  async function review() {
    const d = await api('/review'); if (current !== 'review') return;
    $('sectionBody').innerHTML = '<p class="academy-notice">این داده‌ها منشأ قابل اعتماد ندارند و از آمار و فهرست‌های عمومی کنار گذاشته شده‌اند. فقط پس از تطبیق با اسناد واقعی، هر رکورد را جداگانه تأیید کنید.</p>' + d.groups.map(g => `<details><summary>${esc(g.table)} — ${fa(g.count)} مورد در انتظار بازبینی</summary>${g.rows.map(r => `<article class="academy-record"><pre dir="auto" style="white-space:pre-wrap">${esc(JSON.stringify(r, null, 2))}</pre><button class="btn" data-verify="${g.table}/${r.id}">با سند واقعی تطبیق دادم؛ تأیید</button></article>`).join('')}</details>`).join('');
    document.querySelectorAll('[data-verify]').forEach(b => b.onclick = async () => { if (!confirm('واقعی‌بودن تمام محتوای این رکورد را بررسی کرده‌اید؟')) return; try { await api('/review/' + b.dataset.verify, 'POST', {}); await review(); await loadPeople(true); } catch (err) { error(err); } });
  }

  async function securityLogView(filterEvent = '') {
    const q = filterEvent ? '?event=' + encodeURIComponent(filterEvent) : '';
    const d = await api('/security/events' + q);
    if (current !== 'security_log') return;
    const labels = {
      login_success: 'ورود موفق',
      login_failed: 'ورود ناموفق',
      login_failed_repeated: 'تکرار ورود ناموفق',
      login_2fa_required: 'درخواست کد 2FA',
      login_2fa_failed: 'کد 2FA نادرست',
      login_blocked_locked: 'ورود مسدود (قفل حساب)',
      account_locked: 'قفل موقت حساب',
      rate_limited: 'محدودیت تعداد درخواست',
      csrf_blocked: 'مسدودسازی درخواست مشکوک',
      honeypot_triggered: 'شناسایی ربات',
      '2fa_enabled': 'فعال‌سازی 2FA',
      '2fa_disabled': 'غیرفعال‌سازی 2FA',
      reauth_confirmed: 'تأیید مجدد هویت',
      reauth_failed: 'تأیید مجدد ناموفق',
      reauth_2fa_failed: 'کد 2FA تأیید مجدد نادرست',
      session_revoked: 'خروج یک دستگاه',
      sessions_revoked_others: 'خروج سایر دستگاه‌ها',
      backup_created: 'ساخت بکاپ رمزنگاری‌شده',
      backup_downloaded: 'دانلود بکاپ رمزنگاری‌شده',
      admin_user_deleted: 'حذف حساب توسط مدیر',
      member_deleted: 'حذف شاگرد توسط مربی',
      member_password_reset: 'بازنشانی رمز شاگرد',
      export_members: 'خروجی لیست شاگردان'
    };
    const st = d.stats || {};
    $('sectionTools').innerHTML = `<select id="secLogFilter">
      <option value="">همه رویدادها</option>
      ${['login_failed','account_locked','rate_limited','csrf_blocked','honeypot_triggered','login_2fa_failed','2fa_enabled','2fa_disabled','backup_created','reauth_failed'].map(k => `<option value="${k}" ${filterEvent === k ? 'selected' : ''}>${esc(labels[k] || k)}</option>`).join('')}
    </select>`;
    $('secLogFilter').onchange = (e) => securityLogView(e.target.value);
    $('sectionBody').innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:14px">
        <article class="academy-record"><strong>${fa(st.total24h || 0)}</strong><div style="font-size:12px;opacity:.75">کل رویدادهای ۲۴ ساعت اخیر</div></article>
        <article class="academy-record"><strong>${fa(st.failedLogins24h || 0)}</strong><div style="font-size:12px;opacity:.75">تلاش‌های ناموفق ورود</div></article>
        <article class="academy-record"><strong>${fa(st.locked24h || 0)}</strong><div style="font-size:12px;opacity:.75">قفل موقت حساب‌ها</div></article>
        <article class="academy-record"><strong>${fa(st.blocked24h || 0)}</strong><div style="font-size:12px;opacity:.75">درخواست‌های مسدودشده</div></article>
      </div>
      ${(d.rows || []).length ? `<div class="table-wrap"><table class="academy-table"><thead><tr><th>زمان</th><th>رویداد</th><th>بخش</th><th>IP</th><th>حساب/مسیر</th><th>وضعیت</th></tr></thead><tbody>${d.rows.map(r => `<tr>
        <td>${esc(r.created_at_jalali || r.created_at)}</td>
        <td><strong>${esc(labels[r.event] || r.event)}</strong></td>
        <td>${esc(r.scope || '-')}</td>
        <td dir="ltr">${esc(r.ip || '-')}</td>
        <td dir="ltr">${esc(r.account_mask || r.route || '-')}</td>
        <td>${esc(r.status || '-')}</td>
      </tr>`).join('')}</tbody></table></div>` : empty('هنوز رویداد امنیتی ثبت نشده است.')}`;
  }

  async function security2faView() {
    const [st, sessData, backupData, alertData, oauthData] = await Promise.all([
      api('/2fa/status'),
      api('/sessions').catch(() => ({ sessions: [] })),
      api('/backups').catch(() => ({ keyStatus: null, offsiteStatus: null, backups: [] })),
      api('/security/alerts-status').catch(() => ({ configured: false, label: 'وضعیت هشدار در دسترس نیست' })),
      api('/security/oauth-status').catch(() => null)
    ]);
    if (current !== 'security_2fa') return;
    const body = $('sectionBody');
    const twoFaHtml = st.enabled ? `<article class="academy-record">
        <h3>تأیید دومرحله‌ای فعال است ✓</h3>
        <p>تعداد کدهای بازیابی یک‌بارمصرف باقی‌مانده: <strong>${fa(st.recoveryRemaining || 0)}</strong></p>
        <form id="admin2faDisableForm" style="display:flex;flex-direction:column;gap:10px;max-width:360px">
          <label>رمز عبور فعلی مدیر<input type="password" name="password" required dir="ltr"></label>
          <label>کد ۶ رقمی یا کد بازیابی<input type="text" name="code" required dir="ltr" placeholder="123456"></label>
          <button class="btn ghost" type="submit">غیرفعال کردن 2FA</button>
        </form>
      </article>` : `<article class="academy-record">
        <h3>تأیید دومرحله‌ای (2FA) غیرفعال است</h3>
        <p>برای افزایش امنیت پنل مدیریت، برنامه احراز هویت (مثل Google Authenticator یا Authy) را فعال کنید.</p>
        <button id="admin2faStartBtn" class="btn primary" type="button">راه‌اندازی تأیید دومرحله‌ای</button>
        <div id="admin2faSetupBox"></div>
      </article>`;

    const sessions = Array.isArray(sessData.sessions) ? sessData.sessions : [];
    const hasOtherSessions = sessions.some(s => !s.isCurrent);
    const sessionsHtml = `<article class="academy-record" style="margin-top:14px">
      <h3>دستگاه‌ها و نشست‌های فعال</h3>
      ${sessions.length ? `<div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
        ${sessions.map(s => `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px;border:1px solid var(--line,#e2d9f3);border-radius:10px;flex-wrap:wrap">
          <div><strong>${esc(s.deviceLabel || 'مرورگر وب')}</strong> ${s.isCurrent ? '<span style="color:#059669;font-size:12px">(دستگاه فعلی)</span>' : ''}<div style="font-size:12px;opacity:.75">IP: <span dir="ltr">${esc(s.ipHint || 'نامشخص')}</span> · آخرین فعالیت: ${esc(J.formatJalaliDateTime ? J.formatJalaliDateTime(s.lastUsedAt) : s.lastUsedAt)}</div></div>
          ${s.isCurrent ? '' : `<button type="button" class="btn ghost" data-admin-revoke-session="${esc(s.id)}">خروج</button>`}
        </div>`).join('')}
        ${hasOtherSessions ? '<div><button type="button" class="btn ghost" id="adminRevokeOthersBtn">خروج از همه دستگاه‌های دیگر</button></div>' : ''}
      </div>` : '<p>نشست فعالی ثبت نشده است.</p>'}
    </article>`;

    const alertsHtml = `<article class="academy-record" style="margin-top:14px">
      <h3>هشدار فوری امنیتی (ربات بله)</h3>
      <p style="padding:10px;border-radius:8px;background:${alertData.configured ? '#ecfdf5' : '#f8fafc'};color:${alertData.configured ? '#065f46' : '#334155'}">${esc(alertData.label || '')}</p>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <button type="button" class="btn ghost" id="adminTestAlertBtn" ${alertData.configured ? '' : 'disabled'}>ارسال پیام تست</button>
        <span id="adminTestAlertResult" style="font-size:13px"></span>
      </div>
    </article>`;

    const ks = backupData.keyStatus || { separate: false, label: 'وضعیت کلید نامشخص است' };
    const os = backupData.offsiteStatus || { configured: false, label: 'بکاپ خارج از سرور فعال نیست.' };
    const backups = Array.isArray(backupData.backups) ? backupData.backups : [];
    const fmtBytes = b => b > 1048576 ? fa((b / 1048576).toFixed(2)) + ' مگابایت' : fa(Math.max(1, Math.round(b / 1024))) + ' کیلوبایت';
    const backupsHtml = `<article class="academy-record" style="margin-top:14px">
      <h3>پشتیبان‌گیری رمزنگاری‌شده و کلید امنیتی</h3>
      <p style="padding:10px;border-radius:8px;background:${ks.separate ? '#ecfdf5' : '#fffbeb'};color:${ks.separate ? '#065f46' : '#92400e'}">${esc(ks.label)}</p>
      <p style="padding:10px;border-radius:8px;background:${os.configured ? '#ecfdf5' : '#f8fafc'};color:${os.configured ? '#065f46' : '#334155'};font-size:13px">${esc(os.label)}</p>
      <p style="font-size:13px;opacity:.8">بکاپ‌های روزانه به‌صورت خودکار با AES-256-GCM رمزنگاری می‌شوند و ۱۴ نسخه آخر نگهداری می‌شود.</p>
      <button type="button" class="btn primary" id="adminCreateBackupBtn">ساخت بکاپ رمزنگاری‌شده جدید</button>
      <div style="margin-top:12px">
        ${backups.length ? backups.map(b => `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--line,#e2d9f3);border-radius:8px;margin-bottom:6px;flex-wrap:wrap">
          <div>
            <div dir="ltr" style="font-family:ui-monospace,monospace;font-size:12px">${esc(b.name)}</div>
            <div style="font-size:12px;opacity:.75">${esc(b.created_at_jalali || b.createdAt)} · ${fmtBytes(b.sizeBytes)}</div>
            <div data-verify-status="${esc(b.name)}" style="font-size:12px;margin-top:4px"></div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn ghost" data-admin-verify-backup="${esc(b.name)}">تست سلامت و بازیابی</button>
            <button type="button" class="btn ghost" data-admin-dl-backup="${esc(b.name)}">دانلود فایل رمزنگاری‌شده</button>
          </div>
        </div>`).join('') : '<p style="font-size:13px;opacity:.75">هنوز بکاپ رمزنگاری‌شده‌ای ساخته نشده است.</p>'}
      </div>
    </article>`;

    const oa = oauthData || {
      source: 'unknown',
      renderEnvSet: false,
      clientId: '5918828036-9eq5ut53ujmrub4i1t7039gep5s9a6vi.apps.googleusercontent.com',
      allowedClientIdsCount: 1,
      suggestedOrigin: location.origin,
      canonicalOrigin: 'https://arsalandojo.onrender.com',
      firebaseProjectId: 'gen-lang-client-0845955527',
      androidPackageName: 'com.aistudio.arslandojo.kxmpzq'
    };
    const oauthCurrentOrigin = location.origin || oa.suggestedOrigin;
    const copyRow = (label, value, id) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid var(--line,#e2d9f3);border-radius:8px;background:rgba(255,255,255,.7);flex-wrap:wrap">
      <div style="min-width:0;flex:1">
        <div style="font-size:12px;opacity:.78">${esc(label)}</div>
        <div dir="ltr" style="font-family:ui-monospace,monospace;font-size:12px;word-break:break-all;font-weight:600">${esc(value)}</div>
      </div>
      <button type="button" class="btn ghost" data-oauth-copy="${esc(value)}" data-copy-id="${esc(id)}" style="min-height:40px;padding:6px 12px;font-size:12px">کپی</button>
    </div>`;

    const oauthHtml = `<article class="academy-record" style="margin-top:14px" id="adminOauthGuideCard">
      <h3>راهنمای تنظیم و عیب‌یابی ورود با گوگل (OAuth)</h3>
      <p style="padding:10px;border-radius:8px;background:${oa.renderEnvSet ? '#ecfdf5' : '#fffbeb'};color:${oa.renderEnvSet ? '#065f46' : '#92400e'};font-size:13px">
        ${oa.renderEnvSet
          ? `متغیر GOOGLE_CLIENT_ID در سرور تنظیم شده است · تعداد شناسه‌های مجاز: ${fa(oa.allowedClientIdsCount || 1)}`
          : `سرور در حال استفاده از شناسهٔ پیش‌فرض OAuth است · برای کنترل کامل، GOOGLE_CLIENT_ID را در تنظیمات محیطی Render ثبت کنید.`}
      </p>

      <div style="display:flex;flex-direction:column;gap:8px;margin:10px 0 12px">
        ${copyRow('Web OAuth Client ID (برای GOOGLE_CLIENT_ID)', oa.clientId, 'cid')}
        ${copyRow('دامنهٔ فعلی سایت (برای Authorized JavaScript origins — بدون / آخر)', oauthCurrentOrigin, 'cur-origin')}
        ${oa.canonicalOrigin && oa.canonicalOrigin !== oauthCurrentOrigin ? copyRow('دامنهٔ اصلی سایت روی Render (بدون / آخر)', oa.canonicalOrigin, 'can-origin') : ''}
        ${copyRow('شناسهٔ پروژه Firebase / Google Cloud', oa.firebaseProjectId, 'proj')}
        ${copyRow('نام بستهٔ اپلیکیشن اندروید (Package Name)', oa.androidPackageName, 'pkg')}
      </div>

      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <button type="button" class="btn primary" id="adminOauthDiagBtn">بررسی زندهٔ اتصال به سرویس گوگل</button>
        <span id="adminOauthDiagResult" style="font-size:13px"></span>
      </div>

      <details open style="margin-top:10px;border:1px solid var(--line,#e2d9f3);border-radius:10px;padding:10px 12px">
        <summary style="cursor:pointer;font-weight:700;font-size:14px">مراحل تنظیم دقیق (وب‌سایت + Render + اندروید)</summary>
        <ol style="margin:10px 0 4px;padding-inline-start:20px;font-size:13px;line-height:1.9">
          <li><strong>ثبت دامنه در Google Cloud Console:</strong> وارد <code>console.cloud.google.com</code> شوید، پروژهٔ <span dir="ltr"><code>${esc(oa.firebaseProjectId)}</code></span> را انتخاب کنید و از <strong>APIs &amp; Services → Credentials</strong> روی OAuth Client ID بالا کلیک کنید.</li>
          <li><strong>Authorized JavaScript origins:</strong> روی <strong>Add URI</strong> بزنید و نشانی دقیق سایت را <strong>بدون اسلش پایانی (<code>/</code>)</strong> اضافه کنید (مثلاً <span dir="ltr"><code>${esc(oa.canonicalOrigin)}</code></span>) و روی <strong>Save</strong> بزنید. اعمال تغییر تا ۵ دقیقه زمان می‌برد.</li>
          <li><strong>صفحهٔ رضایت (OAuth Consent Screen / Audience):</strong> اگر وضعیت روی <strong>Testing</strong> است، یا روی <strong>Publish app</strong> بزنید تا همه وارد شوند، یا ایمیل خودتان و شاگردان را در <strong>Test users</strong> اضافه کنید.</li>
          <li><strong>تنظیم در Render:</strong> در بخش <strong>Environment</strong>، متغیر <code>GOOGLE_CLIENT_ID</code> را برابر همین Client ID بگذارید (در صورت داشتن چند شناسه وب و اندروید، آن‌ها را با کاما در <code>GOOGLE_CLIENT_IDS</code> قرار دهید).</li>
          <li><strong>تنظیم در Firebase (فقط برای اپلیکیشن اندروید):</strong> در <code>console.firebase.google.com</code>، زیر تنظیمات اپ <span dir="ltr"><code>${esc(oa.androidPackageName)}</code></span>، کلیدهای <strong>SHA-1</strong> و <strong>SHA-256</strong> امضای APK را اضافه کنید و در <strong>Authentication → Sign-in method</strong> گزینهٔ <strong>Google</strong> را فعال کنید.</li>
          <li><strong>پایداری حساب‌ها در Render:</strong> برای اینکه حساب‌های ثبت‌شده (و اتصال جیمیل آن‌ها) بعد از ری‌استارت یا deploy پاک نشوند، روی پلن دارای دیسک دائمی بخش <code>disk</code> با مسیر <code>/data</code> را در Render فعال کنید.</li>
        </ol>
      </details>

      <details style="margin-top:10px;border:1px solid var(--line,#e2d9f3);border-radius:10px;padding:10px 12px">
        <summary style="cursor:pointer;font-weight:700;font-size:14px">جدول عیب‌یابی خطاهای رایج ورود با گوگل</summary>
        <div style="overflow-x:auto;margin-top:8px">
          <table class="academy-table" style="font-size:12.5px">
            <thead><tr><th>خطا یا نشانه</th><th>علت اصلی</th><th>راه‌حل</th></tr></thead>
            <tbody>
              <tr>
                <td><span dir="ltr">origin_mismatch</span> یا باز نشدن پنجره گوگل</td>
                <td>نشانی دامنه در Authorized JavaScript origins ثبت نشده یا اسلش اضافه دارد</td>
                <td>دقیقاً <span dir="ltr"><code>${esc(oauthCurrentOrigin)}</code></span> (بدون <code>/</code> انتها) را اضافه و ذخیره کنید.</td>
              </tr>
              <tr>
                <td><span dir="ltr">Error 403: access_denied</span></td>
                <td>برنامه در حالت Testing است و ایمیل کاربر در لیست نیست</td>
                <td>اپ را Publish کنید یا ایمیل را در بخش Test users اضافه کنید.</td>
              </tr>
              <tr>
                <td>«توکن گوگل متعلق به این برنامه نیست»</td>
                <td>عدم تطابق مقدار <code>aud</code> توکن با <code>GOOGLE_CLIENT_ID</code></td>
                <td><code>GOOGLE_CLIENT_ID</code> و <code>GOOGLE_CLIENT_IDS</code> در Render را دقیقاً با مقدار کلاینت وب/اندروید هماهنگ کنید.</td>
              </tr>
              <tr>
                <td>«جیمیل حساب گوگل تأیید نشده است»</td>
                <td>حساب گوگل هنوز ایمیل تأییدشده ندارد</td>
                <td>کاربر از حساب جیمیل تأییدشده استفاده کند یا با نام کاربری وارد شود.</td>
              </tr>
              <tr>
                <td>خطای <span dir="ltr">28444</span> / <span dir="ltr">DEVELOPER_ERROR</span> در اندروید</td>
                <td>SHA-1 یا SHA-256 کلید امضای APK در Firebase ثبت نشده</td>
                <td>هر دو اثرانگشت SHA-1 و SHA-256 فایل امضا (debug/release) را در Firebase اضافه کنید و <code>google-services.json</code> جدید بگیرید.</td>
              </tr>
              <tr>
                <td>هدایت به فرم ثبت‌نام بعد از انتخاب گوگل</td>
                <td>جیمیل هنوز به هیچ حساب کاربری شاگردی متصل نیست</td>
                <td>فرم ثبت‌نام با جیمیل پرشده باز می‌شود؛ یک‌بار تکمیل کنید تا دفعهٔ بعد مستقیم وارد پنل شوید.</td>
              </tr>
              <tr>
                <td>بارگذاری نشدن دکمه گوگل یا خطای شبکه</td>
                <td>مسدودکننده تبلیغات (AdBlocker)، کوکی‌های شخص ثالث یا اختلال اینترنت</td>
                <td>AdBlocker را برای دامنه غیرفعال کنید، دسترسی به <code>accounts.google.com</code> را بررسی کنید یا با نام کاربری و رمز وارد شوید.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </article>`;

    body.innerHTML = twoFaHtml + sessionsHtml + alertsHtml + backupsHtml + oauthHtml;

    if (st.enabled) {
      $('admin2faDisableForm').onsubmit = async ev => {
        ev.preventDefault();
        try {
          await api('/2fa/disable', 'POST', { password: ev.target.password.value, code: ev.target.code.value.trim() });
          $('academyError').textContent = '';
          await security2faView();
        } catch (err) { error(err); }
      };
    } else {
      $('admin2faStartBtn').onclick = async () => {
        try {
          const s = await api('/2fa/setup', 'POST', {});
          $('admin2faSetupBox').innerHTML = `<div style="margin-top:14px;padding:14px;border:1px solid var(--line,#e2d9f3);border-radius:10px;max-width:440px">
            <p>کلید راه‌اندازی را در برنامه احراز هویت وارد کنید:</p>
            <p dir="ltr" style="font-family:ui-monospace,monospace;font-weight:700;word-break:break-all">${esc(s.secretFormatted || s.secret)}</p>
            <button id="adminCopy2faKey" type="button" class="btn ghost" style="margin-bottom:10px">کپی کلید راه‌اندازی</button>
            <form id="admin2faEnableForm" style="display:flex;flex-direction:column;gap:10px">
              <label>کد ۶ رقمی نمایش‌داده‌شده در برنامه<input type="text" name="code" inputmode="numeric" maxlength="10" required dir="ltr" placeholder="123456"></label>
              <button class="btn primary" type="submit">تأیید و فعال‌سازی</button>
            </form>
          </div>`;
          $('adminCopy2faKey').onclick = () => navigator.clipboard.writeText(s.secret).catch(() => {});
          $('admin2faEnableForm').onsubmit = async ev => {
            ev.preventDefault();
            try {
              const res = await api('/2fa/enable', 'POST', { code: ev.target.code.value.trim() });
              const codes = Array.isArray(res.recoveryCodes) ? res.recoveryCodes : [];
              body.innerHTML = `<article class="academy-record">
                <h3>تأیید دومرحله‌ای فعال شد ✓</h3>
                <p>این کدهای بازیابی یک‌بارمصرف فقط همین یک بار نمایش داده می‌شوند. آن‌ها را در جای امن نگه دارید:</p>
                <div dir="ltr" style="display:grid;grid-template-columns:repeat(2,minmax(120px,180px));gap:8px;font-family:ui-monospace,monospace;font-weight:700;margin:12px 0">
                  ${codes.map(c => `<div style="padding:8px;border:1px solid var(--line,#e2d9f3);border-radius:8px;text-align:center">${esc(c)}</div>`).join('')}
                </div>
                <button id="admin2faDoneBtn" class="btn primary" type="button">ذخیره کردم</button>
              </article>`;
              $('admin2faDoneBtn').onclick = () => security2faView();
            } catch (err) { error(err); }
          };
        } catch (err) { error(err); }
      };
    }

    body.querySelectorAll('[data-admin-revoke-session]').forEach(btn => btn.onclick = async () => {
      try { await api('/sessions/' + encodeURIComponent(btn.dataset.adminRevokeSession), 'DELETE'); await security2faView(); } catch (err) { error(err); }
    });
    if ($('adminRevokeOthersBtn')) {
      $('adminRevokeOthersBtn').onclick = async () => {
        try { await api('/sessions/revoke-others', 'POST', {}); await security2faView(); } catch (err) { error(err); }
      };
    }
    if ($('adminTestAlertBtn')) {
      $('adminTestAlertBtn').onclick = async () => {
        const resEl = $('adminTestAlertResult');
        const btn = $('adminTestAlertBtn');
        btn.disabled = true;
        if (resEl) { resEl.textContent = 'در حال ارسال...'; resEl.style.color = ''; }
        try {
          await api('/security/alerts-test', 'POST', {});
          if (resEl) { resEl.textContent = 'پیام تست با موفقیت ارسال شد ✓'; resEl.style.color = '#059669'; }
        } catch (err) {
          if (resEl) { resEl.textContent = (err && err.message) || 'ارسال انجام نشد'; resEl.style.color = '#dc2626'; }
        } finally {
          btn.disabled = !alertData.configured;
        }
      };
    }
    if ($('adminCreateBackupBtn')) {
      $('adminCreateBackupBtn').onclick = async () => {
        try { await api('/backups', 'POST', {}); await security2faView(); } catch (err) { error(err); }
      };
    }
    body.querySelectorAll('[data-admin-verify-backup]').forEach(btn => btn.onclick = async () => {
      const name = btn.dataset.adminVerifyBackup;
      const statusEl = Array.from(body.querySelectorAll('[data-verify-status]')).find(el => el.dataset.verifyStatus === name);
      btn.disabled = true;
      if (statusEl) { statusEl.textContent = 'در حال رمزگشایی و بررسی سلامت...'; statusEl.style.color = ''; }
      try {
        const res = await api('/backups/' + encodeURIComponent(name) + '/verify', 'POST', {});
        if (statusEl) {
          if (res && res.ok) {
            statusEl.textContent = `سلامت کامل ✓ — ${fa(res.usersCount || 0)} کاربر`;
            statusEl.style.color = '#059669';
          } else {
            statusEl.textContent = `خطا در سلامت فایل: ${res && res.integrity ? res.integrity : 'نامشخص'}`;
            statusEl.style.color = '#dc2626';
          }
        }
      } catch (err) {
        if (statusEl) { statusEl.textContent = (err && err.message) || 'بررسی انجام نشد'; statusEl.style.color = '#dc2626'; }
      } finally {
        btn.disabled = false;
      }
    });
    body.querySelectorAll('[data-admin-dl-backup]').forEach(btn => btn.onclick = async () => {
      try {
        const sec = await api('/security/status');
        if (!sec.reauthValid) {
          const ok = await promptAdminReauth(Boolean(sec.has2fa));
          if (!ok) return;
        }
        const a = document.createElement('a');
        a.href = base + '/backups/' + encodeURIComponent(btn.dataset.adminDlBackup);
        a.download = btn.dataset.adminDlBackup;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch (err) { error(err); }
    });
    body.querySelectorAll('[data-oauth-copy]').forEach(btn => btn.onclick = async () => {
      const val = btn.dataset.oauthCopy || '';
      const orig = btn.textContent;
      try {
        await navigator.clipboard.writeText(val);
        btn.textContent = 'کپی شد ✓';
        setTimeout(() => { btn.textContent = orig; }, 1800);
      } catch {
        btn.textContent = 'ناموفق';
        setTimeout(() => { btn.textContent = orig; }, 1800);
      }
    });
    if ($('adminOauthDiagBtn')) {
      $('adminOauthDiagBtn').onclick = async () => {
        const btn = $('adminOauthDiagBtn');
        const out = $('adminOauthDiagResult');
        btn.disabled = true;
        if (out) { out.textContent = 'در حال بررسی...'; out.style.color = ''; }
        const checks = [];
        const isHttps = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
        checks.push(isHttps ? 'بستر امن (HTTPS) ✓' : 'هشدار: باید از HTTPS استفاده شود');
        let gsiReachable = false;
        try {
          await fetch('https://accounts.google.com/gsi/client', { method: 'GET', mode: 'no-cors', cache: 'no-store' });
          gsiReachable = true;
        } catch { gsiReachable = false; }
        checks.push(gsiReachable ? 'دسترسی مرورگر به accounts.google.com ✓' : 'عدم دسترسی به accounts.google.com (اینترنت یا AdBlocker را بررسی کنید)');
        if (out) {
          out.textContent = checks.join(' · ');
          out.style.color = (isHttps && gsiReachable) ? '#059669' : '#b45309';
        }
        btn.disabled = false;
      };
    }
  }

  async function start() {
    try {
      const [configuration] = await Promise.all([api('/config'), loadPeople(true)]); config = configuration;
      $('adminLogin').hidden = true; $('academySession').hidden = false; $('sessionExit').hidden = !admin;
      $('academyTitle').textContent = admin ? 'مدیریت آکادمی' : 'خدمات آکادمی';
      $('welcome').textContent = `${config.user.full_name} · ${{ member: 'پنل شاگرد', coach: 'پنل مربی', admin: 'پنل مدیریت' }[config.role]}`;
      $('backLink').href = admin ? prefix + '/' : prefix + (config.role === 'member' ? '/panel' : '/dashboard');
      if (admin) $('backLink').textContent = 'صفحهٔ اصلی';
      $('sessionRole').textContent = { member: 'پنل شاگرد', coach: 'پنل مربی', admin: 'پنل مدیریت' }[config.role];
      $('sessionAvatar').textContent = config.user.full_name.trim().slice(0, 1);
      const today = new Date(); $('academyToday').dateTime = today.toISOString().slice(0, 10);
      $('academyToday').textContent = J ? J.formatJalali(today) : '';

      const sections = [['dashboard', 'داشبورد'], ...Object.entries(config.schema).map(([k, v]) => [k, v.label]), ['leaderboard', 'لیدربورد هر رشته']];
      if (config.role === 'coach') sections.splice(1, 0, ['people', 'اطلاعات شاگردان']);
      if (config.role === 'admin') {
        sections.splice(1, 0, ['people', 'اطلاعات شاگردان و مربیان']);
        sections.push(['tuition_admin', 'بررسی فیش‌های شهریه'], ['attendance_reports', 'گزارش‌های حضور و غیاب مربیان'], ['add_coach', 'افزودن مربی'], ['users', 'ایجاد حساب'], ['review', 'بازبینی داده‌های قدیمی'], ['audit', 'گزارش تغییرات'], ['security_log', 'گزارش امنیت'], ['security_2fa', 'امنیت و بکاپ']);
      }
      renderNavigation(sections);
      $('addRecord').onclick = () => openForm();
      const rawHash = decodeURIComponent(location.hash.slice(1));
      const initial = rawHash === 'tuition' && sections.some(([k]) => k === 'tuition_admin') ? 'tuition_admin' : rawHash;
      await show(sections.some(([k]) => k === initial) ? initial : sections[0][0]);
    } catch (err) { if (admin) { $('adminLogin').hidden = false; $('academySession').hidden = true; if (err.status !== 401) error(err); } else error(err); }
  }
  function flushAndroidCookies() {
    try {
      if (window.AndroidDojoBridge) {
        if (typeof window.AndroidDojoBridge.flushCookies === 'function') window.AndroidDojoBridge.flushCookies();
        else if (typeof window.AndroidDojoBridge.onPortalGoogleLoginComplete === 'function') window.AndroidDojoBridge.onPortalGoogleLoginComplete();
      }
    } catch (_) {}
  }
  $('loginForm').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget, btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const data = await api('/login', 'POST', Object.fromEntries(new FormData(form)));
      if (data && data.requires_2fa && data.challengeToken) {
        form.hidden = true;
        $('adminTwoFaToken').value = data.challengeToken;
        $('adminTwoFaCode').value = '';
        $('adminTwoFaForm').hidden = false;
        $('academyError').textContent = '';
        setTimeout(() => $('adminTwoFaCode').focus(), 60);
        return;
      }
      flushAndroidCookies(); form.reset(); $('academyError').textContent = ''; await start();
    } catch (err) { error(err); } finally { btn.disabled = false; }
  };
  if ($('adminTwoFaCancel')) {
    $('adminTwoFaCancel').onclick = () => {
      $('adminTwoFaToken').value = '';
      $('adminTwoFaCode').value = '';
      $('adminTwoFaForm').hidden = true;
      $('loginForm').hidden = false;
      $('academyError').textContent = '';
    };
  }
  if ($('adminTwoFaForm')) {
    $('adminTwoFaForm').onsubmit = async event => {
      event.preventDefault();
      const btn = event.currentTarget.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        await api('/login/2fa', 'POST', {
          challengeToken: $('adminTwoFaToken').value,
          code: $('adminTwoFaCode').value.trim()
        });
        flushAndroidCookies();
        $('adminTwoFaForm').hidden = true;
        $('loginForm').hidden = false;
        $('loginForm').reset();
        $('adminTwoFaForm').reset();
        $('academyError').textContent = '';
        await start();
      } catch (err) { error(err); } finally { if (btn) btn.disabled = false; }
    };
  }
  $('sessionExit').onclick = async () => { try { await api('/logout', 'POST', {}); flushAndroidCookies(); location.reload(); } catch (err) { error(err); } };
  window.addEventListener('pageshow', event => { if (event && event.persisted && admin) start(); });
  start();
})();
