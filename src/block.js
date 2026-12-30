// One older residential block built from rules + a seeded kit of parts.
// Layout ideas follow Meng To's "build-japanese-driving-towns" (road first, placements measured from the
// road centreline), "site-3d-game-structures" (level floor, foundation plinth meets the ground) and
// "texture-3d-game-landscapes" (separate town-scale, building-scale and foot-scale detail). MIT, Copyright (c) 2026 Meng To.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from './rng.js';
import { openGable, shingleUV, gableSiding, applyRoofUVShader } from './roofs.js';
import { buildZones, makePlacer, buildCartMeshes } from './placement.js';
import { asphaltTextures, concreteTexture, grassTexture, sidingTexture, shingleTexture, foundationTexture, leafTexture, barkTexture, radialSprite } from './textures.js';

export const LAYOUT = {
  roadHalf: 4.3,          // main street half width (kerb to kerb 8.6 m)
  streetEnd: 58,          // main street runs z = -58..58
  crossZ: 64.5,           // cross street centre lines
  crossHalf: 4.0,
  laneX: 37,              // back lanes behind the houses
  laneHalf: 2.6,
  kerbTop: 0.14,
  walkOut0: 6.1, walkOut1: 7.7,   // sidewalk band (x) after the grass boulevard
  lotFront: 13.2,         // front wall of houses
  lotPitch: 15.0,
  bound: 92,
  boundX: 124,            // expanded play area (neighbourhood.js) east-west limit
  boundZ: 214,            // expanded play area north-south limit
  sideX: 74,              // parallel streets either side of the main street
  outerCrossZ: 193.5,     // next cross streets north and south
};

// ---------- geometry bucket: collect parts per material, remember metre UVs ----------
class Bucket {
  constructor() { this.m = new Map(); }
  add(mat, geo, uvScale = null) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (uvScale) {
      // planar-ish UVs in metres: use dominant normal per triangle
      const p = g.attributes.position, n = g.attributes.normal;
      const uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i += 3) {
        const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
        for (let k = 0; k < 3; k++) {
          const x = p.getX(i + k), y = p.getY(i + k), z = p.getZ(i + k);
          let u, v;
          if (ny >= nx && ny >= nz) { u = x; v = z; } else if (nx >= nz) { u = z; v = y; } else { u = x; v = y; }
          uv[(i + k) * 2] = u / uvScale; uv[(i + k) * 2 + 1] = v / uvScale;
        }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    if (!this.m.has(mat)) this.m.set(mat, []);
    this.m.get(mat).push(g);
  }
  build(target, opts = {}) {
    const meshes = [];
    for (const [mat, list] of this.m) {
      const merged = mergeGeometries(list, false);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = opts.castShadow ?? true;
      mesh.receiveShadow = opts.receiveShadow ?? true;
      target.add(mesh); meshes.push(mesh);
    }
    return meshes;
  }
}

