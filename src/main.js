import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { canvas,renderer,scene,camera,sun,colliders,low,polish,isTouch,params,LAYOUT } from './world.js';
import { createWalk } from './walk.js';
import { createWeapons,GUNS } from './weapons.js';
import { createSlinkys } from './slinkys.js';
import { createFullscreen } from './fullscreen.js';
import { createControlsGuide } from './controls-guide.js';
import { createAudio } from './audio.js';
import { createZombies } from './zombies.js';
import { createEnemies } from './enemies.js';
import { createEnemyMarkers } from './enemy-markers.js';
import { createThreatIndicators } from './threat-indicators.js';
import { createPlayer,syncPlayerCamera,movePlayer } from './player.js';
import { createProps } from './props.js';
import { floors, mansion, skyFx, boundary } from './world.js';
import { radialSprite } from './textures.js';

const $=id=>document.getElementById(id);
const clamp=THREE.MathUtils.clamp;
const walk=createWalk(colliders,floors,{x:LAYOUT.boundX,z:LAYOUT.boundZ});
const player=createPlayer();
let zombies=null,props=null;
const game={mode:'loading',wave:0,score:0,kills:0,remaining:0,spawnTimer:0,breakTimer:0,time:0,stop:0,shots:0,hits:0};
const enemies=[];
let weapons,slinkys,navTimer=0,shadowDirty=true,lastShadow=new THREE.Vector3(999,0,999);
let damageFlash=0,hitMarker=0,lastHitKill=false,recoil=0,bannerTime=0;
const keys=new Set();
const input={fire:false,aim:false,tap:false,mx:0,my:0,jump:false};
document.body.classList.toggle('touch',isTouch);

// Recorded sound effects.
const sfx=createAudio();
let muted=false,reloadAudio=null,pumpAudio=null,stepDistance=0,enemySoundClock=1;
const reloadCues={
 Pistol:[[.12,'reloadA1'],[.62,'reloadA2'],[.80,'reloadA3']],
 Smg:[[.25,'reloadB1'],[.59,'reloadB2'],[.79,'reloadB3']],
 Rifle:[[.20,'reloadB1'],[.65,'reloadB2'],[.82,'reloadB3']],
 Shotgun:[[.27,'reloadA1'],[.44,'reloadA2'],[.61,'reloadA1'],[.84,'pump']]
};
function unlockAudio(){sfx.unlock();}
function sound(name,enemy=null){
 if(name==='reload'){
  sfx.stopWhere(v=>v.group==='reload'||v.group==='pump');
  pumpAudio=null;
  reloadAudio={weapon:weapons.index,name:weapons.gun.name,next:0};
  return;
 }
 if(name==='swipe'&&enemy){
  return sfx.play(enemy.type==='zombie'?'zombieAttack':'slinky',enemy,{group:'enemyAttack'});
 }
 const v=sfx.play(name,enemy);
 if(name==='Shotgun'&&weapons.ammo[weapons.index]>0)pumpAudio={time:game.time+.32,weapon:weapons.index};
 return v;
}
function updateAudio(dt,beforeX,beforeZ){
 setCamera();
 sfx.update(camera);
 if(reloadAudio){
  if(weapons.index!==reloadAudio.weapon){
   sfx.stopWhere(v=>v.group==='reload');reloadAudio=null;
  }else{
   const cues=reloadCues[reloadAudio.name];
   const progress=weapons.state==='reload'?weapons.reloadProgress:1;
   while(reloadAudio.next<cues.length&&progress>=cues[reloadAudio.next][0]){
    const cue=cues[reloadAudio.next++];
    sfx.play(cue[1],null,{gain:.8,group:'reload'});
   }
   if(reloadAudio.next>=cues.length||weapons.state!=='reload')reloadAudio=null;
  }
 }
 if(pumpAudio){
  if(weapons.index!==pumpAudio.weapon||weapons.state==='reload')pumpAudio=null;
  else if(game.time>=pumpAudio.time){sfx.play('pump',null,{group:'pump'});pumpAudio=null;}
 }
 const moved=Math.hypot(player.x-beforeX,player.z-beforeZ);
 if(player.y<=walk.ground(player.x,player.z)+.08){
  stepDistance+=moved;
  const sprint=moved/Math.max(dt,.001)>5.5;
  if(stepDistance>=(sprint?2.25:1.75)){stepDistance=0;sfx.play('step');}
 }
 enemySoundClock-=dt;
 if(enemySoundClock<=0){
  enemySoundClock=1.1+Math.random()*1.8;
  const near=enemies.filter(e=>e.dead<=0&&Math.hypot(e.x-player.x,e.z-player.z)<32);
  if(near.length){
   near.sort((a,b)=>Math.hypot(a.x-player.x,a.z-player.z)-Math.hypot(b.x-player.x,b.z-player.z));
   const e=near[Math.floor(Math.random()*Math.min(4,near.length))];
   sfx.play(e.type==='zombie'?'zombieGroan':'slinky',e,{group:'ambientEnemy'});
  }
 }
}

