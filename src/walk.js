export const HEIGHTS = { house: 11, garage: 4, fence: 1.65, tree: 7, pole: 7, bin: 1.1, hydrant: .9, perimeter: 30 };

export function createWalk(colliders, floors = [], bounds = { x: 124, z: 214 }) {
  const CELL = 8, cells = new Map();
  const key = (i, j) => (i + 1000) * 3000 + (j + 1000);
  for (const c of colliders) {
    const ex = c.type === 'circle' ? c.r : c.hw, ez = c.type === 'circle' ? c.r : c.hd;
    if (c.h === undefined) c.h = HEIGHTS[c.kind] ?? 2;
    for (let i = Math.floor((c.x-ex)/CELL); i <= Math.floor((c.x+ex)/CELL); i++)
      for (let j = Math.floor((c.z-ez)/CELL); j <= Math.floor((c.z+ez)/CELL); j++) {
        const k=key(i,j); if(!cells.has(k))cells.set(k,[]);cells.get(k).push(c);
      }
  }
  function near(x0,z0,x1,z1,out=[]) {
    out.length=0;
    for(let i=Math.floor(x0/CELL);i<=Math.floor(x1/CELL);i++)
      for(let j=Math.floor(z0/CELL);j<=Math.floor(z1/CELL);j++) {
        const a=cells.get(key(i,j));
        if(a)for(const c of a)if(!out.includes(c))out.push(c);
      }
    return out;
  }
  const tmp=[];
  function blocked(x,z,r=.35) {
    if(Math.abs(x)>bounds.x-r-1 || Math.abs(z)>bounds.z-r-1)return true;
    for(const c of near(x-r,z-r,x+r,z+r,tmp)) {
      if(c.type==='circle') { if(Math.hypot(x-c.x,z-c.z)<c.r+r)return true; }
      else {
        const dx=x-Math.max(c.x-c.hw,Math.min(c.x+c.hw,x));
        const dz=z-Math.max(c.z-c.hd,Math.min(c.z+c.hd,z));
        if(dx*dx+dz*dz<r*r || (r===0 && Math.abs(x-c.x)<=c.hw && Math.abs(z-c.z)<=c.hd))return true;
      }
    }
    return false;
  }
  function ground(x,z) {
    let h=0;
    for(const f of floors)if(Math.abs(x-f.x)<=f.hw && Math.abs(z-f.z)<=f.hd)h=Math.max(h,f.h);
    return h;
  }
  function move(p,dx,dz,r=.35) {
    const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.22));
    for(let s=0;s<n;s++) {
      p.x+=dx/n;p.z+=dz/n;
      for(let it=0;it<3;it++) {
        let hit=false;
        for(const c of near(p.x-r,p.z-r,p.x+r,p.z+r,tmp)) {
          if(c.type==='circle') {
            const ax=p.x-c.x,az=p.z-c.z,d=Math.hypot(ax,az),m=c.r+r;
            if(d<m){if(d>1e-6){p.x=c.x+ax/d*m;p.z=c.z+az/d*m;}else p.x=c.x+m;hit=true;}
          } else {
            const qx=Math.max(c.x-c.hw,Math.min(c.x+c.hw,p.x));
            const qz=Math.max(c.z-c.hd,Math.min(c.z+c.hd,p.z));
            const ax=p.x-qx,az=p.z-qz,d2=ax*ax+az*az;
            if(d2>=r*r)continue;
            hit=true;
            if(d2>1e-10){const d=Math.sqrt(d2);p.x=qx+ax/d*r;p.z=qz+az/d*r;}
            else {
              const l=p.x-(c.x-c.hw),rr=c.x+c.hw-p.x,t=p.z-(c.z-c.hd),b=c.z+c.hd-p.z;
              const m=Math.min(l,rr,t,b);
              if(m===l)p.x=c.x-c.hw-r;else if(m===rr)p.x=c.x+c.hw+r;else if(m===t)p.z=c.z-c.hd-r;else p.z=c.z+c.hd+r;
            }
          }
        }
        if(!hit)break;
      }
    }
    p.x=Math.max(-bounds.x+1+r,Math.min(bounds.x-1-r,p.x));
    p.z=Math.max(-bounds.z+1+r,Math.min(bounds.z-1-r,p.z));
  }
  function clear(x0,z0,x1,z1,r=.35) {
    const n=Math.ceil(Math.hypot(x1-x0,z1-z0)/.4);
    for(let i=1;i<=n;i++){const t=i/n;if(blocked(x0+(x1-x0)*t,z0+(z1-z0)*t,r))return false;}
    return true;
  }
  // First intersection with solid world geometry or the ground.
  function ray(o,d,max=140) {
    let best=max;
    if(d.y< -1e-6 && o.y>=0)best=Math.min(best,-o.y/d.y);
    const seen=new Set();
    const test=c=>{
      if(seen.has(c))return;seen.add(c);
      let a=0,b=best;
      if(c.type==='circle'){
        const ox=o.x-c.x,oz=o.z-c.z,A=d.x*d.x+d.z*d.z,C=ox*ox+oz*oz-c.r*c.r;
        if(A<1e-9){if(C>0)return;}
        else{
          const B=2*(ox*d.x+oz*d.z),disc=B*B-4*A*C;
          if(disc<0)return;
          const q=Math.sqrt(disc);a=Math.max(a,(-B-q)/(2*A));b=Math.min(b,(-B+q)/(2*A));
        }
      }else{
        for(const [p,v,lo,hi] of [[o.x,d.x,c.x-c.hw,c.x+c.hw],[o.z,d.z,c.z-c.hd,c.z+c.hd]]){
          if(Math.abs(v)<1e-9){if(p<lo||p>hi)return;}
          else{let t0=(lo-p)/v,t1=(hi-p)/v;if(t0>t1)[t0,t1]=[t1,t0];a=Math.max(a,t0);b=Math.min(b,t1);if(a>b)return;}
        }
      }
      if(Math.abs(d.y)<1e-9){if(o.y<0||o.y>c.h)return;}
      else{let t0=-o.y/d.y,t1=(c.h-o.y)/d.y;if(t0>t1)[t0,t1]=[t1,t0];a=Math.max(a,t0);b=Math.min(b,t1);}
      if(a<=b && a>=0 && a<best)best=a;
    };
    const cellSeen=new Set();
    for(let t=0;t<=Math.min(max,best+8);t+=2){
      const x=o.x+d.x*t,z=o.z+d.z*t;
      const i=Math.floor(x/CELL),j=Math.floor(z/CELL),k=key(i,j);
      if(!cellSeen.has(k)){
        cellSeen.add(k);
        // Include neighbouring cells so a diagonal step cannot skip a corner.
        for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++){
          const arr=cells.get(key(i+di,j+dj));if(arr)for(const c of arr)test(c);
        }
      }
      if(t>best)break;
    }
    // Sampled walking floors (mansion steps and porch).
    for(const f of floors){
      let a=0,b=best,ok=true;
      for(const [p,v,lo,hi] of [[o.x,d.x,f.x-f.hw,f.x+f.hw],[o.y,d.y,0,f.h],[o.z,d.z,f.z-f.hd,f.z+f.hd]]){
        if(Math.abs(v)<1e-9){if(p<lo||p>hi){ok=false;break;}}
        else{let t0=(lo-p)/v,t1=(hi-p)/v;if(t0>t1)[t0,t1]=[t1,t0];a=Math.max(a,t0);b=Math.min(b,t1);if(a>b){ok=false;break;}}
      }
      if(ok&&a<best)best=a;
    }
    return best;
  }
  // Shared navigation flow field toward the player.
  const S=1.5, minX=-Math.ceil(bounds.x)-3,minZ=-Math.ceil(bounds.z)-3;
  const W=Math.ceil((bounds.x*2+6)/S)+1,H=Math.ceil((bounds.z*2+6)/S)+1;
  const walls=new Uint8Array(W*H),dist=new Uint32Array(W*H),queue=new Int32Array(W*H);
  const cx=i=>minX+(i%W+.5)*S,cz=i=>minZ+(Math.floor(i/W)+.5)*S;
  for(let i=0;i<W*H;i++)walls[i]=blocked(cx(i),cz(i),.43)?1:0;
  function cell(x,z){
    const i=Math.floor((x-minX)/S),j=Math.floor((z-minZ)/S);
    if(i<0||j<0||i>=W||j>=H)return -1;
    return j*W+i;
  }
  function nearest(x,z){
    const c=cell(x,z);
    if(c>=0&&!walls[c])return c;
    let best=-1,bd=Infinity;
    const i=Math.floor((x-minX)/S),j=Math.floor((z-minZ)/S);
    for(let rr=1;rr<=4&&best<0;rr++)for(let dj=-rr;dj<=rr;dj++)for(let di=-rr;di<=rr;di++){
      const a=i+di,b=j+dj;if(a<0||b<0||a>=W||b>=H)continue;
      const n=b*W+a;if(walls[n])continue;
      const d=(cx(n)-x)**2+(cz(n)-z)**2;if(d<bd){bd=d;best=n;}
    }
    return best;
  }
  const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  // The grid samples only cell centres. Check the short gap between cells too,
  // because a thin fence can sit entirely between two open centres.
  const edgeKnown=new Uint8Array(W*H),edgeOpen=new Uint8Array(W*H);
  function edge(c,n,k){
    const bit=1<<k;
    if(!(edgeKnown[c]&bit)){
      const x0=cx(c),z0=cz(c),x1=cx(n),z1=cz(n);
      let open=!walls[n]&&!walls[c];
      for(let q=1;q<12&&open;q++)if(blocked(x0+(x1-x0)*q/12,z0+(z1-z0)*q/12,.32))open=false;
      edgeKnown[c]|=bit;if(open)edgeOpen[c]|=bit;
    }
    return (edgeOpen[c]&bit)!==0;
  }
  function route(x,z){const c=nearest(x,z);return c>=0&&dist[c]!==0xffffffff?dist[c]*S:Infinity;}
  function update(x,z){
    dist.fill(0xffffffff);
    const start=nearest(x,z);if(start<0)return;
    let head=0,tail=0;queue[tail++]=start;dist[start]=0;
    while(head<tail){
      const c=queue[head++],i=c%W;
      for(let k=0;k<8;k++){
        const [di,dj]=dirs[k];
        if((di<0&&i===0)||(di>0&&i===W-1))continue;
        const n=c+di+dj*W;if(n<0||n>=W*H||walls[n]||dist[n]!==0xffffffff)continue;
        if(di&&dj&&(walls[c+di]||walls[c+dj*W]))continue;
        if(!edge(c,n,k))continue;
        dist[n]=dist[c]+1;queue[tail++]=n;
      }
    }
  }
  function reachable(x,z){const c=nearest(x,z);return c>=0&&dist[c]!==0xffffffff;}
  function next(e,target){
    if(clear(e.x,e.z,target.x,target.z,.4))return target;
    let c=nearest(e.x,e.z);
    if(c<0)return target;
    let chosen=c;
    for(let step=0;step<3;step++){
      let best=c,bd=dist[c];
      const i=c%W;
      for(let k=0;k<8;k++){
        const [di,dj]=dirs[k];
        if((di<0&&i===0)||(di>0&&i===W-1))continue;
        const n=c+di+dj*W;if(n<0||n>=W*H||walls[n])continue;
        if(di&&dj&&(walls[c+di]||walls[c+dj*W]))continue;
        if(!edge(c,n,k))continue;
        if(dist[n]<bd){bd=dist[n];best=n;}
      }
      if(best===c)break;
      if(step>0&&!clear(e.x,e.z,cx(best),cz(best),.36))break;
      c=best;chosen=best;
    }
    return {x:cx(chosen),z:cz(chosen)};
  }
  function addCollider(c){
    const ex=c.type==='circle'?c.r:c.hw,ez=c.type==='circle'?c.r:c.hd;
    for(let i=Math.floor((c.x-ex)/CELL);i<=Math.floor((c.x+ex)/CELL);i++)
      for(let j=Math.floor((c.z-ez)/CELL);j<=Math.floor((c.z+ez)/CELL);j++){
        const k=key(i,j);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(c);
      }
    for(let i=0;i<W*H;i++)if(!walls[i]&&Math.abs(cx(i)-c.x)<ex+2&&Math.abs(cz(i)-c.z)<ez+2&&blocked(cx(i),cz(i),.43))walls[i]=1;
    for(let i=0;i<W*H;i++)if(Math.abs(cx(i)-c.x)<ex+4&&Math.abs(cz(i)-c.z)<ez+4){edgeKnown[i]=0;edgeOpen[i]=0;}
  }
  return {blocked,ground,move,clear,ray,update,reachable,next,nearest,addCollider,route};
}