const M4 = new THREE.Matrix4();
function place(geo, { x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geo.clone();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  M4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(M4);
  return g;
}
function boxAt(w, h, d, x, y, z, ry = 0) { return place(new THREE.BoxGeometry(w, h, d), { x, y, z, ry }); }

// Gable prism: ridge along local Z (depth), width along X, from y=0 up to ridge.
function gablePrism(w, h, d, overhang = 0) {
  const W = w / 2 + overhang, D = d / 2 + overhang;
  const s = new THREE.Shape();
  s.moveTo(-W, 0); s.lineTo(W, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: D * 2, bevelEnabled: false });
  g.translate(0, 0, -D);
  return g;
}
// Hip roof: rectangle base, ridge along Z shortened by hip ends.
function hipRoof(w, d, h, overhang = 0) {
  const W = w / 2 + overhang, D = d / 2 + overhang;
  const ridge = Math.max(0.2, D - W);
  const p = [];
  const quad = (a, b, c, e) => p.push(...a, ...b, ...c, ...a, ...c, ...e);
  const tri = (a, b, c) => p.push(...a, ...b, ...c);
  const A = [-W, 0, D], B = [W, 0, D], C = [W, 0, -D], E = [-W, 0, -D];
  const R1 = [0, h, ridge], R2 = [0, h, -ridge];
  quad(A, B, R1, R1);            // front slope (degenerate quad ok)
  quad(C, E, R2, R2);
  quad(B, C, R2, R1);
  quad(E, A, R1, R2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

// ---------- materials ----------
function std(opts) { return new THREE.MeshStandardMaterial(opts); }

export const blockCarts = [];
export function buildBlock(scene, { seed = 1907, quality = 'high' } = {}) {
  const L = LAYOUT;
  const low = quality === 'low';
  const texSize = low ? 256 : 512;
  const group = new THREE.Group(); group.name = 'block';
  scene.add(group);
  const colliders = [];   // {type:'box', x, z, hw, hd, ry} or {type:'circle', x, z, r}
  const occluders = [];   // camera blockers: boxes with height {x,z,hw,hd,h}

  const asphalt = asphaltTextures(texSize, 11);
  const concrete = concreteTexture(texSize, 21, 4);
  const grass = grassTexture(texSize, 31);
  const siding = sidingTexture(low ? 256 : 512, 41);
  const shingle = shingleTexture(low ? 256 : 512, 51);
  const foundation = foundationTexture(256, 61);
  const bark = barkTexture(128, 81);

  const matAsphalt = std({ userData: { surf: 'asphalt' },  map: asphalt.map, normalMap: asphalt.normalMap, roughness: 0.92, normalScale: new THREE.Vector2(0.6, 0.6) });
  const matLane = std({ userData: { surf: 'lane' },  map: asphalt.map, normalMap: asphalt.normalMap, color: 0xb0a89c, roughness: 0.97 });
  const matConcrete = std({ userData: { surf: 'concrete' },  map: concrete.map, normalMap: concrete.normalMap, roughness: 0.88, normalScale: new THREE.Vector2(0.7, 0.7) });
  const matKerb = std({ userData: { surf: 'kerb' },  map: concrete.map, color: 0xd8d4cc, roughness: 0.85 });
  const matGrass = std({ userData: { surf: 'grass' },  map: grass, roughness: 1.0 });
  const matFound = std({ userData: { surf: 'foundation' },  map: foundation, roughness: 0.95 });
  const matTrimWhite = std({ color: 0xe9e4d8, roughness: 0.7 });
  const matDoor = std({ color: 0xffffff, roughness: 0.55 });
  const matGlass = new THREE.MeshPhysicalMaterial({ color: 0x1a242b, roughness: 0.06, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.4 });
  const matRoofTrim = std({ color: 0x3b3632, roughness: 0.8 });
  const matWood = std({ userData: { surf: 'wood' },  color: 0x8a7a64, roughness: 0.9 });
  const matDarkWood = std({ userData: { surf: 'wood' },  color: 0x4a3b2c, roughness: 0.9 });
  const matPole = std({ map: bark, color: 0x8a6a4a, roughness: 0.95 });
  const matMetal = std({ color: 0x4b4e50, metalness: 0.6, roughness: 0.5 });
  const matBin = std({ color: 0x2d4a33, roughness: 0.6 });
  const matBinBlue = std({ color: 0x28405e, roughness: 0.6 });

  const B = new Bucket();

  // ---------- ground ----------
  const groundPlane = new THREE.Mesh(new THREE.PlaneGeometry(L.boundX * 2 + 60, L.boundZ * 2 + 60), matGrass);
  groundPlane.rotation.x = -Math.PI / 2; groundPlane.position.y = -0.01; groundPlane.receiveShadow = true;
  grass.repeat.set(L.boundX / 2, L.boundZ / 2);
  group.add(groundPlane);

  // roads: main street, two cross streets, two back lanes. All flat at y=0.
  const roadPatches = [
    [0, 0, L.roadHalf * 2, L.streetEnd * 2 + 2 * L.crossHalf + 16],          // main, extended through crossings
    [0, L.crossZ, 190, L.crossHalf * 2], [0, -L.crossZ, 190, L.crossHalf * 2],
  ];
  for (const [x, z, w, d] of roadPatches) {
    const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2);
    B.add(matAsphalt, place(g, { x, y: 0.0, z }), 6);
  }
  for (const sx of [-1, 1]) {
    const g = new THREE.PlaneGeometry(L.laneHalf * 2, (L.crossZ - L.crossHalf) * 2); g.rotateX(-Math.PI / 2);
    B.add(matLane, place(g, { x: sx * L.laneX, y: 0.002, z: 0 }), 6);
  }

  // ---------- kerbs, boulevards, sidewalks along the main street ----------
  const zA = -(L.crossZ - L.crossHalf), zB = -zA; // street segment between cross streets
  const segLen = zB - zA;
  for (const sx of [-1, 1]) {
    // kerb
    B.add(matKerb, boxAt(0.18, L.kerbTop + 0.02, segLen, sx * (L.roadHalf + 0.09), (L.kerbTop - 0.02) / 2 + 0.0, 0), 2);
    // boulevard grass strip (slightly raised)
    const boul = new THREE.PlaneGeometry(L.walkOut0 - L.roadHalf - 0.18, segLen); boul.rotateX(-Math.PI / 2);
    B.add(matGrass, place(boul, { x: sx * ((L.roadHalf + 0.18 + L.walkOut0) / 2), y: L.kerbTop - 0.01, z: 0 }), 3);
    // sidewalk
    B.add(matConcrete, boxAt(L.walkOut1 - L.walkOut0, L.kerbTop, segLen, sx * ((L.walkOut0 + L.walkOut1) / 2), L.kerbTop / 2, 0), 1.5);
  }
  // cross street sidewalks (north and south ends), simple raised strips on the house side
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const x0 = L.roadHalf + 0.2, x1 = L.laneX + L.laneHalf + 3;
      const zc = sz * (L.crossZ + L.crossHalf + 1.0);
      B.add(matKerb, boxAt(x1 - x0, L.kerbTop + 0.02, 0.18, sx * (x0 + x1) / 2, L.kerbTop / 2, sz * (L.crossZ + L.crossHalf + 0.09)), 2);
      B.add(matConcrete, boxAt(x1 - x0, L.kerbTop, 1.8, sx * (x0 + x1) / 2, L.kerbTop / 2, zc), 1.5);
    }
  }

  // ---------- houses ----------
  const rngLots = makeRng(seed);
  const rngHouse = makeRng(seed * 7 + 1);
  const sidingColours = ['#d8c79a', '#9fb0a0', '#b9c6cf', '#c9b7a3', '#e2ddd0', '#a9b59a', '#c7a58c', '#8fa0ad', '#d6c3b0', '#b7a88e', '#cfd3c2'];
  const trimColours = ['#f1ece1', '#efe6d2', '#5b3a2e', '#2f3f4a', '#6e2a26', '#f1ece1', '#3d4a3a'];
  const roofColours = ['#6b6258', '#5a5550', '#6e5a4a', '#4f5357', '#75614f', '#5d5852'];
  const doorColours = ['#7a2d27', '#2d4a5e', '#3e5a3a', '#d8d2c4', '#5a3b2a', '#8a6a2a'];
  const houses = [];
  const lotsPerSide = 6;
  const lotCentres = [];
  for (let i = 0; i < lotsPerSide; i++) lotCentres.push((i - (lotsPerSide - 1) / 2) * L.lotPitch + rngLots.range(-0.6, 0.6));
  // drop one lot on the west side to make a gap with a garden (variety), keep 11 houses
  const skipWest = 2;
  const colourOrder = rngHouse.shuffle(sidingColours);
  let ci = 0;
  for (const side of [-1, 1]) {
    for (let i = 0; i < lotsPerSide; i++) {
      if (side === -1 && i === skipWest) continue;
      const z = lotCentres[i] + rngLots.range(-0.5, 0.5);
      const spec = {
        side, z,
        w: rngHouse.range(6.4, 8.4),
        d: rngHouse.range(8.2, 10.6),
        storeys: rngHouse.chance(0.45) ? 1.5 : 1,
        wallH: 0,
        roof: rngHouse.pick(['frontGable', 'frontGable', 'sideGable', 'hip', 'crossGable']),
        pitch: rngHouse.range(0.55, 0.95),
        siding: colourOrder[ci % colourOrder.length],
        trim: rngHouse.pick(trimColours),
        roofColour: rngHouse.pick(roofColours),
        door: rngHouse.pick(doorColours),
        porch: rngHouse.pick(['full', 'full', 'stoop', 'enclosed', 'half']),
        foundationH: rngHouse.range(0.45, 0.7),
        dormer: false,
        chimney: rngHouse.chance(0.55),
        bay: rngHouse.chance(0.3),
        setback: rngHouse.range(-0.6, 1.4),
        fenceFront: rngHouse.pick(['none', 'picket', 'chain', 'none', 'picket']),
        seed: rngHouse.int(1, 1e6),
      };
      ci++;
      spec.wallH = spec.storeys === 1.5 ? rngHouse.range(4.3, 4.8) : rngHouse.range(3.0, 3.4);
      spec.dormer = spec.storeys === 1.5 && rngHouse.chance(0.6);
      houses.push(spec);
    }
  }

  const houseMats = new Map();
  const sidingMat = (hex) => { if (!houseMats.has('s' + hex)) houseMats.set('s' + hex, std({ userData: { surf: 'siding' },  map: siding.map, normalMap: siding.normalMap, color: new THREE.Color(hex), roughness: 0.78, normalScale: new THREE.Vector2(0.8, 0.8) })); return houseMats.get('s' + hex); };
  const roofMat = (hex) => { if (!houseMats.has('r' + hex)) houseMats.set('r' + hex, applyRoofUVShader(std({ userData: { surf: 'roof' },  map: shingle.map, normalMap: shingle.normalMap, color: new THREE.Color(hex), roughness: 0.95 }))); return houseMats.get('r' + hex); };
  const trimMat = (hex) => { if (!houseMats.has('t' + hex)) houseMats.set('t' + hex, std({ color: new THREE.Color(hex), roughness: 0.68 })); return houseMats.get('t' + hex); };

  for (const h of houses) buildHouse(h);

  function buildHouse(h) {
    const hr = makeRng(h.seed);
    const local = new Bucket();
    const fy = h.foundationH;           // floor level above ground
    const W = h.w, D = h.d;
    const sm = sidingMat(h.siding), rm = roofMat(h.roofColour), tm = trimMat(h.trim);
    // foundation plinth from below ground to floor, slightly wider than walls
    local.add(matFound, boxAt(W + 0.12, fy + 0.1, D + 0.12, 0, (fy - 0.1) / 2, 0), 1.6);
    // walls
    local.add(sm, boxAt(W, h.wallH, D, 0, fy + h.wallH / 2, 0), 2.2);
    const eaveY = fy + h.wallH;
    const ov = 0.38; // roof overhang

    // corner boards
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) local.add(tm, boxAt(0.12, h.wallH, 0.12, sx * (W / 2 + 0.005), fy + h.wallH / 2, sz * (D / 2 + 0.005)));
    // water table board
    local.add(tm, boxAt(W + 0.06, 0.12, D + 0.06, 0, fy + 0.06, 0));

    // roof
    const roofH = (W / 2 + ov) * h.pitch * (h.roof === 'sideGable' ? 0.8 : 1.0);
    const roofParts = [];
    const addRoofSlab = (geo, x, y, z, ry) => { const g = place(geo, { x, y, z, ry }); roofParts.push(g); };
    const sidingEnds = [];
    const addGableSiding = (opts, x, z) => { const g = gableSiding(opts); g.translate(x, 0, z); sidingEnds.push(g); };
    if (h.roof === 'frontGable' || h.roof === 'crossGable') {
      // ridge runs front-to-back (local Z)
      addRoofSlab(openGable(W + ov * 2, roofH, D + ov * 2), 0, eaveY, 0, 0);
      // gable end walls: siding triangles front and back, same material/scale as the wall, at the wall plane
      for (const sz of [-1, 1]) addGableSiding({ axis: 'z', at: sz * (D / 2 + 0.006), span: W, y0: eaveY, h: roofH * (W / 2) / (W / 2 + ov), flip: sz < 0 }, 0, 0);
      // close the open rake overhang: full-size siding triangle just behind the barge board
      for (const sz of [-1, 1]) addGableSiding({ axis: 'z', at: sz * (D / 2 + ov - 0.012), span: W + ov * 2, y0: eaveY, h: roofH, flip: sz < 0 }, 0, 0);
      const slopeLen = Math.hypot(W / 2 + ov, roofH);
      const ang = Math.atan2(roofH, W / 2 + ov);
      for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
        const fb = new THREE.BoxGeometry(slopeLen, 0.18, 0.04);
        fb.rotateZ(-sx * ang);
        local.add(tm, place(fb, { x: sx * (W / 2 + ov) / 2, y: eaveY + roofH / 2 + 0.02, z: sz * (D / 2 + ov + 0.02) }));
      }
      for (const sx of [-1, 1]) local.add(tm, boxAt(0.04, 0.18, D + ov * 2, sx * (W / 2 + ov), eaveY - 0.04, 0));
      if (h.roof === 'crossGable') {
        const cw = W * 0.48, ch = (cw / 2) * (h.pitch + 0.15);
        const cg = openGable(cw + 0.5, ch, 2.6); cg.rotateY(Math.PI / 2);
        roofParts.push(place(cg, { x: -W * 0.2, y: eaveY + 0.1, z: D / 2 + 0.6 }));
        // front gable end of the cross gable, siding
        const gs = gableSiding({ axis: 'x', at: 0, span: cw, y0: eaveY + 0.1, h: ch * (cw / 2) / (cw / 2 + 0.25) });
        gs.rotateY(Math.PI / 2);
        gs.translate(-W * 0.2, 0, D / 2 + 0.6 + 1.3 + 0.006);
        sidingEnds.push(gs);
      }
    } else if (h.roof === 'sideGable') {
      const rh = (D / 2 + ov) * h.pitch * 0.9;
      const gp = openGable(D + ov * 2, rh, W + ov * 2); gp.rotateY(Math.PI / 2);
      addRoofSlab(gp, 0, eaveY, 0, 0);
      for (const sx of [-1, 1]) addGableSiding({ axis: 'x', at: sx * (W / 2 + 0.006), span: D, y0: eaveY, h: rh * (D / 2) / (D / 2 + ov), flip: sx > 0 }, 0, 0);
      for (const sx of [-1, 1]) addGableSiding({ axis: 'x', at: sx * (W / 2 + ov - 0.012), span: D + ov * 2, y0: eaveY, h: rh, flip: sx > 0 }, 0, 0);
      for (const sz of [-1, 1]) local.add(tm, boxAt(W + ov * 2, 0.18, 0.04, 0, eaveY - 0.04, sz * (D / 2 + ov)));
      for (const sx of [-1, 1]) {
        const slopeLen = Math.hypot(D / 2 + ov, rh);
        const ang = Math.atan2(rh, D / 2 + ov);
        for (const sz of [-1, 1]) {
          const fb = new THREE.BoxGeometry(0.04, 0.18, slopeLen);
          fb.rotateX(sz * ang);
          local.add(tm, place(fb, { x: sx * (W / 2 + ov + 0.02), y: eaveY + rh / 2 + 0.02, z: sz * (D / 2 + ov) / 2 }));
        }
      }
    } else {
      const rh = (W / 2 + ov) * h.pitch * 0.8;
      addRoofSlab(hipRoof(W, D, rh, ov), 0, eaveY, 0, 0);
      for (const sz of [-1, 1]) local.add(tm, boxAt(W + ov * 2, 0.18, 0.04, 0, eaveY - 0.04, sz * (D / 2 + ov)));
      for (const sx of [-1, 1]) local.add(tm, boxAt(0.04, 0.18, D + ov * 2, sx * (W / 2 + ov), eaveY - 0.04, 0));
    }

    if (h.dormer) {
      const dw = 2.0, dd = 2.2, dh = 1.5;
      const dz = hr.range(-1.5, 1.5);
      // keep the dormer behind the front gable wall; it used to poke through once the shingled end cap was removed
      const dormerZ = D / 2 - dd / 2 + 0.1 - 0.42;
      const dormerX = 1.55 + hr.range(-0.25, 0.25); // down one slope so the dormer rises out of the roof instead of sitting under the ridge
      local.add(sm, boxAt(dw, dh, dd, dormerX, eaveY + dh / 2 - 0.1, dormerZ), 2.2);
      const dr = openGable(dw + 0.3, 0.6, dd + 0.3);
      roofParts.push(place(dr, { x: dormerX, y: eaveY + dh - 0.1, z: dormerZ }));
      for (const sz of [-1, 1]) {
        const gs = gableSiding({ axis: 'z', at: 0, span: dw, y0: eaveY + dh - 0.1, h: 0.6 * (dw / 2) / (dw / 2 + 0.15), flip: sz < 0 });
        gs.translate(dormerX, 0, dormerZ + sz * (dd / 2 + 0.006));
        sidingEnds.push(gs);
        // close the dormer rake overhang, same siding, just behind the roof end
        const go = gableSiding({ axis: 'z', at: 0, span: dw + 0.3, y0: eaveY + dh - 0.1, h: 0.6, flip: sz < 0 });
        go.translate(dormerX, 0, dormerZ + sz * ((dd + 0.3) / 2 - 0.012));
        sidingEnds.push(go);
      }
      addWindow(local, tm, dormerX, eaveY + dh / 2 - 0.05, dormerZ + dd / 2 + 0.02, 1.0, 0.95, 0);
    }
    if (h.chimney) {
      const cx = hr.range(-W * 0.3, W * 0.3), cz = hr.range(-D * 0.3, D * 0.3);
      local.add(std({ color: 0x8a4a38, roughness: 0.95 }), boxAt(0.55, roofH + 1.3, 0.55, cx, eaveY + (roofH + 1.3) / 2 - 0.2, cz));
    }

    // ---------- front facade (local +Z) ----------
    const frontZ = D / 2;
    const winW = 0.95, winH = 1.45;
    const doorX = hr.range(-W * 0.25, W * 0.25);
    // door
    local.add(tm, boxAt(1.2, 2.25, 0.08, doorX, fy + 1.12, frontZ + 0.02));
    local.add(matDoor, place(boxAt(0.95, 2.05, 0.06, doorX, fy + 1.02, frontZ + 0.06), {}), 1);
    local.m.get(matDoor)?.length; // door colour handled below
    // front windows
    const spots = [];
    for (const sx of [-1, 1]) {
      const x = sx * W * 0.31;
      if (Math.abs(x - doorX) > 1.2) spots.push(x);
    }
    if (!spots.length) spots.push(-W * 0.32, W * 0.32);
    for (const x of spots) addWindow(local, tm, x, fy + 1.75, frontZ + 0.02, winW, winH, 0);
    if (h.storeys === 1.5 && h.roof !== 'frontGable' && h.roof !== 'crossGable') {
      // upper windows only when the gable faces the side
    }
    if ((h.roof === 'frontGable' || h.roof === 'crossGable')) {
      // attic window in the gable
      addWindow(local, tm, hr.range(-0.4, 0.4), eaveY + (W / 2) * h.pitch * 0.38, frontZ + 0.03, 0.7, 0.8, 0);
    }
    // side windows
    for (const sx of [-1, 1]) {
      const n = 2 + (hr.chance(0.5) ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const z = -D / 2 + (k + 1) * D / (n + 1);
        const g = boxAt(0.06, winH, winW, sx * (W / 2 + 0.02), fy + 1.75, z);
        local.add(tm, boxAt(0.07, winH + 0.18, winW + 0.18, sx * (W / 2 + 0.02), fy + 1.75, z));
        local.add(matGlass, boxAt(0.08, winH, winW, sx * (W / 2 + 0.03), fy + 1.75, z));
        local.add(tm, boxAt(0.09, 0.04, winW, sx * (W / 2 + 0.035), fy + 1.75, z));
        local.add(tm, boxAt(0.12, 0.06, winW + 0.24, sx * (W / 2 + 0.05), fy + 1.75 - winH / 2 - 0.06, z));
      }
    }
    // back door
    local.add(tm, boxAt(1.05, 2.1, 0.06, hr.range(-1, 1), fy + 1.05, -D / 2 - 0.03));

    // ---------- porch ----------
    const porchDepth = 2.1;
    let porchFront = frontZ;
    if (h.porch !== 'stoop') {
      const pw = h.porch === 'half' ? W * 0.55 : W + 0.1;
      const px = h.porch === 'half' ? -W * 0.2 : 0;
      porchFront = frontZ + porchDepth;
      // porch deck
      local.add(matWood, boxAt(pw, 0.12, porchDepth, px, fy - 0.06, frontZ + porchDepth / 2));
      local.add(matFound, boxAt(pw, fy - 0.1, porchDepth, px, (fy - 0.1) / 2, frontZ + porchDepth / 2), 1.6);
      const roofY = fy + 2.55;
      if (h.porch === 'enclosed') {
        // enclosed porch: siding walls with a row of windows
        local.add(sm, boxAt(pw, 2.5, porchDepth, px, fy + 1.25, frontZ + porchDepth / 2), 2.2);
        const n = 3;
        for (let k = 0; k < n; k++) addWindow(local, tm, px - pw / 2 + (k + 0.5) * pw / n, fy + 1.55, porchFront + 0.02, 1.1, 1.2, 0);
        roofParts.push(boxAt(pw + 0.5, 0.16, porchDepth + 0.4, px, roofY + 0.1, frontZ + porchDepth / 2 + 0.1));
      } else {
        // posts and railing
        const posts = h.porch === 'half' ? 2 : 3;
        for (let k = 0; k < posts; k++) {
          const x = px - pw / 2 + 0.12 + k * (pw - 0.24) / (posts - 1);
          local.add(tm, boxAt(0.16, roofY - fy, 0.16, x, fy + (roofY - fy) / 2, porchFront - 0.12));
        }
        // railings with balusters, leaving a gap at the steps
        for (const [a, b] of [[px - pw / 2, doorX - 0.65], [doorX + 0.65, px + pw / 2]]) {
          if (b - a < 0.4) continue;
          local.add(tm, boxAt(b - a, 0.07, 0.08, (a + b) / 2, fy + 0.9, porchFront - 0.12));
          const nb = Math.floor((b - a) / 0.16);
          for (let k = 1; k < nb; k++) local.add(tm, boxAt(0.035, 0.84, 0.035, a + k * (b - a) / nb, fy + 0.45, porchFront - 0.12));
        }
        // porch roof, slight slope
        const pr = boxAt(pw + 0.5, 0.14, porchDepth + 0.5, px, roofY + 0.12, frontZ + porchDepth / 2 + 0.1);
        roofParts.push(pr);
        local.add(tm, boxAt(pw + 0.54, 0.16, 0.04, px, roofY + 0.1, porchFront + 0.36));
      }
      // steps down to ground
      const steps = Math.max(2, Math.round(fy / 0.18));
      for (let k = 0; k < steps; k++) {
        const sh = fy * (steps - k) / steps;
        local.add(matConcrete, boxAt(1.3, sh, 0.3, doorX, sh / 2, porchFront + 0.15 + k * 0.3), 1.5);
      }
      // front walk
      local.add(matConcrete, boxAt(1.1, 0.05, L.lotFront + h.setback - porchFront - steps * 0.3 + 0.3 - L.walkOut1 + L.walkOut1, doorX, 0.025, 0), 1.5);
    } else {
      const steps = Math.max(2, Math.round(fy / 0.18));
      for (let k = 0; k < steps; k++) {
        const sh = fy * (steps - k) / steps;
        local.add(matConcrete, boxAt(1.4, sh, 0.3, doorX, sh / 2, frontZ + 0.15 + k * 0.3), 1.5);
      }
      local.add(tm, boxAt(1.8, 0.12, 1.1, doorX, fy + 2.5, frontZ + 0.5));
    }

    for (const g of roofParts) local.add(rm, shingleUV(g));
    for (const g of sidingEnds) local.add(sm, g);

    // place into world: local +Z faces the street
    const x = h.side * (L.lotFront + h.setback + D / 2);
    const ry = h.side > 0 ? -Math.PI / 2 : Math.PI / 2;
    const holder = new THREE.Group();
    const meshes = local.build(holder);
    holder.position.set(x, 0, h.z);
    holder.rotation.y = ry;
    group.add(holder);
    // door colour: tint by cloning material per house (cheap)
    holder.traverse(o => { if (o.isMesh && o.material === matDoor) o.material = std({ color: new THREE.Color(h.door), roughness: 0.55 }); });

    // collider in world: axis-aligned since rotation is +-90 deg
    const hw = D / 2 + (h.porch !== 'stoop' ? 1.1 : 0.3), hd = W / 2 + 0.2;
    const cx = h.side * (L.lotFront + h.setback + D / 2 - (h.porch !== 'stoop' ? 1.1 : 0.3));
    colliders.push({ type: 'box', kind: 'house', x: cx, z: h.z, hw, hd });
    occluders.push({ x: cx, z: h.z, hw, hd, h: eaveY + roofH });
    h.world = { x, z: h.z, ry, frontX: h.side * (L.lotFront + h.setback), doorX };
  }

  function addWindow(local, tm, x, y, z, w, hgt, ry) {
    local.add(tm, boxAt(w + 0.18, hgt + 0.18, 0.07, x, y, z));
    local.add(matGlass, boxAt(w, hgt, 0.08, x, y, z + 0.005));
    local.add(tm, boxAt(0.04, hgt, 0.09, x, y, z + 0.01));
    local.add(tm, boxAt(w, 0.04, 0.09, x, y + hgt * 0.12, z + 0.01));
    local.add(tm, boxAt(w + 0.26, 0.06, 0.14, x, y - hgt / 2 - 0.07, z + 0.04));
  }

  // ---------- fences between and in front of lots ----------
  const rngFence = makeRng(seed + 99);
  const fenceMat = std({ userData: { surf: 'wood' },  map: bark, color: 0xb59a76, roughness: 0.95 });
  const picketMat = std({ color: 0xd9d3c4, roughness: 0.8 });
  const chainTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 64, 64);
    g.strokeStyle = '#b9bdc0'; g.lineWidth = 3;
    for (let k = -64; k < 128; k += 16) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke();
      g.beginPath(); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const chainMat = std({ map: chainTex, color: 0xd0d4d6, metalness: 0.6, roughness: 0.5, alphaTest: 0.4, side: THREE.DoubleSide });
  for (const h of houses) {
    const s = h.side;
    if (h.fenceFront !== 'none') {
      const fx = s * (L.walkOut1 + 0.5);
      const z0 = h.z - L.lotPitch / 2 + 0.4, z1 = h.z + L.lotPitch / 2 - 0.4;
      const mat = h.fenceFront === 'picket' ? picketMat : chainMat;
      const hgt = h.fenceFront === 'picket' ? 0.9 : 1.1;
      const gapA = h.z + h.world.doorX * -s - 0.7, gapB = gapA + 1.4; // opening at the front walk (approx)
      for (const [a, b] of [[z0, gapA], [gapB, z1]]) {
        if (b - a < 0.3) continue;
        if (h.fenceFront === 'picket') {
          const n = Math.floor((b - a) / 0.16);
          for (let k = 0; k <= n; k++) {
            const z = a + k * (b - a) / Math.max(1, n);
            const pk = new THREE.CylinderGeometry(0.001, 0.045, 0.12, 4); // pointed cap
            B.add(picketMat, boxAt(0.025, hgt, 0.09, fx, hgt / 2, z));
            B.add(picketMat, place(new THREE.ConeGeometry(0.06, 0.1, 4), { x: fx, y: hgt + 0.05, z, ry: Math.PI / 4 }));
          }
          for (const yy of [0.25, hgt - 0.2]) B.add(picketMat, boxAt(0.03, 0.07, b - a, fx - s * 0.025, yy, (a + b) / 2));
        } else {
          const pl = new THREE.PlaneGeometry(b - a, hgt); pl.rotateY(Math.PI / 2);
          B.add(chainMat, place(pl, { x: fx, y: hgt / 2 + 0.03, z: (a + b) / 2 }), 0.18);
          B.add(matMetal, boxAt(0.035, 0.035, b - a, fx, hgt + 0.03, (a + b) / 2));
        }
        const np = Math.floor((b - a) / 2.2);
        for (let k = 0; k <= np; k++) B.add(h.fenceFront === 'picket' ? picketMat : matMetal, boxAt(0.09, hgt + 0.14, 0.09, fx, (hgt + 0.14) / 2, a + k * (b - a) / Math.max(1, np)));
        colliders.push({ type: 'box', kind: 'fence', x: fx, z: (a + b) / 2, hw: 0.07, hd: (b - a) / 2 });
      }
    }
    // side fence between lots, from front yard back to lane
    const zf = h.z + L.lotPitch / 2;
    if (zf < zB - 1) {
      const x0 = s * (L.walkOut1 + 0.6), x1 = s * (L.laneX - L.laneHalf - 0.6);
      const fh = rngFence.range(1.2, 1.7);
      const len = Math.abs(x1 - x0), xa = Math.min(x0, x1);
      const npl = Math.floor(len / 0.15);
      for (let k = 0; k < npl; k++) {
        const x = xa + (k + 0.5) * len / npl;
        const ph = fh + rngFence.range(-0.03, 0.03);
        B.add(fenceMat, boxAt(len / npl - 0.012, ph, 0.025, x, ph / 2, zf + (k % 2) * 0.012));
      }
      for (const yy of [fh * 0.25, fh * 0.8]) B.add(fenceMat, boxAt(len, 0.08, 0.03, (x0 + x1) / 2, yy, zf - 0.025));
      const npo = Math.ceil(len / 2.4);
      for (let k = 0; k <= npo; k++) B.add(matDarkWood, boxAt(0.1, fh + 0.12, 0.1, xa + k * len / npo, (fh + 0.12) / 2, zf));
      colliders.push({ type: 'box', kind: 'fence', x: (x0 + x1) / 2, z: zf, hw: len / 2, hd: 0.07 });
    }
  }
  // ---------- boulevard trees: varied height, crown shape, visible branches, lighter bark ----------
  const rngTree = makeRng(seed + 5);
  const leafA = leafTexture(low ? 128 : 256, 71, [186, 138, 52]);
  const treeSpots = [];
  for (const sx of [-1, 1]) for (let z = zA + 5; z < zB - 3; z += 11.5) {
    const zz = z + rngTree.range(-1.2, 1.2);
    if (zz < -46 && zz > -56) continue; // keep the start view clear
    if (sx > 0) continue; // east boulevard carries the power poles and overhead wires: no trees in line with the wires
    // keep >= 8 m from the wire lines on the south boulevards of the cross streets (z = crossZ - crossHalf - 1)
    if ([-L.crossZ, L.crossZ].some(zc => Math.abs(zz - (zc - (L.crossHalf + 1.0))) < 8.0)) continue;
    treeSpots.push({ x: sx * (L.roadHalf + 1.05), z: zz, s: rngTree.range(0.8, 1.25), r: rngTree(), tall: rngTree.range(0.85, 1.35), wide: rngTree.range(0.75, 1.15), thin: rngTree.chance(0.35), lean: rngTree.range(-0.05, 0.05) });
  }
  const barkLight = std({ map: bark, color: 0xc9b79c, roughness: 0.95 });
  const woodParts = [];
  const cardGeo = new THREE.PlaneGeometry(1, 1);
  const cardsPerTree = low ? 5 : 9;
  const leafMat = new THREE.MeshStandardMaterial({ userData: { surf: 'leaf' }, map: leafA, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 });
  const cards = new THREE.InstancedMesh(cardGeo, leafMat, treeSpots.length * (cardsPerTree + (low ? 3 : 4)));
  cards.castShadow = !low;
  let ci2 = 0;
  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const branch = (from, to, r0, r1) => {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r1, r0, len, 5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize()));
    g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    woodParts.push(g.index ? g.toNonIndexed() : g);
  };
  for (const t of treeSpots) {
    const trunkH = 3.0 * t.s * t.tall;
    const base = new THREE.Vector3(t.x, L.kerbTop - 0.02, t.z);
    const top = new THREE.Vector3(t.x + t.lean * trunkH, base.y + trunkH, t.z + t.lean * 0.5 * trunkH);
    branch(base, top, 0.19 * t.s, 0.11 * t.s);
    colliders.push({ type: 'circle', kind: 'tree', x: t.x, z: t.z, r: 0.22 });
    // canopy raised so the leaf cards sit over the branch tips instead of below them
    const crownC = new THREE.Vector3(top.x, top.y + 2.05 * t.s * t.wide, top.z);
    const tips = [];
    const nb = low ? 3 : 4;
    for (let b = 0; b < nb; b++) {
      const a = t.r * 6.28 + (b / nb) * Math.PI * 2 + rngTree.range(-0.3, 0.3);
      const from = new THREE.Vector3().lerpVectors(base, top, rngTree.range(0.62, 0.9));
      const to = new THREE.Vector3(top.x + Math.cos(a) * 1.3 * t.s * t.wide, top.y + rngTree.range(1.0, 2.0) * t.s, top.z + Math.sin(a) * 1.3 * t.s * t.wide);
      branch(from, to, 0.08 * t.s, 0.035 * t.s);
      tips.push(to);
    }
    const nCards = t.thin ? Math.max(3, cardsPerTree - 3) : cardsPerTree;
    // leaf cards ~1.8x larger than before: fuller, lush crowns
    const LEAF = 1.8;
    for (let k = 0; k < cardsPerTree; k++) {
      if (k >= nCards) { dummy.scale.set(0.0001, 0.0001, 0.0001); dummy.position.set(0, -10, 0); dummy.updateMatrix(); cards.setMatrixAt(ci2++, dummy.matrix); continue; }
      const a = (k / nCards) * Math.PI + t.r * 3;
      const rr = 2.9 * t.s * t.wide * rngTree.range(0.7, 1.0) * LEAF;
      dummy.position.set(crownC.x + rngTree.range(-0.6, 0.6), crownC.y + rngTree.range(-0.35, 0.75) * t.tall, crownC.z + rngTree.range(-0.6, 0.6));
      dummy.rotation.set(rngTree.range(-0.35, 0.35), a, rngTree.range(-0.25, 0.25));
      dummy.scale.set(rr, rr * (0.75 + 0.35 * t.tall), 1);
      dummy.updateMatrix();
      cards.setMatrixAt(ci2++, dummy.matrix);
    }
    // one leaf cluster wrapped around each branch tip so no bare branch sticks out into empty air
    for (let b = 0; b < (low ? 3 : 4); b++) {
      const tip = tips[b];
      if (!tip) { dummy.scale.set(0.0001, 0.0001, 0.0001); dummy.position.set(0, -10, 0); dummy.updateMatrix(); cards.setMatrixAt(ci2++, dummy.matrix); continue; }
      const rr = 2.5 * t.s * t.wide * LEAF * rngTree.range(0.9, 1.05);
      dummy.position.set(crownC.x + (tip.x - top.x) * 0.75, Math.max(tip.y + 0.45 * t.s, crownC.y + 0.1 * t.s), crownC.z + (tip.z - top.z) * 0.75);
      dummy.rotation.set(rngTree.range(-0.3, 0.3), t.r * 3 + b * 0.8 + 0.4, rngTree.range(-0.2, 0.2));
      dummy.scale.set(rr, rr * 0.9, 1);
      dummy.updateMatrix();
      cards.setMatrixAt(ci2++, dummy.matrix);
    }
  }
  if (woodParts.length) {
    const wood = new THREE.Mesh(mergeGeometries(woodParts), barkLight);
    wood.castShadow = true; wood.receiveShadow = true;
    group.add(wood);
  }
  group.add(cards);
  // ---------- power poles on the east boulevard with wires ----------
  const poleZs = [-33, -15, 15, 33];
  const wirePts = [];
  for (const z of poleZs) {
    const x = L.roadHalf + 1.0;
    B.add(matPole, place(new THREE.CylinderGeometry(0.13, 0.18, 9.5, 8), { x, y: 4.75, z }));
    B.add(matPole, boxAt(0.12, 0.12, 2.2, x, 8.7, z));
    B.add(matPole, boxAt(0.12, 0.12, 1.6, x, 8.0, z));
    colliders.push({ type: 'circle', kind: 'pole', x, z, r: 0.22 });
    if (rngFence.chance(0.5)) B.add(matMetal, place(new THREE.CylinderGeometry(0.28, 0.28, 0.7, 10), { x: x - 0.35, y: 7.3, z }));
  }
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1a1a1a });
  const wireVerts = [];
  for (let i = 0; i < poleZs.length - 1; i++) {
    for (const [dy, dz] of [[8.7, -1.0], [8.7, 1.0], [8.7, -0.4], [8.0, 0.7], [8.0, -0.7]]) {
      const x = L.roadHalf + 1.0;
      const segs = 10;
      for (let k = 0; k < segs; k++) {
        const t0 = k / segs, t1 = (k + 1) / segs;
        const sag = (t) => Math.sin(t * Math.PI) * 0.55;
        wireVerts.push(x, poleZs[i] * 0 + dy - sag(t0), THREE.MathUtils.lerp(poleZs[i], poleZs[i + 1], t0) + dz);
        wireVerts.push(x, dy - sag(t1), THREE.MathUtils.lerp(poleZs[i], poleZs[i + 1], t1) + dz);
      }
    }
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
  group.add(new THREE.LineSegments(wireGeo, wireMat));

  // ---------- street clutter ----------
  const rngClutter = makeRng(seed + 17);
  const heroCartLots = [];
  for (const h of houses) {
    const s = h.side;
    heroCartLots.push({ s, z: h.z });
  }
  // hydrant, mailbox-like boxes avoided (no text), a bench? keep simple: hydrants
  for (const [x, z] of [[-(L.roadHalf + 1.0), -22], [L.roadHalf + 1.0, 30]]) {
    B.add(std({ color: 0x9e2b22, roughness: 0.6 }), place(new THREE.CylinderGeometry(0.14, 0.16, 0.7, 10), { x, y: L.kerbTop + 0.35, z }));
    colliders.push({ type: 'circle', kind: 'hydrant', x, z, r: 0.2 });
  }
  // street name blade at the north-east corner: blank coloured blades, no names
  {
    const x = L.roadHalf + 1.2, z = zB + 1.2;
    B.add(matMetal, place(new THREE.CylinderGeometry(0.04, 0.04, 3.0, 6), { x, y: 1.5, z }));
    B.add(std({ color: 0x1f4d3a, roughness: 0.5 }), boxAt(0.03, 0.2, 0.9, x, 2.85, z + 0.4));
    B.add(std({ color: 0x1f4d3a, roughness: 0.5 }), boxAt(0.9, 0.2, 0.03, x + 0.4, 2.62, z));
  }

  // ---------- back-lane garages, far-side lane houses and houses across the cross streets (fills the horizon) ----------
  const rngFar = makeRng(seed + 31);
  const farSidings = ['#b9ad97', '#8e9b8a', '#a58a6e', '#c2b59c', '#7f8c99', '#b09a7a', '#9c8b78'].map(c => std({ map: siding.map, color: c, roughness: 0.85 }));
  const farRoof = applyRoofUVShader(std({ userData: { surf: 'roof' }, map: shingle.map, color: 0x6b625a, roughness: 0.95 }));
  const garageDoor = std({ color: 0xd8d2c4, roughness: 0.7 });
  const gable = (w, d, rise) => {
    // triangular prism roof, ridge along z
    const sh = new THREE.Shape();
    sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, rise); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d / 2);
    return g;
  };
  const simpleHouse = (x, z, ry, w, d, wallH, rise, sm, roofRise = rise) => {
    B.add(sm, boxAt(w, wallH, d, x, wallH / 2, z, ry), 2.2);
    B.add(farRoof, shingleUV(place(openGable(w + 0.6, roofRise, d + 0.6), { x, y: wallH, z, ry })));
    for (const sz of [-1, 1]) {
      const gs = gableSiding({ axis: 'z', at: sz * ((d + 0.6) / 2 - 0.3 + 0.006), span: w, y0: wallH, h: roofRise * (d / 2) / (d / 2 + 0.3), flip: sz < 0 });
      B.add(sm, place(gs, { x, y: 0, z, ry }));
      const go = gableSiding({ axis: 'z', at: sz * ((d + 0.6) / 2 - 0.012), span: w + 0.6, y0: wallH, h: roofRise, flip: sz < 0 });
      B.add(sm, place(go, { x, y: 0, z, ry }));
    }
  };
  for (const s of [-1, 1]) {
    // garages behind lots, doors facing the lane
    for (let z = zA + 6; z < zB - 4; z += 15) {
      if (rngFar.chance(0.25)) continue;
      const gw = rngFar.range(5.2, 6.4), gd = rngFar.range(5.5, 6.5), gh = rngFar.range(2.3, 2.7);
      const gx = s * (L.laneX - L.laneHalf - 0.4 - gd / 2), gz = z + rngFar.range(-1.5, 1.5);
      const sm = rngFar.pick(farSidings);
      B.add(sm, boxAt(gd, gh, gw, gx, gh / 2, gz), 2.2);
      const grise = rngFar.range(0.8, 1.2);
      const roofG = openGable(gw + 0.5, grise, gd + 0.5); roofG.rotateY(Math.PI / 2);
      B.add(farRoof, shingleUV(place(roofG, { x: gx, y: gh, z: gz })));
      for (const sx of [-1, 1]) {
        const gs = gableSiding({ axis: 'x', at: sx * (gd / 2 + 0.006), span: gw, y0: gh, h: grise * (gw / 2) / (gw / 2 + 0.25), flip: sx > 0 });
        gs.translate(gx, 0, gz);
        B.add(sm, gs);
        const go = gableSiding({ axis: 'x', at: sx * ((gd + 0.5) / 2 - 0.012), span: gw + 0.5, y0: gh, h: grise, flip: sx > 0 });
        go.translate(gx, 0, gz);
        B.add(sm, go);
      }
      B.add(garageDoor, boxAt(0.05, 2.0, 2.6, s * (L.laneX - L.laneHalf - 0.37), 1.0, gz + rngFar.range(-1, 1)));
      colliders.push({ type: 'box', kind: 'garage', x: gx, z: gz, hw: gd / 2, hd: gw / 2 });
      occluders.push({ x: gx, z: gz, hw: gd / 2, hd: gw / 2, h: gh + 1.2 });
    }
    // row of houses on the far side of each back lane, facing the lane
    // (replaced by the detailed neighbourhood blocks in neighbourhood.js)
    for (let z = zA - 14; false && z < zB + 16; z += 14.5) {
      const w = rngFar.range(6.5, 8.5), d = rngFar.range(9, 11), wallH = rngFar.range(3.0, 5.6);
      const hx = s * (L.laneX + L.laneHalf + 6 + d / 2), hz = z + rngFar.range(-1, 1);
      simpleHouse(hx, hz, 0, d, w, wallH, rngFar.range(1.8, 2.8), rngFar.pick(farSidings));
    }
    // houses beyond the cross streets (replaced by neighbourhood.js)
    for (const sz of [-1, 1]) for (let k = 0; false && k < 4; k++) {
      const w = rngFar.range(6.5, 8.5), d = rngFar.range(9, 11), wallH = rngFar.range(3.2, 5.8);
      const hx = s * (L.roadHalf + 9 + d / 2), hz = sz * (L.crossZ + L.crossHalf + 8 + w / 2 + k * 14.5);
      simpleHouse(hx, hz, 0, d, w, wallH, rngFar.range(1.8, 2.8), rngFar.pick(farSidings));
    }
  }

  B.build(group);

  // residential carts for the hero street lots (garages here are built later in the same back yards,
  // so carts go to the back corner of the yard nearest a side fence, off the lane)
  {
    const placer = makePlacer({ colliders, zones: buildZones(L) });
    for (const { s, z } of heroCartLots) {
      const cands = [];
      const backX = s * (L.laneX - L.laneHalf - 1.35);
      for (const dz of [5.0, -5.0, 4.2, -4.2]) cands.push({ x: backX, z: z + dz, ry: s > 0 ? Math.PI / 2 : -Math.PI / 2, ax: 0, az: 1 });
      for (const dz of [5.0, -5.0]) cands.push({ x: s * (L.laneX - L.laneHalf - 2.6), z: z + dz, ry: s > 0 ? Math.PI / 2 : -Math.PI / 2, ax: 0, az: 1 });
      placer.placeCartPair(cands);
    }
    group.add(buildCartMeshes(placer.placed.filter(p => p.type.startsWith('cart')), { castShadow: !low }));
    blockCarts.push(...placer.placed);
  }

  // ---------- parked cars along both kerbs ----------
  return { group, colliders, occluders, houses, treeSpots, materials: { matAsphalt } };
}

export { Bucket, boxAt, hipRoof, gablePrism };
