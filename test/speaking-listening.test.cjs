'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {createState,newPet,listen}=require('../lib/pet-store');
const code=fs.readFileSync(require.resolve('../public/pet-playback'),'utf8');

function device(storage=new Map(),id='first'){
  const window=new EventTarget(),document=new EventTarget(),events=[];
  document.currentScript={hasAttribute:key=>key==='data-explicit-only'};
  let time=0;
  const origin=Date.parse('2027-01-02T00:00:00Z');
  vm.runInNewContext(code,{window,document,crypto:{randomUUID:()=>id},
    Date:{now:()=>origin+time},performance:{now:()=>time},setInterval(){},
    localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
  const api=window.PetPlayback;
  api.configure({deviceId:'review-device',petId:()=>'pet',onCredit:event=>events.push(event)});
  return {api,events,origin,advance(ms){time+=ms;api.flush()},
    seconds:()=>events.reduce((sum,e)=>sum+e.end-e.start,0)/1000};
}

test('review clocks count actual listening, including a throttled background loop, once for the current pet',async()=>{
  const {heard}=await import('../public/speaking/review-listening.mjs');
  const d=device();
  let position=0;
  const whole=d.api.track(()=>({position:heard(position,{gaps:[[1,1.7]]}),rate:1.25,active:true}));
  position=3.7;
  d.advance(2960);
  whole();
  d.advance(5000);
  assert.equal(d.seconds(),2.4);
  position=0;
  const loop=d.api.track(()=>({position:heard(position,{speech:2,period:3.5}),rate:1,active:true}));
  position=70;
  d.advance(70000);
  position=70.5;
  d.advance(500);
  loop();
  assert.equal(d.seconds(),42.9);
  assert.ok(d.events.every(e=>e.end-e.start<=30000&&e.petId==='pet'&&!e.source));
  const state=createState(d.origin),pet=newPet(d.origin);
  pet.id='pet';
  state.pets.push(pet);
  for(let i=0;i<2;i++)listen(state,d.events,d.origin+100000);
  assert.equal(state.totalSeconds,42.9);
  assert.equal(pet.seconds,42.9);
  assert.equal(pet.lifeCreditedMs,42900);
  assert.equal(state.phraseListening.totalSeconds,0);
});

test('two tabs share listening ownership and paused or skipped audio earns nothing',()=>{
  const storage=new Map(),a=device(storage),b=device(storage,'second');
  let position=0;
  const read=()=>({position,rate:1,active:true});
  const stop=a.api.track(read);
  b.api.track(read);
  position=1;
  a.advance(1000);b.advance(1000);
  assert.equal(a.seconds()+b.seconds(),1);
  stop();
  position=2;
  b.advance(1000);
  assert.equal(b.seconds(),1);
  b.advance(4000);
  position=60;
  b.advance(1000);
  assert.equal(b.seconds(),1);
});
