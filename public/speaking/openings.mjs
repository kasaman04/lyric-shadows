// Standalone greetings only. No shared scene, recent conversation or
// background event is required to understand the first line.
export const openings = {
  sofia: [
    "Hi! How's your day going?", "Hello! It's good to see you.",
    "Hey, how have you been?", "Hi! I hope you're doing well.",
    "Hey, what's new with you?", "Hi there, how are you today?"
  ],
  adrian: [
    "Hello, good to see you.", "Hi, how have you been?",
    "Hello! How's your week going?", "Hi! What's on your mind today?",
    "Hey, how are you doing?", "Hello, I'm glad you're here."
  ],
  bella: [
    "Hey, babe. How was your day?", "Hey, I missed you.",
    "Hi, love. What are you up to?", "Hey, I was just thinking about you.",
    "Hey, you. How's it going?", "Hi, babe. It's good to hear your voice."
  ],
  lucas: [
    "Hey, bro! What's up?", "Hey, man! How's life?",
    "Yo, what are you up to?", "Hey, man! Good to see you.",
    "Hey, how's your day going?", "Yo, good to hear from you!"
  ],
  jack: [
    "Hey, mate! How's it going?", "Hey! Good to see you, mate.",
    "Hey, mate. What's new?", "Hey, good to hear from you.",
    "Hey, how's life treating you?", "Hey, mate. You doing all right?"
  ],
  minjun: [
    "Hey, how's it going?", "Hi! How's your day been?",
    "Hey, have you eaten yet?", "Hey, what are you up to?",
    "Hey, how are you doing?", "Hey, good to hear from you."
  ],
  emma: [
    "Hey, you! What's new?", "Hey, I was thinking about you.",
    "Hi! How's your day going?", "Hey, how have you been?",
    "Hey, what are you up to?", "Hi! It's good to see you."
  ],
  daniel: [
    "Hey, how's your week going?", "Hello, nice to see you.",
    "Hey, what's new with you?", "Hi, glad we could catch up.",
    "Hey, how are things?", "Hey, good to hear from you."
  ],
  alina: [
    "Hey, is this your first time here?", "Hi, welcome in!",
    "Hey, how are you tonight?", "Hi, I'm Alina. Nice to meet you!",
    "Hi, how's your night going?", "Hey, welcome! What's your name?"
  ],
  tyler: [
    "Yo, what's up?", "Hey, how's it going?",
    "Yo, can you hear me?", "Hey, I'm Tyler.",
    "Yo, how's your day going?", "Hey, what are you up to?"
  ],
  mei: [
    "Hey, how are you?", "Hi, it's nice to see you.",
    "Hi! How's your week going?", "Hey, what are you up to?",
    "Hey, how's your day been?", "Hi! I'm glad you're here."
  ]
};

const welcomeBack=[
  "Hey, welcome back!", "Hi, good to see you again!",
  "Hey, how are you tonight?", "Hi, how have you been?",
  "Hi, how's your night going?", "Hey, it's nice to see you!"
];

export function openingLines(id,context={}){
  if(['strained','repairing'].includes(context.bond)){
    return id==='bella'?["Hey, how are you doing?", "Hi, love. How are you?", "Hey, it's good to hear your voice."]:
      ["Hey, how are you?", "Hi, good to hear from you.", "Hey, how's it going?"];
  }
  return id==='alina'&&context.returning?welcomeBack:openings[id];
}

export function nextOpening(id, storage, context={}){
  const lines=openingLines(id,context);
  const key='speaking-opening:'+id;
  let recent=[];
  try{
    storage??=window.localStorage;
    const last=storage.getItem(key);
    // Older builds saved a single index or a single line.
    if(last?.startsWith('[')){
      const saved=JSON.parse(last);
      if(Array.isArray(saved))recent=saved.filter(s=>typeof s==='string').slice(0,5);
    }else if(last)recent=[/^\d+$/.test(last)?lines[Number(last)]:last];
  }catch{} // A greeting still works if persistent storage is unavailable.
  const blocked=recent.filter(line=>lines.includes(line)).slice(0,lines.length-1);
  const choices=lines.filter(line=>!blocked.includes(line));
  const line=choices[Math.floor(Math.random()*choices.length)];
  try{storage.setItem(key,JSON.stringify([line,...recent.filter(s=>s!==line)].slice(0,5)))}catch{}
  return line;
}
