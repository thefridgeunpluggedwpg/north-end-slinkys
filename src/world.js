import { buildBlackcardMansion } from './blackcard-mansion.js';
import { installCulling } from './culling.js';
import { MANSION_SITE } from './mansion-site.js';
import * as THREE from 'three';
import { buildBlock, LAYOUT } from './block.js';
import { buildNeighbourhood } from './neighbourhood.js';
import { applyPolish } from './polish.js';
import { createSky } from './sky.js';
import { buildVista } from './vista.js';
import { createBoundary, northEndExits } from './boundary.js';
const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const quality = params.get('q') || (isTouch || Math.min(innerWidth, innerHeight) < 500 ? 'low' : 'high');
const low = quality === 'low';
import { skyTexture } from './textures.js';
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
const BASE_PR = low ? Math.min(devicePixelRatio, 1.0) : Math.min(devicePixelRatio, 1.25);
let pixelRatio = BASE_PR;
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // softens the stair-stepped shadow edges
renderer.shadowMap.autoUpdate = false; // static shadows redrawn only when something moves
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const sky = skyTexture();
scene.environment = pmrem.fromEquirectangular(sky).texture;
scene.environmentIntensity = 0.85;
scene.background = sky;
scene.fog = new THREE.Fog(0xd8c2a6, low ? 70 : 100, low ? 210 : 280);
const camera = new THREE.PerspectiveCamera(innerHeight > innerWidth ? 68 : 55, innerWidth / innerHeight, 0.1, 600);

// late-afternoon sun, low and warm
const sun = new THREE.DirectionalLight(0xffc890, 3.4);
sun.position.set(-45, 30, 22); sun.castShadow = true;
const SM = low ? 1024 : 1536;
sun.shadow.mapSize.set(SM, SM);
Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 160 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.035;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0x8ea9d0, 0x5a4a38, 0.75));

const block = buildBlock(scene, { seed: Number(params.get('seed')) || 1907, quality });
const hood = buildNeighbourhood(scene, block, { seed: Number(params.get('seed')) || 1907, quality });


