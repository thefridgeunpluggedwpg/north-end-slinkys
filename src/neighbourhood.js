import { inMansionSite, SITE_BOUNDS } from './mansion-site.js';
// Expanded North End neighbourhood: repeats the hero street's layout rules (boulevard, sidewalk,
// front yards, houses, back yards, back lane) across a 3 x 3 block grid so the whole play area
// looks and drives like the main street. Everything repeated is GPU-instanced with per-instance
// colour variants, split into spatial chunks so off-screen blocks are frustum-culled.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from './rng.js';
import { LAYOUT } from './block.js';
import { openGable, gableSiding, shingleUV, applyRoofUVShader, SIDING_TILE } from './roofs.js';
import { buildZones, makePlacer, buildCartMeshes } from './placement.js';
import { asphaltTextures, concreteTexture, grassTexture, sidingTexture, shingleTexture, foundationTexture, leafTexture, barkTexture } from './textures.js';

const L = LAYOUT;
const SIDE_X = L.sideX;            // 74
const OUTER_Z = L.outerCrossZ;     // 193.5
const NS = [-SIDE_X, 0, SIDE_X];                 // north-south street centre lines
const EW = [-OUTER_Z, -L.crossZ, L.crossZ, OUTER_Z]; // east-west street centre lines
const LANE_X = [-SIDE_X - L.laneX, -L.laneX, L.laneX, SIDE_X + L.laneX]; // back lanes: -111,-37,37,111
const ROAD_END_Z = OUTER_Z + L.crossHalf + 14;   // NS streets end here
const ROAD_END_X = SIDE_X + 46;                  // EW streets end here

// ---------- instancing with spatial chunks ----------
class Instancer {
  constructor() { this.kinds = new Map(); }
  kind(name, geo, mat, cast = true) { if (!this.kinds.has(name)) this.kinds.set(name, { geo, mat, cast, chunks: new Map() }); return name; }
  add(name, m, color = null, chunk = null) {
    const k = this.kinds.get(name);
    const key = chunk ?? ((m.elements[12] < 0 ? 'w' : 'e') + (m.elements[14] < 0 ? 's' : 'n'));
    if (!k.chunks.has(key)) k.chunks.set(key, []);
    k.chunks.get(key).push([m.clone(), color]);
  }
  build(target) {
    let meshes = 0, instances = 0;
    for (const [name, k] of this.kinds) {
      for (const list of k.chunks.values()) {
        const im = new THREE.InstancedMesh(k.geo, k.mat, list.length);
        list.forEach(([m, c], i) => { im.setMatrixAt(i, m); if (c) im.setColorAt(i, c); });
        im.castShadow = k.cast; im.receiveShadow = true;
        im.computeBoundingSphere();
        im.name = name;
        target.add(im); meshes++; instances += list.length;
      }
    }
    return { meshes, instances };
  }
}

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
function mat4(x, y, z, ry, sx, sy, sz, rx = 0, rz = 0) {
  _e.set(rx, ry, rz); _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

// scale box UVs so a unit box carries metre-ish UVs for an average-sized part
function boxUV(w, h, d, scale) {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const uv = g.attributes.uv;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0] / scale, uv.getY(i) * dims[f][1] / scale);
  }
  return g;
}
function gableUnit() {
  // width 1 along X, depth 1 along Z, rise 1, base at y=0. Open ends (no shingled caps).
  return openGable(1, 1, 1);
}
function hipUnit() {
  const W = 0.5, D = 0.5, h = 1, ridge = 0.18;
  const p = [];
  const quad = (a, b, c, e) => p.push(...a, ...b, ...c, ...a, ...c, ...e);
  const A = [-W, 0, D], B = [W, 0, D], C = [W, 0, -D], E = [-W, 0, -D];
  const R1 = [0, h, ridge], R2 = [0, h, -ridge];
  quad(A, B, R1, R1); quad(C, E, R2, R2); quad(B, C, R2, R1); quad(E, A, R1, R2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.length / 3 * 2), 2));
  g.computeVertexNormals();
  return g;
}

// merged static surfaces (roads, kerbs, sidewalks, boulevards) with metre UVs
class Surf {
  constructor() { this.m = new Map(); }
  add(mat, geo) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!this.m.has(mat)) this.m.set(mat, []);
    this.m.get(mat).push(g);
  }
  build(target) {
    for (const [mat, list] of this.m) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.receiveShadow = true; mesh.castShadow = false;
      target.add(mesh);
    }
  }
}
function plane(w, d, x, y, z, uvScale) {
  const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / uvScale, uv.getY(i) * d / uvScale);
  g.translate(x, y, z);
  return g;
}
function box(w, h, d, x, y, z, uvScale = 2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / uvScale, uv.getY(i) * dims[f][1] / uvScale); }
  g.translate(x, y, z);
  return g;
}

