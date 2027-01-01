import { $,api,esc,icon,ib,clock,toast,avatar } from './ui.js';
import { progress,listenPass } from './progress.js';

const labels={grammar:'文法',polish:'より自然に',good:'自然な表現',unclear:'要確認'};
const jobs=new Map();
const voicing=new Set();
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

// Split only the audio request. Keep one card per source utterance in the UI.
export function groupsFor(edits){
  const parts=[];
  edits.forEach(({who,en},row)=>{
    let text=en.trim();
    while(text.length>300){
      const space=text.lastIndexOf(' ',300);
      const n=space>120?space:300;
      parts.push({row,who,en:text.slice(0,n)});
      text=text.slice(n).trim();
    }
    if(text)parts.push({row,who,en:text});
  });
  const groups=[];
  for(let at=0;at<parts.length;){
    const size=parts.length-at===9?7:8;
    groups.push(parts.slice(at,at+size));
    at+=size;
  }
  return groups;
}

export function showCorrections(r,p,config,finishPlay){
  active=r;
  finish=()=>finishPlay(r);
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
function renderAudio(r,eleven){
  if(active!==r)return;
  const area=$('#voiceOrder');
  const groups=groupsFor(r.edits);
  const done=r.editClips?.length||0;
  if(!groups.length){area.textContent='再生できる英文がありません。';return}
  if(voicing.has(r)){area.innerHTML=`<p class="working">音声を作成中…　${done} / ${groups.length}</p>`;return}
  if(done===groups.length){
    area.innerHTML='';
    dispose=bindPlayer(r.editClips,groups,progress(r),finish);
    return;
  }
  if(!r.demo&&!eleven){area.textContent='音声作成にはElevenLabsの設定が必要です。';return}
  const remaining=groups.slice(done).flat().reduce((n,t)=>n+t.en.length,0);
  const both=new Set(groups.flat().map(t=>t.who)).size===2;
  const note=r.edits.some(t=>t.status==='unclear'&&t.en)?'（推測を含みます）':'';
  area.innerHTML=`<p>${both?'添削後の会話を2人の声で読み上げます':'会話の英文を読み上げます'}${note}</p>
    <button class="primary" data-do="editGenerate" ${r.demo?'disabled':''}>${icon('waveform')} ${done?'音声作成を再開':'会話の音声を作成'}</button>
    <small>${r.demo?'画面デモでは音声を作成しません':`ElevenLabsのクレジットを使用（${remaining.toLocaleString('ja-JP')}文字）`}</small>`;
}

export async function voiceCorrections(r,save,eleven){
  if(r.demo||r.deleted||!complete(r)||r!==active||!eleven||voicing.has(r))return;
  const groups=groupsFor(r.edits);
  if((r.editClips?.length||0)>=groups.length)return;
  r.editClips??=[];
  voicing.add(r);
  renderAudio(r,eleven);
  try{
    while(!r.deleted && r.editClips.length<groups.length){
      const turns=groups[r.editClips.length].map(({who,en})=>({who,en}));
      const data=await api('audio',{person:r.person,turns});
      if(r.deleted)return;
      const blob=new Blob([Uint8Array.from(atob(data.audio),c=>c.charCodeAt(0))],{type:'audio/mpeg'});
      r.editClips.push({blob,cues:data.cues});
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
  bar.innerHTML=`<div class="play-count" aria-live="polite">${label}</div><div class="row"><button data-do="editRate">1×</button>${ib('editPrev','prev','前の発言')}${ib('editPlay','play','再生・一時停止')}${ib('editNext','next','次の発言')}${ib('editLoop','loop','リピート')}</div>`;
  const audio=new Audio();
  const targets=groups.flatMap((g,n)=>g.map((t,j)=>({row:t.row,clip:n,time:clips[n].cues[j]})));
  const cards=[...document.querySelectorAll('[data-turn]')];
  const playButton=bar.querySelector('[data-do=editPlay]');
  const rates=[1,1.25,.75,.9];
  let part=-1,selected=-1,url,loop=false,rate=0;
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
    if(!continuing)pass.seek(target===targets[0],audio.ended||target.clip>part||
      (target.clip===part && target.time>audio.currentTime));
    if(part!==target.clip){
      part=target.clip;
      if(url)URL.revokeObjectURL(url);
      url=URL.createObjectURL(clips[part].blob);
      audio.src=url;
    }
    audio.currentTime=target.time;
    audio.playbackRate=rates[rate];
    highlight(target.row);
    audio.play().catch(e=>{if(e.name!=='AbortError')toast('再生できませんでした。再生ボタンを押してください。')});
  }
  audio.ontimeupdate=()=>{
    if(part<0||audio.ended)return;
    const cue=clips[part].cues.findLastIndex(t=>t<=audio.currentTime);
    if(cue>=0)highlight(groups[part][cue].row);
  };
  audio.onplay=()=>playButton.innerHTML=icon('pause');
  audio.onpause=()=>playButton.innerHTML=icon('play');
  audio.onended=()=>{
    if(part+1<clips.length)play(targets.find(t=>t.clip===part+1),true);
    else if(!pass.end()&&loop)play(targets[0]);
  };
  const toggle=()=>{
    if(!audio.paused)audio.pause();
    else if(part<0||audio.ended)play(targets[0]);
    else audio.play().catch(()=>toast('音声を再生できませんでした。'));
  };
  const jump=row=>play(targets.find(t=>t.row===row));
  cards.forEach((el,i)=>{
    if(!targets.some(t=>t.row===i))return;
    el.tabIndex=0;
    el.setAttribute('role','button');
    el.onclick=()=>jump(i);
    el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();jump(i)}};
  });
  playButton.onclick=toggle;
  $('[data-do=editNext]').onclick=()=>play(targets.find(t=>t.row>selected) || targets[0]);
  $('[data-do=editPrev]').onclick=()=>jump(targets.findLast(t=>t.row<selected)?.row??targets[0].row);
  $('[data-do=editRate]').onclick=e=>{
    rate=(rate+1)%rates.length;
    audio.playbackRate=rates[rate];
    e.currentTarget.textContent=rates[rate]+'×';
  };
  $('[data-do=editLoop]').onclick=e=>e.currentTarget.setAttribute('aria-pressed',String(loop=!loop));
  const pause=()=>audio.pause();
  window.addEventListener('pagehide',pause);
  return ()=>{
    window.removeEventListener('pagehide',pause);
    audio.ontimeupdate=audio.onended=audio.onplay=audio.onpause=null;
    audio.pause();
    if(url)URL.revokeObjectURL(url);
  };
}