const colliders = block.colliders;
// world boundary: keep the car on the drivable area loosely (outer grass edge)
const BX = LAYOUT.boundX, BZ = LAYOUT.boundZ;
colliders.push({ type: 'box', kind: 'perimeter', x: 0, z: BZ, hw: BX + 2, hd: 1 }, { type: 'box', kind: 'perimeter', x: 0, z: -BZ, hw: BX + 2, hd: 1 }, { type: 'box', kind: 'perimeter', x: BX, z: 0, hw: 1, hd: BZ + 2 }, { type: 'box', kind: 'perimeter', x: -BX, z: 0, hw: 1, hd: BZ + 2 });
// keep every driving surface clear: clip collider parts that spill onto roads, intersections or back lanes
{
  const L = LAYOUT;
  const END_Z = L.outerCrossZ + L.crossHalf + 14, END_X = L.sideX + 46;
  const roads = [];
  for (const xc of [-L.sideX, 0, L.sideX]) roads.push({ x0: xc - L.roadHalf, x1: xc + L.roadHalf, z0: -END_Z, z1: END_Z });
  for (const zc of [-L.outerCrossZ, -L.crossZ, L.crossZ, L.outerCrossZ]) roads.push({ x0: -END_X, x1: END_X, z0: zc - L.crossHalf, z1: zc + L.crossHalf });
  for (const lx of [-L.sideX - L.laneX, -L.laneX, L.laneX, L.sideX + L.laneX]) roads.push({ x0: lx - L.laneHalf, x1: lx + L.laneHalf, z0: -(END_Z - 6), z1: END_Z - 6 });
  const out = [];
  for (const c of colliders) {
    if (c.kind === 'perimeter') { out.push(c); continue; }
    if (c.type === 'circle') {
      // bins / small props sitting on a lane edge: drop the collider if it stands on the driving surface
      const onRoad = roads.some(r => c.x > r.x0 - c.r * 0.5 && c.x < r.x1 + c.r * 0.5 && c.z > r.z0 && c.z < r.z1);
      if (!onRoad) out.push(c);
      continue;
    }
    let pieces = [{ x0: c.x - c.hw, x1: c.x + c.hw, z0: c.z - c.hd, z1: c.z + c.hd }];
    for (const r of roads) {
      const next = [];
      for (const b of pieces) {
        if (b.x0 >= r.x1 || b.x1 <= r.x0 || b.z0 >= r.z1 || b.z1 <= r.z0) { next.push(b); continue; }
        if (b.x0 < r.x0) next.push({ ...b, x1: r.x0 });
        if (b.x1 > r.x1) next.push({ ...b, x0: r.x1 });
        const ix0 = Math.max(b.x0, r.x0), ix1 = Math.min(b.x1, r.x1);
        if (b.z0 < r.z0) next.push({ x0: ix0, x1: ix1, z0: b.z0, z1: r.z0 });
        if (b.z1 > r.z1) next.push({ x0: ix0, x1: ix1, z0: r.z1, z1: b.z1 });
      }
      pieces = next;
    }
    for (const b of pieces) {
      if (b.x1 - b.x0 < 0.05 || b.z1 - b.z0 < 0.05) continue;
      out.push({ ...c, x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, hw: (b.x1 - b.x0) / 2, hd: (b.z1 - b.z0) / 2 });
    }
  }
  colliders.length = 0;
  colliders.push(...out);
}
// Keep both trunks and their full canopies clear of every overhead wire corridor.
function treeAllowed(lx,lz,radius){
 const co=Math.cos(MANSION_SITE.ry),si=Math.sin(MANSION_SITE.ry);
 const x=MANSION_SITE.x+co*lx+si*lz;
 const z=MANSION_SITE.z-si*lx+co*lz;
 for(const xc of [-LAYOUT.sideX,0,LAYOUT.sideX]){
  if(Math.abs(x-(xc+LAYOUT.roadHalf+1))<radius+2)return false;
 }
 for(const zc of [-LAYOUT.outerCrossZ,-LAYOUT.crossZ,LAYOUT.crossZ,LAYOUT.outerCrossZ]){
  if(Math.abs(z-(zc-LAYOUT.crossHalf-1))<radius+2)return false;
 }
 return true;
}
const mansion = buildBlackcardMansion({treeAllowed});
mansion.group.position.set(MANSION_SITE.x, 0, MANSION_SITE.z);
mansion.group.rotation.y = MANSION_SITE.ry;
scene.add(mansion.group);
const floors = [];
function siteTransform(c) {
 const co=Math.cos(MANSION_SITE.ry),si=Math.sin(MANSION_SITE.ry);
 const out={...c,x:MANSION_SITE.x+co*c.x+si*c.z,z:MANSION_SITE.z-si*c.x+co*c.z};
 if(c.type!=='circle'){out.hw=c.hd;out.hd=c.hw;}
 return out;
}
colliders.push(...mansion.colliders.map(siteTransform));
floors.push(...mansion.floors.map(siteTransform));

const skyFx=createSky({scene,sunDirection:sun.position.clone(),low});
const vista=buildVista(scene,{bounds:{x:LAYOUT.boundX,z:LAYOUT.boundZ},low});
const boundary=createBoundary({bounds:{x:124,z:214},exits:northEndExits(),margin:7});
boundary.addBarricades(scene,{low});
const polish=applyPolish({renderer,scene,camera,block,carModel:new THREE.Group(),low,sun});
skyFx.applyFog(scene);
installCulling({renderer,scene,camera,block,hood,mansion,sun,low});
export {canvas,renderer,scene,camera,sun,block,hood,colliders,low,polish,isTouch,params,LAYOUT};



export { floors, mansion, skyFx, vista, boundary };