export function buildNeighbourhood(scene, block, { seed = 1907, quality = 'high' } = {}) {
  const low = quality === 'low';
  const group = new THREE.Group(); group.name = 'neighbourhood';
  scene.add(group);
  const rng = makeRng(seed + 777);
  const colliders = block.colliders, occluders = block.occluders;
  const newTrees = [];

  // ---------- materials (same texture recipes as the hero street) ----------
  const texSize = low ? 256 : 512;
  const asphalt = asphaltTextures(texSize, 11);
  const concrete = concreteTexture(texSize, 21, 4);
  const grass = grassTexture(texSize, 31);
  const siding = sidingTexture(texSize, 41);
  const shingle = shingleTexture(texSize, 51);
  const foundation = foundationTexture(256, 61);
  const bark = barkTexture(128, 81);
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const matAsphalt = std({ map: asphalt.map, normalMap: asphalt.normalMap, roughness: 0.92, normalScale: new THREE.Vector2(0.6, 0.6) });
  const matLane = std({ map: asphalt.map, normalMap: asphalt.normalMap, color: 0xb0a89c, roughness: 0.97 });
  const matConcrete = std({ map: concrete.map, normalMap: concrete.normalMap, roughness: 0.88, normalScale: new THREE.Vector2(0.7, 0.7) });
  const matKerb = std({ map: concrete.map, color: 0xd8d4cc, roughness: 0.85 });
  const matGrass = std({ map: grass, roughness: 1.0 });
  const matSiding = std({ map: siding.map, normalMap: siding.normalMap, color: 0xffffff, roughness: 0.78, normalScale: new THREE.Vector2(0.8, 0.8) });
  const matRoof = applyRoofUVShader(std({ map: shingle.map, normalMap: shingle.normalMap, color: 0xffffff, roughness: 0.95 }));
  const matFound = std({ map: foundation, roughness: 0.95 });
  const matTrim = std({ color: 0xffffff, roughness: 0.68 });
  const matDoor = std({ color: 0xffffff, roughness: 0.55 });
  const matGlass = new THREE.MeshPhysicalMaterial({ color: 0x1a242b, roughness: 0.06, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.4 });
  const matWood = std({ color: 0x8a7a64, roughness: 0.9 });
  const matFence = std({ map: bark, color: 0xb59a76, roughness: 0.95 });
  const matPicket = std({ color: 0xd9d3c4, roughness: 0.8 });
  const matPole = std({ map: bark, color: 0x8a6a4a, roughness: 0.95 });
  const matBark = std({ map: bark, color: 0xc9b79c, roughness: 0.95 });
  const matBin = std({ color: 0xffffff, roughness: 0.6 });
  const matGarageDoor = std({ color: 0xd8d2c4, roughness: 0.7 });

  const S = new Surf();
  const I = new Instancer();
  const gableEnds = [];
  const addGable = (geo, m, color) => { const g = geo.clone(); if (m) g.applyMatrix4(m); const c = color ? color.clone() : new THREE.Color(1,1,1); const n = g.attributes.position.count; const arr = new Float32Array(n*3); for (let i=0;i<n;i++){arr[i*3]=c.r;arr[i*3+1]=c.g;arr[i*3+2]=c.b;} g.setAttribute('color', new THREE.BufferAttribute(arr,3)); gableEnds.push(g); };
  I.kind('walls', boxUV(7.4, 3.6, 9.4, 2.2), matSiding);
  I.kind('foundation', new THREE.BoxGeometry(1, 1, 1), matFound);
  I.kind('roofGable', gableUnit(), matRoof);
  I.kind('roofHip', hipUnit(), matRoof);
  I.kind('trim', new THREE.BoxGeometry(1, 1, 1), matTrim);
  I.kind('door', new THREE.BoxGeometry(1, 1, 1), matDoor, false);
  I.kind('glass', new THREE.BoxGeometry(1, 1, 1), matGlass, false);
  I.kind('porchWood', new THREE.BoxGeometry(1, 1, 1), matWood);
  I.kind('concrete', new THREE.BoxGeometry(1, 1, 1), matConcrete, false);
{
    const fb = new THREE.BoxGeometry(1, 1, 1);
    const uv = fb.attributes.uv; // boards run vertically: stretch bark along the fence length
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14, uv.getY(i) * 1.2);
    I.kind('fence', fb, matFence, !low);
  }
  const picketTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d'); g.clearRect(0, 0, 64, 64);
    g.fillStyle = '#fff';
    for (let k = 0; k < 5; k++) { const x = k * 13 + 2; g.fillRect(x, 8, 8, 56); g.beginPath(); g.moveTo(x, 8); g.lineTo(x + 4, 0); g.lineTo(x + 8, 8); g.fill(); }
    g.fillRect(0, 18, 64, 5); g.fillRect(0, 46, 64, 5);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const matPicketStrip = std({ map: picketTex, color: 0xd9d3c4, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 });
