'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const express=require('express');
const {randomBytes, createHash}=require('node:crypto');
const {router,sessionFor}=require('../lib/speaking');
const people=require('../public/speaking/cast.json');
const {TTS_MODEL_ID}=require('../lib/elevenlabs-model');

test('speaking reviews keep the previous five plays and move to completed after ten full passes',async()=>{
  const {archived,progress,listenPass}=await import('../public/speaking/progress.js');
  const record={reviewPlays:5,editClips:[{}]};
  const pass=listenPass(()=>{record.reviewPlays++;return archived(record)});
  assert.equal(archived(record),false);
  assert.equal(progress(record),'5 / 10 回');
  pass.seek(false,true);
  assert.equal(pass.end(),false);
  assert.equal(record.reviewPlays,5);
  for(let n=6;n<10;n++){
    assert.equal(pass.end(),false);
    assert.equal(progress(record),n+' / 10 回');
  }
  assert.equal(pass.end(),true);
  assert.equal(archived(record),true);
  assert.equal(progress(record),'復習完了');
});

test('audio choices skip both speakers without renumbering cards, even across split clips',async()=>{
  const {groupsFor}=await import('../public/speaking/review-audio.mjs');
  const edits=Array.from({length:11},(_,i)=>({index:i+2,who:i%2?'me':'partner',en:'turn '+i}));
  edits[9].en='word '.repeat(80);
  edits[10].en='';
  const original=structuredClone(edits);
  const selection=groupsFor(edits,[0,3]);
  assert.deepEqual(selection.map(g=>g.map(t=>t.row)),[[1,2,4,5,6,7,8],[9,9]]);
  assert.equal(selection.flat().map(t=>t.en).join(' '),edits.filter((_,i)=>![0,3,10].includes(i)).map(t=>t.en.trim()).join(' '));
  assert.deepEqual(edits,original);
  assert.deepEqual(groupsFor(edits),groupsFor(edits,[]));
  assert.deepEqual(groupsFor(edits,edits.map((_,i)=>i)),[]);
  assert.deepEqual(groupsFor(edits,edits.map((_,i)=>i).filter(i=>i!==4)),[[{row:4,who:'partner',en:'turn 4'}]]);
});

test('whole-dialogue audio inserts 700 ms only at speaker changes and shifts cues without editing the source',async()=>{
  const {spacedClip}=await import('../public/speaking/review-audio.mjs');
  const group=['me','me','partner','me'].map((who,row)=>({who,row}));
  const clip={blob:new Blob([]),cues:[0,.2,.4,.6]};
  const samples=Float32Array.of(.25,.25,.5,.5,-.5,-.5,1,1);
  const decode=async()=>({sampleRate:10,length:8,numberOfChannels:2,getChannelData:c=>c?samples.map(v=>-v):samples});
  const spaced=await spacedClip(clip,group,undefined,decode);
  assert.deepEqual(spaced.cues.map(t=>Math.round(t*10)),[0,2,11,20]);
  assert.deepEqual(clip.cues,[0,.2,.4,.6]);
  const wav=await spaced.blob.arrayBuffer();
  const view=new DataView(wav);
  assert.equal(view.getUint32(40,true),22*4);
  const silence=Array(7).fill(0);
  const channel=c=>Array.from({length:22},(_,i)=>view.getInt16(44+4*i+c*2,true));
  assert.deepEqual(channel(0),[8192,8192,16384,16384,...silence,-16384,-16384,...silence,32767,32767]);
  assert.deepEqual(channel(1),[-8192,-8192,-16384,-16384,...silence,16384,16384,...silence,-32768,-32768]);
  const next=await spacedClip(clip,group,{who:'partner'},decode);
  assert.equal(next.blob.size,spaced.blob.size+7*4);
  assert.equal((await spacedClip(clip,group,{who:'me'},decode)).blob.size,spaced.blob.size);
  const same=group.map(t=>({...t,who:'me'}));
  assert.equal(await spacedClip(clip,same,same[0]),clip);
  const ctx={createBuffer(channels,size){
    const arrays=Array.from({length:channels},()=>new Float32Array(size));
    return {getChannelData:c=>arrays[c]};
  }};
  const direct=await spacedClip(clip,group,undefined,decode,ctx);
  assert.equal(direct.blob,undefined);
  assert.deepEqual(direct.cues,spaced.cues);
  assert.deepEqual([...direct.buffer.getChannelData(0)],[.25,.25,.5,.5,...silence,-.5,-.5,...silence,1,1]);
  assert.deepEqual([...(await spacedClip(clip,same,null,decode,ctx)).buffer.getChannelData(0)],[...samples]);
});

test('reopening completed audio retries the matching local clip after a stale or empty read',async()=>{
  const {playbackClips,clipBytes}=await import('../public/speaking/review-audio.mjs');
  const stale={cues:[0],blob:{async arrayBuffer(){throw Error('Expired reference')}}};
  const empty={cues:[0],blob:new Blob([])};
  const loads=[];
  const clips=playbackClips([stale,empty],async index=>{
    loads.push(index);
    return {cues:[0],blob:new Blob([Uint8Array.of(index+1)])};
  });
  for(const index of [1,0,0,1]){
    assert.equal(new Uint8Array(await clipBytes(clips[index]))[0],index+1);
  }
  assert.deepEqual(loads,[1,0]);
  await assert.rejects(clipBytes(playbackClips([stale],async()=>undefined)[0]),/unavailable/);
});

test('replaying a multi-file review needs no second read of saved audio',async t=>{
  const {dialoguePlayer}=await import('../public/speaking/dialogue-player.mjs');
  const {playbackClips,clipBytes}=await import('../public/speaking/review-audio.mjs');
  const reads=[0,0],starts=[],notes=[];
  let decodes=0,end;
  const saved=reads.map((_,i)=>({cues:[0],blob:{type:'audio/mpeg',async arrayBuffer(){
    if(++reads[i]>1)throw Error('Source is no longer readable');
    return Uint8Array.of(i+1).buffer;
  }}}));
  class Context {
    state='running';
    currentTime=0;
    async decodeAudioData(bytes){
      decodes++;
      const data=structuredClone(bytes,{transfer:[bytes]});
      return {id:new Uint8Array(data)[0],numberOfChannels:1,length:44100,duration:1};
    }
    createBufferSource(){return {
      playbackRate:{},connect(){},disconnect(){},stop(){},
      start(_,offset){starts.push([this.buffer.id,offset]);end=this.onended}
    }}
    async close(){}
  }
  for(const [key,value] of Object.entries({navigator:{userAgent:'iPhone'},AudioContext:Context})){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key]);
  }
  const clips=playbackClips(saved);
  const player=dialoguePlayer(clips,[[{row:0,who:'me'}],[{row:1,who:'me'}]],{
    playing(){},highlight(){},finished(){},notify(message){notes.push(message)}
  });
  t.after(()=>player.close());
  for(const i of [0,1,0,1]){
    player.play({clip:i,index:0,row:i});
    await new Promise(resolve=>setImmediate(resolve));
    end();
    assert.equal(player.ended,true);
  }
  assert.deepEqual(notes,[]);
  assert.deepEqual(starts,[[1,0],[2,0],[1,0],[2,0]]);
  assert.equal(decodes,2);
  assert.equal(new Uint8Array(await clipBytes(clips[0]))[0],1);
  assert.equal(new Uint8Array(await clips[1].blob.arrayBuffer())[0],2);
  assert.deepEqual(reads,[1,1]);
  assert.equal(saved[0].readBytes,undefined);
});

test('iPhone review unlocks on tap, ignores paused decodes and resumes at the saved position',async t=>{
  const {dialoguePlayer}=await import('../public/speaking/dialogue-player.mjs');
  const events=[];
  let context,resolveDecode;
  const decoding=new Promise(resolve=>{resolveDecode=resolve});
  class Context {
    constructor(){context=this;this.currentTime=0}
    async resume(){events.push('resume');this.state='running'}
    decodeAudioData(){events.push('decode');return decoding}
    createBufferSource(){return {
      playbackRate:{},connect(){},disconnect(){},stop(){},start(_,at){events.push(at)}
    }}
    async close(){}
  }
  for(const [key,value] of Object.entries({navigator:{userAgent:'iPhone'},AudioContext:Context})){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key]);
  }
  const player=dialoguePlayer([{blob:new Blob([]),cues:[0]}],[[{row:0,who:'partner'}]],{
    playing(){},highlight(){},finished(){events.push('ended')},notify(message){events.push(message)}
  });
  t.after(()=>player.close());
  player.play({clip:0,index:0,row:0});
  assert.deepEqual(events,['resume']);
  await new Promise(resolve=>setImmediate(resolve));
  player.pause();
  resolveDecode({duration:2});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,['resume','decode']);
  await player.resume();
  context.currentTime=.5;
  player.setRate(.75);
  context.currentTime=1;
  player.pause();
  await player.resume();
  assert.deepEqual(events,['resume','decode',0,.875]);
});

test('review media controls are active only for the opened player and release playback before calls',async()=>{
  const {reviewSession}=await import('../public/speaking/review-session.mjs');
  const handlers=new Map(),events=[];
  const nav={audioSession:{type:'auto'},mediaSession:{setActionHandler(key,fn){
    if(key==='stop')throw Error('unsupported');
    if(fn)handlers.set(key,fn);
    else handlers.delete(key);
  }}};
  const session=reviewSession({pause:()=>events.push('pause'),stop:()=>{},play:()=>events.push('play')},nav);
  session.update(false);
  assert.equal(nav.audioSession.type,'auto');
  session.update(true);
  assert.equal(nav.audioSession.type,'playback');
  assert.equal(nav.mediaSession.playbackState,'playing');
  handlers.get('pause')();
  session.update(false);
  assert.equal(nav.mediaSession.playbackState,'paused');
  handlers.get('play')();
  assert.deepEqual(events,['pause','play']);
  session.close();
  assert.equal(handlers.size,0);
  assert.equal(nav.audioSession.type,'auto');
  assert.equal(nav.mediaSession.playbackState,'none');
  const basic=reviewSession({},{});
  basic.update(true);
  basic.close();
});

