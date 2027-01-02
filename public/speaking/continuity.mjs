// Rebuild from surviving call records. Never copy a running summary from a
// previous call into another record: deleting a call removes its contribution.
const day=ms=>Math.floor((ms+9*3600000)/86400000);
const date=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const starts=['calm','cheerful','thoughtful','playful','sleepy','excited','tired','calm','worried','cheerful','irritated','thoughtful','relieved'];
function dailyMood(id,today){
  let seed=0;
  for(const letter of id)seed=(seed*31+letter.charCodeAt(0))>>>0;
  return starts[(today+seed+Math.floor(today/starts.length)*5)%starts.length];
}
function recall(calls){
  const recent=calls.filter(r=>r.memory).slice(0,3);
  const notes=new Map();
  let length=0;
  function add(r,key,tag,limit){
    const text=typeof r[key]==='string'?r[key].trim().slice(0,limit):'';
    if(!text)return;
    const line=date(r.at)+' '+tag+text;
    if(length+line.length+1>1800)return;
    if(!notes.has(r))notes.set(r,[]);
    notes.get(r).unshift(line);
    length+=line.length+1;
  }
  for(const r of recent)add(r,'memory','',200);
  // Keep a thread of the partner's life even after unrelated conversations.
  for(const r of calls.filter(r=>r.story).slice(0,2))add(r,'story','Partner: ',120);
  const important=calls.filter(r=>r.milestone);
  // Reserve room for an early shared experience as well as recent promises.
  for(const r of new Set([...important.slice(0,4),...important.slice(-1),...important.slice(4)])){
    add(r,'milestone','Shared: ',120);
    if(length>=1760)break;
  }
  return calls.slice().reverse().flatMap(r=>notes.get(r)||[]).join('\n');
}
// Resolve corrections from the original calls, so deleting a record also
// retires its facts. A topic such as sister.job can outlive a short recap.
function partnerMemory(calls){
  const used=new Set();
  let result='';
  for(const r of calls){
    if(!Array.isArray(r.partnerFacts))continue;
    for(const fact of r.partnerFacts){
      if(!fact?.topic||!fact.quote||used.has(fact.topic))continue;
      used.add(fact.topic);
      const entry=date(r.at)+' '+fact.topic+' — '+fact.quote+'\n';
      if(result.length+entry.length<=1200)result+=entry;
    }
  }
  return result.trim();
}
export function nextCall(id,history,now=Date.now()){
  const calls=history.filter(r=>r.person===id&&!r.deleted&&!r.demo&&Number.isFinite(r.at)&&
    (r.memory||r.milestone||r.story||r.lines?.some(l=>l.who==='me'))).sort((a,b)=>b.at-a.at);
  const today=day(now);
  const age=r=>Math.max(0,today-day(r.at));
  const gap=calls.length?age(calls[0]):0;
  const elapsed=calls.length?age(calls.at(-1)):0;
  let trust=0,bond='steady',changed;
  for(const r of calls.slice().reverse()){
    if(r.memory||r.milestone||r.story)trust++;
    if(r.bond==='closer')trust+=2;
    if(r.bond==='strained')trust=Math.max(0,trust-3);
    if(r.bond==='resolved')trust++;
    if(['strained','repairing','resolved','closer'].includes(r.bond)){
      bond=r.bond;
      changed=r;
    }
  }
  let mood=dailyMood(id,today);
  const last=calls.find(r=>r.mood);
  if(last&&age(last)===0)mood=last.mood;
  if(changed){
    const days=age(changed);
    if(bond==='strained'){
      if(days>5)bond='steady';
      else if(days>1){bond='repairing';mood='thoughtful'}
      else mood=days===0&&['hurt','irritated'].includes(changed.mood)?changed.mood:'guarded';
    }else if(bond==='repairing'&&days<=2)mood='thoughtful';
    else if(days>2)bond='steady';
  }
  // Slow progress with both elapsed days and actual conversation, never ticks
  // for opening a screen. Previously spoken details override suggested beats.
  const beat=Math.floor(elapsed/4)+Math.floor(calls.filter(r=>r.story).length/2);
  const stage=trust>=12?3:trust>=5?2:trust>=1?1:0;
  return {continuity:{mood,bond,stage,beat,gap,returning:!!calls.length},memory:recall(calls),partnerMemory:partnerMemory(calls)};
}
