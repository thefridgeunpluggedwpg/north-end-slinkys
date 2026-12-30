// Desktop-only visual controls guide. Mirrors the bindings in main.js and player.js.
export function createControlsGuide({isTouch,getMode,pause,onOpen}){
 if(isTouch)return null;
 const $=id=>document.getElementById(id);
 const INK='#30204d',CREAM='#fff8df';
 const colors={
  move:{face:'#d7f45b',side:'#91ad32'},
  combat:{face:'#ffdf67',side:'#c7a637'},
  menu:{face:'#ff8c62',side:'#c85f3d'},
  none:{face:'#e9dfc1',side:'#b5a98b'}
 };
 const B={
  KeyW:['move','Forward'],KeyA:['move','Left'],KeyS:['move','Back'],KeyD:['move','Right'],
  ArrowUp:['move','Forward'],ArrowLeft:['move','Left'],ArrowDown:['move','Back'],ArrowRight:['move','Right'],
  ShiftLeft:['move','Sprint'],ShiftRight:['move','Sprint'],Space:['move','Jump'],
  Digit1:['combat','Pistol'],Digit2:['combat','SMG'],Digit3:['combat','Shotgun'],Digit4:['combat','Rifle'],
  KeyQ:['combat','Swap weapon'],KeyR:['combat','Reload'],
  Escape:['menu','Pause'],KeyP:['menu','Pause'],KeyF:['menu','Full screen'],
  Enter:['menu','Play again*'],KeyH:['menu','This guide']
 };
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const letter=c=>[c,'Key'+c,1];
 const digit=c=>[c,'Digit'+c,1];
 const other=(label,code,w=1)=>[label,code,w];
 const rows=[
  [other('Esc','Escape'),...Array.from('1234567890',digit),other('-','Minus'),other('=','Equal'),other('Backspace','Backspace',2)],
  [other('Tab','Tab',1.5),...Array.from('QWERTYUIOP',letter),other('[','BracketLeft'),other(']','BracketRight'),other('\\','Backslash',1.5)],
  [other('Caps','CapsLock',1.75),...Array.from('ASDFGHJKL',letter),other(';','Semicolon'),other("'",'Quote'),other('Enter','Enter',2.25)],
  [other('Shift','ShiftLeft',2.25),...Array.from('ZXCVBNM',letter),other(',','Comma'),other('.','Period'),other('/','Slash'),other('Shift','ShiftRight',2.75)],
  [other('Ctrl','ControlLeft',1.25),other('Win','MetaLeft',1.25),other('Alt','AltLeft',1.25),other('Space','Space',6.25),other('Alt','AltRight',1.25),other('Fn','Fn',1.25),other('Menu','ContextMenu',1.25),other('Ctrl','ControlRight',1.25)]
 ];

 function key(label,code,x,y,w,h){
  const b=B[code],group=b?b[0]:'none',c=colors[group];
  const action=b?b[1]:'';
  const cx=x+w/2;
  let text='';
  if(b){
   if(code==='Space'){
    text='<text class="cg-letter" x="'+cx+'" y="'+(y+h/2+5)+'">SPACE <tspan class="cg-space-action">— JUMP</tspan></text>';
   }else if(code==='KeyQ'){
    text='<text class="cg-letter" x="'+cx+'" y="'+(y+26)+'" style="font-size:24px">Q</text><text class="cg-action" x="'+cx+'" y="'+(y+43)+'" style="font-size:12px">Swap</text><text class="cg-action" x="'+cx+'" y="'+(y+57)+'" style="font-size:12px">weapon</text>';
   }else{
    const line=action==='This guide'?'Guide':action;
    const max=w-12;
    const size=Math.min(14.5,max/(line.length*.58));
    text=code==='KeyF'?
     '<text class="cg-letter" x="'+cx+'" y="'+(y+26)+'" style="font-size:24px">F</text><text class="cg-action" x="'+cx+'" y="'+(y+43)+'" style="font-size:13.5px">Full</text><text class="cg-action" x="'+cx+'" y="'+(y+58)+'" style="font-size:13.5px">screen</text>':
     '<text class="cg-letter'+(label.length>1?' cg-long':'')+'" x="'+cx+'" y="'+(y+(h<82?32:37))+'">'+esc(label)+'</text>'+
      '<text class="cg-action" x="'+cx+'" y="'+(y+(h<82?53:59))+'" style="font-size:'+size.toFixed(1)+'px">'+esc(line)+'</text>';
   }
  }else if(label){
   text='<text class="cg-idle" x="'+cx+'" y="'+(y+h/2+5)+'">'+esc(label)+'</text>';
  }
  const faceW=w-9;
  return '<g class="cg-key cg-'+group+'" data-code="'+esc(code)+'"'+(b?' data-group="'+group+'" data-action="'+esc(action)+'" role="img" aria-label="'+esc(label+': '+action)+'"':' aria-hidden="true"')+'>'+
   (b?'<title>'+esc(label+': '+action)+'</title>':'')+
   '<rect x="'+x+'" y="'+(y+2)+'" width="'+w+'" height="'+(h-2)+'" rx="7" fill="#1d1230"/>'+
   '<path d="M'+(x+6)+' '+y+' H'+(x+w-6)+' Q'+(x+w)+' '+y+' '+(x+w)+' '+(y+6)+' L'+(x+w)+' '+(y+h-9)+' Q'+(x+w)+' '+(y+h-3)+' '+(x+w-6)+' '+(y+h-3)+' H'+(x+6)+' Q'+x+' '+(y+h-3)+' '+x+' '+(y+h-9)+' V'+(y+6)+' Q'+x+' '+y+' '+(x+6)+' '+y+' Z" fill="'+c.side+'" stroke="#1d1230" stroke-width="2.2" stroke-linejoin="round"/>'+
   '<g class="cg-cap"><path d="M'+(x+9)+' '+(y+2)+' H'+(x+w-9)+' Q'+(x+w-5)+' '+(y+2)+' '+(x+w-4)+' '+(y+7)+' L'+(x+w-3)+' '+(y+h-17)+' Q'+(x+w-3)+' '+(y+h-12)+' '+(x+w-9)+' '+(y+h-12)+' H'+(x+8)+' Q'+(x+3)+' '+(y+h-12)+' '+(x+3)+' '+(y+h-17)+' L'+(x+4)+' '+(y+7)+' Q'+(x+5)+' '+(y+2)+' '+(x+9)+' '+(y+2)+' Z" fill="'+c.face+'" stroke="'+INK+'" stroke-width="1.8" stroke-linejoin="round"/>'+
   '<path d="M'+(x+11)+' '+(y+8)+' h'+Math.min(15,faceW/4)+'" stroke="#fff" stroke-opacity=".7" stroke-width="2.5" stroke-linecap="round"/>'+
   (code==='KeyJ'?'<path d="M'+(cx-5)+' '+(y+h-17)+' h10" stroke="'+INK+'" stroke-width="2" stroke-linecap="round"/>':'')+
   text+'</g></g>';
 }


 let svg='<svg class="cg-art cg-keyboard" viewBox="0 0 1200 432" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="Keyboard controls">';
 svg+='<path d="M5 9 Q470 3 1190 8 Q1198 9 1198 19 L1198 419 Q1197 429 1185 429 Q600 433 15 429 Q3 428 3 417 Z" fill="'+INK+'" stroke="#1d1230" stroke-width="3"/>';
 const unit=1164/15;
 rows.forEach((row,ri)=>{
  let x=21;
  row.forEach(([label,code,w])=>{
   svg+=key(label,code,+x.toFixed(2),17+ri*81,+(w*unit-7).toFixed(2),77);
   x+=w*unit;
  });
 });
 svg+='</svg>';

 const mouse='<svg class="cg-mouse" viewBox="0 0 198 190" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="Mouse controls">'+
 '<path d="M96 24 C96 5 118 3 123 13 C127 22 139 16 151 8 C161 2 173 5 183 11" fill="none" stroke="'+INK+'" stroke-width="4" stroke-linecap="round"/>'+
 '<path d="M99 30 C48 30 33 51 33 85 V137 C33 174 62 187 99 187 C138 187 165 172 165 137 V85 C165 51 148 30 99 30 Z" fill="'+INK+'"/>'+
 '<path d="M96 24 C46 25 30 46 30 80 V98 H96 Z" fill="#ffdf67" stroke="'+INK+'" stroke-width="3.2" stroke-linejoin="round" data-mouse="left" data-action="Fire"/>'+
 '<path d="M96 24 C146 25 162 46 162 80 V98 H96 Z" fill="#ffdf67" stroke="'+INK+'" stroke-width="3.2" stroke-linejoin="round" data-mouse="right" data-action="Aim"/>'+
 '<path d="M30 98 H162 V132 C162 168 133 180 96 180 C58 180 30 167 30 132 Z" fill="'+CREAM+'" stroke="'+INK+'" stroke-width="3.2" stroke-linejoin="round"/>'+
 '<rect x="86" y="33" width="20" height="38" rx="10" fill="#ffdf67" stroke="'+INK+'" stroke-width="3.5" data-mouse="wheel" data-action="Swap weapon"/>'+
 '<path d="M91 44 H101 M91 51 H101 M91 58 H101" stroke="'+INK+'" stroke-width="2.2" stroke-linecap="round"/>'+
 '<text class="cg-mouse-btn" x="59" y="85">FIRE</text><text class="cg-mouse-btn" x="133" y="85">AIM</text>'+
 '<text class="cg-mouse-label" x="96" y="137">LOOK</text>'+
 '<path d="M66 151 H126 M72 145 L65 151 L72 157 M120 145 L127 151 L120 157 M96 111 V109" fill="none" stroke="'+INK+'" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>'+
 '<path d="M177 54 H205 M197 46 L207 54 L197 62 M205 76 H177 M185 68 L175 76 L185 84" fill="none" stroke="'+INK+'" stroke-width="0"/>'+
 '<path d="M15 76 Q6 110 15 145 M15 76 L8 84 M15 76 L23 83 M15 145 L8 137 M15 145 L23 137" fill="none" stroke="'+INK+'" stroke-width="3" stroke-linecap="round"/>'+
 '<path d="M180 76 Q189 110 180 145 M180 76 L173 84 M180 76 L188 83 M180 145 L173 137 M180 145 L188 137" fill="none" stroke="'+INK+'" stroke-width="3" stroke-linecap="round"/>'+
 '</svg>';

 const arrows='<svg class="cg-arrows" viewBox="0 0 252 184" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="Arrow keys also move">'+
 key('↑','ArrowUp',86,0,80,88)+key('←','ArrowLeft',0,94,80,88)+key('↓','ArrowDown',86,94,80,88)+key('→','ArrowRight',172,94,80,88)+'</svg>';

 const button=document.createElement('button');
 button.type='button';button.id='controls-open';button.hidden=true;
 button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','controls-guide');
 button.innerHTML='<svg viewBox="0 0 36 25" aria-hidden="true"><path d="M3 3 H33 Q35 3 35 5 V20 Q35 23 32 23 H3 Q1 23 1 20 V5 Q1 3 3 3Z" fill="#ffdf67" stroke="currentColor" stroke-width="2.3"/><g fill="currentColor"><path d="M6 7h4v3H6zm6 0h4v3h-4zm6 0h4v3h-4zm6 0h4v3h-4zm-18 5h4v3H6zm6 0h4v3h-4zm6 0h4v3h-4zm6 0h4v3h-4zm-12 5h12v2H12z"/></g></svg><span>Controls</span>';
 $('controls-desktop').prepend(button);

 const root=document.createElement('div');
 root.id='controls-guide';root.hidden=true;
 root.innerHTML='<section id="cg-panel" role="dialog" aria-modal="true" aria-labelledby="cg-title" tabindex="-1">'+
 '<header class="cg-head"><h2 id="cg-title">Controls</h2>'+
 '<div class="cg-legend"><span><i class="move"></i>Movement</span><span><i class="combat"></i>Combat</span><span><i class="menu"></i>Menus &amp; screen</span></div>'+
 '<div class="cg-head-actions"><button type="button" id="cg-close" aria-label="Close controls">Close <span aria-hidden="true">×</span></button><button type="button" id="cg-fs" class="fs-button" aria-label="Full screen" title="Full screen" aria-pressed="false"><span class="fs-face" aria-hidden="true"><svg class="fs-enter" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg><svg class="fs-exit" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h5V3M21 8h-5V3M16 21v-5h5M8 21v-5H3"/></svg></span></button></div></header>'+
 svg+
 '<div class="cg-lower">'+
 '<div class="cg-mouse-area">'+mouse+'<div class="cg-mouse-list"><h3>Mouse</h3><p><b>Left click</b> Fire</p><p><b>Right click</b> Aim</p><p><b>Wheel</b> Swap weapon</p><p><b>Move mouse</b> Look around</p></div></div>'+
 '<div class="cg-arrow-area">'+arrows+'<p>Arrow keys<br>also move</p></div>'+
 '<div class="cg-notes"><p><b>Swap weapon:</b> Q or the mouse wheel cycles guns. Keys 1–4 pick a gun. The ammo counter shows your current weapon.</p><p><b>Sprint:</b> hold either Shift while moving forward. You can’t sprint while aiming.</p><p><b>Pause:</b> Esc or P pauses. Press either again to resume.</p><p><b>* Play again:</b> after losing, press Enter or R.</p><p><b>Sound:</b> use the Sound button on the menu.</p></div>'+
 '</div><footer class="cg-foot" id="cg-status" aria-live="polite"></footer></section>';
 root.append(root.querySelector('#cg-fs'));
 document.body.append(root);

 const panel=$('cg-panel'),status=$('cg-status'),fs=$('cg-fs');
 let open=false,pinned=false,timer=0,suppressed=false,forwarding=false;
 let mx=-1,my=-1,inertEls=[];

 function contains(el,x,y){
  const r=el.getBoundingClientRect();
  return r.width>0&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
 }
 function syncFs(){
  const on=!!(document.fullscreenElement||document.webkitFullscreenElement);
  fs.title=on?'Exit full screen':'Full screen';fs.setAttribute('aria-label',fs.title);fs.setAttribute('aria-pressed',String(on));
  fs.hidden=$('fs-menu').hidden;
 }
 function setPinned(){
  pinned=true;clearTimeout(timer);timer=0;
  root.dataset.state='pinned';
  status.textContent='Pinned open. Click outside or press Esc to close it.';
  if(!panel.contains(document.activeElement))panel.focus({preventScroll:true});
 }
 function show(pin=false){
  if(open){if(pin)setPinned();return;}
  if(!['ready','paused'].includes(getMode()))return;
  open=true;pinned=false;
  onOpen();
  root.hidden=false;root.dataset.state='hover';
  status.textContent='Click this panel to keep it open. Press a key to see it here. Esc closes.';
  button.setAttribute('aria-expanded','true');
  syncFs();
  inertEls=[...document.body.children].filter(el=>el!==root&&el.tagName!=='SCRIPT'&&el.id!=='fs-note'&&!el.inert);
  for(const el of inertEls)el.inert=true;
  if(pin)setPinned();
 }
 function close(){
  if(!open)return;
  const hadFocus=root.contains(document.activeElement);
  open=false;pinned=false;clearTimeout(timer);timer=0;
  root.hidden=true;delete root.dataset.state;
  root.querySelectorAll('.cg-down').forEach(el=>el.classList.remove('cg-down'));
  for(const el of inertEls)el.inert=false;
  inertEls=[];
  button.setAttribute('aria-expanded','false');
  suppressed=contains(button,mx,my);
  if(hadFocus&&!button.hidden)button.focus({preventScroll:true});
 }
 function scheduleClose(){
  if(!open||pinned||timer)return;
  timer=setTimeout(()=>{timer=0;if(open&&!pinned)close();},220);
 }
 function visual(code,down){
  if(!code)return;
  for(const el of root.querySelectorAll('[data-code]')){
   if(el.dataset.code===code)el.classList.toggle('cg-down',down);
  }
 }

 button.addEventListener('mouseenter',e=>{
  mx=e.clientX;my=e.clientY;
  if(!suppressed&&!open)show(false);
 });
 addEventListener('mousemove',e=>{
  mx=e.clientX;my=e.clientY;
  if(suppressed&&!contains(button,mx,my)){
   suppressed=false;
  }
  if(!open||pinned)return;
  if(contains(panel,mx,my)||contains(button,mx,my)){
   clearTimeout(timer);timer=0;
  }else scheduleClose();
 },true);
 document.addEventListener('mouseout',e=>{if(!e.relatedTarget&&open&&!pinned)scheduleClose();});

 addEventListener('keydown',e=>{
  const plain=!e.ctrlKey&&!e.metaKey&&!e.altKey;
  if(!open){
   if(e.code==='KeyH'&&plain&&['ready','paused','playing'].includes(getMode())){
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat){
     if(getMode()==='playing')pause();
     show(true);
    }
   }
   return;
  }
  if(e.code==='KeyF'&&plain){visual(e.code,true);return;}
  e.stopImmediatePropagation();
  if(e.code==='Escape'||(e.code==='KeyH'&&plain)){
   e.preventDefault();
   if(!e.repeat)close();
   return;
  }
  if(e.code==='Tab'){
   e.preventDefault();
   const items=[...panel.querySelectorAll('button')].filter(el=>!el.hidden);
   const i=items.indexOf(document.activeElement);
   const next=e.shiftKey?(i<=0?items.length-1:i-1):(i+1)%items.length;
   items[next]?.focus({preventScroll:true});
   return;
  }
  visual(e.code,true);
  const active=document.activeElement;
  if((e.code==='Enter'||e.code==='Space')&&panel.contains(active)&&active.tagName==='BUTTON')return;
  if(plain)e.preventDefault();
 },true);
 addEventListener('keyup',e=>{if(open)visual(e.code,false);},true);

 addEventListener('click',e=>{
  if(forwarding)return;
  const t=e.target instanceof Element?e.target:null;
  if(!open){
   if(t&&button.contains(t)){
    e.preventDefault();e.stopImmediatePropagation();
    show(true);
   }
   return;
  }
  e.preventDefault();e.stopImmediatePropagation();
  if(t?.closest('#cg-close')){close();return;}
  if(t?.closest('#cg-fs')){
   forwarding=true;
   const saved=inertEls;
   try{
    for(const el of saved)el.inert=false;
    $('fs-menu').click();
   }finally{
    if(open)for(const el of saved)el.inert=true;
    forwarding=false;
    fs.focus({preventScroll:true});
    setTimeout(syncFs,80);
   }
   return;
  }
  if(t&&panel.contains(t)){setPinned();return;}
  if(!pinned&&contains(button,e.clientX,e.clientY)){setPinned();return;}
  close();
 },true);

 for(const type of ['pointerdown','mousedown','pointerup','mouseup','auxclick','dblclick','contextmenu','wheel']){
  addEventListener(type,e=>{
   if(!open||forwarding)return;
   e.stopImmediatePropagation();
   if(type==='contextmenu'){
    e.preventDefault();
    if(e.target===root)close();
   }
  },{capture:true,passive:false});
 }
 for(const type of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(type,()=>{if(open)setTimeout(syncFs,0);});
 addEventListener('blur',()=>root.querySelectorAll('.cg-down').forEach(el=>el.classList.remove('cg-down')));

 return {
  isOpen:()=>open,
  close,
  sync(mode=getMode()){
   button.hidden=!(mode==='ready'||mode==='paused');
   button.setAttribute('data-menu',mode==='paused'?'pause':'title');
   if(open&&mode!=='ready'&&mode!=='paused')close();
  }
 };
}
