import * as THREE from 'three';

// Shared enemy simulation. The host supplies callbacks for sound, damage and effects.
export function createEnemies({enemies,player,game,walk,mansion,camera,setCamera,sound,die,burst,hasZombies=()=>false,onHurt=()=>{}}){
 let spawnCount=0;
const frustum=new THREE.Frustum(),proj=new THREE.Matrix4(),sphere=new THREE.Sphere();
function visiblePoint(x,y,z){
 sphere.center.set(x,y,z);sphere.radius=1;
 return frustum.intersectsSphere(sphere);
}
let spawnFailures=0;
function stats(){return game.recovery||(game.recovery={sidesteps:0,ghosts:0,respawns:0,pulls:0,spawnFallbacks:0,restored:0});}
function updateView(){
 setCamera();proj.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(proj);
}
function inBounds(x,z){return Number.isFinite(x)&&Number.isFinite(z)&&Math.abs(x)<=122.7&&Math.abs(z)<=212.7;}
function hiddenPoint(x,z){
 if(!visiblePoint(x,.9,z))return true;
 const o=camera.position,dir=new THREE.Vector3(x-o.x,1.2-o.y,z-o.z),len=dir.length();dir.normalize();
 return walk.ray(o,dir,len)<len-1;
}
// Deterministic fallback: never leave a wave waiting because random attempts failed.
function fallbackPoint(self=null,close=false){
 const rings=close?[5,6,7,8,9,4,3,11,13]:[9,11,13,15,7,5,18,4,3,21];
 let visible=null;
 for(let pass=0;pass<2;pass++){
  for(const r of rings){
   for(let k=0;k<24;k++){
    const a=k*Math.PI/12,x=player.x+Math.cos(a)*r,z=player.z+Math.sin(a)*r;
    if(!inBounds(x,z)||walk.blocked(x,z,.65))continue;
    if(enemies.some(e=>e&&e!==self&&e.dead<=0&&Math.hypot(e.x-x,e.z-z)<1.2))continue;
    if(pass===0&&!walk.reachable(x,z))continue;
    if(hiddenPoint(x,z))return {x,z};
    if(!visible)visible={x,z};
   }
  }
  if(visible)return visible;
 }
 return null;
}
function watch(e){
 const d=Math.hypot(player.x-e.x,player.z-e.z);
 e.watch={bestD:d,bestRoute:walk.route(e.x,e.z),px:player.x,pz:player.z,x:e.x,z:e.z,t:0};
}
function calm(e){
 e.unstick=null;e.stuckTime=0;e.sideTimer=0;e.ghost=false;e.crossed=false;
 if(Number.isFinite(e.x)&&Number.isFinite(e.z))watch(e);
}
function relocate(e,close=false){
 updateView();
 const point=fallbackPoint(e,close);
 if(!point)return false;
 e.x=point.x;e.z=point.z;e.y=walk.ground(point.x,point.z);
 e.attackAnim=0;e.pathTimer=0;e.target=walk.next(e,player);
 calm(e);
 return true;
}
function invalid(e){
 if(!inBounds(e.x,e.z)||!Number.isFinite(e.y))return true;
 return e.y<walk.ground(e.x,e.z)-.75;
}
function beginGhost(e){
 e.unstick='ghost';e.ghost=true;e.ghostTime=0;e.ghostTravel=0;e.crossed=false;
 e.sideTimer=0;stats().ghosts++;
}
function beginSidestep(e){
 walk.update(player.x,player.z);
 const target=walk.next(e,player);
 let dx=player.x-e.x,dz=player.z-e.z;
 // Prefer steering along the obstacle that blocked the current path.
 if(target&&Math.hypot(target.x-e.x,target.z-e.z)>.001){dx=target.x-e.x;dz=target.z-e.z;}
 const base=Math.atan2(dz,dx);
 let best=null,bestScore=-Infinity;
 for(const sign of (Math.random()<.5?[1,-1]:[-1,1])){
  for(const angle of [Math.PI/2,Math.PI*.38,Math.PI*.65,Math.PI*.8]){
   const a=base+sign*angle;
   let free=0;
   for(let q=.4;q<=2.4;q+=.4){
    const x=e.x+Math.cos(a)*q,z=e.z+Math.sin(a)*q;
    const prev=q-.4;
    if(!walk.clear(e.x+Math.cos(a)*prev,e.z+Math.sin(a)*prev,x,z,.3)||walk.blocked(x,z,.3))break;
    free=q;
   }
   const ex=e.x+Math.cos(a)*free,ez=e.z+Math.sin(a)*free;
   const route=walk.route(ex,ez);
   const score=free*2-(Number.isFinite(route)?route*.15:20)-Math.hypot(ex-player.x,ez-player.z)*.1;
   if(score>bestScore){bestScore=score;best={x:Math.cos(a),z:Math.sin(a)};}
  }
 }
 e.unstick='sidestep';e.sideTimer=1.2;e.retryTime=0;e.side=best;e.stuckX=e.x;e.stuckZ=e.z;
 e.target=walk.next(e,player);e.pathTimer=.18;
 stats().sidesteps++;
}
function ghostClear(e,d){
 if(walk.blocked(e.x,e.z,.35))return false;
 const nx=e.x+(d>.001?(player.x-e.x)/d:0)*.6,nz=e.z+(d>.001?(player.z-e.z)/d:0)*.6;
 if(d>1.6&&walk.blocked(nx,nz,.3))return false;
 if(d<=1.6)return true;
 if(!e.crossed&&e.ghostTravel<1.5)return false;
 if(walk.clear(e.x,e.z,player.x,player.z,.4))return true;
 if(!e.crossed)return e.ghostTravel>=1.5;
 // Back on clear ground beyond the barrier: return to normal collision if
 // the regular route continues toward the player from here.
 const n=walk.next(e,player);
 return !!n&&walk.clear(e.x,e.z,n.x,n.z,.3)&&Math.hypot(n.x-e.x,n.z-e.z)>.1&&
   walk.route(e.x,e.z)<=walk.route(e.ghostStartX,e.ghostStartZ)-1.5;
}

function createAt(point){
 const zombie=hasZombies()&&(spawnCount++%2===1);
 const hp=100+Math.min(80,(game.wave-1)*12)+(zombie?25:0);
 const e={type:zombie?'zombie':'slinky',hitReact:0,x:point.x,z:point.z,y:walk.ground(point.x,point.z),hp,heading:0,phase:Math.random()*6.28,moving:0,hit:0,
  dead:0,attack:1,attackAnim:0,pathTimer:0,target:null,speed:Math.min(4.1,2.25+(game.wave-1)*.18+Math.random()*.45)*(zombie?.88:1),puffed:false};
 enemies.push(e);active.add(e);return e;
}
function spawn(){
 setCamera();proj.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(proj);
 let choice=null;
 for(let tries=0;tries<90;tries++){
  const a=Math.random()*Math.PI*2,d=tries<60?15+Math.random()*18:10+Math.random()*30;
  let x=player.x+Math.cos(a)*d,z=player.z+Math.sin(a)*d;
  if(tries<25&&Math.random()<.65){
   const local=mansion.group.worldToLocal(new THREE.Vector3(player.x,0,player.z));
   if(Math.abs(local.x)<28&&local.z> -33&&local.z<24){
    const trees=mansion.forest.trees,t=trees[Math.floor(Math.random()*trees.length)];
    if(t){
     const v=mansion.group.localToWorld(new THREE.Vector3(t.x+Math.cos(a)*2.3,0,t.z+Math.sin(a)*2.3));
     x=v.x;z=v.z;
     const dd=Math.hypot(x-player.x,z-player.z);
     if(dd<9||dd>40)continue;
    }
   }
  }
  if(Math.abs(x)>122||Math.abs(z)>212||walk.blocked(x,z,.65)||!walk.reachable(x,z))continue;
  if(enemies.some(e=>Math.hypot(e.x-x,e.z-z)<1.2))continue;
  let hidden=!visiblePoint(x,.9,z);
  if(!hidden){
   const o=camera.position,dir=new THREE.Vector3(x-o.x,1.2-o.y,z-o.z),len=dir.length();dir.normalize();
   hidden=walk.ray(o,dir,len)<len-1;
  }
  if(!hidden)continue;
  choice={x,z};break;
 }
 if(choice)spawnFailures=0;
 else{
  spawnFailures++;
  if(spawnFailures<6)return null;
  choice=fallbackPoint(null,true);
  if(!choice)return null;
  spawnFailures=0;stats().spawnFallbacks++;
 }
 return createAt(choice);
}

// Ray against an upright capsule-like pair: body and head.
function enemyHit(o,d,e){
 if(e.dead>0)return Infinity;
 let best=Infinity;
 // Vertical cylinder around the bent body.
 const fx=Math.sin(e.heading),fz=Math.cos(e.heading);
 const ex=e.x+fx*.14,ez=e.z+fz*.14,ox=o.x-ex,oz=o.z-ez,r=.43;
 const A=d.x*d.x+d.z*d.z;
 if(A>1e-8){
  const B=2*(ox*d.x+oz*d.z),C=ox*ox+oz*oz-r*r,disc=B*B-4*A*C;
  if(disc>=0){
   const q=Math.sqrt(disc),t0=(-B-q)/(2*A),t1=(-B+q)/(2*A);
   let a=Math.max(0,t0),b=t1;
   const lo=e.y,hi=e.y+(e.type==='zombie'?1.48:1.35);
   if(Math.abs(d.y)<1e-8){if(o.y<lo||o.y>hi)b=-1;}
   else{let y0=(lo-o.y)/d.y,y1=(hi-o.y)/d.y;if(y0>y1)[y0,y1]=[y1,y0];a=Math.max(a,y0);b=Math.min(b,y1);}
   if(a<=b)best=a;
  }
 }
 const hx=e.x+fx*.25-o.x,hy=e.y+(e.type==='zombie'?1.62:1.52)-o.y,hz=e.z+fz*.25-o.z;
 const along=hx*d.x+hy*d.y+hz*d.z;
 const dist2=hx*hx+hy*hy+hz*hz-along*along,hr=.28;
 if(dist2<=hr*hr){const t=along-Math.sqrt(hr*hr-dist2);if(t>=0)best=Math.min(best,t);}
 return best;
}

const active=new Set();
function isAlive(e){return !!e&&!(e.dead>0);}
function reconcile(){
 const seen=new Set();
 for(let i=enemies.length-1;i>=0;i--){
  const e=enemies[i];
  if(!e||seen.has(e)){enemies.splice(i,1);continue;}
  seen.add(e);
  if(isAlive(e)&&e.hp<=0){
   e.dead=.001;game.kills++;
  }
 }
 // A living enemy that disappeared without being killed must spawn again.
 for(const e of active){
  if(!seen.has(e)&&isAlive(e)){
   game.remaining++;stats().restored++;active.delete(e);
  }else if(!isAlive(e))active.delete(e);
 }
 for(const e of enemies)if(isAlive(e))active.add(e);
 if(!Number.isFinite(game.remaining)||game.remaining<0)game.remaining=0;
 game.remaining=Math.floor(game.remaining);
}
function aliveCount(){
 let n=0;const seen=new Set();
 for(const e of enemies)if(isAlive(e)&&!seen.has(e)){seen.add(e);n++;}
 return n;
}
function pending(){return Number.isFinite(game.remaining)?Math.max(0,Math.floor(game.remaining)):0;}
function left(){return aliveCount()+pending();}

let noKillTime=0,lastKills=0,trackedWave=0;
function safety(dt){
 if(game.wave!==trackedWave||game.kills!==lastKills){
  trackedWave=game.wave;lastKills=game.kills;noKillTime=0;return;
 }
 if(game.wave===0||left()===0){noKillTime=0;return;}
 noKillTime+=dt;
 if(noKillTime<45)return;
 noKillTime=0;
 walk.update(player.x,player.z);
 reconcile();
 for(const e of enemies){
  if(!isAlive(e))continue;
  if(Math.hypot(e.x-player.x,e.z-player.z)>3&&relocate(e,true))stats().pulls++;
 }
 if(game.remaining>0){
  // Bring one pending enemy in immediately if spawning had been blocked.
  updateView();
  const point=fallbackPoint(null,true);
  if(point){
   const alive=aliveCount();
   if(alive<9){
    const e=createAt(point);
    if(e){game.remaining--;game.spawnTimer=.5;}
   }
  }
 }
}

function updateEnemies(dt){
 if(game.stop>0){game.stop-=dt;}
 else for(let i=enemies.length-1;i>=0;i--){
  const e=enemies[i];
  if(!e){enemies.splice(i,1);continue;}
  if(e.dead>0){
   e.dead+=dt;
   if(e.dead>(e.type==='zombie'?.8:.35)&&!e.puffed){e.puffed=true;burst(new THREE.Vector3(e.x,e.y+.6,e.z),12,0xeee3c5,.7);burst(new THREE.Vector3(e.x,e.y+.7,e.z),5,0xb7d98b,.4);}
   if(e.dead>(e.type==='zombie'?1.1:.63))enemies.splice(i,1);
   continue;
  }
  e.hit=Math.max(0,e.hit-dt*6);
  if(e.hitReact>0)e.hitReact=Math.max(0,e.hitReact-dt);
  if(invalid(e)){
   if(relocate(e,false))stats().respawns++;
   else{
    e.x=Number.isFinite(e.x)?Math.max(-122,Math.min(122,e.x)):player.x;
    e.z=Number.isFinite(e.z)?Math.max(-212,Math.min(212,e.z)):player.z;
    e.y=walk.ground(e.x,e.z);
    calm(e);
   }
  }
  const dx=player.x-e.x,dz=player.z-e.z,d=Math.hypot(dx,dz);
  e.pathTimer-=dt;
  if(e.pathTimer<=0||!e.target){e.target=walk.next(e,player);e.pathTimer=.18+Math.random()*.12;}
  if(!e.watch)calm(e);

  if(e.ghost){
   e.ghostTime+=dt;
  }else if(d<=1.6){
   if(e.unstick||e.stuckTime>0)calm(e);
  }else{
   const w=e.watch;
   e.stuckTime=(e.stuckTime||0)+dt;
   if(e.unstick==='sidestep')e.retryTime+=dt;
   w.t+=dt;
   if(w.t>=.5){
    w.t=0;
    // Measure only the enemy's own movement, using the same player position.
    w.net=w.net||0;w.netRoute=w.netRoute||0;
    w.net+=Math.hypot(player.x-w.x,player.z-w.z)-d;
    const a=walk.route(w.x,w.z),b=walk.route(e.x,e.z);
    if(Number.isFinite(a)&&Number.isFinite(b))w.netRoute+=a-b;
    else if(!Number.isFinite(a)&&Number.isFinite(b))w.netRoute+=1.5;
    const progressed=w.net>=.75||w.netRoute>=1.5;
    if(e.unstick==='sidestep'){
      w.x=e.x;w.z=e.z;
    }else if(progressed)calm(e);
    else{w.x=e.x;w.z=e.z;}
   }
   if(e.unstick==='sidestep'){
    if(e.retryTime>=3){
      const escaped=Math.hypot(e.x-e.stuckX,e.z-e.stuckZ)>=3.5;
      const route=walk.route(e.x,e.z);
      if(escaped&&Number.isFinite(route)&&route<walk.route(e.stuckX,e.stuckZ)+.01)calm(e);
      else{e.ghostStartX=e.x;e.ghostStartZ=e.z;beginGhost(e);}
    }
   }else if(e.stuckTime>5)beginSidestep(e);
  }

  let moved=0;
  if(e.ghost){
   const step=Math.min(e.speed*dt*(e.hit>.3?.35:1),Math.max(0,d-1));
   const parts=Math.max(1,Math.ceil(step/.2)),ox=e.x,oz=e.z;
   for(let q=0;q<parts&&d>.001;q++){
    e.x=Math.max(-122.7,Math.min(122.7,e.x+dx/d*step/parts));
    e.z=Math.max(-212.7,Math.min(212.7,e.z+dz/d*step/parts));
    if(walk.blocked(e.x,e.z,.3))e.crossed=true;
   }
   moved=Math.hypot(e.x-ox,e.z-oz);e.ghostTravel+=moved;
   e.target={x:player.x,z:player.z};e.pathTimer=0;
  }else if(e.unstick==='sidestep'&&e.sideTimer>0&&e.side){
   const step=e.speed*dt*(e.hit>.3?.35:1),ox=e.x,oz=e.z;
   e.sideTimer-=dt;
   walk.move(e,e.side.x*step,e.side.z*step,.3);
   if(Math.hypot(e.x-player.x,e.z-player.z)<.7){e.x=ox;e.z=oz;}
   moved=Math.hypot(e.x-ox,e.z-oz);
   e.target={x:e.x+e.side.x,z:e.z+e.side.z};
   if(e.sideTimer<=0){e.target=walk.next(e,player);e.pathTimer=.18;}
  }else if(d>1.05){
   let tx=e.target.x-e.x,tz=e.target.z-e.z,tl=Math.hypot(tx,tz);
   if(tl>.001){
    tx/=tl;tz/=tl;
    let ax=0,az=0;
    for(const other of enemies){
     if(other===e||other.dead>0)continue;
     const ox=e.x-other.x,oz=e.z-other.z,od=ox*ox+oz*oz;
     if(od>.0001&&od<.64){const q=Math.sqrt(od);ax+=ox/q*(.8-q);az+=oz/q*(.8-q);}
    }
    let mx=tx+ax*1.3,mz=tz+az*1.3,ml=Math.hypot(mx,mz)||1;
    const step=Math.min(e.speed*dt*(e.hit>.3?.35:1),Math.max(0,d-1));
    const ox=e.x,oz=e.z;
    walk.move(e,mx/ml*step,mz/ml*step,.3);
    if(Math.hypot(e.x-player.x,e.z-player.z)<.7){e.x=ox;e.z=oz;}
    moved=Math.hypot(e.x-ox,e.z-oz);
   }
  }
  const desired=d<1.6?Math.atan2(dx,dz):Math.atan2(e.target.x-e.x,e.target.z-e.z);
  let diff=desired-e.heading;diff=Math.atan2(Math.sin(diff),Math.cos(diff));
  e.heading+=diff*Math.min(1,dt*9);
  e.moving+=((moved>0?1:0)-e.moving)*Math.min(1,dt*8);
  e.phase+=moved/.6*Math.PI;
  e.y=walk.ground(e.x,e.z);
  if(e.ghost&&ghostClear(e,Math.hypot(player.x-e.x,player.z-e.z))){
   calm(e);e.target=walk.next(e,player);e.pathTimer=.18;
  }
  e.attack-=dt;
  if(e.attackAnim>0){
   const before=e.attackAnim;e.attackAnim+=dt/.45;
   if(before<.5&&e.attackAnim>=.5&&d<1.65&&Math.abs(player.y-e.y)<1.5){
    player.health-=Math.min(18,9+game.wave);onHurt();sound('hurt');
    if(player.health<=0){die();break;}
   }
   if(e.attackAnim>=1)e.attackAnim=0;
  }else if(d<1.4&&e.attack<=0){e.attackAnim=.001;e.attack=1.15;sound('swipe',e);}
 }

}
return {spawn,enemyHit,update:updateEnemies,reconcile,aliveCount,left,safety,
 reset(){spawnCount=0;spawnFailures=0;enemies.length=0;active.clear();noKillTime=0;lastKills=0;trackedWave=0;
  game.recovery={sidesteps:0,ghosts:0,respawns:0,pulls:0,spawnFallbacks:0,restored:0};}};
}