// Effects are batched.
const ptex=radialSprite('rgba(255,255,255,1)','rgba(255,255,255,0)');
const PMAX=160;
const puffGeo=new THREE.PlaneGeometry(1,1);
const puffAlpha=new THREE.InstancedBufferAttribute(new Float32Array(PMAX),1);
puffGeo.setAttribute('puffAlpha',puffAlpha);
const puffMat=new THREE.MeshBasicMaterial({map:ptex,transparent:true,depthWrite:false,side:THREE.DoubleSide});
puffMat.onBeforeCompile=sh=>{
 sh.vertexShader='attribute float puffAlpha; varying float vPuffAlpha;\n'+sh.vertexShader;
 sh.vertexShader=sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvPuffAlpha=puffAlpha;');
 sh.fragmentShader='varying float vPuffAlpha;\n'+sh.fragmentShader;
 sh.fragmentShader=sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=vPuffAlpha;');
};
const puffs=new THREE.InstancedMesh(puffGeo,puffMat,PMAX);
puffs.count=0;puffs.frustumCulled=false;puffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
const dummy=new THREE.Object3D(),particles=[];
puffs.setColorAt(0,new THREE.Color(1,1,1));scene.add(puffs);
function burst(p,count=5,color=0xf3e6c8,size=.25){
 for(let i=0;i<count;i++){
  if(particles.length>=PMAX)particles.shift();
  particles.push({x:p.x,y:p.y,z:p.z,vx:(Math.random()-.5)*2.2,vy:.4+Math.random()*1.5,vz:(Math.random()-.5)*2.2,
   life:0,max:.3+Math.random()*.3,size:size*(.7+Math.random()*.6),color});
 }
}
const TMAX=40,tracers=[];
const tracerPos=new Float32Array(TMAX*6);
const tracerGeo=new THREE.BufferGeometry();
tracerGeo.setAttribute('position',new THREE.BufferAttribute(tracerPos,3).setUsage(THREE.DynamicDrawUsage));
tracerGeo.setDrawRange(0,0);
const lines=new THREE.LineSegments(tracerGeo,new THREE.LineBasicMaterial({color:0xffe7a0,transparent:true,opacity:.9,depthWrite:false}));
lines.frustumCulled=false;scene.add(lines);
const tmpColor=new THREE.Color();
function updateEffects(dt){
 for(let i=particles.length-1;i>=0;i--){const p=particles[i];p.life+=dt;if(p.life>=p.max)particles.splice(i,1);}
 puffs.count=particles.length;
 for(let i=0;i<particles.length;i++){
  const p=particles[i],t=p.life/p.max;
  p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
  dummy.position.set(p.x,p.y,p.z);dummy.quaternion.copy(camera.quaternion);
  dummy.scale.setScalar(p.size*(1+t*1.8));dummy.updateMatrix();puffs.setMatrixAt(i,dummy.matrix);
  puffs.setColorAt(i,tmpColor.setHex(p.color));puffAlpha.setX(i,(1-t)*.85);
 }
 puffs.instanceMatrix.needsUpdate=true;puffAlpha.needsUpdate=true;
 if(puffs.instanceColor)puffs.instanceColor.needsUpdate=true;
 for(let i=tracers.length-1;i>=0;i--){tracers[i].life-=dt;if(tracers[i].life<=0)tracers.splice(i,1);}
 for(let i=0;i<tracers.length;i++){tracers[i].a.toArray(tracerPos,i*6);tracers[i].b.toArray(tracerPos,i*6+3);}
 tracerGeo.setDrawRange(0,tracers.length*2);tracerGeo.attributes.position.needsUpdate=true;
}

function setCamera(){syncPlayerCamera(player,camera,recoil);}
const enemySystem=createEnemies({enemies,player,game,walk,mansion,camera,setCamera,
 sound:(n,e)=>sound(n,e),die:()=>die(),burst:(...a)=>burst(...a),
 hasZombies:()=>!!zombies,onHurt:()=>{damageFlash=1;}});
