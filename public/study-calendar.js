(() => {
  'use strict';

  const DAY = 24 * 60 * 60 * 1000;
  const TOTAL = 365;

  // Use Japanese calendar days even when the phone changes time zones.
  function countdown(date, now) {
    const departure = Date.parse(date + 'T00:00:00+09:00');
    const days = Math.ceil((departure - now) / DAY);
    const remaining = Math.max(0, Math.min(TOTAL, days));
    return {
      remaining,
      elapsed: TOTAL - remaining,
      departureToday: days === 0,
      nextMidnight: departure - (days - 1) * DAY
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { countdown };
    return;
  }

  const dialog = document.getElementById('studyCalendar');
  const date = dialog.querySelector('time');
  const dateLabel = new Date(date.dateTime).toLocaleDateString('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short'
  });
  const map = dialog.querySelector('.calendar-map');
  const count = dialog.querySelector('.calendar-count');
  const arrival = dialog.querySelector('.calendar-arrival');
  const dots = [];
  let rollover;

  function refresh() {
    clearTimeout(rollover);
    if (!dialog.open || document.hidden) return;

    const now = Date.now();
    const { remaining, elapsed, departureToday, nextMidnight } = countdown(date.dateTime, now);
    dialog.querySelector('h2 span').textContent = remaining ? 'フィリピン留学まで' : 'フィリピン留学';
    count.hidden = !remaining;
    count.querySelector('strong').textContent = remaining;
    arrival.hidden = !!remaining;
    arrival.classList.toggle('is-departure', departureToday);
    arrival.textContent = departureToday ? '今日、出発！' : '出発日を過ぎました';
    date.textContent = dateLabel + (remaining ? ' 出発' : '');
    map.setAttribute('aria-label', '残り' + remaining + '日、経過' + elapsed + '日');
    dots.forEach((dot, i) => {
      dot.className = i < elapsed ? 'is-past' : i === elapsed ? 'is-today' : '';
    });

    if (remaining || departureToday) {
      rollover = setTimeout(refresh, nextMidnight - now);
    }
  }

  function open() {
    if (dialog.open) return;
    if (!dots.length) {
      for (let i = 0; i < TOTAL; i++) dots.push(document.createElement('i'));
      map.prepend(...dots);
    }
    dialog.setAttribute('aria-modal', 'true');
    dialog.showModal();
    refresh();
  }

  dialog.querySelector('.calendar-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    clearTimeout(rollover);
    dialog.removeAttribute('aria-modal');
    // A home refresh may have replaced the original trigger while the dialog was open.
    if (document.activeElement === document.body || dialog.contains(document.activeElement)) {
      document.querySelector('.calendar-entry')?.focus({ preventScroll: true });
    }
  });
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', refresh);
  window.StudyCalendar = { open };
})();
