// The transcript can run ahead of WebRTC playback. Use it to decide whether
// to look for a pause, never as a clock for cutting the speaker off.
export function wantsDetail(text=''){
  return !/\b(?:don't|do not|no need to|stop)\b/i.test(text) &&
    (/\b(?:tell (?:me|us) more|(?:say|explain|share|elaborate|talk|describe) (?:a (?:little|bit) )?more|(?:can|could|please|would)(?: you)? elaborate|in (?:more |greater )?detail|more details|go (?:deeper|into detail))\b/i.test(text)
    || /詳しく|くわしく|もっと教えて/.test(text));
}

export function excerpt(text,detail){
  const max=detail?20:12;
  const words=text.trim().split(/\s+/);
  let sentences=0;
  for(let i=0;i<Math.min(words.length,max);i++){
    if(/[!?。！？.]["”’)]*$/.test(words[i])&&!/^(?:Mr|Mrs|Ms|Dr|St|e\.g|i\.e)\.$/i.test(words[i])){
      if(++sentences===(detail?2:1))return words.slice(0,i+1).join(' ');
    }
  }
  return words.slice(0,max).join(' ')+(words.length>max?'…':'');
}

export class ReplyLimit {
  constructor(now=()=>performance.now()){
    this.now=now;
  }
  start(detail,stop){
    this.reset();
    this.started=this.now();
    this.stop=stop;
    this.setDetail(detail);
  }
  setDetail(detail){
    if(!this.stop)return;
    clearTimeout(this.timer);
    this.detail=detail;
    const remaining=(detail?9000:5000)-(this.now()-this.started);
    this.timer=setTimeout(()=>this.finish(),Math.max(0,remaining));
  }
  // Called from the 40 ms level meter. A moment of quiet near a sentence
  // boundary is preferable to cutting a word in half at the deadline.
  sample(rms,text){
    if(!this.stop)return;
    const elapsed=this.now()-this.started;
    if(rms>.008){
      this.heard=true;
      this.quiet=0;
      return;
    }
    if(!this.heard||elapsed<(this.detail?6100:2800))return;
    if(++this.quiet===4 && excerpt(text,this.detail)!==text.trim().replace(/\s+/g,' '))this.finish();
  }
  finish(){
    const stop=this.stop;
    this.reset();
    stop?.();
  }
  reset(){
    clearTimeout(this.timer);
    this.stop=null;
    this.heard=false;
    this.quiet=0;
  }
}
