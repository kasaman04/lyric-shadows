import { $,root,api,esc,icon,clock,ib,image,avatar,header,modal,toast,records } from './ui.js';
import { Call,demoScenes } from './call.js';
import { bindHistorySwipe } from './history-swipe.mjs';
import { nextCall,priorReplies } from './continuity.mjs';
import { goal,plays,done,progress,archived } from './progress.js';
import { refreshConversation,correct,showCorrections,closeCorrections,voiceCorrections,cancelCorrections } from './corrections.js';
import { mobile,enroll,revoke } from './ui.js';

const cast=await fetch('cast.json',{cache:'no-cache'}).then(r=>r.json());
const person=id=>cast.find(p=>p.id===id)||cast[2];
const version=document.documentElement.dataset.version;
let versionState=version?'最新版':'確認できません';
let checkingVersion=false;
let lastVersionCheck=Date.now();
function showVersion(){
  const label=$('.launch .version');
  if(!label)return;
  label.textContent='バージョン '+(version?version+' ・ ':'')+versionState;
  if(versionState==='更新あり'){
    const reload=document.createElement('button');
    reload.textContent='再読み込み';
    reload.onclick=()=>location.reload();
    label.append(reload);
  }
}
async function checkVersion(){
  if(!version||checkingVersion||document.hidden||!$('.launch .version'))return;
  checkingVersion=true;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),8000);
  try{
    const response=await fetch('/speaking/',{method:'HEAD',cache:'no-store',signal:controller.signal});
    const latest=response.headers.get('X-Speaking-Version');
    if(!response.ok||!latest)throw Error();
    versionState=latest===version?'最新版':'更新あり';
  }catch{versionState='確認できません'}
  finally{clearTimeout(timer);lastVersionCheck=Date.now();checkingVersion=false;showVersion()}
}
document.addEventListener('visibilitychange',checkVersion);
window.addEventListener('pageshow',event=>{if(event.persisted)checkVersion()});
window.addEventListener('online',checkVersion);
const versionInterval=5*60*1000;
setInterval(checkVersion,versionInterval);
let config={},error='',historyList=[],storage=true;
let prefs=JSON.parse(localStorage.getItem('speaking-options')||'{}');
const modelChoices=['gpt-realtime-2.1','gpt-realtime-2.1-mini'];
// Move existing mini settings once. Later choices, including mini, persist.
if(!prefs.modelRevision||!modelChoices.includes(prefs.model)){
  prefs.model=modelChoices[0];
  prefs.modelRevision=1;
}
if(prefs.replyMode!=='direct')prefs.replyMode='consider';
// Older versions stored the standard voice even when only changing hint timing.
if(!prefs.voiceRevision){
  if(prefs.voices?.alina==='alloy')delete prefs.voices.alina;
  if(prefs.voices?.tyler==='echo')delete prefs.voices.tyler;
  prefs.voiceRevision=1;
}
let p=person(prefs.person),call,current,tab='chat',savedOnly=false;
const date=t=>new Date(t).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const writePrefs=()=>localStorage.setItem('speaking-options',JSON.stringify({...prefs,person:p.id}));
try{config=await api('config')}catch(e){error=e.message}
try{historyList=(await records('getAll')).sort((a,b)=>b.at-a.at)}catch{storage=false}
async function save(r,initial=false){
  if(r.demo || r.deleted)return;
  try{await records(initial?'put':'update',r)}catch{storage=false;toast('保存できません。この画面を閉じると記録が消える場合があります。')}
}
function screen(html,keep=false){
  closeCorrections();
  root.className='';
  root.innerHTML=html;
  if(!keep)window.scrollTo(0,0);
}
function finishPlay(r){
  if(current!==r||r.deleted||r.demo||done(r))return false;
  r.reviewPlays=plays(r)+1;
  save(r);
  if(!done(r)){
    $('.play-count').textContent=progress(r);
    return false;
  }
  savedOnly=false;
  home('list');
  toast(`${goal}回の復習が終わりました。「完了済み」から聞き直せます。`);
  return true;
}
bindHistorySwipe(root);
function historyEntry(r){
  const partner=person(r.person);
  const replay=archived(r)&&r.editClips?.length;
  const label=archived(r)?'復習完了':r.editClips?.length?'会話 '+progress(r):'';
  return `<div class="history-row">
    ${r.saved?'':`<button class="history-delete danger" data-do="delete" data-delete-id="${esc(r.id)}">${icon('bin')}削除</button>`}
    <div class="history-front${replay?' replayable':''}"><button class="entry" data-do="open" data-id="${esc(r.id)}">${avatar(partner)}<span><strong>${partner.name}　${clock(r.duration)}</strong><small>${date(r.at)}${label?' ・ '+label:''}</small></span>${replay?'':icon('right')}</button>
    ${replay?`<button class="ib replay" data-do="replay" data-replay-id="${esc(r.id)}" aria-label="${partner.name}との会話をもう一度再生">${icon('play')}</button>`:''}
    <button class="ib" data-do="save" data-record="${esc(r.id)}" aria-label="保存済み" aria-pressed="${!!r.saved}">${icon('save')}</button></div></div>`;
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
      <button class="link" data-do="demo">無料の画面デモを見る</button>
      <div class="version" role="status"></div></div>`:
    `<div class="row"><h1>これまでの会話</h1><button data-do="filter" aria-pressed="${savedOnly}" class="pill">${icon('save')} 保存済み</button></div>
    ${rows.map(historyEntry).join('')||(finished.length?`<p class="accent">${icon('check')} すべての会話を復習しました</p>`:`<section class="empty">${icon('book')}<h2>${savedOnly?'保存した会話はありません':'まだ復習はありません'}</h2><p>通話後、ここから会話を確認できます。</p><button class="pill" data-do="chat">相手を選ぶ</button></section>`)}
    ${finished.length?`<details class="completed" ${keep&&$('.completed')?.open===false?'':'open'}><summary>完了済み（${finished.length}）</summary>${finished.map(historyEntry).join('')}</details>`:''}
    <p class="mutedtext">このブラウザに保存されます。サイトデータを消すと履歴も削除されます。</p>`}`,keep);
  if(chat){
    showVersion();
    if(Date.now()-lastVersionCheck>versionInterval)checkVersion();
  }
}
function select(key,label,options,value){
  return `<label>${label}<select id="${key}">${options.map(([v,name])=>`<option value="${v}" ${v===value?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`;
}
function settings(){
  modal('通話の設定',`
  ${select('model','会話モデル',(config.models||modelChoices).map(v=>[v,v.endsWith('mini')?'Realtime 2.1 mini':'Realtime 2.1']),prefs.model)}
  ${select('replyMode','返事のしかた',[['consider','ひと呼吸おいて話す'],['direct','すぐに話す']],prefs.replyMode)}
  <p>「ひと呼吸おいて話す」は、下書きの長さや内容を見直してから声にします。見直しの分、待ち時間とAPI料金が増える場合があります。</p>
  ${select('speed','話す速さ',[[0,'相手に合わせる'],[.85,'ゆっくり'],[1,'ふつう'],[1.1,'速め']],prefs.speed)}
  ${select('voice',p.name+'の声',(config.voices||[p.voice]).map(v=>[v,v+(v===p.voice?'（標準）':'')]),prefs.voices?.[p.id]||p.voice)}
  <p>声は相手ごとに保存し、速さは全員共通です。復習音声には別の声を使います。ヒントは通話中に「ヒント」を押したときだけ表示します。</p>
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
    ${p.intro?`<p class="scene-intro">${esc(p.intro)}</p>`:''}
    ${config.openai&&prefs.model===modelChoices[0]?'<p class="accent">Realtime 2.1（通常版）・ miniより料金が高くなります。設定で変更できます。</p>':''}
    ${prefs.replyMode==='consider'?'<p class="accent">ひと呼吸おいて話す ・ 下書き、見直し、音声生成の3段階で、待ち時間とAPI料金が増える場合があります。</p>':''}
    <p>「長押しで話す」を押したまま話し、話し終えたら指を離します。押している間は黙っても大丈夫です。開始から3秒以内に押さなければ${p.name}から話しかけます。</p>
    <p>「どういう意味？」「What does that mean?」か右上の本のボタンで、英文と訳を確認できます。</p>
    ${config.openai?`<div class="notice">${esc(prefs.model||config.models[0])} ・ ${esc(prefs.voices?.[p.id]||p.voice)}<p>AI音声です。マイク音声と同じ相手の過去の要約をOpenAIに送ります。通話、文字起こし、ヒント、終了時の自動復習にAPI料金がかかります。</p>
    <p>「日本語」を押すと、日本語の音声と直前の会話をOpenAIに送って英訳します（API料金あり）。英訳が出たら長押ししながら読み、指を離してください。画面の英文だけを相手に送り、復習と記憶にも使います。</p>
    <p>「戻る」で聞き直せるよう、相手の音声は通話中だけ端末で保持します。「英＆日 字幕」をオンにすると翻訳にもAPI料金がかかります。</p>
    <p>赤い「終了」を押した通話だけ、このブラウザに保存します。OpenAIで添削・和訳し、次回に向けて話題や約束、相手の近況・気持ち・関係の変化をまとめます。記憶は相手ごとに分かれ、通話を削除するとその記録も消えます。長い会話は複数回に分けて処理します。</p></div>
    <button class="primary" data-do="start">${icon('phone')} 通話を開始</button>`:`<p class="warn">${esc(error||'サーバーに OPENAI_API_KEY が設定されていません。')}</p>`}
    <button class="link" data-do="demo">画面デモを試す（無音・無料）</button>`);
}
function start(demo){
  const opts={model:prefs.model,voice:prefs.voices?.[p.id]||p.voice,speed:prefs.speed,
    consider:prefs.replyMode==='consider',
    ...nextCall(p.id,demo?[]:historyList)};
  call=new Call(p,opts,demo,(r,reason)=>{
    call=null;
    if(!r){
      home('chat');
      if(!demo)toast((reason||'')+'この通話は保存していません。');
      return;
    }
    if(demo){
      const scene=demoScenes[r.person];
      r.duration=scene?16:96;
      r.lines=[
        {at:3,who:'partner',text:scene?.first||'How was your day?'},
        {at:9,who:'me',text:scene?.mistake||'I work all day.'},
        {at:14,who:'partner',text:scene?.last||'You must be tired.'}
      ];
      r.edits=[
        {ja:scene?.ja||'今日はどうだった？'},
        {status:'grammar',en:scene?scene.hint.english+' '+scene.hint.continuation:'I worked all day.',ja:scene?.hint.fullJapanese||'一日中働いてたよ。'},
        {ja:scene?.lastJa||'疲れたでしょ。'}
      ].map((t,index)=>({index,who:r.lines[index].who,en:r.lines[index].text,...t}));
      return summary(r);
    }
    if(!r.lines.some(line=>line.who==='me'||line.who==='partner')){home('chat');toast('復習する発言はまだありません。');return}
    r.id=crypto.randomUUID();
    historyList.unshift(r);
    save(r,true);
    summary(r);
    remember(r);
    correct(r,save,refreshCorrections);
  },!demo&&opts.consider?priorReplies(p.id,historyList):undefined);
  call.start();
}
async function remember(r){
  try{
    const lines=r.lines.filter(l=>(l.who==='partner'||l.who==='me')&&l.kind!=='replay');
    if(!lines.some(l=>l.who==='me'))return;
    const data=await api('review',{person:r.person,lines,memoryOnly:true,continuity:true});
    if(r.deleted)return;
    r.memory=data.memory;
    r.story=data.story;
    r.partnerFacts=data.partnerFacts;
    r.milestone=data.milestone;
    r.mood=data.mood;
    r.bond=data.bond;
    await save(r);
  }catch{
    if(current===r&&!r.deleted)toast('次の通話用の要約を保存できませんでした。');
  }
}
function refreshCorrections(r){
  if(current===r&&!r.deleted)refreshConversation(r,person(r.person),config);
}
function summary(r){
  current=r;
  const partner=person(r.person);
  screen(header('通話の振り返り',r.demo?'chat':'list',r.demo||r.saved?'':ib('delete','bin','記録を削除'))+`
    <section class="hero"><img src="${image(partner,'smile')}" alt=""><div><small>${r.demo?'画面デモ':date(r.at)}</small>
      <h1>${partner.name}</h1>${icon('phone')} ${clock(r.duration)}</div></section>
    <h2>今回の会話</h2>
    <div class="edited-talk"></div>
    <footer class="review-audio"><div id="voiceOrder" aria-live="polite"></div><div id="editPlayer"></div></footer>`);
  root.className='review';
  showCorrections(r,partner,config,finishPlay,save);
}
document.addEventListener('click',async e=>{
  const btn=e.target.closest('button[data-do]');
  if(!btn)return;
  const {do:a,id}=btn.dataset;
  if(call)return call.action(a);
  if(a==='apply'){
    prefs={...prefs,model:$('#model').value,replyMode:$('#replyMode').value,speed:Number($('#speed').value),voices:{...prefs.voices,[p.id]:$('#voice').value}};
    writePrefs();
  }
  $('#sheet').close();
  if(config.locked && ['list','start','correct','editGenerate'].includes(a)){tab='list';return unlock()}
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
    case 'replay':{
      const r=historyList.find(item=>item.id===btn.dataset.replayId);
      if(!r||r.deleted)return;
      summary(r);
      // Start in this tap so mobile audio is unlocked. Opening the text alone stays silent.
      $('#editPlayer [data-do=editPlay]')?.click();
      break;
    }
    case 'correct':correct(current,save,refreshCorrections);break;
    case 'editGenerate':voiceCorrections(current,save,config.eleven);break;
    case 'delete':{
      const r=btn.hasAttribute('data-delete-id')?historyList.find(item=>item.id===btn.dataset.deleteId):current;
      if(!r||r.demo||r.deleted||r.saved)return;
      modal('この通話を削除しますか？',`<p><strong>${esc(person(r.person).name)}　${date(r.at)}（${clock(r.duration)}）</strong></p>
        <p>文字起こし、添削、作成した音声と、この通話から作った相手の記憶を削除します。</p>
        <button class="primary danger" data-do="remove" data-delete-id="${esc(r.id)}">削除する</button>
        <button class="link" data-do="close">キャンセル</button>`);
      break;
    }
    case 'remove':{
      const r=historyList.find(item=>item.id===btn.dataset.deleteId);
      if(!r||r.demo||r.deleted||r.saved)return;
      let removed;
      try{removed=await records('delete',r.id)}catch{toast('削除できませんでした。');return}
      if(!removed){
        r.saved=true;
        if(current===r)summary(r);
        else if($('.history-row'))home('list',true);
        toast('保存済みのため削除できません。');
        return;
      }
      r.deleted=true;
      cancelCorrections(r);
      historyList=historyList.filter(x=>x!==r);
      if(current===r)home('list');
      else if($('.history-row'))home('list',true);
      break;
    }
    case 'save':{
      const r=historyList.find(item=>item.id===btn.dataset.record);
      if(!r||r.deleted)return;
      const saved=!r.saved;
      btn.disabled=true;
      try{
        if(!await records('bookmark',{id:r.id,saved})){toast('この通話が見つかりません。');return}
      }catch{toast('保存状態を変更できませんでした。');return}
      finally{btn.disabled=false}
      r.saved=saved;
      toast(r.saved?'保存済みに追加しました':'保存済みから外しました');
      if(current===r)summary(r);
      else if($('.history-row'))home('list',true);
      break;
    }
  }
});
window.addEventListener('pagehide',()=>{if(call){call.stop();call=null;home('chat')}});
home();
