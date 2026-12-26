(function () {
  'use strict';

  var errorMsg = document.getElementById('errorMsg');
  var loginForm = document.getElementById('loginForm');
  var twoFaForm = document.getElementById('coachTwoFaForm');
  var twoFaTokenInput = document.getElementById('coachTwoFaToken');
  var twoFaCodeInput = document.getElementById('coachTwoFaCode');
  var twoFaCancelBtn = document.getElementById('coachTwoFaCancel');
  var registerForm = document.getElementById('coachRegisterForm');
  var tabLogin = document.getElementById('coachTabLogin');
  var tabRegister = document.getElementById('coachTabRegister');
  var titleEl = document.getElementById('loginTitle');
  var params = new URLSearchParams(location.search);

  function showErr(text) {
    if (!errorMsg) return;
    if (!text) {
      errorMsg.textContent = '';
      errorMsg.classList.add('hidden');
      return;
    }
    errorMsg.textContent = text;
    errorMsg.classList.remove('hidden');
  }

  function setMode(mode) {
    var isReg = mode === 'register';
    var is2fa = mode === '2fa';
    if (loginForm) loginForm.classList.toggle('hidden', isReg || is2fa);
    if (registerForm) registerForm.classList.toggle('hidden', !isReg);
    if (twoFaForm) twoFaForm.classList.toggle('hidden', !is2fa);
    if (tabLogin) {
      tabLogin.classList.toggle('active', !isReg);
      tabLogin.setAttribute('aria-selected', String(!isReg));
    }
    if (tabRegister) {
      tabRegister.classList.toggle('active', isReg);
      tabRegister.setAttribute('aria-selected', String(isReg));
    }
    if (titleEl) {
      titleEl.textContent = is2fa ? 'تأیید دومرحله‌ای مربی' : (isReg ? 'ثبت‌نام مربی با کد مخصوص' : 'ورود مربی');
    }
    showErr('');
    if (is2fa && twoFaCodeInput) {
      setTimeout(function () { twoFaCodeInput.focus(); }, 60);
    }
  }

  if (tabLogin) tabLogin.addEventListener('click', function () { setMode('login'); });
  if (tabRegister) tabRegister.addEventListener('click', function () { setMode('register'); });
  if (twoFaCancelBtn) {
    twoFaCancelBtn.addEventListener('click', function () {
      if (twoFaTokenInput) twoFaTokenInput.value = '';
      if (twoFaCodeInput) twoFaCodeInput.value = '';
      setMode('login');
    });
  }

  var inviteParam = params.get('invite');
  if (inviteParam) {
    setMode('register');
    var invEl = document.getElementById('regInviteCode');
    if (invEl) invEl.value = inviteParam.trim();
  }
  var twoFaParam = params.get('2fa');
  if (twoFaParam && twoFaTokenInput && twoFaForm) {
    twoFaTokenInput.value = twoFaParam.trim();
    setMode('2fa');
  }
  var err = params.get('error');
  if (err) showErr(err);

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

  var coachSessionChecking = false;
  function redirectIfCoachLoggedIn() {
    if (coachSessionChecking || !window.UI) return;
    coachSessionChecking = true;
    UI.api('/api/me').then(function (me) {
      if (me && me.ok && me.user) {
        flushAndroidCookies();
        location.replace('dashboard');
      }
    }).catch(function () {}).finally(function () {
      coachSessionChecking = false;
    });
  }
  redirectIfCoachLoggedIn();
  window.addEventListener('pageshow', function (ev) {
    if (ev && ev.persisted) redirectIfCoachLoggedIn();
  });
  window.addEventListener('online', redirectIfCoachLoggedIn);

  if (loginForm) {
    loginForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      showErr('');
      var btn = loginForm.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        var payload = Object.fromEntries(new FormData(loginForm));
        var res = await fetch('api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload)
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || 'ورود انجام نشد');
        }
        if (data.requires_2fa && data.challengeToken) {
          if (twoFaTokenInput) twoFaTokenInput.value = data.challengeToken;
          if (twoFaCodeInput) twoFaCodeInput.value = '';
          setMode('2fa');
          return;
        }
        if (data.password_upgrade_recommended) {
          try { sessionStorage.setItem('pw_upgrade_hint', '1'); } catch (_) {}
        }
        flushAndroidCookies();
        location.href = (data.redirect || 'dashboard').replace(/^\/+/, '');
      } catch (e) {
        showErr(e.message || 'خطا در ورود');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  if (twoFaForm) {
    twoFaForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      showErr('');
      var btn = twoFaForm.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        var res = await fetch('api/login/2fa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            challengeToken: twoFaTokenInput ? twoFaTokenInput.value : '',
            code: twoFaCodeInput ? twoFaCodeInput.value.trim() : ''
          })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || 'کد تأیید نامعتبر است');
        }
        flushAndroidCookies();
        location.href = (data.redirect || 'dashboard').replace(/^\/+/, '');
      } catch (e) {
        showErr(e.message || 'خطا در تأیید کد');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  if (registerForm) {
    registerForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      showErr('');
      var btn = document.getElementById('coachRegisterBtn');
      if (btn) btn.disabled = true;
      try {
        var payload = Object.fromEntries(new FormData(registerForm));
        var res = await fetch('api/register-coach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload)
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || 'ثبت‌نام انجام نشد');
        }
        flushAndroidCookies();
        location.href = (data.redirect || 'dashboard').replace(/^\/+/, '');
      } catch (e) {
        showErr(e.message || 'خطا در ثبت‌نام');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  if (window.UI && UI.loadConfig) UI.loadConfig().catch(function () {});
})();
