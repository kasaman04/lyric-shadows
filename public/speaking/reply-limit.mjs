// Only the model sees the whole live exchange. A silent tool call reserves
// room for one explanation. A spoken answer must never trigger a second one.
export function contextDecision(response,eligible){
  if(!eligible||response.status!=='completed')return null;
  const output=response.output||[];
  if(output.some(o=>o.type==='message'))return null;
  const calls=output.filter(o=>o.type==='function_call');
  if(!calls.length||calls.some(c=>c.name!=='give_context'||!c.call_id))return null;
  if(calls.length!==1)return '';
  try{
    const {purpose}=JSON.parse(calls[0].arguments);
    if(['reason','example','comparison','story'].includes(purpose))return purpose;
  }catch{}
  // Malformed choice: allow one ordinary short answer instead of silence.
  return '';
}

// The transcript can run ahead of WebRTC playback. Use it to decide whether
// to look for a pause, never as a clock for cutting the speaker off.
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
    this.detail=detail;
    this.timer=setTimeout(()=>this.finish(),detail?9000:5000);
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
