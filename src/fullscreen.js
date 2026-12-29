// Full-screen toggle, adapted from the shared North End Drive logic.
export function createFullscreen({isTouch,getMode,resize,onTogglePlaying,onPlayingChange,onEscape}){
 const buttons=[...document.querySelectorAll('[data-fullscreen]')];
 const note=document.getElementById('fs-note');
 const hint=document.getElementById('fs-hint');
 const root=document.documentElement;
 const element=()=>document.fullscreenElement||document.webkitFullscreenElement||null;
 const request=root.requestFullscreen||root.webkitRequestFullscreen;
 const exit=document.exitFullscreen||document.webkitExitFullscreen;
 const supported=typeof request==='function'&&(document.fullscreenEnabled??document.webkitFullscreenEnabled??true);
 let requestedExit=false;
 let noteTimer=0,resizeTimers=[],wasActive=!!element(),intentionalUntil=0;

 function showNote(msg){
  clearTimeout(noteTimer);
  note.textContent=msg;note.hidden=false;
  noteTimer=setTimeout(()=>{note.hidden=true;},3000);
 }
 function sync(){
  const on=!!element();
  for(const b of buttons){
   b.hidden=!supported||(b.id==='fs-menu'&&!['ready','paused'].includes(getMode()));
   b.textContent=on?'Exit full screen':'Full screen';
   b.setAttribute('aria-pressed',String(on));
   b.setAttribute('aria-label',on?'Exit full screen':'Full screen');
  }
  const standalone=navigator.standalone===true||matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
  hint.hidden=supported||standalone||getMode()!=='ready';
 }
 function scheduleResize(){
  resize();
  resizeTimers.forEach(clearTimeout);
  resizeTimers=[60,250,600].map(t=>setTimeout(()=>{resize();sync();},t));
 }
 async function lockLandscape(){
  if(!isTouch||!element())return;
  try{
   if(screen.orientation&&typeof screen.orientation.lock==='function')await screen.orientation.lock('landscape');
  }catch{}
 }
 function failed(msg='Full screen was blocked by the browser.'){
  showNote(msg);sync();scheduleResize();
 }
 function toggle(){
  const mode=getMode();
  if(mode==='loading')return;
  intentionalUntil=performance.now()+1500;
  requestedExit=!!element();
  // Request pointer lock within the same user gesture, before changing full screen.
  if(mode==='playing')onTogglePlaying();
  try{
   if(element()){
    if(typeof exit==='function'){
     const r=exit.call(document);
     if(r&&r.then)r.then(scheduleResize,()=>failed('Could not exit full screen.'));
    }
   }else{
    if(!supported){showNote('Full screen isn’t available in this browser. Add to Home Screen for full screen.');return;}
    const r=request.call(root,{navigationUI:'hide'});
    if(r&&r.then)r.then(()=>{lockLandscape();scheduleResize();},()=>failed());
    else lockLandscape();
   }
   syncSoon();
  }catch{
   failed('Full screen isn’t available in this browser.');
  }
 }
 function changed(){
  applyChange();syncSoon();
  setTimeout(applyChange,120);setTimeout(applyChange,400);
 }
 function applyChange(){
  const on=!!element();
  if(on!==wasActive){
   wasActive=on;
   if(getMode()==='playing'){
    if(!on&&(!requestedExit||performance.now()>intentionalUntil))onEscape();
    else onPlayingChange();
   }
   if(!on&&isTouch){
    try{screen.orientation?.unlock?.();}catch{}
   }
  }
  sync();
 }
 function syncSoon(){
  sync();scheduleResize();
  setTimeout(sync,120);setTimeout(sync,400);
 }
 for(const b of buttons){
  for(const type of ['pointerdown','mousedown','pointerup','mouseup','touchstart','dblclick','contextmenu'])
   b.addEventListener(type,e=>e.stopPropagation());
  b.addEventListener('click',e=>{
   e.preventDefault();e.stopPropagation();
   b.blur();
   toggle();
  });
 }
 document.addEventListener('fullscreenchange',changed);
 document.addEventListener('webkitfullscreenchange',changed);
 document.addEventListener('fullscreenerror',()=>failed());
 document.addEventListener('webkitfullscreenerror',()=>failed());
 addEventListener('orientationchange',scheduleResize);
 screen.orientation?.addEventListener?.('change',scheduleResize);
 sync();
 return {toggle,sync,reconcile:applyChange,intentional:()=>performance.now()<intentionalUntil};
}
