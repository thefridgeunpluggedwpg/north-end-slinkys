// One reused canvas: yellow for approaching enemies, red for enemies that can hurt now.
export const THREAT_RANGE=20;
export const DANGER_RANGE=1.65;
const MAX=6,INK='#30204d';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;

export function isImmediateThreat(e,d){
 if(!e||e.dead>0||e.hp<=0)return false;
 return d<=THREAT_RANGE;
}

export function createThreatIndicators({enemies,player,game,camera}){
 const hud=document.getElementById('hud');
 const canvas=document.createElement('canvas');
 canvas.id='threat-indicators';canvas.setAttribute('aria-hidden','true');canvas.hidden=true;
 hud.prepend(canvas);
 const ctx=canvas.getContext('2d');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');

 const body=new Path2D('M20 0 L-7 -18 L-15 -13 L-4 0 L-15 13 L-7 18 Z');
 const shine=new Path2D('M15 0 L-6 -13 L-8 -11 L9 0 Z');

 const makeItem=()=>({x:0,y:0,ox:0,oy:0,angle:0,d:0,priority:0,side:0,count:0,attacking:false,danger:false,behind:false,edge:0,active:false});
 const candidates=[],groups=[];
 for(let i=0;i<32;i++)candidates.push(makeItem());
 for(let i=0;i<MAX;i++)groups.push(makeItem());
 let groupCount=0,placed=0;

 let obstacleEls=[],obstacles=[],obstacleCount=0;
 let w=0,h=0,dpr=0,small=false,rad=28;
 let L=0,R=0,T=0,B=0,cx=0,cy=0;
 let safeL=0,safeR=0,safeT=0,safeB=0;
 let dirty=true,lastMeasure=-1000,wasTouch=false;
 const invalidate=()=>{dirty=true;};
 addEventListener('resize',invalidate);
 document.addEventListener('fullscreenchange',invalidate);

 function measure(now){
  const nw=innerWidth,nh=innerHeight,nd=Math.min(devicePixelRatio||1,2);
  if(nw!==w||nh!==h||nd!==dpr){
   w=nw;h=nh;dpr=nd;
   canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
   dirty=true;
  }
  const touch=document.body.classList.contains('touch');
  if(!dirty&&touch===wasTouch&&now-lastMeasure<500)return;
  dirty=false;lastMeasure=now;wasTouch=touch;
  small=w<=600||h<=500;
  rad=small?25:34;
  const cs=getComputedStyle(hud);
  safeL=parseFloat(cs.paddingLeft)||0;safeR=parseFloat(cs.paddingRight)||0;
  safeT=parseFloat(cs.paddingTop)||0;safeB=parseFloat(cs.paddingBottom)||0;
  const m=rad+(small?5:10);
  L=safeL+m;R=w-safeR-m;T=safeT+m;B=h-safeB-m;
  cx=(L+R)/2;cy=(T+B)/2;
  if(!obstacleEls.length||(touch&&!obstacleEls.someTouch)){
   obstacleEls=[...document.querySelectorAll('#wavebox,#scorebox,#pause,#fs-hud,#healthbox,#ammobox'+(touch?',#touch button,#stick':''))];
   obstacleEls.someTouch=touch;
   while(obstacles.length<obstacleEls.length)obstacles.push({l:0,t:0,r:0,b:0});
  }
  obstacleCount=0;
  for(let i=0;i<obstacleEls.length;i++){
   const el=obstacleEls[i];
   if(!touch&&el.closest('#touch'))continue;
   const r=el.getBoundingClientRect();
   if(r.width<=0||r.height<=0)continue;
   const o=obstacles[obstacleCount++];
   o.l=r.left;o.t=r.top;o.r=r.right+3;o.b=r.bottom+3;
  }
 }

 // Camera-space and projected coordinates, without per-frame vector allocation.
 let px=0,py=0,depth=0;
 function project(x,y,z){
  const a=camera.matrixWorldInverse.elements,p=camera.projectionMatrix.elements;
  const vx=a[0]*x+a[4]*y+a[8]*z+a[12];
  const vy=a[1]*x+a[5]*y+a[9]*z+a[13];
  const vz=a[2]*x+a[6]*y+a[10]*z+a[14];
  depth=-vz;
  const qx=p[0]*vx+p[4]*vy+p[8]*vz+p[12];
  const qy=p[1]*vx+p[5]*vy+p[9]*vz+p[13];
  const qw=p[3]*vx+p[7]*vy+p[11]*vz+p[15];
  px=qx/(qw||-1e-6);py=qy/(qw||-1e-6);
 }
 function inside(e,height){
  project(e.x,(e.y||0)+height,e.z);
  return depth>camera.near&&px>=-1&&px<=1&&py>=-1&&py<=1;
 }
 function onScreen(e){
  return inside(e,.9)||inside(e,1.6)||inside(e,.25);
 }

 function blocked(x,y){
  if(x<L-.01||x>R+.01||y<T-.01||y>B+.01)return true;
  for(let i=0;i<obstacleCount;i++){
   const o=obstacles[i];
   if(x+rad>o.l&&x-rad<o.r&&y+rad>o.t&&y-rad<o.b)return true;
  }
  for(let i=0;i<placed;i++){
   const g=groups[i];
   if(g.active&&Math.abs(g.x-x)<rad*1.85&&Math.abs(g.y-y)<rad*1.85)return true;
  }
  return false;
 }

 function locate(g){
  const x=g.ox,y=g.oy;
  if(!blocked(x,y)){g.x=x;g.y=y;return true;}
  let best=Infinity,bx=0,by=0;
  // Prefer sliding along the same edge, preserving which way to turn.
  const vertical=g.edge===0||g.edge===1;
  const limit=vertical?B-T:R-L;
  for(let off=10;off<=limit;off+=10){
   for(let s=-1;s<=1;s+=2){
    const qx=vertical?x:x+s*off,qy=vertical?y+s*off:y;
    if(blocked(qx,qy))continue;
    if(!vertical&&g.side&&(qx<cx?-1:1)!==g.side)continue;
    // Behind threats favour moving upward, away from the lower touch controls.
    const score=off+(g.behind&&vertical&&s>0?3:0);
    if(score<best){best=score;bx=qx;by=qy;}
   }
   if(best<Infinity){g.x=bx;g.y=by;return true;}
  }
  // Otherwise move inward, still on the same side whenever possible.
  const step=small?12:18;
  for(let qy=T;qy<=B+step;qy+=step){
   for(let qx=L;qx<=R+step;qx+=step){
    const ax=Math.min(qx,R),ay=Math.min(qy,B);
    if(g.side&&(ax<cx?-1:1)!==g.side)continue;
    const score=(ax-x)*(ax-x)+(ay-y)*(ay-y);
    if(score>=best||blocked(ax,ay))continue;
    best=score;bx=ax;by=ay;
   }
  }
  if(best===Infinity)return false;
  g.x=bx;g.y=by;return true;
 }

 function merge(g,c){
  g.count+=c.count;
  if(c.attacking)g.attacking=true;
  if(c.danger)g.danger=true;
  if(c.d<g.d)g.d=c.d;
 }

 function clear(){
  if(!canvas.hidden){
   ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
   canvas.hidden=true;
  }
  groupCount=0;placed=0;
 }

 let bx0=0,by0=0,nx=0,ny=0,arcCenter=0;
 function update(hidden=false){
  if(hidden||game.mode!=='playing'){clear();return;}
  measure(performance.now());
  camera.updateMatrixWorld();
  const sin=Math.sin(player.yaw),cos=Math.cos(player.yaw);
  let n=0;
  for(let i=0;i<enemies.length;i++){
   const e=enemies[i];
   if(!e)continue;
   if(e.dead>0||e.hp<=0)continue;
   const dx=e.x-player.x,dz=e.z-player.z,dy=(e.y||0)-player.y;
   const d=Math.sqrt(dx*dx+dz*dz+(Math.abs(dy)>2?dy*dy:0));
   const attacking=e.attackAnim>0||!!e.aiming;
   const immediate=isImmediateThreat(e,d);
   if(!immediate||onScreen(e))continue;
   const horizontal=Math.sqrt(dx*dx+dz*dz);
   const danger=(horizontal<=DANGER_RANGE||(attacking&&horizontal<2))&&Math.abs(dy)<1.5;

   if(n===candidates.length)candidates.push(makeItem());
   const c=candidates[n++];
   const forward=-sin*dx-cos*dz,right=cos*dx-sin*dz;
   const side=right<-.05?-1:1;
   const behind=forward<0;
   c.d=d;c.count=1;c.attacking=attacking;c.behind=behind;
   c.danger=danger;
   c.priority=d-(danger?100:0);
   c.side=side;c.active=true;

   project(e.x,(e.y||0)+.9,e.z);
   let ux,uy;
   if(!behind&&depth>camera.near){
    // Extend the projected position from the centre of the view to the border.
    ux=px*w*.5;uy=-py*h*.5;
    if(Math.abs(px)<.12)c.side=0;
    else c.side=px<0?-1:1;
   }else if(!behind){
    // Looking sharply up or down can put an enemy behind the camera plane.
    const a=camera.matrixWorldInverse.elements;
    const vy=a[1]*dx+a[5]*(dy+.9-1.62)+a[9]*dz;
    ux=right;uy=vy>=0?-1:1;
    if(Math.abs(dx)+Math.abs(dz)<.01)ux=0;
   }else{
    const back=clamp(-forward/(Math.sqrt(dx*dx+dz*dz)||1),0,1);
    ux=side;uy=.1+.95*back;
    c.x=side<0?L:R;
    c.y=cy+(B-cy)*(.08+.62*back);
    c.ox=c.x;c.oy=c.y;c.edge=side<0?0:1;
    c.angle=Math.atan2(.12+.55*back,side);
    continue;
   }
   if(Math.abs(ux)+Math.abs(uy)<1e-6){ux=side;uy=0;}
   const hw=(R-L)/2,hh=(B-T)/2;
   const tx=Math.abs(ux)>1e-6?hw/Math.abs(ux):Infinity;
   const ty=Math.abs(uy)>1e-6?hh/Math.abs(uy):Infinity;
   const k=Math.min(tx,ty);
   c.x=c.ox=clamp(cx+ux*k,L,R);
   c.y=c.oy=clamp(cy+uy*k,T,B);
   c.edge=tx<=ty?(ux<0?0:1):(uy<0?2:3);
   c.angle=Math.atan2(uy,ux);
  }

  for(let i=1;i<n;i++){
   const c=candidates[i];let j=i-1;
   while(j>=0&&candidates[j].priority>c.priority){candidates[j+1]=candidates[j];j--;}
   candidates[j+1]=c;
  }

  groupCount=0;
  const mergeDist=small?Math.max(90,Math.min(w,h)*.32):170;
  for(let i=0;i<n;i++){
   const c=candidates[i];
   let target=-1,best=Infinity;
   for(let j=0;j<groupCount;j++){
    const g=groups[j],gx=g.ox-c.ox,gy=g.oy-c.oy,dd=gx*gx+gy*gy;
    if(g.side&&c.side&&g.side!==c.side)continue;
    if(dd<best){best=dd;target=j;}
   }
   if(target>=0&&best<=mergeDist*mergeDist){merge(groups[target],c);continue;}
   if(groupCount<MAX){
    const g=groups[groupCount++];
    g.x=c.x;g.y=c.y;g.ox=c.ox;g.oy=c.oy;g.angle=c.angle;g.d=c.d;
    g.priority=c.priority;g.side=c.side;g.count=c.count;g.attacking=c.attacking;
    g.danger=c.danger;g.behind=c.behind;g.edge=c.edge;g.active=true;
   }else if(target>=0){
    merge(groups[target],c);
   }else{
    // Six groups already exist, all on the opposite side. Keep the capped set
    // and reserve a marker for this side by combining the farthest group.
    // Find two groups on that same side and fold them together.
    let drop=groupCount-1,into=-1;
    for(let j=groupCount-2;j>=0;j--){
     if(!groups[j].side||!groups[drop].side||groups[j].side===groups[drop].side){into=j;break;}
    }
    if(into>=0){
     merge(groups[into],groups[drop]);
     const g=groups[drop];
     g.x=c.x;g.y=c.y;g.ox=c.ox;g.oy=c.oy;g.angle=c.angle;g.d=c.d;
     g.priority=c.priority;g.side=c.side;g.count=c.count;g.attacking=c.attacking;
     g.danger=c.danger;g.behind=c.behind;g.edge=c.edge;g.active=true;
    }
   }
  }

  placed=0;
  for(let i=0;i<groupCount;i++){
   const g=groups[i];
   g.active=false;
   // Avoid duplicating warnings when control avoidance pushes groups together.
   let overlap=-1;
   const ok=locate(g);
   if(!ok){
    let best=Infinity;
    for(let j=0;j<placed;j++){
     const o=groups[j],dd=(o.x-g.ox)*(o.x-g.ox)+(o.y-g.oy)*(o.y-g.oy);
     if((!o.side||!g.side||o.side===g.side)&&dd<best){best=dd;overlap=j;}
    }
    if(overlap>=0)merge(groups[overlap],g);
    continue;
   }
   g.active=true;
   if(placed!==i){groups[i]=groups[placed];groups[placed]=g;}
   placed++;
  }
  groupCount=placed;
  // Control avoidance can bring two crescents together; combine those on the same side.
  const sameEdge=small?Math.max(90,Math.min(w,h)*.32):170;
  for(let i=0;i<groupCount;i++){
   for(let j=i+1;j<groupCount;){
    const a=groups[i],b=groups[j];
    const dx=a.x-b.x,dy=a.y-b.y;
    if(a.edge===b.edge&&dx*dx+dy*dy<sameEdge*sameEdge){
     merge(a,b);
     groups[j]=groups[groupCount-1];groups[groupCount-1]=b;
     groupCount--;placed=groupCount;
    }else j++;
   }
  }
  if(!groupCount){clear();return;}

  if(canvas.hidden)canvas.hidden=false;
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  const now=reduced.matches?0:performance.now()*.001;
  const yellowWave=reduced.matches?.75:(.5+.5*Math.sin(now*6.2));
  const redWave=reduced.matches?.85:(.5+.5*Math.sin(now*8.2));

  // Rounded screen boundary, clockwise from the top edge.
  const pl=safeL+2,pt=safeT+2,pr=w-safeR-2,pb=h-safeB-2;
  const pc=Math.min(small?34:54,(pr-pl)/4,(pb-pt)/4);
  const ph=pr-pl-2*pc,pv=pb-pt-2*pc,pa=Math.PI*pc/2;
  const total=2*ph+2*pv+4*pa;

  function boundary(s){
   s=((s%total)+total)%total;
   let a;
   if(s<ph){bx0=pl+pc+s;by0=pt;nx=0;ny=1;return;}s-=ph;
   if(s<pa){a=-Math.PI/2+s/pc;nx=-Math.cos(a);ny=-Math.sin(a);bx0=pr-pc-nx*pc;by0=pt+pc-ny*pc;return;}s-=pa;
   if(s<pv){bx0=pr;by0=pt+pc+s;nx=-1;ny=0;return;}s-=pv;
   if(s<pa){a=s/pc;nx=-Math.cos(a);ny=-Math.sin(a);bx0=pr-pc-nx*pc;by0=pb-pc-ny*pc;return;}s-=pa;
   if(s<ph){bx0=pr-pc-s;by0=pb;nx=0;ny=-1;return;}s-=ph;
   if(s<pa){a=Math.PI/2+s/pc;nx=-Math.cos(a);ny=-Math.sin(a);bx0=pl+pc-nx*pc;by0=pb-pc-ny*pc;return;}s-=pa;
   if(s<pv){bx0=pl;by0=pb-pc-s;nx=1;ny=0;return;}s-=pv;
   a=Math.PI+Math.min(s,pa)/pc;nx=-Math.cos(a);ny=-Math.sin(a);bx0=pl+pc-nx*pc;by0=pt+pc-ny*pc;
  }

  function crescent(length,inner,outer,bow){
   ctx.beginPath();
   for(let k=0;k<=24;k++){
    const t=k/12-1;
    const bulge=1-t*t;
    boundary(arcCenter+t*length*.5);
    const off=outer+bow*t*t;
    if(k===0)ctx.moveTo(bx0+nx*off,by0+ny*off);
    else ctx.lineTo(bx0+nx*off,by0+ny*off);
   }
   for(let k=23;k>=0;k--){
    const t=k/12-1;
    const bulge=(1-t*t)*(1-.15*t*t);
    boundary(arcCenter+t*length*.5);
    const off=outer+bow*t*t+inner*bulge;
    ctx.lineTo(bx0+nx*off,by0+ny*off);
   }
   ctx.closePath();ctx.fill();
  }

  ctx.lineJoin='round';ctx.lineCap='round';
  for(let i=groupCount-1;i>=0;i--){
   const g=groups[i];
   const near=g.danger?1:clamp(1-(g.d-DANGER_RANGE)/(THREAT_RANGE-DANGER_RANGE),0,.85);
   const pulse=g.danger?redWave:yellowWave;
   const alpha=g.danger?(.72+.28*pulse):((.30+.70*pulse)*(.72+.28*near));
   const color=g.danger?'#ff1744':'#ffe600';

   // Keep the crescent beside its small arrow when controls force the arrow to move.
   if(g.edge===2)arcCenter=clamp(g.x,pl+pc,pr-pc)-(pl+pc);
   else if(g.edge===1)arcCenter=ph+pa+clamp(g.y,pt+pc,pb-pc)-(pt+pc);
   else if(g.edge===3)arcCenter=ph+2*pa+pv+(pr-pc-clamp(g.x,pl+pc,pr-pc));
   else arcCenter=2*ph+3*pa+pv+(pb-pc-clamp(g.y,pt+pc,pb-pc));

   const limit=Math.min(w,h);
   const length=(small?112:172)+ (small?66:100)*near;
   const len=Math.min(length,limit*.72);
   const thickness=(small?12:16)+(small?12:16)*near;
   const bow=(small?15:22);

   ctx.setTransform(dpr,0,0,dpr,0,0);
   ctx.fillStyle=color;
   // Layered soft glow, tapering toward both ends of the crescent.
   for(let layer=7;layer>=1;layer--){
    ctx.globalAlpha=alpha*(g.danger?.065:.052);
    crescent(Math.min(len*(1+layer*.05),limit),thickness+layer*(small?6:9),0,bow*.5);
   }
   // Dark comic-ink edge keeps the colour readable against bright scenery.
   ctx.globalAlpha=alpha*.65;ctx.fillStyle=INK;
   crescent(len+6,thickness+5,1.5,bow);
   ctx.globalAlpha=alpha;ctx.fillStyle=color;
   crescent(len,thickness,3,bow);
   ctx.globalAlpha=alpha*.48;ctx.fillStyle=g.danger?'#ffb0bc':'#fffbd1';
   crescent(len*.70,Math.max(2,thickness*.18),4,bow*.5);

   // Small secondary arrow follows the crescent, avoiding touch controls.
   const scale=(small?.43:.53)+near*(small?.10:.12);
   const nudge=reduced.matches?0:pulse;
   const x=g.x+Math.cos(g.angle)*nudge,y=g.y+Math.sin(g.angle)*nudge;
   ctx.setTransform(dpr,0,0,dpr,0,0);
   ctx.translate(x,y);ctx.rotate(g.angle);ctx.scale(scale,scale);
   ctx.globalAlpha=g.danger?1:Math.max(.55,alpha);
   ctx.lineWidth=6;ctx.strokeStyle=INK;ctx.stroke(body);
   ctx.fillStyle=color;ctx.fill(body);
   ctx.fillStyle='#fff8df';ctx.fill(shine);

  }
  ctx.globalAlpha=1;ctx.setTransform(1,0,0,1,0,0);
 }
  return {update,snapshot(){
  return groups.slice(0,groupCount).map(g=>({x:g.x,y:g.y,angle:g.angle,d:g.d,count:g.count,side:g.side,attacking:g.attacking,danger:g.danger,behind:g.behind,radius:rad}));
 }};
}