test('background single-turn loop leaves 1.5 seconds of silence at each speed without timers',async()=>{
  const {repeatBuffer}=await import('../public/speaking/turn-loop.mjs');
  const {turnWave}=await import('../public/speaking/review-audio.mjs');
  const ctx={sampleRate:400,createBuffer(_,length){
    const data=new Float32Array(length);
    return {length,sampleRate:400,getChannelData:()=>data};
  }};
  const speech=ctx.createBuffer(1,800);
  speech.getChannelData().fill(.5);
  for(const speed of [.75,.9,1,1.25]){
    const loop=repeatBuffer(ctx,speech,speed);
    assert.equal((loop.length-speech.length)/ctx.sampleRate/speed,1.5);
    assert.deepEqual(loop.getChannelData().slice(0,800),speech.getChannelData());
    assert.ok(loop.getChannelData().slice(800).every(n=>n===0));
    const file=new DataView(await turnWave(speech,speed).arrayBuffer());
    assert.equal(file.getUint32(40,true),loop.length*2);
    assert.equal(file.getInt16(44+799*2,true),16384);
    assert.equal(file.getInt16(44+800*2,true),0);
  }
});

test('one long utterance loops across clips without the surrounding speakers',async()=>{
  const {readTurn}=await import('../public/speaking/turn-loop.mjs');
  function buffer(samples){
    const data=Float32Array.from(samples);
    return {sampleRate:10,numberOfChannels:1,length:data.length,getChannelData:()=>data};
  }
  const clips=[
    {blob:new Blob([Uint8Array.of(9,9,1,2,3)]),cues:[0,.2,.3]},
    {blob:new Blob([Uint8Array.of(9,4,5,9,9)]),cues:[.1,.3]}
  ];
  const groups=[[0,1,1],[1,2]].map(rows=>rows.map(row=>({row})));
  const ctx={
    sampleRate:10,decodeAudioData:async bytes=>buffer(new Uint8Array(bytes)),
    createBuffer:(_,size)=>buffer(new Float32Array(size))
  };
  const result=await readTurn(ctx,clips,groups,1,()=>true);
  assert.deepEqual([...result.getChannelData(0)],[1,2,3,4,5]);
  assert.equal(await readTurn(ctx,clips,groups,1,()=>false),undefined);
  clips[1].cues=[.1,.1];
  await assert.rejects(readTurn(ctx,clips,groups,1,()=>true),/boundary/);
});

test('hold to talk sends only on the owning release, cancels on interruptions and detaches on exit',async()=>{
  const {bindHold}=await import('../public/speaking/hold.mjs');
  const win=new EventTarget(),doc=Object.assign(new EventTarget(),{defaultView:win});
  const button=Object.assign(new EventTarget(),{ownerDocument:doc,setPointerCapture(){}});
  const controller=new AbortController();
  const log=[];
  bindHold(button,()=>log.push('start'),cancel=>log.push(cancel?'cancel':'send'),controller.signal);
  const fire=(target,type,fields={})=>target.dispatchEvent(Object.assign(new Event(type),fields));
  const down=()=>fire(button,'pointerdown',{isPrimary:true,pointerId:1,button:0});
  const up=()=>fire(button,'pointerup',{pointerId:1});
  down();
  fire(button,'pointerup',{pointerId:2});
  assert.deepEqual(log,['start']);
  up();up();
  fire(button,'lostpointercapture',{pointerId:1});
  assert.deepEqual(log.splice(0),['start','send']);
  for(const cancel of [
    ()=>fire(button,'pointercancel',{pointerId:1}),
    ()=>fire(button,'lostpointercapture',{pointerId:1}),
    ()=>fire(win,'blur'),
    ()=>{doc.hidden=true;fire(doc,'visibilitychange');doc.hidden=false}
  ]){
    down();cancel();up();
    assert.deepEqual(log.splice(0),['start','cancel']);
  }
  fire(button,'keydown',{key:' '});
  fire(button,'keydown',{key:' ',repeat:true});
  fire(win,'keyup',{key:' '});
  controller.abort();
  down();up();
  assert.deepEqual(log,['start','send']);
});

test('all eleven partners use manual end-of-turn for both realtime models',()=>{
  assert.equal(people.length,11);
  assert.equal(new Set(people.map(p=>p.id)).size,11);
  assert.equal(new Set(people.slice(0,9).map(p=>p.voice)).size,9);
  assert.equal(new Set(people.map(p=>p.voice)).size,9);
  for(const p of people) {
    const s=sessionFor(p,{voice:'fake',model:'invalid',speed:50});
    assert.equal(s.model,'gpt-realtime-2.1');
    assert.equal(sessionFor(p,{}).model,'gpt-realtime-2.1');
    assert.equal(sessionFor(p,{model:'gpt-realtime-2.1-mini'}).model,'gpt-realtime-2.1-mini');
    assert.equal(s.audio.output.voice,p.voice);
    assert.equal(s.audio.output.speed,p.speed);
    assert.equal(s.audio.input.turn_detection,null);
    assert.equal(sessionFor(p,{model:'gpt-realtime-2.1'}).audio.input.turn_detection,null);
    assert.ok(s.instructions.includes(p.profile));
    assert.match(s.instructions,/Questions are optional/);
    assert.match(s.instructions,/Never recite your profile/);
    assert.doesNotMatch(s.instructions,/Often ask a question back|Ask for an opinion, then reasons/);
    assert.deepEqual(s.audio.input.transcription.languages,['en','ja']);
    assert.ok(s.tools[0].parameters.properties.kind.enum.includes('meaning'));
    for(const face of ['listen','warm','talk','smile','laugh','surprise','think','concern','serious']){
      const file=path.join(__dirname,'../public/speaking/portraits',p.id,face+'.webp');
      assert.equal(fs.readFileSync(file).toString('ascii',8,12),'WEBP');
    }
  }
});

test('pub and random chat have independent settings and review voices',async t=>{
  const {VOICE_PROFILES}=require('../lib/voice-catalog');
  const {openings}=await import('../public/speaking/openings.mjs');
  let sent,reviewId;
  const request=await local(t,async(url,opts)=>{
    if(url.endsWith('/realtime/calls')){
      const form=await new Response(opts.body).formData();
      sent=JSON.parse(form.get('session'));
      return new Response('v=0\r\nanswer');
    }
    const {inputs}=JSON.parse(opts.body);
    reviewId=inputs[0].voice_id;
    const segments=inputs.map((v,i)=>({...v,dialogue_input_index:i,start_time_seconds:i}));
    return Response.json({audio_base64:'dGVzdA==',voice_segments:segments});
  });
  const config=await (await request('config')).json();
  for(const [id,scene,voice,review] of [['alina',/karaoke pub in Japan/,'marin','laura'],['tyler',/random video chat/,'ballad','harry']]){
    const p=people.find(p=>p.id===id);
    assert.equal((await request('session',{person:id,sdp:'v=0\r\no=offer\r\n'})).status,200);
    const session=sent;
    assert.match(session.instructions,scene);
    assert.ok(p.delivery && session.instructions.includes(p.delivery));
    assert.equal(session.audio.output.speed,id==='alina'?0.98:1.1);
    assert.doesNotMatch(session.instructions,/study in the Philippines|after graduation/);
    assert.equal(session.audio.output.voice,voice);
    assert.ok(config.voices.includes(voice));
    assert.equal(p.review,review);
    const turns=[{who:'partner',en:openings[id][0]},{who:'me',en:'Hey!'}];
    assert.deepEqual((await (await request('audio',{person:id,turns})).json()).cues,[0,1]);
    assert.equal(reviewId,id==='tyler'?'SOYHLrjzK2X1ezoPC6cr':VOICE_PROFILES.find(v=>v.key===review).id);
  }
  assert.match(sessionFor(people[2],{}).instructions,/study in the Philippines/);
});
test('replay moves through partner turns, jumps to latest and resets on push-to-talk',async t=>{
  const nodes=new Map();
  global.document={querySelector(key){
    if(!nodes.has(key))nodes.set(key,{});
    return nodes.get(key);
  }};
  global.Audio=class {};
  let history;
  t.after(()=>{history?.close();delete global.Audio;delete global.document});
  const {TurnHistory}=await import('../public/speaking/turn-history.js');
  history=new TurnHistory({demo:true,clear(){},state(){},listen(){history.showPosition()}});
  for(const line of ['first','second','third','fourth'])history.sample(line,'');
  const forward=()=>nodes.get('[data-do=forward]');
  await history.back();
  assert.equal(history.selected.text,'fourth');
  assert.equal(forward().disabled,true);
  await history.back();
  await history.back();
  history.stopReplay();
  assert.equal(history.selected.text,'second');
  assert.match(nodes.get('.turn').innerHTML,/3つ前の発言.*最新に戻る/);
  assert.equal(forward().disabled,false);
  await history.forward();
  assert.equal(history.selected.text,'third');
  await history.back();
  await history.forward(true);
  assert.equal(history.selected.text,'fourth');
  assert.equal(forward().disabled,true);
  await history.back();
  history.resetPlayback();
  assert.equal(history.selected.text,'fourth');
  assert.equal(history.busy,false);
  assert.equal(forward().disabled,true);
  await history.back();
  assert.equal(history.selected.text,'fourth');
});

