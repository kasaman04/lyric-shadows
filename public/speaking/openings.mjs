// Only for the first turn after three seconds of silence. Pick locally so no
// persona notes or conversation summaries become part of the greeting request.
export const openings = {
  sofia: [
    "Hi! How's your day going?", "Good to see you again!",
    "Hey, how have you been?", "Hi! I hope you're doing well.",
    "Hey, what's new with you?", "Hi there, good to see you!"
  ],
  adrian: [
    "Hello, good to see you.", "How have you been lately?",
    "Hi! I've got an idea for today.", "What's on your mind today?",
    "Hey, ready for a little debate?", "Good to see you again."
  ],
  bella: [
    "Hey, babe. How was your day?", "Hey, I missed you.",
    "Hi, love. What are you up to?", "Hey, I was just thinking about you.",
    "Hey, you. How's it going?", "Hi, babe. It's good to hear your voice."
  ],
  lucas: [
    "Hey, bro! What's up?", "Hey, I've got an idea!",
    "Yo, you free this weekend?", "Hey, man! Good to see you.",
    "Hey, what's the plan for today?", "Dude, I've got to tell you something."
  ],
  jack: [
    "Hey, mate! How's it going?", "Well, look who's here!",
    "Hey, mate. What's new?", "Good to hear from you, mate.",
    "How's life treating you?", "Mate, it's been quite a day."
  ],
  minjun: [
    "Hey, how's it going?", "Hey, I finally got a break.",
    "Hey, have you eaten yet?", "Hey, I just made some coffee.",
    "Hey, how was work?", "Hey, good to hear from you."
  ],
  emma: [
    "Hey, you! What's new?", "Hey, I was thinking about you.",
    "Hi! How did today go?", "Hey, I've got some news.",
    "Hey, what are you up to?", "Hi! It's good to see you."
  ],
  daniel: [
    "Hey, how's your week going?", "Good to catch up again.",
    "Hey, what's new with you?", "Hi, glad we could catch up.",
    "Hey, how's work going?", "Hey, good to hear from you."
  ],
  alina: [
    "Hey, is this your first time here?", "Hi, welcome in!",
    "Hey, do you sing?", "That song's my favorite!",
    "Hi, how's your night going?", "Hey, I'm Alina."
  ],
  tyler: [
    "Yo, you play anything?", "Bro, my ping is terrible.",
    "Yo, can you hear me?", "Hey, what's up?",
    "Dude, I just got wrecked.", "Yo, nice timing."
  ],
  mei: [
    "Hey, how are you?", "Hi, it's nice to see you.",
    "Hi! How was class?", "Hey, I just finished studying.",
    "Hey, how's your day been?", "Hi! I'm glad you're here."
  ]
};

export function nextOpening(id, storage, context={}){
  let lines=openings[id];
  if(id==='alina'&&context.returning)lines=["Hey, you're back!", "Good to see you again!",...lines.slice(1,5)];
  if(['strained','repairing'].includes(context.bond)){
    lines=id==='bella'?["Hey, I'm here.", "Hey, can we talk?", "Hi, I'm listening."]:
      ["Hey, how are you?", "Hi, good to hear from you.", "Hey, how's it going?"];
  }
  const key='speaking-opening:'+id;
  let last=-1;
  try{
    storage??=window.localStorage;
    last=Number.parseInt(storage.getItem(key),10);
  }catch{} // A greeting still works if persistent storage is unavailable.
  const choices=lines.map((_,i)=>i).filter(i=>i!==last);
  const index=choices[Math.floor(Math.random()*choices.length)];
  try{storage.setItem(key,String(index))}catch{}
  return lines[index];
}
