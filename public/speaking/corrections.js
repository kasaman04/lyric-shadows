import { $,api,esc,icon,ib,clock,toast,avatar } from './ui.js';
import { progress,listenPass } from './progress.js';
import { turnLoop } from './turn-loop.mjs';
import { groupsFor,spacedClip } from './review-audio.mjs';
export { groupsFor };

const labels={grammar:'文法',polish:'より自然に',good:'自然な表現',unclear:'要確認'};
const jobs=new Map();
const voicing=new Set();
const updatingVoice=new Set();
const spoken=r=>r.lines.map((line,index)=>({...line,index})).filter(l=>l.who==='me'||l.who==='partner');
const complete=r=>r.edits?.length>0 && r.edits.length===spoken(r).length;
let active,dispose,finish;

export function closeCorrections(){
  dispose?.();
  dispose=null;
  active=null;
  finish=null;
}
export function cancelCorrections(r){
  jobs.get(r)?.abort();
}
export async function correct(r,save,refresh){
  if(r.demo||r.deleted||jobs.has(r)||complete(r)||!spoken(r).length)return;
  const abort=new AbortController();
  jobs.set(r,abort);
  r.edits??=[];
  delete r.editError;
  refresh(r);
  const all=spoken(r);
  const context=(start,end)=>all.slice(start,end).map(({who,text})=>({who,text}));
  try{
    while(r.edits.length<all.length && !r.deleted){
      const start=r.edits.length,end=Math.min(all.length,start+12);
      const {turns}=await api('corrections',{person:r.person,turns:context(start,end),
        before:context(Math.max(0,start-2),start),after:context(end,end+2)},abort.signal);
      if(r.deleted)return;
      if(!Array.isArray(turns)||turns.length!==end-start)throw Error('添削を最後まで取得できませんでした。');
      const batch=turns.map((t,i)=>{
        const {index,who,text}=all[start+i];
        if(who==='partner')return {index,who,en:text,ja:t.ja};
        if(all[start+i].kind==='translated')return {index,who,status:'good',en:text,ja:t.ja};
        if(!Object.hasOwn(labels,t.status))throw Error('添削結果を確認できませんでした。');
        return {...t,index,who,en:t.status==='good'?text:t.en};
      });
      r.edits.push(...batch);
      await save(r);
      if(end<all.length)refresh(r);
    }
  }catch(e){
    if(!r.deleted){r.editError=e.message;await save(r)}
  }finally{jobs.delete(r);refresh(r)}
}

// Mark just the changed span. Escape transcript text before adding markup.
function original(text,corrected){
  const words=text.split(/\s+/),target=corrected.split(/\s+/);
  let begin=0,end=words.length,last=target.length;
  while(begin<end && words[begin]===target[begin])begin++;
  while(end>begin && last>begin && words[end-1]===target[last-1]){end--;last--}
  return words.map((word,i)=>i>=begin&&i<end?`<s>${esc(word)}</s>`:esc(word)).join(' ');
}
function row(line,t,p,i){
  const me=line.who==='me',unclear=t?.status==='unclear';
  const changed=me&&t?.en&&t.en!==line.text;
  const source=changed&&t.status==='grammar'?original(line.text,t.en):esc(line.text);
  return `<section class="${me?'learner-turn':'partner-turn'}" data-turn="${i}">
    ${me?icon('learner'):avatar(p)}
    <div><div class="speaker">${me?'あなた':esc(p.name)} <time>${clock(line.at)}</time></div>
    <div lang="en" class="${changed?'source':'spoken'}">${source}</div>
    ${unclear?`<small class="unclear">${t.en?'聞き取りが不確かなため推測':'聞き取り要確認'}</small>`:''}
    ${changed?`<strong lang="en" class="revised"><span aria-hidden="true">→</span> ${esc(t.en)}</strong>`:''}
    ${t?.ja?`<p>${esc(t.ja)}</p>`:''}</div></section>`;
}

function selectable(r){
  return !voicing.has(r)&&!r.editClips?.length&&complete(r);
}