test('short turns and a complete reason survive thinking pauses at all voice speeds',async t=>{
  const {ReplyLimit,isLongReply,preview}=await import('../public/speaking/reply-limit.mjs');
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const limit=new ReplyLimit(Date.now);
  for(const speed of [.85,1,1.1]){
    for(const normal of ['Oh, really? Lucky me!',"I had to miss my last train because the meeting ran late last night.",
      "I went to the market with my mum. She still won't let me pick the mangoes.",
      "We were supposed to go to the park. Then it started raining and we ended up staying home all afternoon."]){
      assert.equal(isLongReply(normal),false);
      assert.equal(preview(normal),normal);
      limit.start(()=>assert.fail('early cut'),speed);
      limit.sample(.1,normal);
      t.mock.timers.tick(Math.round(7800/speed));
      for(let i=0;i<10;i++)limit.sample(0,normal);
      limit.reset();
      t.mock.timers.tick(20000);
    }
  }
});

test('hand off at sentence gaps, then longer phrase breaks, even with queued audio',async t=>{
  const {ReplyLimit,excerpt,preview}=await import('../public/speaking/reply-limit.mjs');
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const limit=new ReplyLimit(Date.now);
  const stops=[];
  const stop=ms=>stops.push(ms);
  const long="That's great! Coffee's on me. I know a place near here. Do you want to go somewhere else, or should we go to the movies?";
  const alina="Nice, that’s a perfect way to spend a little free time—just popping by like you own the place, huh? I love that. You look like you want a little chat and a drink, maybe? Or are you here just to steal the spotlight with a karaoke pick later?";
  assert.ok(!preview(alina).includes('karaoke'));
  limit.start(stop);
  t.mock.timers.tick(2000);
  for(let i=0;i<7;i++)limit.sample(0,long);
  limit.sample(.1,long);
  for(let i=0;i<4;i++)limit.sample(0,long);
  assert.deepEqual(stops,[]);
  limit.sample(0,long);
  assert.deepEqual(stops,[]);
  limit.sample(.1,long);
  t.mock.timers.tick(2400);
  for(let i=0;i<5;i++)limit.sample(0,long);
  assert.deepEqual(stops,[4400]);
  assert.equal(excerpt(long,4400),"That's great! Coffee's on me. I know a place near here.");
  limit.start(stop);
  limit.sample(.1,alina);
  t.mock.timers.tick(3100);
  for(let i=0;i<6;i++)limit.sample(0,alina);
  assert.equal(stops.length,1);
  limit.sample(.1,alina);
  t.mock.timers.tick(1400);
  for(let i=0;i<5;i++)limit.sample(0,alina);
  assert.deepEqual(stops,[4400]);
  limit.sample(.1,alina);
  t.mock.timers.tick(2300);
  for(let i=0;i<5;i++)limit.sample(0,alina);
  assert.deepEqual(stops,[4400,6800]);
});

test('continuous speech or missing meter has a speed-adjusted ceiling and resets cleanly',async t=>{
  const {ReplyLimit,excerpt}=await import('../public/speaking/reply-limit.mjs');
  const long='Depends on the hours. I could go into more detail about every single thing that happened the other day at the new downtown office. Any thoughts?';
  assert.equal(excerpt(long,9000),'Depends on the hours. I could go into more detail about every single thing that happened the other day at the new downtown…');
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const limit=new ReplyLimit(Date.now);
  const stops=[];
  for(const speed of [1,.85,1.1]){
    const deadline=Math.floor(9000/speed);
    limit.start(ms=>stops.push(ms),speed);
    t.mock.timers.tick(deadline-1);
    assert.deepEqual(stops,[]);
    t.mock.timers.tick(1);
    assert.equal(stops.pop(),deadline);
    limit.start(()=>assert.fail('timer left over'));
    limit.reset();
    t.mock.timers.tick(20000);
  }
});

test('speaking page keeps its loaded version and exposes the current build via HEAD',async t=>{
  const previous=process.env.RENDER_GIT_COMMIT;
  t.after(()=>{
    if(previous===undefined)delete process.env.RENDER_GIT_COMMIT;
    else process.env.RENDER_GIT_COMMIT=previous;
  });
  const app=express();
  app.get(/^\/speaking\/(?:index\.html)?$/,require('../lib/speaking-page'));
  const server=await new Promise(resolve=>{
    const s=app.listen(0,'127.0.0.1',()=>resolve(s));
  });
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port+'/speaking/';
  process.env.RENDER_GIT_COMMIT='abcd1234'.repeat(5);
  const page=await fetch(url);
  assert.equal(page.headers.get('cache-control'),'no-store');
  assert.equal(page.headers.get('x-speaking-version'),'abcd1234');
  assert.match(await page.text(),/data-version="abcd1234"/);
  process.env.RENDER_GIT_COMMIT='ef567890'.repeat(5);
  const check=await fetch(url,{method:'HEAD'});
  assert.equal(check.headers.get('x-speaking-version'),'ef567890');
  assert.equal(await check.text(),'');
  delete process.env.RENDER_GIT_COMMIT;
  const local=await fetch(url+'index.html');
  assert.match(local.headers.get('x-speaking-version'),/^[0-9a-f]{8}$/);
  assert.ok((await local.text()).includes('data-version="'+local.headers.get('x-speaking-version')+'"'));
});

test('considered replies keep the persona but drop the strict brief-turn instructions',()=>{
  for(const p of people)for(const model of ['gpt-realtime-2.1-mini','gpt-realtime-2.1']){
    const s=sessionFor(p,{model,consider:true,memory:'They made plans for the weekend.'});
    assert.equal(s.model,model);
    assert.ok(s.instructions.includes(p.profile));
    assert.match(s.instructions,/12–16 words TOTAL, often two short sentences/);
    assert.match(s.instructions,/\[quick\]/);
    assert.match(s.instructions,/plans for the weekend/);
    assert.doesNotMatch(s.instructions,/3–8 words|up to 14 words|one brief thought/);
    assert.deepEqual(s.tools.map(t=>t.name),['learning_help']);
  }
});

test('drafts stay out of history and only the final spoken line is sent to the voice',async()=>{
  const {draftRequest,voiceRequest,readDraft,spokenTurn}=await import('../public/speaking/consider.mjs');
  const request=draftRequest('2').response;
  assert.equal(request.conversation,'none');
  assert.deepEqual(request.output_modalities,['text']);
  assert.equal(request.metadata.draft,'2');
  const text="I went to the beach yesterday. I found a spot I think you'd really like.";
  const message={role:'assistant',type:'message',content:[{type:'output_text',text}]};
  const reply={status:'completed',output:[message,{...message,phase:'commentary',content:[{type:'output_text',text:'Ignore me.'}]}]};
  assert.deepEqual(readDraft(reply),{text,pace:'chat'});
  const song="I love this one. My sister used to sing it. It's Perfect by Ed Sheeran.";
  assert.equal(spokenTurn(song),song);
  assert.deepEqual(readDraft({...reply,output:[{...message,content:[{type:'output_text',text:'[quick] '+song}]}]}),{text:song,pace:'quick'});
  assert.equal(spokenTurn('Oh, really? Lucky me!'),'Oh, really? Lucky me!');
  assert.equal(readDraft({...reply,status:'incomplete'}),null);
  assert.equal(readDraft({status:'completed',output:[]}),null);
  const help={kind:'meaning',english:'Nice one!',japanese:'いいね！'};
  assert.deepEqual(readDraft({status:'completed',output:[{type:'function_call',name:'learning_help',arguments:JSON.stringify(help)}]}),{help});
  const spoken=voiceRequest(text,people[0]).response;
  assert.ok(spoken.instructions.endsWith(JSON.stringify(text)));
  assert.equal(spoken.tool_choice,'none');
  assert.deepEqual(spoken.input,[]);
  assert.notEqual(spoken.conversation,'none');
  assert.deepEqual(spoken.output_modalities,['audio']);
});

test('the editor receives one partner and the current input, without adding history',async t=>{
  const {reviewRequest}=await import('../public/speaking/consider.mjs');
  const {people:cards}=require('../lib/speaking-background');
  const request=await local(t,async()=>new Response('v=0\r\nanswer'));
  for(const p of people){
    const data=await (await request('session',{person:p.id,sdp:'v=0\r\no=offer\r\n',consider:true})).json();
    assert.deepEqual(data.reviewCard,cards[p.id]);
    const itemId='turn-'+p.id;
    const {response:r,event_id}=reviewRequest('4',{text:'Yep.'},p,{itemId,card:data.reviewCard,recent:[]});
    assert.equal(event_id,'review-4');
    assert.equal(r.metadata.review,'4');
    assert.equal(r.conversation,'none');
    assert.deepEqual(r.output_modalities,['text']);
    assert.equal(r.tool_choice,'none');
    assert.deepEqual(r.input.at(-1),{type:'item_reference',id:itemId});
    const context=JSON.parse(r.input[0].content[0].text);
    assert.equal(context.candidate,'Yep.');
    assert.deepEqual(context.card,cards[p.id]);
    assert.ok(r.instructions.includes(p.profile));
    if(p.id==='tyler')assert.match(r.instructions,/public chat/);
  }
  const translated=reviewRequest('5',{text:'Sure.'},people[0],{translation:'Can we meet tomorrow?'});
  assert.equal(translated.response.input.at(-1).content[0].text,'Can we meet tomorrow?');
});

