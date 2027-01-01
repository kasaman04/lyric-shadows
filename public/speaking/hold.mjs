// A single captured pointer (or keyboard key) owns the whole turn. Only its
// deliberate release sends. Losing capture or switching apps always discards.
export function bindHold(button,begin,end,signal){
  let owner=null;
  const doc=button.ownerDocument;
  const win=doc.defaultView;
  const options={signal};
  function finish(cancel){
    if(owner===null)return;
    owner=null;
    end(cancel);
  }
  button.addEventListener('pointerdown',e=>{
    if(owner!==null||!e.isPrimary||e.button!==0)return;
    e.preventDefault();
    try{button.setPointerCapture(e.pointerId)}catch{return}
    if(begin())owner=e.pointerId;
  },options);
  button.addEventListener('pointerup',e=>{
    if(e.pointerId===owner)finish(false);
  },options);
  for(const type of ['pointercancel','lostpointercapture']){
    button.addEventListener(type,e=>{if(e.pointerId===owner)finish(true)},options);
  }
  button.addEventListener('contextmenu',e=>e.preventDefault(),options);
  button.addEventListener('keydown',e=>{
    if(e.key==='Escape'){finish(true);return}
    if(![' ','Enter'].includes(e.key))return;
    e.preventDefault();
    if(!e.repeat&&owner===null&&begin())owner=e.key;
  },options);
  win.addEventListener('keyup',e=>{if(owner===e.key)finish(false)},options);
  win.addEventListener('blur',()=>finish(true),options);
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)finish(true)},options);
}
