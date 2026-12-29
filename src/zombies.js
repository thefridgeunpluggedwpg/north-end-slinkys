import * as THREE from 'three';

// Bake the original skeletal clips into a texture so every zombie shares one draw call.
export function createZombies(gltf,scene){
 const root=gltf.scene;
 root.updateMatrixWorld(true);
 let source=null;
 root.traverse(o=>{if(o.isSkinnedMesh&&!source)source=o;});
 if(!source)throw new Error('Zombie model has no skinned mesh');
 const mixer=new THREE.AnimationMixer(root);
 const clips={};
 for(const c of gltf.animations)clips[c.name.split('|').pop()]=c;
 const names=['Idle','Walk','Punch','HitReact','Death'];
 for(const n of names)if(!clips[n])throw new Error('Missing zombie animation: '+n);

 const src=source.geometry,count=src.attributes.position.count;
 const ranges={};let frames=0;
 const frameCounts={Idle:8,Walk:16,Punch:12,HitReact:8,Death:12};
 for(const n of names){ranges[n]={start:frames,count:frameCounts[n],duration:clips[n].duration};frames+=frameCounts[n];}
 const positions=new Float32Array(count*frames*3);
 const v=new THREE.Vector3();

 for(const n of names){
  mixer.stopAllAction();
  const clip=clips[n],action=mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;action.reset().play();
  const r=ranges[n],loop=n==='Idle'||n==='Walk';
  for(let f=0;f<r.count;f++){
   const t=loop?f/r.count:f/(r.count-1);
   mixer.setTime(Math.min(clip.duration-.0001,t*clip.duration));
   root.updateMatrixWorld(true);
   source.skeleton.update();
   const base=(r.start+f)*count*3;
   for(let i=0;i<count;i++){
    source.getVertexPosition(i,v).applyMatrix4(source.matrixWorld);
    v.toArray(positions,base+i*3);
   }
  }
 }
 mixer.stopAllAction();

 const idle=new THREE.Box3();
 for(let i=0;i<count;i++)idle.expandByPoint(v.fromArray(positions,i*3));
 const height=idle.max.y-idle.min.y||1,scale=1.78/height;
 const centre=idle.getCenter(new THREE.Vector3());
 for(let i=0;i<positions.length;i+=3){
  positions[i]=(positions[i]-centre.x)*scale;
  positions[i+1]=(positions[i+1]-idle.min.y)*scale;
  positions[i+2]=(positions[i+2]-centre.z)*scale;
 }

 const geo=new THREE.BufferGeometry();
 geo.setAttribute('position',new THREE.BufferAttribute(positions.slice(0,count*3),3));
 if(src.attributes.uv)geo.setAttribute('uv',src.attributes.uv);
 if(src.index)geo.setIndex(src.index);
 geo.computeVertexNormals();

 const data=new Float32Array(count*frames*2*4);
 const normalGeo=new THREE.BufferGeometry();
 normalGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(count*3),3));
 if(src.index)normalGeo.setIndex(src.index);
 for(let f=0;f<frames;f++){
  normalGeo.attributes.position.array.set(positions.subarray(f*count*3,(f+1)*count*3));
  normalGeo.computeVertexNormals();
  const na=normalGeo.attributes.normal.array;
  for(let i=0;i<count;i++){
   const p=(f*count+i)*3;
   let a=(f*2*count+i)*4;
   data[a]=positions[p];data[a+1]=positions[p+1];data[a+2]=positions[p+2];data[a+3]=1;
   a=((f*2+1)*count+i)*4;
   data[a]=na[i*3];data[a+1]=na[i*3+1];data[a+2]=na[i*3+2];data[a+3]=0;
  }
 }
 const texture=new THREE.DataTexture(data,count,frames*2,THREE.RGBAFormat,THREE.FloatType);
 texture.magFilter=texture.minFilter=THREE.NearestFilter;
 texture.generateMipmaps=false;texture.needsUpdate=true;

 const MAX=32;
 const anim=new THREE.InstancedBufferAttribute(new Float32Array(MAX*4),4);
 anim.setUsage(THREE.DynamicDrawUsage);
 geo.setAttribute('zombieAnim',anim);
 const idx=new Float32Array(count);for(let i=0;i<count;i++)idx[i]=i;
 geo.setAttribute('bakeIndex',new THREE.BufferAttribute(idx,1));

 const original=Array.isArray(source.material)?source.material[0]:source.material;
 const mat=new THREE.MeshStandardMaterial({map:original.map||null,color:0xffffff,roughness:.9,metalness:0});
 if(mat.map){mat.map.colorSpace=THREE.SRGBColorSpace;mat.emissiveMap=mat.map;}
 mat.emissive=new THREE.Color(0x555555);mat.emissiveIntensity=.45;
 mat.onBeforeCompile=sh=>{
  sh.uniforms.zombieBake={value:texture};
  sh.vertexShader='uniform sampler2D zombieBake;\nattribute vec4 zombieAnim;\nattribute float bakeIndex;\n'+sh.vertexShader;
  sh.vertexShader=sh.vertexShader.replace('#include <beginnormal_vertex>',[
   'int zi=int(bakeIndex+.5);',
   'vec3 objectNormal=mix(texelFetch(zombieBake,ivec2(zi,int(zombieAnim.x)*2+1),0).xyz,texelFetch(zombieBake,ivec2(zi,int(zombieAnim.y)*2+1),0).xyz,zombieAnim.z);',
   '#ifdef USE_TANGENT','vec3 objectTangent=vec3(tangent.xyz);','#endif'
  ].join('\n'));
  sh.vertexShader=sh.vertexShader.replace('#include <begin_vertex>',
   'vec3 transformed=mix(texelFetch(zombieBake,ivec2(zi,int(zombieAnim.x)*2),0).xyz,texelFetch(zombieBake,ivec2(zi,int(zombieAnim.y)*2),0).xyz,zombieAnim.z);');
 };
 mat.customProgramCacheKey=()=> 'zombie-baked-v1';

 const mesh=new THREE.InstancedMesh(geo,mat,MAX);
 mesh.name='Zombies';mesh.count=0;mesh.frustumCulled=false;mesh.receiveShadow=true;
 scene.add(mesh);
 const dummy=new THREE.Object3D();
 const times=new WeakMap();

 function stateOf(e){
  if(e.dead>0)return 'Death';
  if(e.hitReact>0&&e.attackAnim<=0)return 'HitReact';
  if(e.attackAnim>0)return 'Punch';
  if(e.moving>.15)return 'Walk';
  return 'Idle';
 }
 return {mesh,ranges,
  render(list,dt=0){
   let n=0;
   for(const e of list){
    if(e.type!=='zombie'||n>=MAX)continue;
    const st=stateOf(e),r=ranges[st];
    let a=times.get(e);
    if(!a){a={st,t:(e.phase||0)%r.duration};times.set(e,a);}
    if(a.st!==st){a.st=st;a.t=0;}
    a.t+=dt*(st==='Walk'?1.25:1);
    let p;
    if(st==='Punch')p=Math.min(1,e.attackAnim);
    else if(st==='Death')p=Math.min(1,e.dead/(r.duration||.75));
    else if(st==='HitReact')p=Math.min(1,a.t/r.duration);
    else p=(a.t/r.duration)%1;
    let f0,f1,blend;
    if(st==='Walk'||st==='Idle'){
     const x=p*r.count;f0=Math.floor(x)%r.count;f1=(f0+1)%r.count;blend=x-Math.floor(x);
    }else{
     const x=p*(r.count-1);f0=Math.floor(x);f1=Math.min(r.count-1,f0+1);blend=x-f0;
    }
    anim.setXYZW(n,r.start+f0,r.start+f1,blend,0);
    dummy.position.set(e.x,e.y||0,e.z);dummy.rotation.set(0,e.heading,0);
    const s=e.dead>.85?Math.max(.01,1-(e.dead-.85)/.25):1;
    dummy.scale.setScalar(s);dummy.updateMatrix();
    mesh.setMatrixAt(n,dummy.matrix);n++;
   }
   mesh.count=n;mesh.instanceMatrix.needsUpdate=true;anim.needsUpdate=true;
  },
  debugState:stateOf
 };
}
