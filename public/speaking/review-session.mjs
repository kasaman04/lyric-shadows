// Acquire playback focus only when the learner actually starts a review.
// No transcript text or character details go to the lock screen.
export function reviewSession(actions,nav=navigator){
  let active=false,previous,media;
  function bind(enabled){
    if(!media)return;
    for(const [name,handler] of Object.entries(actions)){
      try{media.setActionHandler(name,enabled?handler:null)}catch{}
    }
  }
  return {
    update(playing){
      if(playing&&!active){
        active=true;
        try{
          if(nav.audioSession){
            previous=nav.audioSession.type;
            nav.audioSession.type='playback';
          }
        }catch{}
        try{
          media=nav.mediaSession;
          if(media&&globalThis.MediaMetadata)
            media.metadata=new MediaMetadata({title:'スピーキング復習',artist:'Lyric Shadows'});
        }catch{}
        bind(true);
      }
      if(media)try{media.playbackState=playing?'playing':'paused'}catch{}
    },
    close(){
      if(!active)return;
      active=false;
      bind(false);
      if(media)try{media.playbackState='none';media.metadata=null}catch{}
      media=null;
      try{
        if(previous&&nav.audioSession?.type==='playback')nav.audioSession.type=previous;
      }catch{}
    }
  };
}
