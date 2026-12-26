/* ============================================================
   پنل شاگرد — باشگاه آنلاین ارسلان دوجو
   ============================================================ */
(function () {
  'use strict';

  const { api, toast, modal, closeModal, esc, fa, STATUS, METRICS, heatClass, avatar } = UI;
  const J = window.Jalali;
  const isKarate = (v) => { const s = String(v || '').trim().toLowerCase(); return !!s && (s.includes('کاراته') || s.includes('karate')); };

  let CFG = null;
  let ME = null;
  let magnifyingDock = null;
  const state = { view: 'home', year: null, newsTab: 'news' };

  const TITLES = {
    home: 'خانه',
    plans: 'تمرینات من',
    progress: 'نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه',
    news: 'اطلاعیه‌ها و اعلان‌ها',
    payment: 'ارسال فیش واریزی و شهریه',
    support: 'پشتیبانی و نشانی باشگاه',
    profile: 'پروفایل من'
  };

  init();

  async function init() {
    try {
      CFG = await UI.loadConfig();
      const me = await api('/api/me');
      if (!me.user) throw Object.assign(new Error('no session'), { status: 401 });
      ME = me.user;
      state.year = me.jalali.year;
    } catch (err) {
      if (err && err.status !== 401 && err.status !== 403 && err.message !== 'no session') {
        const homeBox = document.getElementById('view-home');
        document.getElementById('viewTitle').textContent = 'حالت آفلاین';
        document.getElementById('todayLabel').textContent = 'عدم اتصال به اینترنت';
        if (homeBox) {
          homeBox.innerHTML = `
            <div class="card pad-lg center" style="text-align:center;padding:28px 20px">
              <div style="margin-bottom:8px;color:var(--purple)">${UI.svg('bell', 32)}</div>
              <h3 style="margin-bottom:8px">اتصال اینترنت برقرار نیست</h3>
              <p class="muted" style="margin-bottom:16px">برای دریافت اطلاعات حساب کاربری خود به اینترنت نیاز دارید. اطلاعات عمومی باشگاه و شهریه‌ها در صفحه اصلی ذخیره شده است.</p>
              <div class="row center wrap" style="gap:10px">
                <button type="button" class="btn primary" id="offlineRetryBtn">تلاش مجدد</button>
                <a class="btn ghost" href="${esc(UI.PATH_PREFIX)}/">صفحه اصلی باشگاه</a>
              </div>
            </div>`;
          const retry = document.getElementById('offlineRetryBtn');
          if (retry) retry.addEventListener('click', () => location.reload());
        }
        window.addEventListener('online', () => location.reload(), { once: true });
        return;
      }
      location.href = UI.PATH_PREFIX + '/';
      return;
    }

    document.getElementById('meAvatar').innerHTML = UI.avatar(ME);
    document.getElementById('todayLabel').textContent = J.formatJalali(new Date());

    document.querySelectorAll('.nav-item[data-view]').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
    document.getElementById('logoutBtn').addEventListener('click', async () => {
      await api('/api/logout', { method: 'POST' });
      try {
        if (window.AndroidDojoBridge && typeof window.AndroidDojoBridge.flushCookies === 'function') {
          window.AndroidDojoBridge.flushCookies();
        }
      } catch (_) {}
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_AUTH_CACHES' });
        }
      } catch (_) {}
      location.href = UI.PATH_PREFIX + '/';
    });
    document.getElementById('bellBtn').addEventListener('click', bellBox);
    document.getElementById('quickProgress').addEventListener('click', selfReportForm);

    const requestedView = new URLSearchParams(location.search).get('view') || location.hash.replace(/^#/, '');
    const initialView = Object.prototype.hasOwnProperty.call(TITLES, requestedView) ? requestedView : 'home';

    if (window.MagnifyingDock) {
      magnifyingDock = MagnifyingDock.mount(document.getElementById('magnifyingDock'), {
        active: initialView,
        label: 'ناوبری سریع پنل',
        items: [
          { key: 'home', label: 'خانه', icon: 'home' },
          { key: 'plans', label: 'تمرینات من', icon: 'files' },
          { key: 'progress', label: 'پیشرفت', icon: 'progress' },
          { key: 'news', label: 'اطلاعیه‌ها', icon: 'news' },
          { key: 'profile', label: 'پروفایل من', icon: 'you' }
        ],
        onSelect: view => switchView(view)
      });
    }

    const initialBell=pollBell();
    await switchView(initialView);
    await initialBell;
    const sendPresence = () => {
      if (document.hidden) return;
      api('/api/presence', { method: 'POST', body: { status: 'online' } }).catch(() => {});
    };
    setInterval(()=>{if(!document.hidden){pollBell();sendPresence();}}, 25000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){pollBell();sendPresence();}});
  }

  const loadingHTML = () => '<div class="card center" style="padding:40px"><span class="loader"></span></div>';
  const emptyHTML = (t, icon = UI.svg('plans', 34)) => `<div class="empty"><span class="big">${icon}</span>${esc(t)}</div>`;

  async function switchView(view) {
    state.view = view;
    if (magnifyingDock) magnifyingDock.setActive(view);
    document.querySelectorAll('.nav-item[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    document.querySelectorAll('.section').forEach((s) => s.classList.toggle('active', s.id === 'view-' + view));
    document.getElementById('viewTitle').textContent = TITLES[view];
    const box = document.getElementById('view-' + view);
    box.innerHTML = loadingHTML();
    try {
      if (view === 'home') await renderHome(box);
      else if (view === 'plans') await renderPlans(box);
      else if (view === 'progress') await renderProgress(box);
      else if (view === 'news') await renderNews(box);
      else if (view === 'payment') await renderPayment(box);
      else if (view === 'support') await renderSupport(box);
      else if (view === 'profile') renderProfile(box);
    } catch (err) {
      box.innerHTML = `<div class="card empty"><span class="big">⚠</span>${esc(err.message)}</div>`;
    }
  }

  /* ================================= خانه ================================= */

  async function renderHome(box) {
    const [plans, progress, ann, notifData] = await Promise.all([
      api('/api/plans'),
      api('/api/progress?year=' + state.year),
      api('/api/announcements'),
      api('/api/notifications').catch(() => ({ notifications: [], unread: 0 }))
    ]);

    const open = plans.plans.filter((p) => p.status !== 'done');
    const done = plans.plans.filter((p) => p.status === 'done');
    const months = Object.keys(progress.progress).map(Number).sort((a, b) => a - b);
    const lastMonth = months.length ? months[months.length - 1] : null;
    const last = lastMonth ? progress.progress[lastMonth] : null;
    const unreadNews = ann.announcements.filter((a) => !a.read).length;

    const series = progress.history.filter((h) => Number.isFinite(h.overall)).slice(-8);
    const statusCounts = ['todo', 'doing', 'done'].map(key => ({ key, count: plans.plans.filter(p => p.status === key).length }));
    const totalPlans = plans.plans.length;
    const tableRows = rows => rows.slice(0, 6).map(p => `<tr data-home-plan-status="${esc(p.status)}"><td><button type="button" class="member-table-link" data-plan-open="${p.id}">${esc(p.title)}</button></td><td>${esc(p.category || 'ثبت نشده')} · ${esc(p.difficulty || 'ثبت نشده')}${p.duration ? ' · ' + esc(p.duration) : ''}</td><td>${p.due_on ? esc(J.formatShort(p.due_on)) : 'ثبت نشده'}</td><td><span class="member-status status-${esc(p.status)}">${esc(STATUS[p.status]?.label || 'ثبت نشده')}</span></td><td>${p.status !== 'done' ? `<button type="button" class="btn sm" data-quick-done="${p.id}">انجام شد</button>` : '—'}</td></tr>`).join('');

    box.innerHTML = `
      <div class="stack member-overview">
        <div class="member-overview-heading"><div><span>پنل شاگرد</span><h2>نمای کلی</h2><p>خلاصهٔ تمرین‌ها و پیشرفت شما</p></div><a href="${esc(UI.PATH_PREFIX)}/academy">خدمات آکادمی ←</a></div>
        <div class="card pad-lg member-welcome">
          <div class="row between wrap" style="gap:16px">
            <div class="row" style="gap:14px">
              ${avatar(ME, 'lg')}
              <div>
                <div class="bold" style="font-size:19px">سلام ${esc(ME.full_name)}</div>
                <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">
                  ${isKarate(ME.discipline || ME.style) ? (ME.belt ? `<span class="badge gold">کمربند ${esc(ME.belt)}</span>` : '<span class="badge">کمربند ثبت نشده</span>') : ''}
                  ${ME.style ? `<span class="badge blue">${esc(ME.style)}</span>` : ''}
                  ${ME.experience ? `<span class="badge">سابقه: ${esc(ME.experience)}</span>` : ''}
                  ${ME.verified ? `<span class="badge dark">عضو از ${J.formatShort(ME.created_at)}</span>` : '<span class="badge">اطلاعات قدیمی در انتظار بازبینی مدیر</span>'}
                </div>
              </div>
            </div>
            <div class="row wrap" style="gap:10px">
              <button class="btn primary" data-goto="plans">تمرینات من (${fa(open.length)})</button>
              <button class="btn ghost" data-goto="progress">نتایج آزمون‌ها</button>
              <a class="btn ghost" id="homeBaleBtn" href="https://ble.ir/ArsalanDojosportsacademy" target="_blank" rel="noopener noreferrer">${UI.svg('bale', 16)} کانال بله باشگاه</a>
            </div>
          </div>
        </div>

        <div id="homeUnreadBanner"></div>
        <div id="homePwaSlot"></div>

        ${!ME.email ? `<div class="card" id="linkGmailCard">
          <div class="row between wrap" style="gap:12px">
            <div class="grow">
              <div class="bold">اتصال جیمیل برای ورود مستقیم با گوگل</div>
              <p class="tiny muted" style="margin:4px 0 0">جیمیل خود را ثبت کنید تا دفعات بعد با دکمه «ادامه با گوگل» بدون رمز مستقیم وارد پنل شوید.</p>
            </div>
            <form id="quickGmailForm" class="row wrap" style="gap:8px;flex:1;min-width:240px;max-width:440px">
              <input id="quickGmailInput" name="email" type="email" class="en grow" dir="ltr" placeholder="example@gmail.com" required style="min-width:170px">
              <button type="submit" class="btn sm primary">ثبت جیمیل</button>
            </form>
          </div>
        </div>` : ''}

        <div class="grid-4 member-metrics" aria-label="خلاصهٔ وضعیت">
          ${stat('تمرین باز', fa(open.length), 'باید انجام دهی', 'var(--red)')}
          ${stat('تکمیل‌شده', fa(done.length), 'از ابتدای عضویت', 'var(--green)')}
          ${stat('آخرین نمره', last && last.overall !== null ? fa(last.overall) : '—', lastMonth ? J.MONTHS[lastMonth - 1] + ' ' + fa(state.year) : 'ثبت نشده', 'var(--gold)')}
          ${stat('اطلاعیه خوانده‌نشده', fa(unreadNews), 'از سمت باشگاه', 'var(--blue)')}
        </div>

        <div class="member-dashboard-grid">
          <section class="card member-chart-card">
            <div class="card-head"><div><div class="member-eyebrow">پیشرفت شما</div><div class="card-title">روند نمره کل</div></div><button class="btn sm ghost" data-goto="progress">مشاهده جدول ←</button></div>
            <div class="member-chart-summary"><div><strong>${series.length ? fa(series[series.length - 1].overall) : '—'}</strong><span>آخرین نمره از ۱۰۰</span></div><div><strong>${fa(series.length)}</strong><span>ماه ثبت‌شده در نمودار</span></div><label>بازه <select id="homeChartRange"><option value="8">۸ ثبت اخیر</option><option value="4">۴ ثبت اخیر</option></select></label></div>
            <div id="homeChart"></div>
          </section>
          <section class="card member-breakdown-card">
            <div class="card-head"><div><div class="member-eyebrow">برنامهٔ تمرینی</div><div class="card-title">وضعیت تمرین‌ها</div></div><button class="btn sm ghost" data-goto="plans">جزئیات ←</button></div>
            <div class="member-breakdown-total"><span>کل تمرین‌ها</span><strong>${fa(totalPlans)}</strong></div>
            <div class="member-segments" aria-label="تفکیک وضعیت تمرین‌ها">${statusCounts.map(x => `<i class="status-${x.key}" style="width:${totalPlans ? x.count / totalPlans * 100 : 0}%"></i>`).join('')}</div>
            <div class="member-breakdown-list">${statusCounts.map(x => `<div><span><i class="status-${x.key}"></i>${esc(STATUS[x.key].label)}</span><b>${fa(x.count)}</b></div>`).join('')}</div>
          </section>
          <section class="card member-table-card">
            <div class="card-head"><div><div class="member-eyebrow">برنامهٔ شما</div><div class="card-title">تمرین‌های پیش رو</div></div><div class="member-plan-controls"><label for="homePlanFilter">وضعیت</label><select id="homePlanFilter"><option value="all">همهٔ تمرین‌های باز</option><option value="todo">شروع نشده</option><option value="doing">در حال انجام</option><option value="done">تکمیل شده</option></select><button class="btn sm ghost" data-goto="plans">همه ←</button></div></div>
            <div class="member-table-scroll"><table class="member-table"><thead><tr><th>تمرین</th><th>دسته</th><th>مهلت</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody id="homePlanRows">${tableRows(open)}</tbody></table></div><p class="member-filter-empty" id="homePlanEmpty" ${open.length ? 'hidden' : ''}>تمرینی با این وضعیت ثبت نشده است.</p>
          </section>
          <section class="card member-news-card">
            <div class="card-head"><div><div class="member-eyebrow">اخبار باشگاه</div><div class="card-title">اطلاعیه‌های باشگاه</div></div><button class="btn sm ghost" data-goto="news">همه ←</button></div>
            ${ann.announcements.slice(0, 4).map((a) => `<div class="list-item" style="cursor:pointer" data-open-ann="${a.id}"><div class="grow"><div class="title">${a.pinned ? UI.svg('announcements', 14) + ' ' : ''}${esc(a.title)} ${a.read ? '' : '<span class="badge red">جدید</span>'}</div><div class="tiny">${esc(a.category)} · ${J.timeAgo(a.created_at)}</div></div></div>`).join('') || emptyHTML('اطلاعیه‌ای نیست', UI.svg('announcements', 32))}
          </section>
          <section class="card member-progress-card"><div class="card-head"><div><div class="member-eyebrow">عملکرد فردی</div><div class="card-title">آخرین ثبت پیشرفت</div></div><button class="btn sm ghost" data-goto="progress">نتایج آزمون‌ها ←</button></div>${last ? metricBars(last) : emptyHTML('مربی هنوز جدولی برای تو پر نکرده است', UI.svg('chart', 32))}</section>
        </div>
      </div>`;

    wireGoto(box);
    if (window.MemberExtras) {
      const bannerEl = box.querySelector('#homeUnreadBanner');
      const refreshHomeBanner = async () => {
        await pollBell();
        if (state.view === 'home') await switchView('home');
      };
      window.MemberExtras.renderUnreadBanner(bannerEl, {
        notifications: notifData.notifications || [],
        announcements: ann.announcements || [],
        onRefresh: refreshHomeBanner
      });
      const pwaSlot = box.querySelector('#homePwaSlot');
      window.MemberExtras.renderPwaCard(pwaSlot);
      window.addEventListener('arslan-pwa-ready', () => {
        if (state.view === 'home' && pwaSlot.isConnected) window.MemberExtras.renderPwaCard(pwaSlot);
      }, { once: true });
    }
    const quickGmailForm = box.querySelector('#quickGmailForm');
    if (quickGmailForm) {
      quickGmailForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const emailVal = String(box.querySelector('#quickGmailInput')?.value || '').trim();
        if (!emailVal) return;
        const submitBtn = quickGmailForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const r = await api('/api/me', { method: 'PUT', body: { email: emailVal } });
          ME = r.user;
          toast('جیمیل ثبت شد؛ از این به بعد می‌توانید با گوگل مستقیم وارد شوید.', 'ok');
          box.querySelector('#linkGmailCard')?.remove();
        } catch (err) {
          toast(err.message, 'warn');
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
    const chart = box.querySelector('#homeChart');
    function drawChart() {
      const points = series.slice(-Number(box.querySelector('#homeChartRange').value));
      chart.innerHTML = points.length ? `<div class="member-chart-plot" role="img" aria-label="نمره‌های ثبت‌شده: ${points.map(p => `${esc(J.MONTHS[p.month-1])} ${fa(p.year)}: ${fa(p.overall)}`).join('، ')}">${points.map(p => `<div class="member-chart-col"><span>${fa(p.overall)}</span><div class="member-chart-track"><i style="height:${Math.max(0, Math.min(100, p.overall))}%"></i></div><small>${esc(J.MONTHS[p.month-1])}<br>${fa(p.year)}</small></div>`).join('')}</div>` : emptyHTML('هنوز نمره‌ای توسط مربی ثبت نشده است', UI.svg('chart', 32));
    }
    box.querySelector('#homeChartRange').addEventListener('change', drawChart);
    drawChart();
    const planFilter = box.querySelector('#homePlanFilter');
    planFilter.addEventListener('change', () => {
      const rows = planFilter.value === 'all' ? open : plans.plans.filter(p => p.status === planFilter.value);
      box.querySelector('#homePlanRows').innerHTML = tableRows(rows);
      box.querySelector('#homePlanEmpty').hidden = rows.length > 0;
      bindHomePlans();
    });
    box.querySelectorAll('[data-open-ann]').forEach((el) => el.addEventListener('click', () => openAnnouncement(Number(el.dataset.openAnn))));
    function bindHomePlans() {
    box.querySelectorAll('[data-plan-open]').forEach((b) => b.addEventListener('click', () => planModal(plans.plans.find((p) => p.id === Number(b.dataset.planOpen)))));
    box.querySelectorAll('[data-quick-done]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      await markDone(Number(b.dataset.quickDone));
      switchView('home');
    }));
    }
    bindHomePlans();
  }

  function stat(label, value, sub, color) {
    return `<div class="stat" style="--accent:${color}"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${esc(sub)}</div></div>`;
  }

  function metricBars(row) {
    return METRICS.filter((m) => m.score && m.key !== 'overall').map((m) => `
      <div style="margin-bottom:10px">
        <div class="row between small"><span>${esc(m.label)}</span><span class="bold">${row[m.key] === null || row[m.key] === undefined ? '—' : fa(row[m.key])}</span></div>
        <div class="progress-bar"><i style="width:${Math.min(100, row[m.key] || 0)}%"></i></div>
      </div>`).join('');
  }

  function planRow(p) {
    return `<div class="list-item" style="cursor:pointer" data-plan-open="${p.id}">
      <div class="grow">
        <div class="title">${esc(p.title)}</div>
        <div class="tiny">
          ${esc(p.category)} · ${esc(p.difficulty)}
          ${p.due_on ? '· مهلت ' + J.formatShort(p.due_on) : ''}
          ${p.duration ? '· ' + esc(p.duration) : ''}
        </div>
      </div>
      ${p.status === 'done'
        ? '<span class="badge green">تکمیل شد</span>'
        : `<button class="btn sm primary" data-quick-done="${p.id}">انجام شد</button>`}
    </div>`;
  }

  function wireGoto(box) {
    box.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.goto)));
  }

  /* ============================== تمرینات من ============================== */

  async function renderPlans(box) {
    const d = await api('/api/plans');
    const open = d.plans.filter((p) => p.status !== 'done');
    const done = d.plans.filter((p) => p.status === 'done');
    const cnt = document.getElementById('cntPlans');
    if (open.length) { cnt.textContent = fa(open.length); cnt.classList.remove('hidden'); } else { cnt.classList.add('hidden'); }

    box.innerHTML = `
      <div class="stack">
        <div class="card">
          <div class="card-head">
            <div class="card-title"><span class="dot"></span> تمرین‌های باز <span class="badge red">${fa(open.length)}</span></div>
          </div>
          ${open.length ? `<div class="stack">${open.map((p) => planCard(p)).join('')}</div>` : emptyHTML('همه تمرین‌ها را انجام داده‌ای!', UI.svg('trophy', 34))}
        </div>
        <div class="card">
          <div class="card-head">
            <div class="card-title"><span class="dot" style="background:var(--green);box-shadow:0 0 10px var(--green)"></span> تکمیل‌شده‌ها <span class="badge green">${fa(done.length)}</span></div>
          </div>
          ${done.length ? `<div class="stack">${done.map((p) => planCard(p)).join('')}</div>` : emptyHTML('هنوز تمرینی تکمیل نکرده‌ای', UI.svg('plans', 34))}
        </div>
      </div>`;

    box.querySelectorAll('[data-plan-open]').forEach((b) => b.addEventListener('click', () => planModal(d.plans.find((p) => p.id === Number(b.dataset.planOpen)))));
    box.querySelectorAll('[data-set-status]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      await setStatus(Number(b.dataset.setPlan), b.dataset.setStatus);
      switchView('plans');
    }));
  }

  function planCard(p) {
    return `<div class="card" style="background:var(--bg-2)" data-plan-open="${p.id}">
      <div class="row between wrap" style="gap:10px">
        <div class="grow">
          <div class="bold">${esc(p.title)}</div>
          <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">
            <span class="badge blue">${esc(p.category)}</span>
            <span class="badge ${p.difficulty === 'سنگین' ? 'red' : p.difficulty === 'سبک' ? 'green' : 'gold'}">${esc(p.difficulty)}</span>
            ${p.duration ? `<span class="badge">${esc(p.duration)}</span>` : ''}
            ${p.due_on ? `<span class="badge dark">مهلت ${J.formatShort(p.due_on)}</span>` : ''}
            <span class="badge ${STATUS[p.status].cls}">${esc(STATUS[p.status].label)}</span>
          </div>
        </div>
        <div class="row" style="gap:6px">
          ${p.status !== 'done' ? `<button class="btn sm" data-set-status="doing" data-set-plan="${p.id}">شروع کردم</button>
            <button class="btn sm primary" data-set-status="done" data-set-plan="${p.id}">انجام شد ✓</button>` : ''}
        </div>
      </div>
      ${p.body ? `<div class="small muted" style="margin-top:10px;white-space:pre-line">${esc(p.body)}</div>` : ''}
      ${p.coach_note ? `<div class="hint" style="margin-top:10px">بازخورد مربی: ${esc(p.coach_note)}</div>` : ''}
      ${p.member_note ? `<div class="tiny" style="margin-top:8px">یادداشت تو: ${esc(p.member_note)}</div>` : ''}
    </div>`;
  }

  function planModal(p) {
    if (!p) return;
    modal({
      title: p.title,
      wide: true,
      body: `
        <div class="row" style="gap:6px;margin-bottom:12px;flex-wrap:wrap">
          <span class="badge blue">${esc(p.category)}</span>
          <span class="badge ${p.difficulty === 'سنگین' ? 'red' : 'gold'}">${esc(p.difficulty)}</span>
          ${p.duration ? `<span class="badge">${esc(p.duration)}</span>` : ''}
          ${p.due_on ? `<span class="badge dark">مهلت ${J.formatShort(p.due_on)}</span>` : ''}
          <span class="badge ${STATUS[p.status].cls}">${esc(STATUS[p.status].label)}</span>
        </div>
        ${p.body ? `<div class="card" style="background:var(--bg-2);white-space:pre-line">${esc(p.body)}</div>` : ''}
        ${p.coach_note ? `<div class="hint mt">💬 بازخورد مربی: ${esc(p.coach_note)}</div>` : ''}
        <div class="field mt"><label>یادداشت تو برای مربی (اختیاری)</label>
          <textarea id="planNote" rows="3" placeholder="مثلاً: ست آخر را نتوانستم کامل بزنم">${esc(p.member_note || '')}</textarea>
        </div>`,
      actions: [
        { label: 'بستن', class: 'ghost', onClick: closeModal },
        { label: 'در حال انجام', class: '', onClick: () => saveStatus(p, 'doing') },
        { label: 'انجام شد ✓', class: 'primary', onClick: () => saveStatus(p, 'done') }
      ]
    });
  }

  async function saveStatus(p, status) {
    const note = document.getElementById('planNote') ? document.getElementById('planNote').value : undefined;
    try {
      await api('/api/assignments/' + p.id, { method: 'PUT', body: { status, note } });
      toast(status === 'done' ? 'عالی! به مربی اطلاع داده شد' : 'وضعیت ذخیره شد', 'ok');
      closeModal();
      switchView(state.view === 'home' ? 'home' : 'plans');
    } catch (err) { toast(err.message, 'warn'); }
  }

  async function setStatus(id, status) {
    try {
      await api('/api/assignments/' + id, { method: 'PUT', body: { status } });
      toast(status === 'done' ? 'تمرین تکمیل شد — آفرین!' : 'وضعیت به‌روز شد', 'ok');
    } catch (err) { toast(err.message, 'warn'); }
  }

  async function markDone(id) {
    await setStatus(id, 'done');
  }

  // Sensitive wellness routes require a direct session and an explicit same-origin request header.
  async function wellness(path, body) {
    const response = await fetch(UI.PATH_PREFIX + '/api/wellness/' + path, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-Wellness-Request': '1' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || 'درخواست انجام نشد');
    return data;
  }

  /* =========================== جدول پیشرفت من =========================== */

  async function renderProgress(box) {
    const [d, personalLogs] = await Promise.all([api('/api/progress?year=' + state.year), wellness('progress').catch(() => null)]);
    const years = d.years.length ? d.years : [state.year];
    const p = d.progress;

    const scoreMetrics = METRICS.filter((m) => m.score && m.key !== 'overall');
    const overallRow = Array.from({ length: 12 }, (_, i) => (p[i + 1] ? p[i + 1].overall : null));
    const filled = overallRow.filter((v) => v !== null && v !== undefined);
    const avg = filled.length ? Math.round(filled.reduce((a, b) => a + b, 0) / filled.length) : null;
    const best = filled.length ? Math.max(...filled) : null;

    box.innerHTML = `
      <div class="stack">
        <div class="grid-3">
          ${stat('میانگین سال', avg === null ? '—' : fa(avg), `سال ${fa(state.year)}`, 'var(--gold)')}
          ${stat('بهترین ماه', best === null ? '—' : fa(best), best !== null ? J.MONTHS[overallRow.indexOf(best)] : '', 'var(--green)')}
          ${stat('ماه‌های ثبت‌شده', fa(filled.length), 'از ۱۲ ماه', 'var(--blue)')}
        </div>

        <div id="progressAnalyticsSlot">
          <div class="card member-progress-dashboard">
            <div class="card-head wrap"><div><div class="card-title">نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه</div><p class="tiny">فقط نمره‌های ثبت‌شده توسط مربی نمایش داده می‌شوند.</p></div></div>
            ${filled.length ? `<div class="member-progress-chart" role="list" aria-label="نمره‌های واقعی ماهانه">${overallRow.map((score, i) => score === null || score === undefined ? '' : `<div class="member-progress-column" role="listitem" aria-label="${esc(J.MONTHS[i])}: ${fa(score)} از ۱۰۰"><span>${fa(score)}</span><div class="member-progress-track"><i style="height:${Math.max(0, Math.min(100, Number(score)))}%"></i></div><small>${esc(J.MONTHS[i])}</small></div>`).join('')}</div>` : emptyHTML('نمره‌ای برای این سال ثبت نشده است', UI.svg('chart', 34))}
          </div>
        </div>

        <div class="card">
          <div class="card-head wrap">
            <div class="card-title"><span class="dot"></span> جدول نتایج آزمون‌های ماهانه ولی سالانه و ماه به ماه</div>
            <div class="row" style="gap:8px">
              <select id="yearSel" style="width:130px">${years.map((y) => `<option value="${y}" ${y === state.year ? 'selected' : ''}>سال ${fa(y)}</option>`).join('')}</select>
              <button class="btn sm" id="selfBtn">ثبت خودارزیابی</button>
            </div>
          </div>

          <div class="table-wrap"><table class="data compact">
            <thead><tr>
              <th style="min-width:130px">شاخص / ماه</th>
              ${J.MONTHS.map((mn) => `<th style="min-width:60px">${esc(mn)}</th>`).join('')}
            </tr></thead>
            <tbody>
              ${scoreMetrics.map((m) => `<tr>
                <td class="bold">${esc(m.label)}</td>
                ${Array.from({ length: 12 }, (_, i) => {
                  const c = p[i + 1];
                  const v = c ? c[m.key] : null;
                  return `<td>${v === null || v === undefined ? '<span class="tiny">—</span>' : `<span class="heat ${heatClass(v)}">${fa(v)}</span>`}</td>`;
                }).join('')}
              </tr>`).join('')}
              <tr>
                <td class="bold">جلسات تمرین</td>
                ${Array.from({ length: 12 }, (_, i) => `<td>${p[i + 1] && p[i + 1].sessions !== null ? fa(p[i + 1].sessions) : '<span class="tiny">—</span>'}</td>`).join('')}
              </tr>
              <tr>
                <td class="bold">وزن (کیلوگرم)</td>
                ${Array.from({ length: 12 }, (_, i) => `<td>${p[i + 1] && p[i + 1].weight_kg !== null ? fa(p[i + 1].weight_kg) : '<span class="tiny">—</span>'}</td>`).join('')}
              </tr>
              <tr style="background:var(--panel)">
                <td class="bold">نمره کل</td>
                ${overallRow.map((v) => `<td><span class="heat ${heatClass(v)}">${v === null || v === undefined ? '—' : fa(v)}</span></td>`).join('')}
              </tr>
            </tbody>
          </table></div>
          <p class="tiny" style="margin-top:10px">این جدول توسط مربی پر می‌شود. اگر فکر می‌کنی عددی درست نیست، با خودارزیابی به مربی اطلاع بده.</p>
        </div>

        ${Array.isArray(d.examItemScores) && d.examItemScores.length ? `
          <div class="card">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--purple,#6d28d9)"></span> آیتم‌های اختصاصی آزمون مربی</div></div>
            <div class="table-wrap"><table class="data compact">
              <thead><tr><th>ماه</th><th>نام آیتم</th><th>نمره / مقدار</th><th>یادداشت</th></tr></thead>
              <tbody>
                ${d.examItemScores.map((s) => `<tr>
                  <td>${esc(J.MONTHS[(s.month || 1) - 1] || s.month)} ${fa(s.year)}</td>
                  <td class="bold">${esc(s.item_title)}</td>
                  <td><span class="badge gold">${fa(s.score)} ${esc(s.unit || '')}</span></td>
                  <td class="tiny">${esc(s.note || '—')}</td>
                </tr>`).join('')}
              </tbody>
            </table></div>
          </div>` : ''}

        <div class="card">
          <div class="card-head"><div class="card-title">سوابق تمرین و دستاوردهای شخصی</div></div>
          <p class="tiny">این یادداشت‌ها فقط در حساب سایت شما ذخیره می‌شوند و از نمره‌های مربی جدا هستند.</p>
          ${personalLogs ? `<form id="progressLogForm" class="stack"><label class="field">نوع ثبت<select name="category"><option value="workout">تمرین</option><option value="milestone">دستاورد</option></select></label><label class="field">عنوان<input name="title" maxlength="120" required></label><div class="grid-3"><label class="field">مدت (دقیقه، اختیاری)<input type="number" name="duration" min="0" max="1440"></label><label class="field">وزن (کیلوگرم، اختیاری)<input type="number" name="weight" min="10" max="400" step="0.1"></label><label class="field">آمادگی از ۱۰۰ (اختیاری)<input type="number" name="readiness" min="0" max="100"></label></div><label class="field">یادداشت<textarea name="note" maxlength="1000"></textarea></label><button class="btn primary" type="submit">ثبت سابقه</button><p id="progressLogError" role="alert"></p></form><div class="member-personal-logs">${personalLogs.logs.length ? personalLogs.logs.map(log=>`<div class="list-item"><div class="grow"><b>${esc(log.title)}</b><div class="tiny">${log.category==='workout'?'تمرین':'دستاورد'} · ${J.timeAgo(log.created_at)}${log.duration===null?'':' · '+fa(log.duration)+' دقیقه'}${log.weight===null?'':' · '+fa(log.weight)+' کیلوگرم'}${log.readiness===null?'':' · آمادگی '+fa(log.readiness)+'/۱۰۰'}</div>${log.note?`<p>${esc(log.note)}</p>`:''}</div><button type="button" class="btn sm ghost" data-delete-log="${log.id}">حذف</button></div>`).join('') : emptyHTML('هنوز سابقه‌ای ثبت نشده است.', UI.svg('edit', 30))}</div>` : '<p class="hint">برای مشاهده و ثبت سوابق شخصی ورود مستقیم لازم است.</p>'}
        </div>
        <div class="split">
          <div class="card">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--gold);box-shadow:0 0 10px var(--gold)"></span> یادداشت‌های مربی</div></div>
            ${Object.keys(p).length ? Object.keys(p).sort((a, b) => b - a).map((k) => (p[k].note ? `
              <div class="list-item"><div class="grow">
                <div class="title">${esc(J.MONTHS[k - 1])} ${fa(state.year)}</div>
                <div class="small muted">${esc(p[k].note)}</div>
              </div></div>` : '')).join('') || emptyHTML('یادداشتی ثبت نشده', UI.svg('edit', 30)) : emptyHTML('جدولی پر نشده است', UI.svg('chart', 30))}
          </div>

          <div class="card">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--blue);box-shadow:0 0 10px var(--blue)"></span> خودارزیابی‌های من</div></div>
            ${d.selfReports.length ? d.selfReports.slice().reverse().map((r) => `
              <div class="list-item"><div class="grow">
                <div class="title">${esc(J.MONTHS[r.month - 1])} — ${fa(r.sessions)} جلسه</div>
                <div class="tiny">${esc(r.feeling || '')} ${r.note ? '· ' + esc(r.note) : ''} · ${J.timeAgo(r.created_at)}</div>
              </div></div>`).join('') : emptyHTML('خودارزیابی ثبت نکرده‌ای', '✎')}
            <button class="btn mt-s" id="selfBtn2">+ ثبت خودارزیابی جدید</button>
          </div>
        </div>
      </div>`;

    if (window.MemberExtras) {
      window.MemberExtras.renderProgressAnalytics(box.querySelector('#progressAnalyticsSlot'), {
        progress: p,
        year: state.year,
        months: J.MONTHS
      });
    }

    const logForm = box.querySelector('#progressLogForm');
    if (logForm) logForm.addEventListener('submit', async event => {
      event.preventDefault(); if (!logForm.reportValidity()) return;
      const values=Object.fromEntries(new FormData(logForm));
      const submit=logForm.querySelector('button[type=submit]'); submit.disabled=true;
      try { await wellness('progress',values); if(state.view==='progress') await renderProgress(box); }
      catch(err) { if(logForm.isConnected) logForm.querySelector('#progressLogError').textContent=err.message; }
      finally { submit.disabled=false; }
    });
    box.querySelectorAll('[data-delete-log]').forEach(button => button.addEventListener('click',async()=>{
      if(!confirm('این سابقه حذف شود؟')) return;
      try { await wellness('progress/'+Number(button.dataset.deleteLog)+'/delete',{}); if(state.view==='progress') await renderProgress(box); }
      catch(err) { toast(err.message,'warn'); }
    }));
    document.getElementById('yearSel').addEventListener('change', (e) => {
      state.year = Number(e.target.value);
      renderProgress(box);
    });
    document.getElementById('selfBtn').addEventListener('click', selfReportForm);
    document.getElementById('selfBtn2').addEventListener('click', selfReportForm);
  }

  function selfReportForm() {
    const today = J.toJalali(new Date());
    modal({
      title: 'ثبت خودارزیابی ماهانه',
      body: `
        <form id="selfForm" class="col" style="gap:12px">
          <div class="grid-2">
            <div class="field"><label>ماه</label>
              <select name="month">${J.MONTHS.map((m, i) => `<option value="${i + 1}" ${i + 1 === today.jm ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
            </div>
            <div class="field"><label>تعداد جلساتی که تمرین کردی</label>
              <input name="sessions" type="number" min="0" max="31" placeholder="تعداد جلسات" required></div>
          </div>
          <div class="field"><label>احساس کلی از این ماه</label>
            <select name="feeling">
              <option>عالی</option><option selected>خوب</option><option>متوسط</option><option>خسته</option><option>نیاز به برنامه سبک‌تر</option>
            </select>
          </div>
          <div class="field"><label>توضیح برای مربی</label>
            <textarea name="note" rows="3" placeholder="مثلاً: روی انعطاف پا بیشتر کار کردم"></textarea></div>
        </form>`,
      actions: [
        { label: 'انصراف', class: 'ghost', onClick: closeModal },
        {
          label: 'ثبت و ارسال به مربی', class: 'primary', onClick: async (o) => {
            const f = o.querySelector('#selfForm');
            if (!f.reportValidity()) return;
            const data = { year: state.year };
            new FormData(f).forEach((v, k) => { data[k] = v; });
            try {
              await api('/api/self-report', { method: 'POST', body: data });
              toast('خودارزیابی برای مربی ارسال شد', 'ok');
              closeModal();
              if (state.view === 'progress') switchView('progress');
            } catch (err) { toast(err.message, 'warn'); }
          }
        }
      ]
    });
  }

  /* =========================== اطلاعیه و اعلان ========================== */

  async function renderNews(box) {
    box.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div class="card-title"><span class="dot"></span> اطلاع‌رسانی باشگاه</div>
          <div class="chip-row">
            <button class="chip ${state.newsTab === 'news' ? 'active' : ''}" data-tab="news">اطلاعیه‌ها</button>
            <button class="chip ${state.newsTab === 'inbox' ? 'active' : ''}" data-tab="inbox">اعلان‌های من</button>
          </div>
        </div>
        <div id="newsBody">${loadingHTML()}</div>
      </div>`;
    box.querySelectorAll('[data-tab]').forEach((c) => c.addEventListener('click', () => {
      state.newsTab = c.dataset.tab;
      renderNews(box);
    }));

    const target = document.getElementById('newsBody');
    if (state.newsTab === 'news') {
      const d = await api('/api/announcements');
      target.innerHTML = d.announcements.length ? d.announcements.map((a) => `
        <div class="card" style="background:var(--bg-2);margin-bottom:12px">
          <div class="row between wrap" style="gap:8px">
            <div class="bold">${a.pinned ? UI.svg('announcements', 15) + ' ' : ''}${esc(a.title)}</div>
            <div class="row" style="gap:6px">
              <span class="badge blue">${esc(a.category)}</span>
              <span class="badge dark">${J.formatJalali(a.created_at)}</span>
              ${a.read ? '' : '<span class="badge red">خوانده نشده</span>'}
            </div>
          </div>
          <div class="small muted" style="margin-top:10px;white-space:pre-line">${esc(a.body)}</div>
          <div class="tiny" style="margin-top:8px">${a.author ? 'از طرف: ' + esc(a.author) : ''}</div>
        </div>`).join('') : emptyHTML('اطلاعیه‌ای منتشر نشده است', UI.svg('announcements', 32));

      const cnt = document.getElementById('cntNews');
      const unread = d.announcements.filter((a) => !a.read).length;
      if (unread) { cnt.textContent = fa(unread); cnt.classList.remove('hidden'); } else { cnt.classList.add('hidden'); }
    } else {
      const d = await api('/api/notifications');
      const metaFn = window.MemberExtras ? window.MemberExtras.notifMeta : () => ({ label: 'اعلان', cls: 'dark' });
      target.innerHTML = (d.unread ? `<div class="row between wrap" style="margin-bottom:10px"><span class="tiny muted">${fa(d.unread)} اعلان خوانده‌نشده</span><button type="button" class="btn sm ghost" id="inboxMarkAllBtn">همه را خواندم ✓</button></div>` : '') +
        (d.notifications.length ? d.notifications.map((n) => {
          const meta = metaFn(n.type);
          return `
            <div class="list-item">
              <span class="badge ${n.read ? 'dark' : meta.cls}">${n.read ? 'خوانده' : esc(meta.label)}</span>
              <div class="grow"><div class="title">${esc(n.title)}</div>${n.body ? `<div class="tiny">${esc(n.body)}</div>` : ''}</div>
              <span class="tiny nowrap">${J.timeAgo(n.created_at)}</span>
              ${n.read ? '' : `<button type="button" class="btn sm ghost" data-inbox-read="${n.id}">خوانده شد</button>`}
            </div>`;
        }).join('') : emptyHTML('اعلانی نداری', UI.svg('bell', 32)));
      target.querySelector('#inboxMarkAllBtn')?.addEventListener('click', async () => {
        await api('/api/notifications/read', { method: 'POST' });
        await pollBell();
        renderNews(box);
      });
      target.querySelectorAll('[data-inbox-read]').forEach((b) => {
        b.addEventListener('click', async () => {
          await api(`/api/notifications/${b.dataset.inboxRead}/read`, { method: 'POST' });
          await pollBell();
          renderNews(box);
        });
      });
    }
  }

  async function openAnnouncement(id) {
    const d = await api('/api/announcements');
    const a = d.announcements.find((x) => x.id === id);
    if (!a) return;
    modal({
      title: a.title,
      body: `<div class="row" style="gap:6px;margin-bottom:10px">
          <span class="badge blue">${esc(a.category)}</span><span class="badge dark">${J.formatJalali(a.created_at, true)}</span>
        </div>
        <div style="white-space:pre-line">${esc(a.body)}</div>`,
      actions: [{ label: 'بستن', class: 'ghost', onClick: closeModal }]
    });
    await api('/api/announcements/' + a.id + '/read', { method: 'POST' });
    pollBell();
  }

  /* ============================= پرداخت شهریه ============================ */

  async function renderPayment(box) {
    let paymentData, faqData, receiptsData;
    try {
      const [p, f, r] = await Promise.all([
        api('/api/payment'),
        api('/api/faq'),
        api('/api/tuition/receipts').catch(() => ({ receipts: [], currentPeriod: null, care: null }))
      ]);
      paymentData = p; faqData = f; receiptsData = r;
    } catch (err) {
      box.innerHTML = '<div class="card empty"><span class="big">⚠</span>' + esc(err.message) + '</div>';
      return;
    }

    box.innerHTML = `
      <div class="stack">
        <div class="card">
          <div class="card-head">
            <div class="card-title"><span class="dot" style="background:var(--gold);box-shadow:0 0 10px var(--gold)"></span> ${UI.svg('card', 18)} شماره کارت‌های شهریه</div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px">
            ${paymentData.cards.map(function (c) {
              return '<div class="tuition-bank-card">' +
                '<div class="tuition-bank-label">' + esc(c.label) + '</div>' +
                '<div class="tuition-bank-number" dir="ltr">' +
                  esc(c.number.replace(/(.{4})/g, '$1 ').trim()) +
                '</div>' +
                '<div class="tuition-bank-holder">' + esc(c.holder) + '</div>' +
                '<button class="btn sm ghost" data-copy="' + esc(c.number) + '">کپی شماره کارت</button>' +
              '</div>';
            }).join('')}
          </div>
        </div>

        <div id="tuitionReceiptSlot"></div>

        <div class="card">
          <div class="card-head">
            <div class="card-title"><span class="dot"></span> ${UI.svg('plans', 18)} تعرفه شهریه ماهانه</div>
          </div>
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>رشته</th><th>شهریه ماهانه</th><th>پرداخت</th></tr></thead>
              <tbody>
                ${paymentData.pricing.map(function (p) {
                  const toman = Number(p.priceNum || 0) * 1000;
                  return '<tr>' +
                    '<td class="bold">' + esc(p.discipline) + '</td>' +
                    '<td><span class="badge gold">' + esc(p.price) + '</span></td>' +
                    '<td><button type="button" class="btn sm primary" data-pick-fee="' + toman + '">ارسال فیش واریزی</button></td>' +
                  '</tr>';
                }).join('')}
              </tbody>
            </table>
          </div>
          <p class="tiny" style="margin-top:12px">پس از واریز شهریه می‌توانید فیش واریزی را همین‌جا ثبت کنید تا برای مدیریت ارسال شود یا در <a href="https://ble.ir/ArsalanDojosportsacademy" target="_blank" rel="noopener noreferrer" class="en" style="color:var(--gold);font-weight:700">@ArsalanDojosportsacademy</a> پیگیری نمایید.</p>
        </div>

        <div class="card">
          <div class="card-head">
            <div class="card-title"><span class="dot" style="background:var(--blue);box-shadow:0 0 10px var(--blue)"></span> ${UI.svg('help', 18)} سوالات متداول</div>
          </div>
          <div id="panelFaq">
            ${(faqData.faqs || []).map(function (f, i) {
              return '<div style="border-bottom:1px solid var(--line-soft);padding:12px 0">' +
                '<div style="font-weight:600;cursor:pointer;font-size:13.5px" data-faq-toggle="' + i + '">' + esc(f.q) + ' ▾</div>' +
                '<div class="small muted" style="margin-top:6px;display:none;line-height:2" data-faq-body="' + i + '">' + esc(f.a) + '</div>' +
              '</div>';
            }).join('')}
          </div>
        </div>
      </div>`;

    if (window.MemberExtras) {
      window.MemberExtras.renderTuitionReceiptSection(box.querySelector('#tuitionReceiptSlot'), {
        paymentData,
        currentPeriod: receiptsData.currentPeriod,
        care: receiptsData.care,
        receipts: receiptsData.receipts || [],
        onSubmitted: () => renderPayment(box)
      });
    }

    box.querySelectorAll('[data-pick-fee]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const inp = box.querySelector('#receiptAmountInput');
        if (inp) {
          inp.value = btn.dataset.pickFee;
          inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
          inp.focus();
        }
      });
    });

    // کپی شماره کارت
    box.querySelectorAll('[data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        navigator.clipboard.writeText(btn.dataset.copy).then(function () {
          toast('شماره کارت کپی شد', 'ok');
        }).catch(function () {
          toast('کپی نشد', 'warn');
        });
      });
    });

    // باز/بسته کردن FAQ
    box.querySelectorAll('[data-faq-toggle]').forEach(function (el) {
      el.addEventListener('click', function () {
        var idx = el.dataset.faqToggle;
        var body = box.querySelector('[data-faq-body="' + idx + '"]');
        body.style.display = body.style.display === 'none' ? 'block' : 'none';
      });
    });
  }

  /* ============================== پشتیبانی ============================== */

  async function renderSupport(box) {
    let faqData;
    try { faqData = await api('/api/faq'); } catch { faqData = { faqs: [] }; }

    box.innerHTML = `
      <div class="stack">
        <div class="card">
          <div class="card-head">
            <div class="card-title"><span class="dot" style="background:var(--green);box-shadow:0 0 10px var(--green)"></span> ${UI.svg('phone', 18)} راه‌های ارتباطی و نشانی باشگاه</div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px, 100%),1fr));gap:16px">
            <div style="text-align:center;padding:24px;background:var(--bg-2);border-radius:16px;border:1px solid var(--line)">
              <div style="margin-bottom:12px;color:var(--purple)">${UI.svg('bale', 34)}</div>
              <h4 style="margin:0 0 8px">کانال رسمی بله باشگاه</h4>
              <p class="muted small" style="margin:0 0 14px">عضویت در کانال رسمی باشگاه ارسلان دوجو</p>
              <a href="https://ble.ir/ArsalanDojosportsacademy" target="_blank" rel="noopener noreferrer" class="btn primary">باز کردن کانال بله</a>
              <div class="en tiny" style="margin-top:10px;color:var(--gold)">@ArsalanDojosportsacademy</div>
            </div>
            <div style="text-align:center;padding:24px;background:var(--bg-2);border-radius:16px;border:1px solid var(--line)">
              <div style="margin-bottom:12px;color:var(--purple)">${UI.svg('phone', 34)}</div>
              <h4 style="margin:0 0 8px">تماس تلفنی</h4>
              <p class="muted small" style="margin:0 0 14px">تماس مستقیم با باشگاه</p>
              <a href="tel:+989016399804" class="btn ghost">تماس بگیرید</a>
              <div class="en tiny" style="margin-top:10px;color:var(--gold)">+989016399804</div>
            </div>
            <div style="text-align:center;padding:24px;background:var(--bg-2);border-radius:16px;border:1px solid var(--line)">
              <div style="margin-bottom:12px;color:var(--purple)">${UI.svg('pin', 34)}</div>
              <h4 style="margin:0 0 8px">نشانی باشگاه</h4>
              <p class="muted small" style="margin:0;line-height:1.85">تهران، باغستان، خادم‌آباد، میدان خاتم‌النبیین، جنب فروشگاه ۷</p>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div class="card-title"><span class="dot" style="background:var(--blue);box-shadow:0 0 10px var(--blue)"></span> ${UI.svg('help', 18)} سوالات متداول</div>
          </div>
          <div id="supportFaq">
            ${(faqData.faqs || []).map(function (f, i) {
              return '<div style="border-bottom:1px solid var(--line-soft);padding:14px 0">' +
                '<div style="font-weight:600;cursor:pointer;font-size:14px" data-sfaq-toggle="' + i + '">' + esc(f.q) + ' ◂</div>' +
                '<div class="small muted" style="margin-top:8px;display:none;line-height:2.2" data-sfaq-body="' + i + '">' + esc(f.a) + '</div>' +
              '</div>';
            }).join('')}
          </div>
        </div>
      </div>`;

    box.querySelectorAll('[data-sfaq-toggle]').forEach(function (el) {
      el.addEventListener('click', function () {
        var idx = el.dataset.sfaqToggle;
        var body = box.querySelector('[data-sfaq-body="' + idx + '"]');
        var isOpen = body.style.display === 'block';
        body.style.display = isOpen ? 'none' : 'block';
        el.textContent = faqData.faqs[idx].q + (isOpen ? ' ◂' : ' ▾');
      });
    });
  }

  /* ============================== پروفایل =============================== */

  function renderProfile(box) {
    box.innerHTML = `
      <div class="split">
        <div class="card">
          <div class="card-head">
            <div class="card-title"><span class="dot"></span> اطلاعات من</div>
            <span class="badge ${ME.has_photo ? 'green' : 'dark'}">${ME.has_photo ? 'عکس ثبت شده' : 'بدون عکس'}</span>
          </div>
          <div class="row wrap" style="gap:14px;padding:12px 14px;border-radius:14px;background:var(--bg-2);border:1px solid var(--line);margin-bottom:16px">
            ${avatar(ME, 'xl')}
            <div class="grow" style="min-width:min(190px, 100%)">
              <div class="bold">عکس پروفایل</div>
              <div class="tiny muted" style="margin-top:4px">عکس ذخیره شده در پنل شما و در پروفایل شاگرد برای مربی نمایش داده می‌شود.</div>
              <div class="row wrap" style="gap:8px;margin-top:10px">
                <label for="profilePhotoInput" class="btn sm primary" id="profilePhotoLabel">${ME.has_photo ? 'تغییر عکس پروفایل' : 'انتخاب و ذخیره عکس'}</label>
                <input type="file" id="profilePhotoInput" accept="image/png,image/jpeg,image/webp" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden">
                ${ME.has_photo ? '<button type="button" class="btn sm ghost" id="viewProfilePhotoBtn">مشاهده عکس</button><button type="button" class="btn sm ghost" id="deleteProfilePhotoBtn">حذف عکس</button>' : ''}
              </div>
            </div>
          </div>
          <form id="profileForm" class="col" style="gap:12px">
            <div class="grid-2">
              <div class="field"><label>نام و نام خانوادگی</label><input name="full_name" value="${esc(ME.full_name)}"></div>
              <div class="field"><label>نام کاربری</label><input class="en" value="${esc(ME.username)}" disabled></div>
            </div>
            <div class="grid-3">
              <div class="field"><label>شماره موبایل</label><input name="phone" class="en" value="${esc(ME.phone || '')}"></div>
              <div class="field"><label>سن</label><input name="age" type="number" min="4" max="90" value="${ME.age || ''}"></div>
              <div class="field"><label>جنسیت</label>
                <select name="gender"><option value="">—</option><option ${ME.gender === 'مرد' ? 'selected' : ''}>مرد</option><option ${ME.gender === 'زن' ? 'selected' : ''}>زن</option></select>
              </div>
            </div>
            <div class="grid-3">
              <div class="field"><label>قد (سانتی‌متر)</label><input name="height_cm" type="number" value="${ME.height_cm || ''}"></div>
              <div class="field"><label>وزن (کیلوگرم)</label><input name="weight_kg" type="number" step="0.1" value="${ME.weight_kg || ''}"></div>
              <div class="field"><label>رشته ورزشی</label>
                <select name="discipline">
                  <option value="">—</option>
                  ${(CFG.disciplines || ['کاراته', 'کراسفیت', 'بوکس', 'ژیمناستیک', 'موی تای']).map((d) => `<option ${(ME.discipline || ME.style) === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="grid-2">
              <div class="field"><label for="pBirthDate">تاریخ دقیق تولد (شمسی)</label><div id="pBirthDateWrap"></div><input id="pBirthDate" name="birth_date" class="en" dir="ltr" placeholder="۱۳۹۰/۰۵/۲۱" maxlength="10" value="${esc(UI.birthDateValue(ME.birth_date))}"></div>
              <div class="field"><label for="pBloodGroup">گروه خونی</label><select id="pBloodGroup" name="blood_group" dir="ltr"><option value="">نامشخص</option>${UI.BLOOD_GROUPS.map(group => `<option ${ME.blood_group === group ? 'selected' : ''}>${group}</option>`).join('')}</select></div>
            </div>
            <div class="grid-2">
              <div class="field"><label for="pEmail">جیمیل (ورود سریع با گوگل)</label><input id="pEmail" name="email" type="email" class="en" dir="ltr" placeholder="example@gmail.com" value="${esc(ME.email || '')}"></div>
              <div class="field"><label>سابقه تمرین</label><input name="experience" value="${esc(ME.experience || '')}"></div>
            </div>
            <div><button class="btn primary" type="submit">ذخیره تغییرات</button></div>
          </form>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head">
              <div class="card-title"><span class="dot" style="background:var(--green);box-shadow:0 0 10px var(--green)"></span> ثبت بیمه ورزشی</div>
              <span class="badge ${ME.has_insurance ? 'green' : 'dark'}">${ME.has_insurance ? 'ثبت شده ✓' : 'ثبت نشده'}</span>
            </div>
            ${ME.has_insurance ? `
              <div style="padding:10px 12px;border-radius:10px;background:var(--bg-2);border:1px solid var(--line);margin-bottom:12px">
                <div class="small bold" style="word-break:break-word">${esc(ME.insurance_file_name || 'فایل بیمه ورزشی')}</div>
                <div class="tiny muted" style="margin-top:4px">${ME.insurance_updated_at ? 'ثبت‌شده: ' + J.timeAgo(ME.insurance_updated_at) : ''}</div>
                <div class="row wrap" style="gap:8px;margin-top:10px">
                  <button type="button" class="btn sm primary" id="viewInsuranceBtn">مشاهده فایل بیمه</button>
                  <button type="button" class="btn sm ghost" id="deleteInsuranceBtn">حذف</button>
                </div>
              </div>` : ''}
            <form id="insuranceForm" class="col" style="gap:10px">
              <div class="field">
                <label for="insuranceFileInput">${ME.has_insurance ? 'جایگزینی فایل بیمه ورزشی (تصویر یا PDF)' : 'فایل کارت بیمه ورزشی (تصویر یا PDF)'}</label>
                <input type="file" id="insuranceFileInput" accept="image/png,image/jpeg,image/webp,application/pdf" required>
              </div>
              <div><button class="btn primary" type="submit" id="insuranceSubmitBtn">ثبت فایل بیمه ورزشی</button></div>
            </form>
            <div style="margin-top:14px;padding:12px 14px;border-radius:12px;background:var(--bg-2);border:1px solid var(--line);display:flex;flex-direction:column;gap:6px">
              <span class="small bold">بیمه نداری؟</span>
              <a href="https://athlete.ifsm.ir" target="_blank" rel="noopener noreferrer" class="small" style="color:var(--gold);font-weight:700;text-decoration:none;word-break:break-word">بیمه - فدراسیون پزشکی ورزشی جمهوری اسلامی ایران - Ifsm.ir ↗</a>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--gold);box-shadow:0 0 10px var(--gold)"></span> تغییر رمز عبور</div></div>
            ${(() => { try { return sessionStorage.getItem('pw_upgrade_hint') === '1'; } catch { return false; } })() ? `
              <div id="pwUpgradeBanner" style="margin-bottom:12px;padding:10px 12px;border-radius:10px;border:1px solid rgba(212,168,83,.45);background:rgba(212,168,83,.12);font-size:12.5px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
                <span>رمز فعلی شما کوتاه‌تر از ۸ کاراکتر است. برای امنیت بهتر حساب، پیشنهاد می‌شود رمز قوی‌تری انتخاب کنید.</span>
                <button type="button" class="btn ghost small" id="dismissPwUpgradeBtn">متوجه شدم</button>
              </div>` : ''}
            <form id="passForm" class="col" style="gap:12px">
              <div class="field"><label>رمز فعلی</label><input type="password" name="current" class="en" required></div>
              <div class="field"><label>رمز جدید (حداقل ۸ حرف)</label><input type="password" name="next" class="en" minlength="8" required></div>
              <div><button class="btn gold" type="submit">تغییر رمز</button></div>
            </form>
          </div>

          <div class="card">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--primary)"></span> دستگاه‌ها و نشست‌های فعال</div></div>
            <div id="memberSessionsBody" class="small muted">در حال بررسی نشست‌ها...</div>
          </div>

          <div class="card">
            <div class="card-head"><div class="card-title"><span class="dot" style="background:var(--green);box-shadow:0 0 10px var(--green)"></span> خلاصه عضویت</div></div>
            <ul class="small muted" style="margin:0;padding-inline-start:18px">
              <li>عضو از: ${J.formatJalali(ME.created_at)}</li>
              ${isKarate(ME.discipline || ME.style) ? `<li>کمربند ثبت‌شده: ${esc(ME.belt || 'ثبت نشده')}</li>` : ''}
            </ul>
          </div>
          <div id="profilePwaSlot"></div>
        </div>
      </div>`;

    const pBirthWrap = box.querySelector('#pBirthDateWrap');
    const pBirthInp = box.querySelector('#pBirthDate');
    if (pBirthWrap && pBirthInp && UI.renderJalaliPicker) {
      pBirthWrap.innerHTML = UI.renderJalaliPicker('_profile_birth_jalali', ME.birth_date || '', { minYear: 1320 });
      const jpHidden = pBirthWrap.querySelector('input[name="_profile_birth_jalali"]');
      if (jpHidden) jpHidden.removeAttribute('name');
      UI.bindJalaliPickers(pBirthWrap);
      pBirthWrap.addEventListener('change', () => {
        const y = pBirthWrap.querySelector('.jp-year')?.value;
        const m = pBirthWrap.querySelector('.jp-month')?.value;
        const d = pBirthWrap.querySelector('.jp-day')?.value;
        if (y && m && d) {
          pBirthInp.value = `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
        }
      });
    }

    if (window.MemberExtras) {
      window.MemberExtras.renderPwaCard(box.querySelector('#profilePwaSlot'), { alwaysShowIfEligible: true });
    }

    function readInsuranceFile(file) {
      return new Promise((resolve, reject) => {
        if (!file) return reject(new Error('فایلی انتخاب نشده است'));
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
        const isImg = /^image\/(png|jpeg|jpg|webp)$/i.test(file.type || '');
        if (!isPdf && !isImg) {
          return reject(new Error('فقط فایل تصویر (PNG، JPG، WEBP) یا PDF مجاز است'));
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('خواندن فایل ناموفق بود'));
        reader.onload = () => {
          const raw = String(reader.result || '');
          if (isPdf) {
            if (raw.length > 2500000) {
              return reject(new Error('حجم فایل PDF نباید بیشتر از ۱.۸ مگابایت باشد'));
            }
            return resolve(raw);
          }
          const img = new Image();
          img.onerror = () => reject(new Error('فایل تصویر معتبر نیست'));
          img.onload = () => {
            const maxDim = 1400;
            let w = img.width;
            let h = img.height;
            if (w > maxDim || h > maxDim) {
              const sc = Math.min(maxDim / w, maxDim / h);
              w = Math.max(1, Math.round(w * sc));
              h = Math.max(1, Math.round(h * sc));
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
            if (dataUrl.length > 2500000) {
              return reject(new Error('حجم تصویر پس از فشرده‌سازی همچنان زیاد است'));
            }
            resolve(dataUrl);
          };
          img.src = raw;
        };
        reader.readAsDataURL(file);
      });
    }

    box.querySelector('#insuranceForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = box.querySelector('#insuranceFileInput');
      const btn = box.querySelector('#insuranceSubmitBtn');
      const file = inp?.files?.[0];
      if (!file) return toast('لطفاً فایل بیمه ورزشی را انتخاب کنید', 'warn');
      if (btn) { btn.disabled = true; btn.textContent = 'در حال ارسال...'; }
      try {
        const fileData = await readInsuranceFile(file);
        const r = await api('/api/me/insurance', {
          method: 'POST',
          body: { file_data: fileData, file_name: file.name || 'insurance-card' }
        });
        ME = r.user;
        toast('فایل بیمه ورزشی در پروفایل ثبت شد', 'ok');
        renderProfile(box);
      } catch (err) {
        toast(err.message, 'warn', 5000);
        if (btn) { btn.disabled = false; btn.textContent = 'ثبت فایل بیمه ورزشی'; }
      }
    });

    const viewInsBtn = box.querySelector('#viewInsuranceBtn');
    if (viewInsBtn) {
      viewInsBtn.addEventListener('click', async () => {
        try {
          const ins = await api('/api/me/insurance');
          if (!ins.file_data) return toast('فایلی پیدا نشد', 'warn');
          if (!/^data:(?:image\/(?:png|jpeg|jpg|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(ins.file_data)) {
            return toast('فرمت فایل بیمه معتبر نیست', 'warn');
          }
          const isPdf = ins.file_data.startsWith('data:application/pdf');
          modal({
            title: 'فایل بیمه ورزشی',
            wide: true,
            body: isPdf
              ? `<div class="stack" style="gap:12px"><p class="small">فایل PDF ثبت‌شده: <b>${esc(ins.file_name || 'insurance.pdf')}</b></p><a href="${esc(ins.file_data)}" download="${esc(ins.file_name || 'insurance.pdf')}" class="btn primary">دانلود / باز کردن فایل PDF</a></div>`
              : `<div style="text-align:center"><img src="${esc(ins.file_data)}" decoding="async" alt="بیمه ورزشی" style="max-width:100%;max-height:70vh;border-radius:12px"></div>`,
            actions: [{ label: 'بستن', class: 'ghost', onClick: closeModal }]
          });
        } catch (err) {
          toast(err.message, 'warn');
        }
      });
    }

    const delInsBtn = box.querySelector('#deleteInsuranceBtn');
    if (delInsBtn) {
      delInsBtn.addEventListener('click', async () => {
        try {
          const r = await api('/api/me/insurance', { method: 'DELETE' });
          ME = r.user;
          toast('فایل بیمه ورزشی حذف شد', 'ok');
          renderProfile(box);
        } catch (err) {
          toast(err.message, 'warn');
        }
      });
    }

    function compressProfilePhoto(file) {
      return new Promise((resolve, reject) => {
        if (!file) return reject(new Error('تصویری انتخاب نشده است'));
        if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type || '')) {
          return reject(new Error('فقط تصویر PNG، JPG یا WEBP مجاز است'));
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('خواندن تصویر ناموفق بود'));
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error('فایل تصویر معتبر نیست'));
          img.onload = () => {
            const maxDim = 720;
            let w = img.width;
            let h = img.height;
            if (w > maxDim || h > maxDim) {
              const sc = Math.min(maxDim / w, maxDim / h);
              w = Math.max(1, Math.round(w * sc));
              h = Math.max(1, Math.round(h * sc));
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
            if (dataUrl.length > 1400000) {
              return reject(new Error('حجم عکس حتی پس از بهینه‌سازی بیش از حد مجاز است'));
            }
            resolve(dataUrl);
          };
          img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      });
    }

    const photoInput = box.querySelector('#profilePhotoInput');
    if (photoInput) {
      photoInput.addEventListener('change', async () => {
        const file = photoInput.files && photoInput.files[0];
        if (!file) return;
        const lbl = box.querySelector('#profilePhotoLabel');
        if (lbl) { lbl.textContent = 'در حال ذخیره...'; }
        try {
          const photoData = await compressProfilePhoto(file);
          const r = await api('/api/me/photo', { method: 'POST', body: { photo_data: photoData } });
          ME = r.user;
          document.getElementById('meAvatar').innerHTML = UI.avatar(ME);
          toast('عکس پروفایل ذخیره شد', 'ok');
          renderProfile(box);
        } catch (err) {
          toast(err.message, 'warn', 5000);
          if (lbl) { lbl.textContent = ME.has_photo ? 'تغییر عکس پروفایل' : 'انتخاب و ذخیره عکس'; }
        }
      });
    }

    const viewPhotoBtn = box.querySelector('#viewProfilePhotoBtn');
    if (viewPhotoBtn) {
      viewPhotoBtn.addEventListener('click', () => {
        const src = `${UI.PATH_PREFIX}/api/me/photo?v=${encodeURIComponent(ME.photo_updated_at || Date.now())}`;
        modal({
          title: 'عکس پروفایل من',
          body: `<div style="text-align:center"><img src="${esc(src)}" alt="${esc(ME.full_name)}" style="max-width:100%;max-height:70vh;border-radius:16px"></div>`,
          actions: [{ label: 'بستن', class: 'ghost', onClick: closeModal }]
        });
      });
    }

    const delPhotoBtn = box.querySelector('#deleteProfilePhotoBtn');
    if (delPhotoBtn) {
      delPhotoBtn.addEventListener('click', async () => {
        try {
          const r = await api('/api/me/photo', { method: 'DELETE' });
          ME = r.user;
          document.getElementById('meAvatar').innerHTML = UI.avatar(ME);
          toast('عکس پروفایل حذف شد', 'ok');
          renderProfile(box);
        } catch (err) {
          toast(err.message, 'warn');
        }
      });
    }

    box.querySelector('#profileForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = {};
      new FormData(e.target).forEach((v, k) => { data[k] = v; });
      try {
        const r = await api('/api/me', { method: 'PUT', body: data });
        ME = r.user;
        document.getElementById('meAvatar').innerHTML = UI.avatar(ME);
        toast('اطلاعات ذخیره شد', 'ok');
        renderProfile(box);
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
        loadMemberSessions();
      } catch (err) { toast(err.message, 'warn', 5000); }
    });

    const sessionsBody = box.querySelector('#memberSessionsBody');
    async function loadMemberSessions() {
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
            ${hasOthers ? '<div><button type="button" class="btn ghost" id="memberRevokeOthersBtn">خروج از همه دستگاه‌های دیگر</button></div>' : ''}
          </div>` : 'نشست فعالی پیدا نشد.';
        sessionsBody.querySelectorAll('[data-revoke-session]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              await api('/api/sessions/' + encodeURIComponent(btn.dataset.revokeSession), { method: 'DELETE' });
              toast('نشست انتخاب‌شده خارج شد', 'ok');
              loadMemberSessions();
            } catch (err) { toast(err.message, 'warn', 5000); }
          });
        });
        const revokeAllBtn = sessionsBody.querySelector('#memberRevokeOthersBtn');
        if (revokeAllBtn) {
          revokeAllBtn.addEventListener('click', async () => {
            try {
              const r = await api('/api/sessions/revoke-others', { method: 'POST', body: {} });
              toast(`${fa(r.removed || 0)} دستگاه دیگر خارج شد`, 'ok');
              loadMemberSessions();
            } catch (err) { toast(err.message, 'warn', 5000); }
          });
        }
      } catch {
        sessionsBody.textContent = 'دریافت لیست دستگاه‌های فعال انجام نشد.';
      }
    }
    loadMemberSessions();
  }

  /* -------------------------------- اعلان‌ها ------------------------------ */

  let bellPending=false;
  async function pollBell() {
    if(bellPending || document.hidden)return;bellPending=true;
    try {
      const [d,ann] = await Promise.all([api('/api/notifications'),api('/api/announcements')]);
      const unreadNews = ann.announcements.filter((a) => !a.read).length;
      const total = d.unread + unreadNews;
      const dot = document.getElementById('bellDot');
      const cntNews = document.getElementById('cntNews');
      if (total > 0) {
        dot.textContent = fa(total);
        dot.classList.remove('hidden');
        cntNews.textContent = fa(unreadNews);
        cntNews.classList.toggle('hidden', unreadNews === 0);
      } else {
        dot.classList.add('hidden');
        cntNews.classList.add('hidden');
      }
    } catch (err) { /* نادیده */ } finally {bellPending=false;}
  }

  async function bellBox() {
    const d = await api('/api/notifications');
    const metaFn = window.MemberExtras ? window.MemberExtras.notifMeta : () => ({ label: 'اعلان', cls: 'dark' });
    modal({
      title: 'اعلان‌های من',
      body: `<div class="drawer-list">${d.notifications.length ? d.notifications.map((n) => {
        const meta = metaFn(n.type);
        return `
        <div class="list-item">
          <span class="badge ${n.read ? 'dark' : meta.cls}">${n.read ? 'خوانده' : esc(meta.label)}</span>
          <div class="grow"><div class="title">${esc(n.title)}</div>${n.body ? `<div class="tiny">${esc(n.body)}</div>` : ''}</div>
          <span class="tiny nowrap">${J.timeAgo(n.created_at)}</span>
        </div>`;
      }).join('') : emptyHTML('اعلانی نداری', UI.svg('bell', 32))}</div>`,
      actions: [
        ...(d.unread ? [{
          label: 'همه را خواندم ✓',
          class: 'primary',
          onClick: async () => {
            await api('/api/notifications/read', { method: 'POST' });
            await pollBell();
            closeModal();
            if (state.view === 'home') switchView('home');
          }
        }] : []),
        { label: 'بستن', class: 'ghost', onClick: closeModal }
      ]
    });
  }
}());