const spawn=enemySystem.spawn,enemyHit=enemySystem.enemyHit,updateEnemies=enemySystem.update;
const enemyMarkers=createEnemyMarkers({enemies,player,game,camera});
const threatIndicators=createThreatIndicators({enemies,player,game,camera});
function clearInput(){
 keys.clear();input.fire=false;input.aim=false;input.tap=false;input.mx=0;input.my=0;input.jump=false;
 stickId=null;lookIds.clear();fireIds.clear();
 if($('stick-cap'))$('stick-cap').style.transform='';
 document.querySelectorAll('.held,.pressed').forEach(e=>e.classList.remove('held','pressed'));
 if(isTouch){$('stick').classList.remove('active','sprinting');$('aim').setAttribute('aria-pressed','false');for(const p of touchPointers.values())p.clear();touchHud();}
}
let fullscreen=null,controlsGuide=null;
function lock(){
 if(controlsGuide?.isOpen())return;
 if(isTouch||params.get('test')==='1')return;
 try{
  const p=canvas.requestPointerLock?.();
  if(p&&p.catch)p.catch(()=>{});
 }catch{}
}
function overlay(mode){
 const o=$('overlay');
 if(mode==='playing'){o.hidden=true;return;}
 o.hidden=false;
 const text={
  ready:['NORTH END','SLINKYS','Slinkys and zombies are loose in the neighbourhood. Grab health and ammo, and survive the waves.','Play'],
  paused:['TAKE A','BREATHER','The Slinkys will wait. Probably.','Resume'],
  dead:['ALL FOLDED','UP','You knocked out '+game.kills+' enemies and reached wave '+game.wave+'. Score: '+game.score+'.','Play again']
 }[mode];
 $('title-a').textContent=text[0];$('title-b').textContent=text[1];$('message').textContent=text[2];$('play').textContent=text[3];
 $('controls-desktop').hidden=isTouch;$('controls-phone').hidden=!isTouch;
 if(isTouch)$('phone-look').hidden=mode!=='paused';
 fullscreen?.sync();
 controlsGuide?.sync(mode);
}
function start(fresh=false){
 if(controlsGuide?.isOpen())return;
 if(!weapons)return;
 unlockAudio();clearInput();
 if(fresh||game.mode==='ready'||game.mode==='dead'){
  Object.assign(player,{x:0,y:0,z:-87,vy:0,yaw:Math.PI*.25,pitch:0,health:100});
  Object.assign(game,{wave:0,score:0,kills:0,remaining:0,spawnTimer:0,breakTimer:1.1,time:0,stop:0,shots:0,hits:0});
  sfx.clear();reloadAudio=null;pumpAudio=null;stepDistance=0;enemySoundClock=.8;
  enemySystem.reset();particles.length=0;tracers.length=0;weapons.reset();if(props)props.reset();damageFlash=0;hitMarker=0;recoil=0;
  walk.update(player.x,player.z);banner('GET READY',1.1);
 }
 game.mode='playing';overlay('playing');lock();hud();
}
function pause(){
 if(game.mode!=='playing')return;
 game.mode='paused';sfx.pause();enemyMarkers.update(0,true);threatIndicators.update(true);clearInput();overlay('paused');
 if(document.pointerLockElement)document.exitPointerLock();
}
function die(){
 if(game.mode!=='playing')return;
 player.health=0;game.mode='dead';enemyMarkers.update(0,true);threatIndicators.update(true);clearInput();reloadAudio=null;pumpAudio=null;sfx.stopWhere(v=>['reload','pump'].includes(v.group));sound('death');overlay('dead');
 if(document.pointerLockElement)document.exitPointerLock();
}
function banner(text,time=1.8){$('banner').textContent=text;bannerTime=time;$('banner').hidden=false;}
function nextWave(){
 game.wave++;
 game.remaining=3+game.wave*2;
 game.spawnTimer=.2;
 if(game.wave>1)player.health=Math.min(100,player.health+25);
 banner('WAVE '+game.wave);sound('wave');
}
function sightPoint(){
 const ndc=weapons.muzzle.clone().project(weapons.camera);
 // Convert viewmodel muzzle to the world camera so the tracer starts at the barrel on screen.
 const p=new THREE.Vector3(ndc.x,ndc.y,.5).unproject(camera);
 const dir=p.sub(camera.position).normalize();
 return camera.position.clone().addScaledVector(dir,.65);
}
let lastShot=null;
function shoot(){
 const g=weapons.gun;
 if(!weapons.canFire())return;
 if(weapons.ammo[weapons.index]<=0){if(sfx.throttle('dry',.3))sound('dry');reload();return;}
 if(!weapons.fire(input.aim))return;
 setCamera();weapons.update(0,{wantAim:input.aim,time:game.time});
 const origin=camera.position.clone(),base=new THREE.Vector3();
 camera.getWorldDirection(base);
 const startPoint=sightPoint();
 let hitAny=false,killed=false,hitSoundTarget=null;
 game.shots++;
 const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
 const up=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
 for(let i=0;i<g.pellets;i++){
  const d=base.clone();
  const spread=g.pellets>1?g.spread:(weapons.aim>.5?0:g.spread);
  if(g.pellets>1||i>0||weapons.aim<=.5){
   // The first centre pellet always follows the crosshair; other pellets spread.
   if(i>0){
    const a=Math.random()*Math.PI*2,r=Math.sqrt(Math.random())*spread;
    d.addScaledVector(right,Math.cos(a)*r).addScaledVector(up,Math.sin(a)*r).normalize();
   }
  }
  const wall=walk.ray(origin,d,140);
  let target=null,best=wall;
  for(const e of enemies){const t=enemyHit(origin,d,e);if(t<best){best=t;target=e;}}
  const end=origin.clone().addScaledVector(d,best);
  if(target){
   hitAny=true;hitSoundTarget=target;target.hp-=g.damage;target.hit=1;if(target.type==='zombie'&&!(target.hitReact>0))target.hitReact=.4;
   if(!target.ghost)walk.move(target,d.x*(g.pellets>1?.05:.12),d.z*(g.pellets>1?.05:.12),.3);
   boundary.constrainWalker(target,.3,0);
   burst(end,2,0xf4e9c8,.18);
   if(target.hp<=0){target.dead=.001;killed=true;game.kills++;game.score+=target.type==='zombie'?150:100;sfx.play(target.type==='zombie'?'zombieDeath':'slinky',target,{group:target.type==='zombie'?'zombieDeath':'slinky'});}
  }else if(best<140)burst(end,g.pellets>1?1:3,0xd9cbb2,.16);
  if(tracers.length>=TMAX)tracers.shift();
  tracers.push({a:startPoint.clone(),b:end,life:.065});
  if(i===0)lastShot={origin:origin.toArray(),direction:d.toArray(),end:end.toArray(),distance:best,hit:!!target};
 }
 sound(g.name);recoil=Math.min(.07,recoil+g.kick*.3);
 if(hitAny){game.hits++;hitMarker=.14;lastHitKill=killed;if(!killed&&sfx.throttle('hit',.055)){
   const hitTarget=hitSoundTarget;
   if(hitTarget){sfx.play('hit',hitTarget);if(hitTarget.type==='zombie')sfx.play('zombieHit',hitTarget);else if(sfx.throttle('slinkyHit',.25))sfx.play('slinky',hitTarget,{gain:.65});}
  }if(killed)game.stop=.045;}
 if(weapons.ammo[weapons.index]<=0)reload();
}
function reload(){if(weapons&&weapons.reload())sound('reload');}
function swap(i){
 if(!weapons||game.mode!=='playing')return;
 const previous=weapons.index;
 weapons.select(i===undefined?weapons.index+1:i);
 if(previous!==weapons.index){
  sfx.stopWhere(v=>v.group==='reload'||v.group==='pump');
  reloadAudio=null;pumpAudio=null;sound('swap');
 }
}

