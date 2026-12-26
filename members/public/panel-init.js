(function () {
  'use strict';

  if ('serviceWorker' in navigator && window.UI) {
    navigator.serviceWorker.register(UI.PATH_PREFIX + '/sw.js', { scope: UI.PATH_PREFIX + '/' }).catch(function () {});
  }

  function showCardSwap() {
    var root = document.getElementById('cardSwapRoot');
    if (root && window.CardSwap && window.CardSwap.mount) {
      root.style.display = 'flex';
      window.CardSwap.mount(root, { auto: true, every: 5 });
    }
  }

  var stackedBarsInstance = null;

  function makeBarsFromAPI(progress, mode) {
    if (mode !== 'Month') return [];
    var names = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
    return Object.keys(progress).map(Number).sort(function (a, b) { return a - b; }).filter(function (month) {
      var row = progress[month];
      return ['endurance', 'strength', 'technique', 'flexibility'].every(function (key) { return Number.isFinite(row[key]); });
    }).map(function (month) {
      var row = progress[month];
      return {
        vals: [row.endurance, row.strength, row.technique, row.flexibility],
        esc: row.sessions,
        label: names[month - 1],
        short: names[month - 1]
      };
    });
  }

  var stackedBarsRequest = 0;
  function loadStackedBarsData(instance, mode) {
    if (!instance || !window.UI) return;
    var request = ++stackedBarsRequest;
    UI.api('/api/progress?year=' + Jalali.toJalali(new Date()).jy).then(function (d) {
      if (request !== stackedBarsRequest) return;
      if (d.ok && d.progress) {
        var bars = makeBarsFromAPI(d.progress, mode);
        instance.render(bars);
      }
    }).catch(function () {
      var el = document.getElementById('stackedBarsRoot');
      if (el) el.textContent = 'دریافت نمودار انجام نشد.';
    });
  }

  var toastStackInstance = null;

  function showStackedBars() {
    var root = document.getElementById('stackedBarsRoot');
    if (root && window.StackedBars && window.StackedBars.mount) {
      stackedBarsInstance = window.StackedBars.mount(root, {
        colour: 'Colour',
        initialMode: 'Month',
        monthlyOnly: true,
        onModeChange: function (mode) {
          loadStackedBarsData(stackedBarsInstance, mode);
        }
      });
      stackedBarsInstance.render([]);
      loadStackedBarsData(stackedBarsInstance, 'Month');
    }
  }

  function showToastStack() {
    var root = document.getElementById('toastStackRoot');
    if (root && window.ToastStack && window.ToastStack.mount && !toastStackInstance) {
      UI.api('/api/notifications').then(function (data) {
        toastStackInstance = window.ToastStack.mount(root, {
          peek: 14,
          gap: 10,
          corner: 16,
          items: data.notifications.slice(0, 3).map(function (n) {
            return { kind: 'info', title: n.title, body: n.body };
          })
        });
      }).catch(function () {
        root.textContent = 'دریافت اعلان‌ها انجام نشد.';
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(showCardSwap, 800);
      setTimeout(showStackedBars, 600);
      setTimeout(showToastStack, 1200);
    });
  } else {
    setTimeout(showCardSwap, 800);
    setTimeout(showStackedBars, 600);
    setTimeout(showToastStack, 1200);
  }
})();
