import { $,root,api,esc,icon,clock,ib,image,avatar,header,modal,toast,records } from './ui.js';
import { Call } from './call.js';
import { goal,plays,done,progress,archived,listenPass } from './progress.js';
import { correctionCard,correct,showCorrections,closeCorrections,voiceCorrections,cancelCorrections } from './corrections.js';
import { mobile,enroll,revoke } from './ui.js';

const cast=await fetch('cast.json').then(r=>r.json());
const person=id=>cast.find(p=>p.id===id)||cast[2];
let config={},error='',historyList=[],storage=true;
let prefs=JSON.parse(localStorage.getItem('speaking-options')||'{}');
let p=person(prefs.person),call,current,index=0,player,url,tab='chat',savedOnly=false;
const pending=new Set();
const date=t=>new Date(t).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const writePrefs=()=>localStorage.setItem('speaking-options',JSON.stringify({...prefs,person:p.id}));
try{config=await api('config')}catch(e){error=e.message}
try{historyList=(await records('getAll')).sort((a,b)=>b.at-a.at)}catch{storage=false}
async function save(r){
  if(r.demo || r.deleted)return;
  try{await records('put',r)}catch{storage=false;toast('保存できません。この画面を閉じると記録が消える場合があります。')}
}
function screen(html,keep=false){
  closeCorrections();
  player?.pause();
  if(url)URL.revokeObjectURL(url);
  url=player=null;
  root.className='';
  root.innerHTML=html;
  if(!keep)window.scrollTo(0,0);
}
function finishPlay(r,item){
  if(current!==r||r.deleted||r.demo||done(item))return false;
  item.reviewPlays=plays(item)+1;
  save(r);
  if(!done(item)){
    $('.play-count').textContent=progress(item);
    return false;
  }
  if(archived(r)){
    savedOnly=false;
    home('list');
    toast(`${goal}回の復習が終わりました。「完了済み」から聞き直せます。`);
  }else{
    summary(r);
    toast(`このミニ会話は${goal}回の復習が終わりました。`);
  }
  return true;
}
function historyEntry(r){
  const label=r.items?r.items.filter(i=>!done(i)).length+'件の復習':pending.has(r.id)?'振り返り中…':'未作成';
  return `<button class="entry" data-do="open" data-id="${r.id}">${avatar(person(r.person))}<span><strong>${person(r.person).name}　${clock(r.duration)}</strong><small>${date(r.at)} ・ ${archived(r)?'復習完了':r.editClips?.length?'会話 '+progress(r):label}</small></span>${r.saved?icon('save'):''}${icon('right')}</button>`;
}
function home(which=tab,keep=false){
  current=null;
  tab=which;
  const chat=tab==='chat';
  const list=historyList.filter(r=>!savedOnly||r.saved);
  const rows=list.filter(r=>!archived(r)),finished=list.filter(archived);
  screen(header('スピーキング','home',ib('settings','settings','設定'))+`
    <nav><button data-do="chat" aria-pressed="${chat}">${icon('chat')} 会話</button><button data-do="list" aria-pressed="${!chat}">${icon('book')} 復習</button></nav>
    ${!storage?'<p class="warn">このブラウザでは履歴を保存できません。</p>':''}
    ${chat?`<h1>今日は誰と話す？</h1>
      <div class="grid">${cast.map(c=>`<button class="card" data-do="pick" data-id="${c.id}" aria-pressed="${c===p}"><img src="${image(c)}" alt=""><span>${c.name}<small>${c.role}</small></span><b>${icon('check')}</b></button>`).join('')}</div>
      <div class="launch"><button class="primary" data-do="prepare">${icon('phone')} ${p.name}と話す</button>
      <button class="link" data-do="demo">無料の画面デモを見る</button></div>`:
    `<div class="row"><h1>これまでの会話</h1><button data-do="filter" aria-pressed="${savedOnly}" class="pill">${icon('save')} 保存済み</button></div>
    ${rows.map(historyEntry).join('')||(finished.length?`<p class="accent">${icon('check')} すべての会話を復習しました</p>`:`<section class="empty">${icon('book')}<h2>${savedOnly?'保存した会話はありません':'まだ復習はありません'}</h2><p>通話後、ここから教材を開けます。</p><button class="pill" data-do="chat">相手を選ぶ</button></section>`)}
    ${finished.length?`<details class="completed"><summary>完了済み（${finished.length}）</summary>${finished.map(historyEntry).join('')}</details>`:''}
    <p class="mutedtext">このブラウザに保存されます。サイトデータを消すと履歴も削除されます。</p>`}`,keep);
}
function select(key,label,options,value){
  return `<label>${label}<select id="${key}">${options.map(([v,name])=>`<option value="${v}" ${v===value?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`;
}
function settings(){
  modal('通話の設定',`
  ${select('model','会話モデル',(config.models||['gpt-realtime-2.1-mini','gpt-realtime-2.1']).map(v=>[v,v.endsWith('mini')?'Realtime 2.1 mini':'Realtime 2.1']),prefs.model)}
  ${select('speed','話す速さ',[[0,'相手に合わせる'],[.85,'ゆっくり'],[1,'ふつう'],[1.1,'速め']],prefs.speed)}
  ${select('hint','自動ヒント',[[-1,'相手に合わせる'],[4,'4秒後'],[6,'6秒後'],[9,'9秒後'],[0,'手動のみ']],prefs.hint??-1)}
  ${select('voice',p.name+'の声',(config.voices||[p.voice]).map(v=>[v,v+(v===p.voice?'（標準）':'')]),prefs.voices?.[p.id]||p.voice)}
  <p>声は相手ごとに保存します。速さと自動ヒントは全員共通です。復習音声には別の声を使います。</p>
  <button class="primary" data-do="apply">設定を保存</button>
  ${config.phone?'<p class="accent">このスマホは自動認証が有効です。</p>':''}
  ${config.owner && !config.phone && mobile?'<button class="link" data-do="enroll">このスマホを自動認証に登録</button>':''}
  ${config.owner?'<button class="link" data-do="revoke">スマホの自動認証を解除</button>':''}
  ${config.owner&&!config.phone?'<button class="link" data-do="lock">この端末の通話利用を解除</button>':config.locked?'<button class="link" data-do="prepare">専用コードを入力</button>':''}`);
}
function unlock(){
  modal('スピーキングの利用設定',`
  <p>通話と復習には有料APIを使用します。本人用の専用コードを入力してください。入力だけでは通話は始まりません。</p>
  <form id="accessForm">
    <label for="accessCode">専用コード</label>
    <input type="password" id="accessCode" maxlength="48" required autocomplete="off" placeholder="専用コードを貼り付け">
    <p class="warn" role="alert" id="accessError"></p>
    ${mobile?`<label class="remember"><input type="checkbox" id="rememberPhone" checked>このスマホだけ次回から入力を省く</label>
    <p>登録できるのは1台のブラウザだけです。サイトデータを消すと再登録が必要です。チェックを外すと30日間有効です。</p>`:'<p>このブラウザで30日間有効です。設定からいつでも解除できます。</p>'}
    <button type="submit" class="primary">このブラウザで利用する</button>
  </form>
  <button class="link" data-do="demo">画面デモを試す（無音・無料）</button>`);
  $('#accessForm').onsubmit=async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const btn=form.querySelector('button');
    btn.disabled=true;
    try{
      const remember=form.querySelector('#rememberPhone')?.checked;
      config=await api('unlock',{code:form.querySelector('#accessCode').value.trim()});
      form.reset();
      if(remember){
        try{config=await enroll();toast('このスマホを登録しました。次回から自動認証します。')}
        catch(e){
          $('#sheet').close();
          return modal('専用コードを確認しました',`<p class="warn">${esc(e.message)}</p><p>今回は30日間有効です。設定からスマホ登録をやり直せます。</p><button class="primary" data-do="settings">設定を開く</button>`);
        }
      }
      if($('#sheet').open && form.isConnected){
        $('#sheet').close();
        if(tab==='list')home('list');else prepare();
      }
    }catch(e){form.querySelector('#accessError').textContent=e.message}
    finally{btn.disabled=false}
  };
}
function prepare(){
  if(config.locked)return unlock();
  modal(p.name+'と話す',`
    <div class="profile">${avatar(p)}<div><b>${p.role}</b> <small>${p.level}</small><p>${p.topics}</p></div></div>
    <p>最初の3秒はあなたの番です。何も言わなければ${p.name}から話しかけます。返事は短めです。詳しく聞きたいときは「Tell me more.」と伝えてください。</p>
    <p>「どういう意味？」「What does that mean?」か右上の本のボタンで、英文と訳を確認できます。</p>
    ${config.openai?`<div class="notice">${esc(prefs.model||config.models[0])} ・ ${esc(prefs.voices?.[p.id]||p.voice)}<p>AI音声です。マイク音声と同じ相手の過去の要約をOpenAIに送ります。通話、文字起こし、ヒント、終了時の自動復習にAPI料金がかかります。</p>
    <p>「日本語」を押すと相手への送話が止まり、日本語の音声と直前の会話をOpenAIに送って英訳します（API料金あり）。英訳が出たら自分の声で話してください。</p>
    <p>「戻る」で聞き直せるよう、相手の音声は通話中だけ端末で保持します。「英＆日 字幕」をオンにすると翻訳にもAPI料金がかかります。</p>
    <p>赤い「終了」を押したときだけ、文字起こしをこのブラウザに保存します。OpenAIで全発言の添削と復習を作成し、長い会話は複数回に分けて処理します。左上の矢印や通信切断では保存しません。</p></div>
    <button class="primary" data-do="start">${icon('phone')} 通話を開始</button>`:`<p class="warn">${esc(error||'サーバーに OPENAI_API_KEY が設定されていません。')}</p>`}
    <button class="link" data-do="demo">画面デモを試す（無音・無料）</button>`);
}
function start(demo){
  const memory=historyList.filter(r=>r.person===p.id && r.memory).slice(0,3).reverse().map(r=>date(r.at)+' '+r.memory).join('\n');
  const opts={model:prefs.model,voice:prefs.voices?.[p.id],speed:prefs.speed,hint:prefs.hint,memory};
  call=new Call(p,opts,demo,(r,reason)=>{
    call=null;
    if(!r){
      home('chat');
      if(!demo)toast((reason||'')+'この通話は保存していません。');
      return;
    }
    if(demo){
      r.duration=36;
      r.lines=[
        {at:3,who:'partner',text:'How was your day?'},
        {at:7,who:'me',text:'I work all day yesterday.'},
        {at:10,who:'partner',text:'That sounds tiring.'},
        {at:13,who:'me',text:'I did boring work.'},
        {at:18,who:'me',text:'This ad… um…'},
        {at:23,who:'partner',text:'It made me laugh!'},
        {at:26,who:'me',text:'Which part did you like?'}
      ];
      r.edits=[
        {ja:'今日はどんな一日だった？'},
        {status:'grammar',en:'I worked all day yesterday.',ja:'昨日は一日中働いたよ。',reason:'yesterday は過去の話なので、work を過去形の worked にします。'},
        {ja:'それは疲れそうだね。'},
        {status:'polish',en:'Work was pretty boring.',ja:'仕事はけっこう退屈だった。',reason:'元の文も文法的には正しいです。一日の感想なら、仕事を主語にすると自然です。'},
        {status:'unclear',en:'What do you think about this ad?',ja:'このCM、どう思う？',reason:'言いかけなので意図は断定できません。相手の感想を聞きたい場合の例です。'},
        {ja:'笑っちゃった！'},
        {status:'good',en:'Which part did you like?',ja:'どの部分が好きだった？',reason:'which part で相手が気に入った場面を具体的に聞けています。'}
      ].map((t,index)=>({index,who:r.lines[index].who,en:r.lines[index].text,...t}));
      r.items=[{kind:'詰まった表現',index:0,english:'What do you think about this ad?',japanese:'このCM、どう思う？',note:'相手の意見を聞くときは、What do you think about … の後に話題を置きます。',follow:'Which part did you like?',followJa:'どの部分が好きだった？',dialogue:[
        {who:'me',en:'What do you think about this ad?',ja:'このCM、どう思う？'},
        {who:'partner',en:'It made me laugh!',ja:'笑っちゃった！'},
        {who:'me',en:'Which part did you like?',ja:'どの部分が好きだった？'},
        {who:'partner',en:'The dog in the suit!',ja:'スーツを着た犬！'}
      ]}];
      r.items[0].index=4;
      return summary(r);
    }
    if(!r.lines.some(line=>line.who==='me'||line.who==='partner')){home('chat');toast('復習する発言はまだありません。');return}
    r.id=crypto.randomUUID();
    historyList.unshift(r);
    save(r);
    review(r);
    correct(r,save,refreshCorrections);
  });
  call.start();
}
async function review(r){
  if(pending.has(r.id))return;
  pending.add(r.id);
  summary(r);
  try{
    const data=await api('review',{person:r.person,lines:r.lines});
    r.items=data.items;
    r.memory=data.memory;
    delete r.error;
  }catch(e){r.error=e.message}
  pending.delete(r.id);
  await save(r);
  if(current===r && $('#correctionCard'))summary(r);
  else if(!current&&!call&&tab==='list')home('list',true);
}
function refreshCorrections(r){
  if(current===r && !r.deleted && $('#correctionCard'))$('#correctionCard').innerHTML=correctionCard(r);
}
function summary(r){
  current=r;
  const partner=person(r.person);
  const count=r.items?.length;
  const first=r.items?.findIndex(i=>!done(i));
  const entries=completed=>r.items.map((i,n)=>done(i)!==completed?'':`<button class="entry" data-do="item" data-id="${n}"><span><small>${clock(r.lines[i.index].at)}　${esc(i.kind)}${i.blob?' ・ '+progress(i):''}</small><strong lang="en">${esc(i.english)}</strong></span>${icon('right')}</button>`).join('');
  const support=r.lines.filter(l=>l.who==='help'&&['meaning','explain','say','hint'].includes(l.kind));
  screen(header('通話の振り返り',r.demo?'chat':'list',r.demo?'':ib('delete','bin','記録を削除'))+`
    ${r.demo?'<p class="demo">デモ用の会話例です。履歴には残りません。</p>':''}
    <section class="hero"><img src="${image(partner,'smile')}" alt=""><div><small>${r.demo?'SAMPLE':date(r.at)}</small><h1>${partner.name}</h1>${icon('phone')} ${clock(r.duration)} ${count?' ・ 復習 '+count+'件':''}</div></section>
    <div id="correctionCard">${correctionCard(r)}</div>
    ${count?`${first>=0?`<h2>もう一度練習したい場面</h2>${entries(false)}
    <button class="primary" data-do="item" data-id="${first}">${icon('book')} 復習を始める</button>`:''}
    ${r.items.some(done)?`<details class="completed"><summary>完了済みのミニ会話（${r.items.filter(done).length}）</summary>${entries(true)}</details>`:''}`:
    pending.has(r.id)?'<p class="working">会話を振り返っています…</p>':`<p class="warn">${esc(r.error||'教材はまだ作成されていません。')}</p><button class="primary" data-do="retry">復習を作成（API利用）</button>`}
    ${support.length?`<h2>通話中に確認した表現</h2>${support.map(l=>`<p class="notice">${clock(l.at)}　${esc(l.text)}</p>`).join('')}`:''}
    ${r.demo?'':`<details><summary>通話の文字起こし</summary>${r.lines.filter(l=>l.who!=='help').map(l=>`<p>${clock(l.at)}　${l.who==='me'?'あなた':partner.name}<br>${esc(l.text)}</p>`).join('')}</details>
    <button class="link" data-do="save">${icon('save')} ${r.saved?'保存済みから外す':'保存済みに追加'}</button>`}
    <button class="link" data-do="chat">相手選択へ戻る</button>`);
}
function detail(n){
  index=n;
  const i=current.items[n], l=current.lines[i.index];
  const next=current.items.findIndex((item,j)=>j>n&&!done(item));
  screen(header('場面の復習','summary')+`<p class="accent">${n+1} / ${current.items.length}　　 ${clock(l.at)} ・ ${esc(i.kind)}</p>
    <h2>${l.who==='me'?'あなたの発言':l.who==='help'?'確認した表現':person(current.person).name+'の発言'}</h2><section class="notice">${esc(l.text)}</section>
    <h2>自然な言い方</h2><article><strong lang="en">${esc(i.english)}</strong><p>${esc(i.japanese)}</p><div class="note">${icon('hint')} ${esc(i.note)}</div></article>
    <h2>会話を広げるなら</h2><article><strong lang="en">${esc(i.follow)}</strong><p>${esc(i.followJa)}</p></article>
    <button class="primary" data-do="dialogue">${icon('play')} ミニ会話で練習する</button>
    ${next>=0?`<button class="link" data-do="item" data-id="${next}">次の場面へ ${icon('right')}</button>`:''}`);
}
async function generate(){
  const r=current,i=r.items[index];
  if(pending.has(i)||i.blob||r.demo)return;
  pending.add(i);
  dialogue();
  try{
    const data=await api('audio',{person:r.person,turns:i.dialogue});
    i.blob=new Blob([Uint8Array.from(atob(data.audio),x=>x.charCodeAt(0))],{type:'audio/mpeg'});
    i.cues=data.cues;
    await save(r);
  }catch(e){toast(e.message)}
  pending.delete(i);
  if(current===r && r.items[index]===i && $('.lines'))dialogue();
}
function dialogue(){
  const r=current,i=r.items[index],partner=person(r.person);
  screen(header('ミニ会話','detail',r.demo?'':ib('save','save',r.saved?'保存済みから外す':'保存済みに追加'))+`
    <p class="accent">${r.demo?'SAMPLE ・ 無音デモ':partner.name+' ・ '+i.kind}</p>
    <div class="lines">${i.dialogue.map((l,n)=>`<button class="line ${l.who}" data-do="jump" data-id="${n}">${l.who==='me'?'<b>YOU</b>':avatar(partner)}<span><small>${l.who==='me'?'あなた':partner.name}</small><strong lang="en">${esc(l.en)}</strong>${esc(l.ja)}</span></button>`).join('')}</div>
    ${i.blob?`<div class="player"><div class="play-count" aria-live="polite">${progress(i)}</div><input type="range" min="0" max="1" step=".05" value="0" aria-label="再生位置">
    <div class="row"><button data-do="rate">1×</button>${ib('prev','prev','前の行')}${ib('play','play','再生・一時停止')}${ib('next','next','次の行')}${ib('loop','loop','繰り返し')}</div></div>`:
    r.demo?'<p class="mutedtext">実際の通話では、ここで2人分の音声を作成できます。</p>':
    pending.has(i)?'<p class="working">2人分の音声を作成中…</p>':
    config.eleven?'<button class="primary" data-do="generate">復習音声を作成</button><p class="mutedtext">英文をElevenLabsに送ります。作成時にクレジットを使用し、音声はこのブラウザに保存します。</p>':'<p>復習音声にはELEVENLABS_API_KEYの設定が必要です。</p>'}
    <button class="link" data-do="summary">振り返りへ戻る</button>`);
  if(!i.blob)return;
  url=URL.createObjectURL(i.blob);
  const audio=player=new Audio(url);
  const range=$('.player input');
  const rows=[...document.querySelectorAll('.line')];
  audio.onloadedmetadata=()=>range.max=audio.duration;
  audio.ontimeupdate=()=>{
    range.value=audio.currentTime;
    const active=Math.max(0,i.cues.findLastIndex(t=>t<=audio.currentTime));
    rows.forEach((row,n)=>row.classList.toggle('active',active===n));
  };
  const pass=listenPass(()=>finishPlay(r,i));
  audio.seekLine=(time,first=false)=>{
    pass.seek(first||time===0,audio.ended||time>audio.currentTime);
    audio.currentTime=time;
  };
  range.oninput=()=>audio.seekLine(Number(range.value));
  audio.onended=()=>{
    if(audio!==player||pass.end())return;
    if(audio.repeatReview){
      audio.currentTime=0;
      audio.play().catch(()=>toast('音声を再生できませんでした。'));
    }
  };
  audio.onplay=()=>{if(audio===player)$('[data-do=play]').innerHTML=icon('pause')};
  audio.onpause=()=>{if(audio===player)$('[data-do=play]').innerHTML=icon('play')};
}
function playback(a,id,btn){
  if(!player)return;
  const cues=current.items[index].cues;
  if(a==='loop'){player.repeatReview=!player.repeatReview;btn.setAttribute('aria-pressed',player.repeatReview);return}
  if(a==='rate'){
    const rates=[1,1.25,.75,.9];
    player.playbackRate=rates[(rates.indexOf(player.playbackRate)+1)%rates.length];
    btn.textContent=player.playbackRate+'×';
    return;
  }
  if(a==='play'&&!player.paused)return player.pause();
  const n=cues.findLastIndex(t=>t<=player.currentTime);
  if(a!=='play'){
    const line=Math.max(0,Math.min(cues.length-1,a==='jump'?Number(id):n+(a==='prev'?-1:1)));
    player.seekLine(cues[line],line===0);
  }
  player.play().catch(()=>toast('音声を再生できませんでした。'));
}
document.addEventListener('click',async e=>{
  const btn=e.target.closest('button[data-do]');
  if(!btn)return;
  const {do:a,id}=btn.dataset;
  if(call)return call.action(a);
  if(a==='apply'){
    prefs={model:$('#model').value,speed:Number($('#speed').value),hint:Number($('#hint').value)<0?undefined:Number($('#hint').value),voices:{...prefs.voices,[p.id]:$('#voice').value}};
    writePrefs();
  }
  $('#sheet').close();
  if(config.locked && ['list','start','generate','retry','correct','editGenerate'].includes(a)){tab='list';return unlock()}
  switch(a){
    case 'enroll':
      try{config=await enroll();toast('このスマホを登録しました。次回から自動認証します。')}
      catch(e){toast(e.message)}
      break;
    case 'revoke':
      modal('スマホの登録を解除しますか？','<p>登録したスマホで次回から専用コードが必要になります。復習の履歴は残ります。</p><button class="primary danger" data-do="revokeConfirm">登録を解除する</button>');
      break;
    case 'revokeConfirm':
      try{
        const {removed}=await revoke();
        config=await api('config');
        home('chat');
        toast(removed?'スマホの登録を解除しました。':'登録されているスマホはありません。');
      }catch(e){toast(e.message)}
      break;
    case 'lock':
      try{config=await api('lock',{});home('chat');toast('この端末の通話利用を解除しました。')}
      catch(e){toast(e.message)}
      break;
    case 'home':location.href='/';break;
    case 'pick':p=person(id);writePrefs();home('chat',true);break;
    case 'chat':case 'list':home(a);break;
    case 'filter':savedOnly=!savedOnly;home('list');break;
    case 'settings':settings();break;
    case 'prepare':prepare();break;
    case 'start':case 'demo':start(a==='demo');break;
    case 'open':summary(historyList.find(r=>r.id===id));break;
    case 'correct':correct(current,save,refreshCorrections);break;
    case 'corrections':showCorrections(current,person(current.person),screen,config.eleven,finishPlay);break;
    case 'editGenerate':voiceCorrections(current,save,config.eleven);break;
    case 'retry':review(current);break;
    case 'summary':summary(current);break;
    case 'item':detail(Number(id));break;
    case 'detail':detail(index);break;
    case 'dialogue':dialogue();break;
    case 'generate':generate();break;
    case 'delete':modal('この通話を削除しますか？','<p>文字起こし、要約、復習教材、作成した音声をこのブラウザから削除します。</p><button class="primary danger" data-do="remove">削除する</button>');break;
    case 'remove':{
      const r=current;
      r.deleted=true;
      cancelCorrections(r);
      try{await records('delete',r.id)}catch{r.deleted=false;toast('削除できませんでした。');return}
      historyList=historyList.filter(x=>x!==r);home('list');break;
    }
    case 'save':
      current.saved=!current.saved;
      save(current);
      toast(current.saved?'保存済みに追加しました':'保存済みから外しました');
      if(!player&&!$('.lines'))summary(current);
      else btn.setAttribute('aria-pressed',current.saved);
      break;
    case 'rate':case 'loop':case 'jump':case 'play':case 'prev':case 'next':playback(a,id,btn);break;
  }
});
window.addEventListener('pagehide',()=>{if(call){call.stop();call=null;home('chat')}player?.pause()});
home();
