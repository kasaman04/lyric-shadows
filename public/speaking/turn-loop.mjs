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
    const {blob,cues}=clips[i];
    const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());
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

export function turnLoop(clips,groups,changed,failed){
  let ctx,buffer,source,timer,request,started,position=0,speed=1,running=false;
  function stop(){
    clearTimeout(timer);
    if(source){
      source.onended=null;
      source.stop();
      source.disconnect();
      source=null;
    }
  }
  function start(){
    if(!running||!buffer)return;
    const node=ctx.createBufferSource();
    node.buffer=buffer;
    node.playbackRate.value=speed;
    node.connect(ctx.destination);
    node.onended=()=>{
      if(source!==node)return;
      node.disconnect();
      source=null;
      position=0;
      timer=setTimeout(start,1500);
    };
    source=node;
    started=ctx.currentTime;
    node.start(0,position);
  }
  function pause(){
    if(source)position=(position+(ctx.currentTime-started)*speed)%buffer.duration;
    stop();
    running=false;
    changed(false);
  }
  function reset(){
    stop();
    request=null;
    buffer=null;
    position=0;
    running=false;
  }
  return {
    get running(){return running},
    async select(row,rate){
      reset();
      const token=request={};
      running=true;
      speed=rate;
      changed(true);
      try{
        // Unlock playback directly inside the tap on mobile Safari.
        ctx??=new AudioContext();
        await ctx.resume();
        if(request!==token)return;
        const result=await readTurn(ctx,clips,groups,row,()=>request===token);
        if(request!==token)return;
        buffer=result;
        start();
      }catch{
        if(request===token){reset();failed()}
      }
    },
    toggle(){
      if(running)return pause();
      ctx.resume().catch(()=>{if(request)pause()});
      running=true;
      changed(true);
      start();
    },
    setRate(value){
      if(source){
        position+=(ctx.currentTime-started)*speed;
        started=ctx.currentTime;
        source.playbackRate.value=value;
      }
      speed=value;
    },
    pause,reset,
    close(){
      reset();
      ctx?.close().catch(()=>{});
    }
  };
}
