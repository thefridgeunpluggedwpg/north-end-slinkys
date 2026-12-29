import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function clean(g,color=null){
 g=g.index?g.toNonIndexed():g;
 for(const k of Object.keys(g.attributes))if(!['position','normal','uv'].includes(k))g.deleteAttribute(k);
 if(!g.attributes.uv)g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
 const n=g.attributes.position.count;
 if(color!==null){
  const c=new THREE.Color(color),a=new Float32Array(n*3);
  for(let i=0;i<n;i++){a[i*3]=c.r;a[i*3+1]=c.g;a[i*3+2]=c.b;}
  g.setAttribute('color',new THREE.Float32BufferAttribute(a,3));
 }
 g.clearGroups();
 return g;
}
function canvasTex(w,h,draw,repeat=false){
 const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
 if(repeat)t.wrapS=t.wrapT=THREE.RepeatWrapping;
 return t;
}

export function addEstateForest(ctx){
 const {group,M,add,box,cyl,circle,solid,WHITE}=ctx;
 let seed=1908;
 const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 const trees=[],lamps=[];

 // Extend the rear of the estate to make room for a complete woodland walk.
 box(52,.08,9.5,0,-.015,-26.25,WHITE,M.grass);
 M.grass.color.set('#82998f');

 const pathMat=new THREE.MeshStandardMaterial({
  name:'Blackcard_Old_Stone_Loop_Path',roughness:.96,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
  map:canvasTex(256,256,(g,w,h)=>{
   g.fillStyle='#777565';g.fillRect(0,0,w,h);
   for(let row=0;row<8;row++)for(let k=-1;k<6;k++){
    const x=k*48+(row%2)*24,y=row*32;
    const v=112+Math.floor(rand()*35);
    g.fillStyle='rgb('+v+','+(v-2)+','+(v-15)+')';
    g.beginPath();g.roundRect(x+2,y+2,44,28,7);g.fill();
   }
   for(let i=0;i<900;i++){
    g.fillStyle=rand()>.5?'rgba(40,57,30,.24)':'rgba(220,215,185,.18)';
    g.fillRect(rand()*w,rand()*h,2+rand()*3,1+rand()*3);
   }
  },true)
 });

 const loop=new THREE.CatmullRomCurve3([
  [0,18.8],[7,19.5],[14,18.7],[18.7,15.5],[19.8,9],[18.6,3],
  [19.5,-3],[18.8,-9],[19.6,-15],[18,-20.8],[12,-22.3],[5,-21.7],
  [-2,-22.5],[-10,-21.8],[-17,-22.1],[-19.5,-18],[-18.8,-11],
  [-19.7,-4],[-18.5,3],[-19.4,10],[-18.3,16],[-13.5,19.3],[-6,18.5]
 ].map(([x,z])=>new THREE.Vector3(x,0,z)),true,'centripetal');

 function path(curve,width=2.15){
  const n=curve.closed?260:30,pos=[],uv=[];
  const len=curve.getLength();
  const pts=[];
  for(let i=0;i<=n;i++){
   const t=i/n,p=curve.getPointAt(t),tan=curve.getTangentAt(t);
   const l=Math.hypot(tan.x,tan.z)||1;
   pts.push([
    [p.x-tan.z/l*width/2,.09,p.z+tan.x/l*width/2],
    [p.x+tan.z/l*width/2,.09,p.z-tan.x/l*width/2]
   ]);
  }
  for(let i=0;i<n;i++){
   const a=pts[i][0],b=pts[i][1],c=pts[i+1][0],d=pts[i+1][1];
   for(const [v,u,vv] of [[a,0,i],[c,0,i+1],[b,1,i],[b,1,i],[c,0,i+1],[d,1,i+1]]){
    pos.push(...v);uv.push(u,vv/n*len/2.15);
   }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  if(g.attributes.normal.getY(0)<0){
   // Flip each triangle while preserving UVs.
   for(const attr of Object.values(g.attributes)){
    const a=attr.array,s=attr.itemSize;
    for(let i=0;i<attr.count;i+=3)for(let k=0;k<s;k++){
      const p=(i+1)*s+k,q=(i+2)*s+k,t=a[p];a[p]=a[q];a[q]=t;
    }
   }
   g.computeVertexNormals();
  }
  add(pathMat,g);
 }
 path(loop,2.6);
 for(const s of [-1,1]){
  path(new THREE.CatmullRomCurve3([
   new THREE.Vector3(s*11.5,0,19.1),new THREE.Vector3(s*11.8,0,16.8),new THREE.Vector3(s*11,0,14.5)
  ]),2.0);
 }

 function distPath(x,z){
  return Math.min(...samples.map(p=>Math.hypot(p.x-x,p.z-z)));
 }
 const samples=loop.getSpacedPoints(240);

 // Tree variants. Bark and foliage are separate instanced meshes shared by all instances.
 function treeGeometry(variant,low=false){
  let s=71+variant*193;
  const r=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
  const wood=[],leaves=[];
  const up=new THREE.Vector3(0,1,0);
  function limb(points,r0,r1){
   const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
   const thin=r0<.3&&points.length<=4;
   const seg=low?2:(thin?2:3),rad=low?3:(r0<.5?4:8);
   const g=new THREE.TubeGeometry(curve,seg,1,rad,false);
   const pos=g.attributes.position;
   for(let i=0;i<=seg;i++){
    const t=i/seg,c=curve.getPointAt(t),rr=r0+(r1-r0)*t;
    for(let j=0;j<=rad;j++){
     const k=i*(rad+1)+j;
     const v=new THREE.Vector3().fromBufferAttribute(pos,k).sub(c);
     v.multiplyScalar(rr*(1+.10*Math.sin(j*2.4+i*1.7)));
     pos.setXYZ(k,c.x+v.x,c.y+v.y,c.z+v.z);
    }
   }
   g.computeVertexNormals();
   wood.push(clean(g,variant===3?'#655d50':'#514638'));
  }
  const height=[18,20,16.5,19][variant];
  limb([[0,0,0],[.25,3,-.1],[-.2,6,.3],[.5,10,.1],[.1,height*.77,-.3]],.95,.12);
  const branches=low?4:6;
  for(let i=0;i<branches;i++){
   const a=i*2.399+variant;
   const c=Math.cos(a),sn=Math.sin(a);
   limb([[0,.65,0],[c*1.1,.28,sn*1.1],[c*2.3,.05,sn*2.3],[c*(2.8+r()*.6),-.04,sn*(2.8+r()*.6)]],.43,.045);
  }
  const ends=[];
  const count=low?5:7;
  for(let i=0;i<count;i++){
   const a=i*2.39996+variant*.8;
   const y=6+i*(7/count);
   const reach=(4.2+r()*2.0)*(1-i/16);
   const x=Math.cos(a)*reach,z=Math.sin(a)*reach;
   const ey=Math.min(height-2,y+3.5+r()*2);
   limb([[0,y,0],[x*.35,y+1.2,z*.35+.3],[x*.7,y+2.0,z*.7],[x,ey,z]],.48-i*.035,.10);
   ends.push([x,ey,z]);
   if(!low){
    for(const side of (i%2===0?[-1,1]:[1])){
     const aa=a+side*.65;
     const tx=x*.75+Math.cos(aa)*2,tz=z*.75+Math.sin(aa)*2,ty=Math.min(height-.7,ey+1.6+r());
     limb([[x*.55,y+1.8,z*.55],[x*.75,ey,z*.75],[tx,ty,tz]],.18,.035);
     ends.push([tx,ty,tz]);
    }
   }
  }
  ends.push([.1,height-1.8,0]);

  if(variant!==3){
   for(let i=0;i<ends.length;i++){
    if(variant===2&&i%2===0)continue;
    if(low&&i%2===1&&i!==ends.length-1)continue;
    const [x,y,z]=ends[i];
    // Several crossed cards give an irregular leafy crown.
    const cards=low?2:3;
    for(let k=0;k<cards;k++){
     const size=(low?4.7:3.9)+r()*1.2;
     const g=new THREE.PlaneGeometry(size,size*.8);
     g.rotateX((r()-.5)*1.8);g.rotateY(r()*Math.PI);g.rotateZ((r()-.5)*.6);
     g.translate(x+(r()-.5)*1.3,Math.min(height-.4,y+(r()-.2)*1.2),z+(r()-.5)*1.3);
     leaves.push(clean(g));
    }
   }
  }
  return {wood:mergeGeometries(wood,false),leaves:leaves.length?mergeGeometries(leaves,false):null};
 }

 // Place trees mainly outside the walking loop; leave the central front view open.
 const candidates=[];
 for(let i=0;i<9;i++){
  candidates.push([-24+i*6+(rand()-.5)*1.4,-25.4-rand()*1.3]);
 }
 for(let i=0;i<6;i++){
  candidates.push([-20+i*8+(rand()-.5)*1.5,-29.2-rand()*.7]);
 }
 for(const side of [-1,1]){
  for(const z of [-22,-17,-12,-7,-2,3,8,13,17.5]){
   candidates.push([side*(23+rand()*1.5),z+(rand()-.5)*1.2]);
  }
  candidates.push([side*15.8,-18.8]);
 }
 // Keep the rear row clear of the western power-line corridor.
 for(const c of candidates){
  if(ctx.treeAllowed&&!ctx.treeAllowed(c[0],c[1],7.4)){
   if(c[1]<-28)c[1]=-27.0;
  }
 }

 // Build variants once and measure the real canopy extent.
 const geometry=[0,1,2,3].map(v=>[treeGeometry(v,false),treeGeometry(v,true)]);
 const extents=geometry.map(pair=>{
  let max=0;
  pair.forEach((geo,li)=>{
   for(const kind of ['wood','leaves']){
    const g=geo[kind];if(!g)continue;
    const pos=g.attributes.position;
    for(let i=0;i<pos.count;i++)max=Math.max(max,Math.hypot(pos.getX(i),pos.getZ(i)));
   }
  });
  return max;
 });

 const treeData=[];
 for(const [x,z] of candidates){
  if(distPath(x,z)<2.9)continue;
  const roll=rand();
  const variant=roll<.43?0:roll<.72?1:roll<.88?2:3;
  const baseH=[18,20,16.5,19][variant];
  const scale=(15+rand()*7)/baseH;
  const lx=(rand()-.5)*.05,lz=(rand()-.5)*.05;
  treeData.push({x,z,variant,scale,wide:.76+rand()*.16,lx,lz,ry:rand()*Math.PI*2});
 }

 // Conservative canopy radius includes lean at the top.
 const removed=[];
 for(let i=treeData.length-1;i>=0;i--){
  const t=treeData[i];
  const test=(x,z,w)=>!ctx.treeAllowed||ctx.treeAllowed(x,z,extents[t.variant]*t.scale*w+1.0);
  if(test(t.x,t.z,t.wide))continue;
  let moved=false;
  // Avoid the back row overlapping the other rear row: shift towards the side interior only if needed.
  if(t.z<-21){
   for(let z=t.z+.5;z<=-25;z+=.5){
    if(test(t.x,z,.72)&&distPath(t.x,z)>2.9){t.z=z;t.wide=.72;moved=true;break;}
   }
  }
  if(!moved){removed.push(t);treeData.splice(i,1);}
 }

 const leafTex=canvasTex(128,128,(g,w,h)=>{
  g.clearRect(0,0,w,h);
  for(let i=0;i<190;i++){
   const a=rand()*Math.PI*2,rr=Math.sqrt(rand());
   const x=64+Math.cos(a)*rr*57,y=64+Math.sin(a)*rr*55;
   g.save();g.translate(x,y);g.rotate(rand()*Math.PI);
   const v=150+Math.floor(rand()*105);
   g.fillStyle='rgb('+v+','+v+','+v+')';
   g.beginPath();g.ellipse(0,0,4+rand()*5,2+rand()*3,0,0,Math.PI*2);g.fill();g.restore();
  }
 });
 const bark=new THREE.MeshStandardMaterial({name:'Blackcard_Ancient_Bark',vertexColors:true,roughness:1});
 const foliage=new THREE.MeshStandardMaterial({name:'Blackcard_Dark_Canopy',map:leafTex,alphaTest:.38,side:THREE.DoubleSide,roughness:.95});
 const near=new THREE.Group(),far=new THREE.Group();
 near.name='Blackcard_Ancient_Trees_Near';far.name='Blackcard_Ancient_Trees_Far';
 const dummy=new THREE.Object3D();

 for(let v=0;v<4;v++){
  const list=treeData.filter(t=>t.variant===v);
  if(!list.length)continue;
  for(const low of [false,true]){
   const geo=geometry[v][low?1:0];
   for(const kind of ['wood','leaves']){
    if(!geo[kind])continue;
    const im=new THREE.InstancedMesh(geo[kind],kind==='wood'?bark:foliage,list.length);
    im.name='Blackcard_Tree_Variant_'+(v+1)+'_'+kind+(low?'_LOD1':'_LOD0');
    list.forEach((t,i)=>{
     dummy.position.set(t.x,0,t.z);
     dummy.rotation.set(t.lx,t.ry,t.lz);
     dummy.scale.set(t.scale*t.wide,t.scale,t.scale*t.wide);dummy.updateMatrix();im.setMatrixAt(i,dummy.matrix);
     if(kind==='leaves'){
      const colors=['#294b2b','#315234','#233f2c','#3b5030','#29483a'];
      im.setColorAt(i,new THREE.Color(colors[(i+v)%colors.length]));
     }
    });
    im.castShadow=!low;im.receiveShadow=true;im.computeBoundingSphere();
    (low?far:near).add(im);
   }
  }
 }
 for(const t of treeData){
  circle('tree',t.x,t.z,Math.max(.65,.95*t.scale*t.wide),18*t.scale);
  trees.push({x:t.x,z:t.z,radius:extents[t.variant]*t.scale*t.wide+1.0});
 }
 group.add(near,far);far.visible=false;

 // Dark soil, moss and fallen leaves beneath the canopy.
 function decal(name,texture,y){
  const m=new THREE.MeshStandardMaterial({name,map:texture,transparent:true,depthWrite:false,roughness:1,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  const geos=[];
  for(const t of treeData){
   const size=(name.includes('Moss')?7:12)+(rand()*3);
   const g=new THREE.PlaneGeometry(size,size);g.rotateX(-Math.PI/2);g.rotateY(rand()*6.28);
   g.translate(t.x,y,t.z);geos.push(clean(g));
  }
  const mesh=new THREE.Mesh(mergeGeometries(geos,false),m);mesh.name=name;mesh.receiveShadow=true;group.add(mesh);
 }
 decal('Blackcard_Shaded_Ground',canvasTex(128,128,(g,w,h)=>{
  const gr=g.createRadialGradient(64,64,5,64,64,64);
  gr.addColorStop(0,'rgba(28,37,25,.82)');gr.addColorStop(.55,'rgba(40,43,27,.58)');gr.addColorStop(1,'rgba(40,43,27,0)');
  g.fillStyle=gr;g.fillRect(0,0,w,h);
 }),.032);
 decal('Blackcard_Moss_And_Leaf_Litter',canvasTex(256,256,(g,w,h)=>{
  for(let i=0;i<420;i++){
   const a=rand()*Math.PI*2,r=Math.sqrt(rand())*120;
   g.save();g.translate(128+Math.cos(a)*r,128+Math.sin(a)*r);g.rotate(rand()*6.28);
   g.fillStyle=['#665332','#766039','#4d582d','#3d5429','#806b40','#51462d'][i%6];
   g.globalAlpha=.8*(1-r/150);
   g.beginPath();g.ellipse(0,0,2+rand()*4,1+rand()*2,0,0,7);g.fill();g.restore();
  }
 }),.038);

 // Fern fronds, one instanced mesh of tapered, paired leaflets.
 const fernParts=[];
 for(let i=0;i<7;i++){
  const a=i*Math.PI*2/7;
  const pos=[],col=[];
  for(let j=0;j<4;j++){
   const t=(j+.5)/4,dist=.1+t*.9;
   const y=.12+Math.sin(t*Math.PI*.85)*.48;
   const w=.25*Math.sin(Math.PI*(.12+t*.86));
   for(const side of [-1,1]){
    const tri=[[0,y,dist-.07],[side*w,y-.035,dist+.12],[0,y+.04,dist+.10]];
    for(const q of tri)pos.push(...q);
   }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.computeVertexNormals();g.rotateY(a);
  fernParts.push(clean(g,i%2?'#365d2c':'#294e28'));
 }
 const fernGeo=mergeGeometries(fernParts,false);
 const fernMat=new THREE.MeshStandardMaterial({name:'Blackcard_Ferns',vertexColors:true,side:THREE.DoubleSide,roughness:1});
 const fernSpots=[];
 for(let i=0;i<180&&fernSpots.length<110;i++){
  const t=treeData[Math.floor(rand()*treeData.length)];if(!t)break;
  const a=rand()*Math.PI*2,r=1.1+rand()*3.8;
  const x=t.x+Math.cos(a)*r,z=t.z+Math.sin(a)*r;
  if(distPath(x,z)<1.9||Math.abs(x)>25.7||z< -30.7)continue;
  fernSpots.push([x,z]);
 }
 const ferns=new THREE.InstancedMesh(fernGeo,fernMat,fernSpots.length);
 ferns.name='Blackcard_Ferns';
 fernSpots.forEach(([x,z],i)=>{
  dummy.position.set(x,.02,z);dummy.rotation.set(0,rand()*6.28,0);dummy.scale.setScalar(.8+rand()*.9);
  dummy.updateMatrix();ferns.setMatrixAt(i,dummy.matrix);
 });
 ferns.computeBoundingSphere();group.add(ferns);

 // Wild shrub undergrowth, kept off the walking path.
 const brushParts=[];
 for(let i=0;i<5;i++){
  const a=i*2.4,g=new THREE.IcosahedronGeometry(i===0?.65:.43,0);
  g.scale(1.1,.75,1);
  g.translate(i===0?0:Math.cos(a)*.48,.38+(i===0?.12:0),i===0?0:Math.sin(a)*.48);
  brushParts.push(clean(g,['#203d25','#29482a','#1d3524','#304b29','#263f2c'][i]));
 }
 const brushSpots=[];
 for(let i=0;i<treeData.length;i++){
  const t=treeData[i];
  for(let k=0;k<8;k++){
   const a=rand()*Math.PI*2,d=1.8+rand()*1.8;
   const x=t.x+Math.cos(a)*d,z=t.z+Math.sin(a)*d;
   if(Math.abs(x)>25.5||z< -30.3||z>20.5||distPath(x,z)<2.6)continue;
   if(treeData.some(o=>Math.hypot(o.x-x,o.z-z)<1.8))continue;
   brushSpots.push([x,z]);break;
  }
 }
 const brush=new THREE.InstancedMesh(mergeGeometries(brushParts,false),
   new THREE.MeshStandardMaterial({name:'Blackcard_Woodland_Shrubs',vertexColors:true,roughness:1,flatShading:true}),Math.max(1,brushSpots.length));
 brush.count=brushSpots.length;brush.name='Blackcard_Woodland_Shrubs';
 brushSpots.forEach(([x,z],i)=>{
  dummy.position.set(x,0,z);dummy.rotation.set(0,rand()*6.28,0);dummy.scale.setScalar(.8+rand()*.65);
  dummy.updateMatrix();brush.setMatrixAt(i,dummy.matrix);
 });
 brush.receiveShadow=true;brush.computeBoundingSphere();group.add(brush);

 // Lamps along the loop. Keep them just off the walking surface.
 const lampTs=[.015,.085,.14,.205,.265,.32,.385,.45,.515,.57,.635,.70,.76,.825,.885,.95];
 for(let i=0;i<lampTs.length;i++){
  const t=lampTs[i],p=loop.getPointAt(t),tan=loop.getTangentAt(t);
  let nx=-tan.z,nz=tan.x;
  // Orient outward from the centre of the estate.
  if(nx*p.x+nz*(p.z+1)<0){nx=-nx;nz=-nz;}
  let x=p.x+nx*1.85,z=p.z+nz*1.85;
  // Front lamps stand on the inner side so they don't spill onto the sidewalk.
  if(p.z>17){x=p.x-nx*1.85;z=p.z-nz*1.85;}
  // Avoid driveway entrances.
  if(Math.abs(Math.abs(x)-11.5)<2.8&&z>12){x+=x<0?-3:3;z=17.0;}
  cyl(.16,.24,.55,x,.275,z,WHITE,M.iron,8);
  cyl(.06,.10,3.6,x,2.25,z,WHITE,M.iron,8);
  box(.65,.06,.06,x,3.82,z,WHITE,M.iron);
  cyl(.22,.14,.48,x,4.24,z,WHITE,M.glow,6);
  const cap=new THREE.ConeGeometry(.28,.28,6);cap.translate(x,4.62,z);add(M.iron,cap);
  for(let k=0;k<4;k++){
   const a=k*Math.PI/2;
   box(.035,.52,.035,x+Math.cos(a)*.20,4.24,z+Math.sin(a)*.20,WHITE,M.iron);
  }
  circle('lamppost',x,z,.22,4.6);
  lamps.push(new THREE.Vector3(x,0,z));
 }
 for(const l of ctx.existingLamps)lamps.push(new THREE.Vector3(l[0],0,l[1]));

 // Mossy benches, urns and unmarked old stone ornaments.
 function ornamentSpot(t,offset=1.9){
  const p=loop.getPointAt(t),tan=loop.getTangentAt(t);
  let nx=-tan.z,nz=tan.x;
  if(nx*p.x+nz*(p.z+1)>0){nx=-nx;nz=-nz;}
  offset+=.25;
  return {x:p.x+nx*offset,z:p.z+nz*offset,ry:Math.atan2(-nx,-nz)};
 }
 for(const t of [.11,.30,.49,.68,.87]){
  const {x,z,ry}=ornamentSpot(t);
  box(1.65,.12,.55,x,.53,z,'#8d9080',M.detail,ry);
  box(1.65,.48,.10,x-.22*Math.sin(ry),.84,z-.22*Math.cos(ry),'#858879',M.detail,ry);
  for(const s of [-1,1])box(.22,.48,.45,x+Math.cos(ry)*s*.58,.24,z-Math.sin(ry)*s*.58,'#6e7562',M.detail,ry);
  box(.65,.025,.30,x-.3*Math.cos(ry),.599,z+.3*Math.sin(ry),'#49603a',M.detail,ry);
  circle('bench',x,z,.65,1);
 }
 for(const t of [.23,.60,.78]){
  const {x,z}=ornamentSpot(t,2);
  box(.72,.75,.72,x,.375,z,'#858779');
  cyl(.18,.28,.12,x,.81,z,'#c1c0ae');
  const g=new THREE.SphereGeometry(.36,10,8);g.scale(1,1.15,1);g.translate(x,1.13,z);add(M.detail,g,'#b7b8a7');
  cyl(.30,.20,.15,x,1.55,z,'#c5c4b1');
  circle('urn',x,z,.46,1.7);
 }
 for(const t of [.17,.40,.55,.73,.93]){
  const {x,z,ry}=ornamentSpot(t,2.1);
  box(.85,.18,.65,x,.09,z,'#777d6b');
  box(.55,1.05,.38,x,.70,z,'#939583',M.detail,ry);
  const g=new THREE.ConeGeometry(.40,.35,4);g.rotateY(Math.PI/4+ry);g.translate(x,1.40,z);add(M.detail,g,'#858b75');
  box(.40,.18,.40,x,.30,z,'#465e36',M.detail,ry);
  circle('stone-marker',x,z,.43,1.6);
 }

 // Fake glows and ground pools; no additional real-time lights.
 const glowTex=canvasTex(64,64,(g)=>{
  const gr=g.createRadialGradient(32,32,0,32,32,32);
  gr.addColorStop(0,'rgba(255,220,145,1)');gr.addColorStop(.25,'rgba(255,190,100,.45)');gr.addColorStop(1,'rgba(255,170,70,0)');
  g.fillStyle=gr;g.fillRect(0,0,64,64);
 });
 const glowMat=new THREE.PointsMaterial({name:'Blackcard_Fake_Lamp_Glow',map:glowTex,color:0xffc778,size:1.8,transparent:true,opacity:.8,depthWrite:false,blending:THREE.AdditiveBlending});
 const gp=new THREE.BufferGeometry().setFromPoints(lamps.map(l=>new THREE.Vector3(l.x,4.24,l.z)));
 const glows=new THREE.Points(gp,glowMat);glows.name='Blackcard_Lamp_Glows';group.add(glows);
 const pools=lamps.map(l=>{
  const g=new THREE.PlaneGeometry(5.2,5.2);g.rotateX(-Math.PI/2);g.translate(l.x,.105,l.z);return clean(g);
 });
 const pool=new THREE.Mesh(mergeGeometries(pools,false),new THREE.MeshBasicMaterial({
  name:'Blackcard_Lamp_Light_Pools',map:glowTex,color:0xffb65e,transparent:true,opacity:.32,depthWrite:false,blending:THREE.AdditiveBlending
 }));
 pool.name='Blackcard_Lamp_Light_Pools';group.add(pool);

 const mistTex=canvasTex(128,64,(g)=>{
  g.save();g.scale(2,1);
  const gr=g.createRadialGradient(32,32,0,32,32,32);
  gr.addColorStop(0,'rgba(190,207,201,.65)');gr.addColorStop(1,'rgba(190,207,201,0)');
  g.fillStyle=gr;g.fillRect(0,0,64,64);g.restore();
 });
 const mistCount=16;
 const mistMat=new THREE.MeshBasicMaterial({name:'Blackcard_Low_Mist',map:mistTex,transparent:true,opacity:.22,depthWrite:false,side:THREE.DoubleSide,color:0xb4c4bd});
 const mist=new THREE.InstancedMesh(new THREE.PlaneGeometry(7,1.8),mistMat,mistCount);
 mist.name='Blackcard_Drifting_Mist';mist.frustumCulled=false;group.add(mist);

 // A local cool tint darkens the estate lawn without changing the rest of the map.
 const tmp=new THREE.Vector3();
 function update(time,camera){
  for(let i=0;i<mistCount;i++){
   const t=(i+.5)/mistCount,p=loop.getPointAt(t);
   dummy.position.set(p.x+Math.sin(time*.08+i)*1.3,.65,p.z+Math.cos(time*.06+i*2)*.5);
   if(camera){
    tmp.copy(dummy.position);group.localToWorld(tmp);
    dummy.rotation.set(0,Math.atan2(camera.position.x-tmp.x,camera.position.z-tmp.z)-group.rotation.y,0);
   }
   dummy.scale.set(1,1,1);dummy.updateMatrix();mist.setMatrixAt(i,dummy.matrix);
  }
  mist.instanceMatrix.needsUpdate=true;
  if(camera){
   const d=camera.position.distanceTo(group.getWorldPosition(tmp));
   ferns.visible=d<105;brush.visible=d<120;mist.visible=d<120;
   near.visible=d<90;far.visible=!near.visible;
  }
 }
 update(0,null);

 // Warm, illuminated windows.
 M.glass.color.set('#b89a61');
 M.glass.emissive.set('#e9a94d');
 M.glass.emissiveIntensity=.72;
 M.glass.metalness=0;

 return {update,trees,path:samples,removed:removed.length};
}
