import { spacedClip } from './review-audio.mjs';
import { trackBuffer,trackMedia } from './review-listening.mjs';

// Avoid relying on WAV Blob playback or a delayed play() on iOS.
// Start Web Audio on the tap and decode the original MP3 directly.
// Elsewhere keep native media playback for pitch-preserving speed changes.
export function dialoguePlayer(clips,groups,{playing,highlight,finished,notify}){
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||
    (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  let method=ios?'buffer':'media';
  let ctx,node,started,timer,media,url,upcoming,current,request;
  let part=-1,index=0,offset=0,rate=1,ended=false;
  // Reuse short prepared segments on replay without retaining unbounded PCM.
  const prepared=new Map();
  const cacheLimit=24*1024*1024;
  let remaining=cacheLimit;
  let stopListening;
  function startListening(){
    stopListening=node?trackBuffer(()=>Math.min(time(),current.buffer.duration),rate,current):trackMedia(media,current);
  }
  function getContext(){
    if(!ctx||ctx.state==='closed')ctx=new AudioContext();
    return ctx;
  }
  function prepare(n){
    if(n>=clips.length)return;
    if(upcoming?.n===n)return upcoming;
    if(prepared.has(n))return prepared.get(n);
    const entry={n};
    const context=method==='buffer'?ctx:null;
    entry.ready=spacedClip(clips[n],groups[n],groups[n+1]?.[0],
      context?bytes=>context.decodeAudioData(bytes):undefined,context)
      .then(clip=>{
        entry.clip=clip;
        const size=clip.buffer?clip.buffer.length*clip.buffer.numberOfChannels*4:clip.blob.size;
        if(remaining>=size&&entry===upcoming){
          prepared.set(n,entry);
          remaining-=size;
        }
        return clip;
      },()=>null);
    upcoming=entry;
    return entry;
  }
  if(!ios)prepare(0);
  function time(){
    if(node)return offset+(ctx.currentTime-started)*rate;
    return media?.currentTime??offset;
  }
  function update(){
    if(!current||!request)return;
    const at=time();
    const cue=current.cues.findLastIndex(t=>t<=at);
    if(cue>=0){
      index=cue;
      highlight(groups[part][index].row);
    }
  }
  function stop(){
    stopListening?.();
    stopListening=null;
    request=null;
    clearInterval(timer);
    if(node){
      node.onended=null;
      try{node.stop()}catch{} // The source may have failed to start.
      node.disconnect();
      node=null;
    }
    if(media){
      media.onpause=media.onended=media.ontimeupdate=media.onerror=null;
      media.pause();
    }
  }
  function release(){
    stop();
    if(url)URL.revokeObjectURL(url);
    media=url=current=upcoming=null;
    prepared.clear();
    remaining=cacheLimit;
    ctx?.close().catch(()=>{});
    ctx=null;
  }
  function pause(){
    if(!request)return;
    if(current)offset=time();
    stop();
    playing(false);
  }
  function complete(token){
    if(request!==token)return;
    stop();
    ended=true;
    playing(false);
    finished(part);
  }
  function recover(token){
    if(request!==token)return;
    // Native and Web Audio use the same spaced timeline. The original
    // MP3 has different timestamps, so restart only that line on fallback.
    const resumeAt=method==='media'&&current?time():0;
    release();
    offset=resumeAt;
    if(method==='original'){
      // A failed native fallback must not trap every later tap in that mode.
      method=ios?'buffer':'media';
      playing(false);
      notify('元の音声を開けませんでした。再生ボタンでもう一度お試しください。');
      return;
    }
    method=method==='media'?'buffer':'original';
    if(method==='original')notify('間を追加できないため、元の音声で再生します。');
    start();
  }
  async function start(){
    const token={};
    request=token;
    ended=false;
    playing(true);
    try{
      if(method==='buffer'){
        getContext();
        // Call resume before any await, including loading the clip.
        if(ctx.state!=='running'){
          const timeout=setTimeout(()=>recover(token),3000);
          try{await ctx.resume()}finally{clearTimeout(timeout)}
          if(request!==token)return;
        }
      }
      if(!current){
        let clip=clips[part];
        if(method!=='original'){
          const entry=prepare(part);
          clip=entry.clip||await entry.ready;
          if(request!==token)return;
          if(!clip)return recover(token);
          upcoming=null;
        }
        current=clip;
        offset=Math.max(offset,clip.cues[index]);
        if(method!=='original')prepare(part+1);
      }
      if(current.buffer){
        node=ctx.createBufferSource();
        node.buffer=current.buffer;
        node.playbackRate.value=rate;
        node.connect(ctx.destination);
        node.onended=()=>complete(token);
        started=ctx.currentTime;
        node.start(0,offset);
        startListening();
        timer=setInterval(update,70);
      }else{
        media??=new Audio();
        if(!url){
          url=URL.createObjectURL(current.blob);
          media.src=url;
        }
        media.onerror=()=>recover(token);
        media.onpause=()=>{if(media.paused&&!media.ended&&!media.error)pause()};
        media.onended=()=>{if(media.ended)complete(token)};
        media.ontimeupdate=update;
        media.currentTime=offset;
        media.playbackRate=rate;
        startListening();
        await media.play();
      }
    }catch{recover(token)}
  }
  return {
    get running(){return !!request},
    get ended(){return ended},
    get part(){return part},
    get index(){return index},
    play(target){
      stop();
      if(part!==target.clip){
        if(url)URL.revokeObjectURL(url);
        url=current=null;
      }
      part=target.clip;
      index=target.index;
      offset=current?.cues[index]??0;
      highlight(target.row);
      start();
    },
    resume:start,pause,getContext,
    setRate(value){
      stopListening?.();
      if(node){
        offset=time();
        started=ctx.currentTime;
        node.playbackRate.value=value;
      }
      if(media)media.playbackRate=value;
      rate=value;
      if(request&&current&&(node||media))startListening();
    },
    close:release
  };
}
