import { api } from './ui.js';

// The original WebRTC track stays disabled until the translation is shown or cancelled.
// Only the temporary clone supplies audio to the recorder and the silence detector.
export function captureJapanese(source,ctx,signal,processing){
  const mimeType=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus']
    .find(type=>window.MediaRecorder?.isTypeSupported?.(type));
  if(!mimeType||!source?.clone)throw Error('このブラウザでは録音できません。SafariかChromeでお試しください。');
  let recorder,track,input,analyser,meter,limit,stopTimer,finish;
  let peak=0,measured=false;
  const clip=new Promise((resolve,reject)=>{
    const chunks=[];
    const cancel=()=>reject(new DOMException('Cancelled','AbortError'));
    signal.addEventListener('abort',cancel,{once:true});
    const cleanup=()=>{
      signal.removeEventListener('abort',cancel);
      signal.removeEventListener('abort',cleanup);
      clearInterval(meter);
      clearTimeout(limit);
      clearTimeout(stopTimer);
      input?.disconnect?.();
      if(recorder?.state==='recording')recorder.stop();
      track?.stop();
    };
    signal.addEventListener('abort',cleanup,{once:true});
    try{
      track=source.clone();
      track.enabled=true;
      const stream=new MediaStream([track]);
      recorder=new MediaRecorder(stream,{mimeType,audioBitsPerSecond:48000});
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
      recorder.onerror=()=>{cleanup();reject(Error('録音できませんでした。もう一度お試しください。'))};
      recorder.onstop=()=>{
        cleanup();
        if(signal.aborted)return;
        const blob=new Blob(chunks,{type:mimeType});
        if(blob.size<96 || (measured && peak<.002))return reject(Error('音声を聞き取れませんでした。もう一度「日本語」を押してください。'));
        if(blob.size>170000)return reject(Error('もう少し短く区切って話してください。'));
        resolve(blob);
      };
      finish=()=>{
        if(signal.aborted||recorder.state!=='recording')return;
        clearInterval(meter);
        clearTimeout(limit);
        processing();
        stopTimer=setTimeout(()=>{cleanup();reject(Error('録音を完了できませんでした。'))},5000);
        recorder.stop();
      };
      recorder.start();
      limit=setTimeout(finish,15000);
      // The same button also finishes the clip when a level meter isn't available.
      if(ctx)try{
        ctx.resume().catch(()=>{});
        analyser=ctx.createAnalyser();
        input=ctx.createMediaStreamSource(stream);
        input.connect(analyser);
        const samples=new Float32Array(analyser.fftSize);
        let last=0,voiced=0;
        meter=setInterval(()=>{
          analyser.getFloatTimeDomainData(samples);
          const rms=Math.sqrt(samples.reduce((v,x)=>v+x*x,0)/samples.length);
          if(ctx.state==='running')measured=true;
          peak=Math.max(peak,rms);
          if(rms>.018){last=Date.now();voiced++}
          if(voiced>=3 && Date.now()-last>1300)finish();
        },50);
      }catch{}
    }catch{
      cleanup();
      reject(Error('録音を開始できませんでした。マイクを確認してください。'));
    }
  });
  return {clip,finish};
}

export async function translateJapanese(blob,person,history,signal){
  const lines=history.filter(l=>l.who!=='help').slice(-6)
    .map(({who,text})=>({who,text:text.slice(-500)}));
  const bytes=new Uint8Array(await blob.arrayBuffer());
  let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  const format=blob.type.split(';')[0].slice(6);
  return api('japanese',{person,format,lines,audio:btoa(binary)},signal);
}
