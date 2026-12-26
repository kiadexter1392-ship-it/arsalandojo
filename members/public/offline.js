(function () {
  'use strict';

  var retryBtn = document.getElementById('retryBtn');
  var pill = document.getElementById('netPill');
  var note = document.getElementById('netStatusNote');
  if (retryBtn) {
    retryBtn.addEventListener('click', function () {
      location.reload();
    });
  }
  window.addEventListener('online', function () {
    if (pill) pill.textContent = 'اتصال برقرار شد';
    if (note) note.textContent = 'در حال بارگذاری مجدد صفحه...';
    setTimeout(function () { location.reload(); }, 400);
  });
})();
