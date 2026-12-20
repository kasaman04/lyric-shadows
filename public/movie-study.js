// Native Lyric Shadows movie view. Media and captions are served by this app.
(() => {
  'use strict';
  let mounted=null;
  const progressApi=window.MovieStudyProgress;
  const storage={getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)};
  let progress=progressApi.createStore(storage),deviceId='';
  function initialize(id){
    if(id===deviceId)return;
    deviceId=id;
    progress=progressApi.createCloudStore(storage,id,{
      writerId:window.crypto?.randomUUID?.()||`movie-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      async request(ledger){
        const response=await fetch(`/api/pet/${encodeURIComponent(id)}/movies`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(ledger),cache:'no-store',signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw Error('Movie progress sync failed');
        return response.json();
      },
      onChange:()=>window.dispatchEvent(new Event('movie-progress-change'))
    });
    void progress.sync();
  }
  window.addEventListener('online',()=>void progress.sync?.());
  window.addEventListener('focus',()=>void progress.sync?.());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void progress.sync?.();});
  setInterval(()=>{if(deviceId&&!document.hidden)void progress.sync?.();},15000);
  const escapeHtml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function phrasePattern(scene){
    if(!['phrase','idiom','that','omission'].includes(scene.category))return null;
    const phrase=(scene.targetPhrase||scene.title).trim().replace(/[.!?]+$/,'');
    const words=phrase.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/['’]/g,"['’']").replace(/\s+/g,'\\s+');
    return words?new RegExp('(\\b'+words+'\\b)','i'):null;
  }
  function splitHighlights(text,highlights){
    const parts=[];
    let offset=0;
    for(const phrase of highlights){
      const start=text.indexOf(phrase,offset);
      if(start<0)return [text];
      parts.push(text.slice(offset,start),phrase);
      offset=start+phrase.length;
    }
    parts.push(text.slice(offset));
    return parts;
  }
  function renderCaptionParts(element,parts,english){
    const [text]=parts;
    if(parts.length===1){element.textContent=text;return;}
    element.replaceChildren(...parts.map((part,index)=>{
      if(index%2===0)return part;
      const phrase=document.createElement(english?'strong':'span');
      phrase.className=english?'caption-target-phrase':'caption-target-translation';
      phrase.textContent=part;
      return phrase;
    }));
  }
  function mount(root,options){
    let destroyed=false;
    const isReal=options.kind==='shorts';
    const lifetime=new AbortController();
    const listen=(target,type,handler,settings={})=>target.addEventListener(type,handler,{...settings,signal:lifetime.signal});
    progress.refresh();
    function samplePass(p){p.pass.sample({time:p.video.currentTime,wall:performance.now(),rate:p.video.playbackRate,playing:!p.video.paused,audible:!p.video.muted&&p.video.volume>0,active:active===p.index&&!document.hidden,seeking:p.video.seeking});}
    function showCompleted(){
      const label=isReal?'ジャンル':'作品',target=isReal?progressApi.realLimit:progressApi.limit;
      feed.insertAdjacentHTML('beforeend',`<section class="movie-empty"><p>この${label}の会話はすべて${target}回聞き終わりました。</p><p>上のメニューから、別の${label}を選べます。</p><button type="button" class="movie-empty-back">映画一覧に戻る</button></section>`);
      const back=root.querySelector('.movie-empty-back');back.textContent=options.backLabel||'映画一覧に戻る';back.onclick=()=>options.home();
    }
    function finishPass(p){
      if(destroyed||active!==p.index)return;
      stopCaptionUpdates();renderCaptions(p,p.video.currentTime);
      samplePass(p);
      if(p.pass.finish(p.video.duration||p.scene.duration)){
        const result=progress.complete(p.scene.id);
        if(!result.persisted)announce('視聴回数を保存できません。このブラウザの保存設定を確認してください。');
        if(result.hidden){
          // Cloud sync may have already advanced the feed and released p inside complete().
          if(active===p.index)applyFilter(selectedWork,p.scene.id);
          announce(`${progressApi.limitFor(p.scene.id)}回聞いた会話を一覧から削除しました`);
          return;
        }
        renderControls(p);
      }
      p.pass.reset();
      if(shuffle&&visiblePlayers.length>1)advanceShuffle(p);
      else if(repeat||shuffle){p.video.currentTime=0;start(p);}
    }

  'use strict';
  const scenes=options.scenes||window.MOVIE_SCENES||[];
  const feed=root.querySelector('.feed');
  const notice=root.querySelector('.notice');
  const workSelect=root.querySelector('[data-movie-work]');
  const filters=(options.filters||[
    {key:'before',label:'ビフォア（三部作）',matches:s=>s.work.startsWith('Before ')},
    {key:'sunrise',label:'ビフォア・サンライズ',matches:s=>s.work==='Before Sunrise'},
    {key:'sunset',label:'ビフォア・サンセット',matches:s=>s.work==='Before Sunset'},
    {key:'midnight',label:'ビフォア・ミッドナイト',matches:s=>s.work==='Before Midnight'},
    {key:'eternal',label:'エターナル・サンシャイン',matches:s=>s.work==='Eternal Sunshine of the Spotless Mind'},
    {key:'will',label:'グッド・ウィル・ハンティング',matches:s=>s.work==='Good Will Hunting'},
    {key:'truman',label:'トゥルーマン・ショー',matches:s=>s.work==='The Truman Show'},
    {key:'all',label:'すべての作品',matches:()=>true}
  ]).filter(filter=>scenes.some(filter.matches));
  const params=new URLSearchParams(location.search);
  const requestedScene=scenes.find(scene=>scene.id===(options.sceneId || params.get('scene')));
  let storedWork='';try{storedWork=localStorage.getItem(options.storageKey||'movie-study-work')||'';}catch{}
  const validWork=key=>filters.some(filter=>filter.key===key);
  let selectedWork=validWork(options.work)?options.work:validWork(params.get('work'))?params.get('work'):
    requestedScene?filters.find(filter=>!['before','all'].includes(filter.key)&&filter.matches(requestedScene)).key:
    validWork(storedWork)?storedWork:filters[0]?.key;
  let visiblePlayers=[];
  const lastSceneByWork=new Map();
  for(const filter of filters){const option=document.createElement('option');option.value=filter.key;option.textContent=filter.label;workSelect.append(option);}
  const icon=paths=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  const icons={
    shuffle:icon('<path d="M3 6h2.5c5 0 8 12 13 12H21m-3-3 3 3-3 3M3 18h2.5c2 0 3.5-1.8 5-4M14 9c1.5-2 3-3 4.5-3H21m-3-3 3 3-3 3"/>'),
    repeat:icon('<path d="m17 2 4 4-4 4M21 6H8a5 5 0 0 0-5 5m4 11-4-4 4-4M3 18h13a5 5 0 0 0 5-5"/>'),
    save:icon('<path d="M5 3h14v18l-7-5-7 5V3Z"/>'),
    saved:icon('<path d="M5 3h14v18l-7-5-7 5V3Z" fill="currentColor"/>'),
    play:icon('<path d="m8 5 11 7-11 7V5Z" fill="currentColor" stroke="none"/>'),
    rewind:icon('<path d="M4 9a8 8 0 1 1 0 6M4 4v5h5M14 8h-4v4h3a2 2 0 1 1-3 2"/>'),
    pause:icon('<path d="M8 5v14M16 5v14" stroke-width="3"/>'),
    up:icon('<path d="m5 15 7-6 7 6"/>'),
    down:icon('<path d="m5 9 7 6 7-6"/>')
  };
  let active=-1,repeat=true,shuffle=false,captionMode=options.captionModes?.[0]||'both',noticeTimer,scrollFrame,captionFrame=0,snapTimer,pointerStart,suppressClickUntil=0;
  const saved=(()=>{try{return new Set(JSON.parse(localStorage.getItem('movie-study-saved')||'[]'));}catch{return new Set();}})();
  const format=t=>`${Math.floor((Number(t)||0)/60)}:${String(Math.floor((Number(t)||0)%60)).padStart(2,'0')}`;
  function announce(text){notice.textContent=text;notice.classList.add('visible');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>notice.classList.remove('visible'),1800);}
  // Keep scroll snap positions for the whole list, but only build nearby media.
  const nearby=new Set();
  const players=scenes.map((scene,index)=>{
    const section=document.createElement('section');section.className='scene';section.dataset.scene=scene.id;feed.append(section);
    return {scene,index,section,q:selector=>section.querySelector(selector)};
  });
  function prepare(player,playingVideo){
    const {scene,index,section,q}=player;
    if(nearby.has(player))return;
    nearby.add(player);
    const controller=new AbortController();
    const listen=(target,type,handler)=>target.addEventListener(type,handler,{signal:controller.signal});
    section.style.setProperty('--poster',`url("${scene.poster}")`);
    section.innerHTML=`
      <header class="topbar"><span class="scene-index">${index+1} / ${scenes.length}</span><span class="app-title">映画で英会話</span></header>
      <div class="video-window"${isReal?'':' role="button" tabindex="0"'}><video playsinline preload="none" poster="${scene.poster}" aria-label="${escapeHtml(scene.title)}" draggable="false"></video><span class="play-with-audio" aria-hidden="true" hidden>タップして音声付きで再生</span></div>
      <div class="captions" aria-hidden="true"><div class="caption-en" lang="en"></div><div class="caption-ja"></div></div>
      ${isReal?'<button type="button" class="playback-area"></button>':''}
      <nav class="actions" aria-label="会話の学習操作">
        ${isReal?`<button type="button" class="action shuffle" aria-label="ランダム再生" aria-pressed="false">${icons.shuffle}<span class="action-label">ランダム</span></button>`:''}
        <button type="button" class="action repeat on" aria-label="この会話をリピート" aria-pressed="true">${icons.repeat}<span class="action-label">リピート</span></button>
        <button type="button" class="action translation" aria-label="字幕表示を切り替える"><span class="translation-symbol" aria-hidden="true">文A</span><span class="action-label mode-label">英日</span></button>
        <button type="button" class="action save" aria-label="この会話を保存" aria-pressed="false"><span class="save-icon">${icons.save}</span><span class="action-label">保存</span></button>
      </nav>
      <div class="scene-meta"><p class="watch-count" aria-live="polite"></p><p class="work-title"></p><h1 class="scene-title"></h1><p class="scene-description"></p></div>
      <div class="transport"><span class="time elapsed">0:00</span><input class="seek" type="range" min="0" max="${scene.duration}" step="0.05" value="0" aria-label="会話の再生位置"><span class="time duration">${format(Math.ceil(scene.duration))}</span><button type="button" class="rewind" aria-label="5秒戻る" title="5秒戻る">${icons.rewind}<span>5秒戻る</span></button>${isReal?'':`<button type="button" class="play" aria-label="一時停止">${icons.pause}</button>`}</div>
      <nav class="swipe-nav" aria-label="会話の移動">
        <button type="button" class="swipe-back" title="下にスワイプ">${icons.down}<span class="swipe-text"></span></button>
        <button type="button" class="swipe" title="上にスワイプ">${icons.up}<span class="swipe-text"></span></button>
      </nav>`;
    if(playingVideo){
      playingVideo.poster=scene.poster;
      playingVideo.setAttribute('aria-label',scene.title);
      q('video').replaceWith(playingVideo);
    }
    const video=q('video');
    // Register before movie handlers can rewind/repeat or detach the video.
    if(!playingVideo)window.PetPlayback?.watch(video);
    q('.topbar').insertAdjacentHTML('afterbegin','<button class="movie-back" type="button" aria-label="映画一覧に戻る"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5-7 7 7 7"/></svg></button>');q('.movie-back').setAttribute('aria-label',options.backLabel||'映画一覧に戻る');q('.movie-back').onclick=()=>options.home();
    q('.work-title').textContent=scene.displayWork||scene.work;q('.scene-title').textContent=scene.title;q('.scene-description').textContent=`${scene.description} · ${format(Math.ceil(scene.duration))}`;
    const pattern=phrasePattern(scene);
    if((pattern||scene.category==='pattern')&&scene.source?.startsWith('https://')){
      const link=document.createElement('a');
      link.className='scene-source';link.href=scene.source;link.target='_blank';link.rel='noopener noreferrer';link.textContent='元動画';
      q('.work-title').append(' ',link);
    }
    const playbackArea=q(isReal?'.playback-area':'.video-window'),playButton=q('.play');
    const timedTranslation=isReal&&scene.captions.some(cue=>cue.jaHighlight||cue.highlights);
    Object.assign(player,{controller,video,playbackArea,playButton,phrasePattern:pattern,timedTranslation,lastCue:-2,userPaused:false,needsPlaybackGesture:false,pass:progressApi.createPass()});
    if(isReal)q('.shuffle').onclick=()=>{
      if(active!==index)return;
      repeat=false;
      setShuffle(!shuffle);
      announce(shuffle?'ランダム再生をオンにしました':'元の順番に戻しました');
      if(shuffle&&video.ended)advanceShuffle(player);
      else if(shuffle&&video.paused){player.userPaused=false;start(player);}
    };
    q('.repeat').onclick=()=>{
      repeat=!repeat;
      if(shuffle)setShuffle(false);
      else nearby.forEach(renderControls);
      announce(repeat?'この会話全体をリピート':'リピートをオフにしました');
    };
    q('.translation').onclick=()=>{const modes=options.captionModes||['both','en','ja','off'];captionMode=modes[(modes.indexOf(captionMode)+1)%modes.length];nearby.forEach(p=>{p.lastCue=-2;renderTime(p);renderControls(p);});announce({both:'英語と日本語を表示',en:'英語だけを表示',ja:'日本語だけを表示',off:options.kind==='shorts'&&scene.bakedEnglish?'アプリの字幕を非表示（英語は動画内）':'字幕を非表示'}[captionMode]);};
    q('.save').onclick=()=>{if(saved.has(scene.id))saved.delete(scene.id);else saved.add(scene.id);try{localStorage.setItem('movie-study-saved',JSON.stringify([...saved]));}catch{}renderControls(player);announce(saved.has(scene.id)?'この会話を保存しました':'保存を解除しました');};
    q('.rewind').onclick=()=>{samplePass(player);video.currentTime=Math.max(0,video.currentTime-5);renderTime(player);};
    const toggle=()=>{if(Date.now()<suppressClickUntil)return;if(video.paused){player.userPaused=false;start(player);}else{player.userPaused=true;video.pause();}};
    playbackArea.onclick=toggle;
    if(playButton){
      playButton.onclick=toggle;
      playbackArea.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();toggle();}};
    }
    listen(q('.seek'),'input',e=>{video.currentTime=Number(e.target.value);renderTime(player);});
    q('.swipe-back').onclick=()=>go(visiblePlayers.indexOf(player)-1);
    q('.swipe').onclick=()=>go(visiblePlayers.indexOf(player)+1);
    listen(video,'timeupdate',()=>{samplePass(player);renderTime(player);});listen(video,'ended',()=>finishPass(player));listen(video,'seeking',()=>{samplePass(player);renderTime(player);});listen(video,'seeked',()=>{samplePass(player);renderCaptions(player,video.currentTime);});
    listen(video,'play',()=>{player.needsPlaybackGesture=false;samplePass(player);renderControls(player);startCaptionUpdates(player);});
    listen(video,'pause',()=>{
      if(index===active&&video.paused)stopCaptionUpdates();
      samplePass(player);renderControls(player);renderCaptions(player,video.currentTime);
    });
    listen(video,'volumechange',()=>samplePass(player));listen(video,'loadedmetadata',()=>renderTime(player));
    listen(video,'error',()=>{if(index===active)announce('動画を読み込めません。ページを再読み込みしてください。');});
    listen(video,'playing',()=>warmNext(player));
    listen(video,'progress',()=>warmNext(player));
    renderControls(player);
  }
  function release(p){
    nearby.delete(p);
    p.controller.abort();
    p.video.pause();
    p.video.removeAttribute('src');
    p.video.load();
    p.section.replaceChildren();
    p.section.style.removeProperty('--poster');
    p.video=p.playbackArea=p.playButton=p.controller=null;
  }
  function warmNext(p){
    const v=p.video;
    if(active!==p.index||v.paused||document.hidden||navigator.connection?.saveData||v.readyState<3)return;
    const next=visiblePlayers[visiblePlayers.indexOf(p)+1];
    if(!next?.video||next.video.hasAttribute('src'))return;
    // Leave bandwidth to the current clip until the remainder or ten seconds are buffered.
    for(let i=0;i<v.buffered.length;i++){
      if(v.buffered.start(i)>v.currentTime||v.buffered.end(i)<Math.min(v.duration-.1,v.currentTime+10))continue;
      next.video.preload=next.scene.duration<=15?'auto':'metadata';
      next.video.src=next.scene.video;
      break;
    }
  }
  function renderControls(p){
    const count=progress.count(p.scene.id),status=progress.status?.();
    p.q('.watch-count').textContent=count||status?.confirmed?`聞いた回数 ${count} / ${progressApi.limitFor(p.scene.id)}回${status?.phase==='error'?' · 未同期':''}`:status?.phase==='error'?'回数を確認できません。接続後に自動で再確認します。':'保存済みの回数を確認中…';
    p.q('.repeat').classList.toggle('on',repeat);p.q('.repeat').setAttribute('aria-pressed',String(repeat));
    if(isReal){
      p.q('.shuffle').classList.toggle('on',shuffle);
      p.q('.shuffle').setAttribute('aria-pressed',String(shuffle));
    }
    const isSaved=saved.has(p.scene.id);p.q('.save').classList.toggle('on',isSaved);p.q('.save').setAttribute('aria-pressed',String(isSaved));p.q('.save-icon').innerHTML=isSaved?icons.saved:icons.save;
    p.q('.mode-label').textContent=(options.kind==='shorts'?{both:'英日',en:'英語',ja:'日本語',off:'字幕オフ'}:{both:'英日',en:'英語',ja:'日本語',off:'字幕オフ'})[captionMode];
    const needsPlaybackGesture=p.needsPlaybackGesture&&p.video.paused;
    p.q('.play-with-audio').hidden=!needsPlaybackGesture;
    const playLabel=needsPlaybackGesture?'音声付きで再生':'動画を再生';
    p.playbackArea.setAttribute('aria-label',p.video.paused?playLabel:'動画を一時停止');
    if(p.playButton){
      p.playButton.innerHTML=p.video.paused?icons.play:icons.pause;
      p.playButton.setAttribute('aria-label',p.video.paused?'再生':'一時停止');
    }
  }
  function renderTime(p){
    const time=p.video.currentTime;p.q('.elapsed').textContent=format(time);p.q('.seek').value=time;p.q('.seek').setAttribute('aria-valuetext',`${format(time)} / ${format(Math.ceil(p.scene.duration))}`);
    renderCaptions(p,time);
  }
  function renderCaptions(p,time){
    const index=p.scene.captions.findIndex(c=>time>=c.start&&time<c.end);
    const cue=p.scene.captions[index];
    if(index!==p.lastCue){
      p.lastCue=index;
      const en=p.q('.caption-en'),ja=p.q('.caption-ja');
      const english=cue?.en||'',japanese=cue?.ja||'';
      const enParts=cue?.highlights?splitHighlights(english,cue.highlights.en):english.split(p.phrasePattern||undefined);
      const jaTargets=cue?.highlights?.ja||(cue?.jaHighlight?[cue.jaHighlight.text]:[]);
      renderCaptionParts(en,enParts,true);
      renderCaptionParts(ja,splitHighlights(japanese,jaTargets),false);
      const foreign=Boolean(cue?.language&&cue.language!=='en');
      en.hidden=!cue||foreign||!cue.en||!['both','en'].includes(captionMode);
      ja.hidden=!cue||captionMode==='off'||(!foreign&&!['both','ja'].includes(captionMode));
      fitCaptions(p);
    }
  }
  function stopCaptionUpdates(){
    if(captionFrame)cancelAnimationFrame(captionFrame);
    captionFrame=0;
  }
  function startCaptionUpdates(p){
    if(!p.timedTranslation||active!==p.index||captionFrame)return;
    const update=()=>{
      captionFrame=0;
      if(destroyed||active!==p.index||p.video.paused||p.video.ended)return;
      renderCaptions(p,p.video.currentTime);
      captionFrame=requestAnimationFrame(update);
    };
    captionFrame=requestAnimationFrame(update);
  }
  function fitCaptions(p){
    const en=p.q('.caption-en'),ja=p.q('.caption-ja'),box=p.q('.captions');en.style.removeProperty('font-size');ja.style.removeProperty('font-size');
    let enSize=parseFloat(getComputedStyle(en).fontSize),jaSize=parseFloat(getComputedStyle(ja).fontSize);
    const budget=feed.clientHeight*(feed.clientHeight<=730?.175:.145);
    for(let i=0;i<12&&box.getBoundingClientRect().height>budget;i++){enSize=Math.max(14,enSize-1);jaSize=Math.max(12,jaSize-1);en.style.fontSize=`${enSize}px`;ja.style.fontSize=`${jaSize}px`;}
  }
  async function start(p){
    if(destroyed||active!==p.index||document.hidden)return;
    const video=p.video;
    if(video.ended){p.pass.reset();video.currentTime=0;}
    video.loop=false;video.playbackRate=1;
    video.preload='auto';
    if(!video.hasAttribute('src')||video.error)video.src=p.scene.video;
    try{await video.play();}catch(error){
      if(error.name==='NotAllowedError'&&active===p.index&&p.video===video&&video.paused&&!p.userPaused&&!document.hidden){
        p.needsPlaybackGesture=true;
      }
    }
    if(p.video!==video)return;
    if(destroyed||active!==p.index){video.pause();return;}
    renderControls(p);
  }
  function shuffled(list,first){
    const order=list.filter(p=>p!==first);
    for(let i=order.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [order[i],order[j]]=[order[j],order[i]];
    }
    if(first)order.unshift(first);
    return order;
  }
  // CSS order keeps a mode switch from detaching the playing video or resetting its pass.
  function layoutOrder(){
    feed.classList.toggle('is-shuffled',shuffle);
    visiblePlayers.forEach((p,i)=>{p.section.style.order=shuffle?String(i):'';});
  }
  function setShuffle(enabled){
    shuffle=enabled;
    const current=players[active];
    if(shuffle)visiblePlayers=shuffled(visiblePlayers,current);
    else visiblePlayers.sort((a,b)=>a.index-b.index);
    layoutOrder();
    feed.scrollTo({top:visiblePlayers.indexOf(current)*feed.clientHeight,behavior:'instant'});
    updateWindow(current);
    nearby.forEach(renderControls);
    warmNext(current);
  }
  function advanceShuffle(current){
    if(visiblePlayers.length<2){start(current);return;}
    let next=visiblePlayers.indexOf(current)+1;
    if(next===visiblePlayers.length){
      visiblePlayers=shuffled(visiblePlayers);
      if(visiblePlayers[0]===current){
        const j=1+Math.floor(Math.random()*(visiblePlayers.length-1));
        [visiblePlayers[0],visiblePlayers[j]]=[visiblePlayers[j],visiblePlayers[0]];
      }
      layoutOrder();
      next=0;
    }
    feed.scrollTo({top:next*feed.clientHeight,behavior:'instant'});
    activate(visiblePlayers[next].index);
  }
  function activate(index,playingVideo){
    if(index===active||!players[index]||players[index].section.hidden)return;
    stopCaptionUpdates();
    const previous=players[active],p=players[index];
    if(previous){previous.video.pause();previous.section.classList.remove('is-active');}
    // Keep the same audio-enabled media element across automatic transitions.
    if(shuffle&&previous){playingVideo=previous.video;release(previous);}
    if(playingVideo&&nearby.has(p))release(p);
    active=index;
    prepare(p,playingVideo);
    p.section.classList.add('is-active');
    p.userPaused=false;p.pass.reset();
    if(p.video.currentTime>0)p.video.currentTime=0;
    p.lastCue=-2;renderTime(p);start(p);
    updateWindow(p);
    lastSceneByWork.set(selectedWork,p.scene.id);updateLocation();
  }
  function updateWindow(p){
    const position=visiblePlayers.indexOf(p);
    const windowPlayers=visiblePlayers.slice(Math.max(0,position-1),position+2);
    nearby.forEach(other=>{if(!windowPlayers.includes(other))release(other);});
    windowPlayers.forEach(other=>{
      prepare(other);
      const i=visiblePlayers.indexOf(other);
      other.q('.scene-index').textContent=`${other.number} / ${visiblePlayers.length}`;
      other.q('.swipe-nav').hidden=visiblePlayers.length<2;
      other.q('.swipe-back .swipe-text').textContent=!shuffle&&i===0?'最後の会話へ':'前の会話へ';
      other.q('.swipe .swipe-text').textContent=!shuffle&&i===visiblePlayers.length-1?'最初の会話へ':'次の会話へ';
    });
  }
  function updateLocation(){const url=new URL(location.href);url.searchParams.set('work',selectedWork);if(players[active])url.searchParams.set('scene',players[active].scene.id);else url.searchParams.delete('scene');url.searchParams.delete('song');const hash=options.playerHash||'movie-player';const entering=location.hash!=='#'+hash;url.hash=hash;history[entering?'pushState':'replaceState'](null,'',url);}
  function applyFilter(key,sceneId){
    if(!validWork(key))return;
    const previousOrder=shuffle&&key===selectedWork?visiblePlayers:null;
    const previous=players[active];
    clearTimeout(snapTimer);if(scrollFrame)cancelAnimationFrame(scrollFrame);scrollFrame=null;pointerStart=null;edgeTouch=null;
    selectedWork=key;workSelect.value=key;
    const filter=filters.find(filter=>filter.key===key);
    stopCaptionUpdates();
    nearby.forEach(p=>{p.video.pause();p.section.classList.remove('is-active');});
    players.forEach(p=>{p.section.hidden=!filter.matches(p.scene)||progress.hidden(p.scene.id);});
    visiblePlayers=players.filter(p=>!p.section.hidden);
    visiblePlayers.forEach((p,i)=>{
      p.number=i+1;
      p.section.setAttribute('aria-label',`会話${p.number} ${p.scene.title}`);
    });
    // Use the original scene order: the completed scene is no longer in visiblePlayers.
    const requestedId=sceneId||lastSceneByWork.get(key);
    const anchor=players.find(p=>p.scene.id===requestedId&&filter.matches(p.scene));
    let target=anchor
      ? visiblePlayers.find(p=>p.index>=anchor.index)||visiblePlayers.at(-1)
      : visiblePlayers[0];
    if(shuffle){
      // A completed clip can disappear through local playback or cloud sync mid-round.
      if(previousOrder&&previousOrder.includes(anchor)){
        visiblePlayers=previousOrder.filter(p=>!p.section.hidden);
        target=previousOrder.slice(previousOrder.indexOf(anchor)).find(p=>!p.section.hidden);
        if(!target){visiblePlayers=shuffled(visiblePlayers);target=visiblePlayers[0];}
      }else{
        visiblePlayers=shuffled(visiblePlayers);
        target=visiblePlayers[0];
      }
      layoutOrder();
    }
    active=-1;
    root.querySelector('.movie-empty')?.remove();
    if(target){
      const playingVideo=shuffle&&previous?previous.video:null;
      if(playingVideo)release(previous);
      feed.scrollTo({top:visiblePlayers.indexOf(target)*feed.clientHeight,behavior:'instant'});
      activate(target.index,playingVideo);
    }else{nearby.forEach(release);showCompleted();updateLocation();}
    try{localStorage.setItem(options.storageKey||'movie-study-work',key);}catch{}
  }
  function refreshProgress(){
    progress.refresh();
    if(visiblePlayers.some(p=>progress.hidden(p.scene.id)))applyFilter(selectedWork,players[active]?.scene.id);
    nearby.forEach(renderControls);
  }
  listen(window,'storage',event=>{if(event.key===progressApi.key||event.key===`${progressApi.key}:cloud:${deviceId}`)refreshProgress();});
  listen(window,'movie-progress-change',refreshProgress);
  workSelect.addEventListener('change',()=>{applyFilter(workSelect.value);announce(`${filters.find(f=>f.key===selectedWork).label} · ${visiblePlayers.length}本`);});
  // Manual navigation wraps without playing intervening clips.
  function go(index){
    const count=visiblePlayers.length;
    if(count<2)return;
    const position=(index+count)%count;
    const jump=index!==position||Math.abs(position-visiblePlayers.indexOf(players[active]))>1;
    const instant=jump||matchMedia('(prefers-reduced-motion: reduce)').matches;
    feed.scrollTo({top:position*feed.clientHeight,behavior:instant?'instant':'smooth'});
    if(instant)activate(visiblePlayers[position].index);
  }
  function edgeDirection(){
    if(visiblePlayers.length<2)return 0;
    if(feed.scrollTop<=1&&players[active]===visiblePlayers[0])return -1;
    if(feed.scrollTop+feed.clientHeight>=feed.scrollHeight-1&&players[active]===visiblePlayers.at(-1))return 1;
    return 0;
  }
  // Native scroll snapping handles the interior. Only catch outward gestures
  // that start at an edge, so arriving there never skips the first or last clip.
  let edgeTouch=null;
  listen(feed,'touchstart',e=>{
    edgeTouch=null;
    if(e.touches.length!==1||e.target.closest('input,select'))return;
    const direction=edgeDirection();
    const touch=e.touches[0];
    if(direction)edgeTouch={direction,x:touch.clientX,y:touch.clientY};
  },{passive:true});
  listen(feed,'touchmove',e=>{
    if(!edgeTouch)return;
    if(e.touches.length!==1){edgeTouch=null;return;}
    // Stop native momentum at the boundary so it cannot swallow the next tap.
    const touch=e.touches[0];
    const distance=(edgeTouch.y-touch.clientY)*edgeTouch.direction;
    if(distance<0){edgeTouch=null;return;}
    if(distance>Math.abs(touch.clientX-edgeTouch.x)&&e.cancelable)e.preventDefault();
  },{passive:false});
  listen(feed,'touchcancel',()=>{edgeTouch=null;},{passive:true});
  listen(feed,'touchend',e=>{
    const start=edgeTouch;
    edgeTouch=null;
    if(!start||e.touches.length||edgeDirection()!==start.direction)return;
    const touch=e.changedTouches[0];
    const distance=(start.y-touch.clientY)*start.direction;
    if(distance<50||distance<Math.abs(touch.clientX-start.x)*1.1)return;
    if(e.cancelable)e.preventDefault();
    go(start.direction<0?-1:visiblePlayers.length);
  },{passive:false});
  // Treat a wheel gesture and its momentum as one action at either boundary.
  let lastWheel=-Infinity,wrappedWheel=false;
  listen(feed,'wheel',e=>{
    if(e.ctrlKey||Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;
    const newGesture=e.timeStamp-lastWheel>180;
    lastWheel=e.timeStamp;
    if(newGesture)wrappedWheel=false;
    if(wrappedWheel){if(e.cancelable)e.preventDefault();return;}
    const direction=edgeDirection();
    if(!newGesture||!direction||Math.sign(e.deltaY)!==direction)return;
    if(e.cancelable)e.preventDefault();
    wrappedWheel=true;
    go(direction<0?-1:visiblePlayers.length);
  },{passive:false});
  listen(feed,'scroll',()=>{clearTimeout(snapTimer);snapTimer=setTimeout(()=>{const top=Math.round(feed.scrollTop/feed.clientHeight)*feed.clientHeight;if(Math.abs(feed.scrollTop-top)>1)feed.scrollTo({top,behavior:'smooth'});},160);if(scrollFrame)return;scrollFrame=requestAnimationFrame(()=>{scrollFrame=null;const p=visiblePlayers[Math.round(feed.scrollTop/feed.clientHeight)];if(p)activate(p.index);});},{passive:true});
  listen(feed,'pointerdown',e=>{if(e.pointerType!=='mouse'||e.target.closest('button:not(.playback-area),input,a,select'))return;pointerStart={x:e.clientX,y:e.clientY};});
  listen(window,'pointerup',e=>{if(!pointerStart)return;const dx=e.clientX-pointerStart.x,dy=e.clientY-pointerStart.y;pointerStart=null;if(Math.abs(dy)>=60&&Math.abs(dy)>Math.abs(dx)*1.1){suppressClickUntil=Date.now()+400;go(visiblePlayers.indexOf(players[active])+(dy<0?1:-1));}});
  listen(window,'keydown',e=>{if(e.target.matches('input,select,textarea'))return;if(['ArrowDown','PageDown','ArrowUp','PageUp'].includes(e.key)){e.preventDefault();go(visiblePlayers.indexOf(players[active])+(['ArrowDown','PageDown'].includes(e.key)?1:-1));}else if(e.key==='Home'||e.key==='End'){e.preventDefault();go(e.key==='Home'?0:visiblePlayers.length-1);}});
  listen(document,'visibilitychange',()=>{if(active<0)return;const p=players[active];if(document.hidden)p.video.pause();else if(!p.userPaused)start(p);});
  const resizeObserver=new ResizeObserver(()=>{if(active>=0){feed.scrollTo({top:visiblePlayers.indexOf(players[active])*feed.clientHeight,behavior:'instant'});fitCaptions(players[active]);}});resizeObserver.observe(feed);
  applyFilter(selectedWork,requestedScene?.id);

    return {destroy(){
      destroyed=true;active=-1;lifetime.abort();resizeObserver.disconnect();
      stopCaptionUpdates();
      clearTimeout(noticeTimer);clearTimeout(snapTimer);if(scrollFrame)cancelAnimationFrame(scrollFrame);
      window.PetPlayback?.flush();
      nearby.forEach(release);
      root.remove();
    }};
  }
  function close({keepLocation=false}={}){
    if(!mounted)return;
    const {playerHash='movie-player',homeHash='movies'}=mounted;mounted.destroy();mounted=null;document.body.classList.remove('movie-study-open');
    if(!keepLocation&&location.hash==='#'+playerHash){
      const url=new URL(location.href);url.searchParams.delete('work');url.searchParams.delete('scene');url.hash=homeHash;history.replaceState(null,'',url);
    }
  }
  function open(options){
    close({keepLocation:true});
    const container=options.container;
    container.className='page-movies';
    container.innerHTML='<div class="movie-study"><div class="work-switcher"><label for="movie-work-select">作品を選ぶ</label><select id="movie-work-select" data-movie-work aria-label="作品を選ぶ"></select></div><main class="feed" aria-label="映画の会話フィード"></main><div class="notice" role="status" aria-live="polite"></div></div>';
    if(options.kind==='shorts'){const view=container.querySelector('.movie-study');view.classList.add('real-shorts-study');view.querySelector('.work-switcher label').textContent='ジャンルを選ぶ';view.querySelector('select').setAttribute('aria-label','ジャンルを選ぶ');view.querySelector('.feed').setAttribute('aria-label','リアル英会話フィード');}
    document.body.classList.add('movie-study-open');
    mounted=mount(container.querySelector('.movie-study'),options);mounted.playerHash=options.playerHash||'movie-player';mounted.homeHash=options.homeHash||'movies';
  }
  function library(config={}){
    progress.refresh();
    const scenes=config.scenes||window.MOVIE_SCENES||[];
    const target=config.portrait?progressApi.realLimit:progressApi.limit;
    const collections=config.collections||[
      {key:'before',title:'ビフォア三部作',sub:'BEFORE TRILOGY',matches:s=>s.work.startsWith('Before '),description:'出会いから再会、その先へ。二人の自然な会話をじっくりと。'},
      {key:'eternal',title:'エターナル・サンシャイン',sub:'ETERNAL SUNSHINE',matches:s=>s.work==='Eternal Sunshine of the Spotless Mind',description:'出会い、すれ違い、もう一度。記憶をめぐる会話をたどる。'},
      {key:'will',title:'グッド・ウィル・ハンティング',sub:'GOOD WILL HUNTING',matches:s=>s.work==='Good Will Hunting',description:'友情、恋愛、自分の未来。心を開いていく会話から学ぶ。'},
      {key:'truman',title:'トゥルーマン・ショー',sub:'THE TRUMAN SHOW',matches:s=>s.work==='The Truman Show',description:'いつもの日常から、本当の世界へ。疑問と決断を言葉にする。'}
    ];
    const card=(key,title,sub,all,description)=>{
      if(!all.length)return '';
      const list=all.filter(s=>!progress.hidden(s.id));
      const minutes=Math.round(list.reduce((n,s)=>n+s.duration,0)/60);
      const images=config.portrait?[all[0],all[Math.floor(all.length/2)],all[all.length-1]]:key==='before'?['train-invitation','sunset-vienna','midnight-train'].map(id=>all.find(s=>s.id===id)).filter(Boolean):[all[0]];
      return `<article class="movie-collection"><button type="button" class="movie-collection-open" onclick="${config.portrait?'showRealShorts':'showMovieStudy'}('${key}')" aria-label="${escapeHtml(title)}を学ぶ"><span class="movie-collection-art ${key==='before'||config.portrait?'movie-filmstrip':''}">${images.map(s=>`<img src="${escapeHtml(s.poster)}" alt="" loading="lazy">`).join('')}<span class="movie-card-play" aria-hidden="true">▶</span></span><span class="movie-collection-copy"><span class="movie-collection-meta">${escapeHtml(sub)} · ${list.length}会話 · 約${minutes}分</span><strong>${escapeHtml(title)}</strong><span class="movie-collection-description">${escapeHtml(description)}</span><span class="movie-collection-start">会話を見る <span aria-hidden="true">→</span></span></span></button>${key==='before'?'<div class="movie-work-shortcuts" aria-label="ビフォアの作品を選ぶ"><button type="button" onclick="showMovieStudy(\'sunrise\')">サンライズ</button><button type="button" onclick="showMovieStudy(\'sunset\')">サンセット</button><button type="button" onclick="showMovieStudy(\'midnight\')">ミッドナイト</button></div>':''}</article>`;
    };
    return `<section class="home-library movie-library" aria-labelledby="${config.portrait?'real-shorts-library-title':'movie-library-title'}"><div class="section-heading"><div><p class="section-eyebrow">${config.portrait?'REAL CONVERSATIONS':'LEARN WITH MOVIES'}</p><h2 id="${config.portrait?'real-shorts-library-title':'movie-library-title'}">${config.portrait?'リアルな英会話で学ぶ':'映画の会話で学ぶ'}</h2></div><span>${scenes.filter(s=>!progress.hidden(s.id)).length}会話</span></div><p class="movie-library-intro">${config.portrait?'海外の人の自然な会話を、動画と英日字幕で。':'作品を選んで、動画と英日字幕で。'}最後まで聞くと1回。${target}回聞いた会話は一覧から自動で削除されます。</p><div class="movie-collection-grid">${collections.map(c=>card(c.key,c.title,c.sub,scenes.filter(c.matches),c.description)).join('')}</div></section>`;
  }
  function lessonProgress(scenes) {
    progress.refresh();
    const unseen = scenes.filter(scene => !progress.count(scene.id));
    const next = unseen[0] || scenes.find(scene => !progress.hidden(scene.id));
    return { watched: scenes.length - unseen.length, total: scenes.length, sceneId: next?.id };
  }
  window.MovieStudy={open,close,library,initialize,lessonProgress};
})();
