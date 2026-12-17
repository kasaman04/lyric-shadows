// Real conversation shorts use the same player, listening ledger and saved list.
(() => {
  'use strict';
  const groups=[
    {key:'random',title:'ランダムチャット',sub:'RANDOM CHAT',description:'初対面から会話が広がる。趣味や暮らし、学び方の話。',matches:s=>s.category==='random'},
    {key:'date',title:'デート',sub:'DATING',description:'ポッドや食事での会話。相手を知り、気持ちや二人のこれからを話す。',matches:s=>s.category==='date'},
    {key:'street',title:'街頭インタビュー',sub:'STREET INTERVIEWS',description:'今日の予定、仕事、日本の印象。街の人の自然な受け答え。',matches:s=>s.category==='street'},
    {key:'daily',title:'日常の掛け合い',sub:'EVERYDAY CONVERSATIONS',description:'家族の雑談や、ちょっとしたすれ違い。日常で使う英語。',matches:s=>s.category==='daily'},
    {key:'would-negative',title:'Would have の否定形',sub:'WOULDN’T HAVE',description:'「知っていたら電話に出なかったのに」など、違う状況ならしなかったことを伝える。',matches:s=>s.category==='phrase'&&s.form==='negative'},
    {key:'would-question',title:'Would have の疑問形',sub:'WOULD YOU HAVE…?',description:'「あなたならどうした？」など、過去の出来事について相手に尋ねる。',matches:s=>s.category==='phrase'&&s.form==='question'},
    {key:'that',title:'関係代名詞 that',sub:'RELATIVE CLAUSES',description:'「完璧じゃない人」「今話している相手」を英語でどう言う？ 主格と目的格を10本ずつ聞き比べる。',matches:s=>s.category==='that'},
    {key:'omission',title:'関係代名詞の省略',sub:'OMITTED RELATIVE PRONOUNS',description:'「私が言ったこと」「探していた人」など、名詞の後ろに主語と動詞がそのまま続く会話。',matches:s=>s.category==='omission'},
    {key:'idiom',title:'フレーズ',sub:'EVERYDAY PHRASES',description:'相づち、恋愛、予定の相談で使える決まり文句を、前後の会話と一緒に聞く。',matches:s=>s.category==='idiom'},
    {key:'pattern',title:'30型',sub:'30 CONVERSATION PATTERNS',description:'日常会話で使う30の型を、違う場面で2回ずつ聞き比べる。',matches:s=>s.category==='pattern'}
  ];
  window.RealShorts={
    collection(key) {
      const group = groups.find(g => g.key === key);
      if (group) return { title: group.title, scenes: (window.REAL_SHORT_SCENES || []).filter(group.matches) };
    },
    library(){return window.MovieStudy.library({scenes:window.REAL_SHORT_SCENES||[],collections:groups,portrait:true});},
    open(options){
      window.MovieStudy.open({...options,kind:'shorts',scenes:window.REAL_SHORT_SCENES||[],
        filters:[...groups.map(g=>({key:g.key,label:g.title,matches:g.matches})),
          {key:'phrase',label:'Would have（否定形・疑問形）',matches:s=>s.category==='phrase'},
          {key:'all',label:'すべてのジャンル',matches:()=>true}],
        captionModes:['both','en','ja','off'],storageKey:'real-shorts-work',playerHash:'shorts-player',homeHash:'shorts',backLabel:'リアル英会話の一覧に戻る'});
    }
  };
})();
