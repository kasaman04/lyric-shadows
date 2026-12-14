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
    {key:'idiom',title:'フレーズ',sub:'EVERYDAY PHRASES',description:'相づち、恋愛、予定の相談で使える決まり文句を、前後の会話と一緒に聞く。',matches:s=>s.category==='idiom'}
  ];
  window.RealShorts={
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
