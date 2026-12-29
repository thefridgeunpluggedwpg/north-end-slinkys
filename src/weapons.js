import * as THREE from 'three';

export const GUNS = [
 {name:'Pistol',label:'Pistol',mag:12,interval:.23,damage:55,pellets:1,spread:.008,auto:false,reload:1.15,kick:.045},
 {name:'Smg',label:'SMG',mag:32,interval:.085,damage:30,pellets:1,spread:.018,auto:true,reload:1.45,kick:.025},
 {name:'Shotgun',label:'Shotgun',mag:6,interval:.75,damage:24,pellets:8,spread:.075,auto:false,reload:1.65,kick:.10},
 {name:'Rifle',label:'Rifle',mag:30,interval:.11,damage:48,pellets:1,spread:.011,auto:true,reload:1.55,kick:.035},
];

export function createWeapons(gltf) {
 const scene=new THREE.Scene();
 const camera=new THREE.PerspectiveCamera(54,1,.01,10);
 scene.add(new THREE.HemisphereLight(0xfff4df,0x75685e,2.6));
 const light=new THREE.DirectionalLight(0xffffff,2.2);light.position.set(-1,3,2);scene.add(light);
 const holder=new THREE.Group();holder.rotation.y=Math.PI;scene.add(holder);
 const parts=new Map(),ammo=GUNS.map(g=>g.mag);
 const initialReserve=[60,96,18,90],reserve=initialReserve.slice();
 for(const name of ['Hands',...GUNS.map(g=>g.name)]){
  const root=gltf.scene.getObjectByName(name);
  holder.add(root);
  const mixer=new THREE.AnimationMixer(root),actions={};
  for(const c of gltf.animations){
   if(!c.name.startsWith(name+'__'))continue;
   const move=c.name.split('__')[1];
   actions[move]=mixer.clipAction(c);
  }
  root.traverse(o=>{
   if(o.isMesh){
    o.frustumCulled=false;
    const ms=Array.isArray(o.material)?o.material:[o.material];
    for(const m of ms)if(m.map){m.map.magFilter=THREE.NearestFilter;m.map.minFilter=THREE.NearestFilter;m.map.generateMipmaps=false;m.map.needsUpdate=true;}
   }
  });
  parts.set(name,{root,mixer,actions,current:null});
 }
 const flashTex=(()=>{
  const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');
  const gr=g.createRadialGradient(32,32,0,32,32,32);gr.addColorStop(0,'rgba(255,255,230,1)');gr.addColorStop(.25,'rgba(255,210,100,.9)');gr.addColorStop(1,'rgba(255,130,20,0)');
  g.fillStyle=gr;g.fillRect(0,0,64,64);
  g.fillStyle='#fff1b0';g.beginPath();
  for(let i=0;i<12;i++){const a=i*Math.PI/6,r=i%2?7:30;g.lineTo(32+Math.cos(a)*r,32+Math.sin(a)*r);}g.closePath();g.fill();
  return new THREE.CanvasTexture(c);
 })();
 const flash=new THREE.Sprite(new THREE.SpriteMaterial({map:flashTex,blending:THREE.AdditiveBlending,depthTest:false,transparent:true}));
 flash.visible=false;scene.add(flash);
 let index=0,state='idle',timer=0,cooldown=0,aim=0,flashTime=0,recoil=0,currentMove='',ready=false;
 const muzzle=new THREE.Vector3();

 function play(move,{restart=false,speed=1}={}){
  const g=GUNS[index].name,clip=g+move;
  if(currentMove===clip&&!restart)return;
  currentMove=clip;
  for(const key of ['Hands',g]){
   const p=parts.get(key);
   const a=p.actions[clip];
   if(!a)continue;
   const loop=['Idle','Walk','Run','Aim'].includes(move);
   a.reset();a.enabled=true;a.setEffectiveWeight(1);a.setEffectiveTimeScale(speed);
   a.setLoop(loop&&move!=='Aim'?THREE.LoopRepeat:THREE.LoopOnce,loop&&move!=='Aim'?Infinity:1);
   a.clampWhenFinished=true;
   if(p.current&&p.current!==a)p.current.stop();
   a.play();
   if(move==='Fire')a.time=.035;
   p.current=a;
  }
 }
 function select(i,initial=false){
  for(const p of parts.values()){p.mixer.stopAllAction();p.current=null;}
  index=(i+GUNS.length)%GUNS.length;
  for(const [k,p] of parts)p.root.visible=k==='Hands'||k===GUNS[index].name;
  currentMove='';aim=0;flashTime=0;ready=false;
  state='draw';timer=.42;cooldown=Math.max(cooldown,.28);
  if(initial){finishDraw();}
  else play('Draw',{restart:true,speed:1.9});
  for(const p of parts.values())if(p.root.visible)p.mixer.update(0);
 }
 function finishDraw(){state='idle';timer=0;play('Idle');}
 function reload(){
  const g=GUNS[index];
  if(state==='reload'||state==='draw'||ammo[index]>=g.mag||reserve[index]<=0)return false;
  state='reload';timer=g.reload;
  const a=parts.get('Hands').actions[g.name+'Reload'];
  play('Reload',{restart:true,speed:a?a.getClip().duration/g.reload:1});
  return true;
 }
 function fire(wantAim){
  const g=GUNS[index];
  if(state!=='idle'&&state!=='fire')return false;
  if(cooldown>0)return false;
  if(ammo[index]<=0){reload();return false;}
  ammo[index]--;cooldown=g.interval;
  state='fire';
  const a=parts.get('Hands').actions[g.name+'Fire'];
  const dur=a?a.getClip().duration:.5;
  const speed=Math.max(1,dur/Math.max(.18,g.interval*1.6));
  timer=Math.min(.28,Math.max(g.interval, (dur-.035)/speed));
  play('Fire',{restart:true,speed});
  flashTime=.065;recoil=1;
  return true;
 }
 function update(dt,{wantAim=false,moving=false,sprint=false,swayX=0,time=0}={}){
  cooldown-=dt;
  if(state==='draw'||state==='reload'||state==='fire'){
   timer-=dt;
   if(timer<=0){
     if(state==='reload'){
      const take=Math.min(GUNS[index].mag-ammo[index],reserve[index]);
      ammo[index]+=take;reserve[index]-=take;
     }
    state='idle';currentMove='';
   }
  }
  const canAim=state!=='reload'&&state!=='draw';
  const aiming=wantAim&&canAim;
  aim+=((aiming?1:0)-aim)*(1-Math.exp(-16*dt));
  if(state==='idle'){
   if(aiming)play('Aim');
   else if(sprint&&moving)play('Run');
   else if(moving)play('Walk');
   else play('Idle');
  }
  for(const p of parts.values()){
   if(!p.root.visible)continue;
   p.mixer.update(dt);
   if(state==='idle'&&aiming&&p.current&&p.current.time>.45){
    // Aim clips lower the gun again near their end; hold the aimed pose.
    p.current.time=.45;p.current.paused=true;
   }
  }
  // When aiming and firing, offset the hip-fire animation toward the centre.
  const g=GUNS[index];
  const firingAim=state==='fire'&&aiming;
  holder.position.set(firingAim?-.0:0,0,0);
  recoil*=Math.exp(-18*dt);
  holder.rotation.set(-recoil*g.kick,Math.PI,Math.sin(time*.8)*.0015);
  const portrait=innerHeight>innerWidth;
  holder.scale.setScalar(1);
  // Narrow portrait views need the weapon nearer the centre of the screen.
  const shift=portrait?-.065*(1-aim):0;
  holder.position.x=shift+Math.max(-.018,Math.min(.018,swayX))*.15;
  camera.aspect=innerWidth/innerHeight;
  if(portrait){
   // Keep a usable horizontal field of view on tall phones.
   camera.aspect=innerWidth/innerHeight;
   camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(THREE.MathUtils.degToRad(42)/2)/camera.aspect));
   camera.fov=Math.min(100,Math.max(62,camera.fov));
  }else camera.fov=54;
  camera.updateProjectionMatrix();
  flashTime-=dt;
  scene.updateMatrixWorld(true);
  const gun=parts.get(g.name).root;
  const nose=gun.getObjectByName('Nose')||gun.getObjectByName('Flash');
  if(nose)nose.getWorldPosition(muzzle);else muzzle.set(.15,-.1,-.6);
  if(firingAim){
   // Pull the weapon in toward the sight line during aimed shots.
   holder.position.x-=muzzle.x*aim*.8;
   holder.position.y+=(-.075-muzzle.y)*aim*.35;
   scene.updateMatrixWorld(true);
   if(nose)nose.getWorldPosition(muzzle);
  }
  flash.position.copy(muzzle);flash.visible=flashTime>0;
  flash.material.rotation=Math.random()*Math.PI;
  flash.scale.setScalar((g.name==='Shotgun'?.22:.14)*( .8+Math.random()*.4));
 }
 select(0,true);update(0);
 return {
  scene,camera,ammo,reserve,muzzle,parts,select,reload,fire,update,
  canCollectAmmo(){return GUNS.some((g,i)=>reserve[i]<initialReserve[i]*2);},
  addAmmo(){GUNS.forEach((g,i)=>{reserve[i]=Math.min(initialReserve[i]*2,reserve[i]+Math.ceil(initialReserve[i]*.6));});},
  get reloadProgress(){return state==='reload'?Math.max(0,Math.min(1,1-timer/GUNS[index].reload)):1;},
  get index(){return index;},get gun(){return GUNS[index];},get state(){return state;},get aim(){return aim;},get move(){return currentMove;},
  canFire(){return (state==='idle'||state==='fire')&&cooldown<=0;},
  reset(){GUNS.forEach((g,i)=>{ammo[i]=g.mag;reserve[i]=initialReserve[i];});cooldown=0;select(0,true);}
 };
}
