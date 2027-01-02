// Split only the audio request. Keep one card per source utterance in the UI.
export function groupsFor(edits,excluded=[]){
  const skip=new Set(excluded);
  const parts=[];
  edits.forEach(({who,en},row)=>{
    if(skip.has(row))return;
    let text=en.trim();
    while(text.length>300){
      const space=text.lastIndexOf(' ',300);
      const n=space>120?space:300;
      parts.push({row,who,en:text.slice(0,n)});
      text=text.slice(n).trim();
    }
    if(text)parts.push({row,who,en:text});
  });
  const groups=[];
  for(let at=0;at<parts.length;){
    const size=parts.length-at===9?7:8;
    groups.push(parts.slice(at,at+size));
    at+=size;
  }
  return groups;
}

// A review can span several files. Keep the compressed bytes for this player
// only, even when saving the play count replaces the underlying IndexedDB row.
// decodeAudioData takes ownership of its input, so give it a fresh copy.
export function playbackClips(clips,reload){
  return clips.map((clip,index)=>{
    let bytes;
    async function read(){
      try{
        const data=await clip.blob.arrayBuffer();
        if(data.byteLength||!reload)return data;
      }catch(error){if(!reload)throw error}
      // A newly opened player may still have a handle from before the last
      // count update. Retry once from local storage, never regenerate audio.
      const fresh=await reload(index);
      if(!fresh?.blob||fresh.cues?.length!==clip.cues.length)throw Error('Review audio unavailable');
      return fresh.blob.arrayBuffer();
    }
    return {...clip,
      async readBytes(){
        bytes??=await read();
        return bytes.slice(0);
      },
      get blob(){
        return bytes?new Blob([bytes],{type:clip.blob.type}):clip.blob;
      }
    };
  });
}
export const clipBytes=clip=>clip.readBytes?clip.readBytes():clip.blob.arrayBuffer();

// Whole-dialogue playback only. Insert silence into a temporary copy so
// timer throttling can't leak the next voice, even inside a single MP3.
// The original clip and its timestamps still drive single-turn practice.
export async function spacedClip(clip,group,next,decode=decodeClip,ctx){
  const changes=group.map((turn,i)=>turn.who!==(group[i+1]??next??turn).who);
  if(!changes.some(Boolean)&&!ctx)return clip;
  const audio=await decode(await clipBytes(clip));
  if(!changes.some(Boolean))return {buffer:audio,cues:clip.cues};
  const {sampleRate,length,numberOfChannels}=audio;
  const gap=Math.round(sampleRate*.7);
  const frames=length+changes.filter(Boolean).length*gap;
  // On iOS send samples straight to the unlocked AudioContext. Don't
  // encode another file or wait for a second, asynchronous media play().
  const buffer=ctx?.createBuffer(numberOfChannels,frames,sampleRate);
  const view=buffer?null:waveHeader(frames,numberOfChannels,sampleRate);
  const channels=Array.from({length:numberOfChannels},(_,i)=>audio.getChannelData(i));
  const cues=[],gaps=[];
  let from=0,padding=0;
  for(let i=0;i<group.length;i++){
    cues.push(clip.cues[i]+padding/sampleRate);
    const end=i+1===group.length?length:Math.min(length,Math.round(clip.cues[i+1]*sampleRate));
    if(!(end>=from))throw Error('Invalid dialogue cue');
    for(let c=0;c<numberOfChannels;c++){
      const samples=channels[c];
      if(buffer){
        buffer.getChannelData(c).set(samples.subarray(from,end),from+padding);
        continue;
      }
      let offset=44+2*((from+padding)*numberOfChannels+c);
      for(let j=from;j<end;j++,offset+=2*numberOfChannels)
        view.setInt16(offset,Math.max(-32768,Math.min(32767,Math.round(samples[j]*32768))),true);
    }
    from=end;
    if(changes[i]){
      gaps.push([(end+padding)/sampleRate,(end+padding+gap)/sampleRate]);
      padding+=gap;
    }
  }
  if(buffer)return {buffer,cues,gaps};
  return {blob:new Blob([view],{type:'audio/wav'}),cues,gaps};
}

function waveHeader(frames,numberOfChannels,sampleRate){
  const size=frames*numberOfChannels*2;
  const wav=new ArrayBuffer(44+size);
  const view=new DataView(wav);
  const u16=(i,n)=>view.setUint16(i,n,true);
  const u32=(i,n)=>view.setUint32(i,n,true);
  const tag=(i,s)=>new Uint8Array(wav,i,s.length).set(new TextEncoder().encode(s));
  tag(0,'RIFF');u32(4,36+size);tag(8,'WAVEfmt ');u32(16,16);
  u16(20,1);u16(22,numberOfChannels);u32(24,sampleRate);
  u32(28,sampleRate*numberOfChannels*2);u16(32,numberOfChannels*2);u16(34,16);
  tag(36,'data');u32(40,size);
  return view;
}

// A native looping file for a selected row when Web Audio is unavailable.
export function turnWave(speech,rate){
  const gap=Math.round(1.5*rate*speech.sampleRate);
  const view=waveHeader(speech.length+gap,1,speech.sampleRate);
  const samples=speech.getChannelData(0);
  for(let i=0;i<samples.length;i++)
    view.setInt16(44+2*i,Math.max(-32768,Math.min(32767,Math.round(samples[i]*32768))),true);
  return new Blob([view],{type:'audio/wav'});
}

function decodeClip(bytes){
  return new OfflineAudioContext(1,1,44100).decodeAudioData(bytes);
}
