/* ============================================================
   پنل مربی — باشگاه آنلاین ارسلان دوجو
   ============================================================ */
(function () {
  'use strict';

  const {
    api: rawApi, toast, modal, closeModal, confirmBox, esc, fa, STATUS, METRICS, heatClass,
    avatar, nl2br, downloadFile, PATH_PREFIX, svg, renderJalaliPicker, bindJalaliPickers, renderDualCharts
  } = UI;

  function promptCoachReauth(has2fa) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(val);
      };
      modal({
        title: 'تأیید مجدد هویت برای کار حساس',
        body: `
          <p class="small muted" style="margin-top:0">برای محافظت از اطلاعات باشگاه، رمز عبور خود را دوباره وارد کنید (تا ۱۵ دقیقه اعتبار دارد).</p>
          <form id="coachReauthForm" class="col" style="gap:10px">
            <div class="field"><label>رمز عبور فعلی مربی</label><input type="password" name="password" class="en" required autocomplete="current-password"></div>
            ${has2fa ? '<div class="field"><label>کد ۶ رقمی تأیید دومرحله‌ای یا بازیابی</label><input type="text" name="code" class="en" dir="ltr" inputmode="numeric" required placeholder="123456"></div>' : ''}
            <div id="coachReauthErr" class="small" style="color:var(--red,#e11d48)"></div>
          </form>`,
        actions: [
          { label: 'انصراف', class: 'ghost', onClick: () => done(false) },
          {
            label: 'تأیید و ادامه',
            class: 'primary',
            onClick: async () => {
              const form = document.getElementById('coachReauthForm');
              const errBox = document.getElementById('coachReauthErr');
              if (!form) return done(false);
              if (!form.password.value) { if (errBox) errBox.textContent = 'رمز عبور را وارد کنید'; return; }
              try {
                await rawApi('/api/security/confirm', {
                  method: 'POST',
                  body: {
                    password: form.password.value,
                    code: form.code ? form.code.value.trim() : undefined
                  }
                });
                toast('هویت تأیید شد ✓', 'ok');
                done(true);
              } catch (e) {
                if (errBox) errBox.textContent = e.message || 'تأیید انجام نشد';
              }
            }
          }
        ]
      });
    });
  }

  async function ensureCoachReauth() {
    const st = await rawApi('/api/security/status');
    if (st && st.reauthValid) return true;
    return promptCoachReauth(Boolean(st && st.has2fa));
  }

  async function api(path, options = {}) {
    try {
      return await rawApi(path, options);
    } catch (err) {
      if (err && err.code === 'reauth_required' && !options._reauthRetried) {
        const ok = await promptCoachReauth(Boolean(err.has2fa));
        if (ok) return rawApi(path, { ...options, _reauthRetried: true });
      }
      throw err;
    }
  }
  const J = window.Jalali;
  const isKarate = (v) => { const s = String(v || '').trim().toLowerCase(); return !!s && (s.includes('کاراته') || s.includes('karate')); };

  let CFG = null;
  let ME = null;
  let magnifyingDock = null;
  let MEMBERS = [];
  let YEARS = [];
  let EXAM_ITEMS = [];

  const state = {
    view: 'overview',
    memberQuery: '',
    memberBelt: '',
    memberDiscipline: '',
    memberActive: '',
    memberFollowup: '',
    memberPresence: '',
    progressMode: 'member',
    progressUserId: null,
    progressYear: null,
    progressMonth: null,
    newsTab: 'list'
  };

  const TITLES = {
    overview: 'داشبورد',
    members: 'شاگردان',
    care: 'حضور و غیاب',
    plans: 'تمرینات',
    progress: 'نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه',
    news: 'اطلاع‌رسانی',
    settings: 'تنظیمات'
  };

  init();

  async function init() {
    try {
      CFG = await UI.loadConfig();
      const me = await api('/api/me');
      if (!me.user) throw Object.assign(new Error('not logged in'), { status: 401 });
      ME = me.user;
      document.getElementById('meAvatar').innerHTML = avatar(ME);
    } catch (err) {
      const isAuthFailure = err && (err.status === 401 || err.status === 403 || err.message === 'not logged in');
      if (!isAuthFailure) {
        const box = document.getElementById('view-overview');
        document.getElementById('viewTitle').textContent = 'عدم اتصال موقت';
        document.getElementById('todayLabel').textContent = 'در حال بررسی ارتباط با سرور';
        if (box) {
          box.innerHTML = `
            <div class="card pad-lg center" style="text-align:center;padding:28px 20px">
              <div style="margin-bottom:8px;color:var(--gold)">${svg('bell', 32)}</div>
              <h3 style="margin-bottom:8px">اتصال به سرور برقرار نشد</h3>
              <p class="muted" style="margin-bottom:16px">ورود شما همچنان حفظ شده است. پس از برقراری اینترنت یا آماده شدن سرور، صفحه را دوباره بازخوانی کنید.</p>
              <button type="button" class="btn primary" id="coachRetryBtn">تلاش مجدد</button>
            </div>`;
          const retry = document.getElementById('coachRetryBtn');
          if (retry) retry.addEventListener('click', () => location.reload());
        }
        window.addEventListener('online', () => location.reload(), { once: true });
        return;
      }
      location.href = PATH_PREFIX + '/';
      return;
    }

    if (!state.progressMonth) state.progressMonth = CFG.jalaliMonth || 1;

    if (window.MagnifyingDock) {
      magnifyingDock = MagnifyingDock.mount(document.getElementById('magnifyingDock'), {
        active: 'overview',
        label: 'ناوبری سریع پنل',
        items: [
          { key: 'overview', label: 'داشبورد', icon: 'home' },
          { key: 'members', label: 'شاگردان', icon: 'members' },
          { key: 'plans', label: 'تمرینات', icon: 'files' },
          { key: 'progress', label: 'نتایج آزمون‌ها', icon: 'progress' },
          { key: 'settings', label: 'تنظیمات', icon: 'settings' }
        ],
        onSelect: view => switchView(view)
      });
    }

    bindNav();
    await refreshBase();
    switchView('overview');
    pollBell();
    setInterval(() => { if (!document.hidden) pollBell(); }, 45000);
    setInterval(() => { if (!document.hidden) pollPresence(); }, 12000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) { pollBell(); pollPresence(); }
    });
  }

  async function refreshBase() {
    const [m, y, itemsRes] = await Promise.all([
      api('/api/members'),
      api('/api/years'),
      api('/api/exam-items').catch(() => ({ items: [] }))
    ]);
    MEMBERS = m.members || [];
    YEARS = y.years || [];
    EXAM_ITEMS = itemsRes.items || [];
    if (!state.progressUserId && MEMBERS.length) state.progressUserId = MEMBERS[0].id;
    if (state.progressUserId && MEMBERS.length && !MEMBERS.some(x => x.id === state.progressUserId)) {
      state.progressUserId = MEMBERS[0].id;
    }
    if (!state.progressYear) state.progressYear = YEARS[0] || CFG.jalaliYear;
    const cnt = document.getElementById('cntMembers');
    cnt.textContent = fa(MEMBERS.length);
    cnt.classList.remove('hidden');

    const cntCare = document.getElementById('cntCare');
    if (cntCare) {
      const careCount = MEMBERS.filter((x) => x.active && x.needs_absence_followup).length;
      if (careCount > 0) {
        cntCare.textContent = fa(careCount);
        cntCare.classList.remove('hidden');
      } else {
        cntCare.classList.add('hidden');
      }
    }
  }

  function bindNav() {
    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    document.getElementById('logoutBtn').addEventListener('click', async () => {
      await api('/api/logout', { method: 'POST' });
      try {
        if (window.AndroidDojoBridge && typeof window.AndroidDojoBridge.flushCookies === 'function') {
          window.AndroidDojoBridge.flushCookies();
        }
      } catch (_) {}
      location.href = PATH_PREFIX + '/';
    });
    document.getElementById('quickAction').addEventListener('click', () => planForm());
    document.getElementById('bellBtn').addEventListener('click', bellBox);
  }

  async function switchView(view) {
    state.view = view;
    if (magnifyingDock) magnifyingDock.setActive(view);
    document.querySelectorAll('.nav-item[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    document.querySelectorAll('.section').forEach((s) => s.classList.toggle('active', s.id === 'view-' + view));
    document.getElementById('viewTitle').textContent = TITLES[view];
    const box = document.getElementById('view-' + view);
    box.innerHTML = loadingHTML();
    try {
      if (view === 'overview') await renderOverview(box);
      else if (view === 'members') await renderMembers(box);
      else if (view === 'care' && window.CoachCare) await window.CoachCare.render(box, { onDataChanged: refreshBase });
      else if (view === 'plans') await renderPlans(box);
      else if (view === 'progress') await renderProgress(box);
      else if (view === 'news') await renderNews(box);
      else if (view === 'settings') await renderSettings(box);
    } catch (err) {
      box.innerHTML = `<div class="card empty">${svg('shield', 28)}<span>${esc(err.message)}</span></div>`;
    }
  }

  const loadingHTML = () => '<div class="card center" style="padding:40px"><span class="loader"></span></div>';
  const emptyHTML = (text, iconName = 'plans') => `<div class="empty"><span class="big">${svg(iconName, 28)}</span>${esc(text)}</div>`;

  function presenceBadge(m, showLastSeen = false) {
    const on = !!(m && m.is_online);
    const id = m && (m.user_id || m.id);
    const title = !on && m && m.last_seen_at
      ? 'آخرین حضور: ' + J.timeAgo(m.last_seen_at)
      : (on ? 'هم‌اکنون آنلاین است' : 'آفلاین');
    return `<span class="presence-pill ${on ? 'is-online' : 'is-offline'}" ${id ? `data-presence-uid="${id}"` : ''} title="${esc(title)}"><span class="presence-dot" aria-hidden="true"></span><span class="presence-txt">${on ? 'آنلاین' : 'آفلاین'}</span></span>` +
      (showLastSeen && !on && m && m.last_seen_at ? ` <span class="tiny muted" data-presence-seen="${id}">${esc(J.timeAgo(m.last_seen_at))}</span>` : '');
  }

  async function pollPresence() {
    try {
      const p = await api('/api/members/presence');
      if (!p || !Array.isArray(p.members)) return;
      const byId = new Map(p.members.map((x) => [x.id, x]));
      MEMBERS.forEach((m) => {
        const info = byId.get(m.id);
        if (info) { m.is_online = !!info.is_online; m.last_seen_at = info.last_seen_at; }
      });
      document.querySelectorAll('[data-online-count]').forEach((el) => { el.textContent = fa(p.online_count || 0); });
      document.querySelectorAll('[data-presence-uid]').forEach((el) => {
        const info = byId.get(Number(el.dataset.presenceUid));
        if (!info) return;
        const on = !!info.is_online;
        el.classList.toggle('is-online', on);
        el.classList.toggle('is-offline', !on);
        const txt = el.querySelector('.presence-txt');
        if (txt) txt.textContent = on ? 'آنلاین' : 'آفلاین';
      });
      document.querySelectorAll('[data-presence-seen]').forEach((el) => {
        const info = byId.get(Number(el.dataset.presenceSeen));
        if (!info) return;
        el.textContent = !info.is_online && info.last_seen_at ? J.timeAgo(info.last_seen_at) : '';
      });
    } catch {}
  }

  /* ================================ داشبورد =============================== */

  async function renderOverview(box) {
    const d = await api('/api/overview');
    const discLabel = ME.discipline || ME.style ? ` · رشته ${ME.discipline || ME.style}` : '';
    document.getElementById('todayLabel').textContent =
      `${J.formatJalali(new Date())} — ${CFG.club}${discLabel} — ${fa(d.jalali.monthName)} ${fa(d.jalali.year)}`;

    const club = await api('/api/progress/club?year=' + CFG.jalaliYear);
    const chartPoints = [];
    for (let m = 1; m <= 12; m += 1) {
      const vals = club.rows.map((r) => (r.months[m] ? r.months[m].overall : null)).filter((v) => v !== null && v !== undefined);
      if (vals.length) {
        chartPoints.push({
          label: J.MONTHS[m - 1],
          value: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)
        });
      }
    }

    const alerts = (d.careAlerts || []).filter((m) => m.needs_absence_followup);
    const onlineMembers = Number(d.stats.onlineMembers || 0);

    box.innerHTML = `
      <div class="stack">
        <div class="grid-4">
          ${statTile('شاگردان فعال رشته', fa(d.stats.activeMembers), `<span data-online-count>${fa(onlineMembers)}</span> نفر آنلاین اکنون`, 'var(--red)', true)}
          ${statTile('تمرین ارسال‌شده', fa(d.stats.plans), `${fa(d.stats.done)} مورد تکمیل شده`, 'var(--gold)')}
          ${statTile('در انتظار انجام', fa(d.stats.pending), 'تمرین باز بین شاگردان', 'var(--blue)')}
          ${statTile('غیبت نیازمند پیگیری', fa(alerts.length), alerts.length ? 'غیبت متوالی ثبت‌شده' : 'حضور منظم شاگردان', alerts.length ? 'var(--red)' : 'var(--green)')}
        </div>

        <div class="card">
          <div class="card-head wrap">
            <div class="card-title"><span class="dot" style="background:var(--red);box-shadow:0 0 10px var(--red)"></span> حضور و غیاب و ارسال به مدیریت</div>
            <button type="button" class="btn sm primary" id="ovOpenAtt">ثبت و ارسال حضور و غیاب امروز</button>
          </div>
          ${alerts.length ? alerts.slice(0, 6).map((m) => `
            <div class="list-item">
              ${avatar(m, 'sm')}
              <div class="grow">
                <div class="title">${esc(m.full_name)} <span class="tiny muted">${esc(m.discipline || '')}</span></div>
                <div class="row wrap" style="gap:6px;margin-top:4px">
                  <span class="badge red">${fa(m.consecutive_absences)} غیبت متوالی</span>
                </div>
              </div>
              <button type="button" class="btn sm ghost" data-ov-remind="${m.id}">ارسال یادآوری</button>
            </div>`).join('') : '<p class="tiny muted">همه شاگردان رشته حضور منظمی دارند ✓</p>'}
        </div>

        <div class="card">
          <div class="card-head wrap">
            <div class="card-title"><span class="dot"></span> نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه (${fa(CFG.jalaliYear)})</div>
            <span class="badge dark">نمودار خطی و ستونی</span>
          </div>
          ${renderDualCharts(chartPoints, { emptyText: 'هنوز نمره ماهانه‌ای در این سال ثبت نشده است.' })}
        </div>

        <div class="split">
          <div class="stack">
            <div class="card">
              <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--green);box-shadow:0 0 10px var(--green)"></span> آخرین تمرینات تکمیل‌شده</div></div>
              ${d.doneFeed.length ? d.doneFeed.map((f) => `
                <div class="list-item">
                  ${avatar({ id: f.user_id, full_name: f.full_name, avatar_color: f.avatar_color, has_photo: f.has_photo, photo_updated_at: f.photo_updated_at }, 'sm')}
                  <div class="grow">
                    <div class="title">${esc(f.full_name)} — ${esc(f.plan_title)}</div>
                    <div class="tiny">${J.timeAgo(f.completed_at)} ${f.member_note ? '· ' + esc(f.member_note) : ''}</div>
                  </div>
                  <span class="badge green">تکمیل</span>
                </div>`).join('') : emptyHTML('هنوز تمرینی تکمیل نشده است', 'plans')}
            </div>

            <div class="card">
              <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--gold);box-shadow:0 0 10px var(--gold)"></span> خودارزیابی شاگردان</div></div>
              ${d.selfReports.length ? d.selfReports.map((r) => `
                <div class="list-item">
                  <div class="grow">
                    <div class="title">${esc(r.full_name)}</div>
                    <div class="small muted">${esc(J.MONTHS[r.month - 1])} ${fa(r.year)} — ${fa(r.sessions)} جلسه · احساس: ${esc(r.feeling || '—')}</div>
                    ${r.note ? `<div class="tiny">${esc(r.note)}</div>` : ''}
                  </div>
                </div>`).join('') : emptyHTML('خودارزیابی ثبت نشده است', 'edit')}
            </div>
          </div>

          <div class="stack">
            <div class="card">
              <div class="card-head">
                <div class="card-title"><span class="dot" style="background:var(--blue);box-shadow:0 0 10px var(--blue)"></span> تازه‌ترین شاگردان رشته</div>
                <span class="presence-pill is-online"><span class="presence-dot" aria-hidden="true"></span><span><span data-online-count>${fa(onlineMembers)}</span> آنلاین</span></span>
              </div>
              ${d.latestMembers.length ? d.latestMembers.map((m) => `
                <div class="list-item">
                  ${avatar({ id: m.id, full_name: m.full_name, avatar_color: m.avatar_color, has_photo: m.has_photo, photo_updated_at: m.photo_updated_at }, 'sm')}
                  <div class="grow">
                    <div class="row wrap" style="gap:6px"><span class="title">${esc(m.full_name)}</span>${presenceBadge(m)}</div>
                    <div class="tiny">@${esc(m.username)}${isKarate(m.discipline || m.style) && m.belt ? ` · ${esc(m.belt)}` : ''} · عضویت ${J.formatShort(m.created_at)}</div>
                  </div>
                  <button class="btn sm ghost" data-open-member="${m.id}">پروفایل</button>
                </div>`).join('') : emptyHTML('شاگردی در این رشته ثبت نشده است', 'people')}
            </div>

            <div class="card">
              <div class="card-head"><div class="card-title"><span class="dot"></span> آخرین اطلاعیه‌ها</div></div>
              ${d.announcements.length ? d.announcements.map((a) => `
                <div class="list-item">
                  <div class="grow">
                    <div class="title">${esc(a.title)}</div>
                    <div class="tiny">${esc(a.category)} · ${J.timeAgo(a.created_at)} · دیده‌شده توسط ${fa(a.read_count)} از ${fa(a.reach)}</div>
                  </div>
                </div>`).join('') : emptyHTML('اطلاعیه‌ای منتشر نشده', 'announcements')}
            </div>
          </div>
        </div>
      </div>`;

    box.querySelector('#ovOpenAtt')?.addEventListener('click', () => switchView('care'));
    box.querySelectorAll('[data-ov-remind]').forEach((b) => {
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await api(`/api/members/${b.dataset.ovRemind}/remind`, { method: 'POST', body: { kind: 'absence' } });
          toast('یادآوری غیبت برای شاگرد ارسال شد ✓', 'ok');
        } catch (err) { toast(err.message, 'warn'); b.disabled = false; }
      });
    });
    box.querySelectorAll('[data-open-member]').forEach((b) => {
      b.addEventListener('click', () => memberDetail(Number(b.dataset.openMember)));
    });
  }

  function statTile(label, value, sub, color, rawSub = false) {
    return `<div class="stat" style="--accent:${color}">
      <div class="label">${esc(label)}</div>
      <div class="value">${value}</div>
      <div class="sub">${rawSub ? sub : esc(sub)}</div>
    </div>`;
  }

  /* ================================ شاگردان =============================== */

  async function renderMembers(box) {
    const coachDisc = ME.discipline || ME.style || '';
    const showBeltUi = !coachDisc || isKarate(coachDisc);
    const belts = showBeltUi ? [...new Set(MEMBERS.filter((m) => isKarate(m.discipline || m.style)).map((m) => m.belt).filter(Boolean))] : [];

    box.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div class="row wrap" style="gap:8px">
            <div class="card-title"><span class="dot"></span> فهرست شاگردان ${coachDisc ? `(${esc(coachDisc)})` : ''} <span class="badge dark" id="memberCount"></span></div>
            <span class="presence-pill is-online"><span class="presence-dot" aria-hidden="true"></span><span><span data-online-count>${fa(MEMBERS.filter((m) => m.is_online).length)}</span> آنلاین</span></span>
          </div>
          <div class="row wrap">
            <div class="search">
              <span class="ic">⌕</span>
              <input id="memberSearch" type="text" placeholder="جستجوی نام، نام کاربری یا موبایل" value="${esc(state.memberQuery)}" style="width:210px">
            </div>
            ${showBeltUi ? `<select id="beltFilter" style="width:135px">
              <option value="">همه کمربندها</option>
              ${belts.map((b) => `<option value="${esc(b)}" ${state.memberBelt === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}
            </select>` : ''}
            <select id="presenceFilter" style="width:130px">
              <option value="">وضعیت اتصال</option>
              <option value="online" ${state.memberPresence === 'online' ? 'selected' : ''}>فقط آنلاین‌ها</option>
              <option value="offline" ${state.memberPresence === 'offline' ? 'selected' : ''}>آفلاین‌ها</option>
            </select>
            <select id="activeFilter" style="width:120px">
              <option value="">همه وضعیت‌ها</option>
              <option value="1" ${state.memberActive === '1' ? 'selected' : ''}>فقط فعال</option>
              <option value="0" ${state.memberActive === '0' ? 'selected' : ''}>غیرفعال</option>
            </select>
            <select id="followupFilter" style="width:155px">
              <option value="">همه وضعیت حضور</option>
              <option value="absence" ${state.memberFollowup === 'absence' ? 'selected' : ''}>غیبت متوالی (۲+)</option>
            </select>
            <button class="btn sm ghost" id="exportMembersCsv">خروجی اکسل (CSV)</button>
            <button class="btn primary" id="addMemberBtn">+ ثبت شاگرد جدید</button>
          </div>
        </div>
        <div id="membersTable"></div>
      </div>`;

    const draw = () => {
      const q = state.memberQuery.trim().toLowerCase();
      const rows = MEMBERS.filter((m) => {
        if (q && !m.full_name.toLowerCase().includes(q) && !m.username.includes(q) && !(m.phone || '').includes(q)) return false;
        if (state.memberBelt && m.belt !== state.memberBelt) return false;
        if (state.memberPresence === 'online' && !m.is_online) return false;
        if (state.memberPresence === 'offline' && m.is_online) return false;
        if (state.memberActive === '1' && !m.active) return false;
        if (state.memberActive === '0' && m.active) return false;
        if (state.memberFollowup === 'absence' && !m.needs_absence_followup) return false;
        return true;
      });
      document.getElementById('memberCount').textContent = fa(rows.length) + ' نفر';
      document.getElementById('membersTable').innerHTML = rows.length ? `
        <div class="table-wrap"><table class="data">
          <thead><tr>
            <th>شاگرد</th><th>${showBeltUi ? 'رشته / کمربند' : 'رشته'}</th><th>مشخصات بدنی و تماس</th>
            <th>میانگین ${fa(CFG.jalaliYear)}</th><th>وضعیت حضور</th><th>تمرین باز</th><th>عملیات</th>
          </tr></thead>
          <tbody>
            ${rows.map((m) => `<tr>
              <td>
                <div class="row" style="gap:10px">
                  ${avatar(m)}
                  <div>
                    <div class="row wrap" style="gap:6px">
                      <span class="bold">${esc(m.full_name)}</span>
                      ${presenceBadge(m)}
                    </div>
                    <div class="tiny">@${esc(m.username)} ${m.active ? '' : '<span class="badge red">غیرفعال</span>'} ${!m.is_online && m.last_seen_at ? `· <span data-presence-seen="${m.id}">آخرین بازدید ${esc(J.timeAgo(m.last_seen_at))}</span>` : `<span data-presence-seen="${m.id}"></span>`}</div>
                  </div>
                </div>
              </td>
              <td>
                <div class="row wrap" style="gap:4px">
                  ${m.discipline || m.style ? `<span class="badge blue">${esc(m.discipline || m.style)}</span>` : ''}
                  ${isKarate(m.discipline || m.style) ? `<span class="badge gold">${esc(m.belt || '—')}</span>` : ''}
                </div>
              </td>
              <td class="tiny">
                <div class="en">${esc(m.phone || '—')}</div>
                <div class="muted">${m.age ? fa(m.age) + ' سال' : '—'} · ${m.weight_kg ? fa(m.weight_kg) + ' ک‌گ' : '—'} · ${m.height_cm ? fa(m.height_cm) + ' س‌م' : '—'}</div>
              </td>
              <td>${m.avg === null ? '<span class="muted tiny">ثبت نشده</span>' : `<span class="heat ${heatClass(m.avg)}">${fa(m.avg)}</span>`}</td>
              <td>
                ${m.consecutive_absences >= 2 ? `<span class="badge red">${fa(m.consecutive_absences)} غیبت متوالی</span>` : '<span class="badge green">منظم</span>'}
              </td>
              <td>${m.pending ? `<span class="badge red">${fa(m.pending)}</span>` : '<span class="badge green">۰</span>'}</td>
              <td>
                <div class="row wrap" style="gap:6px">
                  <button class="btn sm" data-view-member="${m.id}">مشاهده کامل</button>
                  <button class="btn sm ghost" data-progress-member="${m.id}">نتایج آزمون</button>
                  <button class="btn sm danger" data-delete-member="${m.id}">حذف</button>
                </div>
              </td>
            </tr>`).join('')}
          </tbody>
        </table></div>` : emptyHTML('شاگردی با این مشخصات پیدا نشد', 'people');

      box.querySelectorAll('[data-view-member]').forEach((b) => b.addEventListener('click', () => memberDetail(Number(b.dataset.viewMember))));
      box.querySelectorAll('[data-progress-member]').forEach((b) => b.addEventListener('click', () => {
        state.progressUserId = Number(b.dataset.progressMember);
        state.progressMode = 'member';
        switchView('progress');
      }));
      box.querySelectorAll('[data-delete-member]').forEach((b) => b.addEventListener('click', () => {
        const mem = MEMBERS.find((x) => x.id === Number(b.dataset.deleteMember));
        confirmBox(`آیا شاگرد «${mem ? mem.full_name : ''}» و تمام سوابق او به‌طور کامل حذف شود؟`, async () => {
          try {
            await api('/api/members/' + b.dataset.deleteMember, { method: 'DELETE' });
            toast('عضو با موفقیت حذف شد', 'ok');
            await refreshBase();
            draw();
          } catch (err) { toast(err.message, 'warn'); }
        }, 'حذف عضو');
      }));
    };

    draw();

    let t = null;
    document.getElementById('memberSearch').addEventListener('input', (e) => {
      state.memberQuery = e.target.value;
      clearTimeout(t);
      t = setTimeout(draw, 180);
    });
    document.getElementById('beltFilter')?.addEventListener('change', (e) => { state.memberBelt = e.target.value; draw(); });
    document.getElementById('presenceFilter').addEventListener('change', (e) => { state.memberPresence = e.target.value; draw(); });
    document.getElementById('activeFilter').addEventListener('change', (e) => { state.memberActive = e.target.value; draw(); });
    document.getElementById('followupFilter').addEventListener('change', (e) => { state.memberFollowup = e.target.value; draw(); });
    document.getElementById('exportMembersCsv').addEventListener('click', async () => {
      try {
        const ok = await ensureCoachReauth();
        if (!ok) return;
        downloadFile('/api/export/members', 'members.csv');
      } catch (err) { toast(err.message, 'warn', 5000); }
    });
    document.getElementById('addMemberBtn').addEventListener('click', () => memberForm());
  }

  function memberForm(existing) {
    const isEdit = !!existing;
    const coachDisc = ME.discipline || ME.style || '';
    const initialDisc = existing ? (existing.discipline || existing.style || '') : coachDisc;
    const initialIsKarate = isKarate(initialDisc);
    modal({
      title: isEdit ? 'ویرایش شاگرد' : 'ثبت شاگرد جدید',
      wide: true,
      body: `
        <form id="memberForm" class="col" style="gap:14px">
          <div class="grid-3">
            <div class="field"><label>نام و نام خانوادگی *</label><input name="full_name" value="${esc(existing ? existing.full_name : '')}" required></div>
            <div class="field"><label>نام کاربری (انگلیسی) ${isEdit ? '' : '*'}</label>
              <input name="username" class="en" value="${esc(existing ? existing.username : '')}" ${isEdit ? 'disabled' : 'required'}></div>
            <div class="field"><label>شماره موبایل</label><input name="phone" class="en" value="${esc(existing ? existing.phone || '' : '')}" placeholder="09xxxxxxxxx"></div>
          </div>
          <div class="grid-4">
            <div class="field"><label>سن</label><input name="age" type="number" min="4" max="90" value="${existing && existing.age ? existing.age : ''}"></div>
            <div class="field"><label>قد (سانتی‌متر)</label><input name="height_cm" type="number" min="80" max="230" value="${existing && existing.height_cm ? existing.height_cm : ''}"></div>
            <div class="field"><label>وزن (کیلوگرم)</label><input name="weight_kg" type="number" step="0.1" min="15" max="250" value="${existing && existing.weight_kg ? existing.weight_kg : ''}"></div>
            <div class="field" id="memberBeltField"${initialIsKarate ? '' : ' hidden'}><label>کمربند</label>
              <select name="belt"${initialIsKarate ? '' : ' disabled'}>${(CFG.belts || ['سفید', 'زرد', 'نارنجی', 'سبز', 'آبی', 'قهوه‌ای', 'مشکی دان ۱']).map((b) => `<option ${existing && existing.belt === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
            </div>
          </div>
          <div class="grid-3">
            <div class="field"><label>جنسیت</label>
              <select name="gender"><option value="">—</option><option ${existing && existing.gender === 'مرد' ? 'selected' : ''}>مرد</option><option ${existing && existing.gender === 'زن' ? 'selected' : ''}>زن</option></select>
            </div>
            <div class="field"><label>رشته ورزشی</label>
              <select name="discipline" ${coachDisc ? 'disabled' : ''}>
                <option value="">—</option>
                ${(CFG.disciplines || ['کاراته', 'کراسفیت', 'بوکس', 'ژیمناستیک', 'موی تای']).map((d) => `<option ${(existing ? (existing.discipline || existing.style) === d : coachDisc === d) ? 'selected' : ''}>${esc(d)}</option>`).join('')}
              </select>
              ${coachDisc ? `<input type="hidden" name="discipline" value="${esc(coachDisc)}">` : ''}
            </div>
            <div class="field"><label>سابقه</label><input name="experience" value="${esc(existing ? existing.experience || '' : '')}"></div>
          </div>
          <div class="grid-2">
            <div class="field"><label>تاریخ دقیق تولد (شمسی)</label>${renderJalaliPicker('birth_date', existing ? existing.birth_date : null, { minYear: 1320 })}</div>
            <div class="field"><label for="mBloodGroup">گروه خونی</label><select id="mBloodGroup" name="blood_group" dir="ltr"><option value="">نامشخص</option>${UI.BLOOD_GROUPS.map(group => `<option ${existing && existing.blood_group === group ? 'selected' : ''}>${group}</option>`).join('')}</select></div>
          </div>
          ${isEdit ? '' : `<div class="field"><label>رمز عبور اولیه (حداقل ۸ حرف)</label><input name="password" class="en" placeholder="رمز اولیه را وارد کنید" required minlength="8"><div class="tiny">شاگرد می‌تواند بعداً از پنل خودش رمز را عوض کند.</div></div>`}
          <div class="field"><label>یادداشت مربی</label><textarea name="notes" placeholder="مثلاً: روی انعطاف بیشتر کار کند">${esc(existing ? existing.notes || '' : '')}</textarea></div>
          ${isEdit ? `<label class="check"><input type="checkbox" name="active" ${existing.active ? 'checked' : ''}> حساب کاربری فعال باشد</label>` : ''}
        </form>`,
      actions: [
        { label: 'انصراف', class: 'ghost', onClick: closeModal },
        {
          label: isEdit ? 'ذخیره تغییرات' : 'ثبت شاگرد',
          class: 'primary',
          onClick: async (overlay) => {
            const f = overlay.querySelector('#memberForm');
            const data = {};
            new FormData(f).forEach((v, k) => { data[k] = v; });
            data.active = !!f.querySelector('input[name=active]')?.checked;
            if (!isKarate(data.discipline || coachDisc)) data.belt = null;
            try {
              if (isEdit) {
                await api('/api/members/' + existing.id, { method: 'PUT', body: data });
                toast('اطلاعات شاگرد ذخیره شد', 'ok');
              } else {
                await api('/api/members', { method: 'POST', body: data });
                toast('شاگرد با موفقیت ثبت شد', 'ok');
              }
              closeModal();
              await refreshBase();
              if (state.view === 'members') switchView('members');
            } catch (err) { toast(err.message, 'warn', 5000); }
          }
        }
      ],
      onMount: (overlay) => {
        bindJalaliPickers(overlay);
        const discSel = overlay.querySelector('select[name="discipline"]');
        const beltWrap = overlay.querySelector('#memberBeltField');
        const beltSel = beltWrap?.querySelector('select[name="belt"]');
        if (discSel && beltWrap && beltSel) {
          discSel.addEventListener('change', () => {
            const show = isKarate(discSel.value);
            beltWrap.hidden = !show;
            beltSel.disabled = !show;
          });
        }
      }
    });
  }

  async function memberDetail(id) {
    modal({ title: 'در حال بارگذاری...', body: loadingHTML() });
    let d;
    try { d = await api('/api/members/' + id + '?year=' + state.progressYear); } catch (err) { closeModal(); return toast(err.message, 'warn'); }
    const m = d.member;
    const attSum = d.attendanceSummary || { present: 0, absent: 0, excused: 0 };
    const customScores = d.examItemScores || [];
    const chartPoints = [];
    for (let mo = 1; mo <= 12; mo += 1) {
      const cell = d.progress[mo];
      if (cell && cell.overall !== null && cell.overall !== undefined) {
        chartPoints.push({ label: J.MONTHS[mo - 1], value: cell.overall });
      }
    }

    modal({
      title: 'پرونده و مشخصات کامل شاگرد',
      wide: true,
      body: `
        <div class="row" style="gap:14px;margin-bottom:14px">
          ${avatar(m, 'lg')}
          <div class="grow">
            <div class="row wrap" style="gap:8px">
              <div class="bold" style="font-size:17px">${esc(m.full_name)}</div>
              ${presenceBadge(m, true)}
            </div>
            <div class="tiny">@${esc(m.username)} · عضو از ${J.formatJalali(m.created_at)}</div>
            <div class="row wrap" style="gap:6px;margin-top:6px">
              ${isKarate(m.discipline || m.style) ? `<span class="badge gold">${esc(m.belt || '—')}</span>` : ''}
              ${m.discipline || m.style ? `<span class="badge blue">${esc(m.discipline || m.style)}</span>` : ''}
              ${m.experience ? `<span class="badge">${esc(m.experience)}</span>` : ''}
              ${m.active ? '' : '<span class="badge red">غیرفعال</span>'}
            </div>
          </div>
        </div>

        <div class="card mb" style="background:var(--bg-2);margin-bottom:14px">
          <div class="grid-4">
            <div><span class="tiny muted">موبایل:</span> <b dir="ltr">${esc(m.phone || '—')}</b></div>
            <div><span class="tiny muted">سن:</span> <b>${m.age ? fa(m.age) + ' سال' : '—'}</b></div>
            <div><span class="tiny muted">قد / وزن:</span> <b>${m.height_cm ? fa(m.height_cm) : '—'} / ${m.weight_kg ? fa(m.weight_kg) : '—'}</b></div>
            <div><span class="tiny muted">تاریخ تولد:</span> <b>${esc(m.birth_date ? fa(UI.birthDateValue(m.birth_date)) : '—')}</b></div>
            <div><span class="tiny muted">جنسیت:</span> <b>${esc(m.gender || '—')}</b></div>
            <div><span class="tiny muted">گروه خونی:</span> <b dir="ltr">${esc(m.blood_group || '—')}</b></div>
            <div><span class="tiny muted">حضور / غیبت / موجه:</span> <b>${fa(attSum.present)} / ${fa(attSum.absent)} / ${fa(attSum.excused)}</b></div>
            <div><span class="tiny muted">بیمه ورزشی:</span> ${m.has_insurance ? `<span class="badge green">ثبت شده</span> <button type="button" class="btn sm ghost" id="coachViewInsuranceBtn">مشاهده</button>` : '<span class="badge dark">ثبت نشده</span>'}</div>
          </div>
          ${m.notes ? `<div class="tiny" style="margin-top:10px;border-top:1px solid var(--line);padding-top:8px"><b>یادداشت مربی:</b> ${esc(m.notes)}</div>` : ''}
          ${m.has_photo ? `<div style="margin-top:8px"><button type="button" class="btn sm ghost" id="coachViewPhotoBtn">مشاهده عکس پروفایل</button></div>` : ''}
        </div>

        <div class="grid-4" style="margin-bottom:16px">
          ${statTile('میانگین سال', d.progress && Object.keys(d.progress).length ? fa(avgOf(d.progress)) : '—', `سال ${fa(d.year)}`, 'var(--gold)')}
          ${statTile('تمرین باز', fa(d.plans.filter((p) => p.status !== 'done').length), 'در انتظار انجام', 'var(--red)')}
          ${statTile('تمرین تکمیل‌شده', fa(d.plans.filter((p) => p.status === 'done').length), 'از ابتدای عضویت', 'var(--green)')}
          ${statTile('خودارزیابی', fa(d.reports.length), 'ثبت شده توسط شاگرد', 'var(--blue)')}
        </div>

        <div class="card" style="background:var(--bg-2);margin-bottom:14px">
          <div class="card-title" style="margin-bottom:10px"><span class="dot"></span> نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه (${fa(d.year)})</div>
          ${renderDualCharts(chartPoints, { emptyText: 'نمره کل ماهانه‌ای برای نمودار ثبت نشده است.' })}
          <div class="table-wrap" style="margin-top:12px"><table class="data compact">
            <thead><tr><th>شاخص</th>${J.MONTHS.map((mn) => `<th>${esc(mn.slice(0, 4))}</th>`).join('')}</tr></thead>
            <tbody>
              ${METRICS.filter((x) => x.score).map((metric) => `<tr>
                <td>${esc(metric.label)}</td>
                ${Array.from({ length: 12 }, (_, i) => {
                  const cell = d.progress[i + 1];
                  const v = cell ? cell[metric.key] : null;
                  return `<td>${v === null || v === undefined ? '<span class="tiny">—</span>' : `<span class="heat ${metric.score ? heatClass(v) : ''}">${fa(v)}</span>`}</td>`;
                }).join('')}
              </tr>`).join('')}
            </tbody>
          </table></div>
        </div>

        ${customScores.length ? `
          <div class="card" style="background:var(--bg-2);margin-bottom:14px">
            <div class="card-title" style="margin-bottom:8px"><span class="dot" style="background:var(--gold)"></span> نمرات آیتم‌های تخصصی مربی</div>
            <div class="table-wrap"><table class="data compact">
              <thead><tr><th>آیتم آزمون</th><th>ماه</th><th>نمره</th><th>یادداشت</th></tr></thead>
              <tbody>${customScores.map((s) => `<tr><td>${esc(s.item_title)}</td><td>${esc(J.MONTHS[s.month - 1])}</td><td><b>${fa(s.score)} / ${fa(s.max_score)}</b></td><td class="tiny">${esc(s.note || '—')}</td></tr>`).join('')}</tbody>
            </table></div>
          </div>` : ''}

        <div class="card mt" style="background:var(--bg-2)">
          <div class="card-title" style="margin-bottom:10px"><span class="dot" style="background:var(--blue)"></span> تمرینات</div>
          ${d.plans.length ? d.plans.map((p) => `
            <div class="list-item">
              <div class="grow">
                <div class="title">${esc(p.title)}</div>
                <div class="tiny">${esc(p.category)} ${p.due_on ? '· مهلت ' + J.formatShort(p.due_on) : ''} ${p.member_note ? '· ' + esc(p.member_note) : ''}</div>
              </div>
              <span class="badge ${STATUS[p.status].cls}">${esc(STATUS[p.status].label)}</span>
            </div>`).join('') : emptyHTML('تمرینی برای این شاگرد ارسال نشده', 'plans')}
        </div>`,
      actions: [
        { label: 'بستن', class: 'ghost', onClick: closeModal },
        {
          label: 'حذف عضو', class: 'danger', onClick: () => {
            confirmBox(`آیا شاگرد «${m.full_name}» به‌طور کامل حذف شود؟`, async () => {
              await api('/api/members/' + m.id, { method: 'DELETE' });
              toast('عضو حذف شد', 'ok');
              closeModal();
              await refreshBase();
              if (state.view === 'members') switchView('members');
            }, 'حذف عضو');
          }
        },
        { label: 'بازنشانی رمز', class: '', onClick: () => resetPassword(m) },
        { label: 'ویرایش اطلاعات', class: 'primary', onClick: () => memberForm(m) }
      ],
      onMount: (overlay) => {
        const photoBtn = overlay.querySelector('#coachViewPhotoBtn');
        if (photoBtn) {
          photoBtn.addEventListener('click', () => {
            const src = `${PATH_PREFIX}/api/members/${m.id}/photo?v=${encodeURIComponent(m.photo_updated_at || Date.now())}`;
            modal({
              title: 'عکس پروفایل — ' + m.full_name,
              body: `<div style="text-align:center"><img src="${esc(src)}" decoding="async" alt="${esc(m.full_name)}" style="max-width:100%;max-height:70vh;border-radius:16px"></div>`,
              actions: [{ label: 'بستن', class: 'ghost', onClick: closeModal }]
            });
          });
        }
        const insBtn = overlay.querySelector('#coachViewInsuranceBtn');
        if (insBtn) {
          insBtn.addEventListener('click', async () => {
            try {
              const ins = await api('/api/members/' + m.id + '/insurance');
              if (!ins.file_data) return toast('فایل بیمه ثبت نشده است', 'warn');
              if (!/^data:(?:image\/(?:png|jpeg|jpg|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(ins.file_data)) {
                return toast('فرمت فایل بیمه معتبر نیست', 'warn');
              }
              const isPdf = ins.file_data.startsWith('data:application/pdf');
              modal({
                title: 'بیمه ورزشی — ' + m.full_name,
                wide: true,
                body: isPdf
                  ? `<div class="stack" style="gap:12px"><p class="small">فایل PDF ثبت‌شده: <b>${esc(ins.file_name || 'insurance.pdf')}</b></p><a href="${esc(ins.file_data)}" download="${esc(ins.file_name || 'insurance.pdf')}" class="btn primary">دانلود فایل PDF</a></div>`
                  : `<div style="text-align:center"><img src="${esc(ins.file_data)}" decoding="async" alt="بیمه ورزشی" style="max-width:100%;max-height:70vh;border-radius:12px"></div>`,
                actions: [{ label: 'بستن', class: 'ghost', onClick: closeModal }]
              });
            } catch (err) { toast(err.message, 'warn'); }
          });
        }
      }
    });
  }

  function avgOf(progressMap) {
    const vals = Object.values(progressMap).map((p) => p.overall).filter((v) => v !== null && v !== undefined);
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  }

  function resetPassword(m) {
    modal({
      title: 'بازنشانی رمز عبور',
      body: `<p class="muted small">رمز جدید برای <b>${esc(m.full_name)}</b>:</p>
        <div class="field"><input id="np" class="en" placeholder="رمز جدید (حداقل ۸ حرف)" required minlength="8"></div>`,
      actions: [
        { label: 'انصراف', class: 'ghost', onClick: closeModal },
        {
          label: 'ثبت رمز جدید', class: 'primary', onClick: async (o) => {
            try {
              await api(`/api/members/${m.id}/password`, { method: 'POST', body: { password: o.querySelector('#np').value } });
              toast('رمز عبور بازنشانی شد', 'ok');
              closeModal();
            } catch (err) { toast(err.message, 'warn'); }
          }
        }
      ]
    });
  }

  /* ================================ تمرینات =============================== */

  async function renderPlans(box) {
    const d = await api('/api/plans');
    box.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div class="card-title"><span class="dot"></span> تمرینات ارسال‌شده <span class="badge dark">${fa(d.plans.length)}</span></div>
          <button class="btn primary" id="newPlanBtn">+ ارسال تمرین جدید</button>
        </div>
        <div class="stack" id="plansList">
          ${d.plans.length ? d.plans.map(planCard).join('') : emptyHTML('هنوز تمرینی ارسال نشده است', 'plans')}
        </div>
      </div>`;
    document.getElementById('newPlanBtn').addEventListener('click', () => planForm());
    wirePlanCards(box);
  }

  function planCard(p) {
    const pct = p.total ? Math.round((p.done_count / p.total) * 100) : 0;
    return `<div class="card" style="background:var(--bg-2)" data-plan="${p.id}">
      <div class="row between wrap" style="gap:10px">
        <div class="grow">
          <div class="bold">${esc(p.title)}</div>
          <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">
            <span class="badge blue">${esc(p.category)}</span>
            <span class="badge ${p.difficulty === 'سنگین' ? 'red' : p.difficulty === 'سبک' ? 'green' : 'gold'}">${esc(p.difficulty)}</span>
            ${p.duration ? `<span class="badge">${esc(p.duration)}</span>` : ''}
            ${p.due_on ? `<span class="badge dark">مهلت ${J.formatShort(p.due_on)}</span>` : ''}
            <span class="badge">ارسال ${J.formatShort(p.created_at)}</span>
          </div>
        </div>
        <div class="row" style="gap:6px">
          <button class="btn sm" data-plan-detail="${p.id}">جزئیات و بازخورد</button>
          <button class="btn sm ghost" data-plan-edit="${p.id}">ویرایش</button>
          <button class="btn sm danger" data-plan-del="${p.id}">حذف</button>
        </div>
      </div>
      ${p.body ? `<div class="small muted" style="margin-top:10px;white-space:pre-line">${esc(p.body)}</div>` : ''}
      <div class="row" style="gap:10px;margin-top:12px">
        <div class="progress-bar grow"><i style="width:${pct}%"></i></div>
        <span class="tiny nowrap">${fa(p.done_count)} از ${fa(p.total)} شاگرد (${fa(pct)}٪)</span>
      </div>
    </div>`;
  }

  function wirePlanCards(box) {
    box.querySelectorAll('[data-plan-detail]').forEach((b) => b.addEventListener('click', () => planDetail(Number(b.dataset.planDetail))));
    box.querySelectorAll('[data-plan-edit]').forEach((b) => b.addEventListener('click', async () => {
      const d = await api('/api/plans/' + b.dataset.planEdit);
      planForm(d.plan);
    }));
    box.querySelectorAll('[data-plan-del]').forEach((b) => b.addEventListener('click', () => {
      confirmBox('این تمرین و وضعیت انجام شاگردان حذف شود؟', async () => {
        await api('/api/plans/' + b.dataset.planDel, { method: 'DELETE' });
        toast('تمرین حذف شد', 'ok');
        switchView('plans');
      }, 'حذف تمرین');
    }));
  }

  function planForm(existing) {
    const isEdit = !!existing;
    const selected = isEdit ? existing.assignments.map((a) => a.user_id) : [];
    const coachDisc = ME.discipline || ME.style || '';
    modal({
      title: isEdit ? 'ویرایش تمرین' : 'ارسال تمرین جدید',
      wide: true,
      body: `
        <form id="planForm" class="col" style="gap:14px">
          <div class="grid-2">
            <div class="field"><label>عنوان تمرین *</label><input name="title" value="${esc(existing ? existing.title : '')}" required placeholder="مثلاً: تمرین تکنیک‌های پا"></div>
            <div class="field"><label>مدت زمان</label><input name="duration" value="${esc(existing ? existing.duration || '' : '')}" placeholder="۶۰ دقیقه"></div>
          </div>
          <div class="grid-3">
            <div class="field"><label>رشته ورزشی</label>
              <select name="sport" ${coachDisc ? 'disabled' : ''}>
                <option value="">—</option>
                ${(CFG.disciplines || ['کاراته', 'کراسفیت', 'بوکس', 'ژیمناستیک', 'موی تای']).map((d) => `<option ${(existing ? existing.sport === d : coachDisc === d) ? 'selected' : ''}>${esc(d)}</option>`).join('')}
              </select>
              ${coachDisc ? `<input type="hidden" name="sport" value="${esc(coachDisc)}">` : ''}
            </div>
            <div class="field"><label>دسته</label>
              <select name="category">${['تمرین', 'بدنسازی', 'تکنیک', 'کاتا', 'مبارزه', 'کشش و انعطاف'].map((c) => `<option ${existing && existing.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
            </div>
            <div class="field"><label>سختی</label>
              <select name="difficulty">${['سبک', 'متوسط', 'سنگین'].map((c) => `<option ${existing && existing.difficulty === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
            </div>
          </div>
          <div class="field"><label>مهلت انجام (شمسی)</label>${renderJalaliPicker('due_on', existing ? existing.due_on : null)}</div>
          <div class="field"><label>شرح تمرین</label>
            <textarea name="body" rows="5" placeholder="حرکت‌ها، تعداد ست و تکرار...">${esc(existing ? existing.body || '' : '')}</textarea>
          </div>
          ${isEdit ? '<div class="hint">برای تغییر گیرندگان تمرین از بخش «جزئیات و بازخورد» استفاده کنید.</div>' : memberPicker(selected)}
        </form>`,
      actions: [
        { label: 'انصراف', class: 'ghost', onClick: closeModal },
        {
          label: isEdit ? 'ذخیره' : 'ارسال به شاگردان',
          class: 'primary',
          onClick: async (overlay) => {
            const f = overlay.querySelector('#planForm');
            const data = {};
            new FormData(f).forEach((v, k) => { data[k] = v; });
            if (isEdit) {
              try {
                await api('/api/plans/' + existing.id, { method: 'PUT', body: data });
                toast('تمرین ذخیره شد', 'ok');
                closeModal();
                switchView('plans');
              } catch (err) { toast(err.message, 'warn'); }
              return;
            }
            data.member_ids = pickedIds(overlay);
            data.all_members = overlay.querySelector('#pickAll').checked;
            try {
              const r = await api('/api/plans', { method: 'POST', body: data });
              toast(`تمرین برای ${fa(r.plan.total)} شاگرد ارسال شد`, 'ok');
              closeModal();
              switchView('plans');
            } catch (err) { toast(err.message, 'warn', 5000); }
          }
        }
      ],
      onMount: (overlay) => { bindJalaliPickers(overlay); wireMemberPicker(overlay); }
    });
  }

  async function planDetail(id) {
    let d;
    try { d = await api('/api/plans/' + id); } catch (err) { return toast(err.message, 'warn'); }
    const p = d.plan;
    modal({
      title: 'جزئیات تمرین',
      wide: true,
      body: `
        <div class="bold" style="font-size:17px">${esc(p.title)}</div>
        <div class="row" style="gap:6px;margin:6px 0 12px">
          <span class="badge blue">${esc(p.category)}</span><span class="badge">${esc(p.difficulty)}</span>
          <span class="badge dark">${fa(p.done_count)} از ${fa(p.total)} تکمیل</span>
        </div>
        ${p.body ? `<div class="card small muted" style="background:var(--bg-2);white-space:pre-line;margin-bottom:14px">${esc(p.body)}</div>` : ''}
        <div class="table-wrap"><table class="data compact">
          <thead><tr><th>شاگرد</th><th>وضعیت</th><th>یادداشت شاگرد</th><th>بازخورد مربی</th></tr></thead>
          <tbody>
            ${p.assignments.map((a) => `<tr>
              <td><div class="row" style="gap:8px">${avatar({ full_name: a.full_name, avatar_color: a.avatar_color }, 'sm')}<span>${esc(a.full_name)}</span></div></td>
              <td>
                <select data-status="${a.id}" style="width:130px">
                  ${Object.keys(STATUS).map((k) => `<option value="${k}" ${a.status === k ? 'selected' : ''}>${esc(STATUS[k].label)}</option>`).join('')}
                </select>
              </td>
              <td class="tiny">${esc(a.member_note || '—')}${a.completed_at ? `<div class="tiny">${J.timeAgo(a.completed_at)}</div>` : ''}</td>
              <td>
                <div class="row" style="gap:6px">
                  <input data-note="${a.id}" value="${esc(a.coach_note || '')}" placeholder="بازخورد..." style="min-width:150px">
                  <button class="btn sm" data-send-note="${a.id}">ارسال</button>
                </div>
              </td>
            </tr>`).join('')}
          </tbody>
        </table></div>

        <div class="card mt" style="background:var(--bg-2)">
          <div class="card-title" style="margin-bottom:8px">افزودن شاگرد به این تمرین</div>
          ${memberPicker([])}
          <button class="btn primary mt-s" id="assignMore">ارسال به انتخاب‌شده‌ها</button>
        </div>`,
      actions: [{ label: 'بستن', class: 'ghost', onClick: closeModal }]
    });
    wireMemberPicker();

    const overlay = document.querySelector('.overlay');
    overlay.querySelectorAll('[data-status]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        try {
          await api('/api/assignments/' + sel.dataset.status, { method: 'PUT', body: { status: sel.value } });
          toast('وضعیت ذخیره شد', 'ok', 1800);
        } catch (err) { toast(err.message, 'warn'); }
      });
    });
    overlay.querySelectorAll('[data-send-note]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id2 = b.dataset.sendNote;
        const note = overlay.querySelector(`[data-note="${id2}"]`).value;
        try {
          await api('/api/assignments/' + id2, { method: 'PUT', body: { coach_note: note } });
          toast('بازخورد برای شاگرد ارسال شد', 'ok');
        } catch (err) { toast(err.message, 'warn'); }
      });
    });
    overlay.querySelector('#assignMore').addEventListener('click', async () => {
      const ids = pickedIds(overlay);
      if (!ids.length) return toast('شاگردی انتخاب نشده', 'warn');
      try {
        await api(`/api/plans/${p.id}/assign`, { method: 'POST', body: { member_ids: ids } });
        toast('تمرین برای شاگردان انتخابی ارسال شد', 'ok');
        planDetail(p.id);
      } catch (err) { toast(err.message, 'warn'); }
    });
  }

  function memberPicker(selected) {
    return `<div class="field">
      <label>گیرندگان</label>
      <label class="check"><input type="checkbox" id="pickAll"> ارسال به همه شاگردان فعال</label>
      <input type="text" id="pickSearch" placeholder="جستجوی شاگرد..." style="margin:6px 0">
      <div class="chip-row" id="pickList" style="max-height:190px;overflow:auto;border:1px solid var(--line);border-radius:12px;padding:8px;background:var(--bg-2)">
        ${MEMBERS.map((m) => `<label class="check" data-pick="${esc(m.full_name.toLowerCase())}" style="width:100%">
          <input type="checkbox" class="pick" value="${m.id}" ${selected.includes(m.id) ? 'checked' : ''}>
          <span>${esc(m.full_name)}</span>
          ${isKarate(m.discipline || m.style) && m.belt ? `<span class="badge" style="margin-inline-start:auto">${esc(m.belt)}</span>` : (m.discipline || m.style ? `<span class="badge" style="margin-inline-start:auto">${esc(m.discipline || m.style)}</span>` : '')}
        </label>`).join('')}
      </div>
    </div>`;
  }

  function wireMemberPicker(scope) {
    const overlay = scope || document.querySelector('.overlay') || document;
    const all = overlay.querySelector('#pickAll');
    const boxes = () => [...overlay.querySelectorAll('.pick')];
    if (all) all.addEventListener('change', () => boxes().forEach((b) => { b.checked = all.checked; }));
    const search = overlay.querySelector('#pickSearch');
    if (search) {
      search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase();
        overlay.querySelectorAll('[data-pick]').forEach((l) => {
          l.style.display = !q || l.dataset.pick.includes(q) ? '' : 'none';
        });
      });
    }
  }

  function pickedIds(scope) {
    const root = scope || document;
    return [...root.querySelectorAll('.pick:checked')].map((b) => Number(b.value));
  }

  /* ============================= جدول پیشرفت و آیتم‌های آزمون ============================= */

  async function renderProgress(box) {
    const years = YEARS.length ? YEARS : [CFG.jalaliYear];
    box.innerHTML = `
      <div class="stack" style="gap:16px">
        <div class="card">
          <div class="card-head wrap">
            <div class="card-title"><span class="dot"></span> نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه</div>
            <div class="row wrap" style="gap:8px">
              <div class="chip-row">
                <button class="chip ${state.progressMode === 'member' ? 'active' : ''}" data-mode="member">جدول یک شاگرد (ماهانه)</button>
                <button class="chip ${state.progressMode === 'club' ? 'active' : ''}" data-mode="club">نمای کلی باشگاه (سالانه)</button>
              </div>
              <select id="yearSel" style="width:120px">${years.map((y) => `<option value="${y}" ${y === state.progressYear ? 'selected' : ''}>سال ${fa(y)}</option>`).join('')}</select>
              <button class="btn sm" id="exportCsv">خروجی سالانه (CSV)</button>
              <button class="btn sm ghost" id="exportFullCsv">خروجی کامل شاخص‌ها (CSV)</button>
            </div>
          </div>
          <div id="progressBody">${loadingHTML()}</div>
        </div>

        <div class="card" id="examItemsManagerCard"></div>
      </div>`;

    box.querySelectorAll('[data-mode]').forEach((c) => c.addEventListener('click', () => {
      state.progressMode = c.dataset.mode;
      renderProgress(box);
    }));
    document.getElementById('yearSel').addEventListener('change', (e) => {
      state.progressYear = Number(e.target.value);
      renderProgress(box);
    });
    document.getElementById('exportCsv').addEventListener('click', () => {
      downloadFile('/api/export/progress?year=' + state.progressYear, `progress-${state.progressYear}.csv`);
    });
    document.getElementById('exportFullCsv').addEventListener('click', () => {
      downloadFile('/api/export/progress?detail=full&year=' + state.progressYear, `progress-full-${state.progressYear}.csv`);
    });

    await Promise.all([
      state.progressMode === 'club'
        ? renderClubMatrix(document.getElementById('progressBody'))
        : renderMemberGrid(document.getElementById('progressBody')),
      renderExamItemsManager(document.getElementById('examItemsManagerCard'))
    ]);
  }

  async function renderExamItemsManager(container) {
    const res = await api('/api/exam-items');
    EXAM_ITEMS = res.items || [];
    container.innerHTML = `
      <div class="card-head wrap">
        <div class="card-title"><span class="dot" style="background:var(--gold)"></span> مدیریت آیتم‌های آزمون من</div>
        <div class="row wrap" style="gap:8px">
          <button type="button" class="btn sm ghost" id="resetDefaultExamItemsBtn">بازگردانی آیتم‌های پیش‌فرض (استقامت، قدرت، تکنیک، انضباط، انعطاف)</button>
        </div>
      </div>
      <p class="tiny muted" style="margin-bottom:10px">آیتم‌های زیر مخصوص رشته شما هستند؛ می‌توانید آیتم جدید اضافه کنید یا آن‌ها را ویرایش و حذف نمایید.</p>
      <form id="addExamItemForm" class="row wrap" style="gap:8px;margin-bottom:14px">
        <input type="text" name="title" required maxlength="80" placeholder="نام آیتم جدید (مثلاً سرعت یا کاتا)..." style="flex:1;min-width:180px">
        <input type="number" name="max_score" min="1" max="1000" value="100" style="width:110px" title="حداکثر نمره">
        <button type="submit" class="btn sm primary">+ افزودن آیتم</button>
      </form>
      <div class="row wrap" style="gap:8px">
        ${EXAM_ITEMS.length ? EXAM_ITEMS.map((item) => `
          <div class="badge dark" style="padding:8px 12px;display:inline-flex;align-items:center;gap:8px">
            <b>${esc(item.title)}</b> <span class="tiny">(از ${fa(item.max_score)})</span>
            <button type="button" class="btn sm ghost" data-edit-item="${item.id}" style="min-height:26px;padding:2px 8px">ویرایش</button>
            <button type="button" class="btn sm danger" data-del-item="${item.id}" style="min-height:26px;padding:2px 8px">✕</button>
          </div>`).join('') : '<span class="tiny muted">آیتمی ثبت نشده است.</span>'}
      </div>`;

    container.querySelector('#addExamItemForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/api/exam-items', {
          method: 'POST',
          body: { title: fd.get('title'), max_score: Number(fd.get('max_score') || 100) }
        });
        toast('آیتم آزمون اضافه شد ✓', 'ok');
        await renderExamItemsManager(container);
        if (state.progressMode === 'member') await renderMemberGrid(document.getElementById('progressBody'));
      } catch (err) { toast(err.message, 'warn'); }
    });

    container.querySelector('#resetDefaultExamItemsBtn').addEventListener('click', async () => {
      await api('/api/exam-items/reset-defaults', { method: 'POST', body: {} });
      toast('۵ آیتم اصلی آزمون آمادگی جسمانی بازگردانی شد ✓', 'ok');
      await renderExamItemsManager(container);
      if (state.progressMode === 'member') await renderMemberGrid(document.getElementById('progressBody'));
    });

    container.querySelectorAll('[data-edit-item]').forEach((btn) => btn.addEventListener('click', () => {
      const item = EXAM_ITEMS.find((x) => x.id === Number(btn.dataset.editItem));
      if (!item) return;
      modal({
        title: 'ویرایش آیتم آزمون',
        body: `<form id="editItemForm" class="col" style="gap:10px">
          <div class="field"><label>عنوان آیتم *</label><input name="title" value="${esc(item.title)}" required></div>
          <div class="field"><label>سقف نمره</label><input name="max_score" type="number" min="1" max="1000" value="${item.max_score}"></div>
        </form>`,
        actions: [
          { label: 'انصراف', class: 'ghost', onClick: closeModal },
          {
            label: 'ذخیره', class: 'primary', onClick: async (ov) => {
              const f = ov.querySelector('#editItemForm');
              await api('/api/exam-items/' + item.id, { method: 'PUT', body: { title: f.title.value, max_score: Number(f.max_score.value || 100) } });
              closeModal();
              toast('آیتم به‌روزرسانی شد', 'ok');
              await renderExamItemsManager(container);
              if (state.progressMode === 'member') await renderMemberGrid(document.getElementById('progressBody'));
            }
          }
        ]
      });
    }));

    container.querySelectorAll('[data-del-item]').forEach((btn) => btn.addEventListener('click', () => {
      confirmBox('این آیتم آزمون حذف شود؟', async () => {
        await api('/api/exam-items/' + btn.dataset.delItem, { method: 'DELETE' });
        toast('آیتم حذف شد', 'ok');
        await renderExamItemsManager(container);
        if (state.progressMode === 'member') await renderMemberGrid(document.getElementById('progressBody'));
      }, 'حذف آیتم');
    }));
  }

  async function renderMemberGrid(target) {
    if (!MEMBERS.length) {
      target.innerHTML = emptyHTML('شاگردی در رشته شما ثبت نشده است', 'people');
      return;
    }
    const picker = `
      <div class="row wrap" style="gap:10px;margin-bottom:14px">
        <select id="memberSel" style="min-width:min(230px, 100%);max-width:100%">
          ${MEMBERS.map((m) => `<option value="${m.id}" ${m.id === state.progressUserId ? 'selected' : ''}>${esc(m.full_name)}${isKarate(m.discipline || m.style) && m.belt ? ' — ' + esc(m.belt) : ((m.discipline || m.style) ? ' — ' + esc(m.discipline || m.style) : '')}</option>`).join('')}
        </select>
        <select id="monthCustomSel" style="width:130px">
          ${J.MONTHS.map((mn, idx) => `<option value="${idx + 1}" ${state.progressMonth === (idx + 1) ? 'selected' : ''}>${esc(mn)}</option>`).join('')}
        </select>
        <span class="tiny">روی سرستون هر ماه کلیک کنید تا یادداشت را ثبت کنید؛ تغییر اعداد بلافاصله ذخیره می‌شود.</span>
      </div>`;
    target.innerHTML = picker + loadingHTML();
    document.getElementById('memberSel').addEventListener('change', (e) => {
      state.progressUserId = Number(e.target.value);
      renderMemberGrid(target);
    });
    document.getElementById('monthCustomSel').addEventListener('change', (e) => {
      state.progressMonth = Number(e.target.value);
      renderMemberGrid(target);
    });

    const d = await api(`/api/progress?user_id=${state.progressUserId}&year=${state.progressYear}`);
    const p = d.progress || {};
    const customItems = d.examItems || EXAM_ITEMS;
    const customScores = d.examItemScores || [];
    const monthScoresMap = new Map(customScores.filter((s) => s.month === state.progressMonth).map((s) => [s.item_id, s]));

    const chartPoints = [];
    for (let mo = 1; mo <= 12; mo += 1) {
      if (p[mo] && p[mo].overall !== null && p[mo].overall !== undefined) {
        chartPoints.push({ label: J.MONTHS[mo - 1], value: p[mo].overall });
      }
    }

    const chartsHtml = `
      <div style="margin-bottom:16px">
        ${renderDualCharts(chartPoints, { emptyText: 'هنوز نمره کل ماهانه‌ای برای ترسیم نمودار این شاگرد ثبت نشده است.' })}
      </div>`;

    const grid = `
      <div class="table-wrap"><table class="data compact" id="progressGrid">
        <thead><tr>
          <th style="min-width:120px">شاخص / ماه</th>
          ${J.MONTHS.map((mn, i) => `<th style="cursor:pointer;min-width:64px" data-month="${i + 1}">${esc(mn)}</th>`).join('')}
        </tr></thead>
        <tbody>
          ${METRICS.filter((x) => !x.score || x.key !== 'overall').map((metric) => `<tr>
            <td class="bold">${esc(metric.label)} <span class="tiny">${esc(metric.unit)}</span></td>
            ${Array.from({ length: 12 }, (_, i) => {
              const cell = p[i + 1];
              const v = cell ? cell[metric.key] : null;
              return `<td><input type="number" data-m="${i + 1}" data-k="${metric.key}" value="${v === null || v === undefined ? '' : v}"
                min="0" max="${metric.max}" step="${metric.key === 'weight_kg' ? '0.1' : '1'}"
                style="width:62px;text-align:center"></td>`;
            }).join('')}
          </tr>`).join('')}
          <tr>
            <td class="bold">نمره کل <span class="tiny">خودکار</span></td>
            ${Array.from({ length: 12 }, (_, i) => {
              const cell = p[i + 1];
              const v = cell ? cell.overall : null;
              return `<td class="center"><span class="heat ${heatClass(v)}" style="min-width:44px;display:block">${v === null || v === undefined ? '—' : fa(v)}</span></td>`;
            }).join('')}
          </tr>
          <tr>
            <td class="bold">یادداشت مربی</td>
            ${Array.from({ length: 12 }, (_, i) => {
              const cell = p[i + 1];
              return `<td class="tiny">${cell && cell.note ? esc(cell.note.slice(0, 26)) + (cell.note.length > 26 ? '…' : '') : '<span style="color:#4d4d60">—</span>'}</td>`;
            }).join('')}
          </tr>
        </tbody>
      </table></div>`;

    const customScoringHtml = customItems.length ? `
      <div class="card mt" style="background:var(--bg-2)">
        <div class="card-head wrap">
          <div class="card-title"><span class="dot" style="background:var(--gold)"></span> نمره‌دهی آیتم‌های آزمون (${esc(J.MONTHS[state.progressMonth - 1])} ${fa(state.progressYear)})</div>
          <button type="button" class="btn sm primary" id="saveCustomScoresBtn">ذخیره نمرات آیتم‌ها</button>
        </div>
        <div class="grid-3">
          ${customItems.map((it) => {
            const sc = monthScoresMap.get(it.id);
            return `<div class="field">
              <label>${esc(it.title)} <span class="tiny">(از ${fa(it.max_score)})</span></label>
              <input type="number" class="custom-item-score" data-item-id="${it.id}" min="0" max="${it.max_score}" step="0.5" value="${sc ? sc.score : ''}" placeholder="نمره...">
            </div>`;
          }).join('')}
        </div>
      </div>` : '';

    const reportsHTML = d.selfReports.length ? `
      <div class="card mt" style="background:var(--bg-2)">
        <div class="card-title" style="margin-bottom:8px"><span class="dot" style="background:var(--gold)"></span> خودارزیابی شاگرد در این سال</div>
        ${d.selfReports.map((r) => `<div class="list-item"><div class="grow">
          <div class="title">${esc(J.MONTHS[r.month - 1])} — ${fa(r.sessions)} جلسه تمرین</div>
          <div class="tiny">${esc(r.feeling || '')} ${r.note ? '· ' + esc(r.note) : ''}</div>
        </div></div>`).join('')}
      </div>` : '';

    target.innerHTML = picker + chartsHtml + grid + customScoringHtml + reportsHTML;

    document.getElementById('memberSel').addEventListener('change', (e) => {
      state.progressUserId = Number(e.target.value);
      renderMemberGrid(target);
    });
    document.getElementById('monthCustomSel').addEventListener('change', (e) => {
      state.progressMonth = Number(e.target.value);
      renderMemberGrid(target);
    });

    target.querySelector('#saveCustomScoresBtn')?.addEventListener('click', async () => {
      const entries = [];
      target.querySelectorAll('.custom-item-score').forEach((inp) => {
        if (inp.value === '') return;
        entries.push({ item_id: Number(inp.dataset.itemId), score: Number(inp.value) });
      });
      if (!entries.length) return toast('حداقل یک نمره وارد کنید', 'warn');
      try {
        await api('/api/exam-item-scores', {
          method: 'PUT',
          body: { user_id: state.progressUserId, year: state.progressYear, month: state.progressMonth, entries }
        });
        toast('نمرات آیتم‌های آزمون ذخیره شد ✓', 'ok');
      } catch (err) { toast(err.message, 'warn'); }
    });

    target.querySelectorAll('#progressGrid [data-month]').forEach((th) => {
      th.addEventListener('click', () => monthEditor(state.progressUserId, state.progressYear, Number(th.dataset.month)));
    });

    let saveTimer = null;
    target.querySelectorAll('#progressGrid input').forEach((inp) => {
      inp.addEventListener('change', () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => saveMonthFromGrid(target, Number(inp.dataset.m)), 260);
      });
    });
  }

  function readGridMonth(target, month) {
    const data = { user_id: state.progressUserId, year: state.progressYear, month };
    target.querySelectorAll(`#progressGrid input[data-m="${month}"]`).forEach((inp) => {
      data[inp.dataset.k] = inp.value === '' ? null : Number(inp.value);
    });
    return data;
  }

  async function saveMonthFromGrid(target, month) {
    try {
      const r = await api('/api/progress', { method: 'PUT', body: readGridMonth(target, month) });
      const cell = target.querySelector(`#progressGrid tr:nth-last-child(2) td:nth-child(${month + 1}) .heat`);
      if (cell) {
        cell.textContent = r.progress.overall === null ? '—' : fa(r.progress.overall);
        cell.className = 'heat ' + heatClass(r.progress.overall);
      }
      toast(`${J.MONTHS[month - 1]} ذخیره شد`, 'ok', 1600);
    } catch (err) { toast(err.message, 'warn'); }
  }

  async function monthEditor(userId, year, month) {
    const member = MEMBERS.find((m) => m.id === userId) || { full_name: 'شاگرد' };
    const d = await api(`/api/progress?user_id=${userId}&year=${year}`);
    const cell = d.progress[month] || {};
    const self = (d.selfReports || []).find((r) => r.month === month);

    modal({
      title: `${member.full_name} — ${J.MONTHS[month - 1]} ${fa(year)}`,
      body: `
        ${self ? `<div class="hint" style="margin-bottom:12px">خودارزیابی شاگرد: ${fa(self.sessions)} جلسه — ${esc(self.feeling || '')}${self.note ? '<br>' + esc(self.note) : ''}</div>` : ''}
        <form id="monthForm" class="col" style="gap:12px">
          <div class="grid-3">
            ${METRICS.filter((x) => x.key !== 'overall').map((metric) => `
              <div class="field"><label>${esc(metric.label)} <span class="tiny">(${esc(metric.unit)})</span></label>
                <input name="${metric.key}" type="number" step="${metric.key === 'weight_kg' ? '0.1' : '1'}" min="0" max="${metric.max}"
                  value="${cell[metric.key] === null || cell[metric.key] === undefined ? '' : cell[metric.key]}">
              </div>`).join('')}
          </div>
          <div class="field"><label>نمره کل (اختیاری — اگر خالی باشد خودکار محاسبه می‌شود)</label>
            <input name="overall" type="number" min="0" max="100" value="${cell.overall === null || cell.overall === undefined ? '' : cell.overall}">
          </div>
          <div class="field"><label>یادداشت مربی</label>
            <textarea name="note" rows="3" placeholder="نکته‌ای درباره پیشرفت این ماه...">${esc(cell.note || '')}</textarea>
          </div>
        </form>`,
      actions: [
        ...(!cell.id ? [] : [{
          label: 'حذف این ماه', class: 'danger', onClick: async () => {
            if (!cell.id) return;
            await api('/api/progress/' + cell.id, { method: 'DELETE' });
            toast('رکورد حذف شد', 'ok');
            closeModal();
            renderProgress(document.getElementById('view-progress'));
          }
        }]),
        { label: 'بستن', class: 'ghost', onClick: closeModal },
        {
          label: 'ذخیره', class: 'primary', onClick: async (overlay) => {
            const f = overlay.querySelector('#monthForm');
            const data = { user_id: userId, year, month };
            new FormData(f).forEach((v, k) => { data[k] = v; });
            try {
              await api('/api/progress', { method: 'PUT', body: data });
              toast('ذخیره شد و برای شاگرد اطلاع‌رسانی شد', 'ok');
              closeModal();
              renderProgress(document.getElementById('view-progress'));
            } catch (err) { toast(err.message, 'warn'); }
          }
        }
      ]
    });
  }

  async function renderClubMatrix(target) {
    const d = await api('/api/progress/club?year=' + state.progressYear);
    const rows = d.rows;
    if (!rows.length) { target.innerHTML = emptyHTML('شاگردی ثبت نشده است', 'people'); return; }

    const monthAvg = [];
    const chartPoints = [];
    for (let m = 1; m <= 12; m += 1) {
      const vals = rows.map((r) => (r.months[m] ? r.months[m].overall : null)).filter((v) => v !== null && v !== undefined);
      const val = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
      monthAvg.push(val);
      if (val !== null) chartPoints.push({ label: J.MONTHS[m - 1], value: val });
    }

    const coachDisc = ME.discipline || ME.style || '';
    const showBeltCol = !coachDisc || isKarate(coachDisc);
    target.innerHTML = `
      <div style="margin-bottom:16px">
        ${renderDualCharts(chartPoints, { emptyText: 'داده‌ای برای رسم نمودارهای سالانه ثبت نشده است.' })}
      </div>
      <div class="table-wrap"><table class="data compact">
        <thead><tr>
          <th style="min-width:170px">شاگرد</th>${showBeltCol ? '<th>کمربند</th>' : ''}
          ${J.MONTHS.map((mn) => `<th style="min-width:58px">${esc(mn.slice(0, 4))}</th>`).join('')}
          <th>میانگین</th>
        </tr></thead>
        <tbody>
          ${rows.map((r) => `<tr>
            <td><div class="row" style="gap:8px">${avatar(r.member, 'sm')}<span>${esc(r.member.full_name)}</span></div></td>
            ${showBeltCol ? `<td class="tiny">${isKarate(r.member.discipline || r.member.style) ? esc(r.member.belt || '—') : '—'}</td>` : ''}
            ${Array.from({ length: 12 }, (_, i) => {
              const c = r.months[i + 1];
              const v = c ? c.overall : null;
              return `<td><span class="heat ${heatClass(v)}" style="display:block;cursor:pointer" data-cell="${r.member.id}" data-cell-month="${i + 1}">${v === null || v === undefined ? '—' : fa(v)}</span></td>`;
            }).join('')}
            <td><span class="heat ${heatClass(r.avg)}">${r.avg === null ? '—' : fa(r.avg)}</span></td>
          </tr>`).join('')}
          <tr style="background:var(--panel)">
            <td class="bold">میانگین رشته</td>${showBeltCol ? '<td></td>' : ''}
            ${monthAvg.map((v) => `<td><span class="heat ${heatClass(v)}">${v === null ? '—' : fa(v)}</span></td>`).join('')}
            <td></td>
          </tr>
        </tbody>
      </table></div>
      <p class="tiny" style="margin-top:10px">روی هر خانه کلیک کنید تا نمره آن ماه را ثبت یا ویرایش کنید.</p>`;

    target.querySelectorAll('[data-cell]').forEach((c) => {
      c.addEventListener('click', () => {
        state.progressUserId = Number(c.dataset.cell);
        monthEditor(Number(c.dataset.cell), state.progressYear, Number(c.dataset.cellMonth));
      });
    });
  }

  /* ============================== اطلاع‌رسانی ============================= */

  async function renderNews(box) {
    box.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div class="card-title"><span class="dot"></span> اطلاع‌رسانی باشگاه</div>
          <div class="chip-row">
            <button class="chip ${state.newsTab === 'list' ? 'active' : ''}" data-tab="list">اطلاعیه‌ها</button>
            <button class="chip ${state.newsTab === 'compose' ? 'active' : ''}" data-tab="compose">انتشار اطلاعیه</button>
            <button class="chip ${state.newsTab === 'message' ? 'active' : ''}" data-tab="message">پیام مستقیم</button>
            <button class="chip ${state.newsTab === 'inbox' ? 'active' : ''}" data-tab="inbox">رویدادهای دریافتی</button>
          </div>
        </div>
        <div id="newsBody">${loadingHTML()}</div>
      </div>`;
    box.querySelectorAll('[data-tab]').forEach((c) => c.addEventListener('click', () => {
      state.newsTab = c.dataset.tab;
      renderNews(box);
    }));

    const target = document.getElementById('newsBody');
    if (state.newsTab === 'list') await renderAnnouncementList(target);
    else if (state.newsTab === 'compose') renderCompose(target);
    else if (state.newsTab === 'message') renderDirectMessage(target);
    else await renderInbox(target);
  }

  async function renderAnnouncementList(target) {
    const d = await api('/api/announcements');
    target.innerHTML = d.announcements.length ? d.announcements.map((a) => `
      <div class="card" style="background:var(--bg-2);margin-bottom:12px">
        <div class="row between wrap" style="gap:10px">
          <div class="grow">
            <div class="bold">${a.pinned ? '<span class="badge gold">سنجاق</span> ' : ''}${esc(a.title)}</div>
            <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">
              <span class="badge blue">${esc(a.category)}</span>
              <span class="badge dark">${J.formatJalali(a.created_at, true)}</span>
              <span class="badge ${a.read_count ? 'green' : ''}">دیده‌شده: ${fa(a.read_count)} از ${fa(a.reach)}</span>
              <span class="badge">${a.target_all ? 'همه شاگردان' : fa(a.targets.length) + ' نفر'}</span>
            </div>
          </div>
          <div class="row" style="gap:6px">
            <button class="btn sm ghost" data-ann-edit="${a.id}">ویرایش</button>
            <button class="btn sm ${a.pinned ? '' : 'gold'}" data-ann-pin="${a.id}">${a.pinned ? 'برداشتن سنجاق' : 'سنجاق کردن'}</button>
            <button class="btn sm danger" data-ann-del="${a.id}">حذف</button>
          </div>
        </div>
        <div class="small muted" style="margin-top:10px;white-space:pre-line">${esc(a.body)}</div>
      </div>`).join('') : emptyHTML('اطلاعیه‌ای منتشر نشده است', 'announcements');

    target.querySelectorAll('[data-ann-del]').forEach((b) => b.addEventListener('click', () => {
      confirmBox('این اطلاعیه حذف شود؟', async () => {
        await api('/api/announcements/' + b.dataset.annDel, { method: 'DELETE' });
        toast('حذف شد', 'ok');
        renderNews(document.getElementById('view-news'));
      }, 'حذف اطلاعیه');
    }));
    target.querySelectorAll('[data-ann-pin]').forEach((b) => b.addEventListener('click', async () => {
      const a = d.announcements.find((x) => String(x.id) === b.dataset.annPin);
      await api('/api/announcements/' + a.id, { method: 'PUT', body: { pinned: a.pinned ? 0 : 1 } });
      toast('انجام شد', 'ok', 1500);
      renderNews(document.getElementById('view-news'));
    }));
    target.querySelectorAll('[data-ann-edit]').forEach((b) => b.addEventListener('click', () => {
      const a = d.announcements.find((x) => String(x.id) === b.dataset.annEdit);
      renderCompose(document.getElementById('newsBody'), a);
      document.querySelectorAll('[data-tab]').forEach((c) => c.classList.toggle('active', c.dataset.tab === 'compose'));
      state.newsTab = 'compose';
    }));
  }

  function renderCompose(target, existing) {
    const isEdit = !!existing;
    target.innerHTML = `
      <form id="annForm" class="col" style="gap:13px">
        <div class="grid-2">
          <div class="field"><label>عنوان *</label><input name="title" value="${esc(existing ? existing.title : '')}" required placeholder="مثلاً: آزمون ارتقای کمربند"></div>
          <div class="field"><label>دسته</label>
            <select name="category">${['عمومی', 'کلاس‌ها', 'آزمون', 'رویداد', 'تغییر برنامه', 'تبریک'].map((c) => `<option ${existing && existing.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
          </div>
        </div>
        <div class="field"><label>متن اطلاعیه *</label>
          <textarea name="body" rows="6" required placeholder="جزئیات، زمان و مکان...">${esc(existing ? existing.body || '' : '')}</textarea>
        </div>
        <label class="check"><input type="checkbox" name="pinned" ${existing && existing.pinned ? 'checked' : ''}> سنجاق کردن در بالای پنل شاگردان</label>
        ${isEdit && existing.target_all ? '<div class="hint">این اطلاعیه برای همه شاگردان است.</div>' : memberPicker(existing ? existing.targets : [])}
        <div><button class="btn primary" type="submit">${isEdit ? 'ذخیره تغییرات' : 'انتشار اطلاعیه'}</button></div>
      </form>`;

    wireMemberPicker(target);
    target.querySelector('#annForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = {};
      new FormData(e.target).forEach((v, k) => { data[k] = v; });
      data.pinned = e.target.querySelector('[name=pinned]').checked ? 1 : 0;
      const allBox = e.target.querySelector('#pickAll');
      data.member_ids = pickedIds(e.target);
      if (allBox && allBox.checked) { data.all_members = true; data.member_ids = []; }
      try {
        if (isEdit) {
          await api('/api/announcements/' + existing.id, { method: 'PUT', body: data });
          toast('اطلاعیه ذخیره شد', 'ok');
        } else {
          const r = await api('/api/announcements', { method: 'POST', body: data });
          toast(`اطلاعیه برای ${fa(r.announcement.reach)} شاگرد منتشر شد`, 'ok');
        }
        state.newsTab = 'list';
        renderNews(document.getElementById('view-news'));
      } catch (err) { toast(err.message, 'warn', 5000); }
    });
  }

  function renderDirectMessage(target) {
    target.innerHTML = `
      <form id="msgForm" class="col" style="gap:13px">
        <div class="hint">پیام مستقیم فقط به شکل اعلان در پنل شاگرد نمایش داده می‌شود.</div>
        <div class="field"><label>عنوان پیام *</label><input name="title" required placeholder="مثلاً: جلسه فوق‌العاده پنجشنبه"></div>
        <div class="field"><label>متن پیام</label><textarea name="body" rows="4"></textarea></div>
        ${memberPicker([])}
        <div><button class="btn primary" type="submit">ارسال پیام</button></div>
      </form>`;
    wireMemberPicker(target);
    target.querySelector('#msgForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = {};
      new FormData(e.target).forEach((v, k) => { data[k] = v; });
      data.member_ids = pickedIds(e.target);
      const allBox = e.target.querySelector('#pickAll');
      if (allBox && allBox.checked) { data.all_members = true; data.member_ids = []; }
      try {
        const r = await api('/api/messages', { method: 'POST', body: data });
        toast(`پیام برای ${fa(r.sent)} شاگرد ارسال شد`, 'ok');
        e.target.reset();
      } catch (err) { toast(err.message, 'warn', 5000); }
    });
  }

  async function renderInbox(target) {
    const d = await api('/api/notifications');
    target.innerHTML = d.notifications.length ? d.notifications.map((n) => `
      <div class="list-item">
        <span class="badge ${n.read ? 'dark' : 'red'}">${n.read ? 'خوانده' : 'جدید'}</span>
        <div class="grow">
          <div class="title">${esc(n.title)}</div>
          ${n.body ? `<div class="tiny">${esc(n.body)}</div>` : ''}
        </div>
        <span class="tiny nowrap">${J.timeAgo(n.created_at)}</span>
      </div>`).join('') : emptyHTML('رویدادی ثبت نشده است', 'bell');
    if (d.unread) {
      await api('/api/notifications/read', { method: 'POST' });
      pollBell();
    }
  }

  /* =============================== تنظیمات =============================== */

  async function renderSettings(box) {
    box.innerHTML = `
      <div class="split">
        <div class="card">
          <div class="card-head"><div class="card-title"><span class="dot"></span> حساب مربی</div></div>
          <form id="profileForm" class="col" style="gap:12px">
            <div class="grid-2">
              <div class="field"><label>نام و نام خانوادگی</label><input name="full_name" value="${esc(ME.full_name)}"></div>
              <div class="field"><label>نام کاربری</label><input class="en" value="${esc(ME.username)}" disabled></div>
            </div>
            <div class="grid-2">
              ${isKarate(ME.discipline || ME.style) ? `<div class="field"><label>درجه / کمربند</label><input name="belt" value="${esc(ME.belt || '')}"></div>` : ''}
              <div class="field"><label>رشته تخصصی</label><input value="${esc(ME.discipline || ME.style || 'ثبت نشده')}" disabled></div>
            </div>
            <div class="field"><label>درباره مربی</label><textarea name="notes" rows="3">${esc(ME.notes || '')}</textarea></div>
            <div><button class="btn primary" type="submit">ذخیره</button></div>
          </form>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--gold)"></span> تغییر رمز عبور</div></div>
            ${(() => { try { return sessionStorage.getItem('pw_upgrade_hint') === '1'; } catch { return false; } })() ? `
              <div id="pwUpgradeBanner" style="margin-bottom:12px;padding:10px 12px;border-radius:10px;border:1px solid rgba(212,168,83,.45);background:rgba(212,168,83,.12);font-size:12.5px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
                <span>رمز فعلی شما کوتاه‌تر از ۸ کاراکتر است. برای امنیت بهتر حساب، پیشنهاد می‌شود رمز قوی‌تری انتخاب کنید.</span>
                <button type="button" class="btn ghost small" id="dismissPwUpgradeBtn">متوجه شدم</button>
              </div>` : ''}
            <form id="passForm" class="col" style="gap:12px">
              <div class="field"><label>رمز فعلی</label><input type="password" name="current" class="en" required></div>
              <div class="field"><label>رمز جدید (حداقل ۸ حرف)</label><input type="password" name="next" class="en" required minlength="8"></div>
              <div><button class="btn gold" type="submit">تغییر رمز</button></div>
            </form>
          </div>

          <div class="card" id="coachTwoFaCard">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--primary)"></span> تأیید دومرحله‌ای (2FA)</div></div>
            <div id="coachTwoFaBody" class="small muted">در حال بررسی وضعیت...</div>
          </div>

          <div class="card" id="coachSessionsCard">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--gold)"></span> دستگاه‌ها و نشست‌های فعال</div></div>
            <div id="coachSessionsBody" class="small muted">در حال بررسی نشست‌ها...</div>
          </div>

          <div class="card">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--green)"></span> درباره سامانه</div></div>
            <ul class="small muted" style="margin:0;padding-inline-start:18px">
              <li>دسترسی هر مربی به شاگردان، کلاس‌ها و آزمون‌های رشته خود محدود است.</li>
              <li>تاریخ‌ها به صورت کامل به شمسی (جلالی) ثبت و نمایش داده می‌شوند.</li>
              <li>گزارش‌های حضور و غیاب بلافاصله برای مدیریت باشگاه ارسال می‌شوند.</li>
            </ul>
          </div>
        </div>
      </div>`;

    box.querySelector('#profileForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = {};
      new FormData(e.target).forEach((v, k) => { data[k] = v; });
      try {
        const r = await api('/api/me', { method: 'PUT', body: data });
        ME = r.user;
        document.getElementById('meAvatar').innerHTML = avatar(ME);
        toast('اطلاعات مربی ذخیره شد', 'ok');
      } catch (err) { toast(err.message, 'warn'); }
    });

    const dismissPwBtn = box.querySelector('#dismissPwUpgradeBtn');
    if (dismissPwBtn) {
      dismissPwBtn.addEventListener('click', () => {
        try { sessionStorage.removeItem('pw_upgrade_hint'); } catch {}
        const banner = box.querySelector('#pwUpgradeBanner');
        if (banner) banner.remove();
      });
    }

    box.querySelector('#passForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/password', { method: 'POST', body: { current: e.target.current.value, next: e.target.next.value } });
        try { sessionStorage.removeItem('pw_upgrade_hint'); } catch {}
        const banner = box.querySelector('#pwUpgradeBanner');
        if (banner) banner.remove();
        toast('رمز عبور تغییر کرد', 'ok');
        e.target.reset();
      } catch (err) { toast(err.message, 'warn', 5000); }
    });

    const twoFaBody = box.querySelector('#coachTwoFaBody');
    async function loadCoachTwoFa() {
      if (!twoFaBody) return;
      try {
        const st = await api('/api/2fa/status');
        if (st.enabled) {
          twoFaBody.innerHTML = `
            <p style="margin:0 0 10px">وضعیت: <strong style="color:var(--green)">فعال ✓</strong> · کدهای بازیابی باقی‌مانده: <strong>${fa(st.recoveryRemaining || 0)}</strong></p>
            <form id="twoFaDisableForm" class="col" style="gap:8px">
              <div class="field"><label>رمز فعلی</label><input type="password" name="password" class="en" required></div>
              <div class="field"><label>کد ۶ رقمی یا کد بازیابی</label><input type="text" name="code" class="en" dir="ltr" required placeholder="123456"></div>
              <div><button class="btn ghost" type="submit">غیرفعال کردن 2FA</button></div>
            </form>`;
          twoFaBody.querySelector('#twoFaDisableForm').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            try {
              await api('/api/2fa/disable', { method: 'POST', body: { password: ev.target.password.value, code: ev.target.code.value.trim() } });
              toast('تأیید دومرحله‌ای غیرفعال شد', 'ok');
              loadCoachTwoFa();
            } catch (err) { toast(err.message, 'warn', 5000); }
          });
        } else {
          twoFaBody.innerHTML = `
            <p style="margin:0 0 10px">برای محافظت بیشتر از حساب مربی، برنامه احراز هویت (مثل Google Authenticator یا Authy) را فعال کنید.</p>
            <button type="button" class="btn primary" id="twoFaStartBtn">راه‌اندازی تأیید دومرحله‌ای</button>
            <div id="twoFaSetupBox"></div>`;
          twoFaBody.querySelector('#twoFaStartBtn').addEventListener('click', async () => {
            try {
              const s = await api('/api/2fa/setup', { method: 'POST', body: {} });
              const sb = twoFaBody.querySelector('#twoFaSetupBox');
              sb.innerHTML = `
                <div style="margin-top:12px;padding:12px;border:1px solid var(--line);border-radius:10px">
                  <div class="tiny" style="margin-bottom:6px">این کلید را در برنامه احراز هویت وارد کنید:</div>
                  <div dir="ltr" style="font-family:ui-monospace,monospace;font-weight:700;font-size:14px;word-break:break-all;margin-bottom:8px">${esc(s.secretFormatted || s.secret)}</div>
                  <button type="button" class="btn ghost" id="copyTwoFaSecretBtn" style="margin-bottom:10px">کپی کلید راه‌اندازی</button>
                  <form id="twoFaEnableForm" class="col" style="gap:8px">
                    <div class="field"><label>کد ۶ رقمی نمایش‌داده‌شده در برنامه</label><input type="text" name="code" class="en" dir="ltr" inputmode="numeric" maxlength="10" required placeholder="123456"></div>
                    <div><button type="submit" class="btn gold">تأیید و فعال‌سازی</button></div>
                  </form>
                </div>`;
              sb.querySelector('#copyTwoFaSecretBtn').addEventListener('click', () => {
                navigator.clipboard.writeText(s.secret).then(() => toast('کلید کپی شد', 'ok')).catch(() => toast('کپی ناموفق بود', 'warn'));
              });
              sb.querySelector('#twoFaEnableForm').addEventListener('submit', async (ev) => {
                ev.preventDefault();
                try {
                  const res = await api('/api/2fa/enable', { method: 'POST', body: { code: ev.target.code.value.trim() } });
                  const codes = Array.isArray(res.recoveryCodes) ? res.recoveryCodes : [];
                  modal({
                    title: 'کدهای بازیابی یک‌بارمصرف',
                    body: `<p class="small">این کدها فقط همین یک بار نمایش داده می‌شوند. آن‌ها را در جای امن نگه دارید:</p><div dir="ltr" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-family:ui-monospace,monospace;font-weight:700">${codes.map((c) => `<div style="padding:8px;border:1px solid var(--line);border-radius:8px;text-align:center">${esc(c)}</div>`).join('')}</div>`,
                    actions: [{ label: 'ذخیره کردم', class: 'primary', onClick: closeModal }]
                  });
                  toast('تأیید دومرحله‌ای فعال شد ✓', 'ok');
                  loadCoachTwoFa();
                } catch (err) { toast(err.message, 'warn', 5000); }
              });
            } catch (err) { toast(err.message, 'warn', 5000); }
          });
        }
      } catch {
        twoFaBody.textContent = 'دریافت وضعیت تأیید دومرحله‌ای انجام نشد.';
      }
    }
    loadCoachTwoFa();

    const sessionsBody = box.querySelector('#coachSessionsBody');
    async function loadCoachSessions() {
      if (!sessionsBody) return;
      try {
        const res = await api('/api/sessions');
        const list = Array.isArray(res.sessions) ? res.sessions : [];
        const hasOthers = list.some((s) => !s.isCurrent);
        sessionsBody.innerHTML = list.length ? `
          <div class="col" style="gap:8px">
            ${list.map((s) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px;border:1px solid var(--line);border-radius:10px;flex-wrap:wrap">
                <div>
                  <div style="font-weight:600;color:var(--ink)">${esc(s.deviceLabel || 'مرورگر وب')} ${s.isCurrent ? '<span class="tag ok">دستگاه فعلی</span>' : ''}</div>
                  <div class="tiny muted">IP: <span dir="ltr">${esc(s.ipHint || 'نامشخص')}</span> · آخرین فعالیت: ${esc(J.formatJalaliDateTime ? J.formatJalaliDateTime(s.lastUsedAt) : J.formatJalali(s.lastUsedAt))}</div>
                </div>
                ${s.isCurrent ? '' : `<button type="button" class="btn ghost small" data-revoke-session="${esc(s.id)}">خروج</button>`}
              </div>
            `).join('')}
            ${hasOthers ? '<div><button type="button" class="btn ghost" id="coachRevokeOthersBtn">خروج از همه دستگاه‌های دیگر</button></div>' : ''}
          </div>` : 'نشست فعالی پیدا نشد.';
        sessionsBody.querySelectorAll('[data-revoke-session]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              await api('/api/sessions/' + encodeURIComponent(btn.dataset.revokeSession), { method: 'DELETE' });
              toast('نشست انتخاب‌شده خارج شد', 'ok');
              loadCoachSessions();
            } catch (err) { toast(err.message, 'warn', 5000); }
          });
        });
        const revokeAllBtn = sessionsBody.querySelector('#coachRevokeOthersBtn');
        if (revokeAllBtn) {
          revokeAllBtn.addEventListener('click', async () => {
            try {
              const r = await api('/api/sessions/revoke-others', { method: 'POST', body: {} });
              toast(`${fa(r.removed || 0)} دستگاه دیگر خارج شد`, 'ok');
              loadCoachSessions();
            } catch (err) { toast(err.message, 'warn', 5000); }
          });
        }
      } catch {
        sessionsBody.textContent = 'دریافت لیست دستگاه‌های فعال انجام نشد.';
      }
    }
    loadCoachSessions();
  }

  /* -------------------------------- اعلان‌ها ------------------------------- */

  async function pollBell() {
    try {
      const d = await api('/api/notifications');
      const dot = document.getElementById('bellDot');
      const cntNews = document.getElementById('cntNews');
      if (d.unread > 0) {
        dot.textContent = fa(d.unread);
        dot.classList.remove('hidden');
        cntNews.textContent = fa(d.unread);
        cntNews.classList.remove('hidden');
      } else {
        dot.classList.add('hidden');
        cntNews.classList.add('hidden');
      }
    } catch {}
  }

  async function bellBox() {
    const d = await api('/api/notifications');
    modal({
      title: 'اعلان‌ها',
      body: `<div class="drawer-list">${d.notifications.length ? d.notifications.map((n) => `
        <div class="list-item">
          <span class="badge ${n.read ? 'dark' : 'red'}">${n.read ? '—' : 'جدید'}</span>
          <div class="grow"><div class="title">${esc(n.title)}</div>${n.body ? `<div class="tiny">${esc(n.body)}</div>` : ''}</div>
          <span class="tiny nowrap">${J.timeAgo(n.created_at)}</span>
        </div>`).join('') : emptyHTML('اعلانی ندارید', 'bell')}</div>`,
      actions: [{ label: 'بستن', class: 'ghost', onClick: closeModal }]
    });
    if (d.unread) {
      await api('/api/notifications/read', { method: 'POST' });
      pollBell();
    }
  }
}());
