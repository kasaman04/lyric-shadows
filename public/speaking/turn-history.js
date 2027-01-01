import { $,api,toast } from './ui.js';

// Record only the incoming WebRTC stream. No blobs or URLs go into the review log.
function capture(stream){
  if(!stream?.getAudioTracks().length || !window.MediaRecorder)return null;
  try{
    const recorder=new MediaRecorder(stream,{audioBitsPerSecond:48000});
    const chunks=[];
    const done=new Promise(resolve=>{
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
      recorder.onerror=()=>resolve(null);
      recorder.onstop=()=>resolve(chunks.length?new Blob(chunks,{type:chunks[0].type}):null);
    });
    recorder.start();
    const start=performance.now();
    return {start,done,stop(){if(recorder.state!=='inactive')recorder.stop()}};
  }catch{return null}
}

export class TurnHistory {
  constructor(call){
    this.call=call;
    this.turns=[];
    this.enabled=false;
    this.player=new Audio();
    this.player.playsInline=true;
    this.sequence=0;
    this.offset=-1;
  }
  begin(id){
    this.resetPlayback();
    this.flush();
    this.active?.capture?.stop();
    this.active={id,text:'',capture:capture(this.call.audio.srcObject)};
  }
  started(id){
    if(!this.active)this.begin(id);
    const current=this.active;
    if(id && current.id && current.id!==id)return;
    // Keep a little pre-roll to allow for jitter between data and media channels.
    current.started=true;
    current.skip=current.capture?Math.max(0,(performance.now()-current.capture.start)/1000-.32):0;
    this.select(current);
  }
  words(id,text,complete){
    const turn=this.active;
    if(!turn || (id && turn.id && turn.id!==id))return;
    turn.text=String(text||'').trim();
    turn.complete=complete;
    if(turn.started)this.draw();
  }
  flush(){
    clearTimeout(this.tailTimer);
    this.tail?.stop();
    this.tail=null;
  }
  clip(id,text){
    const turn=this.active;
    if(!turn||turn.id!==id)return;
    turn.capture?.stop();
    if(turn.text!==text){
      turn.text=text;
      turn.ja='';
      turn.failed=turn.loading=false;
    }
    this.finish(id,false);
  }
  finish(id,cancelled){
    const turn=this.active;
    if(!turn || (id && turn.id && id!==turn.id))return;
    this.active=null;
    if(cancelled || !turn.started){
      turn.capture?.stop();
      this.queued=false;
      if(turn===this.selected)this.select(this.turns.at(-1));
      return;
    }
    turn.complete=true;
    this.tail=turn.capture;
    turn.audio=turn.capture?.done;
    delete turn.capture;
    this.tailTimer=setTimeout(()=>this.flush(),200);
    this.turns.push(turn);
    this.select(turn);
    if(this.queued){this.queued=false;this.back()}
  }
  sample(text,ja){
    const turn={text,ja,complete:true};
    this.turns.push(turn);
    this.select(turn);
  }
  select(turn){
    this.selected=turn;
    $('.overlays').scrollTop=0;
    this.draw();
  }
  toggle(){
    this.enabled=!this.enabled;
    $('.overlays').scrollTop=0;
    $('[data-do=captions]').setAttribute('aria-pressed',String(this.enabled));
    if(this.enabled){
      if(!this.call.hint&&!this.call.jaJob&&!this.call.translation)this.call.clear();
      if(this.selected)this.selected.failed=false;
    }
    this.draw();
    if(this.call.hint||this.call.translation||this.call.jaJob)$('.overlays').scrollTop=$('.overlays').scrollHeight;
  }
  draw(){
    const t=this.selected;
    const box=$('.captions');
    box.hidden=!this.enabled;
    if(!this.enabled)return;
    box.querySelector('strong').textContent=t?.text||'';
    box.querySelector('p').textContent=!t?'相手が話すと字幕が表示されます':t.ja||
      (t.failed?'翻訳できませんでした。字幕を入れ直すと再試行できます。':
      !t.complete?'聞き取り中…':!t.text?'この発言の字幕はありません':'翻訳中…');
    if(t?.complete && t.text && !t.ja && !t.failed && !t.loading && !this.call.demo)this.translate(t);
  }
  async translate(t){
    const source=t.text;
    t.loading=true;
    try{
      const result=await api('captions',{person:this.call.p.id,text:t.text},this.call.abort.signal);
      if(t.text!==source)return;
      t.ja=result.japanese;
      if(!t.ja)t.failed=true;
    }catch{if(t.text===source)t.failed=true}
    finally{
      if(t.text===source)t.loading=false;
      if(!this.call.closed && this.selected===t)this.draw();
    }
  }
  resetPlayback(){
    const browsing=this.offset>=0;
    this.offset=-1;
    this.queued=false;
    this.stopReplay(false);
    if(browsing&&!this.call.closed){
      if(this.selected!==this.turns.at(-1))this.select(this.turns.at(-1));
      this.showPosition();
    }
  }
  showPosition(){
    const older=this.offset>0;
    $('[data-do=forward]').disabled=!older;
    if(!this.busy&&!older){
      if($('.history-position'))$('.turn').textContent='あなたの番です';
      return;
    }
    const position=older?(this.offset+1)+'つ前の発言':'直前の発言';
    const label=position+(this.busy?'を再生中':'');
    const stop=this.busy?'<button data-do="stopReplay">■ 停止</button>':'';
    const latest=older?'<button data-do="latest" title="直前の発言を再生">最新に戻る</button>':'';
    $('.turn').innerHTML=`<span class="history-position"><span>${label}</span>${stop}${latest}</span>`;
  }
  stopReplay(resume=true){
    this.sequence++;
    clearTimeout(this.previewTimer);
    const audio=this.player;
    audio.onended=audio.onerror=audio.onloadedmetadata=null;
    if(this.url){
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(this.url);
      this.url=null;
    }
    if(!this.busy)return;
    this.busy=false;
    if(this.call.closed)return;
    if(resume)this.call.listen();
  }
  back(){
    return this.playAt(this.offset+1);
  }
  forward(latest=false){
    if(this.offset>0)return this.playAt(latest?0:this.offset-1);
  }
  async playAt(offset){
    const c=this.call;
    if(c.userSpeaking)return toast('話し終わってから聞き直せます。');
    const muted=!c.sound&&!c.demo;
    if(muted&&!this.enabled&&this.offset<0)return toast('「音声」をオンにすると聞き直せます。');
    if(this.active?.started && c.playing){
      this.queued=true;
      return toast('相手が話し終わったら聞き直します。');
    }
    if(!this.turns.length)return toast('相手の最初の発言のあとに使えます。');
    if(c.waiting)return toast('相手の返事をお待ちください。');
    this.stopReplay(false);
    c.clear();
    clearTimeout(c.sample);
    this.offset=Math.min(offset,this.turns.length-1);
    const turn=this.turns.at(-1-this.offset);
    this.select(turn);
    if(muted)return c.listen();
    this.busy=true;
    const n=this.sequence;
    c.state('再生中','talk',true);
    this.showPosition();
    if(c.demo){
      this.previewTimer=setTimeout(()=>this.stopReplay(),2600);
      return;
    }
    const blob=await turn.audio;
    if(n!==this.sequence || c.closed)return;
    const fail=()=>{
      if(n!==this.sequence||c.closed)return;
      this.stopReplay();
      toast('音声を再生できませんでした。「英＆日 字幕」で確認できます。');
    };
    if(!blob)return fail();
    const audio=this.player;
    audio.onended=()=>{if(n===this.sequence)this.stopReplay()};
    audio.onerror=fail;
    audio.onloadedmetadata=()=>{
      if(turn.skip>0 && turn.skip<audio.duration-.25 && audio.seekable.length)audio.currentTime=turn.skip;
    };
    this.url=URL.createObjectURL(blob);
    audio.src=this.url;
    audio.play().catch(fail);
  }
  close(){
    this.resetPlayback();
    this.active?.capture?.stop();
    this.flush();
    this.active=this.selected=null;
    this.turns.length=0;
  }
}