// Keyboard and mouse.
addEventListener('keydown',e=>{
 if(isTouch&&e.target===sensitivityInput&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.code))return;
 if(e.code==='KeyF'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
  e.preventDefault();
  if(!e.repeat)fullscreen.toggle();
  return;
 }
 if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
 if(e.code==='Escape'||e.code==='KeyP'){
  if(!e.repeat){if(game.mode==='playing')pause();else if(game.mode==='paused')start();}
  return;
 }
 if(game.mode==='dead'&&(e.code==='Enter'||e.code==='KeyR')&&!e.repeat){start(true);return;}
 if(game.mode!=='playing')return;
 keys.add(e.code);
 if(e.repeat)return;
 if(e.code==='KeyR')reload();
 if(e.code==='KeyQ')swap();
 if(/^Digit[1-4]$/.test(e.code))swap(Number(e.code.slice(5))-1);
});
addEventListener('keyup',e=>keys.delete(e.code));
let dragging=false;
canvas.addEventListener('mousedown',e=>{
 if(controlsGuide?.isOpen())return;
 if(isTouch&&e.sourceCapabilities?.firesTouchEvents)return;
 if(game.mode!=='playing')return;
 unlockAudio();
 if(!document.pointerLockElement)lock();
 dragging=true;
 if(e.button===0){input.fire=true;input.tap=true;}
 if(e.button===2)input.aim=true;
});
addEventListener('mousemove',e=>{
 if(game.mode!=='playing')return;
 if(document.pointerLockElement===canvas||(dragging&&!isTouch)){
  if(document.pointerLockElement!==canvas&&isTouch)return;
  look(e.movementX||0,e.movementY||0,.0022);
 }
});
addEventListener('mouseup',e=>{
 if(e.button===0)input.fire=false;
 if(e.button===2)input.aim=false;
 if(e.buttons===0)dragging=false;
});
canvas.addEventListener('contextmenu',e=>e.preventDefault());
addEventListener('wheel',e=>{if(controlsGuide?.isOpen())return;if(game.mode==='playing'&&Math.abs(e.deltaY)>0)swap(weapons.index+(e.deltaY>0?1:-1));},{passive:true});
document.addEventListener('pointerlockchange',()=>{
 if(document.pointerLockElement&&controlsGuide?.isOpen()){document.exitPointerLock();return;}
 if(document.pointerLockElement&&!isTouch&&game.mode!=='playing'){document.exitPointerLock();return;}
 if(!document.pointerLockElement&&!isTouch&&game.mode==='playing'&&params.get('test')!=='1'){
  if(fullscreen?.intentional()){
   dragging=false;
   setTimeout(()=>{
    fullscreen.reconcile();
    if(game.mode==='playing'&&!document.pointerLockElement){
     lock();
     setTimeout(()=>{if(game.mode==='playing'&&!document.pointerLockElement)pause();},400);
    }
   },150);
  }else pause();
 }
});
addEventListener('blur',()=>{clearInput();if(!isTouch&&game.mode==='playing')pause();});
function look(dx,dy,s){
 player.yaw-=dx*s;player.pitch=clamp(player.pitch-dy*s,-1.45,1.45);
}

