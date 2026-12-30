import * as THREE from 'three';
import { LAYOUT } from './block.js';
import { buildZones, makePlacer, buildDumpsterMeshes } from './placement.js';
import { SITE_BOUNDS } from './mansion-site.js';

// Shared street furniture and respawning ammo/health pickups.
export function createProps({gltf,scene,colliders,walk,estate,transform}){
 const group=new THREE.Group();group.name='North_End_Props';scene.add(group);
 const dummy=new THREE.Object3D();

 function meshOf(name){
  const root=gltf.scene.getObjectByName(name);
  if(!root)throw new Error('Missing prop '+name);
  root.updateMatrixWorld(true);
  const meshes=[];
  root.traverse(o=>{if(o.isMesh)meshes.push(o);});
  return meshes;
 }
 function geometryFor(o){
  const g=o.geometry.clone();
  g.applyMatrix4(o.matrixWorld);
  return g;
 }
 // Combine multi-material models into one vertex-coloured mesh when they use flat colours.
 function partsOf(name){
  const meshes=meshOf(name);
  const flat=meshes.every(o=>{
   const ms=Array.isArray(o.material)?o.material:[o.material];
   return ms.every(m=>!m.map);
  });
  if(flat){
   const pos=[],nor=[],col=[];
   for(const o of meshes){
    let g=geometryFor(o);if(g.index)g=g.toNonIndexed();
    const ms=Array.isArray(o.material)?o.material:[o.material];
    const n=g.attributes.position.count;
    const colors=new Array(n).fill(ms[0].color);
    for(const gr of g.groups)for(let i=gr.start;i<gr.start+gr.count&&i<n;i++)colors[i]=ms[gr.materialIndex].color;
    for(let i=0;i<n;i++){
     pos.push(g.attributes.position.getX(i),g.attributes.position.getY(i),g.attributes.position.getZ(i));
     nor.push(g.attributes.normal.getX(i),g.attributes.normal.getY(i),g.attributes.normal.getZ(i));
     col.push(colors[i].r,colors[i].g,colors[i].b);
    }
   }
   const g=new THREE.BufferGeometry();
   g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
   g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));
   g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
   return [{geometry:g,material:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.65,emissive:0x333333,emissiveIntensity:.3})}];
  }
  return meshes.map(o=>({geometry:geometryFor(o),material:o.material}));
 }

 // Street-side placements along the main street, outside the mansion grounds.
 const specs={
  Bench:{h:.9,r:.75},
  Hydrant:{h:.78,r:.28},
  Trash:{h:.62,r:.3},
  Dumpster:{h:1.3,r:.95}
 };
 // Street furniture goes on the grass boulevard between kerb and sidewalk, never on the sidewalk
 // walking path (was x = +/-6.8..7.0, inside the 6.1..7.7 sidewalk band).
 const BOULEVARD = (LAYOUT.roadHalf + LAYOUT.walkOut0) / 2; // ~5.2 m from the street centre line
 const street=[
  ['Bench',BOULEVARD,-91,Math.PI/2],['Trash',BOULEVARD,-93.2,0],
  ['Hydrant',BOULEVARD,-105,0],
  ['Bench',BOULEVARD,-119,Math.PI/2],['Trash',BOULEVARD,-121.1,.4],
  ['Hydrant',-BOULEVARD,-84,0],
  ['Trash',-BOULEVARD,-85.5,2]
 ];
 const placed=[];
 for(const [name,ax,z,ry] of street){
  const x = ax;
  const candidates=[[x,z],[x,z+2],[x,z-2],[x,z+4],[x,z-4]];
  const spot=candidates.find(([a,b])=>!walk.blocked(a,b,specs[name].r+.1));
  if(spot)placed.push({name,x:spot[0],z:spot[1],ry});
 }
 // Industrial dumpsters: moved off the sidewalk to back-lane service spots on private ground beside
 // the lane (never on the lane itself, clear of garage doors), chosen by the placement rules.
 const dumpsters=[];
 {
  const L = LAYOUT;
  const placer = makePlacer({ colliders, zones: buildZones(L), mansion: SITE_BOUNDS });
  const laneEdge = L.laneX - L.laneHalf;
  for (const [lane, side, z] of [[L.laneX, -1, -132], [-L.laneX, 1, -146], [L.laneX, -1, -120], [-L.laneX, 1, -160], [L.laneX, 1, -150]]) {
   if (dumpsters.length >= 2) break;
   const cands = [];
   for (const dz of [0, 3, -3, 6, -6, 9, -9, 12, -12]) {
    const x = lane + side * (laneEdge + 1.4);
    // lane sides: side -1 means the west side of that lane (toward the houses west of it)
    cands.push({ x: lane + side * (L.laneHalf + 1.4), z: z + dz, ry: side > 0 ? -Math.PI / 2 : Math.PI / 2 });
   }
   const d = placer.placeDumpster(cands);
   if (d) dumpsters.push(d);
  }
  scene.add(buildDumpsterMeshes(dumpsters));
 }
 for(const name of Object.keys(specs)){
  const list=placed.filter(p=>p.name===name);
  if(!list.length)continue;
  for(const part of partsOf(name)){
   const im=new THREE.InstancedMesh(part.geometry,part.material,list.length);
   im.name='Street_'+name;
   list.forEach((p,i)=>{
    dummy.position.set(p.x,walk.ground(p.x,p.z)+.03,p.z);
    dummy.rotation.set(0,p.ry,0);dummy.scale.setScalar(specs[name].h);dummy.updateMatrix();
    im.setMatrixAt(i,dummy.matrix);
   });
   im.castShadow=true;im.receiveShadow=true;im.computeBoundingSphere();group.add(im);
  }
 }

 // Pickups use the estate's local coordinates, plus two on the starting street.
 const local=[
  ['health',4,18.8],['ammo',-4,18.5],
  ['ammo',18.8,-3],['health',-18.8,-4],
  ['health',1,-21.9],['ammo',-10,-21.8],
  ['ammo',0,2.5]
 ];
 const pickups=[];
 for(const [type,x,z] of local){
  const p=transform(x,z);pickups.push({type,x:p.x,z:p.z,active:true,timer:0});
 }
 pickups.push({type:'ammo',x:1.8,z:-98,active:true,timer:0});
 pickups.push({type:'health',x:1.8,z:-110,active:true,timer:0});
 for(const p of pickups){
  if(walk.blocked(p.x,p.z,.4)){
   search:for(let r=.5;r<5;r+=.5)for(let k=0;k<12;k++){
    const a=k*Math.PI/6,x=p.x+Math.cos(a)*r,z=p.z+Math.sin(a)*r;
    if(!walk.blocked(x,z,.4)){p.x=x;p.z=z;break search;}
   }
  }
  p.y=walk.ground(p.x,p.z);
 }

 const batches={};
 for(const [type,name,h] of [['health','Health',.62],['ammo','Ammo',.42]]){
  const list=pickups.filter(p=>p.type===type);
  batches[type]={list,h,meshes:partsOf(name).map(part=>{
   const im=new THREE.InstancedMesh(part.geometry,part.material,Math.max(1,list.length));
   im.name='Pickup_'+name;im.frustumCulled=false;group.add(im);return im;
  })};
 }
 const rings=new THREE.InstancedMesh(
  new THREE.RingGeometry(.42,.54,24).rotateX(-Math.PI/2),
  new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.8,side:THREE.DoubleSide,depthWrite:false}),
  pickups.length);
 rings.name='Pickup_Rings';rings.frustumCulled=false;group.add(rings);
 const green=new THREE.Color(0x8dffb0),amber=new THREE.Color(0xffc34d);

 function render(time=0){
  for(const b of Object.values(batches)){
   let n=0;
   for(const p of b.list){
    if(!p.active)continue;
    dummy.position.set(p.x,p.y+.38+Math.sin(time*2.4+p.x)*.08,p.z);
    dummy.rotation.set(0,time*1.5+p.z,0);dummy.scale.setScalar(b.h);dummy.updateMatrix();
    for(const m of b.meshes)m.setMatrixAt(n,dummy.matrix);
    n++;
   }
   for(const m of b.meshes){m.count=n;m.instanceMatrix.needsUpdate=true;}
  }
  let n=0;
  for(const p of pickups){
   if(!p.active)continue;
   dummy.position.set(p.x,p.y+.13,p.z);dummy.rotation.set(0,0,0);dummy.scale.setScalar(1);dummy.updateMatrix();
   rings.setMatrixAt(n,dummy.matrix);rings.setColorAt(n,p.type==='health'?green:amber);n++;
  }
  rings.count=n;rings.instanceMatrix.needsUpdate=true;
  if(rings.instanceColor)rings.instanceColor.needsUpdate=true;
 }

 return {group,pickups,placed,render,
  colliderList(){return placed.map(p=>({type:'circle',kind:'street-prop',x:p.x,z:p.z,r:specs[p.name].r,h:specs[p.name].h}));},
  dumpsters,
  reset(){for(const p of pickups){p.active=true;p.timer=0;}render(0);},
  update(dt,player,weapons){
   let collected=null;
   for(const p of pickups){
    if(!p.active){p.timer-=dt;if(p.timer<=0)p.active=true;continue;}
    if(Math.hypot(player.x-p.x,player.z-p.z)>1.25||Math.abs(player.y-p.y)>1.6)continue;
    if(p.type==='health'){
     if(player.health>=100)continue;
     const before=player.health;player.health=Math.min(100,player.health+40);
     collected='+'+Math.round(player.health-before)+' HEALTH';
    }else{
     if(!weapons.canCollectAmmo())continue;
     weapons.addAmmo();collected='+ AMMO';
    }
    p.active=false;p.timer=25;
   }
   render(thisTime+=dt);
   return collected;
  }
 };
 var thisTime=0;
}
