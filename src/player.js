import * as THREE from 'three';
const clamp=THREE.MathUtils.clamp;

export function createPlayer(){
 return {x:0,y:0,z:-87,vy:0,yaw:Math.PI*.25,pitch:0,health:100};
}

export function syncPlayerCamera(player,camera,recoil=0){
 camera.position.set(player.x,player.y+1.62,player.z);
 camera.rotation.set(player.pitch+recoil,player.yaw,0,'YXZ');
 camera.updateMatrixWorld(true);
}

export function movePlayer({player,keys,input,walk},dt){
 const forward=(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0)+input.my;
 const side=(keys.has('KeyD')||keys.has('ArrowRight')?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')?1:0)+input.mx;
 let f=clamp(forward,-1,1),s=clamp(side,-1,1);
 const len=Math.hypot(f,s);if(len>1){f/=len;s/=len;}
 const sprint=(keys.has('ShiftLeft')||keys.has('ShiftRight')||Math.hypot(input.mx,input.my)>.97)&&f>0&&!input.aim;
 const speed=input.aim?2.8:sprint?7.2:4.5;
 const sin=Math.sin(player.yaw),cos=Math.cos(player.yaw);
 walk.move(player,(-sin*f+cos*s)*speed*dt,(-cos*f-sin*s)*speed*dt,.32);
 const ground=walk.ground(player.x,player.z);
 if((keys.has('Space')||input.jump)&&player.y<=ground+.035&&player.vy<=0)player.vy=6.1;
 input.jump=false;
 player.vy-=17*dt;player.y+=player.vy*dt;
 if(player.y<=ground){player.y=ground;player.vy=0;}
 return {len};
}
