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

  const card = dialog.querySelector('.week-card');
  const editor = document.getElementById('goalEditor');
  const prompt = document.getElementById('goalPrompt');
  const field = editor.querySelector('textarea');
  const save = editor.querySelector('[value="confirm"]');
  const weekdays = '月火水木金土日';
  const monthDay = date => Number(date.slice(5, 7)) + '/' + Number(date.slice(8));
  const previous = card.querySelector('.week-prev');
  const next = card.querySelector('.week-next');
  const lessonButton = card.querySelector('.week-lesson');
  let store, week, openLesson, offset = 0;

  const days = Array.from(weekdays, (label, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'dialog');
    button.append(label, document.createElement('span'));
    button.addEventListener('click', () => {
      const date = week.dates[i];
      const done = !!store.get('days', date);
      prompt.querySelector('#goalDay').textContent = Number(date.slice(5, 7)) + '月' + Number(date.slice(8)) + '日（' + label + '）';
      prompt.querySelector('#goalQuestion').textContent = done ? '達成を取り消しますか？' : '目標を達成しましたか？';
      prompt.querySelector('#goalDescription').textContent = goal();
      prompt.querySelector('[value="cancel"]').textContent = done ? '戻る' : 'NO';
      prompt.querySelector('[value="confirm"]').textContent = done ? '取り消す' : '✓ YES';
      prompt.querySelector('form').onsubmit = event => {
        if (event.submitter?.value === 'confirm') store.set('days', date, !done);
      };
      prompt.showModal();
    });
    return button;
  });
  card.querySelector('.week-days').append(...days);

  function goal() {
    return store.get('goals', week.dates[0]) ?? week.preset;
  }

  function renderLesson() {
    if (!week || !dialog.open) return;
    lessonButton.hidden = true;
    // A custom goal might be unrelated to this week's recommended exercise.
    if (goal() !== week.preset) return;
    const { lesson } = week;
    let name, progress;
    if (lesson.category) {
      name = '会話フレーズ · ' + lesson.category;
    } else {
      let scenes;
      if (lesson.movie) {
        name = '映画 · ビフォア・サンセット';
        scenes = window.MOVIE_SCENES.filter(scene => scene.id === lesson.sceneId);
      } else {
        const group = window.RealShorts.collection(lesson.work);
        if (!group) return;
        name = 'リアル · ' + group.title;
        scenes = window.WeeklyGoals.lessonClips(lesson, group.scenes);
      }
      if (!scenes.length) return;
      progress = window.MovieStudy.lessonProgress(scenes);
    }
    lessonButton.querySelector('.week-lesson-name').textContent = name;
    lessonButton.querySelector('.week-lesson-progress').textContent = progress
      ? (progress.watched === progress.total ? '✓ ' : '視聴 ') + progress.watched + '/' + progress.total + '本'
      : '練習する';
    lessonButton.disabled = !!progress && !progress.sceneId;
    lessonButton.onclick = () => {
      dialog.close();
      openLesson(lesson, progress?.sceneId);
    };
    lessonButton.hidden = false;
  }
  window.addEventListener('movie-progress-change', renderLesson);

  function renderWeek() {
    if (!week || !dialog.open) return;
    const { dates, today, index } = week;
    card.querySelector('h3 span').textContent = offset ? '週の目標' : '今週の目標';
    card.querySelector('.week-range span').textContent = monthDay(dates[0]) + ' 〜 ' + monthDay(dates[6]);
    previous.hidden = index <= 0;
    next.hidden = !offset;
    card.querySelector('.week-text').textContent = goal();
    renderLesson();
    card.querySelector('.week-score strong').textContent = dates.filter(d => store.get('days', d)).length;
    card.querySelector('.week-status').textContent = store.message();
    days.forEach((button, i) => {
      const d = dates[i];
      const done = !!store.get('days', d);
      button.disabled = d > today;
      button.setAttribute('aria-current', d === today ? 'date' : 'false');
      button.setAttribute('aria-pressed', String(done));
      button.setAttribute('aria-label', monthDay(d) + '（' + weekdays[i] + '）' + (done ? ' 達成済み' : ''));
      button.querySelector('span').textContent = Number(d.slice(8));
    });
  }

  function showWeek(value, now = Date.now()) {
    offset = value;
    week = window.WeeklyGoals.weekOf(now, offset);
    renderWeek();
  }
  previous.addEventListener('click', () => showWeek(offset - 1));
  next.addEventListener('click', () => showWeek(offset + 1));
  card.querySelector('.week-edit').addEventListener('click', () => {
    const [monday] = week.dates;
    editor.querySelector('h3').textContent = offset ? monthDay(monday) + 'の週の目標を編集' : '今週の目標を編集';
    field.value = goal();
    save.disabled = false;
    editor.querySelector('.goal-reset').onclick = () => {
      field.value = week.preset;
      save.disabled = false;
      field.focus();
    };
    editor.querySelector('form').onsubmit = event => {
      if (event.submitter?.value === 'confirm' && field.value.trim()) store.set('goals', monday, field.value.trim());
    };
    editor.showModal();
  });
  field.addEventListener('input', () => { save.disabled = !field.value.trim(); });
  for (const modal of [editor, prompt]) {
    modal.addEventListener('click', event => { if (event.target === modal) modal.close(); });
  }

  function refresh() {
    clearTimeout(rollover);
    if (!dialog.open || document.hidden) return;

    const now = Date.now();
    showWeek(offset, now);
    store.sync();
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

    rollover = setTimeout(refresh, nextMidnight - now);
  }

  function open() {
    if (dialog.open) return;
    if (!dots.length) {
      for (let i = 0; i < TOTAL; i++) dots.push(document.createElement('i'));
      map.prepend(...dots);
    }
    dialog.setAttribute('aria-modal', 'true');
    offset = 0;
    dialog.showModal();
    dialog.scrollTop = 0;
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
  window.StudyCalendar = {
    initialize(id, onOpenLesson) {
      store = window.WeeklyGoals.createStore(id, renderWeek);
      openLesson = onOpenLesson;
    },
    open
  };
})();