// Phone-only touch feedback and look settings.
const touchPointers=new Map();
const sensitivityKey='north-end-slinkys-look-sensitivity';
let phoneSensitivity=1;
if(isTouch){
 try{
  const saved=Number(localStorage.getItem(sensitivityKey));
  if(Number.isFinite(saved)&&saved>=40&&saved<=200)phoneSensitivity=saved/100;
 }catch{}
}
const sensitivityInput=$('look-sensitivity');
function showSensitivity(){
 const v=Math.round(phoneSensitivity*100);
 sensitivityInput.value=String(v);
 $('look-sensitivity-value').textContent=v+'%';
 sensitivityInput.setAttribute('aria-valuetext',v+'%');
}
if(isTouch){
 showSensitivity();
 sensitivityInput.addEventListener('input',()=>{
  phoneSensitivity=clamp(Number(sensitivityInput.value)||100,40,200)/100;
  showSensitivity();
  try{localStorage.setItem(sensitivityKey,String(Math.round(phoneSensitivity*100)));}catch{}
 });
}
function haptic(id){
 if(!isTouch||typeof navigator.vibrate!=='function')return;
 try{navigator.vibrate(id==='fire'?14:8);}catch{}
}
const assistDir=new THREE.Vector3();
function touchLookScale(){
 let scale=phoneSensitivity;
 if(!isTouch||!enemies.length)return scale;
 // Light friction only while the centre ray is on a visible zombie.
 setCamera();camera.getWorldDirection(assistDir);
 let target=null,best=140;
 for(const e of enemies){const hit=enemyHit(camera.position,assistDir,e);if(hit<best){best=hit;target=e;}}
 if(target&&target.type==='zombie'&&walk.ray(camera.position,assistDir,best)>=best-.01)scale*=.72;
 return scale;
}
const touchCache={};
function touchHud(){
 if(!isTouch||!weapons)return;
 const aim=String(input.aim);
 if($('aim').getAttribute('aria-pressed')!==aim)$('aim').setAttribute('aria-pressed',aim);
 const aimLabel=input.aim?'Aim on':'Aim';
 if(touchCache.aim!==aimLabel){touchCache.aim=aimLabel;$('aim-label').textContent=aimLabel;}
 if(touchCache.gun!==weapons.gun.name){
  touchCache.gun=weapons.gun.name;
  $('swap-label').textContent=weapons.gun.label;
  $('swap').setAttribute('aria-label','Swap weapon (current: '+weapons.gun.label+')');
  document.querySelectorAll('#swap [data-gun]').forEach(el=>el.toggleAttribute('hidden',el.dataset.gun!==weapons.gun.name));
 }
 const reloading=weapons.state==='reload';
 const progress=reloading?Math.round(weapons.reloadProgress*100):-1;
 if(touchCache.progress!==progress){
  touchCache.progress=progress;
  $('reload').classList.toggle('reloading',reloading);
  $('reload-ring').setAttribute('stroke-dashoffset',String(100-Math.max(0,progress)));
  $('reload-ring').style.visibility=progress>0?'visible':'hidden';
 }
}