export function showCorrections(r,p,config,finishPlay,save){
  active=r;
  finish=()=>finishPlay(r);
  const talk=$('.edited-talk');
  if(r.person==='tyler'&&!r.demo){
    const button=document.createElement('button');
    button.id='updateTyler';
    button.className='link';
    button.hidden=true;
    talk.before(button);
    button.onclick=()=>updateTyler(r,config.eleven,save);
  }
  function select(excluded){
    if(active!==r||!selectable(r))return;
    r.audioExcluded=excluded;
    save(r);
    renderAudio(r,config.eleven);
  }
  talk.onchange=e=>{
    if(!e.target.matches('.include-turn'))return;
    const excluded=[...talk.querySelectorAll('.include-turn:not(:checked)')].map(box=>Number(box.value));
    select(excluded);
  };
  $('#voiceOrder').onclick=e=>{
    const button=e.target.closest('[data-select-audio]');
    if(!button)return;
    const boxes=[...talk.querySelectorAll('.include-turn')];
    select(button.dataset.selectAudio==='all'?[]:boxes.map(box=>Number(box.value)));
  };
  refreshConversation(r,p,config);
}
export function refreshConversation(r,p,config){
  if(active!==r)return;
  const lines=spoken(r);
  const talk=$('.edited-talk');
  const area=$('#voiceOrder');
  if(!talk.childElementCount){
    talk.innerHTML=lines.map((line,i)=>row(line,r.edits?.[i],p,i)).join('');
  }else{
    for(let i=Number(talk.dataset.edited);i<(r.edits?.length||0);i++){
      talk.children[i].outerHTML=row(lines[i],r.edits[i],p,i);
    }
  }
  talk.dataset.edited=r.edits?.length||0;
  if(!lines.length){area.textContent='この通話には発言がありません。';return}
  if(jobs.has(r)){
    area.innerHTML=`<p class="working">添削・和訳中…　${r.edits.length} / ${lines.length} 行</p>`;
    return;
  }
  if(!complete(r)){
    area.innerHTML=`${r.editError?`<p class="warn">${esc(r.editError)}</p>`:''}
      <button class="primary" data-do="correct">${r.edits?.length?'添削・和訳を再開':'添削・和訳を作成'}（API利用）</button>`;
    return;
  }
  renderAudio(r,config.eleven);
}
// Row numbers refer to the full edited conversation, even when a help
// event sits between two turns or one utterance spans multiple clips.
function selectionControls(r,editable){
  const skip=new Set(r.audioExcluded);
  let total=0,selected=0;
  const cards=$('.edited-talk').children;
  r.edits.forEach((turn,i)=>{
    const card=cards[i],speaker=card.querySelector('.speaker');
    const eligible=!!turn.en.trim();
    const included=eligible&&!skip.has(i);
    if(eligible)total++;
    if(included)selected++;
    card.classList.toggle('audio-excluded',!included);
    let control=speaker.querySelector('.audio-choice');
    if(editable&&eligible){
      if(!control){
        control=document.createElement('label');
        control.className='audio-choice';
        const box=document.createElement('input');
        box.type='checkbox';
        box.className='include-turn';
        box.value=i;
        box.setAttribute('aria-label',speaker.textContent.trim()+' の発言を音声に含める');
        control.append(box);
        speaker.append(control);
      }
      control.firstElementChild.checked=included;
    }else control?.remove();
    let badge=speaker.querySelector('.no-audio');
    if(!included&&(!eligible||!editable)){
      if(!badge)speaker.insertAdjacentHTML('beforeend','<small class="no-audio">音声なし</small>');
    }else badge?.remove();
  });
  return {selected,total};
}
// Original cached dialogue is never overwritten. Reuse learner-only groups,
// and save each new mixed clip so a failed request can resume without charging twice.
function oldTylerGroups(r,groups){
  if(r.person!=='tyler'||r.demo)return [];
  return groups.flatMap((g,i)=>g.some(t=>t.who==='partner')&&r.editClips[i].reviewVoice!=='harry'?[i]:[]);
}
async function updateTyler(r,eleven,save){
  if(r!==active||r.deleted||updatingVoice.has(r))return;
  const groups=groupsFor(r.edits,r.audioExcluded);
  if(r.editClips?.length!==groups.length)return;
  const pending=oldTylerGroups(r,groups).filter(i=>!r.tylerUpdates?.[i]);
  if(!pending.length){
    r.originalTyler=!r.originalTyler;
    renderAudio(r,eleven);
    await save(r);
    return;
  }
  const chars=pending.reduce((n,i)=>n+groups[i].reduce((m,t)=>m+t.en.length,0),0);
  if(!eleven||!confirm(`Tylerの声をHarryに変更しますか？\nTylerを含む区間を2人の声で作り直します。あなた役はMarkのままです。\nElevenLabsのクレジットを使用（${chars}文字）。元の音声にも戻せます。`))return;
  updatingVoice.add(r);
  r.tylerUpdates??={};
  renderAudio(r,eleven);
  try{
    for(const i of pending){
      if(r.deleted)return;
      const clip=await createClip(r,groups[i]);
      if(r.deleted)return;
      if(clip.reviewVoice!=='harry')throw Error('新しい声を確認できませんでした。');
      r.tylerUpdates[i]=clip;
      await save(r);
    }
  }catch(e){if(!r.deleted)toast(e.message)}
  finally{
    updatingVoice.delete(r);
    if(!r.deleted)renderAudio(r,eleven);
  }
}
function renderAudio(r,eleven){
  if(active!==r)return;
  const area=$('#voiceOrder');
  const groups=groupsFor(r.edits,r.audioExcluded);
  const done=r.editClips?.length||0;
  const editable=selectable(r);
  const {selected,total}=selectionControls(r,editable);
  if(!total){area.textContent='再生できる英文がありません。';return}
  if(voicing.has(r)){area.innerHTML=`<p class="working">音声を作成中…　${done} / ${groups.length}</p>`;return}
  if(done&&done===groups.length){
    area.innerHTML='';
    const old=oldTylerGroups(r,groups);
    const updated=old.length&&old.every(i=>r.tylerUpdates?.[i]);
    if(old.length){
      const button=$('#updateTyler');
      button.hidden=!eleven&&!updated;
      button.disabled=updatingVoice.has(r);
      button.textContent=button.disabled?'Tylerの新しい音声を作成中…':updated
        ?(r.originalTyler?'新しい声（Harry）で聞く':'元の声（Liam）で聞く')
        :(old.some(i=>r.tylerUpdates?.[i])?'Tylerの音声変更を再開':'Tylerの声を変更する');
    }
    const clips=updated&&!r.originalTyler?r.editClips.map((clip,i)=>r.tylerUpdates[i]||clip):r.editClips;
    dispose?.();
    $('.edited-talk .active')?.classList.remove('active');
    dispose=bindPlayer(clips,groups,progress(r),finish);
    return;
  }
  if(!r.demo&&!eleven){area.textContent='音声作成にはElevenLabsの設定が必要です。';return}
  const remaining=groups.slice(done).flat().reduce((n,t)=>n+t.en.length,0);
  const note=groups.some(g=>g.some(t=>r.edits[t.row].status==='unclear'))?'（推測を含む）':'';
  const all=selected===total;
  area.innerHTML=`${editable?`<div class="audio-selection"><span aria-live="polite">音声に含める <b>${selected} / ${total} 件</b>${note}</span>
    <button type="button" data-select-audio="${all?'none':'all'}">${all?'全解除':'全選択'}</button></div>`:`<p>選択済みの${selected}件${note}を続きから作成します</p>`}
    <button class="primary" data-do="editGenerate" ${r.demo||!selected?'disabled':''}>${icon('waveform')} ${done?'音声作成を再開':'会話の音声を作成'}</button>
    <small>${r.demo?'画面デモでは音声を作成しません':`ElevenLabsのクレジットを使用（${remaining.toLocaleString('ja-JP')}文字）`}</small>`;
}

