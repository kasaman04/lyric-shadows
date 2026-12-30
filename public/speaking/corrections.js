import { $,api,esc,icon,ib,header,clock,toast,avatar } from './ui.js';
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
function counts(r){
  return Object.entries(labels).map(([key,label])=>{
    const n=r.edits.filter(l=>l.status===key).length;
    return n?`<span class="grade ${key}">${label} ${n}</span>`:'';
  }).join('');
}
export function correctionCard(r){
  const total=r.lines.filter(l=>l.who==='me').length;
  if(!total)return '';
  if(complete(r))return `<button class="grade-card" data-do="corrections">
    <span class="row"><strong>あなたの全発言を添削　${total}件</strong>${icon('right')}</span>
    <span class="grades">${counts(r)}</span>
    <span class="grade-link">${icon('book')} 添削と会話の復習を見る${r.editClips?.length?' ・ '+progress(r):''}</span></button>`;
  if(jobs.has(r))return `<p class="working">全発言を添削中…　${r.edits?.length||0} / ${spoken(r).length} 行</p>`;
  return `<section class="notice"><strong>あなたの全発言を添削　${total}件</strong>${r.editError?`<p class="warn">${esc(r.editError)}</p>`:''}<p>この通話の文字起こしをOpenAIに送り、言い方と理由を確認できます。</p><button data-do="correct" class="pill">${r.edits?.length?'添削を再開':'全発言を添削'}（API利用）</button></section>`;
}
export function cancelCorrections(r){
  jobs.get(r)?.abort();
}
export async function correct(r,save,refresh){
  if(r.demo||r.deleted||jobs.has(r)||complete(r)||!r.lines.some(l=>l.who==='me'))return;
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
        if(!Object.hasOwn(labels,t.status))throw Error('添削結果を確認できませんでした。');
        return {...t,index,who,en:t.status==='good'?text:t.en};
      });
      r.edits.push(...batch);
      await save(r);
      refresh(r);
    }
  }catch(e){
    if(!r.deleted){r.editError=e.message;await save(r)}
  }finally{jobs.delete(r);refresh(r)}
}

function row(r,t,p,i){
  const line=r.lines[t.index];
  const time=`<time>${clock(line.at)}</time>`;
  if(t.who==='partner')return `<section class="partner-turn" data-turn="${i}">
    ${avatar(p)}<div><small>${p.name}　${time}</small><div lang="en">${esc(line.text)}</div><p>${esc(t.ja)}</p></div></section>`;
  const good=t.status==='good';
  return `<article class="learner-turn" data-turn="${i}">
    <div class="row"><small>あなた　${time}</small><span class="grade ${t.status}">${labels[t.status]}</span></div>
    ${good?'':`<p class="source">${esc(line.text)}</p>`}
    ${t.en?`${good?'':`<small class="accent">${t.status==='unclear'?'文脈からの推測':'言い換え例'}</small>`}<strong lang="en">${esc(t.en)}</strong><p>${esc(t.ja)}</p>`:''}
    <div class="note">${icon('hint')} ${esc(t.reason)}</div></article>`;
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

export function showCorrections(r,p,screen,eleven,finishPlay){
  screen(header('全発言の添削','summary')+`
    <div class="row"><h1>${p.name}との会話</h1><small>${clock(r.duration)}</small></div>
    <div class="grades">${counts(r)}</div>
    <p>「要確認」は、聞き取り違いや言いかけの可能性がある発言です。文法ミスには数えません。</p>
    <div id="voiceOrder"></div>
    <div class="edited-talk">${r.edits.map((t,i)=>row(r,t,p,i)).join('')}</div>
    <button data-do="summary" class="link">振り返りへ戻る</button>
    <div id="editPlayer"></div>`);
  active=r;
  finish=()=>finishPlay(r,r);
  renderAudio(r,eleven);
}
function renderAudio(r,eleven){
  if(active!==r)return;
  const area=$('#voiceOrder');
  const groups=groupsFor(r.edits);
  const done=r.editClips?.length||0;
  if(r.demo){area.innerHTML='<p class="demo">無音デモ ・ 添削の例です</p>';return}
  if(!groups.length){area.textContent='再生できる英文がありません。';return}
  if(done===groups.length){
    area.innerHTML='<button class="pill" data-do="editPlay">'+icon('play')+' 添削後の会話を再生</button>';
    dispose=bindPlayer(r.editClips,groups,progress(r),finish);
    return;
  }
  if(voicing.has(r)){area.innerHTML=`<p class="working">復習音声を作成中…　${done} / ${groups.length}</p>`;return}
  if(!eleven){area.textContent='音声作成にはElevenLabsの設定が必要です。';return}
  const remaining=groups.slice(done).flat().reduce((n,t)=>n+t.en.length,0);
  area.innerHTML=`<div class="voice-order">
    <strong>添削後の会話を音声で復習</strong>
    <p>相手の発言とあなたの添削後の英文を、元の順番で読み上げます。推測例も含み、英文がない箇所は飛ばします。</p>
    <p>残り${remaining.toLocaleString('ja-JP')}文字をElevenLabsに送り、クレジットを使用します。作った音声はこのブラウザに保存します。</p>
    <button class="pill" data-do="editGenerate">${icon('sound')} ${done?'音声作成を再開':'会話の音声を作成'}</button></div>`;
}

export async function voiceCorrections(r,save,eleven){
  if(r.demo||r.deleted||r!==active||!eleven||voicing.has(r))return;
  const groups=groupsFor(r.edits);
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
  document.querySelectorAll('[data-do=editPlay]').forEach(b=>b.onclick=toggle);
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
