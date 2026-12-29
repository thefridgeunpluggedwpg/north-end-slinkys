import * as THREE from 'three';

export function createSlinkys(gltf,scene){
 let source;
 gltf.scene.getObjectByName('Slinky').traverse(o=>{if(o.isMesh&&!source)source=o;});
 const geo=source.geometry;
 const MAX=32;
 const anim=new THREE.InstancedBufferAttribute(new Float32Array(MAX*4),4);
 anim.setUsage(THREE.DynamicDrawUsage);
 geo.setAttribute('slinkyAnim',anim);
 const mat=source.material.clone();
 mat.onBeforeCompile=sh=>{
  sh.vertexShader='attribute vec4 slinkyAnim;\n'+sh.vertexShader;
  sh.vertexShader=sh.vertexShader.replace('#include <begin_vertex>',[
   '#include <begin_vertex>',
   'float ph=slinkyAnim.x;',
   'float moving=slinkyAnim.y;',
   'float side=position.x<0.0?-1.0:1.0;',
   'float cyc=fract(ph/6.2831853+(side>0.0?0.5:0.0));',
   // Half the cycle pushes the planted foot backward; the other half lifts it forward.
   'float swing=cyc<.5 ? mix(.30,-.30,cyc*2.0) : mix(-.30,.30,(cyc-.5)*2.0);',
   'float lift=cyc<.5 ? 0.0 : sin((cyc-.5)*2.0*3.14159265)*.11;',
   'float leg=1.0-smoothstep(.06,.82,position.y);',
   'float arm=smoothstep(.19,.28,abs(position.x))*(1.0-smoothstep(1.38,1.48,position.y))*smoothstep(.65,.78,position.y);',
   'float upper=max(position.y-.82,0.0);',
   'transformed.z+=swing*leg*moving;',
   'transformed.y+=lift*leg*moving;',
   // Reach forward, symmetrically with the body.
   'vec3 shoulder=vec3(side*.22,1.36,0.0);',
   'vec3 ar=position-shoulder;',
   'float reach=1.20+side*sin(ph)*.10+slinkyAnim.w* .45;',
   'vec3 rotated=vec3(ar.x*.65,ar.y*cos(reach)+ar.z*sin(reach),-ar.y*sin(reach)+ar.z*cos(reach));',
   'transformed=mix(transformed,shoulder+rotated,arm);',
   'float bend=.30-slinkyAnim.z*.35;',
   'transformed.x+=sin(ph)*.055*smoothstep(0.0,1.6,position.y)*moving;',
   'vec2 body=vec2(0.0);',
   'if(position.y>.82){',
   ' float yy=transformed.y-.82;',
   ' float zz=transformed.z;',
   ' transformed.y=.82+yy*cos(bend)-zz*sin(bend);',
   ' transformed.z=yy*sin(bend)+zz*cos(bend);',
   '}',
   ''
  ].join('\n'));
 };
 mat.customProgramCacheKey=()=> 'slinky-shamble-v1';
 const mesh=new THREE.InstancedMesh(geo,mat,MAX);
 mesh.name='Slinkys';mesh.count=0;mesh.frustumCulled=false;mesh.castShadow=false;mesh.receiveShadow=true;
 scene.add(mesh);

 const blob=new THREE.Mesh(
  new THREE.CircleGeometry(.38,12).rotateX(-Math.PI/2),
  new THREE.MeshBasicMaterial({color:0x171310,transparent:true,opacity:.28,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1})
 );
 const shadows=new THREE.InstancedMesh(blob.geometry,blob.material,MAX);
 shadows.frustumCulled=false;shadows.count=0;scene.add(shadows);
 const dummy=new THREE.Object3D();
 return {mesh,MAX,
  render(list){
   const n=Math.min(MAX,list.length);mesh.count=n;shadows.count=n;
   for(let i=0;i<n;i++){
    const e=list[i];
    dummy.position.set(e.x,e.y||0,e.z);dummy.rotation.set(0,e.heading,0);
    let s=1;
    if(e.dead>0){
     const t=e.dead;
     // Fold like a spring, then shrink away.
     dummy.scale.set(1+Math.min(t,.3)*.6,Math.max(.02,1-t*1.8),1);
     if(t>.45){const k=Math.max(.001,1-(t-.45)/.18);dummy.scale.multiplyScalar(k);}
    }else dummy.scale.set(s,s,s);
    dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
    anim.setXYZW(i,e.phase,e.moving||0,Math.min(1,e.hit||0),Math.max(0,Math.sin((e.attackAnim||0)*Math.PI)));
    dummy.position.y=(e.y||0)+.165;
    dummy.scale.setScalar(e.dead>0?Math.max(.01,1-e.dead*1.6):1);
    dummy.updateMatrix();shadows.setMatrixAt(i,dummy.matrix);
   }
   mesh.instanceMatrix.needsUpdate=true;shadows.instanceMatrix.needsUpdate=true;anim.needsUpdate=true;
  }
 };
}
