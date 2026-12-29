import { addEstateForest } from './estate-forest.js';
// Self-contained Blackcard estate. Metres, Y up; the front faces local +Z.
// Fountain, lantern and shrub construction adapted from Mansion Mini Put's environment.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Bucket, boxAt, gablePrism } from './block.js';
import { sidingTexture, shingleTexture, grassTexture } from './textures.js';

export function buildBlackcardMansion({
  statueUrl = new URL('../assets/tumnus-golden-boy.glb', import.meta.url).href,
  crestUrl = new URL('../assets/blackcard-crest.png', import.meta.url).href,
  treeAllowed = null
} = {}) {
  const group = new THREE.Group();
  group.name = 'Blackcard_Mansion_Estate';
  const colliders = [], floors = [];
  const sid = sidingTexture(256, 41), roof = shingleTexture(256, 51);
  // Keep the house-kit siding texture, repainted as clean white horizontal clapboards.
  {
    const c=sid.map.image, g=c.getContext('2d');
    g.fillStyle='#ffffff';g.fillRect(0,0,c.width,c.height);
    for(let y=0;y<c.height;y+=16){
      g.fillStyle='#efefed';g.fillRect(0,y+13,c.width,1);
      g.fillStyle='#dededb';g.fillRect(0,y+14,c.width,2);
    }
    sid.map.needsUpdate=true;
    sid.normalMap.dispose();
  }
  const standard = (name, opts) => { const m = new THREE.MeshStandardMaterial({ roughness: .78, ...opts }); m.name = name; return m; };
  const sandCanvas = document.createElement('canvas'); sandCanvas.width = sandCanvas.height = 128;
  const ctx = sandCanvas.getContext('2d');
  ctx.fillStyle = '#d8c8a5'; ctx.fillRect(0, 0, 128, 128);
  let seed = 917;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 2600; i++) {
    const v = Math.floor(rand() * 45);
    ctx.fillStyle = rand() > .5 ? 'rgba(255,248,225,' + (.15 + v / 100) + ')' : 'rgba(115,99,72,' + (.08 + v / 180) + ')';
    ctx.fillRect(rand() * 128, rand() * 128, 1 + rand() * 2, 1 + rand() * 2);
  }
  const sand = new THREE.CanvasTexture(sandCanvas);
  sand.colorSpace = THREE.SRGBColorSpace; sand.wrapS = sand.wrapT = THREE.RepeatWrapping;

  const M = {
    walls: standard('Blackcard_Pale_Siding', { map: sid.map, color: '#ffffff', emissive: '#332f28', emissiveIntensity: .22 }),
    roof: standard('Blackcard_Charcoal_Roof', { map: roof.map, color: '#41413f', userData: { surf: 'roof' } }),
    detail: standard('Blackcard_Architectural_Details', { vertexColors: true, roughness: .64 }),
    glass: standard('Blackcard_Window_Glass', { color: '#35434a', roughness: .2, metalness: .15 }),
    grass: standard('Blackcard_Lawn', { map: grassTexture(256, 31), color: '#d8e4bd' }),
    drive: standard('Blackcard_Crushed_Limestone', { map: sand, roughness: 1 }),
    iron: standard('Blackcard_Black_Iron', { color: '#161A18', metalness: .55, roughness: .45 }),
    glow: standard('Blackcard_Lantern_Glow', { color: '#ffd275', emissive: '#ffb336', emissiveIntensity: 1.2 }),
    water: standard('Blackcard_Fountain_Water', { color: '#4d9296', roughness: .16, metalness: .2 }),
  };
  {
    const c=document.createElement('canvas');c.width=c.height=128;
    const g=c.getContext('2d');g.fillStyle='#b9a28e';g.fillRect(0,0,128,128);
    for(let row=0;row<8;row++)for(let k=-1;k<5;k++){
      const v=Math.floor(rand()*24);
      g.fillStyle='rgb('+(137+v)+','+(72+v/2)+','+(57+v/2)+')';
      g.fillRect(k*32+(row%2)*16+1,row*16+1,30,14);
    }
    const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;
    M.brick=standard('Blackcard_Red_Brick',{map:t,roughness:.9});
  }
  const buckets = new Map();
  const WHITE = '#F4F0E7', STONE = '#c9c0ad', DARKSTONE = '#9d745d';
  function add(mat, geo, color = WHITE, uv = null) {
    if (mat === M.detail && typeof color === 'string') {
      let g = geo.index ? geo.toNonIndexed() : geo;
      const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i*3] = c.r; arr[i*3+1] = c.g; arr[i*3+2] = c.b; }
      for (const k of Object.keys(g.attributes)) if (!['position','normal','uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n*2),2));
      g.setAttribute('color', new THREE.BufferAttribute(arr,3));
      if (!buckets.has(mat)) buckets.set(mat,[]);
      buckets.get(mat).push(g);
      return;
    }
    if (!buckets.has(mat)) buckets.set(mat,[]);
    const b = new Bucket(); b.add(mat,geo,uv);
    const g=b.m.get(mat)[0];
    if(!g.attributes.uv)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
    buckets.get(mat).push(g);
  }
  function box(w,h,d,x,y,z,color=WHITE,mat=M.detail,ry=0) {
    const g=boxAt(w,h,d,x,y,z,ry);
    add(mat,g,color,mat===M.brick?1.6:mat===M.walls?2.2:mat===M.roof?1.4:mat===M.drive?3:mat===M.grass?3:null);
  }
  function cyl(rt,rb,h,x,y,z,color=WHITE,mat=M.detail,seg=16) {
    const g=new THREE.CylinderGeometry(rt,rb,h,seg);g.translate(x,y,z);add(mat,g,color);
  }
  function solid(kind,x,z,hw,hd,h=8) { colliders.push({type:'box',kind,x,z,hw,hd,h}); }
  function circle(kind,x,z,r,h=3) { colliders.push({type:'circle',kind,x,z,r,h}); }
  function floor(x,z,hw,hd,h) { floors.push({x,z,hw,hd,h}); }

  // Window construction follows the North End house kit, with additional mullions.
  function win(x,y,z,w,h,cols=3,rows=4,ry=0) {
    const part=(pw,ph,pd,px,py,pz,glass=false)=>{
      const wx=x+Math.cos(ry)*px+Math.sin(ry)*pz;
      const wz=z-Math.sin(ry)*px+Math.cos(ry)*pz;
      box(pw,ph,pd,wx,y+py,wz,WHITE,glass?M.glass:M.detail,ry);
    };
    part(w+.22,h+.22,.10,0,0,0);
    part(w,h,.12,0,0,.015,true);
    for(let i=0;i<=cols;i++)part(i===0||i===cols?.09:.045,h+.08,.08,-w/2+i*w/cols,0,.09);
    for(let j=0;j<=rows;j++)part(w+.08,j===0||j===rows?.09:.045,.08,0,-h/2+j*h/rows,.095);
    part(w+.36,.10,.24,0,-h/2-.14,.08);
  }

  // Grounds extend to the existing sidewalk; driveways continue to the road.
  box(52,.08,43,0,-.015,0,WHITE,M.grass);

  // Main house and stepped-back right wing.
  const cx=0, front=-9, back=-18.5, fw=17, base=.9;
  box(fw,7.35,front-back,cx,base+3.675-0.0,(front+back)/2,WHITE,M.walls);
  solid('house',cx,(front+back)/2,fw/2,(front-back)/2,11);
  const wx=cx+11.15, wfront=-11.5;
  box(5.3,6.65,7,wx,.9+3.325,wfront-3.5,WHITE,M.walls);
  solid('house',wx,wfront-3.5,2.65,3.5,10);
  box(5.5,.9,7.2,wx,.45,wfront-3.5,WHITE,M.brick);
  // Matching stepped-back wing on the left.
  const lx=2*cx-wx;
  box(5.3,6.65,7,lx,.9+3.325,wfront-3.5,WHITE,M.walls);
  solid('house',lx,wfront-3.5,2.65,3.5,10);
  box(5.5,.9,7.2,lx,.45,wfront-3.5,WHITE,M.brick);
  box(fw+.1,.9,.15,cx,.45,front+.01,WHITE,M.brick);

  // Open ground-floor porch, walkable.
  const porchFront=-5.7;
  box(fw,.9,front*-1+porchFront,cx,.45,(front+porchFront)/2,WHITE,M.brick);
  box(fw+.12,.10,3.42,cx,.87,(front+porchFront)/2,STONE);
  floor(cx,(front+porchFront)/2,fw/2,(porchFront-front)/2,.92);

  // Five broad front steps.
  const stepN=5, tread=.4;
  for(let i=0;i<stepN;i++){
    const h=.92*(stepN-i)/stepN;
    const z=porchFront+(i+.5)*tread;
    box(4.4,h,tread+.01,cx,h/2,z,WHITE,M.brick);
    box(4.44,.045,tread+.015,cx,h-.022,z,'#d9d2c3');
    floor(cx,z,2.2,tread/2+.01,h);
  }
  // Raised edges are solid; the central stairs remain open.
  solid('porch',cx-fw/2,(front+porchFront)/2,.08,1.65,.92);
  solid('porch',cx+fw/2,(front+porchFront)/2,.08,1.65,.92);
  for(const s of [-1,1]){
    const width=(fw-4.4)/2;
    solid('porch',cx+s*(2.2+width/2),porchFront,width/2,.08,.92);
    solid('steps',cx+s*2.25,porchFront+1,.07,1,.8);
  }

  // Enclosed second-floor sunroom directly above the porch.
  box(fw,3.25,3.3,cx,5.775,(front+porchFront)/2,WHITE,M.walls);
  box(fw+.1,.24,3.3,cx,4.12,(front+porchFront)/2,'#deddd5');
  box(fw+.05,.12,3.3,cx,3.94,(front+porchFront)/2,'#deddd5');
  box(fw+.1,.12,.16,cx,4.83,porchFront+.04);

  // Exactly four tall round classical columns.
  const cols=[-7.85,-2.62,2.62,7.85];
  for(const x of cols){
    // Continuous two-storey shafts, standing ahead of the enclosed sunroom.
    const z=porchFront+.22;
    box(1.08,.20,1.08,x,1.02,z,'#faf9f4');
    cyl(.44,.48,.20,x,1.22,z,'#faf9f4');
    cyl(.34,.41,5.95,x,4.295,z,'#faf9f4',M.detail,24);
    cyl(.43,.34,.16,x,7.34,z,'#faf9f4');
    box(1.08,.24,1.08,x,7.50,z,'#faf9f4');
    cyl(.43,.43,.07,x,7.23,z,'#deded8');
    circle('column',x,z,.49,7.6);
  }

  // Heavy flat cornice with dentils.
  const depth=porchFront-back;
  box(fw+.65,.65,depth+1.35,cx,7.70,(porchFront+back)/2+.3);
  box(fw+1.15,.22,depth+1.65,cx,8.04,(porchFront+back)/2+.25);
  box(fw+1.35,.18,depth+1.85,cx,8.23,(porchFront+back)/2+.25);
  for(let x=cx-fw/2+.2;x<=cx+fw/2;x+=.52)box(.19,.34,.48,x,7.77,porchFront+1.02);
  for(const s of [-1,1])for(let z=back;z<porchFront;z+=.65)box(.38,.30,.19,cx+s*(fw/2+.43),7.77,z);

  // Side-gable roof: ridge parallel to the front, white triangular ends.
  {
    const roofW=depth+.55, roofH=3.25, roofLen=fw+.8;
    const mid=(porchFront+back)/2;
    for(const side of [-1,1]){
      const run=roofW/2;
      const len=Math.hypot(run,roofH);
      const g=new THREE.BoxGeometry(roofLen,.16,len);
      g.rotateX(side*Math.atan2(roofH,run));
      g.translate(cx,8.28+roofH/2,mid+side*run/2);
      add(M.roof,g,WHITE,1.4);
    }
    const ends=gablePrism(depth-.1,3.12,fw);
    ends.rotateY(Math.PI/2);ends.translate(cx,8.28,mid);
    add(M.walls,ends,WHITE,2.2);
    for(const end of [-1,1])for(const side of [-1,1]){
      const run=roofW/2,len=Math.hypot(run,roofH);
      const g=new THREE.BoxGeometry(.18,.24,len+.12);
      g.rotateX(side*Math.atan2(roofH,run));
      g.translate(cx+end*(fw/2+.40),8.25+roofH/2,mid+side*run/2);
      add(M.detail,g,WHITE);
    }
    box(fw+.9,.16,.22,cx,11.59,mid,WHITE,M.roof);
  }

  // Wide white dormer with a flat cap.
  box(5.0,1.95,3.0,cx,9.12,front+.75,WHITE,M.walls);
  box(5.45,.16,3.35,cx,10.05,front+.75);
  box(5.65,.20,3.5,cx,10.23,front+.75);
  win(cx-1.05,9.12,front+2.27,1.55,1.25,3,3);
  win(cx+1.05,9.12,front+2.27,1.55,1.25,3,3);
  for(const s of [-1,1])box(.16,1.9,.18,cx+s*2.38,9.1,front+2.28);

  // Matching flat-topped dormer at the rear.
  box(5.0,1.95,3.0,cx,9.15,back+3.15,WHITE,M.walls);
  box(5.45,.16,3.35,cx,10.08,back+3.15);
  box(5.65,.20,3.5,cx,10.26,back+3.15);
  win(cx-1.05,9.15,back+1.63,1.55,1.25,3,3,Math.PI);
  win(cx+1.05,9.15,back+1.63,1.55,1.25,3,3,Math.PI);

  // Red brick chimneys near both ends of the main roof.
  for(const side of [-1,1]){
    const chx=cx+side*6.6,chz=-12.2;
    box(1.05,3.5,1.25,chx,10.0,chz,WHITE,M.brick);
    box(1.27,.16,1.45,chx,11.78,chz,'#b9afa0');
    box(.72,.12,.88,chx,11.91,chz,'#493a32');
  }

  // Three banks of multi-pane sunroom windows between the columns.
  for(let i=0;i<3;i++){
    const a=cols[i]+.62,b=cols[i+1]-.62;
    win((a+b)/2,6.08,porchFront+.025,b-a,1.95,5,4);
  }
  win(cx-3.0,6.08,back-.04,2,1.8,3,4,Math.PI);
  win(cx+3.0,6.08,back-.04,2,1.8,3,4,Math.PI);
  for(const x of [cx-3,cx+3])win(x,2.5,back-.04,1.7,1.9,3,4,Math.PI);

  // Crimson door and sidelights.
  box(3.15,2.95,.14,cx,base+1.46,front+.06);
  box(1.35,2.55,.13,cx,base+1.275,front+.16,'#9E1F24');
  for(const s of [-1,1]){
    win(cx+s*1.08,base+1.32,front+.13,.43,2.35,1,5);
    for(const yy of [.48,1.28,2.04])box(.90,.56,.035,cx,base+yy,front+.24,'#8d1b20');
    win(cx+s*5.25,2.42,front+.04,1.65,2.15,3,5);
  }
  box(.07,.12,.10,cx+.43,base+1.25,front+.29,'#b59a58');
  box(3.45,.16,.40,cx,base+3.03,front+.14);

  // Side windows and corner trim.
  // The former side walls are joined by the matching wings.
  for(const x of [cx-fw/2+.08,cx+fw/2-.08])box(.22,7.2,.22,x,4.5,front+.02);

  function flatWing(x,side){
    const z=wfront-3.5;
    box(6.35,.20,8.05,x,8.18,z,WHITE);
    box(5.65,.06,7.35,x,8.31,z,'#555653',M.detail);
    // Deep projecting cornice brackets.
    for(let i=0;i<7;i++){
      const bx=x-2.55+i*.85;
      for(const end of [-1,1]){
        box(.17,.52,.78,bx,7.69,z+end*3.78,WHITE);
      }
    }
    for(let i=0;i<7;i++){
      const bz=z-3.25+i*1.08;
      box(.72,.52,.17,x+side*3.05,7.69,bz,WHITE);
    }
  }

  // Right wing cornice and windows.
  box(5.8,.45,7.5,wx,7.65,wfront-3.5);
  box(6.15,.22,7.85,wx,7.98,wfront-3.5);
  flatWing(wx,1);
  for(const y of [2.55,5.85]){
    win(wx,y,wfront+.04,1.65,1.9,3,5);
    win(wx+2.69,y,wfront-3.5,1.5,1.8,3,4,Math.PI/2);
  }
  for(let x=wx-2.5;x<wx+2.7;x+=.55)box(.16,.25,.30,x,7.34,wfront+.25);

  // Two entrance branches form a loop around the fountain courtyard.
  const driveY=.055;
  function ribbon(points,width,closed=false) {
    const curve=new THREE.CatmullRomCurve3(points.map(([x,z])=>new THREE.Vector3(x,driveY,z)),closed,'centripetal');
    const n=closed?120:50,pos=[],uv=[],idx=[];
    for(let i=0;i<=n;i++){
      const t=i/n,p=curve.getPointAt(t),tan=curve.getTangentAt(t);
      const l=Math.hypot(tan.x,tan.z)||1,nx=-tan.z/l,nz=tan.x/l;
      for(const s of [-1,1]){
        const x=p.x+nx*width*.5*s,z=p.z+nz*width*.5*s;
        pos.push(x,driveY,z);uv.push(x/3,z/3);
      }
      if(i<n){const a=i*2;idx.push(a,a+2,a+1,a+1,a+2,a+3);}
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.setIndex(idx);g.computeVertexNormals();
    // Ensure upward-facing triangles.
    if(g.attributes.normal.getY(0)<0){
      for(let i=0;i<idx.length;i+=3){const t=g.index.array[i+1];g.index.array[i+1]=g.index.array[i+2];g.index.array[i+2]=t;}
      g.computeVertexNormals();
    }
    add(M.drive,g);
  }
  ribbon([
    [-11,24.9],[-11,20],[-12,15],[-13.5,9],[-12.5,3],[-7.2,.1],
    [0,-.1],[7.2,.1],[12.5,3],[13.5,9],[12,15],[11,20],[11,24.9],
    [10.5,20],[10,17],[7,15.6],[0,15],[ -7,15.6],[-10,17],[-10.5,20]
  ].filter((_,i)=>true),4.4,false);
  // The perimeter above is replaced below by a clean closed courtyard loop.
  buckets.set(M.drive,[]);
  ribbon([
    [0,-.1],[8,.1],[12.8,3.0],[13.5,8],[11.8,12.5],[6.5,15],
    [0,15.5],[-6.5,15],[-11.8,12.5],[-13.5,8],[-12.8,3],[-8,.1]
  ],4.5,true);
  for(const s of [-1,1])ribbon([[s*11.5,24.9],[s*11.5,22],[s*11.5,19],[s*11.5,16],[s*10.5,13]],4.5);
  // Pedestrian path to the sidewalk.
  box(2.2,.045,10,0,driveY,19.5,WHITE,M.drive);
  box(3.2,.045,2.3,cx,driveY,-2.55,WHITE,M.drive);

  // Round courtyard and fountain.
  const fz=7.5;
  cyl(5.3,5.3,.07,0,.045,fz,WHITE,M.drive,48);
  // Cylindrical drive geometry needs planar UVs; replace its UV only through a flat disc below.
  const court=buckets.get(M.drive);
  court.pop();
  const disc=new THREE.CircleGeometry(5.3,48);disc.rotateX(-Math.PI/2);disc.translate(0,.06,fz);
  add(M.drive,disc,WHITE,3);

  const R=2.6;
  cyl(R,R+.14,.52,0,.30,fz,'#aaa598',M.detail,36);
  const rim=new THREE.TorusGeometry(R,.28,10,40);rim.rotateX(Math.PI/2);rim.translate(0,.59,fz);add(M.detail,rim,'#d6d2c7');
  cyl(R-.15,R-.15,.06,0,.53,fz,WHITE,M.water,36);
  cyl(.68,.88,.92,0,.70,fz,'#d6d2c7',M.detail,16);
  cyl(1.12,.56,.26,0,1.23,fz,'#d6d2c7',M.detail,18);
  cyl(.95,.95,.06,0,1.38,fz,WHITE,M.water,18);
  cyl(.45,.54,.36,0,1.53,fz,'#aaa598',M.detail,14);
  circle('fountain',0,fz,R+.3,1.0);

  // Unlabelled Narnia-style lanterns.
  for(const [x,z] of [[-14.2,16.9],[-7.9,21.0],[7.9,21.0],[14.2,16.9],[-16.5,1],[16.8,1]]){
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
  }

  // Rounded boxwood shrub clusters, sharing one instanced mesh.
  const shrubs=[];
  const cluster=(x,z,n=3)=>{
    for(let i=0;i<n;i++){
      const off=(i-(n-1)/2)*.95;
      shrubs.push({x:x+off,z:z+(rand()-.5)*.3,s:.75+rand()*.35});
    }
  };
  for(const x of [-7,-4.7,4.7,7])cluster(x,-5.0,2);
  for(const x of [9.9,12.7])cluster(x,-10.8,2);
  for(const x of [9.9,12.7])cluster(2*cx-x,-10.8,2);
  for(const [x,z] of [[-14.6,15.9],[-16.2,11],[-16.5,5],[-16,-5],[-16,-15],[14.6,15.9],[16.2,10],[16.3,3],[16,-14]])cluster(x,z,2);
  const shrubParts=[];
  function shrubPart(g,color){
    g=g.index?g.toNonIndexed():g;
    const c=new THREE.Color(color),arr=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<g.attributes.position.count;i++){arr[i*3]=c.r;arr[i*3+1]=c.g;arr[i*3+2]=c.b;}
    g.deleteAttribute('uv');
    g.setAttribute('color',new THREE.BufferAttribute(arr,3));
    shrubParts.push(g);
  }
  const lobes=[[0,0,0,.59],[-.43,-.08,.05,.43],[.42,-.06,-.04,.46],[.05,.05,.35,.43],[-.1,-.02,-.36,.44],[.12,.30,.02,.39]];
  for(let j=0;j<lobes.length;j++){
    const [x,y,z,r]=lobes[j];
    const g=new THREE.IcosahedronGeometry(r,j===0?1:0),pos=g.attributes.position;
    for(let i=0;i<pos.count;i++){
      const px=pos.getX(i),py=pos.getY(i),pz=pos.getZ(i);
      const k=1+.12*Math.sin(px*13+py*9+j)*Math.cos(pz*11-py*7);
      pos.setXYZ(i,px*k+x,py*k+y,pz*k+z);
    }
    g.computeVertexNormals();
    shrubPart(g,['#173d20','#1c4523','#204b25','#193f21','#214b27','#28582b'][j]);
  }
  // Small overlapping leaves break up the rounded silhouette.
  for(let i=0;i<24;i++){
    const yy=1-(i+.5)/24*1.65;
    const rr=Math.sqrt(1-yy*yy),ang=i*2.39996;
    const x=Math.cos(ang)*rr*.78,z=Math.sin(ang)*rr*.58,y=yy*.61;
    const g=new THREE.OctahedronGeometry(.12+rand()*.09,0);
    g.scale(1.35,.55,.8);g.rotateZ(rand()*3);g.rotateY(rand()*3);g.translate(x,y,z);
    shrubPart(g,['#244f25','#315f2b','#3b6b30','#1b421e','#477333'][i%5]);
  }
  const shrubGeo=mergeGeometries(shrubParts,false);
  const shrubMat=standard('Blackcard_Boxwood',{color:'#ffffff',vertexColors:true,roughness:1,flatShading:true});
  const shrubMesh=new THREE.InstancedMesh(shrubGeo,shrubMat,shrubs.length);
  shrubMesh.name='Blackcard_Rounded_Boxwood_Shrubs';
  const d=new THREE.Object3D();
  shrubs.forEach((s,i)=>{
    d.position.set(s.x,.43*s.s,s.z);d.scale.set(s.s,.78*s.s,s.s*.9);d.rotation.set(0,rand()*3,0);d.updateMatrix();
    shrubMesh.setMatrixAt(i,d.matrix);
    shrubMesh.setColorAt(i,new THREE.Color().setRGB(.85+rand()*.15,.88+rand()*.12,.85+rand()*.15));
    circle('shrub',s.x,s.z,.52*s.s,.9);
  });
  shrubMesh.castShadow=true;shrubMesh.receiveShadow=true;shrubMesh.computeBoundingSphere();group.add(shrubMesh);

  // Left wing cornice and mirrored windows.
  box(5.8,.45,7.5,lx,7.65,wfront-3.5);
  box(6.15,.22,7.85,lx,7.98,wfront-3.5);
  flatWing(lx,-1);
  for(const y of [2.55,5.85]){
    win(lx,y,wfront+.04,1.65,1.9,3,5);
    win(lx-2.69,y,wfront-3.5,1.5,1.8,3,4,-Math.PI/2);
  }
  for(let x=lx-2.5;x<lx+2.7;x+=.55)box(.16,.25,.30,x,7.34,wfront+.25);

  // White classical urns beside the porch and steps.
  for(const side of [-1,1]){
    for(const [x,z,y] of [[cx+side*3.05,-4.0,0],[cx+side*7.85,-4.95,.92]]){
      const profile=[[0,0],[.25,0],[.25,.1],[.13,.18],[.12,.3],[.28,.43],[.43,.65],[.45,.78],[.34,.85],[.38,.94],[.30,.98],[.25,.86],[0,.86]];
      const g=new THREE.LatheGeometry(profile.map(([r,h])=>new THREE.Vector2(r,h)),16);
      g.translate(x,y,z);add(M.detail,g,'#ffffff');
      if(y===0)circle('urn',x,z,.43,1);
    }
  }

  // Clipped dark-green hedge sections, separated by open lawn and paths.
  for(const side of [-1,1]){
    for(const z of [8.5,-5.0]){
      const x=side*16.3;
      box(1.25,1.05,5.0,x,.53,z,'#244d27');
      box(1.08,.16,4.82,x,1.10,z,'#2d5b2b');
      for(let i=0;i<36;i++){
        const g=new THREE.OctahedronGeometry(.15+rand()*.08,0);
        g.scale(1,.7,1.3);
        const face=i%2?1:-1;
        g.translate(x+face*.64,.2+rand()*.85,z-2.4+rand()*4.8);
        add(M.detail,g,['#234b23','#315f2b','#3a682e'][i%3]);
      }
      solid('hedge',x,z,.63,2.5,1.2);
    }
  }

  // Climbing ivy on both wings.
  const ivyStart=buckets.get(M.detail).length;
  for(let branch=0;branch<5;branch++){
    const start=branch<3?wx-2.35+branch*.28:wx+2.25-(branch-3)*.25;
    for(let i=0;i<34;i++){
      const t=i/33;
      const x=start+Math.sin(t*10+branch)*.22+(branch===1?t*1.5:0);
      const y=.8+t*(branch===0?6.5:5.4);
      if(Math.abs(x-wx)<.95 && ((y>1.45&&y<3.65)||(y>4.75&&y<6.95)))continue;
      const g=new THREE.OctahedronGeometry(.16+rand()*.12,0);
      g.scale(1,1.35,.25);g.rotateZ(rand()*3);
      g.translate(x+(rand()-.5)*.35,y,wfront+.12+rand()*.05);
      add(M.detail,g,['#345d2e','#456e32','#294d29','#557b38'][i%4]);
    }
  }
  for(let i=0;i<10;i++){
    const x=wx-2.3+i*.29,y=7.05-Math.sin(i*.8)*.18;
    const g=new THREE.OctahedronGeometry(.23,0);g.scale(1,.8,.25);g.translate(x,y,wfront+.16);add(M.detail,g,'#3d6530');
  }

  {
    const list=buckets.get(M.detail),n=list.length;
    for(let i=ivyStart;i<n;i++){
      const g=list[i].clone();
      const pos=g.attributes.position,nor=g.attributes.normal;
      for(let j=0;j<pos.count;j++){
        pos.setX(j,2*cx-pos.getX(j));
        nor.setX(j,-nor.getX(j));
      }
      // Reverse each triangle to preserve outward-facing winding.
      for(const attr of Object.values(g.attributes)){
        const size=attr.itemSize,arr=attr.array;
        for(let j=0;j<attr.count;j+=3)for(let k=0;k<size;k++){
          const a=(j+1)*size+k,b=(j+2)*size+k,t=arr[a];arr[a]=arr[b];arr[b]=t;
        }
      }
      g.computeBoundingSphere();g.computeBoundingBox();
      list.push(g);
    }
  }

  const forest=addEstateForest({group,M,add,box,cyl,circle,solid,WHITE,treeAllowed,
    existingLamps:[[-14.2,16.9],[-7.9,21.0],[7.9,21.0],[14.2,16.9],[-16.5,1],[16.8,1]]});

  for(const [mat,list] of buckets){
    if(!list.length)continue;
    const normalized=list.map(g=>{
      const q=g.index?g.toNonIndexed():g;
      q.clearGroups();
      // Match attribute layouts for reliable merging.
      for(const k of Object.keys(q.attributes))if(!['position','normal','uv','color'].includes(k))q.deleteAttribute(k);
      return q;
    });
    const geo=mergeGeometries(normalized,false);
    const mesh=new THREE.Mesh(geo,mat);
    mesh.name=mat.name;
    mesh.castShadow=mat!==M.grass&&mat!==M.drive&&mat!==M.water&&mat.name!=='Blackcard_Old_Stone_Loop_Path';
    mesh.receiveShadow=true;
    group.add(mesh);
  }

  const crestTex=new THREE.TextureLoader().load(crestUrl);
  crestTex.colorSpace=THREE.SRGBColorSpace;
  const crest=new THREE.Mesh(new THREE.PlaneGeometry(.78,.78),
    standard('Blackcard_Crest',{map:crestTex,transparent:true,alphaTest:.15,side:THREE.FrontSide,roughness:.45}));
  crest.name='Blackcard_Crest';
  crest.position.set(cx,7.72,porchFront+.99);
  // Mount on a small central plaque between the porch beam and windows.
  group.add(crest);

  const slot=new THREE.Group();slot.name='Blackcard_Tumnus_Statue';slot.position.set(0,1.71,fz);group.add(slot);
  const ready=new GLTFLoader().loadAsync(statueUrl).then(gltf=>{
    const statue=gltf.scene;
    let hasCrest=false;
    statue.traverse(o=>{if(o.name==='bookCrest')hasCrest=true;});
    const bb=new THREE.Box3().setFromObject(statue),size=bb.getSize(new THREE.Vector3()),c=bb.getCenter(new THREE.Vector3());
    const scale=2.15/(size.y||1);
    statue.scale.setScalar(scale);
    statue.position.set(-c.x*scale,-bb.min.y*scale,-c.z*scale);
    statue.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
    slot.add(statue);
    return group;
  });
  // Mouth location measured on the original golden Tumnus model, in statue-slot coordinates.
  const mouth=new THREE.Vector3(-.45,1.725,0);
  const streamGroup=new THREE.Group();streamGroup.name='Blackcard_Mouth_Water_Stream';group.add(streamGroup);
  let streamTex=null,splash=null,ripples=null;
  const landing=new THREE.Vector3();
  ready.then(()=>{
    group.updateMatrixWorld(true);
    // Intersect the same frontal projection used to identify the mouth.
    const origin=slot.localToWorld(new THREE.Vector3(mouth.x,mouth.y,3));
    const target=slot.localToWorld(new THREE.Vector3(mouth.x,mouth.y,0));
    const ray=new THREE.Raycaster(origin,target.sub(origin).normalize());
    const hits=ray.intersectObject(slot,true);
    if(hits.length)mouth.copy(slot.worldToLocal(hits[0].point.clone()));

    const start=slot.localToWorld(mouth.clone());
    group.worldToLocal(start);
    const end=new THREE.Vector3(start.x-1.45,.57,start.z+1.35);
    landing.copy(end);
    const curve=new THREE.CatmullRomCurve3([
      start.clone(),
      new THREE.Vector3(start.x-.20,start.y+.015,start.z+.18),
      new THREE.Vector3(start.x-.55,start.y-.12,start.z+.51),
      new THREE.Vector3(start.x-.90,start.y-.55,start.z+.84),
      new THREE.Vector3(start.x-1.20,start.y-1.40,start.z+1.12),
      end
    ],false,'centripetal');
    const c=document.createElement('canvas');c.width=32;c.height=128;
    const g=c.getContext('2d');g.fillStyle='rgba(150,220,235,.72)';g.fillRect(0,0,32,128);
    for(let i=0;i<18;i++){
      g.fillStyle=i%3?'rgba(235,255,255,.95)':'rgba(80,180,210,.9)';
      g.fillRect((i*11)%32,(i*29)%128,4,18+(i%4)*5);
    }
    streamTex=new THREE.CanvasTexture(c);streamTex.wrapS=streamTex.wrapT=THREE.RepeatWrapping;
    streamTex.colorSpace=THREE.SRGBColorSpace;
    const mat=new THREE.MeshBasicMaterial({name:'Blackcard_Flowing_Water',map:streamTex,transparent:true,opacity:.92,depthWrite:false,side:THREE.DoubleSide});
    const stream=new THREE.Mesh(new THREE.TubeGeometry(curve,40,.038,7,false),mat);
    stream.name='Blackcard_Water_From_Tumnus_Mouth';streamGroup.add(stream);

    const dropMat=new THREE.MeshBasicMaterial({color:0xd8f7ff,transparent:true,opacity:.9,depthWrite:false});
    splash=new THREE.InstancedMesh(new THREE.SphereGeometry(.045,5,4),dropMat,10);
    splash.name='Blackcard_Water_Splash';splash.frustumCulled=false;streamGroup.add(splash);
    ripples=[];
    for(let i=0;i<3;i++){
      const r=new THREE.Mesh(new THREE.RingGeometry(.8,1,32),new THREE.MeshBasicMaterial({color:0xc9f2f5,transparent:true,opacity:.7,depthWrite:false,side:THREE.DoubleSide}));
      r.rotation.x=-Math.PI/2;r.position.set(end.x,.575,end.z);r.name='Blackcard_Water_Ripple_'+(i+1);
      streamGroup.add(r);ripples.push(r);
    }
    streamGroup.userData.mouth=start.toArray();
  });
  const waterDummy=new THREE.Object3D();
  function update(time,camera){
    forest.update(time,camera);
    if(streamTex)streamTex.offset.y=-time*2.4;
    if(splash){
      for(let i=0;i<10;i++){
        const t=(time*1.8+i/10)%1,a=i*2.399;
        waterDummy.position.set(landing.x+Math.cos(a)*t*.38,landing.y+Math.sin(t*Math.PI)*.30,landing.z+Math.sin(a)*t*.38);
        waterDummy.scale.setScalar(1-t*.5);waterDummy.updateMatrix();splash.setMatrixAt(i,waterDummy.matrix);
      }
      splash.instanceMatrix.needsUpdate=true;
      ripples.forEach((r,i)=>{
        const t=(time*.85+i/3)%1;
        r.scale.setScalar(.10+t*.85);r.material.opacity=(1-t)*.75;
      });
    }
  }
  return {group,colliders,floors,ready,update,forest};
}