// Multi-touch controls.
let stickId=null,stickX=0,stickY=0;
const lookIds=new Map(),fireIds=new Set();
const stick=$('stick');
stick.addEventListener('pointerdown',e=>{
 e.preventDefault();if(stickId!==null)return;
 e.stopPropagation();
 stickId=e.pointerId;stick.setPointerCapture(e.pointerId);stick.classList.add('active');
 const r=stick.getBoundingClientRect();stickX=r.left+r.width/2;stickY=r.top+r.height/2;moveStick(e);
});
function moveStick(e){
 if(e.pointerId!==stickId)return;
 let x=(e.clientX-stickX)/43,y=(e.clientY-stickY)/43;
 const l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}
 input.mx=x;input.my=-y;stick.classList.toggle('sprinting',-y>0&&Math.hypot(x,y)>.97);$('stick-cap').style.transform='translate('+x*36+'px,'+y*36+'px)';
}
stick.addEventListener('pointermove',moveStick);
function endStick(e){if(e.pointerId===stickId){stickId=null;input.mx=0;input.my=0;$('stick-cap').style.transform='';stick.classList.remove('active','sprinting');}}
for(const t of ['pointerup','pointercancel','lostpointercapture'])stick.addEventListener(t,endStick);
function beginLook(e){
 if(game.mode!=='playing')return;
 lookIds.set(e.pointerId,{x:e.clientX,y:e.clientY});
 try{e.currentTarget.setPointerCapture(e.pointerId);}catch{}
}
function moveLook(e){
 const p=lookIds.get(e.pointerId);if(!p)return;
 const dx=e.clientX-p.x,dy=e.clientY-p.y;
 if(dx||dy)look(dx,dy,.0055*touchLookScale());
 p.x=e.clientX;p.y=e.clientY;
}
for(const el of [$('look'),$('fire')]){
 el.addEventListener('pointerdown',e=>{
  if(game.mode!=='playing')return;
  e.preventDefault();e.stopPropagation();beginLook(e);
  if(el.id==='fire'){fireIds.add(e.pointerId);input.fire=true;input.tap=true;el.classList.add('held');haptic('fire');}
 });
 el.addEventListener('pointermove',moveLook);
 const end=e=>{
  lookIds.delete(e.pointerId);
  if(fireIds.delete(e.pointerId)){input.fire=fireIds.size>0;if(!input.fire)$('fire').classList.remove('held');}
 };
 for(const t of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(t,end);
}
function button(id,fn){
 const el=$(id),pointers=new Set();
 touchPointers.set(id,pointers);
 el.addEventListener('pointerdown',e=>{
  e.preventDefault();e.stopPropagation();
  if(game.mode!=='playing')return;
  pointers.add(e.pointerId);el.classList.add('pressed');
  try{el.setPointerCapture(e.pointerId);}catch{}
  haptic(id);fn();touchHud();
 });
 const end=e=>{pointers.delete(e.pointerId);if(!pointers.size)el.classList.remove('pressed');};
 for(const type of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(type,end);
}
button('aim',()=>{input.aim=!input.aim;$('aim').setAttribute('aria-pressed',String(input.aim));});
button('reload',reload);button('swap',()=>swap());button('jump',()=>input.jump=true);
$('touch').addEventListener('contextmenu',e=>e.preventDefault());
$('play').addEventListener('click',()=>start());
$('pause').addEventListener('click',pause);
$('sound').addEventListener('click',()=>{
 muted=!muted;$('sound').textContent=muted?'Sound off':'Sound on';$('sound').setAttribute('aria-pressed',String(!muted));
 sfx.setMuted(muted);
 if(!muted){unlockAudio();if(game.mode!=='playing')sfx.pause();}
});
document.addEventListener('touchmove',e=>{if(isTouch&&!$('phone-look').hidden&&e.target instanceof Element&&e.target.closest('#overlay'))return;e.preventDefault();},{passive:false});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});

