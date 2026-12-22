(() => {
  'use strict';

  const DAY = 86400000;
  const START = '2026-12-14'; // Monday of the first, partial week
  const start = Date.parse(START);
  const japanDay = now => new Date(now + 9 * 3600000).toISOString().slice(0, 10);
  // Ranges use the original library order, including clips hidden after repeated listening.
  const real = (work, text, start = 0, end) => ({ work, text, start, end });
  const phrase = (category, text) => ({ category, text });
  const plan = [
    real('idiom', "「フレーズ」前半10本を一周。毎日1つ音読し、I'll pass. でAIの誘いを断って別の日を提案する。", 0, 10),
    real('idiom', "後半10本で「フレーズ」全20本を一周。毎日1つ使い、It's not the end of the world. などで友達を励ます。", 10, 20),
    real('pattern', '「30型」61〜65を各2本見る。毎日 It looks like … で、空模様を見てこの後の天気を予想する。', 0, 10),
    real('pattern', '「30型」66〜70を各2本見る。毎日 I just found out … で、新しく知ったことを話す。', 10, 20),
    real('pattern', '「30型」71〜75を各2本見る。毎日 Do you remember when …? で友達と思い出話をする。', 20, 30),
    real('pattern', "「30型」76〜80を各2本見る。毎日 If I were you, I'd … で、友達の相談に答える。", 30, 40),
    real('pattern', '「30型」81〜85を各2本見る。毎日 Can I get …? を使って、カフェで注文する練習をする。', 40, 50),
    real('pattern', '86〜90で「30型」全60本を一周。毎日 What are you up to …? で相手に予定を聞き、自分の予定も話す。', 50, 60),
    real('would-negative', "Would have の否定形10本を一周。毎日 I wouldn't have … で「自分ならしなかったこと」を話す。"),
    real('would-question', 'Would have の疑問形10本を一周。毎日 What would you have done? と聞き、答えをさらに掘り下げる。'),
    { movie: 'sunset', sceneId: 'sunset-vienna', text: '映画「あの日、ウィーンに来た？」をまねて、毎日 I would have … で待ち合わせに行けなかった日の話をする。' },
    real('that', '関係代名詞 that の20本を一周。毎日 someone that … や something that … で人や物を説明し、当ててもらう。'),
    real('omission', '関係代名詞の省略20本を一周。毎日 something I really want to do を使って留学中にしたいことを話す。'),
    phrase('who', '「会話フレーズ」で who の会話を毎日2つ聞き、a friend who … で友達を1人紹介する。'),
    phrase('where', 'where の会話を毎日2つ音読する。a place where … でお気に入りの店を紹介し、相手のおすすめも聞く。'),
    phrase('how', 'how の会話を毎日2つ聞く。Show me how … と頼み、料理や勉強のやり方を教え合う。'),
    phrase('as soon as', 'as soon as の会話を毎日2つ音読する。空港に着いたら何をするか、迎えに来る友達と相談する。'),
    phrase('in case', 'in case の会話を毎日2つ聞く。雨や飛行機の遅れに備えて何を持っていくか英語で相談する。'),
    phrase('even though', 'even though の会話を毎日2つ音読する。「忙しいのに続けていること」を話し、相手にも聞く。'),
    real('street', '「街頭インタビュー」の質問に毎日1つ、動画を止めて自分の言葉で答える。AIにも同じ質問をして3分話す。'),
    real('random', '「ランダムチャット」の質問を毎日1つまねる。What I like about … is … で趣味の話を5分続ける。'),
    real('daily', '「日常の掛け合い」を毎日1本まねる。I was like … でそのときの自分の反応を伝え、5分間雑談する。'),
    real('date', '「デート」の会話から毎日1つ質問を借りる。I respect that. で相手の考えを受け止め、初対面の会話を7分続ける。'),
    real('pattern', '「30型」から毎日3つ選ぶ。What are you up to …? で週末の予定を聞き、英語で10分間、旅行を計画する。', 50, 60),
    real('would-question', "毎日 Would you have …? と質問し、I would have … と I wouldn't have … の両方を使って10分話す。"),
    real('idiom', '毎日「フレーズ」から2つ、「30型」から2つ選び、台本なしで12分雑談する。言えなかったひと言を最後に言い直す。'),
    real('pattern', '毎日「フレーズ」1つ・「30型」2つ・would have を使い、AIかオンライン英会話で台本なしで15分間雑談する。')
  ];

  function lessonClips(lesson, scenes) {
    const clips = scenes.slice(lesson.start, lesson.end);
    // Offer the named example first, without changing swipe order in the player.
    const mentioned = scene => lesson.text.includes(scene.title.replace(/^\d+\s+/, ''));
    return clips.sort((a, b) => Number(mentioned(b)) - Number(mentioned(a)));
  }

  function weekOf(now, offset = 0) {
    const today = japanDay(now);
    const index = Math.floor((Date.parse(today) - start) / (7 * DAY)) + offset;
    const dates = Array.from({ length: 7 }, (_, i) =>
      new Date(start + (7 * index + i) * DAY).toISOString().slice(0, 10));
    const lesson = plan[Math.max(0, Math.min(index, plan.length - 1))];
    return { today, index, dates, preset: lesson.text, lesson };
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
    module.exports = { applyChanges, weekOf, lessonClips };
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
      events: () => saved.events || {},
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
  window.WeeklyGoals = { weekOf, createStore, lessonClips };
})();
