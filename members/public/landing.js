(function () {
  'use strict';

  /* ── Copy to Clipboard + Toast ── */
  window.doCopy = function (btn, num) {
    navigator.clipboard.writeText(num).then(function () {
      btn.textContent = 'کپی شد ✓';
      btn.style.background = 'rgba(74,222,128,0.2)';
      showToast('شماره کارت با موفقیت کپی شد', 'ok');
      setTimeout(function () { btn.textContent = 'کپی'; btn.style.background = ''; }, 2500);
    }).catch(function () {
      showToast('کپی ناموفق بود', 'warn');
    });
  };

  function showToast(msg, type) {
    var box = document.getElementById('toastBox');
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.remove(); }, 3500);
  }

  /* ── Calm Hero Preview Switcher ── */
  var pvImg = document.getElementById('heroPreviewImg');
  var pvTitle = document.getElementById('heroPreviewTitle');
  var pvSub = document.getElementById('heroPreviewSub');
  document.querySelectorAll('.hero-pill-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.hero-pill-btn').forEach(function (b) {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      var src = btn.getAttribute('data-img');
      if (pvImg && src) {
        pvImg.style.opacity = '0.25';
        pvImg.style.transform = 'scale(0.94)';
        setTimeout(function () {
          pvImg.src = src;
          pvImg.alt = (btn.getAttribute('data-title') || '') + ' در باشگاه ارسلان دوجو';
          pvImg.style.opacity = '1';
          pvImg.style.transform = '';
        }, 120);
      }
      if (pvTitle) pvTitle.textContent = btn.getAttribute('data-title') || '';
      if (pvSub) pvSub.textContent = btn.getAttribute('data-sub') || '';
    });
  });

  /* ── Click Ripple on Buttons ── */
  document.addEventListener('pointerdown', function (ev) {
    var target = ev.target && ev.target.closest ? ev.target.closest('.btn, .hero-pill-btn, .auth-tab') : null;
    if (!target) return;
    var rect = target.getBoundingClientRect();
    var size = Math.max(rect.width, rect.height);
    var dot = document.createElement('span');
    dot.className = 'btn-ripple';
    dot.style.width = dot.style.height = size + 'px';
    dot.style.left = (ev.clientX - rect.left - size / 2) + 'px';
    dot.style.top = (ev.clientY - rect.top - size / 2) + 'px';
    target.appendChild(dot);
    setTimeout(function () { if (dot.parentNode) dot.remove(); }, 580);
  });

  /* ── Smooth Scroll Reveal for Sections ── */
  var sections = document.querySelectorAll('section.section, section.auth-section');
  if ('IntersectionObserver' in window) {
    sections.forEach(function (sec) { sec.classList.add('reveal'); });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.02 });
    sections.forEach(function (sec) { io.observe(sec); });
  }

  /* ── Mobile Menu ── */
  var menuBtn = document.getElementById('menuBtn');
  var navLinks = document.getElementById('navLinks');
  if (menuBtn && navLinks) {
    menuBtn.addEventListener('click', function () {
      navLinks.classList.toggle('open');
      menuBtn.textContent = navLinks.classList.contains('open') ? '✕' : '☰';
    });
    navLinks.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () { navLinks.classList.remove('open'); menuBtn.textContent = '☰'; });
    });
  }

  /* ── Auth Tabs ── */
  var loginForm = document.getElementById('loginForm');
  var registerForm = document.getElementById('registerForm');
  var tabLogin = document.getElementById('tabLogin');
  var tabRegister = document.getElementById('tabRegister');
  var errorMsgEl = document.getElementById('errorMsg');

  function showAuthMsg(msg, isInfo) {
    if (!errorMsgEl) return;
    if (!msg) {
      errorMsgEl.classList.add('hidden');
      errorMsgEl.textContent = '';
      return;
    }
    errorMsgEl.textContent = msg;
    errorMsgEl.style.background = isInfo ? 'rgba(212,168,83,0.14)' : 'rgba(255,107,94,0.1)';
    errorMsgEl.style.borderColor = isInfo ? 'rgba(212,168,83,0.45)' : 'rgba(255,107,94,0.3)';
    errorMsgEl.style.color = isInfo ? '#f5d487' : '#ff6b5e';
    errorMsgEl.classList.remove('hidden');
  }

  function showAuth(which) {
    var isLogin = which === 'login';
    loginForm.classList.toggle('hidden', !isLogin);
    registerForm.classList.toggle('hidden', isLogin);
    tabLogin.classList.toggle('active', isLogin);
    tabRegister.classList.toggle('active', !isLogin);
    if (window.__dojoSyncNow) window.__dojoSyncNow();
  }
  tabLogin.addEventListener('click', function () { showAuthMsg(''); showAuth('login'); });
  tabRegister.addEventListener('click', function () { showAuthMsg(''); showAuth('register'); });

  /* ── Coach Link & Web Google Sign-In Setup ── */
  var webGoogleClientId = '';
  var webGoogleInitialized = false;

  function showWebGoogleError(msg) {
    var errEl = document.getElementById('dojo-google-auth-error');
    if (errEl) {
      errEl.style.display = 'block';
      errEl.textContent = msg;
    }
  }

  function initWebGoogleSignIn(clientId) {
    if (window.AndroidDojoBridge) return;
    if (!clientId || webGoogleInitialized) return;
    var attempts = 0;
    function tryMount() {
      if (window.AndroidDojoBridge || webGoogleInitialized) return;
      if (window.google && window.google.accounts && window.google.accounts.id) {
        webGoogleInitialized = true;
        try {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: function (response) {
              if (response && response.credential) {
                window.__dojoHandleGoogleIdToken(response.credential);
              } else {
                showWebGoogleError('پاسخ معتبری از گوگل دریافت نشد؛ دوباره تلاش کنید.');
              }
            },
            error_callback: function (err) {
              var code = (err && err.type) ? String(err.type) : '';
              if (code === 'popup_closed') return;
              showWebGoogleError('پنجره ورود گوگل در این دامنه باز نشد؛ مطمئن شوید نشانی سایت در بخش Authorized JavaScript origins کنسول گوگل ثبت شده است یا با نام کاربری وارد شوید.');
            },
            ux_mode: 'popup',
            use_fedcm_for_prompt: true
          });
          var webBtnHost = document.getElementById('dojo-google-web-btn');
          var fallbackBtn = document.getElementById('dojo-google-auth-btn');
          if (webBtnHost) {
            var parentW = webBtnHost.parentElement ? webBtnHost.parentElement.clientWidth : 340;
            var w = Math.max(200, Math.min(400, parentW || 340));
            window.google.accounts.id.renderButton(webBtnHost, {
              type: 'standard',
              theme: 'outline',
              size: 'large',
              text: 'continue_with',
              shape: 'rectangular',
              logo_alignment: 'left',
              locale: 'fa',
              width: w
            });
            webBtnHost.style.display = 'flex';
            if (fallbackBtn) fallbackBtn.style.display = 'none';
          }
        } catch (e) {
          webGoogleInitialized = false;
          showWebGoogleError('راه‌اندازی ورود گوگل با خطا مواجه شد؛ لطفاً با نام کاربری و رمز عبور وارد شوید.');
        }
        return;
      }
      attempts += 1;
      if (attempts < 40) setTimeout(tryMount, 250);
    }
    tryMount();
  }

  var fallbackGoogleBtn = document.getElementById('dojo-google-auth-btn');
  if (fallbackGoogleBtn) {
    fallbackGoogleBtn.addEventListener('click', function () {
      if (window.AndroidDojoBridge && typeof window.AndroidDojoBridge.requestGoogleSignIn === 'function') {
        var lbl = document.getElementById('dojo-google-auth-label');
        if (lbl) lbl.textContent = 'در حال باز کردن حساب گوگل...';
        window.AndroidDojoBridge.requestGoogleSignIn();
        return;
      }
      if (window.google && window.google.accounts && window.google.accounts.id) {
        if (!webGoogleInitialized && webGoogleClientId) initWebGoogleSignIn(webGoogleClientId);
        try {
          window.google.accounts.id.prompt(function (notification) {
            if (notification && (notification.isNotDisplayed && notification.isNotDisplayed())) {
              showWebGoogleError('مرورگر یا تنظیمات دامنه اجازهٔ باز کردن ورود گوگل را نداد. نشانی سایت باید در Authorized JavaScript origins کنسول گوگل ثبت شود؛ فعلاً می‌توانید با نام کاربری و رمز عبور وارد شوید.');
            }
          });
        } catch (_) {
          showWebGoogleError('ورود گوگل در این مرورگر در دسترس نیست؛ لطفاً با نام کاربری و رمز عبور وارد شوید.');
        }
        return;
      }
      showWebGoogleError('سرویس ورود گوگل در مرورگر بارگذاری نشد؛ اتصال اینترنت یا مسدودکننده مرورگر را بررسی کنید و یا با نام کاربری وارد شوید.');
    });
  }

  UI.loadConfig().then(function (cfg) {
    if (cfg && cfg.googleClientId) {
      webGoogleClientId = String(cfg.googleClientId);
      initWebGoogleSignIn(webGoogleClientId);
    }
  }).catch(function () {});

  /* ── Register Jalali Date Picker (two-way synced with #rBirthDate) & Honours Showcase Strip ── */
  var birthWrap = document.getElementById('rBirthDateWrap');
  var rBirthInp = document.getElementById('rBirthDate');
  if (birthWrap && rBirthInp && window.UI && window.UI.renderJalaliPicker) {
    birthWrap.innerHTML = UI.renderJalaliPicker('_birth_jalali', '', { minYear: 1320 });
    var jpHidden = birthWrap.querySelector('input[name="_birth_jalali"]');
    if (jpHidden) jpHidden.removeAttribute('name');
    UI.bindJalaliPickers(birthWrap);
    birthWrap.addEventListener('change', function () {
      var y = birthWrap.querySelector('.jp-year')?.value;
      var m = birthWrap.querySelector('.jp-month')?.value;
      var d = birthWrap.querySelector('.jp-day')?.value;
      if (y && m && d) {
        rBirthInp.value = y + '/' + String(m).padStart(2, '0') + '/' + String(d).padStart(2, '0');
      }
    });
  }

  (function loadHonoursShowcase() {
    var strip = document.getElementById('honorsStrip');
    var btnLeft = document.getElementById('honorsScrollLeft');
    var btnRight = document.getElementById('honorsScrollRight');
    if (btnLeft && strip) btnLeft.addEventListener('click', function () { strip.scrollBy({ left: -320, behavior: 'smooth' }); });
    if (btnRight && strip) btnRight.addEventListener('click', function () { strip.scrollBy({ left: 320, behavior: 'smooth' }); });
    if (!strip || !window.UI) return;
    fetch(UI.PATH_PREFIX + '/api/honours-showcase').then(function (r) { return r.json(); }).then(function (d) {
      var list = (d && Array.isArray(d.items)) ? d.items : ((d && Array.isArray(d.honours)) ? d.honours : []);
      if (!list.length) {
        strip.innerHTML = '<div class="honors-card"><div class="honors-card-title">ویترین افتخارات مربیان</div><div class="honors-card-meta">مربیان و مدیریت باشگاه پس از ثبت افتخارات در این بخش نمایش داده می‌شوند.</div></div>';
        return;
      }
      function safeHttpsUrl(raw) {
        try {
          var u = new URL(String(raw || ''));
          return (u.protocol === 'https:' && !u.username && !u.password) ? u.href : '';
        } catch (_) { return ''; }
      }
      strip.innerHTML = list.map(function (h) {
        var safeVideo = safeHttpsUrl(h.video_url);
        var noteText = h.honours || h.bio || h.note || '';
        return '<article class="honors-card">' +
          '<span class="honors-card-badge">' + UI.esc(h.discipline || h.medal || 'افتخار باشگاه') + '</span>' +
          '<div class="honors-card-title">' + UI.esc(h.title || 'افتخار مربی') + '</div>' +
          '<div class="honors-card-meta">' + UI.esc(h.coach_name || 'مربی باشگاه') + (h.year ? ' · سال ' + UI.fa(h.year) : '') + '</div>' +
          (noteText ? '<div class="honors-card-note">' + UI.esc(noteText) + '</div>' : '') +
          (safeVideo ? '<a class="btn btn-ghost" style="margin-top:10px;display:inline-flex;font-size:12px;padding:6px 12px" href="' + UI.esc(safeVideo) + '" target="_blank" rel="noopener noreferrer">مشاهده ویدیو</a>' : '') +
        '</article>';
      }).join('');
    }).catch(function () {
      strip.innerHTML = '<div class="honors-card"><div class="honors-card-title">ویترین افتخارات مربیان</div><div class="honors-card-meta">قهرمانی‌ها و مدارک مربیگری تیم ارسلان دوجو</div></div>';
    });
  })();

  /* ── Pricing CardStack (vanilla JS) & Tuition Payment Modal ── */
  var paymentPayload = {
    baleLink: 'https://ble.ir/ArsalanDojosportsacademy',
    baleChannelId: '@ArsalanDojosportsacademy',
    supportPhone: '+989016399804',
    pricing: []
  };

  fetch(UI.PATH_PREFIX + '/api/payment').then(function (r) { return r.json(); }).then(function (d) {
    if (!d.ok) return;
    if (d.baleLink) paymentPayload.baleLink = d.baleLink;
    if (d.baleChannelId) paymentPayload.baleChannelId = d.baleChannelId;
    if (d.supportPhone) paymentPayload.supportPhone = d.supportPhone;
    if (Array.isArray(d.pricing)) paymentPayload.pricing = d.pricing;
    var cards = (d.pricing || []).map(function (p) {
      return { discipline: p.discipline, price: p.price };
    });
    var root = document.getElementById('cardStackRoot');
    if (root && window.CardStack && window.CardStack.mount) {
      window.CardStack.mount(root, { cards: cards });
    }
  }).catch(function () {});

  function flushAndroidCookies() {
    try {
      if (window.AndroidDojoBridge) {
        if (typeof window.AndroidDojoBridge.flushCookies === 'function') {
          window.AndroidDojoBridge.flushCookies();
        } else if (typeof window.AndroidDojoBridge.onPortalGoogleLoginComplete === 'function') {
          window.AndroidDojoBridge.onPortalGoogleLoginComplete();
        }
      }
    } catch (_) {}
  }

  function getPostLoginTarget(defaultPath) {
    try {
      if (sessionStorage.getItem('arslan_post_login_view') === 'payment') {
        sessionStorage.removeItem('arslan_post_login_view');
        return UI.PATH_PREFIX + '/panel?view=payment';
      }
    } catch (_) {}
    return UI.PATH_PREFIX + (defaultPath || '/panel');
  }

  var sessionCheckInFlight = false;
  function redirectIfLoggedIn() {
    if (sessionCheckInFlight || !window.UI) return;
    sessionCheckInFlight = true;
    UI.api('/api/me').then(function (me) {
      if (me && me.ok && me.user) {
        flushAndroidCookies();
        location.replace(getPostLoginTarget('/panel'));
      }
    }).catch(function () {}).finally(function () {
      sessionCheckInFlight = false;
    });
  }
  redirectIfLoggedIn();
  window.addEventListener('pageshow', function (ev) {
    if (ev && ev.persisted) redirectIfLoggedIn();
  });
  window.addEventListener('online', redirectIfLoggedIn);

  function parsePricingToman(item) {
    if (item && Number.isFinite(Number(item.priceNum)) && Number(item.priceNum) > 0) {
      return Number(item.priceNum) * 1000;
    }
    var faDigits = String((item && item.price) || item || '').replace(/[۰-۹]/g, function (ch) {
      return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch));
    });
    var num = Number(faDigits.replace(/[^0-9]/g, ''));
    return Number.isFinite(num) && num > 0 ? num * 1000 : '';
  }

  function openTuitionPaymentModal() {
    if (!window.UI || !UI.modal) return;
    var baleUrl = paymentPayload.baleLink || 'https://ble.ir/ArsalanDojosportsacademy';
    var baleId = paymentPayload.baleChannelId || '@ArsalanDojosportsacademy';

    var bodyHtml =
      '<div class="payment-modal-card">' +
        '<div style="font-weight:700;font-size:15px">۱. کانال بله باشگاه (مدیریت)</div>' +
        '<div style="font-size:13px;color:var(--text-light);line-height:1.7">پس از واریز شهریه به یکی از شماره کارت‌های بالا، می‌توانید فیش واریزی را در فرم پایین ثبت کنید یا از طریق کانال بله باشگاه پیگیری نمایید:</div>' +
        '<div class="payment-modal-bale-id">' +
          '<span dir="ltr" style="font-weight:700;font-family:ui-monospace,monospace">' + UI.esc(baleId) + '</span>' +
          '<button type="button" class="btn btn-ghost" id="copyBaleIdBtn" style="padding:6px 12px;font-size:12px">کپی آیدی</button>' +
        '</div>' +
        '<a href="' + UI.esc(baleUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-gold btn-full" style="text-align:center">باز کردن کانال بله باشگاه (' + UI.esc(baleId) + ')</a>' +
      '</div>' +
      '<div class="payment-modal-card" id="landingReceiptBox">' +
        '<div style="font-weight:700;font-size:15px">۲. ارسال فیش واریزی در سایت</div>' +
        '<div style="font-size:13px;color:var(--muted)">در حال بررسی وضعیت ورود شما...</div>' +
      '</div>';

    UI.modal({
      title: 'ارسال فیش واریزی شهریه',
      body: bodyHtml,
      actions: [{ label: 'بستن', class: 'ghost', onClick: UI.closeModal }],
      onMount: function (overlay) {
        var copyBtn = overlay.querySelector('#copyBaleIdBtn');
        if (copyBtn) {
          copyBtn.addEventListener('click', function () {
            navigator.clipboard.writeText(baleId).then(function () {
              copyBtn.textContent = 'کپی شد ✓';
              showToast('آیدی کانال بله باشگاه کپی شد', 'ok');
            }).catch(function () {
              showToast('کپی ناموفق بود', 'warn');
            });
          });
        }

        var box = overlay.querySelector('#landingReceiptBox');
        if (!box) return;

        UI.api('/api/me').then(function (me) {
          if (!me || !me.user) throw new Error('unauth');
          var pricingList = paymentPayload.pricing || [];
          var optionsHtml = pricingList.map(function (p) {
            var toman = parsePricingToman(p);
            return '<option value="' + UI.esc(String(toman)) + '">' + UI.esc(p.discipline) + ' (' + UI.esc(p.price) + ')</option>';
          }).join('');
          var defaultAmount = pricingList.length ? parsePricingToman(pricingList[0]) : '';

          box.innerHTML =
            '<div style="font-weight:700;font-size:15px">۲. ارسال فیش واریزی برای ' + UI.esc(me.user.full_name || me.user.username) + '</div>' +
            '<form id="landingReceiptForm" style="display:flex;flex-direction:column;gap:10px">' +
              (pricingList.length
                ? '<div class="form-group"><label for="landingPlanSelect">انتخاب رشته</label><select id="landingPlanSelect">' + optionsHtml + '<option value="">مبلغ دلخواه</option></select></div>'
                : '') +
              '<div class="form-row" style="margin-bottom:0">' +
                '<div class="form-group"><label for="landingAmount">مبلغ (تومان) *</label><input id="landingAmount" name="amount_toman" type="number" min="10000" required value="' + UI.esc(String(defaultAmount)) + '" dir="ltr"></div>' +
                '<div class="form-group"><label for="landingTrack">شماره پیگیری (اختیاری — صدور خودکار)</label><input id="landingTrack" name="tracking_code" dir="ltr" placeholder="خالی بگذارید تا خودکار صادر شود"></div>' +
              '</div>' +
              '<div class="form-group"><label for="landingCard4">۴ رقم آخر کارت (اختیاری)</label><input id="landingCard4" name="card_last4" maxlength="4" dir="ltr" placeholder="6279"></div>' +
              '<button type="submit" class="btn btn-gold btn-full">ارسال فیش واریزی</button>' +
              '<a href="' + UI.esc(UI.PATH_PREFIX + '/panel?view=payment') + '" class="btn btn-ghost btn-full" style="text-align:center;font-size:13px">باز کردن بخش پرداخت شهریه در پنل</a>' +
            '</form>';

          var planSel = box.querySelector('#landingPlanSelect');
          var amountInp = box.querySelector('#landingAmount');
          if (planSel && amountInp) {
            planSel.addEventListener('change', function () {
              if (planSel.value) amountInp.value = planSel.value;
            });
          }

          var form = box.querySelector('#landingReceiptForm');
          if (form) {
            form.addEventListener('submit', function (ev) {
              ev.preventDefault();
              var submitBtn = form.querySelector('button[type="submit"]');
              if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'در حال ثبت...'; }
              var jNow = window.Jalali ? window.Jalali.toJalali(new Date()) : { jy: 1405, jm: 1 };
              var payload = {
                year: jNow.jy,
                month: jNow.jm,
                amount_toman: Number(form.amount_toman.value),
                tracking_code: form.tracking_code.value.trim(),
                card_last4: form.card_last4.value.trim() || null
              };
              UI.api('/api/tuition/receipts', { method: 'POST', body: payload }).then(function (res) {
                var tc = res && res.receipt && res.receipt.tracking_code ? (' (کد پیگیری: ' + res.receipt.tracking_code + ')') : '';
                showToast('فیش واریزی برای بررسی مدیریت ثبت شد ✓' + tc, 'ok');
                UI.closeModal();
              }).catch(function (err) {
                showToast((err && err.message) || 'خطا در ثبت فیش', 'warn');
                if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'ارسال فیش واریزی'; }
              });
            });
          }
        }).catch(function () {
          box.innerHTML =
            '<div style="font-weight:700;font-size:15px">۲. ارسال فیش واریزی در پنل کاربری</div>' +
            '<div style="font-size:13px;color:var(--text-light);line-height:1.7">برای ثبت فیش واریزی داخل پنل کاربری، ابتدا وارد حساب خود شوید تا مستقیماً به فرم ارسال فیش هدایت شوید.</div>' +
            '<button type="button" class="btn btn-ghost btn-full" id="goLoginPaymentBtn">ورود و رفتن به فرم ارسال فیش واریزی</button>';

          var loginGoBtn = box.querySelector('#goLoginPaymentBtn');
          if (loginGoBtn) {
            loginGoBtn.addEventListener('click', function () {
              try { sessionStorage.setItem('arslan_post_login_view', 'payment'); } catch (_) {}
              UI.closeModal();
              showAuth('login');
              var authSec = document.getElementById('auth');
              if (authSec && authSec.scrollIntoView) {
                authSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
              setTimeout(function () {
                var u = document.getElementById('lUser');
                if (u) u.focus();
              }, 260);
            });
          }
        });
      }
    });
  }

  var openPaymentBtn = document.getElementById('openPaymentBtn');
  if (openPaymentBtn) {
    openPaymentBtn.addEventListener('click', openTuitionPaymentModal);
  }

  /* ── Password Visibility Toggle (Eye Icon) ── */
  document.querySelectorAll('[data-toggle-password]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var targetId = btn.getAttribute('data-toggle-password');
      var input = targetId ? document.getElementById(targetId) : null;
      if (!input) return;
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      btn.setAttribute('aria-label', show ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور');
    });
  });

  /* ── Live Registration Password Checklist (matches shared/security.js) ── */
  var COMMON_WEAK_PASSWORDS = new Set([
    '12345678', '123456789', '1234567890', '87654321', '987654321',
    '00000000', '11111111', '22222222', '33333333', '44444444',
    '55555555', '66666666', '77777777', '88888888', '99999999',
    'password', 'password1', 'password12', 'password123', 'pass1234',
    'qwerty12', 'qwerty123', 'qwertyui', 'asdfghjk', 'zxcvbnm1',
    'admin123', 'admin1234', 'root1234', 'letmein1', 'welcome1',
    'abc12345', 'abcdef12', 'abcdefgh', 'iloveyou', '1q2w3e4r',
    'arsalan1', 'arsalan12', 'arsalan123', 'karate12', 'karate123',
    'dojo1234', 'dojo12345', 'iran1234', 'iran12345', 'tehran123'
  ]);

  function isSequentialRun(str) {
    var s = String(str || '').toLowerCase();
    var asc = '0123456789abcdefghijklmnopqrstuvwxyz';
    var desc = 'zyxwvutsrqponmlkjihgfedcba9876543210';
    return asc.indexOf(s) !== -1 || desc.indexOf(s) !== -1;
  }

  var rPassInput = document.getElementById('rPass');
  var rPass2Input = document.getElementById('rPass2');
  var rUserInput = registerForm ? registerForm.querySelector('[name="username"]') : null;
  var pwRulesList = document.getElementById('pwRules');

  function updatePwRules() {
    if (!pwRulesList || !rPassInput) return;
    var pw = rPassInput.value || '';
    var pw2 = rPass2Input ? (rPass2Input.value || '') : '';
    var uname = rUserInput ? String(rUserInput.value || '').trim().toLowerCase() : '';
    var hasPw = pw.length > 0;
    var lower = pw.trim().toLowerCase();

    var results = {
      length: pw.length >= 8 && pw.length <= 512,
      common: hasPw && !COMMON_WEAK_PASSWORDS.has(lower),
      repeat: hasPw && !/^(.)\1+$/.test(pw),
      sequential: hasPw && !(pw.length <= 12 && isSequentialRun(pw)),
      username: hasPw && !(uname.length >= 4 && (lower === uname || lower.indexOf(uname) !== -1)),
      match: hasPw && pw2.length > 0 && pw === pw2
    };

    Object.keys(results).forEach(function (key) {
      var item = pwRulesList.querySelector('[data-rule="' + key + '"]');
      if (item) item.classList.toggle('met', Boolean(results[key]));
    });
  }

  if (rPassInput) rPassInput.addEventListener('input', updatePwRules);
  if (rPass2Input) rPass2Input.addEventListener('input', updatePwRules);
  if (rUserInput) rUserInput.addEventListener('input', updatePwRules);
  updatePwRules();

  /* ── Google Sign-In directly into Member /panel (or pre-filled Register) ── */
  window.__dojoHandleGoogleIdToken = function (idToken) {
    if (!idToken) return;
    showAuthMsg('در حال بررسی حساب گوگل و ورود به پنل...', true);
    if (window.__dojoSetGoogleState) {
      window.__dojoSetGoogleState(false, true, '', '');
    }
    UI.api('/api/auth/google', { method: 'POST', body: { idToken: idToken } })
      .then(function (data) {
        if (data && data.registered) {
          showToast('ورود انجام شد، در حال انتقال به پنل...', 'ok');
          flushAndroidCookies();
          setTimeout(function () {
            location.href = getPostLoginTarget(data.redirect || '/panel');
          }, 180);
          return;
        }
        var email = (data && data.email) ? String(data.email) : '';
        var name = (data && data.name) ? String(data.name) : '';
        showAuth('register');
        var emailInput = document.getElementById('rEmail') || registerForm.querySelector('[name="email"]');
        var nameInput = registerForm.querySelector('[name="full_name"]');
        var userInput = registerForm.querySelector('[name="username"]');
        if (emailInput && email) emailInput.value = email;
        if (nameInput && name && !nameInput.value) nameInput.value = name;
        showAuthMsg(
          email
            ? ('جیمیل ' + email + ' هنوز ثبت‌نام نشده است. لطفاً ثبت‌نام را کامل کنید تا وارد پنل شوید و دفعه بعد با دکمه «ادامه با گوگل» مستقیم وارد شوید.')
            : 'این حساب گوگل هنوز ثبت‌نام نشده است. لطفاً ابتدا ثبت‌نام کنید.',
          true
        );
        if (window.__dojoSetGoogleState) {
          window.__dojoSetGoogleState(true, false, email, '');
        }
        var authSec = document.getElementById('auth');
        if (authSec && authSec.scrollIntoView) {
          authSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        setTimeout(function () {
          if (nameInput && !nameInput.value) nameInput.focus();
          else if (userInput && !userInput.value) userInput.focus();
        }, 220);
      }).catch(function (err) {
        var msg = (err && err.message) ? err.message : 'خطا در ورود با گوگل';
        showAuthMsg(msg, false);
        showToast(msg, 'warn');
        if (window.__dojoSetGoogleState) {
          window.__dojoSetGoogleState(false, false, '', msg);
        }
      });
  };

  /* ── Login ── */
  loginForm.addEventListener('submit', function (e) {
    e.preventDefault();
    showAuthMsg('');
    var btn = document.getElementById('loginBtn');
    btn.disabled = true; btn.textContent = '...';
    var password = document.getElementById('lPass')?.value || '';
    var taleInput = loginForm.querySelector('input[name="tale"]');
    UI.api('/api/login', {
      method: 'POST',
      body: {
        username: document.getElementById('lUser').value,
        password: password,
        tale: taleInput ? taleInput.value : ''
      }
    }).then(function (data) {
      if (data && data.password_upgrade_recommended) {
        try { sessionStorage.setItem('pw_upgrade_hint', '1'); } catch (_) {}
      }
      showToast('وارد حساب شدید', 'ok');
      flushAndroidCookies();
      setTimeout(function () { location.href = getPostLoginTarget('/panel'); }, 300);
    }).catch(function (err) {
      showToast(err.message, 'warn');
      btn.disabled = false; btn.textContent = 'ورود';
    });
  });

  /* ── Register ── */
  registerForm.addEventListener('submit', function (e) {
    e.preventDefault();
    showAuthMsg('');
    var data = {};
    new FormData(this).forEach(function (v, k) { data[k] = v; });
    if (data.password !== data.password2) { showToast('تکرار رمز مطابقت ندارد', 'warn'); return; }
    var btn = document.getElementById('registerBtn');
    btn.disabled = true; btn.textContent = '...';
    UI.api('/api/register', { method: 'POST', body: data })
      .then(function () {
        showToast('حساب شما ساخته شد', 'ok');
        flushAndroidCookies();
        setTimeout(function () { location.href = getPostLoginTarget('/panel'); }, 350);
      }).catch(function (err) {
        showAuthMsg(err.message, false);
        showToast(err.message, 'warn');
        btn.disabled = false; btn.textContent = 'ثبت‌نام و ورود به پنل';
      });
  });

  /* ── Bank card flip & copy (no inline onclick handlers) ── */
  document.querySelectorAll('.bank-card-wrap').forEach(function (card) {
    card.addEventListener('click', function () {
      this.classList.toggle('flipped');
    });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.classList.toggle('flipped'); }
    });
  });
  document.querySelectorAll('.bank-copy[data-copy-card]').forEach(function (btn) {
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      window.doCopy(btn, btn.getAttribute('data-copy-card') || '');
    });
  });

  /* ── Service Worker registration for offline support ── */
  if ('serviceWorker' in navigator && window.UI) {
    navigator.serviceWorker.register(UI.PATH_PREFIX + '/sw.js', { scope: UI.PATH_PREFIX + '/' }).catch(function () {});
  }
})();