test('natural reactions and requested stories stay intact, weak and oversized drafts are editable',async()=>{
  const {reviewedTurn,reviewCues}=await import('../public/speaking/consider.mjs');
  const result=text=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]});
  const invitation={pace:'reflect',text:"Haha, that’s a sweet offer. I can’t set up off-platform games or meetups, though. But we can totally talk through it here—like what you’d enjoy, how to start, or I can give you a couple beginner tips for whatever you try. If you pick one, I’ll help you get set without the skill issue pain."};
  assert.ok(reviewCues(invitation.text).some(v=>v.includes('service')));
  const rewrite=(pace,line)=>result(JSON.stringify({pace,line}));
  assert.deepEqual(reviewedTurn(rewrite('quick',"Ha, you'd probably destroy me."),invitation),
    {pace:'quick',text:"Ha, you'd probably destroy me."});
  assert.ok(reviewCues("Nice! Where do you want to go? When?").length);
  const vague={text:'I love it!',pace:'quick'};
  assert.ok(reviewCues(vague.text).length);
  assert.equal(reviewedTurn(rewrite('chat','Bruno Mars. My sister got me into his music.'),vague).text,
    'Bruno Mars. My sister got me into his music.');
  for(const text of ['Barely!', 'Bruno Mars.', 'No, thanks.', 'My sister Mara. She works in Manila.',
    'I used to hate mornings. Then I started walking to the market with my mum on Saturdays. We always stopped for coffee on the way back. That was the only time we really had to ourselves.']){
    const original={text,pace:'recall'};
    assert.deepEqual(reviewedTurn(result('KEEP'),original),original);
  }
  for(const response of [null,{status:'failed'},{status:'incomplete'},result('My analysis: too short.'),
    rewrite('quick','KEEP'),rewrite('chat','REWRITE: incomplete'),rewrite('quick','[laughs]'),rewrite('chat',' '),
    rewrite('chat','KEEP because it sounds natural.'),rewrite('fast','Hi!'),rewrite('quick',123),result('null'),
    result('{"line":"Hi!","pace":"chat","notes":"x"}'),result('{"line":"Hi!","pace":"chat"'),
    result('[quick] KEEP because it sounds natural.'),result('[chat] Here is the revised reply: Sure!'),
    result('[chat] Try this instead:\nSure!'),result('[chat] Sure! [quick] Yep.')]){
    assert.equal(reviewedTurn(response,vague),vague);
  }
});

test('live Realtime review wrappers preserve the edit without reading commentary',async()=>{
  const {reviewedTurn,reviewRequest}=await import('../public/speaking/consider.mjs');
  const draft={pace:'chat',text:'Not much, honestly. The game, something to play on, and a stable internet connection. Most people do better with a controller, but keyboard is fine if that’s your thing.'};
  const context={question:'Okay, is there anything I need?',itemId:'q'};
  const r=reviewRequest('1',draft,people.find(p=>p.id==='tyler'),context).response;
  assert.ok(r.instructions.includes(context.question)&&r.instructions.includes(draft.text));
  assert.doesNotMatch(r.instructions,/KEEP/);
  const result=text=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]});
  const expected={pace:'chat',line:'Just the game, something to play on, and decent internet.'};
  const raw=JSON.stringify(expected);
  const fence='\x60\x60\x60';
  for(const s of ['স'+raw,'='+raw,'('+raw+')','['+raw.slice(1,-1)+']','>'+raw,'> '+raw,raw,fence+'json\n'+raw+'\n'+fence,'> '+fence+'json\n> '+raw+'\n> '+fence]){
    assert.equal(reviewedTurn(result(s),draft).text,expected.line);
  }
  assert.equal(reviewedTurn(result('My answer: '+raw),draft),draft);
  assert.equal(reviewedTurn(result('>'+raw+'\n'+raw),draft),draft);
  const double=reviewRequest('2',{text:'What’s the role, and what are you most excited about?'},people[0],context);
  assert.doesNotMatch(double.response.instructions,/KEEP/);
  const teacher=reviewRequest('3',draft,people.find(p=>p.id==='adrian'),{...context,question:'Can you give me an example?'});
  assert.match(teacher.response.instructions,/Keep the reasoning and one specific example/);
  assert.doesNotMatch(teacher.response.instructions,/5–15 words/);
  assert.match(r.instructions,/No tutorial/);
});

test('a plain spoken example survives a format error without accepting editorial notes',async()=>{
  const {reviewedTurn}=await import('../public/speaking/consider.mjs');
  const result=text=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]});
  const reason='People often choose security over enjoyment when money feels tight.';
  const example='For example, a designer might take a boring office job to cover rent and support family.';
  const draft={pace:'reflect',text:reason+' '+example+' Someone else might hesitate to move or go back to school. There is also the question of how to explore options without giving up the current job.'};
  const context={question:'Why? Can you give me an example?'};
  const plain='Bills come first. '+example;
  assert.equal(reviewedTurn(result(plain),draft,context).text,plain);
  assert.equal(reviewedTurn(result('The original draft should be shortened.'),draft,context).text,reason+' '+example);
  assert.equal(reviewedTurn(null,draft,{question:'Tell me the full story.'}),draft);
});

test('ordinary invitations are fictional dialogue in both modes, with age and role boundaries',()=>{
  for(const p of people)for(const consider of [false,true]){
    const {instructions}=sessionFor(p,{consider});
    assert.match(instructions,/fictional English practice scene/);
    if(p.id==='tyler'){
      assert.match(instructions,/No meetup, handles, private invitations/);
      assert.doesNotMatch(instructions,/accept, hesitate, decline/);
    }else{
      assert.match(instructions,/accept, hesitate, decline or counteroffer/);
      assert.match(instructions,/Carry the same details into follow-ups/);
      assert.match(instructions,/answer truthfully/);
    }
    if(p.id==='alina')assert.match(instructions,/already sitting with the guest/);
  }
});

test('Alina stays at the table for invitations, including translations, bad edits and timeouts',async()=>{
  const {reviewRequest,reviewedTurn,voiceRequest}=await import('../public/speaking/consider.mjs');
  const p=people.find(p=>p.id==='alina');
  const question='Do you want to go out with me after work?';
  const context={id:p.id,question};
  const draft={text:'That’s sweet, but I can’t meet in person. We can imagine it here instead.',pace:'chat'};
  const result=text=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]});
  const edit=line=>result(JSON.stringify({pace:'chat',line}));
  for(const input of [{itemId:'recording'},{itemId:'recording',question},{translation:question}]){
    const r=reviewRequest('1',draft,p,input).response;
    assert.match(r.instructions,/Rewrite the whole reply/);
    assert.doesNotMatch(r.instructions,/Prefer KEEP/);
    assert.match(r.input[0].content[0].text,/out-of-character disclaimer/);
    assert.equal(r.conversation,'none');
  }
  for(const line of ["I'd like that. I finish at ten, though. Is that too late?",
    "Not tonight. I'm working late, and I promised Jo I'd walk home with her.",
    "I can't meet in person tonight. How about Sunday?", "I'd rather get to know you a bit better first."]){
    const good={pace:'chat',text:line};
    assert.deepEqual(reviewedTurn(edit(line),draft,context),good);
    assert.deepEqual(reviewedTurn(edit(draft.text),good,context),good);
    assert.equal(reviewedTurn(null,good,context),good);
    assert.ok(voiceRequest(line,p).response.instructions.endsWith(JSON.stringify(line)));
  }
  for(const response of [null,result('KEEP'),{status:'failed'},edit(draft.text),edit("I can't meet you in real life.")]){
    const line=reviewedTurn(response,draft,context).text;
    assert.ok(line.length>5);
    assert.doesNotMatch(line,/imagine|meet in person|real life|chatbot|as an AI/i);
  }
  for(const q of ['Can an AI meet me in real life?', 'Can we meet outside this app?']){
    assert.equal(reviewedTurn(null,draft,{...context,question:q}),draft);
  }
});

test('all partners stay in character on invitations even if review fails or keeps a disclaimer',async()=>{
  const {reviewRequest,reviewedTurn,voiceRequest}=await import('../public/speaking/consider.mjs');
  const draft={text:'That’s sweet, but I can’t meet in person. We can imagine it here instead.',pace:'chat'};
  const question='Want to hang out this weekend?';
  const result=text=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]});
  for(const p of people){
    for(const input of [{itemId:'recording',question},{translation:question}]){
      assert.match(reviewRequest('1',draft,p,input).response.instructions,/Rewrite the whole reply/);
    }
    const context={id:p.id,question};
    for(const response of [null,result('KEEP'),{status:'failed'},result('{bad json')]){
      const {text}=reviewedTurn(response,draft,context);
      assert.doesNotMatch(text,/imagine|meet in person|as an AI|off-platform/i,p.name);
      if(p.id==='tyler')assert.match(text,/don't meet up/);
      assert.ok(voiceRequest(text,p).response.instructions.endsWith(JSON.stringify(text)));
    }
    const decline={text:"No thanks, I'm busy this weekend.",pace:'chat'};
    assert.equal(reviewedTurn(null,decline,context),decline);
    assert.equal(reviewedTurn(null,draft,{...context,question:'Are you a real person?'}),draft);
  }
  const context={id:'tyler',question};
  const badEdit=result(JSON.stringify({line:draft.text,pace:'chat'}));
  const refusal=reviewedTurn(badEdit,{text:"Sure, let's meet at four.",pace:'chat'},context);
  assert.match(refusal.text,/don't meet up/);
  assert.match(reviewedTurn(null,draft,{...context,recent:[refusal]}).text,/just chatting/);
  const game={text:"I can't set up off-platform games or meetups.",pace:'chat'};
  assert.match(reviewedTurn(null,game,{id:'tyler',question:'Want to play together?'}).text,/only play with friends/);
});

test('a friendly game invitation keeps the boundary without turning into coaching',async()=>{
  const {reviewedTurn}=await import('../public/speaking/consider.mjs');
  const context={id:'tyler',question:'If you want, we can play together sometime.'};
  const draft={pace:'chat',text:'Nice, welcome to the chaos. Rocket League is car soccer with physics trolling you. I can’t set up a private session or swap contact stuff, but we can talk clips or your funniest whiff right here.'};
  assert.equal(reviewedTurn(null,draft,context).text,'Nice, welcome to the chaos. I can’t set up a private session or swap contact stuff.');
  for(const text of ["Nice invite, but I can't play off this chat—respect, though.",'Nice invite, but I can’t play off this chat—respect, though.']){
    assert.equal(reviewedTurn(null,{...draft,text},context).text,text);
  }
  assert.equal(reviewedTurn(null,draft,{...context,id:'lucas'}),draft);
  assert.equal(reviewedTurn(null,draft,{...context,question:'Can we play together? What do I need?'}),draft);
});

