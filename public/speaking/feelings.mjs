// Visual reactions only. The realtime model handles the spoken meaning in context.
const affinity={
  bella:[/\b(babe|darling|missed you|come here|hold me|my hand)\b/,'warm'],
  lucas:[/\b(dude|let's go|count me in|let's shoot)\b/,'smile'],
  jack:[/\b(good one|nice one|pulling your leg|cheeky)\b/,'laugh'],
  minjun:[/\b(budget|orders|rent|sales|chores)\b/,'think'],
  emma:[/\b(be honest|honestly|to be fair|what did you do)\b/,'serious'],
  daniel:[/\b(how much|numbers|revenue|investment|your plan)\b/,'think'],
  mei:[/\b(anime|drawing|doodle|sketchbook|manga)\b/,'smile'],
  sofia:[/\b(you got it|much better|try again|almost there)\b/,'warm'],
  adrian:[/\b(why|how|what if|your reasoning|counterexample)\b/,'serious'],
  alina:[/\b(karaoke|duet|sing together|cheers|welcome in)\b/,'smile'],
  tyler:[/\b(bro|dude|yo|gg|nice try|bet)\b/,'warm']
};
const upset=/\b(you forgot|broke your promise|you lied|that hurt|i'm angry|i'm mad|let me down|not cool|not okay|leave me alone|i hate you)\b|怒って|約束を破/;
const repair=/\b(i'm sorry|i apologize|my fault|i was wrong|forgive me|make it up|my bad)\b|ごめん/;
const peace=/\b(i forgive you|we're good|apology accepted|we're okay|i'm not mad|it's okay now|i feel better|no hard feelings)\b|仲直り/;
const norm=text=>(text||'').toLowerCase().replaceAll('’',"'");
export function expression(text,id){
  const t=norm(text);
  if(peace.test(t)||/\b(don't worry|no worries|take your time|no rush|it's okay)\b/.test(t))return 'warm';
  if(upset.test(t))return 'serious';
  if(/\b(sad|sorry to hear|tough|hurt|difficult|worri\w*|worry|lost my|stress\w*|sick|lonely|upset|afraid|exhausted|not happy|miss you|terrible day|passed away|depressed|crying)\b|辛い|悲し/.test(t))return 'concern';
  if(id==='tyler'&&/\b(no shot|for real|wait, what|you're kidding)\b/.test(t))return 'surprise';
  if(id==='tyler'&&/\b(lol|lmao|skill issue|got wrecked|you got me)\b/.test(t))return 'laugh';
  if(/\b(joke|funny|haha\w*|hilarious|laugh\w*)\b|笑った/.test(t))return 'laugh';
  if(/really\?|no way|\bwow\b|amazing|surpris|guess what|believe it|まさか/.test(t))return 'surprise';
  if(/disagree|argument|consider|however|challenge|serious|evidence|opposite|反対/.test(t))return 'serious';
  const cue=affinity[id];
  if(cue?.[0].test(t))return cue[1];
  if(/\b(hey|hello|great|happy|nice|love|wonderful|awesome|glad|thanks|good job)\b|嬉し/.test(t))return 'smile';
  if(/\b(wonder|let me think|maybe|hmm)\b/.test(t))return 'think';
  return id==='lucas'&&t.includes('!')?'smile':'talk';
}
const openingFaces={cheerful:'smile',excited:'smile',playful:'warm',relieved:'warm',sleepy:'think',tired:'think',thoughtful:'think',worried:'concern',hurt:'concern',guarded:'serious',irritated:'serious'};
const cooldown={bella:3,emma:3,mei:3,lucas:1,tyler:1,sofia:1};
export class Feelings{
  constructor(id,context={}){
    this.id=id;
    this.rest=openingFaces[context.mood]||'listen';
    this.remaining=context.bond==='strained'?(cooldown[id]||2):['concern','serious'].includes(this.rest)?1:0;
    this.softening=context.bond==='repairing';
  }
  hear(text){
    const t=norm(text);
    if(repair.test(t)&&this.remaining){
      this.softening=true;
      this.remaining=1;
      this.rest='think';
    }else if(upset.test(t)||expression(t,this.id)==='concern'){
      this.rest='concern';
      this.remaining=Math.max(this.remaining,1);
    }
    return this.remaining?this.rest:'think';
  }
  speaking(text){
    const t=norm(text);
    if(peace.test(t))return 'warm';
    if(upset.test(t))return 'serious';
    const face=expression(t,this.id);
    if(this.remaining&&face!=='concern'&&face!=='serious')return this.rest;
    if(this.softening&&['laugh','smile'].includes(face))return 'warm';
    return face;
  }
  finish(text){
    const t=norm(text);
    if(!t.trim())return;
    const face=expression(t,this.id);
    if(peace.test(t)){
      this.remaining=0;this.softening=false;this.rest='warm';
    }else if(upset.test(t)){
      this.remaining=cooldown[this.id]||2;this.softening=false;this.rest='serious';
    }else if(face==='concern'){
      this.remaining=Math.max(1,this.remaining-1);this.rest='concern';
    }else if(this.remaining){
      this.remaining--;
      if(!this.remaining){this.softening=true;this.rest='think'}
    }else if(this.softening){
      this.softening=false;this.rest='warm';
    }else{
      this.rest=['smile','laugh','warm'].includes(face)?'warm':'listen';
    }
  }
}
