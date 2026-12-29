import * as THREE from 'three';

// Shared enemy simulation. The host supplies callbacks for sound, damage and effects.
export function createEnemies({enemies,player,game,walk,mansion,camera,setCamera,sound,die,burst,hasZombies=()=>false,onHurt=()=>{}}){
 let spawnCount=0;
const frustum=new THREE.Frustum(),proj=new THREE.Matrix4(),sphere=new THREE.Sphere();
function visiblePoint(x,y,z){
 sphere.center.set(x,y,z);sphere.radius=1;
 return frustum.intersectsSphere(sphere);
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
 if(!choice)return null;
 const zombie=hasZombies()&&(spawnCount++%2===1);
 const hp=100+Math.min(80,(game.wave-1)*12)+(zombie?25:0);
 const e={type:zombie?'zombie':'slinky',hitReact:0,x:choice.x,z:choice.z,y:walk.ground(choice.x,choice.z),hp,heading:0,phase:Math.random()*6.28,moving:0,hit:0,
  dead:0,attack:1,attackAnim:0,pathTimer:0,target:null,speed:Math.min(4.1,2.25+(game.wave-1)*.18+Math.random()*.45)*(zombie?.88:1),puffed:false};
 enemies.push(e);return e;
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

function updateEnemies(dt){
 if(game.stop>0){game.stop-=dt;}
 else for(let i=enemies.length-1;i>=0;i--){
  const e=enemies[i];
  if(e.dead>0){
   e.dead+=dt;
   if(e.dead>(e.type==='zombie'?.8:.35)&&!e.puffed){e.puffed=true;burst(new THREE.Vector3(e.x,e.y+.6,e.z),12,0xeee3c5,.7);burst(new THREE.Vector3(e.x,e.y+.7,e.z),5,0xb7d98b,.4);}
   if(e.dead>(e.type==='zombie'?1.1:.63))enemies.splice(i,1);
   continue;
  }
  e.hit=Math.max(0,e.hit-dt*6);
  if(e.hitReact>0)e.hitReact=Math.max(0,e.hitReact-dt);
  const dx=player.x-e.x,dz=player.z-e.z,d=Math.hypot(dx,dz);
  e.pathTimer-=dt;
  if(e.pathTimer<=0||!e.target){e.target=walk.next(e,player);e.pathTimer=.18+Math.random()*.12;}
  let moved=0;
  if(d>1.05){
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
return {spawn,enemyHit,update:updateEnemies,reset(){spawnCount=0;enemies.length=0;}};
}
