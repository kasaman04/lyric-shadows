export const goal=10;
export const plays=item=>Number.isInteger(item.reviewPlays)?item.reviewPlays:0;
export const done=item=>plays(item)>=goal;
export const progress=item=>done(item)?'復習完了':`${plays(item)} / ${goal} 回`;
export const archived=r=>done(r)||(!r.editClips?.length && !!r.items?.length && r.items.every(done));

// Count only uninterrupted coverage from the beginning. Rewinding and pausing
// are fine. Seeking ahead invalidates this pass until the next restart.
export function listenPass(finish){
  let whole=true;
  return {
    seek(first,forward){
      if(first)whole=true;
      else if(forward)whole=false;
    },
    end(){
      const count=whole;
      whole=true;
      return count && finish();
    }
  };
}