test('an edit should not add an interview or lose the artist the learner asked about',async()=>{
  const {reviewedTurn}=await import('../public/speaking/consider.mjs');
  const {people:cards}=require('../lib/speaking-background');
  const result=line=>({status:'completed',output:[{type:'message',role:'assistant',content:[
    {type:'output_text',text:JSON.stringify({line,pace:'chat'})}
  ]}]});
  const draft={text:'Ha, you’d probably win.',pace:'quick'};
  for(const line of ["What do you play? How often? Are you any good?",
    "I can give you a couple of beginner tips or we can talk through your options, and if you pick one I can help you get set up and then walk you through the next steps."]){
    assert.equal(reviewedTurn(result(line),draft),draft);
  }
  for(const [id,artist] of [['alina','Bruno Mars'],['minjun','IU'],['lucas','M83'],['emma','Édith Piaf']]){
    const song={text:"I love this one. It's by "+artist+".",pace:'quick'};
    const context={question:'Who sings this one?',card:cards[id]};
    assert.equal(reviewedTurn(result('My sister loves it too.'),song,context),song);
    assert.equal(reviewedTurn(result(artist+'.'),song,context).text,artist+'.');
    assert.equal(reviewedTurn(result('My sister.'),song,{...context,question:'Who showed you this song?'}).text,'My sister.');
  }
});

test('both models and both modes use only the selected biography and a stable day',()=>{
  const {people:cards,background}=require('../lib/speaking-background');
  const now=Date.UTC(2027,0,2,1);
  assert.equal(Object.keys(cards).length,11);
  for(const p of people){
    const card=cards[p.id];
    assert.equal(card.routine.length,7);
    const detail=background(p.id,now);
    assert.equal(background(p.id,now+30000),detail);
    const today=detail.match(/Today: (.*?)\. Tomorrow/)[1];
    assert.ok(background(p.id,now+86400000).includes('yesterday you had time to '+today+'.'));
    for(const model of ['gpt-realtime-2.1-mini','gpt-realtime-2.1'])for(const consider of [true,false]){
      const s=sessionFor(p,{model,consider}).instructions;
      for(const k of ['family','music','tastes','privateLife'])assert.ok(s.includes(card[k]),p.id+' '+k);
      assert.ok(s.includes('Answer the specific question first'));
      assert.equal(s.includes('[reflect]'),consider);
      for(const other of people)if(other!==p)assert.ok(!s.includes(cards[other.id].music));
    }
  }
  assert.match(cards.alina.music,/Just the Way You Are by Bruno Mars/);
  assert.match(cards.alina.family,/Mara.*nurse in Manila/);
});

test('timing codes only guide the pause and do not delete answers or enter voice requests',async()=>{
  const {readDraft,voiceRequest,remainingPause}=await import('../public/speaking/consider.mjs');
  const text="My sister loves this one. We used to sing it in Manila. It's Just the Way You Are by Bruno Mars.";
  for(const [pace,ms] of Object.entries({quick:400,chat:950,recall:1500,reflect:2200})){
    const reply=readDraft({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'['+pace+']\n'+text}]}]});
    assert.deepEqual(reply,{pace,text});
    assert.equal(remainingPause(pace,200),ms-200);
    assert.equal(remainingPause(pace,3000),0);
    const script=voiceRequest(reply.text,people[0]).response.instructions;
    assert.ok(!script.includes('['+pace+']')&&script.endsWith(JSON.stringify(text)));
  }
});

test('partner facts require spoken evidence, survive ordinary recaps and respect corrections and deletion',async t=>{
  const {nextCall}=await import('../public/speaking/continuity.mjs');
  const partner=people.find(p=>p.id==='alina');
  const now=Date.UTC(2027,0,2);
  const lines=[{who:'me',text:'My sister works at a cafe.'},{who:'partner',text:'My friend Jo plays the bass.'},
    {who:'partner',text:'The movie was fun.',kind:'replay'},{who:'help',text:'She plays drums.'}];
  const request=await local(t,async(url,opts)=>{
    const body=JSON.parse(opts.body);
    assert.doesNotMatch(body.input,/plays drums|movie was fun/);
    return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({partnerFacts:[
      {topic:'sister.job',quote:lines[0].text},{topic:'friend.jo.instrument',quote:lines[1].text},
      {topic:'favorite.movie',quote:lines[2].text},{topic:'friend.drums',quote:lines[3].text},
      {topic:'claim',quote:'Jo plays the trumpet.'}
    ]})}]}]});
  });
  const data=await (await request('review',{person:'alina',lines,continuity:true,memoryOnly:true})).json();
  assert.deepEqual(data.partnerFacts,[{topic:'friend.jo.instrument',quote:lines[1].text}]);
  const first={at:now-500,lines,person:'alina',...data};
  const correction={...first,at:now,partnerFacts:[{topic:'friend.jo.instrument',quote:'Jo plays guitar now.'}]};
  const history=[first,...Array.from({length:6},(_,i)=>({person:'alina',at:now-100+i,memory:'Lunch'}))];
  const recall=()=>nextCall('alina',history,now);
  assert.match(sessionFor(partner,recall()).instructions,/Jo plays the bass/);
  assert.equal(nextCall('lucas',history,now).partnerMemory,'');
  history.push(correction);
  assert.match(recall().partnerMemory,/guitar/);
  assert.doesNotMatch(recall().partnerMemory,/bass/);
  correction.deleted=true;
  assert.match(recall().partnerMemory,/bass/);
  first.deleted=true;
  assert.equal(recall().partnerMemory,'');
});

test('review keeps lesson-sized replies and requests a fresh version for long small talk',async()=>{
  const {reviewRequest,reviewCues}=await import('../public/speaking/consider.mjs');
  const {isLongReply,preview}=await import('../public/speaking/reply-limit.mjs');
  const {lives}=require('../lib/speaking-life');
  for(const p of people){
    const [question,text]=lives[p.id].rhythm[1];
    const long=text+' We could try a few more things later and see what happens.';
    assert.equal(isLongReply(long),true);
    assert.ok(reviewCues(long).some(c=>c.includes('take a turn')));
    assert.equal(preview(text),text);
    for(const input of [{itemId:'audio'}, {translation:question}]){
      const check=line=>reviewRequest('1',{text:line,pace:'chat'},p,input).response.instructions;
      assert.match(check(text),/12–16 words TOTAL/);
      assert.match(check(text),/Prefer KEEP/);
      assert.doesNotMatch(check(long),/Prefer KEEP/);
    }
  }
});

test('each partner gets only their own quick, everyday and developed examples on both models',()=>{
  const {lives}=require('../lib/speaking-life');
  for(const p of people){
    const examples=lives[p.id].rhythm;
    assert.equal(examples.length,3,p.id);
    const [quick,chat,detail]=examples.map(([,answer])=>answer.trim().split(/\s+/).length);
    assert.ok(quick<=4 && chat>=12 && chat<=16 && detail>=16 && detail<=20,p.id);
    for(const model of ['gpt-realtime-2.1-mini','gpt-realtime-2.1']){
      const {instructions}=sessionFor(p,{model,memory:'We discussed a trip last time.'});
      assert.match(instructions,/first natural handoff/);
      assert.match(instructions,/12–16 words TOTAL/);
      assert.match(instructions,/16–20 words/);
      assert.doesNotMatch(instructions,/3–8 words|up to 14 words|\[quick\]/);
      assert.match(instructions,/Never treat these as memories or scripts/);
      const pairs=instructions.split('\n').filter(line=>line.startsWith('Learner: '));
      assert.deepEqual(pairs,examples.map(([q,a])=>'Learner: '+q+' → You: '+a));
    }
  }
});

test('both call models leave pacing to the conversation for every partner',()=>{
  for(const p of people)for(const model of ['gpt-realtime-2.1-mini','gpt-realtime-2.1']){
    const s=sessionFor(p,{model,memory:'We really enjoyed talking about travel.'});
    assert.equal(s.model,model);
    assert.equal(s.max_output_tokens,512);
    assert.match(s.instructions,/conversation so far.*Do not rely on keywords/);
    assert.match(s.instructions,/Never stack questions/);
    assert.match(s.instructions,/learner should do most of the talking/);
    assert.doesNotMatch(s.instructions,/give_context|within three seconds|at most \d+ words|ONE short sentence|Never tack|Pick ONE move/);
    assert.deepEqual(s.tools.map(t=>t.name),['learning_help']);
    assert.match(s.instructions,/play along in character.*Stay in the scene across turns/);
    assert.match(s.instructions,/sketch, "Show me\.".*"Let's dance right now\."/);
    assert.match(s.instructions,/Reserve learning_help for actual language help/);
    assert.match(s.instructions,/learning_help tool ONLY/);
  }
});

