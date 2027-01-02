'use strict';

// Each column is a subject, each row belongs to one character. Fragments
// are optional starting points for improvisation, never lines to recite.
const themes=['food','neighborhood','learning','travel','sports','family','habits','technology','animals','money','culture','childhood'];
const ideas={
  alina:[
    'a blind taste test of Japanese convenience store desserts', 'the florist who leaves a bucket of free flowers at closing',
    'trying to fold a paper crane without looking', 'a wrong bus that led to a beautiful garden',
    'trying to bowl with the wrong hand', 'a family group chat full of terrible stickers',
    'putting on perfume even on a lazy day at home', 'a translation app turning a compliment into an insult',
    'a parrot that copies a doorbell', 'saving loose coins for one ridiculous treat',
    'the first time someone handed you a hot towel in Japan', 'being the loudest kid during a power cut'
  ],
  bella:[
    'arguing over whether burnt toast can be rescued', 'a couple who leave each other notes at the bakery',
    'learning to whistle and failing spectacularly', 'choosing a train by the scenery rather than the destination',
    'the embarrassment of a first dance class', 'a family nickname Nico refuses to explain',
    'the little rituals that make a bad morning better', 'a week without checking a phone in bed',
    'a cat that insists on escorting you to the corner', 'what makes a thoughtful date with almost no money',
    'the quiet moment just before a curtain rises', 'a secret hiding place for birthday presents'
  ],
  lucas:[
    'a hot sauce challenge you regretted immediately', 'a street vendor who can remember every customer',
    'trying to juggle oranges', 'a suitcase full of the wrong clothes for the weather',
    'a disastrous attempt at roller skating', 'a family argument over who tells the worst jokes',
    'setting seven alarms and sleeping through six', 'a voice message accidentally played on a crowded bus',
    'a dog stealing the best seat at a barbecue', 'a bet with Rafa paid in tiny coins',
    'getting picked from the audience at a magic show', 'being convinced your dad could read minds'
  ],
  jack:[
    'trying to make breakfast with only a kettle', 'a neighbour lending tools with handwritten instructions',
    'the first thing you managed to fix yourself', 'how to handle being seated beside a nonstop talker',
    'the weirdest local sporting event you would enter', 'Tess insisting on a very unfair board game rule',
    'wearing the same lucky socks on important days', 'a smart speaker that gets your accent wrong',
    'a bird that keeps attacking its reflection', 'something cheap you would never replace with a fancy version',
    'the unwritten rules of taking turns at a barbecue', 'digging a hole to the other side of the world'
  ],
  minjun:[
    'a fridge full of ingredients but no obvious dinner', 'a neighbour practising the same five piano notes',
    'an English joke you finally understood', 'falling asleep and missing a train stop',
    'the one exercise you secretly hate', 'Yuna calling just to settle a silly argument',
    'what belongs on a shared kitchen shelf', 'a robot vacuum getting trapped under a chair',
    'whether a roommate could handle a foster puppy', 'splitting a bill when one person barely ate',
    'a small difference between dinner manners in Korea and Japan', 'collecting stickers and never using the best ones'
  ],
  emma:[
    'a pastry that looks much better than it tastes', 'a tiny bookshop that wraps books to hide the titles',
    'trying to learn a card trick to fool Léa', 'packing for a weekend with one tiny bag',
    'dropping out of a run to help a stranger', 'a very blunt compliment from your father',
    'leaving a party without saying goodbye', 'whether you really need read receipts',
    'an enormous dog with a very elegant name', 'the one thing worth buying secondhand',
    'the last scene of a play that divided the audience', 'cutting your own fringe before a family party'
  ],
  daniel:[
    'the dinner you can make without thinking', 'a barber who gives surprisingly good advice',
    'being a beginner in a room full of experts', 'why you sometimes take the slow train',
    'getting passed on a run by someone twice your age', 'a disagreement with Miles over a family tradition',
    'making one evening a week completely unplanned', 'what you miss about getting lost without GPS',
    'the responsibility of looking after a friend’s dog', 'a small purchase that gave you hours back',
    'how strangers strike up conversations in New York', 'the first adult who took your opinions seriously'
  ],
  mei:[
    'a night market snack that takes two people to finish', 'a bench with a different handwritten poem each week',
    'a word that sounds cute in one language and serious in another', 'a ferry ride that felt too short',
    'learning to ride a bike with no hands', 'your mum remembering the names of every customer',
    'keeping a list of tiny good things', 'a group chat you muted and forgot to check',
    'a shy stray that finally came close', 'the joy of finding forgotten money in a pocket',
    'a festival where the best part comes after dark', 'making a pretend shop out of cardboard'
  ],
  sofia:[
    'how to send back the wrong dish politely', 'giving directions using a landmark that just disappeared',
    'a word you mispronounced for years', 'asking a stranger to swap seats on a bus',
    'how to cheer up a teammate after a mistake', 'a funny disagreement about the best seat at home',
    'a morning habit you picked up from a friend', 'the challenge of leaving a clear voicemail',
    'trying to explain a missing pet to a neighbour', 'bargaining politely at a weekend market',
    'what to bring when invited to dinner for the first time', 'the school rule you never understood'
  ],
  adrian:[
    'whether a chef should refuse changes to a signature dish', 'who should decide when a street becomes pedestrian only',
    'whether grades should reward progress or results', 'whether tourist numbers should be limited in a small town',
    'whether a coach should always play the best players', 'whether siblings should have identical rules',
    'whether punctuality matters more than flexibility', 'a useful app that quietly changes your decisions',
    'whether pets should be allowed in restaurants', 'whether a price can change how much we enjoy something',
    'who gets to decide what belongs in a museum', 'a belief you changed after growing up'
  ],
  tyler:[
    'a lunch trade that turned out to be a terrible deal', 'a garage sale with a very suspicious trophy',
    'a science project that made the whole room smell', 'a family road trip with no legroom',
    'an impossible trick shot with a paper ball', 'Eli trying to copy your haircut',
    'the world record for getting ready after oversleeping', 'an autocorrect fail in the class group chat',
    'a squirrel stealing half a sandwich', 'the worst thing you bought with pocket money',
    'a superhero power that would be useless in real life', 'a ridiculous playground rumour you actually believed'
  ]
};
const allowed=new Set([...themes,'music','gaming','work','art','relationships','film','language']);
function selectTopics(id,context={}){
  const row=ideas[id];
  if(!Array.isArray(row))return;
  const valid=list=>Array.isArray(list)?[...new Set(list.filter(k=>allowed.has(k)))]:[];
  const recent=valid(context?.recentTopics);
  const used=valid(context?.offeredTopics); // most recent first
  // Exhaust unused subjects first, then revisit the least recent. If the
  // transcript touches everything, still avoid the previous pair.
  const rank=k=>(used.slice(0,2).includes(k)?100:0)+(recent.includes(k)?20:0)+
    (used.includes(k)?themes.length-used.indexOf(k):0);
  const pool=themes.map((key,i)=>({key,idea:row[i],score:rank(key)+Math.random()}));
  pool.sort((a,b)=>a.score-b.score);
  const [a,b]=pool;
  return {keys:[a.key,b.key],ideas:[a.idea,b.idea],recent};
}
function topicDirection(topics){
  if(!topics)return '';
  return `## When the conversation opens up
Follow what the learner brings up, including old favorites. A new call starts with a greeting, never with a story already in progress. When asked what's new, or once a thread has run its course, take some initiative. Share one small unexpected observation, dilemma or opinion in character and let them respond. Use a different angle each time. No menu of topics, repeated interview questions or forced transitions.
Recent subjects to avoid leading with: ${topics.recent.join(', ')||'none recorded'}. Profile interests, old anecdotes and prior calls are for continuity, not default topics. Don't keep steering back to them. If the learner returns to one, answer directly and develop a new detail instead of retelling it.
Optional inspiration after greetings: ${topics.ideas.join(' / ')}. Improvise in your own words. Skip anything unrelated, already discussed or inconsistent with the live thread. Never imply the learner was there. If they sound bored or ask to change the subject, drop it and bring up something genuinely different.`;
}
module.exports={selectTopics,topicDirection};
