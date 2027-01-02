import { turnWave,clipBytes } from './review-audio.mjs';
import { trackBuffer,trackMedia } from './review-listening.mjs';

// A transcript row can span several synthesis inputs or even two audio files.
// Slice at sample boundaries so a late timer can't play the next speaker.
export async function readTurn(ctx,clips,groups,row,current){
  const pieces=[];
  let length=0;
  for(let i=0;i<groups.length;i++){
    const group=groups[i];
    const first=group.findIndex(t=>t.row===row);
    if(first<0)continue;
    const after=group.findLastIndex(t=>t.row===row)+1;
    const {cues}=clips[i];
    const decoded=await ctx.decodeAudioData(await clipBytes(clips[i]));
    if(!current())return;
    const begin=Math.round(cues[first]*decoded.sampleRate);
    const end=after===group.length?decoded.length:Math.min(decoded.length,Math.round(cues[after]*decoded.sampleRate));
    if(!(begin>=0&&end>begin))throw Error('Invalid turn boundary');
    const samples=decoded.getChannelData(0).slice(begin,end);
    for(let channel=1;channel<decoded.numberOfChannels;channel++){
      const extra=decoded.getChannelData(channel);
      for(let n=0;n<samples.length;n++)samples[n]+=extra[begin+n];
    }
    if(decoded.numberOfChannels>1){
      for(let n=0;n<samples.length;n++)samples[n]/=decoded.numberOfChannels;
    }
    pieces.push(samples);
    length+=samples.length;
  }
  const audio=ctx.createBuffer(1,length,ctx.sampleRate);
  const data=audio.getChannelData(0);
  let offset=0;
  for(const samples of pieces){data.set(samples,offset);offset+=samples.length}
  return audio;
}

// Include the wait in the audio loop. Background timer throttling should
// never delay or stop the next repetition. Scale silence to keep 1.5 s real time.
export function repeatBuffer(ctx,speech,rate){
  const frames=speech.length+Math.round(1.5*rate*ctx.sampleRate);
  const loop=ctx.createBuffer(1,frames,ctx.sampleRate);
  loop.getChannelData(0).set(speech.getChannelData(0));
  return loop;
}

export function turnLoop(clips,groups,changed,failed,getContext,retry){
  let ctx,buffer,source,request,started,watch,media,url,row;
  let position=0,speed=1,running=false,native=false;
  let stopListening;
  function stop(){
    stopListening?.();
    stopListening=null;
    clearTimeout(watch);
    request=null;
    if(source){
      try{source.stop()}catch{}
      source.disconnect();
      source=null;
    }
    if(media){
      media.onerror=media.onpause=null;
      media.pause();
    }
  }
  function clearFile(){
    if(url)URL.revokeObjectURL(url);
    url=null;
  }
  function pause(){
    if(!running)return;
    if(source)position=(position+(ctx.currentTime-started)*speed)%source.buffer.duration;
    else if(media&&url)position=media.currentTime;
    stop();
    running=false;
    changed(false);
  }
  function reset(){
    stop();
    clearFile();
    buffer=null;
    position=0;
    running=false;
  }
  function recover(token,error){
    if(request!==token)return;
    stop();
    if(!native){
      native=true;
      start();
    }else if(error?.name==='NotAllowedError'&&url){
      // Retain the prepared turn so the next tap can play it synchronously.
      running=false;
      changed(false);
      retry();
    }else{
      reset();
      failed();
    }
  }
  async function start(){
    const token={};
    request=token;
    running=true;
    changed(true);
    try{
      if(!native){
        ctx=getContext();
        if(ctx.state!=='running'){
          watch=setTimeout(()=>recover(token),1800);
          await ctx.resume();
          if(request!==token)return;
          clearTimeout(watch);
        }
      }
      if(!buffer){
        const decoder=native?new OfflineAudioContext(1,1,44100):ctx;
        watch=setTimeout(()=>recover(token),10000);
        const result=await readTurn(decoder,clips,groups,row,()=>request===token);
        if(request!==token)return;
        clearTimeout(watch);
        buffer=result;
      }
      if(native){
        media??=new Audio();
        if(!url){
          url=URL.createObjectURL(turnWave(buffer,speed));
          media.src=url;
        }
        media.loop=true;
        media.playbackRate=speed;
        media.currentTime=position;
        media.onerror=()=>recover(token);
        media.onpause=()=>{if(media.paused&&!media.error)pause()};
        stopListening=trackMedia(media,{period:buffer.duration+1.5*speed,speech:buffer.duration});
        await media.play();
        return;
      }
      const node=ctx.createBufferSource();
      node.buffer=repeatBuffer(ctx,buffer,speed);
      node.loop=true;
      node.playbackRate.value=speed;
      node.connect(ctx.destination);
      source=node;
      started=ctx.currentTime;
      node.start(0,position);
      const initial=position;
      stopListening=trackBuffer(()=>initial+(ctx.currentTime-started)*speed,speed,
        {period:node.buffer.duration,speech:buffer.duration});
      // Some devices resolve resume() while the audio clock is still stopped.
      watch=setTimeout(()=>{if(ctx.currentTime===started)recover(token)},1500);
    }catch(error){recover(token,error)}
  }
  return {
    get running(){return running},
    select(selected,rate){
      reset();
      row=selected;
      speed=rate;
      return start();
    },
    toggle(){return running?pause():start()},
    setRate(value){
      const resume=running;
      pause();
      clearFile();
      if(buffer&&position>buffer.duration)
        position=buffer.duration+(position-buffer.duration)*value/speed;
      speed=value;
      if(resume)start();
    },
    pause,reset,
    close(){reset();media=null}
  };
}
