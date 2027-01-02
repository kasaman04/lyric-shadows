// The model aims for a single exchange. Use actual pauses for overruns.
// Scale wall time for the chosen voice speed, including the slow setting.
// Leave room for both halves of a typical 12–16 word exchange. Only the
// direct (unreviewed) stream needs an emergency cutoff.
const MAX_MS=9000;
const MAX_WORDS=20;
const split=text=>text.trim().replace(/—(?=\S)/g,'— ').split(/\s+/);
export function isLongReply(text){
  return split(text).length>MAX_WORDS;
}

// Streaming text can run far ahead of the voice. Don't show the whole
// monologue while we are still waiting for an audible sentence boundary.
export function preview(text){
  return isLongReply(text)?split(text).slice(0,MAX_WORDS).join(' ')+'…':text;
}

function estimate(elapsed,speed){
  return Math.max(1,Math.round(elapsed/1000*2.5*speed));
}
function sentenceEnd(word){
  return /[!?。！？.]["”’)]*$/.test(word)&&!/^(?:Mr|Mrs|Ms|Dr|St|e\.g|i\.e)\.$/i.test(word);
}
// No word timestamps on the incoming WebRTC track. Look just around
// the estimated word position rather than returning a much earlier sentence.
function boundary(words,n,allowAhead=true){
  for(const end of allowAhead?[n,n-1,n+1,n-2]:[n,n-1,n-2]){
    if(end>=2&&end<words.length&&sentenceEnd(words[end-1]))return end;
  }
  return 0;
}

export function excerpt(text,elapsed,speed=1){
  const words=split(text);
  const n=estimate(elapsed,speed);
  if(words.length<=n)return text.trim();
  // When speech had no pause, don't round up to an unheard sentence end.
  const end=boundary(words,n,elapsed*speed<MAX_MS-1);
  if(end)return words.slice(0,end).join(' ');
  let cut=n;
  for(let i=n-1;i>=Math.max(0,n-3);i--){
    if(/[,;:–—]$/.test(words[i])){cut=i+1;break}
  }
  const fragment=words.slice(0,cut).join(' ').replace(/[,;:–—]+$/,'');
  return sentenceEnd(fragment)?fragment:fragment+'…';
}

export class ReplyLimit {
  constructor(now=()=>performance.now()){
    this.now=now;
  }
  start(stop,speed=1){
    this.reset();
    this.started=this.now();
    this.speed=speed;
    this.stop=stop;
    this.timer=setTimeout(()=>this.finish(),Math.floor(MAX_MS/speed));
  }
  // At 40 ms per sample, wait for a real gap, not a quiet consonant.
  sample(rms,text){
    if(!this.stop)return;
    if(rms>.008){
      this.heard=true;
      this.quiet=0;
      return;
    }
    if(!this.heard||++this.quiet<5||!isLongReply(text))return;
    const elapsed=this.now()-this.started;
    const normalMs=elapsed*this.speed;
    if(normalMs<3600)return;
    const end=boundary(split(text),estimate(elapsed,this.speed));
    if(end||normalMs>=6800)this.finish();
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
