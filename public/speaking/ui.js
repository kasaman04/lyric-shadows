const paths={
  learner:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 8 0 0 1 16 0Z',
  waveform:'M2 11v2M6 6v12M10 2v20M14 8v8M18 5v14M22 11v2',
  rewind:'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  captions:'M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM10 9a2.6 2.6 0 1 0 0 3.5M17 9a2.6 2.6 0 1 0 0 3.5',
  back:'M15 5l-7 7 7 7', right:'M9 5l7 7-7 7', close:'M6 6l12 12M6 18L18 6',
  settings:'M3 7h6m4 0h8M3 17h10m4 0h4M13 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  chat:'M21 11a9 8 0 0 1-12 7.5L4 21l1.2-4.8A9 8 0 1 1 21 11ZM8 11h.1m3.9 0h.1m3.9 0h.1',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14',
  check:'M5 12l5 5L20 7', phone:'M5 3h3l2 5-2.5 2.5a15 15 0 0 0 6 6L16 14l5 2v3c0 2-2 3-4 2C10 19 5 14 3 7q-1-4 2-4Z',
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4',
  sound:'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8M19 5q7 7 0 14',
  hint:'M9 18c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9ZM10 22h4',
  play:'M6 4l14 8-14 8Z', pause:'M9 5v14m6-14v14',prev:'M5 5v14M19 5L8 12l11 7Z',next:'M19 5v14M5 5l11 7-11 7Z',
  loop:'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3m13-3v2a4 4 0 0 1-4 4H4',
  save:'M6 3h12v18l-6-4-6 4Z', bin:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7'
};
export const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
export const $=s=>document.querySelector(s);
export const root=$('#app');
export const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export const clock=s=>[Math.floor(s/60),Math.floor(s%60)].map(n=>String(n).padStart(2,'0')).join(':');
export const image=(p,f=p.face)=>`portraits/${p.id}/${f}.webp`;
export const avatar=p=>`<img class="avatar" src="${image(p)}" alt="">`;
export const ib=(action,name,label)=>`<button class="ib" data-do="${action}" aria-label="${label}">${icon(name)}</button>`;
export function header(title,action,end='') {
  return `<header>${ib(action,'back','戻る')}<strong>${esc(title)}</strong><div>${end}</div></header>`;
}
export function modal(title,content) {
  const sheet=$('#sheet');
  sheet.innerHTML=`<div class="row"><h2>${esc(title)}</h2>${ib('close','close','閉じる')}</div>${content}`;
  sheet.showModal();
}
let timeout;
export function toast(s) {
  const el=$('#status');
  el.textContent=s;
  el.hidden=false;
  clearTimeout(timeout);
  timeout=setTimeout(()=>el.hidden=true,4500);
}
export const mobile=/iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent)||navigator.userAgentData?.mobile===true;
let phoneSession,renewing;
async function deviceKey(action,value){
  const db=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('lyric-speaking-phone',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('device');
    r.onsuccess=()=>resolve(r.result);
    r.onerror=()=>reject(r.error);
  });
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('device',action==='get'?'readonly':'readwrite');
      const store=tx.objectStore('device');
      const request=action==='put'?store.put(value,'phone'):store[action]('phone');
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error);
    });
  }finally{db.close()}
}
const encoded=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
function accept({session,...settings}){
  phoneSession=session;
  return settings;
}
export async function enroll(){
  if(!mobile||!crypto.subtle)throw Error('スマホの通常ブラウザで開いてください。');
  let pair=await deviceKey('get');
  if(!pair){
    pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
    await deviceKey('put',pair);
    pair=await deviceKey('get');
  }
  const publicKey=encoded(await crypto.subtle.exportKey('spki',pair.publicKey));
  const result=accept(await request('phone/enroll',{publicKey}));
  navigator.storage?.persist?.().catch(()=>{});
  return result;
}
async function login(){
  const pair=await deviceKey('get').catch(()=>null);
  if(!pair)return null;
  const {challenge}=await request('phone/challenge',{});
  const signature=encoded(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,new TextEncoder().encode(challenge)));
  try{return accept(await request('phone/login',{challenge,signature}))}
  catch(e){
    if(!e.revoked)throw e;
    await deviceKey('delete');
    return null;
  }
}
function renew(){
  if(!renewing)renewing=login().finally(()=>renewing=null);
  return renewing;
}
export async function revoke(){
  const result=await api('phone/revoke',{});
  phoneSession=null;
  await deviceKey('delete').catch(()=>{});
  return result;
}
export async function api(path,body,signal){
  if(path==='config'&&!phoneSession){
    const settings=await renew();
    if(settings)return settings;
  }
  try{return await request(path,body,signal)}
  catch(e){
    if(!e.renew)throw e;
    phoneSession=null;
    if(!await renew())throw Error('スマホの登録が解除されました。画面を再読み込みしてください。');
    return request(path,body,signal);
  }
}
async function request(path,body,signal) {
  const res=await fetch('/api/speaking/'+path,{
    method:body?'POST':'GET',headers:{'X-Speaking':'1','Content-Type':'application/json',
      ...(phoneSession?{'X-Speaking-Session':phoneSession}:{})},
    body:JSON.stringify(body),signal
  }).catch(()=>{throw Error('サーバーに接続できません。通信を確認してください。')});
  const data=await res.json().catch(()=>({error:'このPCのローカル版からお試しください。'}));
  if(data.error || !res.ok) throw Object.assign(Error(data.error||'通信エラーです。'),{renew:data.renew,revoked:data.revoked});
  return data;
}

let database;
export async function records(method,key) {
  if(!database) database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('lyric-speaking',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('calls',{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  const db=await database;
  return new Promise((resolve,reject)=>{
    const read=method==='getAll'||method==='get';
    const tx=db.transaction('calls',read?'readonly':'readwrite');
    const store=tx.objectStore('calls');
    tx.onabort=()=>reject(tx.error);
    if(read||method==='put'){
      const req=store[method](key);
      tx.oncomplete=()=>resolve(req.result);
      return;
    }
    // Read and write in one transaction. A stale tab must not erase a bookmark
    // or recreate a removed call when its audio or corrections finish.
    const req=store.get(method==='delete'?key:key.id);
    let changed=false;
    req.onsuccess=()=>{
      const stored=req.result;
      if(method==='delete'){
        if(stored?.saved)return;
        store.delete(key);
      }else if(method==='bookmark'&&stored){
        store.put({...stored,saved:key.saved});
      }else if(method==='update'&&stored){
        store.put({...key,saved:!!stored.saved});
      }else return;
      changed=true;
    };
    tx.oncomplete=()=>resolve(changed);
  });
}
