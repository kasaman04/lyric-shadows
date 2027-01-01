// A backstop for monologues. The partner decides when a normal reply is done.
const PAUSE_AFTER_MS=12000;
const MAX_MS=16000;

export function isLongReply(text){
  return text.trim().split(/\s+/).length>30;
}

// Only used after a forced stop. WebRTC transcripts can lead playback,
// so approximate the audible portion and prefer a nearby sentence end.
export function excerpt(text,elapsed,speed=1){
  const words=text.trim().split(/\s+/);
  const estimate=Math.round(elapsed/1000*2.5*speed);
  if(words.length<=estimate)return text.trim();
  for(let i=estimate-1;i>=estimate-8&&i>=0;i--){
    if(/[!?。！？.]["”’)]*$/.test(words[i])&&!/^(?:Mr|Mrs|Ms|Dr|St|e\.g|i\.e)\.$/i.test(words[i])){
      return words.slice(0,i+1).join(' ');
    }
  }
  return words.slice(0,estimate).join(' ')+'…';
}

export class ReplyLimit {
  constructor(now=()=>performance.now()){
    this.now=now;
  }
  start(stop){
    this.reset();
    this.started=this.now();
    this.stop=stop;
    this.timer=setTimeout(()=>this.finish(),MAX_MS);
  }
  // The level meter samples every 40 ms. Ignore pauses in normal replies.
  sample(rms,text){
    if(!this.stop)return;
    if(rms>.008){
      this.heard=true;
      this.quiet=0;
      return;
    }
    if(!this.heard||this.now()-this.started<PAUSE_AFTER_MS)return;
    if(++this.quiet>=6 && isLongReply(text))this.finish();
  }
  finish(){
    const stop=this.stop;
    const elapsed=this.now()-this.started;
    this.reset();
    stop?.(elapsed);
  }
  reset(){
    clearTimeout(this.timer);
    this.stop=null;
    this.heard=false;
    this.quiet=0;
  }
}
