(() => {
  'use strict';

  const DAY = 86400000;
  const START = '2026-12-14'; // Monday of the first, partial week
  const start = Date.parse(START);
  const japanDay = now => new Date(now + 9 * 3600000).toISOString().slice(0, 10);
  const plan = [
    '毎日、フレーズ集から1つ覚えて声に出し、AIかオンライン英会話で使う',
    '毎日、あいさつにひと言添えて、自分から英語で会話を始める',
    '毎日、自己紹介を英語で30秒話して、相手にも1つ質問する',
    '毎日、好きなものとその理由を英語で伝えて、相手の好みも聞く',
    '毎日、今日の予定を英語で話して、相手の予定も聞く',
    '毎日、昨日の出来事を英語で3文話して、質問に1つ答える',
    '毎日、英語で相づちを打って、相手の話をもう少し詳しく聞く',
    '毎日、英語で聞き返して、聞き取れた内容が合っているか確かめる',
    '毎日、カフェで注文する練習をして、サイズや好みも英語で伝える',
    '毎日、買い物の場面で値段を聞き、希望の色やサイズを英語で伝える',
    '毎日、英語で道を聞き、教わった行き方を自分の言葉で確認する',
    '毎日、タクシーで行き先を伝えて、料金か所要時間を英語で聞く',
    '毎日、英語で友達を食事に誘って、時間と場所を一緒に決める',
    '毎日、英語で誘いを断って、理由と別の候補日を伝える',
    '毎日、困ったことを英語で説明して、相手に手助けを頼む',
    '毎日、英語で授業の質問を1つして、答えを自分の言葉で言い直す',
    '毎日、最近あったこととその時の気持ちを英語で1分話す',
    '毎日、好きな曲や映画を英語で紹介して、相手のおすすめも聞く',
    '毎日、身近な話題で自分の意見と理由を英語で話し、相手の意見を聞く',
    '毎日、英語で相手の話に質問を2つ重ねて、3分間会話する',
    '毎日、知らない単語を別の英語で説明しながら、5分間会話する',
    '毎日、台本を見ずに英語で5分間、週末の過ごし方を話し合う',
    '毎日、フィリピンで初めて会う人と英語で7分間話す練習をする',
    '毎日、英語で話題を1回変えながら、日常の話を10分間続ける',
    '毎日、英語で10分間会話し、言えなかったひと言を練習して使い直す',
    '毎日、英語で質問と相づちを交え、台本なしで12分間会話する',
    '毎日、AIかオンライン英会話で、台本を見ずに英語で15分間雑談する'
  ];

  function weekOf(now, offset = 0) {
    const today = japanDay(now);
    const index = Math.floor((Date.parse(today) - start) / (7 * DAY)) + offset;
    const dates = Array.from({ length: 7 }, (_, i) =>
      new Date(start + (7 * index + i) * DAY).toISOString().slice(0, 10));
    return { today, index, dates, preset: plan[Math.max(0, Math.min(index, plan.length - 1))] };
  }

  // Only merge the fields the user touched. A retry sets a date explicitly, never toggles it.
  function applyChanges(previous, changes, now) {
    const today = japanDay(now);
    const invalid = () => { throw Object.assign(new Error('目標または達成日が正しくありません。'), { status: 400 }); };
    const validDay = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= START && date <= today &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
    const record = value => value && typeof value === 'object' && !Array.isArray(value);
    if (!record(changes) || !record(changes.goals) || !record(changes.days)) invalid();
    const goals = { ...previous?.goals }, days = { ...previous?.days };
    for (const [date, text] of Object.entries(changes.goals)) {
      if (!validDay(date) || new Date(date).getUTCDay() !== 1 ||
          typeof text !== 'string' || !text.trim() || text.length > 80) invalid();
      goals[date] = text.trim();
    }
    for (const [date, done] of Object.entries(changes.days)) {
      if (!validDay(date) || typeof done !== 'boolean') invalid();
      if (done) days[date] = true;
      else delete days[date];
    }
    return { goals, days };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { applyChanges, weekOf };
    return;
  }

  function createStore(id, onChange) {
    const key = 'weeklyGoals:v1:' + id;
    const url = '/api/pet/' + encodeURIComponent(id) + '/weekly-goals';
    let cache;
    try { cache = JSON.parse(localStorage.getItem(key)); } catch {}
    const empty = () => ({ goals: {}, days: {} });
    let saved = cache?.saved || empty();
    const pending = cache?.pending || empty();
    const hasChanges = () => Object.keys(pending.goals).length || Object.keys(pending.days).length;
    let syncing = false, retry, local = true, failed = false;

    function persist() {
      try {
        localStorage.setItem(key, JSON.stringify({ saved, pending }));
        local = true;
      } catch { local = false; }
      onChange();
    }

    async function sync() {
      if (syncing) return;
      clearTimeout(retry);
      syncing = true;
      const sent = hasChanges() ? JSON.stringify(pending) : null;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          ...(sent && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: sent, keepalive: true })
        });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!result.goals || !result.days) throw new Error();
        saved = result;
        if (sent) {
          // Preserve edits made while this request was in flight.
          for (const [field, values] of Object.entries(JSON.parse(sent))) {
            for (const [date, value] of Object.entries(values)) {
              if (pending[field][date] === value) delete pending[field][date];
            }
          }
        }
        failed = false;
        persist();
      } catch {
        failed = true;
        onChange();
      } finally {
        clearTimeout(timeout);
        syncing = false;
        if (hasChanges()) retry = setTimeout(sync, failed ? 30000 : 0);
      }
    }

    window.addEventListener('online', sync);
    if (hasChanges()) sync();
    return {
      sync,
      get: (field, date) => pending[field][date] ?? saved[field][date],
      set(field, date, value) {
        pending[field][date] = value;
        persist();
        sync();
      },
      message() {
        if (hasChanges() && !local) return failed ? '保存できませんでした。通信と空き容量をご確認ください。' : '保存中…';
        if (!failed) return '';
        return hasChanges() ? 'この端末に保存済みです。接続後に同期します。' : '最新の記録を取得できませんでした。';
      }
    };
  }
  window.WeeklyGoals = { weekOf, createStore };
})();