function update(dt){
 if(game.mode!=='playing'||controlsGuide?.isOpen())return;
 game.time+=dt;
 enemySystem.reconcile();
 const beforeX=player.x,beforeZ=player.z;
 const {len}=movePlayer({player,keys,input,walk},dt);
 // Ease outward movement near the map edge.
 for(const [axis,before,limit] of [['x',beforeX,124],['z',beforeZ,214]]){
  const delta=player[axis]-before;
  if(Math.sign(delta)===Math.sign(before)&&delta!==0){
   const remaining=limit-.32-Math.abs(before);
   if(remaining<7)player[axis]=before+delta*Math.max(0,remaining/7);
  }
 }
 boundary.constrainWalker(player,.32,dt);
 recoil*=Math.exp(-12*dt);
 damageFlash=Math.max(0,damageFlash-dt*2.8);hitMarker=Math.max(0,hitMarker-dt);
 bannerTime-=dt;if(bannerTime<=0)$('banner').hidden=true;

 if(game.wave===0||(enemySystem.left()===0)){
  game.breakTimer-=dt;
  if(game.breakTimer<=0)nextWave();
 }
 navTimer-=dt;
 if(navTimer<=0){walk.update(player.x,player.z);navTimer=.65;}
 const alive=enemySystem.aliveCount();
 game.spawnTimer-=dt;
 if(game.remaining>0&&game.spawnTimer<=0&&alive<(low?9:14)){
  if(spawn()){game.remaining--;game.spawnTimer=Math.max(.45,1.3-game.wave*.06);}
  else game.spawnTimer=.5;
 }
 if(input.tap||(input.fire&&weapons.gun.auto)){
  const was=weapons.state;
  shoot();
  if(input.tap&&weapons.canFire()===false&&was!=='draw')input.tap=false;
 }
 input.tap=input.tap&&weapons.state==='draw'?true:false;

 updateEnemies(dt);
 for(const e of enemies)if(e)boundary.constrainWalker(e,.3,dt);
 enemySystem.reconcile();
 enemySystem.safety(dt);
 if(enemySystem.left()===0&&game.breakTimer<=0){
  game.breakTimer=2.5;banner('WAVE '+game.wave+' CLEARED',2.2);
 }
 if(props){
  const got=props.update(dt,player,weapons);
  if(got){banner(got,1.2);sound('pickup');}
 }
 const sprintView=(keys.has('ShiftLeft')||keys.has('ShiftRight')||Math.hypot(input.mx,input.my)>.97);
 weapons.update(dt,{wantAim:input.aim,moving:len>.1,sprint:sprintView&&!input.aim&&((keys.has('KeyW')||keys.has('ArrowUp')||input.my>0)),time:game.time});
 updateAudio(dt,beforeX,beforeZ);
}

