import * as THREE from 'three';

// Compact static instances to the current camera view; shadows keep their own wider area.
export function installCulling({renderer,scene,camera,block,hood,mansion,sun,low}){
 scene.updateMatrixWorld(true);
 const entries=[];
 const roots=[new Set()];
 const staticRoots=[];
 if(hood?.group)staticRoots.push(hood.group);
 if(block?.group)staticRoots.push(block.group);
 staticRoots.push(mansion.group);

 // Combine neighbourhood chunks of the same kind; per-instance culling retains visibility savings.
 if(hood?.group){
  const groups=new Map();
  for(const o of [...hood.group.children]){
   if(!o.isInstancedMesh)continue;
   const key=o.geometry.uuid+':'+o.material.uuid+':'+o.castShadow+':'+!!o.instanceColor;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(o);
  }
  for(const list of groups.values()){
   if(list.length<2)continue;
   const total=list.reduce((n,o)=>n+o.count,0);
   if(!total)continue;
   const first=list[0],merged=new THREE.InstancedMesh(first.geometry,first.material,total);
   merged.name=first.name;merged.castShadow=first.castShadow;merged.receiveShadow=first.receiveShadow;
   let offset=0;const m=new THREE.Matrix4(),c=new THREE.Color();
   for(const o of list){
    for(let i=0;i<o.count;i++,offset++){
     o.getMatrixAt(i,m);merged.setMatrixAt(offset,m);
     if(first.instanceColor){o.getColorAt(i,c);merged.setColorAt(offset,c);}
    }
    hood.group.remove(o);o.dispose();
   }
   merged.computeBoundingSphere();hood.group.add(merged);
  }
 }

 const m=new THREE.Matrix4(),wm=new THREE.Matrix4(),scale=new THREE.Vector3(),q=new THREE.Quaternion(),p=new THREE.Vector3();
 for(const root of staticRoots)root.traverse(o=>{
  if(!o.isInstancedMesh||/Mist|Splash|Ripple/.test(o.name))return;
  if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();
  const bs=o.geometry.boundingSphere,n=o.count;
  const centers=new Float32Array(n*3),radii=new Float32Array(n);
  for(let i=0;i<n;i++){
   o.getMatrixAt(i,m);wm.multiplyMatrices(o.matrixWorld,m);
   p.copy(bs.center).applyMatrix4(wm);wm.decompose(new THREE.Vector3(),q,scale);
   centers[i*3]=p.x;centers[i*3+1]=p.y;centers[i*3+2]=p.z;
   radii[i]=bs.radius*Math.max(Math.abs(scale.x),Math.abs(scale.y),Math.abs(scale.z));
  }
  const small=['grass','picket','bin'].includes(o.name)||/Ferns|Woodland_Shrubs/.test(o.name);
  entries.push({o,n,centers,radii,small,matrices:o.instanceMatrix.array.slice(0,n*16),
   colors:o.instanceColor?o.instanceColor.array.slice(0,n*3):null,mask:new Uint8Array(n).fill(2)});
  o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  o.frustumCulled=false;
 });

 const frustum=new THREE.Frustum(),proj=new THREE.Matrix4(),shadowProj=new THREE.Matrix4(),shadowFrustum=new THREE.Frustum();
 const planes=[];
 function apply(shadow){
  camera.updateMatrixWorld();
  proj.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(proj);
  if(shadow){
   const sc=sun.shadow.camera;
   sun.updateMatrixWorld(true);sun.target.updateMatrixWorld(true);
   sc.position.copy(sun.getWorldPosition(new THREE.Vector3()));
   sc.up.copy(sun.up);sc.lookAt(sun.target.getWorldPosition(new THREE.Vector3()));sc.updateMatrixWorld(true);
   sc.updateProjectionMatrix();
   shadowProj.multiplyMatrices(sc.projectionMatrix,sc.matrixWorldInverse);
   shadowFrustum.setFromProjectionMatrix(shadowProj);
  }
  const f=(shadow?shadowFrustum:frustum).planes;
  const cp=camera.position;
  for(const e of entries){
   const {o,n,centers,radii,mask}=e;
   if(shadow&&!o.castShadow){
    // Non-casters will be restored after the shadow pass.
    continue;
   }
   let changed=false,count=0;
   for(let i=0;i<n;i++){
    const x=centers[i*3],y=centers[i*3+1],z=centers[i*3+2],r=radii[i];
    let vis=1;
    const dx=x-cp.x,dz=z-cp.z;
    const limit=shadow?1000:(e.small?(low?105:145):(low?225:290));
    if(dx*dx+dz*dz>(limit+r)*(limit+r))vis=0;
    if(vis)for(let k=0;k<6;k++){
     const pl=f[k];
     if(pl.normal.x*x+pl.normal.y*y+pl.normal.z*z+pl.constant< -r){vis=0;break;}
    }
    if(mask[i]!==vis){changed=true;mask[i]=vis;}
    count+=vis;
   }
   if(changed){
    let j=0;
    const ma=o.instanceMatrix.array;
    for(let i=0;i<n;i++)if(mask[i]){
     for(let k=0;k<16;k++)ma[j*16+k]=e.matrices[i*16+k];
     if(e.colors){
      const ca=o.instanceColor.array;
      ca[j*3]=e.colors[i*3];ca[j*3+1]=e.colors[i*3+1];ca[j*3+2]=e.colors[i*3+2];
     }
     j++;
    }
    o.count=j;o.instanceMatrix.needsUpdate=true;
    if(e.colors)o.instanceColor.needsUpdate=true;
   }
  }
 }
 const original=renderer.shadowMap.render.bind(renderer.shadowMap);
 renderer.shadowMap.render=function(...args){
   const sm=renderer.shadowMap;
   if(sm.enabled&&(sm.autoUpdate||sm.needsUpdate)){
    apply(true);
    original(...args);
    apply(false);
   }else original(...args);
 };
 const previous=scene.onBeforeRender;
 scene.onBeforeRender=function(...args){
  previous.apply(this,args);
  if(args[2]===camera)apply(false);
 };
}