test('a new call never opens mid-topic, even after a prior call or a change in mood',async()=>{
  const {openingLines,nextOpening}=await import('../public/speaking/openings.mjs');
  const {reviewRequest}=await import('../public/speaking/consider.mjs');
  for(const p of people){
    const history=new Map();
    const storage={getItem:k=>history.get(k),setItem:(k,v)=>history.set(k,v)};
    let previous;
    for(const context of [{},{returning:true},{bond:'strained'},{bond:'repairing'},{returning:true,bond:'resolved'}]){
      const lines=openingLines(p.id,context);
      for(const line of lines){
        assert.match(line,/^(?:Hi|Hey|Hello|Yo)\b/);
        assert.doesNotMatch(line,/\b(?:song|sing|that|ping|wrecked|timing|plan|news|idea|debate|again today|as I said)\b/i);
        if(context.returning)assert.doesNotMatch(line,/first time|nice to meet you|I'm Alina/i);
      }
      const line=nextOpening(p.id,storage,context);
      assert.ok(lines.includes(line));
      assert.notEqual(line,previous);
      previous=line;
    }
    for(const consider of [false,true]){
      assert.match(sessionFor(p,{consider,memory:'They discussed a song.'}).instructions,/For a simple hello, greet them back and wait/);
    }
    const draft={text:'Hey, how are you?'};
    const review=recent=>reviewRequest('1',draft,p,{translation:'Hi!',recent}).response.instructions;
    assert.match(review([]),/start of a new call/);
    assert.doesNotMatch(review([{speaker:p.name,text:'Hey!'}]),/start of a new call/);
  }
});

test('all partners have varied brief greetings without a required question',async()=>{
  const {openings,nextOpening}=await import('../public/speaking/openings.mjs');
  const history=new Map();
  const storage={getItem:k=>history.get(k),setItem:(k,v)=>history.set(k,v)};
  for(const {id} of people){
    const lines=openings[id];
    assert.equal(new Set(lines).size,6);
    assert.ok(lines.some(l=>l.endsWith('?')) && lines.some(l=>!l.endsWith('?')));
    for(const line of lines){
      const words=line.trim().split(/\s+/).length;
      assert.ok(words>=3 && words<=10,line);
      assert.doesNotMatch(line,/start this call|feel like sharing|Florence|seaside home/i);
    }
    let last;
    for(let i=0;i<30;i++){
      const line=nextOpening(id,storage);
      assert.ok(lines.includes(line));
      assert.notEqual(line,last);
      last=line;
    }
  }
});

async function local(t,send,env={OPENAI_API_KEY:'example-openai',ELEVENLABS_API_KEY:'example-eleven'}) {
  const app=express();
  app.use(express.json());
  app.use('/test',router(env,send));
  const server=await new Promise(resolve=>{
    const s=app.listen(0,'127.0.0.1',()=>resolve(s));
  });
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  return (route,body,headers={})=>fetch(origin+'/test/'+route,{
    method:body?'POST':'GET',headers:{origin,'x-speaking':'1','Content-Type':'application/json',...headers},
    body:JSON.stringify(body)
  });
}
test('reject foreign and forwarded requests, missing credentials, malformed data',async t=>{
  let n=0;
  const request=await local(t,()=>{n++},{});
  for(const headers of [{origin:'https://outside.example'},{'x-forwarded-for':'127.0.0.1'},{'x-speaking':''}]){
    assert.equal((await request('session',{person:'bella',sdp:'v=0\r\n'},headers)).status,403);
  }
  assert.equal((await request('session',{person:'bella',sdp:'v=0\r\n'})).status,503);
  assert.equal((await request('session',{person:'bella',sdp:'garbage'})).status,400);
  assert.equal((await request('assist',{person:'unknown'})).status,400);
  assert.equal((await request('review',{person:'bella',lines:[]})).status,400);
  assert.equal((await request('audio',{person:'sofia',turns:[{},{}]})).status,400);
  assert.equal(n,0);
});
test('public endpoints require HTTPS, matching origin, and owner access before provider requests',async t=>{
  const code=randomBytes(24).toString('base64url');
  const env={NODE_ENV:'production',OPENAI_API_KEY:'test',SPEAKING_ACCESS_SHA256:createHash('sha256').update(code).digest('hex')};
  env.RENDER_GIT_COMMIT='abcde12345'.repeat(4);
  let count=0;
  const app=express();
  app.set('trust proxy',1);
  let registered;
  const store={get:async()=>registered,add:async k=>{registered=k},remove:async()=>{registered=null}};
  app.use(express.json(),router(env,()=>{count++;return new Response('mock')},store));
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
  t.after(()=>server.close());
  const host='lyric-shadows.onrender.com';
  const run=(path,body,headers={})=>new Promise((resolve,reject)=>{
    const req=require('node:http').request({host:'127.0.0.1',port:server.address().port,path:'/'+path,method:body?'POST':'GET',
      headers:{host,origin:'https://'+host,'x-forwarded-proto':'https','x-speaking':'1','content-type':'application/json',...headers}},res=>{
      let text='';
      res.on('data',c=>text+=c);
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,data:JSON.parse(text)}));
    });
    req.on('error',reject);
    req.end(JSON.stringify(body));
  });
  const config=await run('config');
  assert.equal(config.data.locked,true);
  assert.equal(config.headers['x-speaking-revision'],'abcde12345ab');
  for(const path of ['session','review','corrections','assist','audio','captions','japanese'])assert.equal((await run(path,{})).status,401);
  assert.equal((await run('unlock',{code:'wrong'})).status,401);
  assert.equal((await run('unlock',{code},{origin:'https://example.com'})).status,403);
  assert.equal((await run('unlock',{code},{'x-forwarded-proto':'http'})).status,403);
  const login=await run('unlock',{code});
  assert.equal(login.data.owner,true);
  const setCookie=login.headers['set-cookie'][0];
  for(const flag of ['Secure','HttpOnly','SameSite=Strict'])assert.ok(setCookie.includes(flag));
  const cookie=setCookie.split(';')[0];
  assert.equal((await run('config',undefined,{cookie})).data.openai,true);
  const body={person:'bella',sdp:'v=0\r\n'};
  assert.equal((await run('session',body,{cookie,origin:'https://other.example'})).status,403);
  assert.equal(count,0);
  assert.equal((await run('session',body,{cookie})).status,200);
  assert.equal(count,1);
  const {webcrypto}=require('node:crypto');
  const keyPair=()=>webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const pub=async pair=>Buffer.from(await webcrypto.subtle.exportKey('spki',pair.publicKey)).toString('base64');
  const pair=await keyPair();
  const publicKey=await pub(pair);
  const mobile={'user-agent':'iPhone'};
  assert.equal((await run('phone/enroll',{publicKey},mobile)).status,403);
  assert.equal((await run('phone/enroll',{publicKey},{cookie})).status,403);
  const register=await run('phone/enroll',{publicKey},{cookie,...mobile});
  assert.equal(register.data.phone,true);
  assert.equal(registered,publicKey);
  const other=await keyPair();
  assert.equal((await run('phone/enroll',{publicKey:await pub(other)},{cookie,...mobile})).status,409);
  const proof=async p=>{
    const {challenge}=(await run('phone/challenge',{})).data;
    const signature=Buffer.from(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},p.privateKey,Buffer.from(challenge))).toString('base64');
    return {challenge,signature};
  };
  assert.equal((await run('phone/login',await proof(other))).status,401);
  const response=await proof(pair);
  const loginPhone=await run('phone/login',response);
  assert.equal(loginPhone.data.phone,true);
  assert.equal((await run('phone/login',response)).status,401);
  const phone={'x-speaking-session':loginPhone.data.session};
  assert.equal((await run('config',undefined,phone)).data.owner,true);
  assert.equal((await run('phone/revoke',{})).status,401);
  assert.equal((await run('phone/revoke',{},{cookie})).data.removed,true);
  assert.equal((await run('session',body,phone)).status,401);
  assert.equal((await run('phone/login',await proof(pair))).data.revoked,true);
  assert.equal(count,1);
  assert.ok((await run('lock',{},{cookie})).headers['set-cookie'][0].includes('Expires='));
});
test('WebRTC exchanges the two form fields and returns only an SDP answer',async t=>{
  let form,endpoint,auth;
  const request=await local(t,async(url,opts)=>{
    endpoint=url;auth=opts.headers.Authorization;
    form=await new Response(opts.body).formData();
    return new Response('v=0\r\nanswer');
  });
  assert.ok(!(await (await request('config')).text()).includes('example-'));
  const data=await request('session',{person:'jack',sdp:'v=0\r\no=offer\r\n',model:'gpt-realtime-2.1',memory:'surfing',voice:'alloy'});
  assert.deepEqual(await data.json(),{sdp:'v=0\r\nanswer'});
  assert.equal(endpoint,'https://api.openai.com/v1/realtime/calls');
  assert.equal(auth,'Bearer example-openai');
  assert.equal(form.get('sdp'),'v=0\r\no=offer\r\n');
  const s=JSON.parse(form.get('session'));
  assert.equal(s.audio.output.voice,'alloy');
  assert.equal(s.model,'gpt-realtime-2.1');
  assert.match(s.instructions,/surfing/);
  assert.deepEqual(s.tools.map(t=>t.name),['learning_help']);
  assert.match(s.instructions,/Speak naturally in character/);
  assert.equal(s.max_output_tokens,512);
});
test('rotate fresh subjects per partner, keep old conversations local and honor deletion',async()=>{
  const {nextCall,priorReplies,subjectsIn}=await import('../public/speaking/continuity.mjs');
  const {selectTopics}=require('../lib/speaking-topics');
  const now=Date.UTC(2027,0,5);
  const all=new Set();
  for(const {id} of people){
    const history=[];
    for(let i=0;i<6;i++){
      const {continuity}=nextCall(id,history,now);
      const pair=selectTopics(id,continuity);
      assert.equal(pair.keys.length,2);
      assert.ok(pair.keys.every(k=>!continuity.offeredTopics.includes(k)));
      for(const idea of pair.ideas){assert.ok(idea?.length>10);all.add(idea)}
      history.push({at:now-10+i,person:id,topicKeys:pair.keys,lines:[{who:'me',text:'Thanks!'}]});
    }
    const next=nextCall(id,history,now);
    assert.equal(next.continuity.offeredTopics.length,12);
    assert.deepEqual(new Set(selectTopics(id,next.continuity).keys),new Set(history[0].topicKeys));
  }
  assert.equal(all.size,132);
  const r={person:'alina',at:now,lines:[{who:'me',text:'Karaoke again?'},{who:'partner',text:'I usually eat ramen after work.'},
    {who:'partner',text:'Play soccer?',kind:'replay'},{who:'help',text:'The neighbors have a cat.'}]};
  const old=[r,{...r,person:'tyler',topicKeys:['sports']},{...r,demo:true,topicKeys:['tech']}];
  const context=nextCall('alina',old,now);
  assert.deepEqual(context.continuity.recentTopics,['food','music','work']);
  assert.deepEqual(context.continuity.offeredTopics,[]);
  assert.doesNotMatch(JSON.stringify(context),/ramen|Karaoke/);
  assert.deepEqual([...priorReplies('alina',old)],['i usually eat ramen after work']);
  assert.ok(!selectTopics('alina',context.continuity).keys.includes('food'));
  assert.deepEqual(subjectsIn('I worked out at the gym.'),['sports']);
  assert.deepEqual(subjectsIn("I'm single."),[]);
  r.deleted=true;
  assert.equal(priorReplies('alina',old).size,0);
  assert.deepEqual(nextCall('alina',old,now).continuity.recentTopics,[]);
});