const cache={};
function set(id,v){if(cache[id]!==v){cache[id]=v;$(id).textContent=v;}}
function hud(){
 if(!weapons)return;
 touchHud();
 set('health',String(Math.max(0,Math.ceil(player.health))));
 set('ammo',String(weapons.ammo[weapons.index]));
 set('mag','/ '+weapons.reserve[weapons.index]);
 set('weapon',weapons.gun.label+(weapons.state==='reload'?' · reloading':''));
 set('wave',String(Math.max(1,game.wave)));set('score',String(game.score));
 const left=enemySystem.left();
 set('left',String(left));
 threatIndicators.update(!!controlsGuide?.isOpen());
 enemyMarkers.update(left,!!controlsGuide?.isOpen());
 $('health-fill').style.transform='scaleX('+Math.max(0,player.health/100)+')';
 $('damage').style.opacity=String(damageFlash*.65);
 $('hitmarker').hidden=hitMarker<=0;$('hitmarker').classList.toggle('kill',lastHitKill);
 $('crosshair').classList.toggle('aiming',weapons.aim>.6);
}
let renders={calls:0,triangles:0};
function render(dt=0){
 setCamera();
 const portrait=innerHeight>innerWidth;
 const base=portrait?82:70;
 camera.fov=base-(weapons?weapons.aim*15:0);
 camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
 if(Math.hypot(player.x-lastShadow.x,player.z-lastShadow.z)>(low?4:2)){
  sun.position.set(player.x-45,30,player.z+22);sun.target.position.set(player.x,0,player.z);
  shadowDirty=true;lastShadow.set(player.x,0,player.z);
 }
 if(shadowDirty){renderer.shadowMap.needsUpdate=true;shadowDirty=false;}
 if(slinkys)slinkys.render(enemies.filter(e=>e.type!=='zombie'));
 if(zombies)zombies.render(enemies,dt);
 if(props)props.render(game.time);
 mansion.update(game.time,camera);
 skyFx.update(dt,camera);
 updateEffects(dt);
 renderer.info.autoReset=false;renderer.info.reset();
 polish.render();
 if(weapons&&game.mode!=='dead'){
  renderer.autoClear=false;renderer.clearDepth();
  renderer.render(weapons.scene,weapons.camera);renderer.autoClear=true;
 }
 renders={calls:renderer.info.render.calls,triangles:renderer.info.render.triangles};
 hud();
}
fullscreen=createFullscreen({
 isTouch,getMode:()=>game.mode,
 resize:()=>{
  renderer.setSize(innerWidth,innerHeight);
  camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
  if(weapons)weapons.update(0,{wantAim:input.aim,time:game.time});
 },
 onTogglePlaying(){input.fire=false;input.tap=false;dragging=false;if(!document.pointerLockElement)lock();},
 onPlayingChange(){if(!document.pointerLockElement)lock();},
 onEscape(){dragging=false;pause();}
});
controlsGuide=createControlsGuide({
 isTouch,getMode:()=>game.mode,pause,
 onOpen(){
  clearInput();dragging=false;
  if(document.pointerLockElement)document.exitPointerLock();
 }
});
function resize(){
 renderer.setSize(innerWidth,innerHeight);
 if(weapons)weapons.update(0,{wantAim:input.aim,time:game.time});
}
addEventListener('resize',resize);
let last=performance.now();
function frame(now){
 const dt=Math.min(.1,Math.max(0,(now-last)/1000));last=now;
 if(weapons)update(dt);
 render(game.mode==='playing'?dt:0);
}

const assetLoader=new GLTFLoader();
const extras=Promise.all([assetLoader.loadAsync('./assets/zombie.glb'),assetLoader.loadAsync('./assets/props.glb')]);
extras.catch(()=>{});
Promise.all([assetLoader.loadAsync('./assets/game.glb'),extras]).then(([gltf,[zombieGltf,propsGltf]])=>{
 weapons=createWeapons(gltf);slinkys=createSlinkys(gltf,scene);
 zombies=createZombies(zombieGltf,scene);
 const T=mansion.group;
 props=createProps({gltf:propsGltf,scene,colliders,walk,estate:mansion,
  transform:(x,z)=>{T.updateMatrixWorld(true);return T.localToWorld(new THREE.Vector3(x,0,z));}});
 for(const c of props.colliderList()){colliders.push(c);walk.addCollider(c);}
 for(const d of props.dumpsters)walk.addCollider({type:'circle',kind:'dumpster',x:d.x,z:d.z,r:0.95,h:1.3});
 props.reset();shadowDirty=true;
 skyFx.applyFog(scene);
 mansion.ready.then(()=>skyFx.applyFog(mansion.group));
 // Resolve a safe starting position.
 if(walk.blocked(player.x,player.z,.32)){
  outer:for(let r=1;r<8;r++)for(let k=0;k<16;k++){
   const x=Math.cos(k*Math.PI/8)*r,z=-87+Math.sin(k*Math.PI/8)*r;
   if(!walk.blocked(x,z,.4)){player.x=x;player.z=z;break outer;}
  }
 }
 game.mode='ready';$('loading').hidden=true;overlay('ready');
 weapons.update(0);render(0);
 sfx.preload();
 window.slinkyGame={game,player,sfx,enemies,weapons,walk,start,pause,update,render,spawn,shoot,die,swap,reload,input,keys,
  scene,camera,renderer,colliders,zombies,props,threatIndicators,get renders(){return renders;},
  step(dt=1/60,n=1,draw=true){for(let i=0;i<n;i++){update(dt);}if(draw)render(dt);else{/* keep effects current */}hud();},
  get lastShot(){return lastShot;}};
 renderer.setAnimationLoop(t=>{if(!window.__manual)frame(t);});
}).catch(err=>{console.error(err);$('loading').textContent='Could not load the game. Refresh to try again.';});
