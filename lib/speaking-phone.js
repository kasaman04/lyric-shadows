'use strict';
const {randomBytes,createPublicKey,verify}=require('node:crypto');
const {headersFor,supabaseBase}=require('./pet-cloud');

// One private object per owner. A create-only upload prevents concurrent enrollments.
function registry(env,owner) {
  const key=env.SUPABASE_SERVICE_ROLE_KEY||env.SUPABASE_SECRET_KEY;
  const bucket='lyric-speaking-devices';
  const file=owner+'.json';
  const base=supabaseBase(env.SUPABASE_URL)+'/storage/v1';
  async function request(path,method='GET',data){
    if(!key||!env.SUPABASE_URL)throw Error('Missing storage configuration');
    return fetch(base+path,{method,headers:{...headersFor(key),'Content-Type':'application/json',
      'Cache-Control':'no-store',...(method==='POST'?{'x-upsert':'false'}:{})},
      body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
  }
  async function bucketReady(){
    let info=await request('/bucket/'+bucket);
    if([400,404].includes(info.status)){
      await request('/bucket','POST',{id:bucket,name:bucket,public:false});
      info=await request('/bucket/'+bucket);
    }
    if(!info.ok || (await info.json()).public!==false)throw Error('Private bucket unavailable');
  }
  return {
    async get(){
      const res=await request('/object/authenticated/'+bucket+'/'+file+'?v='+Date.now());
      if([400,404].includes(res.status)){
        const e=await res.json();
        if(res.status===404||String(e.statusCode)==='404'||/not found|does not exist|nosuch/i.test([e.message,e.code].join(' ')))return null;
      }
      if(!res.ok)throw Error('Storage read failed');
      return (await res.json()).publicKey;
    },
    async add(publicKey){
      await bucketReady();
      const res=await request('/object/'+bucket+'/'+file,'POST',{publicKey});
      if(!res.ok && await this.get()!==publicKey)throw Error('Storage write failed');
    },
    async remove(){
      const res=await request('/object/'+bucket,'DELETE',{prefixes:[file]});
      if(!res.ok || await this.get())throw Error('Storage delete failed');
    }
  };
}

function parseKey(value){
  if(typeof value!=='string'||value.length>200)return null;
  try{
    const k=createPublicKey({key:Buffer.from(value,'base64'),format:'der',type:'spki'});
    if(k.asymmetricKeyType==='ec'&&k.asymmetricKeyDetails.namedCurve==='prime256v1')return k;
  }catch{}
  return null;
}
const random=()=>randomBytes(32).toString('base64url');
function phoneAccess(store){
  const challenges=new Map(),sessions=new Map();
  function issue(map,value,lifetime,limit){
    const id=random();
    for(const [k,v] of map)if(v.expires<=Date.now())map.delete(k);
    if(map.size>=limit)map.delete(map.keys().next().value);
    map.set(id,{value,expires:Date.now()+lifetime});
    return id;
  }
  const issueSession=key=>issue(sessions,key,12*3600000,64);
  let writing=false;
  async function change(res,action){
    if(writing)return res.status(409).json({error:'登録を更新中です。少し待ってからお試しください。'});
    writing=true;
    try{return await action()}finally{writing=false}
  }
  return async function handle(req,res,owner,settings,clear){
    const post=req.method==='POST',path=req.path;
    const mobile=/iPhone|iPod|Android.*Mobile/i.test(req.get('user-agent')||'') || req.get('sec-ch-ua-mobile')==='?1';
    if(post && path==='/phone/challenge'){
      return res.json({challenge:issue(challenges,true,60000,2048)});
    }
    if(post && path==='/phone/enroll'){
      if(!owner||!mobile)return res.status(403).json({error:'スマホから専用コードで認証してください。'});
      const publicKey=req.body?.publicKey;
      if(!parseKey(publicKey))return res.status(400).json({error:'このブラウザではスマホ登録ができません。'});
      return change(res,async()=>{
        const current=await store.get();
        if(current && current!==publicKey)return res.status(409).json({error:'別のスマホが登録済みです。変更するには設定から登録を解除してください。'});
        if(!current)await store.add(publicKey);
        clear();
        return res.json({...settings(),owner:true,phone:true,session:issueSession(publicKey)});
      });
    }
    if(post && path==='/phone/login'){
      const {challenge,signature}=req.body||{};
      const pending=challenges.get(challenge);
      challenges.delete(challenge);
      if(!pending||pending.expires<=Date.now()||typeof signature!=='string'||signature.length>100)
        return res.status(401).json({error:'スマホ認証をやり直してください。'});
      const publicKey=await store.get();
      const key=parseKey(publicKey);
      if(!key||!verify('sha256',Buffer.from(challenge),{key,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64')))
        return res.status(401).json({error:'スマホの登録が解除されています。',revoked:true});
      clear();
      return res.json({...settings(),owner:true,phone:true,session:issueSession(publicKey)});
    }
    const id=req.get('x-speaking-session');
    const session=sessions.get(id);
    if(session && session.expires>Date.now() && await store.get()===session.value)res.locals.phone=true;
    else if(id)return res.status(401).json({error:'スマホ認証を更新してください。',renew:true});
    if(post && path==='/phone/revoke'){
      if(!owner&&!res.locals.phone)return res.status(401).json({error:'専用コードを入力してください。'});
      return change(res,async()=>{
        const current=await store.get();
        if(current && (owner||current===session?.value))await store.remove();
        sessions.clear();
        challenges.clear();
        if(res.locals.phone)clear();
        return res.json({removed:!!current});
      });
    }
    if(post && path==='/lock')sessions.delete(id);
  };
}
module.exports={phoneAccess,registry};