async function createClip(r,group){
  const turns=group.map(({who,en})=>({who,en}));
  const data=await api('audio',{person:r.person,turns});
  const blob=new Blob([Uint8Array.from(atob(data.audio),c=>c.charCodeAt(0))],{type:'audio/mpeg'});
  return {blob,cues:data.cues,reviewVoice:data.reviewVoice};
}
export async function voiceCorrections(r,save,eleven){
  if(r.demo||r.deleted||!complete(r)||r!==active||!eleven||voicing.has(r))return;
  const groups=groupsFor(r.edits,r.audioExcluded);
  if((r.editClips?.length||0)>=groups.length)return;
  r.editClips??=[];
  voicing.add(r);
  renderAudio(r,eleven);
  try{
    while(!r.deleted && r.editClips.length<groups.length){
      const clip=await createClip(r,groups[r.editClips.length]);
      if(r.deleted)return;
      r.editClips.push(clip);
      await save(r);
      if(r.editClips.length<groups.length)renderAudio(r,eleven);
    }
  }catch(e){toast(e.message)}
  finally{
    voicing.delete(r);
    if(!r.deleted)renderAudio(r,eleven);
  }
}

function bindPlayer(clips,groups,label,finish){
  const pass=listenPass(finish);
  const bar=$('#editPlayer');
  bar.className='player';
  bar.innerHTML=`<div class="loop-options">
    <span class="play-count" aria-live="polite">${label}</span>
    <button data-do="editLoop">${icon('loop')}全体リピート <span></span></button>
  </div>
  <div class="turn-loop" hidden><span>この発言だけ・1.5秒間隔</span><button type="button" data-do="exitTurn">全体に戻る</button></div>
  <div class="row"><button data-do="editRate">1×</button>${ib('editPrev','prev','前の発言')}${ib('editPlay','play','再生・一時停止')}${ib('editNext','next','次の発言')}
    <button data-do="editTurn">${icon('loop')}<span>1発言</span></button>
  </div>`;
  const audio=new Audio();
  const targets=groups.flatMap((g,n)=>g.map((t,j)=>({row:t.row,clip:n,index:j})));
  const cards=[...document.querySelectorAll('[data-turn]')];
  const playButton=bar.querySelector('[data-do=editPlay]');
  const loopButton=bar.querySelector('[data-do=editLoop]');
  const turnButton=bar.querySelector('[data-do=editTurn]');
  const options=bar.querySelector('.loop-options');
  const indicator=bar.querySelector('.turn-loop');
  const rates=[1,1.25,.75,.9];
  let part=-1,selected=-1,url,loop=false,rate=0;
  // Keep only the playing clip and one upcoming clip decoded on the phone.
  let current,upcoming,pending,pausedRequest;
  function prepare(n){
    if(n>=clips.length)return;
    if(upcoming?.n===n)return upcoming;
    const entry={n};
    entry.ready=spacedClip(clips[n],groups[n],groups[n+1]?.[0])
      .catch(()=>{entry.original=true;return clips[n]})
      .then(clip=>entry.clip=clip);
    upcoming=entry;
    return entry;
  }
  prepare(0);
  let single=false;
  const showPlaying=playing=>playButton.innerHTML=icon(playing?'pause':'play');
  const repeat=turnLoop(clips,groups,showPlaying,()=>{
    exitTurn();
    toast('この発言の音声を再生できませんでした。');
  });
  function mode(on){
    single=on;
    options.hidden=on;
    indicator.hidden=!on;
    loopButton.setAttribute('aria-pressed',String(loop));
    loopButton.querySelector('span').textContent=loop?'ON':'OFF';
    turnButton.setAttribute('aria-pressed',String(on));
    turnButton.setAttribute('aria-label',on?'この発言を最初からリピート':'今の発言だけを1.5秒間隔でリピート');
  }
  function choose(row){
    pending=pausedRequest=null;
    audio.pause();
    mode(true);
    highlight(row);
    repeat.select(row,rates[rate]);
  }
  function exitTurn(){
    const resume=repeat.running;
    repeat.reset();
    mode(false);
    cards[selected]?.classList.remove('active');
    selected=part=-1;
    showPlaying(false);
    if(resume)play(targets[0]);
  }
  mode(false);
  function highlight(row){
    if(row===selected)return;
    cards[selected]?.classList.remove('active');
    selected=row;
    const el=cards[row];
    el.classList.add('active');
    const rect=el.getBoundingClientRect();
    if(rect.top<0||rect.bottom>bar.getBoundingClientRect().top)el.scrollIntoView({block:'center',behavior:'smooth'});
  }
  function play(target,continuing=false){
    if(!target)return;
    pending=pausedRequest=null;
    if(part!==target.clip){
      const entry=prepare(target.clip);
      if(!entry.clip){
        // Unlock this media element on a first tap during decoding on iOS.
        if(!audio.src){
          url=URL.createObjectURL(clips[target.clip].blob);
          audio.src=url;
          audio.play().catch(()=>{});
        }
        audio.pause();
        const request={target,continuing};
        pending=request;
        showPlaying(true);
        entry.ready.then(()=>{if(pending===request)play(target,continuing)});
        return;
      }
      if(entry.original)toast('間を追加できなかったため、元の音声で再生します。');
      if(!continuing)pass.seek(target===targets[0],audio.ended||target.clip>part);
      current=entry.clip;
      upcoming=null;
      part=target.clip;
      if(url)URL.revokeObjectURL(url);
      url=URL.createObjectURL(current.blob);
      audio.src=url;
      prepare(part+1);
    }else if(!continuing){
      pass.seek(target===targets[0],audio.ended||current.cues[target.index]>audio.currentTime);
    }
    audio.currentTime=current.cues[target.index];
    audio.playbackRate=rates[rate];
    highlight(target.row);
    audio.play().catch(e=>{if(e.name!=='AbortError')toast('再生できませんでした。再生ボタンを押してください。')});
  }
  audio.ontimeupdate=()=>{
    if(single||part<0||audio.ended)return;
    const cue=current.cues.findLastIndex(t=>t<=audio.currentTime);
    if(cue>=0)highlight(groups[part][cue].row);
  };
  audio.onplay=()=>{if(!single)showPlaying(true)};
  audio.onpause=()=>{if(!single&&!pending)showPlaying(false)};
  audio.onended=()=>{
    if(single||part<0||!audio.ended)return;
    if(part+1<clips.length)play(targets.find(t=>t.clip===part+1),true);
    else if(!pass.end()&&loop)play(targets[0]);
  };
  function pause(){
    if(pending)pausedRequest=pending;
    pending=null;
    if(single)return repeat.pause();
    audio.pause();
    showPlaying(false);
  }
  const toggle=()=>{
    if(single)return repeat.toggle();
    if(pending||!audio.paused)pause();
    else if(pausedRequest)play(pausedRequest.target,pausedRequest.continuing);
    else if(part<0||audio.ended)play(targets[0]);
    else audio.play().catch(()=>toast('音声を再生できませんでした。'));
  };
  const jump=row=>single?choose(row):play(targets.find(t=>t.row===row));
  cards.forEach((el,i)=>{
    if(!targets.some(t=>t.row===i))return;
    el.tabIndex=0;
    el.setAttribute('role','button');
    el.setAttribute('aria-description','この発言だけを1.5秒間隔でリピート');
    el.onclick=()=>choose(i);
    el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(i)}};
  });
  playButton.onclick=toggle;
  // Re-tapping restarts the highlighted turn without leaving single-turn mode.
  turnButton.onclick=()=>choose(selected<0?targets[0].row:selected);
  $('[data-do=editNext]').onclick=()=>jump(targets.find(t=>t.row>selected)?.row??targets[0].row);
  $('[data-do=editPrev]').onclick=()=>jump(targets.findLast(t=>t.row<selected)?.row??targets[0].row);
  $('[data-do=editRate]').onclick=e=>{
    rate=(rate+1)%rates.length;
    audio.playbackRate=rates[rate];
    repeat.setRate(rates[rate]);
    e.currentTarget.textContent=rates[rate]+'×';
  };
  loopButton.onclick=()=>{
    loop=!loop;
    mode(false);
    if(loop&&!pending&&!pausedRequest&&audio.ended)play(targets[0]);
  };
  bar.querySelector('[data-do=exitTurn]').onclick=exitTurn;
  window.addEventListener('pagehide',pause);
  return ()=>{
    pending=null;
    window.removeEventListener('pagehide',pause);
    repeat.close();
    audio.ontimeupdate=audio.onended=audio.onplay=audio.onpause=null;
    audio.pause();
    if(url)URL.revokeObjectURL(url);
  };
}
