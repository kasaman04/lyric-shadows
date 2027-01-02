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
// Classify existing transcripts locally. No additional call content is sent.
const subjects={
  food:/food|eat|ate|cook\w*|lunch|dinner|breakfast|ramen|adobo|coffee|restaurant|snacks?|desserts?/,
  neighborhood:/neighbou?rs?|neighbou?rhood|street|local|parks?|shopkeeper/,
  learning:/school|class\w*|homework|study\w*|learn\w*|exam\w*|lessons?/,
  travel:/trips?|travel\w*|vacation|beach|trains?|flights?|tokyo|tourists?|suitcase/,
  sports:/sports?|soccer|football|gym|surf\w*|basketball|jogging|bowling|workout|skating/,
  family:/family|dad|mom|mum|father|mother|sisters?|brothers?|siblings?|parents?/,
  habits:/habits?|routine|alarm|sleep\w*|overslept|morning/,
  technology:/phones?|internet|online|apps?|computer|technology|robot|autocorrect|ai/,
  animals:/pets?|dogs?|cats?|puppy|animals?|birds?|squirrel|parrot/,
  money:/money|price\w*|cheap|expensive|budget|costs?|bought|paid|bills?/,
  culture:/culture|festival\w*|museums?|manners|traditions?|customs/,
  childhood:/childhood|playground|growing up|as a kid|little kid/,
  music:/karaoke|duet|sing(?:s|ing|ers?)?|sang|music\w*|songs?|guitar|concerts?|bruno mars|norah jones/,
  gaming:/gam(?:e|es|ing|er)|rocket league|fortnite|lag|ping|controller|ranked|tournament/,
  work:/work(?:ing|ed)?(?! out\b)|jobs?|boss|business|customers?|office|career|sales|orders?|fired|overtime|manager|salary|co-?workers?|colleagues?|laid off/,
  art:/art|sketch\w*|draw\w*|illustrat\w*|design\w*|studio|seaside|paint\w*|photos?|photography/,
  relationships:/marriage|married|wedding|dates?|dating|romance|girlfriend|boyfriend|relationship\w*/,
  film:/films?|movies?|cinema|camera|filming|documentary|anime/,
  language:/language\w*|vocabulary|grammar|pronounc\w*|translation/
};
const subjectPatterns=Object.entries(subjects).map(([k,re])=>[k,new RegExp('\\b(?:'+re.source+')\\b','i')]);
export function subjectsIn(text){
  return subjectPatterns.filter(([,re])=>re.test(text)).map(([key])=>key);
}
function recentContext(calls){
  const text=calls.slice(0,4).flatMap(r=>[r.memory,r.story,...(r.lines||[])
    .filter(l=>(l.who==='me'||l.who==='partner')&&l.kind!=='replay').slice(-40).map(l=>l.text)]).join('\n');
  const offeredTopics=[...new Set(calls.slice(0,6).flatMap(r=>Array.isArray(r.topicKeys)?r.topicKeys:[]))];
  return {recentTopics:subjectsIn(text),offeredTopics};
}
function savedCalls(id,history){
  return history.filter(r=>r.person===id&&!r.deleted&&!r.demo&&Number.isFinite(r.at)&&
    (r.memory||r.milestone||r.story||r.lines?.some(l=>l.who==='me'))).sort((a,b)=>b.at-a.at);
}
export const lineKey=text=>text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
// Kept outside session options: past transcript lines never leave the browser here.
export function priorReplies(id,history){
  return new Set(savedCalls(id,history).slice(0,4).flatMap(r=>(r.lines||[])
    .filter(l=>l.who==='partner'&&l.kind!=='replay'&&l.text).slice(-40).map(l=>lineKey(l.text))));
}
export function nextCall(id,history,now=Date.now()){
  const calls=savedCalls(id,history);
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
  return {continuity:{mood,bond,stage,beat,gap,returning:!!calls.length,...recentContext(calls)},memory:recall(calls),partnerMemory:partnerMemory(calls)};
}
