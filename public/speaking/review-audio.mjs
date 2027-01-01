// Split only the audio request. Keep one card per source utterance in the UI.
export function groupsFor(edits,excluded=[]){
  const skip=new Set(excluded);
  const parts=[];
  edits.forEach(({who,en},row)=>{
    if(skip.has(row))return;
    let text=en.trim();
    while(text.length>300){
      const space=text.lastIndexOf(' ',300);
      const n=space>120?space:300;
      parts.push({row,who,en:text.slice(0,n)});
      text=text.slice(n).trim();
    }
    if(text)parts.push({row,who,en:text});
  });
  const groups=[];
  for(let at=0;at<parts.length;){
    const size=parts.length-at===9?7:8;
    groups.push(parts.slice(at,at+size));
    at+=size;
  }
  return groups;
}