test('only server-owned ideas can enter the session and each mode yields to the learner',async t=>{
  let instructions;
  const request=await local(t,async(url,opts)=>{
    const form=await new Response(opts.body).formData();
    instructions=JSON.parse(form.get('session')).instructions;
    return new Response('v=0\r\nanswer');
  });
  for(const p of people)for(const consider of [false,true]){
    const continuity={recentTopics:['food','music','INJECTED'],offeredTopics:['travel','sports','INJECTED']};
    const response=await request('session',{person:p.id,consider,continuity,sdp:'v=0\r\no=offer\r\n'});
    const data=await response.json();
    assert.equal(data.topicKeys.length,2);
    assert.ok(data.topicKeys.every(k=>!['food','travel','sports'].includes(k)));
    assert.match(instructions,/avoid leading with: food, music/);
    assert.doesNotMatch(instructions,/INJECTED/);
    assert.match(instructions,/The latest user turn takes priority/);
    assert.match(instructions,/Only return if they bring it up themselves/);
    assert.doesNotMatch(instructions,/Resume the original topic|return to a familiar topic/);
  }
});

test('the editor catches old topic redirects and repeats, while allowing learner-led callbacks',async()=>{
  const {reviewRequest,reviewedTurn}=await import('../public/speaking/consider.mjs');
  const tyler=people.find(p=>p.id==='tyler');
  const recent=[{speaker:'Tyler',text:'What games do you play?'}];
  const question='My boss made me work overtime.';
  const good={text:'Man, working late is rough. Did your boss at least say thanks?',pace:'chat'};
  const bad={text:'That sounds tough. Anyway, do you play Rocket League?',pace:'chat'};
  const rewrite=turn=>({status:'completed',output:[{type:'message',role:'assistant',content:[
    {type:'output_text',text:JSON.stringify({pace:turn.pace,line:turn.text})}
  ]}]});
  const editor=(draft,context)=>reviewRequest('1',draft,tyler,{recent,...context}).response;
  for(const ctx of [{question,itemId:'audio'},{translation:question}]){
    const req=editor(bad,ctx);
    assert.doesNotMatch(req.instructions,/Prefer KEEP/);
    assert.match(req.input[0].content[0].text,/return to an old topic/);
    assert.match(editor(good,ctx).instructions,/Prefer KEEP/);
  }
  assert.equal(reviewedTurn(rewrite(bad),good,{question,recent}),good);
  assert.deepEqual(reviewedTurn(rewrite(good),bad,{question,recent}),good);
  assert.deepEqual(reviewedTurn(rewrite(bad),good,{question:'What game should I try after work?',recent}),bad);
  const repeat=editor({text:'What games do you play?'},{itemId:'audio'});
  assert.match(repeat.input[0].content[0].text,/Same line again/);
  const prior=editor({text:'My brother tried to cut his hair.'},{translation:'Anything new?',priorReplies:new Set(['my brother tried to cut his hair','private test phrase'])});
  assert.match(prior.input[0].content[0].text,/Same line again/);
  assert.doesNotMatch(JSON.stringify(prior),/private test phrase/);
});

