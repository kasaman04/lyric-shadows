let connected=false;

// Use the same browser identity and durable listening queue as the home page.
// Only the review player opts in. The microphone and live call never do.
export function connectReview(){
  if(connected||!window.PetGame||!window.PetPlayback?.track)return;
  let id;
  try{id=localStorage.getItem('phraseDeviceId')}catch{}
  if(!id)try{id=decodeURIComponent(document.cookie.match(/(?:^|;\s*)phraseDeviceId=([^;]+)/)?.[1]||'')}catch{}
  if(!/^[a-z0-9-]{12,80}$/i.test(id||'')){
    id=crypto.randomUUID();
    try{localStorage.setItem('phraseDeviceId',id)}catch{}
    try{document.cookie='phraseDeviceId='+id+'; max-age=31536000; path=/; samesite=lax'}catch{}
  }
  connected=true;
  window.PetGame.initialize(id,{listeningOnly:true}).catch(()=>{connected=false});
}

// Map the playback position to audio time without the practice pauses.
// Web Audio's clock continues across multiple loops even if timers are throttled.
export function heard(position,{gaps=[],period,speech}={}){
  if(period>0)return Math.floor(position/period)*speech+Math.min(position%period,speech);
  let seconds=position;
  for(const [start,end] of gaps)seconds-=Math.max(0,Math.min(position,end)-start);
  return seconds;
}

export function trackBuffer(read,rate,timeline){
  if(!connected)return;
  return window.PetPlayback.track(()=>({position:heard(read(),timeline),active:true,rate}));
}

export function trackMedia(audio,timeline){
  if(!connected)return;
  let stop,previous=0,rounds=0;
  const read=()=>{
    const at=audio.currentTime;
    const muted=audio.muted||audio.volume===0;
    if(timeline.period&&at<previous)rounds++;
    previous=at;
    return {position:heard(at+rounds*(timeline.period||0),timeline),rate:audio.playbackRate,
      active:!muted,muted,seeking:!timeline.period&&audio.seeking};
  };
  const begin=()=>{if(!stop&&!audio.paused)stop=window.PetPlayback.track(read)};
  const end=()=>{stop?.();stop=null};
  const reset=()=>{end();begin()};
  const events={playing:begin,waiting:end,volumechange:reset};
  // A loop automatically seeks to zero. Sample the wrap even if the
  // background timer ran less often than the length of the recording.
  if(timeline.period)events.seeked=()=>{if(stop)window.PetPlayback.flush()};
  else{
    events.seeking=end;
    events.seeked=begin;
  }
  for(const [name,fn] of Object.entries(events))audio.addEventListener(name,fn);
  if(!audio.paused&&!audio.seeking&&audio.readyState>=2)begin();
  return ()=>{
    for(const [name,fn] of Object.entries(events))audio.removeEventListener(name,fn);
    end();
  };
}

export function syncReview(){
  if(connected)void window.PetGame.flush();
}
