import * as THREE from 'three';

// Comic labels over the last few visible enemies in a wave.
export function createEnemyMarkers({enemies,player,game,camera}){
 const layer=document.createElement('div');
 layer.id='enemy-markers';layer.hidden=true;layer.setAttribute('aria-hidden','true');
 document.getElementById('hud').prepend(layer);
 const nodes=[];
 for(let i=0;i<3;i++){
  const el=document.createElement('div');
  el.className='enemy-marker';el.hidden=true;
  el.innerHTML='<svg class="em-arrow" viewBox="0 0 48 48"><path d="M24 3 43 29 30 27 31 43 17 43 18 27 5 29Z" fill="currentColor" stroke="#30204d" stroke-width="3.5" stroke-linejoin="round"/></svg><span class="em-label"><b></b> <span></span></span>';
  layer.appendChild(el);
  nodes.push({el,arrow:el.querySelector('svg'),name:el.querySelector('b'),dist:el.querySelector('.em-label span')});
 }
 const v=new THREE.Vector3();
 function update(left,hidden=false){
  const live=enemies.filter(e=>e&&e.dead<=0);
  const show=!hidden&&game.mode==='playing'&&game.wave>0&&left>0&&left<=3&&live.length>0;
  layer.hidden=!show;
  if(!show){for(const n of nodes)n.el.hidden=true;return;}
  camera.updateMatrixWorld(true);
  const w=window.innerWidth,h=window.innerHeight;
  const small=w<=600||h<=500;
  const leftEdge=small?58:76,rightEdge=w-leftEdge;
  const top=small?62:112,bottom=h-(small?98:92);
  const cx=w/2,cy=(top+bottom)/2;
  live.sort((a,b)=>Math.hypot(a.x-player.x,a.z-player.z)-Math.hypot(b.x-player.x,b.z-player.z));
  const placed=[];
  const selectors='#wavebox,#scorebox,#pause,#fs-hud,#healthbox,#ammobox'+(document.body.classList.contains('touch')?',#touch button,#stick':'');
  const avoid=[...document.querySelectorAll(selectors)].filter(el=>getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden').map(el=>el.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0);
  nodes.forEach((n,i)=>{
   const e=live[i];
   n.el.hidden=!e;
   if(!e)return;
   const dx=e.x-player.x,dz=e.z-player.z,d=Math.hypot(dx,dz);
   v.set(e.x,e.y+2.55,e.z).applyMatrix4(camera.matrixWorldInverse);
   const behind=v.z>=0;
   const camX=v.x,camY=v.y;
   v.set(e.x,e.y+2.55,e.z).project(camera);
   let x=(v.x*.5+.5)*w,y=(-v.y*.5+.5)*h;
   const onScreen=!behind&&x>=leftEdge&&x<=rightEdge&&y>=top&&y<=bottom;
   // The threat chevrons handle immediate off-screen enemies. Don't point to
   // distant off-screen stragglers or duplicate a nearby threat indicator.
   n.el.hidden=!onScreen;
   if(!onScreen)return;
   let angle=180;
   if(!onScreen){
    const forward=dx*-Math.sin(player.yaw)+dz*-Math.cos(player.yaw);
    const right=dx*Math.cos(player.yaw)-dz*Math.sin(player.yaw);
    let ux,uy;
    if(!behind&&(x<leftEdge||x>rightEdge||y<top||y>bottom)){
      ux=x-cx;uy=y-cy;
    }else{
      ux=right;uy=Math.abs(right)<1e-6?1:Math.max(.35,Math.abs(forward)*.18);
      // Keep the horizontal direction dominant for enemies behind the player.
      uy=Math.sign(uy)*(Math.hypot(right,forward)*.55);
    }
    if(behind&&Math.abs(right)<.05){ux=0;uy=1;}
    if(Math.abs(ux)+Math.abs(uy)<1e-6){ux=camX;uy=-camY||1;}
    const hw=(rightEdge-leftEdge)/2,hh=(bottom-top)/2;
    const scale=Math.min(Math.abs(ux)>1e-6?hw/Math.abs(ux):Infinity,Math.abs(uy)>1e-6?hh/Math.abs(uy):Infinity);
    x=cx+ux*scale;y=cy+uy*scale;
    angle=Math.atan2(ux,-uy)*180/Math.PI;
   }
   // Keep labels separate from each other and from existing HUD and controls.
   const gapX=small?94:116,gapY=small?47:57;
   const blockedAt=(px,py)=>{
    if(px<gapX/2||px>w-gapX/2||py<gapY/2||py>h-gapY/2)return true;
    if(placed.some(p=>Math.abs(p.x-px)<(gapX-4)&&Math.abs(p.y-py)<(gapY-4)))return true;
    const shift=onScreen?-gapY*.35:0;
    return avoid.some(r=>px+gapX/2>r.left&&px-gapX/2<r.right&&py+shift+gapY/2>r.top&&py+shift-gapY/2<r.bottom);
   };
   if(blockedAt(x,y)){
    let found=false;
    for(let ring=1;ring<=8&&!found;ring++){
     const candidates=[];
     for(let k=0;k<16;k++){
       const a=k*Math.PI/8,rr=ring*16;
       const px=x+Math.cos(a)*rr,py=y+Math.sin(a)*rr;
       if(!blockedAt(px,py))candidates.push({x:px,y:py,score:Math.hypot(px-cx,py-cy)});
     }
     if(candidates.length){candidates.sort((a,b)=>a.score-b.score);x=candidates[0].x;y=candidates[0].y;found=true;}
    }
   }
   placed.push({x,y});
   n.el.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px) translate(-50%,'+(onScreen?'-85%':'-50%')+')';
   n.arrow.style.transform='rotate('+Math.round(angle)+'deg)';
   n.el.classList.toggle('on-screen',onScreen);
   const name=e.type==='zombie'?'ZOMBIE':'SLINKY';
   if(n.name.textContent!==name)n.name.textContent=name;
   const dist=Math.round(d)+' m';
   if(n.dist.textContent!==dist)n.dist.textContent=dist;
  });
 }
 return {update};
}