matPicketStrip.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_INSTANCING\n  vMapUv.x *= length(instanceMatrix[0].xyz) / 0.8;\n#endif');
  };
  I.kind('picketStrip', new THREE.PlaneGeometry(1, 1), matPicketStrip, false);
  I.kind('pole', new THREE.CylinderGeometry(0.13, 0.18, 1, 7), matPole);
  I.kind('picket', new THREE.BoxGeometry(1, 1, 1), matPicket, false);
  I.kind('crossarm', new THREE.BoxGeometry(1, 1, 1), matPole, false);
  I.kind('trunk', new THREE.CylinderGeometry(0.6, 1, 1, 6), matBark);
  I.kind('branch', new THREE.CylinderGeometry(0.45, 1, 1, 5), matBark, false);
  I.kind('bin', new THREE.BoxGeometry(1, 1, 1), matBin, false);
  I.kind('garageDoor', new THREE.BoxGeometry(1, 1, 1), matGarageDoor, false);

  // ---------- road network ----------
  const zHeroRoadEnd = (L.streetEnd * 2 + 2 * L.crossHalf + 16) / 2; // hero main asphalt ends at +-70
  for (const sz of [-1, 1]) {
    const z0 = zHeroRoadEnd - 0.5, z1 = ROAD_END_Z;
    S.add(matAsphalt, plane(L.roadHalf * 2, z1 - z0, 0, 0.0, sz * (z0 + z1) / 2, 6));
  }
  for (const sx of [-1, 1]) {
    S.add(matAsphalt, plane(L.roadHalf * 2, ROAD_END_Z * 2, sx * SIDE_X, 0.0, 0, 6));
  }
  // existing cross streets span x -95..95: extend them, and add the outer cross streets full width
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
    S.add(matAsphalt, plane(ROAD_END_X - 94.5, L.crossHalf * 2, sx * (94.5 + ROAD_END_X) / 2, 0.0, sz * L.crossZ, 6));
  }
  for (const sz of [-1, 1]) S.add(matAsphalt, plane(ROAD_END_X * 2, L.crossHalf * 2, 0, 0.0, sz * OUTER_Z, 6));
  // back lanes run the full length, passing under the cross streets
  for (const lx of LANE_X) {
    if (Math.abs(lx) === L.laneX) {
      for (const sz of [-1, 1]) {
        const z0 = L.crossZ + L.crossHalf - 0.3, z1 = ROAD_END_Z - 6;
        S.add(matLane, plane(L.laneHalf * 2, z1 - z0, lx, 0.002, sz * (z0 + z1) / 2, 6));
      }
    } else {
      S.add(matLane, plane(L.laneHalf * 2, (ROAD_END_Z - 6) * 2, lx, 0.002, 0, 6));
    }
  }

  // ---------- sidewalks, kerbs and boulevards ----------
  // segments along each street between intersections
  const ewEdges = EW.map(z => [z - L.crossHalf, z + L.crossHalf]);
  const nsEdges = NS.map(x => [x - L.roadHalf, x + L.roadHalf]);
  const gaps = (edges, a, b) => { // free intervals of [a,b] minus edge bands
    const out = []; let cur = a;
    for (const [e0, e1] of edges) { if (e0 > cur) out.push([cur, Math.min(e0, b)]); cur = Math.max(cur, e1); if (cur >= b) break; }
    if (cur < b) out.push([cur, b]);
    return out.filter(([s, e]) => e - s > 2);
  };
  const boulGrass = []; // [x, z, along] boulevard strips for tufts, along: 'z' or 'x'
  // NS streets
  for (const xc of NS) {
    for (const [z0, z1] of gaps(ewEdges, -ROAD_END_Z + 2, ROAD_END_Z - 2)) {
      const heroSeg = xc === 0 && z0 >= -(L.crossZ + L.crossHalf) - 0.01 && z1 <= (L.crossZ + L.crossHalf) + 0.01;
      if (heroSeg) continue; // hero street already built
      const len = z1 - z0, zc = (z0 + z1) / 2;
      for (const s of [-1, 1]) {
        const x = xc + s * 1;
        S.add(matKerb, box(0.18, L.kerbTop + 0.02, len, xc + s * (L.roadHalf + 0.09), (L.kerbTop - 0.02) / 2, zc));
        S.add(matGrass, plane(L.walkOut0 - L.roadHalf - 0.18, len, xc + s * (L.roadHalf + 0.18 + L.walkOut0) / 2, L.kerbTop - 0.01, zc, 3));
        S.add(matConcrete, box(L.walkOut1 - L.walkOut0, L.kerbTop, len, xc + s * (L.walkOut0 + L.walkOut1) / 2, L.kerbTop / 2, zc, 1.5));
        boulGrass.push({ axis: 'z', c: xc + s * (L.roadHalf + 0.18 + L.walkOut0) / 2, a0: z0, a1: z1 });
      }
    }
  }
  // EW streets: sidewalks on both sides
  for (const zc of EW) {
    for (const [x0, x1] of gaps(nsEdges, -ROAD_END_X + 2, ROAD_END_X - 2)) {
      const len = x1 - x0, xm = (x0 + x1) / 2;
      for (const s of [-1, 1]) {
        const heroSide = Math.abs(zc) === L.crossZ && s === Math.sign(zc) && Math.abs(xm) < L.laneX + L.laneHalf + 3;
        if (heroSide) continue; // hero cross-street sidewalk already built
        S.add(matKerb, box(len, L.kerbTop + 0.02, 0.18, xm, L.kerbTop / 2, zc + s * (L.crossHalf + 0.09)));
        S.add(matGrass, plane(len, L.walkOut0 - L.crossHalf - 0.18, xm, L.kerbTop - 0.01, zc + s * (L.crossHalf + 0.18 + L.walkOut0) / 2, 3));
        S.add(matConcrete, box(len, L.kerbTop, L.walkOut1 - L.walkOut0, xm, L.kerbTop / 2, zc + s * (L.walkOut0 + L.walkOut1) / 2, 1.5));
        boulGrass.push({ axis: 'x', c: zc + s * (L.crossHalf + 0.18 + L.walkOut0) / 2, a0: x0, a1: x1 });
      }
    }
  }
  S.build(group);

  // ---------- lots ----------
  const sidingColours = ['#d8c79a', '#9fb0a0', '#b9c6cf', '#c9b7a3', '#e2ddd0', '#a9b59a', '#c7a58c', '#8fa0ad', '#d6c3b0', '#b7a88e', '#cfd3c2', '#c2a08a'];
  const trimColours = ['#f1ece1', '#efe6d2', '#5b3a2e', '#2f3f4a', '#6e2a26', '#3d4a3a'];
  const roofColours = ['#6b6258', '#5a5550', '#6e5a4a', '#4f5357', '#75614f', '#5d5852', '#6a3f34'];
  const doorColours = ['#7a2d27', '#2d4a5e', '#3e5a3a', '#d8d2c4', '#5a3b2a', '#8a6a2a'];
  const col = (hex) => new THREE.Color(hex);
  const houses = [];
  const lots = []; // {axis, street, side, a, spec}

  // rows of lots facing a street. axis 'z': street runs along z at x=street; axis 'x': street runs along x at z=street
  function rowLots(axis, street, side, a0, a1, skip = []) {
    const out = [];
    const n = Math.floor((a1 - a0) / L.lotPitch);
    if (n < 1) return out;
    const pad = (a1 - a0 - n * L.lotPitch) / 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + pad + (i + 0.5) * L.lotPitch + rng.range(-0.5, 0.5);
      if (skip.some(([s0, s1]) => a > s0 - L.lotPitch / 2 && a < s1 + L.lotPitch / 2)) continue;
      out.push({ axis, street, side, a });
    }
    return out;
  }
  const crossBands = EW.map(z => [z - L.crossHalf - 7.5, z + L.crossHalf + 7.5]);
  const streetBandsX = NS.map(x => [x - L.roadHalf - 8, x + L.roadHalf + 8]);
  const zMin = -ROAD_END_Z + 4, zMax = ROAD_END_Z - 4;
  for (const xc of NS) for (const side of [-1, 1]) {
    const hero = xc === 0 && false;
    const skip = [...crossBands];
    if (xc === 0) skip.push([-(L.crossZ + L.crossHalf + 0.5), L.crossZ + L.crossHalf + 0.5]); // hero block
    lots.push(...rowLots('z', xc, side, zMin, zMax, skip));
  }
  // houses facing the outer cross streets (north/south edges of the neighbourhood)
  for (const zc of [-OUTER_Z, OUTER_Z]) for (const side of [-1, 1]) {
    lots.push(...rowLots('x', zc, side, -ROAD_END_X + 6, ROAD_END_X - 6, streetBandsX));
  }
  // corner gaps beside the inner cross streets, outside the hero block: houses facing the cross street
  for (const zc of [-L.crossZ, L.crossZ]) for (const side of [-1, 1]) {
    for (const [x0, x1] of [[-ROAD_END_X + 6, -SIDE_X - L.roadHalf - 8], [SIDE_X + L.roadHalf + 8, ROAD_END_X - 6]]) {
      lots.push(...rowLots('x', zc, side, x0, x1, []));
    }
  }

  // local->world transform for a lot: local +Z faces the street
  // toWorld(lx, dist): lx = local X (along the street), dist = distance from the street centre line toward the lot side.
  // Local +Z faces the street.
  function lotFrame(lot) {
    if (lot.axis === 'z') {
      const ry = lot.side > 0 ? -Math.PI / 2 : Math.PI / 2;
      return { ry, toWorld: (lx, dist) => [lot.street + lot.side * dist, lot.a + lot.side * lx] };
    }
    const ry = lot.side > 0 ? Math.PI : 0;
    return { ry, toWorld: (lx, dist) => [lot.a - lot.side * lx, lot.street + lot.side * dist] };
  }

  // Remove whole neighbouring lots that overlap the estate, not just parts of houses.
  for (let i = lots.length - 1; i >= 0; i--) {
    const lot = lots[i], { toWorld } = lotFrame(lot);
    let overlap = false;
    for (let lx = -7.5; lx <= 7.5 && !overlap; lx += 3.75)
      for (let dist = 8; dist <= 34; dist += 3.25) {
        const [x,z] = toWorld(lx,dist);
        if (inMansionSite(x,z)) { overlap = true; break; }
      }
    if (overlap) lots.splice(i,1);
  }
  for (const lot of lots) {
    const h = {
      w: rng.range(6.4, 8.4), d: rng.range(8.2, 10.6),
      storeys: rng.chance(0.45) ? 1.5 : 1,
      roof: rng.pick(['frontGable', 'frontGable', 'sideGable', 'hip', 'crossGable']),
      pitch: rng.range(0.55, 0.95),
      siding: rng.pick(sidingColours), trim: rng.pick(trimColours), roofColour: rng.pick(roofColours), door: rng.pick(doorColours),
      porch: rng.pick(['full', 'full', 'stoop', 'enclosed', 'half']),
      fy: rng.range(0.45, 0.7), setback: rng.range(-0.6, 1.4),
      fenceFront: rng.pick(['none', 'picket', 'none', 'picket', 'none']),
      chimney: rng.chance(0.5),
    };
    h.wallH = h.storeys === 1.5 ? rng.range(4.3, 4.8) : rng.range(3.0, 3.4);
    const { ry, toWorld } = lotFrame(lot);
    const frontDist = L.lotFront + h.setback;
    const cz = frontDist + h.d / 2;          // house centre, local z
    const W = h.w, D = h.d, fy = h.fy;
    const put = (name, lx, y, lz, sx, sy, sz, color = null, lry = 0) => {
      const [wx, wz] = toWorld(lx, cz - lz);
      I.add(name, mat4(wx, y, wz, ry + lry, sx, sy, sz), color);
    };
    const putAbs = (name, lx, y, lzAbs, sx, sy, sz, color = null) => {
      const [wx, wz] = toWorld(lx, lzAbs);
      I.add(name, mat4(wx, y, wz, ry, sx, sy, sz), color);
    };
    const sc = col(h.siding), tc = col(h.trim), rc = col(h.roofColour);
    // gable-end siding triangle in house-local coords, transformed like put()
    const gableTri = (axis, lx, y0, lz, span, hgt, flip) => {
      const g = gableSiding({ axis, at: 0, span, y0, h: hgt, flip });
      const [wx, wz] = toWorld(lx, cz - lz);
      g.applyMatrix4(mat4(wx, 0, wz, ry, 1, 1, 1));
      addGable(g, null, sc);
    };
    put('foundation', 0, (fy - 0.1) / 2, 0, W + 0.12, fy + 0.1, D + 0.12);
    put('walls', 0, fy + h.wallH / 2, 0, W, h.wallH, D, sc);
    put('trim', 0, fy + 0.06, 0, W + 0.06, 0.12, D + 0.06, tc);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put('trim', sx * (W / 2 + 0.005), fy + h.wallH / 2, sz * (D / 2 + 0.005), 0.12, h.wallH, 0.12, tc);
    const eaveY = fy + h.wallH, ov = 0.38;
    if (h.roof === 'sideGable') {
      const rh = (D / 2 + ov) * h.pitch * 0.9;
      put('roofGable', 0, eaveY, 0, D + ov * 2, rh, W + ov * 2, rc, Math.PI / 2);
      for (const sx of [-1, 1]) gableTri('x', sx * (W / 2 + 0.006), eaveY, 0, D, rh * (D / 2) / (D / 2 + ov), sx > 0);
      for (const sx of [-1, 1]) gableTri('x', sx * (W / 2 + ov - 0.012), eaveY, 0, D + ov * 2, rh, sx > 0);
      for (const sz of [-1, 1]) put('trim', 0, eaveY - 0.04, sz * (D / 2 + ov), W + ov * 2, 0.18, 0.04, tc);
    } else if (h.roof === 'hip') {
      const rh = (W / 2 + ov) * h.pitch * 0.8;
      put('roofHip', 0, eaveY, 0, W + ov * 2, rh, D + ov * 2, rc);
      for (const sz of [-1, 1]) put('trim', 0, eaveY - 0.04, sz * (D / 2 + ov), W + ov * 2, 0.18, 0.04, tc);
    } else {
      const rh = (W / 2 + ov) * h.pitch;
      put('roofGable', 0, eaveY, 0, W + ov * 2, rh, D + ov * 2, rc);
      for (const sz of [-1, 1]) gableTri('z', 0, eaveY, sz * (D / 2 + 0.006), W, rh * (W / 2) / (W / 2 + ov), sz < 0);
      for (const sz of [-1, 1]) gableTri('z', 0, eaveY, sz * (D / 2 + ov - 0.012), W + ov * 2, rh, sz < 0);
      for (const sz of [-1, 1]) put('trim', 0, eaveY - 0.04, sz * (D / 2 + ov), W + ov * 2, 0.18, 0.04, tc);
      for (const sx of [-1, 1]) put('trim', sx * (W / 2 + ov), eaveY - 0.04, 0, 0.04, 0.18, D + ov * 2, tc);
      if (h.roof === 'crossGable') {
        const cw = W * 0.48, ch = (cw / 2) * (h.pitch + 0.15);
        put('roofGable', -W * 0.2, eaveY + 0.1, D / 2 + 0.6, 2.6, ch, cw + 0.5, rc, Math.PI / 2);
        gableTri('z', -W * 0.2, eaveY + 0.1, D / 2 + 0.6 + 1.3 + 0.006, cw, ch * (cw / 2) / (cw / 2 + 0.25), false);
      }
    }
    if (h.chimney) put('trim', rng.range(-W * 0.3, W * 0.3), eaveY + 1.0, rng.range(-D * 0.3, D * 0.3), 0.55, 2.2, 0.55, col('#8a4a38'));

    // front facade
    const fz = D / 2;
    const doorX = rng.range(-W * 0.25, W * 0.25);
    put('trim', doorX, fy + 1.12, fz + 0.02, 1.2, 2.25, 0.08, tc);
    put('door', doorX, fy + 1.02, fz + 0.06, 0.95, 2.05, 0.06, col(h.door));
    const win = (lx, y, lz, w, hgt, side = 0) => {
      if (side === 0) {
        put('trim', lx, y, lz, w + 0.18, hgt + 0.18, 0.07, tc);
        put('glass', lx, y, lz + 0.01, w, hgt, 0.08);
        put('trim', lx, y - hgt / 2 - 0.07, lz + 0.04, w + 0.26, 0.06, 0.14, tc);
      } else {
        put('trim', side * (W / 2 + 0.02), y, lz, 0.07, hgt + 0.18, w + 0.18, tc);
        put('glass', side * (W / 2 + 0.03), y, lz, 0.08, hgt, w);
        put('trim', side * (W / 2 + 0.05), y - hgt / 2 - 0.06, lz, 0.12, 0.06, w + 0.24, tc);
      }
    };
    for (const sx of [-1, 1]) { const x = sx * W * 0.31; if (Math.abs(x - doorX) > 1.2) win(x, fy + 1.75, fz + 0.02, 0.95, 1.45); }
    if (h.roof === 'frontGable' || h.roof === 'crossGable') win(0, eaveY + (W / 2) * h.pitch * 0.38, fz + 0.03, 0.7, 0.8);
    else if (h.storeys === 1.5) for (const sx of [-1, 1]) win(sx * W * 0.25, eaveY - 0.95, fz + 0.02, 0.85, 1.1);
    for (const sx of [-1, 1]) { const n = 2; for (let k = 0; k < n; k++) win(0, fy + 1.75, -D / 2 + (k + 1) * D / (n + 1), 0.95, 1.45, sx); }
    put('door', rng.range(-1, 1), fy + 1.05, -D / 2 - 0.03, 1.0, 2.0, 0.06, tc);

    // porch
    let porchFront = fz;
    if (h.porch !== 'stoop') {
      const pw = h.porch === 'half' ? W * 0.55 : W + 0.1;
      const px = h.porch === 'half' ? -W * 0.2 : 0;
      const pd = 2.1; porchFront = fz + pd;
      put('porchWood', px, fy - 0.06, fz + pd / 2, pw, 0.12, pd);
      put('foundation', px, (fy - 0.1) / 2, fz + pd / 2, pw, fy - 0.1, pd);
      const roofY = fy + 2.55;
      if (h.porch === 'enclosed') {
        put('walls', px, fy + 1.25, fz + pd / 2, pw, 2.5, pd, sc);
        for (let k = 0; k < 3; k++) win(px - pw / 2 + (k + 0.5) * pw / 3, fy + 1.55, porchFront + 0.02, 1.1, 1.2);
        put('roofHip', px, roofY + 0.02, fz + pd / 2 + 0.1, pw + 0.5, 0.3, pd + 0.4, rc);
      } else {
        const posts = h.porch === 'half' ? 2 : 3;
        for (let k = 0; k < posts; k++) { const x = px - pw / 2 + 0.12 + k * (pw - 0.24) / (posts - 1); put('trim', x, fy + (roofY - fy) / 2, porchFront - 0.12, 0.16, roofY - fy, 0.16, tc); }
        for (const [a, b] of [[px - pw / 2, doorX - 0.65], [doorX + 0.65, px + pw / 2]]) {
          if (b - a < 0.4) continue;
          put('trim', (a + b) / 2, fy + 0.9, porchFront - 0.12, b - a, 0.07, 0.08, tc);
          put('trim', (a + b) / 2, fy + 0.45, porchFront - 0.12, b - a, 0.8, 0.03, tc);
        }
        put('roofHip', px, roofY + 0.05, fz + pd / 2 + 0.1, pw + 0.5, 0.14, pd + 0.5, rc);
        put('trim', px, roofY + 0.1, porchFront + 0.36, pw + 0.54, 0.16, 0.04, tc);
      }
      const steps = Math.max(2, Math.round(fy / 0.18));
      for (let k = 0; k < steps; k++) { const sh = fy * (steps - k) / steps; put('concrete', doorX, sh / 2, porchFront + 0.15 + k * 0.3, 1.3, sh, 0.3); }
      const walkEnd = frontDist - porchFront - steps * 0.3;
      putAbs('concrete', doorX, 0.025, L.walkOut1 + walkEnd / 2 - 0.2, 1.1, 0.05, Math.max(0.5, frontDist - L.walkOut1 - (porchFront - fz) - steps * 0.3 + 0.4));
    } else {
      const steps = Math.max(2, Math.round(fy / 0.18));
      for (let k = 0; k < steps; k++) { const sh = fy * (steps - k) / steps; put('concrete', doorX, sh / 2, fz + 0.15 + k * 0.3, 1.4, sh, 0.3); }
      put('trim', doorX, fy + 2.5, fz + 0.5, 1.8, 0.12, 1.1, tc);
    }

    // collider + camera occluder (world AABB)
    const [hx, hz] = toWorld(0, cz);
    const halfStreet = D / 2 + (h.porch !== 'stoop' ? 1.1 : 0.3); // depth toward street incl porch
    const shift = (h.porch !== 'stoop' ? 0.4 : 0);
    const alongHalf = W / 2 + 0.2;
    let ccx = hx, ccz = hz, hw, hd;
    if (lot.axis === 'z') { ccx = hx - lot.side * shift; hw = halfStreet; hd = alongHalf; }
    else { ccz = hz - lot.side * shift; hw = alongHalf; hd = halfStreet; }
    const roofTop = eaveY + (W / 2 + ov) * h.pitch;
    colliders.push({ type: 'box', kind: 'house', x: ccx, z: ccz, hw, hd });
    occluders.push({ x: ccx, z: ccz, hw, hd, h: roofTop });
    houses.push({ lot, h, frontDist, doorX, toWorld, ry });

    // front fence (picket) with a gate gap at the walk
    if (h.fenceFront === 'picket') {
      const fl = frontDist * 0 + L.walkOut1 + 0.5;
      const a0 = -L.lotPitch / 2 + 0.4, a1 = L.lotPitch / 2 - 0.4;
      for (const [a, b] of [[a0, doorX - 0.7], [doorX + 0.7, a1]]) {
        if (b - a < 0.3) continue;
        const npk = Math.floor((b - a) / 0.22);
        for (let k = 0; k <= npk; k++) putAbs('picket', a + k * (b - a) / Math.max(1, npk), 0.47, fl, 0.03, 0.94, 0.09);
        for (const yy of [0.25, 0.7]) putAbs('picket', (a + b) / 2, yy, fl - 0.03, b - a, 0.07, 0.03);
        const [f0x, f0z] = toWorld(a, fl), [f1x, f1z] = toWorld(b, fl);
        colliders.push({ type: 'box', kind: 'fence', x: (f0x + f1x) / 2, z: (f0z + f1z) / 2, hw: Math.abs(f1x - f0x) / 2 + (lot.axis === 'z' ? 0.07 : 0), hd: Math.abs(f1z - f0z) / 2 + (lot.axis === 'z' ? 0 : 0.07) });
      }
    }
  }

  // ---------- side fences between lots, from the front yard back to the lane ----------
  const fenceLine = (lot, la) => {
    // fence runs perpendicular to the street at local along-coordinate la
    const { toWorld } = lotFrame(lot);
    const f0 = L.walkOut1 + 0.6, f1 = L.laneX - L.laneHalf - 0.6;
    const fh = rng.range(1.2, 1.7);
    const len = f1 - f0;
    {
      const d = (f0 + f1) / 2;
      const [x, z] = toWorld(la, d);
      if (lot.axis === 'z') I.add('fence', mat4(x, fh / 2, z, 0, len, fh, 0.05));
      else I.add('fence', mat4(x, fh / 2, z, 0, 0.05, fh, len));
    }
    {
      const [ax, az] = toWorld(la, f0), [bx2, bz2] = toWorld(la, f1);
      colliders.push({ type: 'box', kind: 'fence', x: (ax + bx2) / 2, z: (az + bz2) / 2, hw: Math.abs(bx2 - ax) / 2 + (lot.axis === 'z' ? 0 : 0.07), hd: Math.abs(bz2 - az) / 2 + (lot.axis === 'z' ? 0.07 : 0) });
    }
    for (const yy of [fh * 0.25, fh * 0.8]) {
      const [x, z] = toWorld(la, (f0 + f1) / 2);
      if (lot.axis === 'z') I.add('fence', mat4(x, yy, z, 0, len, 0.08, 0.07));
      else I.add('fence', mat4(x, yy, z, 0, 0.07, 0.08, len));
    }
  };
  // group lots by row and put a fence at each lot boundary
  const rows = new Map();
  for (const lot of lots) { const key = lot.axis + lot.street + lot.side; if (!rows.has(key)) rows.set(key, []); rows.get(key).push(lot); }
  for (const row of rows.values()) {
    row.sort((a, b) => a.a - b.a);
    for (let i = 0; i < row.length; i++) {
      const lot = row[i];
      fenceLine(lot, L.lotPitch / 2);
      if (i === 0) fenceLine(lot, -L.lotPitch / 2);
    }
  }

  // ---------- back-lane garages ----------
  const garagesByLot = new Map();
  for (const lot of lots) {
    if (!rng.chance(0.7)) continue;
    const { toWorld } = lotFrame(lot);
    const gd = rng.range(5.5, 6.5), gw = rng.range(5.2, 6.4), gh = rng.range(2.3, 2.7);
    const dist = L.laneX - L.laneHalf - 0.4 - gd / 2;
    const la = rng.range(-3, 3);
    const [x, z] = toWorld(la, dist);
    const sc = col(rng.pick(sidingColours));
    if (lot.axis === 'z') {
      I.add('walls', mat4(x, gh / 2, z, 0, gd, gh, gw), sc);
      const gr1 = rng.range(0.8, 1.2);
      I.add('roofGable', mat4(x, gh, z, Math.PI / 2, gw + 0.5, gr1, gd + 0.5), col(rng.pick(roofColours)));
      for (const sx of [-1, 1]) { const g = gableSiding({ axis: 'x', at: 0, span: gw, y0: gh, h: gr1 * (gw / 2) / (gw / 2 + 0.25), flip: sx > 0 }); g.translate(x + sx * (gd / 2 + 0.006), 0, z); addGable(g, null, sc); const go = gableSiding({ axis: 'x', at: 0, span: gw + 0.5, y0: gh, h: gr1, flip: sx > 0 }); go.translate(x + sx * ((gd + 0.5) / 2 - 0.012), 0, z); addGable(go, null, sc); }
      const [dx, dz] = toWorld(la, dist + gd / 2 + 0.03);
      I.add('garageDoor', mat4(dx, 1.0, dz, 0, 0.05, 2.0, 2.6));
      colliders.push({ type: 'box', kind: 'garage', x, z, hw: gd / 2, hd: gw / 2 });
      occluders.push({ x, z, hw: gd / 2, hd: gw / 2, h: gh + 1 });
    } else {
      I.add('walls', mat4(x, gh / 2, z, 0, gw, gh, gd), sc);
      const gr2 = rng.range(0.8, 1.2);
      I.add('roofGable', mat4(x, gh, z, 0, gw + 0.5, gr2, gd + 0.5), col(rng.pick(roofColours)));
      for (const sz of [-1, 1]) { const g = gableSiding({ axis: 'z', at: 0, span: gw, y0: gh, h: gr2 * (gw / 2) / (gw / 2 + 0.25), flip: sz < 0 }); g.translate(x, 0, z + sz * (gd / 2 + 0.006)); addGable(g, null, sc); const go = gableSiding({ axis: 'z', at: 0, span: gw + 0.5, y0: gh, h: gr2, flip: sz < 0 }); go.translate(x, 0, z + sz * ((gd + 0.5) / 2 - 0.012)); addGable(go, null, sc); }
      const [dx, dz] = toWorld(la, dist + gd / 2 + 0.03);
      I.add('garageDoor', mat4(dx, 1.0, dz, 0, 2.6, 2.0, 0.05));
      colliders.push({ type: 'box', kind: 'garage', x, z, hw: gw / 2, hd: gd / 2 });
      occluders.push({ x, z, hw: gw / 2, hd: gd / 2, h: gh + 1 });
    }
    garagesByLot.set(lot, { la, gw, gd, dist });
  }

  // ---------- boulevard trees (same build as the hero street, with the fuller raised canopies) ----------
  const leafA = leafTexture(low ? 128 : 256, 71, [186, 138, 52]);
  const leafMat = std({ map: leafA, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 });
  leafMat.userData.surf = 'leaf';
  const treeSpots = [];
  // Overhead-wire corridors: poles + wires run along the east boulevard of every NS street
  // (x = street + roadHalf + 1.0) and the south boulevard of every EW street (z = street - crossHalf - 1.0).
  const WIRE_CLEAR = 8.0; // minimum horizontal trunk clearance from any wire/pole line (m)
  const wireLines = [
    ...NS.map(xc => ({ axis: 'z', c: xc + (L.roadHalf + 1.0), a0: -ROAD_END_Z, a1: ROAD_END_Z })),
    ...EW.map(zc => ({ axis: 'x', c: zc - (L.crossHalf + 1.0), a0: -ROAD_END_X, a1: ROAD_END_X })),
  ];
  const wireDist = (x, z) => {
    let best = Infinity;
    for (const w of wireLines) {
      let d;
      if (w.axis === 'z') { const zz = Math.max(w.a0, Math.min(w.a1, z)); d = Math.hypot(x - w.c, z - zz); }
      else { const xx = Math.max(w.a0, Math.min(w.a1, x)); d = Math.hypot(x - xx, z - w.c); }
      best = Math.min(best, d);
    }
    return best;
  };
  const addTreeRow = (axis, c, a0, a1, skipBands) => {
    for (let a = a0; a < a1; a += 11.5) {
      const aa = a + rng.range(-1.2, 1.2);
      if (skipBands.some(([s0, s1]) => aa > s0 && aa < s1)) continue;
      const x = axis === 'z' ? c : aa, z = axis === 'z' ? aa : c;
      if (wireDist(x, z) < WIRE_CLEAR) continue; // never plant in line with / under the overhead wires
      treeSpots.push({ x, z, s: rng.range(0.8, 1.25), r: rng.range(0, 1), tall: rng.range(0.85, 1.35), wide: rng.range(0.75, 1.15), thin: rng.chance(0.35), lean: rng.range(-0.05, 0.05) });
    }
  };
  const crossSkip = EW.map(z => [z - L.crossHalf - 4, z + L.crossHalf + 4]);
  const nsSkip = NS.map(x => [x - L.roadHalf - 4, x + L.roadHalf + 4]);
  for (const xc of NS) for (const s of [-1, 1]) {
    const skip = [...crossSkip];
    if (xc === 0) skip.push([-72, 72]);
    addTreeRow('z', xc + s * (L.roadHalf + 1.05), zMin, zMax, skip);
  }
  const laneSkipX = LANE_X.flatMap(lx => [[lx - L.laneHalf - 1.6, lx + L.laneHalf + 1.6]]).concat([[-ROAD_END_X - 1, -(SIDE_X + L.laneX + L.laneHalf + 12)], [SIDE_X + L.laneX + L.laneHalf + 12, ROAD_END_X + 1]]);
  for (const zc of EW) for (const s of [-1, 1]) addTreeRow('x', zc + s * (L.crossHalf + 1.05), -ROAD_END_X + 6, ROAD_END_X - 6, nsSkip.concat(laneSkipX));

  const cardsPerTree = low ? 4 : 7;
  const extra = low ? 3 : 4;
  const leafItems = [];
  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const branchM = (from, to, r0) => {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
    return new THREE.Matrix4().compose(new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5), q, new THREE.Vector3(r0, len, r0));
  };
  for (const t of treeSpots) {
    const trunkH = 3.0 * t.s * t.tall;
    const base = new THREE.Vector3(t.x, L.kerbTop - 0.02, t.z);
    const top = new THREE.Vector3(t.x + t.lean * trunkH, base.y + trunkH, t.z + t.lean * 0.5 * trunkH);
    I.add('trunk', branchM(base, top, 0.19 * t.s));
    colliders.push({ type: 'circle', kind: 'tree', x: t.x, z: t.z, r: 0.22 });
    const crownC = new THREE.Vector3(top.x, top.y + 2.05 * t.s * t.wide, top.z);
    const tips = [];
    const nb = low ? 3 : 4;
    for (let b = 0; b < nb; b++) {
      const a = t.r * 6.28 + (b / nb) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const from = new THREE.Vector3().lerpVectors(base, top, rng.range(0.62, 0.9));
      const to = new THREE.Vector3(top.x + Math.cos(a) * 1.3 * t.s * t.wide, top.y + rng.range(1.0, 2.0) * t.s, top.z + Math.sin(a) * 1.3 * t.s * t.wide);
      I.add('branch', branchM(from, to, 0.08 * t.s));
      tips.push(to);
    }
    const LEAF = 1.8;
    const nCards = t.thin ? Math.max(3, cardsPerTree - 2) : cardsPerTree;
    for (let k = 0; k < nCards; k++) {
      const a = (k / nCards) * Math.PI + t.r * 3;
      const rr = 2.9 * t.s * t.wide * rng.range(0.7, 1.0) * LEAF;
      dummy.position.set(crownC.x + rng.range(-0.6, 0.6), crownC.y + rng.range(-0.35, 0.75) * t.tall, crownC.z + rng.range(-0.6, 0.6));
      dummy.rotation.set(rng.range(-0.35, 0.35), a, rng.range(-0.25, 0.25));
      dummy.scale.set(rr, rr * (0.75 + 0.35 * t.tall), 1);
      dummy.updateMatrix(); leafItems.push(dummy.matrix.clone());
    }
    for (const tip of tips) {
      const rr = 2.5 * t.s * t.wide * LEAF * rng.range(0.9, 1.05);
      dummy.position.set(crownC.x + (tip.x - top.x) * 0.75, Math.max(tip.y + 0.45 * t.s, crownC.y + 0.1 * t.s), crownC.z + (tip.z - top.z) * 0.75);
      dummy.rotation.set(rng.range(-0.3, 0.3), t.r * 3 + 0.4, rng.range(-0.2, 0.2));
      dummy.scale.set(rr, rr * 0.9, 1);
      dummy.updateMatrix(); leafItems.push(dummy.matrix.clone());
    }
    newTrees.push(t);
  }
  I.kind('leaves', new THREE.PlaneGeometry(1, 1), leafMat, !low);
  for (const m of leafItems) I.add('leaves', m);

  // ---------- power poles with wires along one boulevard of each new street ----------
  const wireVerts = [];
  const poleLine = (axis, c, a0, a1, skipBands) => {
    const pts = [];
    for (let a = a0; a < a1; a += 24) {
      if (skipBands.some(([s0, s1]) => a > s0 && a < s1)) continue;
      pts.push(a);
    }
    const P = (a) => axis === 'z' ? [c, a] : [a, c];
    for (const a of pts) {
      const [x, z] = P(a);
      I.add('pole', mat4(x, 4.75, z, 0, 1, 9.5, 1));
      if (axis === 'z') { I.add('crossarm', mat4(x, 8.7, z, 0, 0.12, 0.12, 2.2)); I.add('crossarm', mat4(x, 8.0, z, 0, 0.12, 0.12, 1.6)); }
      else { I.add('crossarm', mat4(x, 8.7, z, 0, 2.2, 0.12, 0.12)); I.add('crossarm', mat4(x, 8.0, z, 0, 1.6, 0.12, 0.12)); }
      colliders.push({ type: 'circle', kind: 'pole', x, z, r: 0.22 });
    }
    for (let i = 0; i < pts.length - 1; i++) {
      if (pts[i + 1] - pts[i] > 40) continue; // don't string wires across intersections
      for (const [dy, off] of [[8.7, -1.0], [8.7, 1.0], [8.7, -0.4], [8.0, 0.7], [8.0, -0.7]]) {
        const segs = 6;
        for (let k = 0; k < segs; k++) {
          for (const tt of [k / segs, (k + 1) / segs]) {
            const a = THREE.MathUtils.lerp(pts[i], pts[i + 1], tt);
            const sag = Math.sin(tt * Math.PI) * 0.55;
            const [x, z] = P(a);
            if (axis === 'z') wireVerts.push(x, dy - sag, z + off); else wireVerts.push(x + off, dy - sag, z);
          }
        }
      }
    }
  };
  for (const xc of NS) {
    const skip = [...crossSkip];
    if (xc === 0) skip.push([-72, 72]);
    poleLine('z', xc + (L.roadHalf + 1.0), zMin, zMax, skip);
  }
  for (const zc of EW) poleLine('x', zc - (L.crossHalf + 1.0), -ROAD_END_X + 8, ROAD_END_X - 8, nsSkip.concat(laneSkipX));
  if (wireVerts.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
    group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1a1a1a })));
  }


  // ---------- sparse instanced grass tufts on the new boulevards (kept light for frame rate) ----------
  {
    const blades = [];
    const pos = [], col = [], uv = [], idx = [];
    for (let b = 0; b < 2; b++) {
      const a = (b / 2) * Math.PI + 0.3;
      const dx = Math.cos(a) * 0.5, dz = Math.sin(a) * 0.5, lean = 0.22, base = pos.length / 3;
      pos.push(-dx, 0, -dz, dx, 0, dz, dx + lean * dx * 2, 1, dz + lean * dz * 2, -dx + lean * dx * 2, 1, -dz + lean * dz * 2);
      col.push(0.45, 0.5, 0.35, 0.45, 0.5, 0.35, 1.15, 1.1, 0.8, 1.15, 1.1, 0.8);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    tg.setIndex(idx); tg.computeVertexNormals();
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); g.clearRect(0, 0, 64, 64); g.fillStyle = '#fff';
    for (let k = 0; k < 11; k++) { const x0 = 3 + k * 5.6, tip = 3 + ((k * 37) % 22), bend = ((k * 13) % 7) - 3; g.beginPath(); g.moveTo(x0 - 1.3, 64); g.quadraticCurveTo(x0 - 0.6 + bend * 0.4, 32, x0 + bend, tip); g.quadraticCurveTo(x0 + 0.8 + bend * 0.4, 35, x0 + 1.3, 64); g.closePath(); g.fill(); }
    const at = new THREE.CanvasTexture(c);
    const gm = std({ color: 0x5d7a30, alphaMap: at, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, vertexColors: true });
    const spots = [];
    const step = low ? 1.35 : 0.95;
    const nearTree = (x, z) => treeSpots.some(t => Math.hypot(t.x - x, t.z - z) < 0.6) || (block.treeSpots || []).some(t => Math.hypot(t.x - x, t.z - z) < 0.6);
    for (const b of boulGrass) {
      for (let a = b.a0 + 0.3; a < b.a1; a += step) for (const off of [-0.45, 0.35]) {
        const aa = a + rng.range(0, step * 0.8), cc = b.c + off + rng.range(-0.15, 0.15);
        const x = b.axis === 'z' ? cc : aa, z = b.axis === 'z' ? aa : cc;
        if (nearTree(x, z)) continue;
        spots.push([x, z, 0.9 + rng.range(0, 0.5)]);
      }
    }
    I.kind('grass', tg, gm, false);
    const d = new THREE.Object3D();
    for (const [x, z, sc] of spots) {
      d.position.set(x, L.kerbTop - 0.01, z); d.rotation.set(0, rng.range(0, Math.PI), 0);
      const w = 0.62 * sc; d.scale.set(w, (0.11 + rng.range(0, 0.08)) * sc, w); d.updateMatrix();
      I.add('grass', d.matrix, new THREE.Color(0.9, 0.92, 0.8));
    }
  }


  // ---------- outer edge beyond the outer back lanes: backyard houses and a tree belt ----------
  for (const s of [-1, 1]) {
    const laneOuter = s * (SIDE_X + L.laneX + L.laneHalf);
    for (let z = -ROAD_END_Z + 8; z < ROAD_END_Z - 8; z += 14.5) {
      if (EW.some(zc => Math.abs(z - zc) < L.crossHalf + 9)) continue;
      const w = rng.range(6.5, 8.5), d = rng.range(8.6, 10.2), wallH = rng.range(3.0, 4.8), fy = 0.5;
      const zz = z + rng.range(-1, 1);
      const back = laneOuter + s * rng.range(3.5, 5.5);
      const cx = back + s * d / 2;
      const sc = col(rng.pick(sidingColours)), rc = col(rng.pick(roofColours));
      I.add('foundation', mat4(cx, fy / 2, zz, 0, d + 0.12, fy + 0.1, w + 0.12));
      I.add('walls', mat4(cx, fy + wallH / 2, zz, 0, d, wallH, w), sc);
      const rh = (w / 2 + 0.3) * rng.range(0.6, 0.9);
      I.add('roofGable', mat4(cx, fy + wallH, zz, Math.PI / 2, w + 0.7, rh, d + 0.7), rc);
      for (const sx of [-1, 1]) { const g = gableSiding({ axis: 'x', at: 0, span: w, y0: fy + wallH, h: rh * (w / 2) / (w / 2 + 0.35), flip: sx > 0 }); g.translate(cx + sx * (d / 2 + 0.006), 0, zz); addGable(g, null, sc); }
      // back door and two windows facing the lane
      const fx = back - s * 0.04;
      I.add('door', mat4(fx, fy + 1.0, zz + rng.range(-1.5, 1.5), 0, 0.06, 2.0, 0.95), col(rng.pick(doorColours)));
      for (const dz of [-2.6, 2.6]) I.add('glass', mat4(fx, fy + 1.7, zz + dz, 0, 0.06, 1.3, 0.95));
      colliders.push({ type: 'box', kind: 'house', x: cx, z: zz, hw: d / 2, hd: w / 2 });
      occluders.push({ x: cx, z: zz, hw: d / 2, hd: w / 2, h: fy + wallH + rh });
      // yard fence along the lane behind each house
      const fxp = laneOuter + s * 0.7;
      I.add('fence', mat4(fxp, 0.75, zz, 0, 0.05, 1.5, 13.6));
      colliders.push({ type: 'box', kind: 'fence', x: fxp, z: zz, hw: 0.07, hd: 6.8 });
    }
  }

  for (const k of I.kinds.values()) {
    for (const [key,list] of k.chunks) {
      k.chunks.set(key,list.filter(([m]) => {
        const x=m.elements[12],z=m.elements[14];
        // Preserve power infrastructure on the public boulevard.
        return !inMansionSite(x,z);
      }));
    }
  }
  for (const arr of [colliders,occluders,newTrees]) {
    for(let i=arr.length-1;i>=0;i--) if(inMansionSite(arr[i].x,arr[i].z))arr.splice(i,1);
  }
  if (gableEnds.length) {
    const gm = matSiding.clone(); gm.vertexColors = true; gm.side = THREE.DoubleSide;
    const gmesh = new THREE.Mesh(mergeGeometries(gableEnds, false), gm);
    gmesh.name = 'gable-siding'; gmesh.castShadow = false; gmesh.receiveShadow = true;
    group.add(gmesh);
  }
  // ---------- residential carts: dark garbage + blue recycling, stored in the back yard by the lane ----------
  // City rule: with a back lane, carts go out at the edge of the back lane, an arm's length (1 m) apart and
  // from structures. Stored carts sit on the property just off the lane, never on the lane, sidewalk or in
  // front of a garage door. Candidates are tried in order and the first rule-clean pair wins.
  const placer = makePlacer({ colliders, zones: buildZones(L), mansion: typeof SITE_BOUNDS !== 'undefined' ? SITE_BOUNDS : null });
  let lotsWithCarts = 0;
  for (const lot of lots) {
    const { ry, toWorld } = lotFrame(lot);
    const g = garagesByLot.get(lot);
    const laneEdge = L.laneX - L.laneHalf;           // 34.4 m from the street centre line
    const cands = [];
    const addPairSpot = (la, dist) => {
      const [x, z] = toWorld(la, dist);
      // pair spaced along the lane; cart front (+z local) faces the lane
      const [x2, z2] = toWorld(la + 1, dist);
      const ax = x2 - x, az = z2 - z, al = Math.hypot(ax, az) || 1;
      const faceRy = lot.axis === 'z' ? (lot.side > 0 ? Math.PI / 2 : -Math.PI / 2) : (lot.side > 0 ? 0 : Math.PI);
      cands.push({ x, z, ry: faceRy, ax: ax / al, az: az / al });
    };
    const backDist = laneEdge - 1.35;                 // cart centre, ~0.95 m off the lane edge
    if (g) {
      // beside the garage, on either side, clear of the garage door apron
      for (const s of [1, -1]) addPairSpot(g.la + s * (g.gw / 2 + 1.0 + 0.85), backDist);
      for (const s of [1, -1]) addPairSpot(g.la + s * (g.gw / 2 + 1.0 + 0.85), backDist - 1.2);
      // otherwise in the back yard between house and garage
      for (const s of [1, -1]) addPairSpot(s * 4.6, g.dist - g.gd / 2 - 1.6);
    } else {
      for (const la of [4.8, -4.8, 3.2, -3.2]) addPairSpot(la, backDist);
      for (const la of [0, 2, -2]) addPairSpot(la, backDist - 1.5);
    }
    if (placer.placeCartPair(cands)) lotsWithCarts++;
  }
  group.add(buildCartMeshes(placer.placed.filter(p => p.type.startsWith('cart')), { castShadow: !low }));

  const stats = I.build(group);
  // Instanced roofs do not scale their UVs, and the shader hook is overwritten later.
  // Expand each roof instance into world space and bake slope UVs (u along eave, v up slope).
  const baked = [];
  group.traverse(o => { if (o.isInstancedMesh && (o.name === 'roofGable' || o.name === 'roofHip')) baked.push(o); });
  for (const im of baked) {
    const parts = [];
    const base = im.geometry.index ? im.geometry.toNonIndexed() : im.geometry;
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, m);
      const g = base.clone();
      g.applyMatrix4(m);
      const uvgeo = shingleUV(g);
      if (im.instanceColor) {
        im.getColorAt(i, col);
        const n = uvgeo.attributes.position.count;
        const arr = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) { arr[k*3] = col.r; arr[k*3+1] = col.g; arr[k*3+2] = col.b; }
        uvgeo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      }
      parts.push(uvgeo);
    }
    const mat = im.material.clone();
    if (im.instanceColor) mat.vertexColors = true;
    const mesh = new THREE.Mesh(mergeGeometries(parts, false), mat);
    mesh.name = im.name;
    mesh.castShadow = im.castShadow;
    mesh.receiveShadow = im.receiveShadow;
    im.parent.add(mesh);
    im.parent.remove(im);
  }
  block.treeSpots.push(...newTrees);
  return { group, houses: houses.length, trees: treeSpots.length, lots: lots.length, boulGrass, ...stats };
}
