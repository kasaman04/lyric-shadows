// One open action at a time. Only the explicit delete button asks for confirmation.
export function bindHistorySwipe(root){
  let drag,open,ignoreClick;
  function preventFling(e){
    if(drag?.active&&e.cancelable)e.preventDefault();
  }
  function close(){
    if(!open)return;
    open.style.removeProperty('--slide');
    delete open.dataset.side;
    open=null;
  }
  root.addEventListener('pointerdown',e=>{
    ignoreClick=null;
    if(!e.isPrimary||e.button!==0)return;
    const row=e.target.closest('.history-row');
    if(open!==row)close();
    if(!row||!e.target.closest('.history-front'))return;
    // Intercept horizontal flicks only, so a quick tap on the revealed action
    // doesn't get consumed by the browser as a request to stop scrolling.
    row.addEventListener('touchmove',preventFling,{passive:false});
    drag={row,id:e.pointerId,x:e.clientX,y:e.clientY,wasOpen:open===row};
  });
  root.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const {row,x,y}=drag;
    const dx=e.clientX-x,dy=e.clientY-y;
    if(!drag.active){
      if(Math.max(Math.abs(dx),Math.abs(dy))<9)return;
      if(Math.abs(dx)<Math.abs(dy)*1.3){drag=null;return}
      drag.active=true;
      row.setPointerCapture(e.pointerId);
      row.classList.add('dragging');
      close();
    }
    const action=row.querySelector('.history-delete');
    if(!action||drag.wasOpen)return;
    row.dataset.side=dx<0?'right':'left';
    drag.distance=Math.min(Math.abs(dx),action.offsetWidth);
    row.style.setProperty('--slide',Math.sign(dx)*drag.distance+'px');
  });
  function finish(e){
    if(!drag||drag.id!==e.pointerId)return;
    if(e.type==='lostpointercapture'&&e.target!==drag.row)return;
    const {row,active,distance}=drag;
    drag=null;
    if(!active)return;
    row.classList.remove('dragging');
    ignoreClick=row;
    row.style.removeProperty('--slide');
    if(e.type==='pointerup'&&distance>=32)open=row;
    else delete row.dataset.side;
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])root.addEventListener(event,finish);
  root.addEventListener('click',e=>{
    const row=e.target.closest('.history-row');
    if(row&&e.detail&&row===ignoreClick){
      e.stopPropagation();
      ignoreClick=null;
      return;
    }
    if(!open)return;
    if(row===open&&e.target.closest('.history-front'))e.stopPropagation();
    close();
  },true);
  window.addEventListener('scroll',close,{passive:true});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
}