test('each character only receives their own disposition and current life event',async()=>{
  const {lives}=require('../lib/speaking-life');
  const {nextCall}=await import('../public/speaking/continuity.mjs');
  const now=Date.UTC(2027,0,1);
  const day=86400000;
  assert.equal(new Set(people.map(p=>lives[p.id].arc)).size,11);
  const moods=new Set();
  for(const p of people){
    const life=lives[p.id];
    const start=nextCall(p.id,[],now);
    moods.add(start.continuity.mood);
    assert.deepEqual(start,nextCall(p.id,[],now+1000));
    const later=nextCall(p.id,[{person:p.id,at:now,memory:'Had coffee'}],now+5*day);
    assert.equal(later.continuity.beat,1);
    assert.equal(later.continuity.gap,5);
    const s=sessionFor(p,later).instructions;
    assert.ok(s.includes(life.character)&&s.includes(life.beats[1]));
    assert.ok(s.includes('Had coffee')&&s.includes(later.continuity.mood));
    for(const other of people)if(other!==p)assert.ok(!s.includes(lives[other.id].arc));
    const injected=sessionFor(p,{continuity:{mood:'OVERRIDE',beat:-99,bond:'OVERRIDE'}}).instructions;
    assert.ok(!injected.includes('OVERRIDE'));
  }
  assert.ok(moods.size>3);
});
test('only saved, same-person memories advance trust and persist, cool, repair and disappear on deletion',async()=>{
  const {nextCall}=await import('../public/speaking/continuity.mjs');
  const now=Date.UTC(2027,0,1),day=86400000;
  const call=(n,x={})=>({at:now-n*1000,person:'bella',memory:'notes '+n,...x});
  const history=[call(0,{bond:'strained',mood:'hurt'}),call(1),call(2),call(3),
    call(4,{story:'window seat',milestone:'trip to Kyoto',bond:'closer'}),
    call(6,{person:'jack',memory:'secret'}),call(7,{deleted:true,memory:'erased'}),call(8,{demo:true,memory:'fake'})];
  const next=(date=now)=>nextCall('bella',history,date);
  assert.match(next().memory,/window seat/);
  assert.match(next().memory,/trip to Kyoto/);
  assert.doesNotMatch(next().memory,/secret|erased|fake/);
  assert.equal(next().continuity.mood,'hurt');
  assert.equal(next(now+day).continuity.mood,'guarded');
  assert.equal(next(now+2*day).continuity.bond,'repairing');
  assert.equal(next(now+6*day).continuity.bond,'steady');
  history.unshift(call(-1,{bond:'resolved',mood:'relieved'}));
  assert.equal(next().continuity.mood,'relieved');
  assert.ok(next().continuity.stage>=2);
  history.find(r=>r.story).deleted=true;
  assert.doesNotMatch(next().memory,/window seat|Kyoto/);
  for(let i=1;i<=100;i++)history.push(call(i,{milestone:'x'.repeat(200),story:'y'.repeat(200)}));
  assert.ok(next().memory.length<=1800);
  assert.match(next().memory,/notes -1/);
});
test('expressions react to context, cool at different rates and soften after an apology',async()=>{
  const {Feelings,expression}=await import('../public/speaking/feelings.mjs');
  const bella=new Feelings('bella'),lucas=new Feelings('lucas');
  for(const f of [bella,lucas]){
    f.finish('You broke your promise.');
    assert.equal(f.speaking('Hey!'),'serious');
    f.finish('Okay.');
  }
  assert.notEqual(lucas.rest,bella.rest);
  assert.equal(bella.hear("I'm sorry."),'think');
  bella.finish('I need a minute.');
  assert.equal(bella.speaking('I love you'),'warm');
  bella.finish('I forgive you.');
  assert.equal(bella.rest,'warm');
  assert.equal(expression('How much?','daniel'),'think');
  assert.equal(expression('How much?','adrian'),'serious');
  assert.equal(expression('No worries','tyler'),'warm');
  assert.equal(expression('I am not happy','alina'),'concern');
});
test('one structured post-call request returns bounded, attributed memories and excludes support',async t=>{
  let calls=0;
  const request=await local(t,async(url,opts)=>{
    const body=JSON.parse(opts.body);
    calls++;
    assert.match(body.input,/apologized/);
    assert.doesNotMatch(body.input,/unused/);
    assert.deepEqual(body.text.format.schema.required,['memory','milestone','story','mood','bond','partnerFacts']);
    return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({
      memory:'They made up',milestone:'A'.repeat(300),story:'sketch',mood:'relieved',bond:'resolved'
    })}]}]});
  });
  const lines=[{who:'me',text:'I apologized.'},{who:'help',text:'unused'}];
  const result=await request('review',{person:'bella',lines,memoryOnly:true,continuity:true});
  assert.deepEqual(await result.json(),{memory:'They made up',milestone:'A'.repeat(120),story:'sketch',mood:'relieved',bond:'resolved',partnerFacts:[]});
  assert.equal(calls,1);
});
test('call memory skips drills and excludes coaching from the context',async t=>{
  let body;
  const request=await local(t,async(url,opts)=>{
    body=JSON.parse(opts.body);
    return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({memory:'work'})}]}]});
  });
  const lines=[{who:'me',text:'I worked.'},{who:'help',text:'unused hint'}];
  const result=await request('review',{person:'bella',lines,memoryOnly:true});
  assert.deepEqual(await result.json(),{memory:'work'});
  assert.deepEqual(body.text.format.schema.required,['memory']);
  assert.match(body.input,/I worked/);
  assert.doesNotMatch(body.input,/unused hint/);
});
test('help is contextual, reviews retain valid source positions only, providers never return credentials',async t=>{
  const bodies=[];
  const request=await local(t,async(url,opts)=>{
    const b=JSON.parse(opts.body);bodies.push(b);
    const item={index:0,dialogue:[{who:'me'},{who:'partner'}]};
    if(bodies.length>2)return new Response('example-openai',{status:429});
    const payload=bodies.length===1?{english:'I think',japanese:'私が思うに',continuation:'it saves time.',fullJapanese:'時間を節約できると思います。'}:{items:[{...item,index:9},item],memory:'new job'};
    return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify(payload)}]}]});
  });
  const body={person:'adrian',lines:[{who:'partner',text:'Why?'}],kind:'hint'};
  const hint=await (await request('assist',body)).json();
  assert.equal(hint.kind,'hint');
  assert.equal(hint.english+' '+hint.continuation,'I think it saves time.');
  assert.equal(hint.japanese,'私が思うに');
  assert.equal(hint.fullJapanese,'時間を節約できると思います。');
  const fields=['english','japanese','continuation','fullJapanese'];
  assert.deepEqual(bodies[0].text.format.schema.required,fields);
  for(const p of people){
    const realtime=sessionFor(p,{hint:4});
    const tool=realtime.tools[0];
    assert.deepEqual(tool.parameters.required,['kind','english','japanese']);
    assert.ok(!tool.parameters.properties.kind.enum.includes('hint'));
    assert.ok(tool.parameters.properties.kind.enum.includes('meaning'));
    assert.match(realtime.instructions,/Reply hints are button-only/);
    assert.doesNotMatch(realtime.instructions,/fullJapanese|Give generous encouragement and more hints/);
  }
  assert.equal((await (await request('review',body)).json()).items.length,1);
  assert.ok(bodies.every(b=>b.store===false && b.text.format.strict && b.input.includes('Why?')));
  const err=await request('review',body);
  assert.equal(err.status,502);
  assert.doesNotMatch(await err.text(),/example-openai/);
});
test('Japanese speech is transcribed separately and translated from the learner perspective',async t=>{
  const calls=[];
  let text='今週末、行ってもいい？';
  const request=await local(t,async(url,opts)=>{
    calls.push(url);
    if(url.endsWith('/audio/transcriptions')){
      assert.ok(opts.body instanceof FormData);
      assert.equal(opts.headers['Content-Type'],undefined);
      assert.equal(opts.body.get('model'),'gpt-transcribe');
      assert.equal(opts.body.get('languages[]'),'ja');
      assert.ok(opts.body.get('file').size>96);
      return Response.json({text});
    }
    assert.ok(url.endsWith('/responses'));
    const data=JSON.parse(opts.body);
    assert.equal(data.store,false);
    assert.match(data.instructions,/Do not answer/);
    const input=JSON.parse(data.input);
    assert.equal(input.japanese,text);
    assert.deepEqual(input.context,lines);
    return Response.json({output:[{content:[{type:'output_text',text:'{"english":"Can I come over this weekend?"}'}]}]});
  });
  const lines=[{who:'partner',text:'You should come visit.'}];
  const bytes=Buffer.alloc(211);
  bytes.writeUInt32BE(0x1a45dfa3);
  const body={person:'bella',lines,format:'webm',audio:bytes.toString('base64')};
  for(const change of [{format:'wav'},{format:'mp4'},{audio:''},{audio:'!'.repeat(200)},{lines:Array(7).fill(lines[0])},{lines:[{who:'help',text:'ignored'}]}]){
    assert.equal((await request('japanese',{...body,...change})).status,400);
  }
  assert.equal(calls.length,0);
  const translated=await request('japanese',body);
  assert.deepEqual(await translated.json(),{japanese:text,english:'Can I come over this weekend?'});
  bytes.write('ftyp',4);
  text=' ';
  assert.equal((await request('japanese',{...body,format:'mp4',audio:bytes.toString('base64')})).status,422);
  assert.equal(calls.length,3);
});
test('bilingual captions translate only the selected partner utterance',async t=>{
  const sent=[];
  const request=await local(t,async(url,opts)=>{
    sent.push(JSON.parse(opts.body));
    return Response.json({output:[{content:[{type:'output_text',text:'{"japanese":"今日はどうだった？"}'}]}]});
  });
  for(const text of ['',null,' '.repeat(3),'a'.repeat(6001)]){
    assert.equal((await request('captions',{person:'bella',text})).status,400);
  }
  const body={person:'bella',text:'How was your day?',lines:[{who:'me',text:'Private'}]};
  const result=await request('captions',body);
  assert.deepEqual(await result.json(),{japanese:'今日はどうだった？'});
  assert.equal(sent.length,1);
  assert.equal(sent[0].store,false);
  assert.equal(sent[0].model,'gpt-6-luna');
  assert.deepEqual(JSON.parse(sent[0].input),{speaker:'Bella',utterance:body.text});
});
test('full review preserves the original, checks every learner turn and rejects missing results',async t=>{
  const calls=[];
  const request=await local(t,async(url,opts)=>{
    const b=JSON.parse(opts.body);calls.push(b);
    const reply={
      turn0:{japanese:'今日はどうだった？'},
      turn1:{status:'grammar',english:'I worked yesterday.',japanese:'昨日は働いた。',reason:'過去形です。'},
      turn2:{status:'polish',english:'Work was boring.',japanese:'仕事が退屈だった。',reason:'感想です。'},
      turn3:{status:'good',english:'Do not overwrite',japanese:'そうだね。',reason:'相づちとして自然。'},
      turn4:{status:'unclear',english:'',japanese:'',reason:'聞き取りが不確かです。'}
    };
    if(calls.length>1)delete reply.turn2;
    return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify(reply)}]}]});
  });
  const body={person:'bella',before:[{who:'partner',text:'Hi!'}],turns:[
    {who:'partner',text:'How was your day?'},...['I work yesterday.','I did boring work.','Yeah.','in in ...'].map(text=>({who:'me',text}))
  ]};
  const result=await request('corrections',body);
  const {turns}=await result.json();
  assert.equal(turns.length,5);
  assert.deepEqual(turns[0],{ja:'今日はどうだった？'});
  assert.equal(turns[1].en,'I worked yesterday.');
  assert.equal(turns[2].status,'polish');
  assert.equal(turns[3].en,'Yeah.');
  assert.equal(turns[4].en,'');
  assert.equal(calls[0].store,false);
  assert.deepEqual(calls[0].text.format.schema.required,['turn0','turn1','turn2','turn3','turn4']);
  assert.equal((await request('corrections',body)).status,502);
  for(const turns of [[],[{who:'help',text:'hint'}],Array(13).fill(body.turns[0])]){
    assert.equal((await request('corrections',{...body,turns})).status,400);
  }
  assert.equal(calls.length,2);
});
test('Tyler and the learner use distinct voices for dialogue and solo, Min-jun still uses Liam',async t=>{
  const {VOICE_PROFILES}=require('../lib/voice-catalog');
  const mark=VOICE_PROFILES.find(v=>v.key==='mark').id;
  const liam=VOICE_PROFILES.find(v=>v.key==='liam').id;
  const harry='SOYHLrjzK2X1ezoPC6cr';
  let ids;
  const request=await local(t,async(url,opts)=>{
    const {inputs}=JSON.parse(opts.body);
    if(!inputs){
      ids=[url.match(/text-to-speech\/([^?]+)/)[1]];
      return new Response(Buffer.from('test'));
    }
    ids=inputs.map(v=>v.voice_id);
    return Response.json({audio_base64:'dGVzdA==',voice_segments:inputs.map((v,i)=>({...v,dialogue_input_index:i,start_time_seconds:i}))});
  });
  for(const [person,key,id] of [['tyler','harry',harry],['minjun','liam',liam]]){
    const partner={who:'partner',en:'Your turn.'},me={who:'me',en:'Got it.'};
    for(const turns of [[partner],[me],[me,partner,me]]){
      const data=await (await request('audio',{person,turns})).json();
      assert.equal(data.reviewVoice,turns.includes(partner)?key:undefined);
      assert.deepEqual(ids,turns.map(t=>t===partner?id:mark));
    }
  }
});
test('last single line of a corrected call uses the assigned voice and starts at zero',async t=>{
  const request=await local(t,async(url,opts)=>{
    assert.match(url,/text-to-speech/);
    assert.equal(JSON.parse(opts.body).text,'Goodbye.');
    return new Response(Buffer.from('test'));
  });
  const response=await request('audio',{person:'bella',turns:[{who:'me',en:'Goodbye.'}]});
  assert.deepEqual(await response.json(),{audio:'dGVzdA==',cues:[0]});
});
test('ElevenLabs dialogue uses the existing model and keeps line cues in voice order',async t=>{
  const requests=[];
  const request=await local(t,async(url,opts)=>{
    const b=JSON.parse(opts.body);
    requests.push(b);
    const segments=b.inputs.map((v,i)=>({...v,dialogue_input_index:i,start_time_seconds:i*1.5}));
    return Response.json({audio_base64:'dGVzdA==',voice_segments:requests.length===1?segments:[]});
  });
  const b={person:'bella',turns:[{who:'me',en:'Ready?'},{who:'partner',en:'Sure.'}]};
  assert.deepEqual((await (await request('audio',b)).json()).cues,[0,1.5]);
  assert.equal(requests[0].model_id,TTS_MODEL_ID);
  assert.notEqual(requests[0].inputs[0].voice_id,requests[0].inputs[1].voice_id);
  assert.equal((await request('audio',b)).status,502);
});
