// Non-playable vista beyond the map edge: extended ground, continuing streets, sidewalks and
// hydro poles, low-poly instanced houses and trees, and a hazy distant skyline.
// Purely visual: no colliders, no shadows. Self-contained (three + BufferGeometryUtils).
//
//   const vista = buildVista(scene, { bounds: { x: 124, z: 214 }, roads: [...], lanes: [...], low });
// roads: [{ axis: 'z', c: 0, half: 4.3, end: 209.5 }, ...]  axis = direction the street runs,
//        c = centre line on the other axis, end = where the street surface stops (defaults to the bound).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function rng32(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function paint(geo, hex, shade = null) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const nrm = g.attributes.normal;
  for (let i = 0; i < n; i++) {
    let k = 1;
    if (shade && nrm) { const ny = nrm.getY(i); k = ny > 0.5 ? 1.0 : 0.86; }
    arr[i * 3] = c.r * k; arr[i * 3 + 1] = c.g * k; arr[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}
function box(w, h, d, x, y, z, hex, shade = true) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return paint(g, hex, shade); }

// unit house: footprint 1 x 1, walls height 1, gable roof. Vertex colours carry wall/roof/window tones.
function houseGeometry() {
  const parts = [];
  parts.push(box(1, 1, 1, 0, 0.5, 0, 0xffffff));
  // gable roof: triangular prism, ridge along z
  {
    const w = 0.60, h = 0.42, z0 = -0.56, z1 = 0.56;
    const v = [];
    const tri = (a, b, c) => v.push(...a, ...b, ...c);
    const A = [-w, 1.0, z0], B = [w, 1.0, z0], C = [0, 1.0 + h, z0];
    const A2 = [-w, 1.0, z1], B2 = [w, 1.0, z1], C2 = [0, 1.0 + h, z1];
    tri(A, C, B); tri(A2, B2, C2);
    tri(A, B, B2); tri(A, B2, A2);
    tri(B, C, C2); tri(B, C2, B2);
    tri(C, A, A2); tri(C, A2, C2);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    rg.computeVertexNormals();
    parts.push(paint(rg, 0x5e463c));
  }
  // windows: front/back (z faces) and sides
  const quad = (w, h, x, y, z, ry, hex) => { const g = new THREE.PlaneGeometry(w, h); g.rotateY(ry); g.translate(x, y, z); parts.push(paint(g, hex, false)); };
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) quad(0.2, 0.3, sx * 0.25, 0.58, sz * 0.506, sz < 0 ? Math.PI : 0, 0x2b3138);
  quad(0.16, 0.42, 0, 0.21, 0.506, 0, 0x4a3426);
  return mergeGeometries(parts, false);
}
function treeGeometry(low) {
  const trunk = paint(new THREE.CylinderGeometry(0.12, 0.18, 2.4, 5).translate(0, 1.2, 0), 0x4a3526);
  const crown = new THREE.IcosahedronGeometry(1, 0);
  crown.scale(1, 1.2, 1); crown.translate(0, 3.6, 0);
  return mergeGeometries([trunk, paint(crown, 0xffffff)], false);
}
function poleGeometry() {
  const p = paint(new THREE.CylinderGeometry(0.11, 0.15, 9.2, 4, 1, true).translate(0, 4.6, 0), 0x5a4634);
  const a = (() => { const g = new THREE.PlaneGeometry(2.0, 0.12); g.rotateX(-Math.PI / 2); g.translate(0, 8.5, 0); return paint(g, 0x4a3a2c, false); })();
  return mergeGeometries([p, a], false);
}

export function buildVista(scene, opts = {}) {
  const bounds = opts.bounds || { x: 124, z: 214 };
  const low = !!opts.low;
  const rng = rng32(opts.seed || 1907);
  const BX = bounds.x, BZ = bounds.z;
  const roads = opts.roads || [
    { axis: 'z', c: -74, half: 4.3, end: 209.5 }, { axis: 'z', c: 0, half: 4.3, end: 209.5 }, { axis: 'z', c: 74, half: 4.3, end: 209.5 },
    ...[-193.5, -64.5, 64.5, 193.5].map(c => ({ axis: 'x', c, half: 4.0, end: 118 })),
  ];
  const lanes = opts.lanes || [-111, -37, 37, 111].map(c => ({ axis: 'z', c, half: 2.6, end: 205.5 }));
  const group = new THREE.Group(); group.name = 'vista';
  const stats = { houses: 0, trees: 0, poles: 0 };

  // ---------- ground: big plane under everything, slightly below the play ground ----------
  const groundMat = new THREE.MeshLambertMaterial({ color: opts.groundColor ?? 0x6f7d3c });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.1;
  ground.name = 'vista-ground';
  group.add(ground);

  // ---------- continuing streets, sidewalks ----------
  const surf = [];
  const OUT = 520; // how far streets run outward
  const strip = (axis, c, half, a0, a1, y, hex) => {
    const len = a1 - a0, mid = (a0 + a1) / 2;
    const g = axis === 'z' ? new THREE.PlaneGeometry(half * 2, len) : new THREE.PlaneGeometry(len, half * 2);
    g.rotateX(-Math.PI / 2);
    if (axis === 'z') g.translate(c, y, mid); else g.translate(mid, y, c);
    surf.push(paint(g, hex, false));
  };
  const exits = [];
  for (const r of roads) {
    for (const s of [-1, 1]) {
      const bound = r.axis === 'z' ? BZ : BX;
      const start = s * (r.end ?? bound);
      const endOut = s * (bound + OUT);
      const a0 = Math.min(start, endOut), a1 = Math.max(start, endOut);
      strip(r.axis, r.c, r.half, a0, a1, 0.0, 0x3b3a38);
      for (const side of [-1, 1]) {
        strip(r.axis, r.c + side * (r.half + 1.9), 1.45, a0, a1, 0.12, 0x5d7a30); // boulevard
        strip(r.axis, r.c + side * (r.half + 2.6 + 0.8), 0.8, a0, a1, 0.14, 0xa9a59c); // sidewalk
      }
      exits.push({ ...r, s, kind: 'street' });
    }
  }
  for (const l of lanes) for (const s of [-1, 1]) {
    const bound = l.axis === 'z' ? BZ : BX;
    const start = s * (l.end ?? bound);
    const endOut = s * (bound + OUT);
    strip(l.axis, l.c, l.half, Math.min(start, endOut), Math.max(start, endOut), 0.004, 0x4a4640);
    exits.push({ ...l, s, kind: 'lane' });
  }
  // cross streets in the vista ring, so the grid continues
  const ringCross = [];
  for (const s of [-1, 1]) for (const d of [64, 140, 215]) ringCross.push({ axis: 'z', at: s * (BZ + d) });
  for (const s of [-1, 1]) for (const d of [64, 140, 215]) ringCross.push({ axis: 'x', at: s * (BX + d) });
  for (const rc of ringCross) {
    if (rc.axis === 'z') strip('x', rc.at, 4.0, -(BX + 300), BX + 300, 0.006, 0x3b3a38);
    else strip('z', rc.at, 4.3, -(BZ + 300), BZ + 300, 0.006, 0x3b3a38);
  }
  const surfMesh = new THREE.Mesh(mergeGeometries(surf, false), new THREE.MeshLambertMaterial({ vertexColors: true }));
  surfMesh.name = 'vista-streets';
  group.add(surfMesh);

  // ---------- wire lines (continued) for tree clearance ----------
  const wireLines = [];
  for (const r of roads) {
    if (r.axis === 'z') wireLines.push({ axis: 'z', c: r.c + r.half + 1.0 });
    else wireLines.push({ axis: 'x', c: r.c - r.half - 1.0 });
  }
  const wireDist = (x, z) => { let b = Infinity; for (const w of wireLines) b = Math.min(b, w.axis === 'z' ? Math.abs(x - w.c) : Math.abs(z - w.c)); return b; };

  // corridors kept free of houses
  const corridors = [];
  for (const r of [...roads, ...lanes]) corridors.push({ axis: r.axis, c: r.c, half: r.half + (r.half > 3 ? 5.0 : 2.4) });
  for (const rc of ringCross) corridors.push({ axis: rc.axis === 'z' ? 'x' : 'z', c: rc.at, half: 7.5 });
  const inCorridor = (x, z, pad = 0) => corridors.some(k => (k.axis === 'z' ? Math.abs(x - k.c) : Math.abs(z - k.c)) < k.half + pad);
  const outside = (x, z, m = 0) => Math.abs(x) > BX + m || Math.abs(z) > BZ + m;

  // ---------- houses ----------
  const wallCols = [0xd8cdb8, 0xc9d0c4, 0xb9c3cc, 0xd9c7a0, 0xc7b39a, 0xe0d8cc, 0xa9b5a0, 0xc4a58e, 0xb0a8b8, 0xd2b48c];
  const houses = [];
  const spacing = low ? 19 : 15.5;
  const R1 = 250;
  const tryHouse = (x, z, faceAxis) => {
    if (!outside(x, z, 9)) return;
    if (Math.abs(x) > BX + R1 || Math.abs(z) > BZ + R1) return;
    if (inCorridor(x, z, 1.6)) return;
    const w = 6.4 + rng() * 2.6, d = 8.2 + rng() * 2.6, h = 3.2 + rng() * 2.4;
    const rot = (faceAxis === 'x' ? Math.PI / 2 : 0) + (rng() - 0.5) * 0.08;
    houses.push({ x, z, w, d, h, rot, col: wallCols[Math.floor(rng() * wallCols.length)], sy: 0.85 + rng() * 0.4 });
  };
  // rows along the north/south sides and east/west sides, in bands
  for (const s of [-1, 1]) {
    for (let band = 0; band < 4; band++) {
      const z = s * (BZ + 16 + band * 56);
      for (let x = -(BX + R1); x <= BX + R1; x += spacing) tryHouse(x + (rng() - 0.5) * 3, z + (rng() - 0.5) * 4 + (band % 2 ? 26 : 0), 'z');
      for (let x = -(BX + R1); x <= BX + R1; x += spacing) tryHouse(x + (rng() - 0.5) * 3, z + (band % 2 ? -26 : 26) + (rng() - 0.5) * 4, 'z');
    }
    for (let band = 0; band < 4; band++) {
      const x = s * (BX + 16 + band * 56);
      for (let z = -(BZ + 40); z <= BZ + 40; z += spacing) tryHouse(x + (rng() - 0.5) * 4, z + (rng() - 0.5) * 3, 'x');
    }
  }
  const hm = new THREE.InstancedMesh(houseGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, houses.length));
  const d = new THREE.Object3D(), col = new THREE.Color();
  houses.forEach((hh, i) => {
    d.position.set(hh.x, 0, hh.z); d.rotation.set(0, hh.rot, 0);
    const swap = Math.abs(Math.sin(hh.rot)) > 0.5;
    d.scale.set(hh.w, hh.h, hh.d);
    d.updateMatrix(); hm.setMatrixAt(i, d.matrix);
    col.setHex(hh.col); const v = 0.9 + rng() * 0.18; col.multiplyScalar(v);
    hm.setColorAt(i, col);
  });
  hm.count = houses.length;
  hm.name = 'vista-houses';
  stats.houses = houses.length;
  group.add(hm);

  // ---------- trees ----------
  const trees = [];
  const treeTarget = low ? 110 : 220;
  let guard = 0;
  while (trees.length < treeTarget && guard++ < treeTarget * 30) {
    const x = (rng() * 2 - 1) * (BX + R1), z = (rng() * 2 - 1) * (BZ + R1);
    if (!outside(x, z, 4)) continue;
    if (inCorridor(x, z, 1.5)) continue;
    if (wireDist(x, z) < 8.0) continue;
    if (houses.some(hh => Math.abs(hh.x - x) < 5.5 && Math.abs(hh.z - z) < 6.5)) continue;
    trees.push({ x, z, s: 0.8 + rng() * 0.7, r: rng() * Math.PI, c: rng() });
  }
  const tm = new THREE.InstancedMesh(treeGeometry(low), new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, trees.length));
  const leafCols = [0x8a7a32, 0x9c8436, 0x6f7a30, 0xa88a3a, 0x7d6f2c];
  trees.forEach((t, i) => {
    d.position.set(t.x, 0, t.z); d.rotation.set(0, t.r, 0); d.scale.set(t.s * (1.6 + t.c * 0.6), t.s * 1.5, t.s * (1.6 + (1 - t.c) * 0.6));
    d.updateMatrix(); tm.setMatrixAt(i, d.matrix);
    tm.setColorAt(i, col.setHex(leafCols[Math.floor(t.c * leafCols.length)]));
  });
  tm.count = trees.length; tm.name = 'vista-trees';
  stats.trees = trees.length;
  group.add(tm);

  // ---------- hydro poles + wires continuing out along the streets ----------
  const poles = [], wireVerts = [];
  for (const w of wireLines) {
    const bound = w.axis === 'z' ? BZ : BX;
    for (const s of [-1, 1]) {
      const pts = [];
      for (let a = bound - 4; a < bound + 330; a += 24) pts.push(s * a);
      for (const a of pts) { const x = w.axis === 'z' ? w.c : a, z = w.axis === 'z' ? a : w.c; if (outside(x, z, -6)) poles.push([x, z]); }
      for (let i = 0; i < pts.length - 1; i++) for (const off of [-0.8, 0.8]) for (let k = 0; k < 4; k++) for (const tt of [k / 4, (k + 1) / 4]) {
        const a = pts[i] + (pts[i + 1] - pts[i]) * tt, sag = Math.sin(tt * Math.PI) * 0.5;
        if (w.axis === 'z') wireVerts.push(w.c, 8.5 - sag, a + off * 0); else wireVerts.push(a, 8.5 - sag, w.c);
        if (w.axis === 'z') wireVerts[wireVerts.length - 1] += off; else wireVerts[wireVerts.length - 3] += off;
      }
    }
  }
  const pm = new THREE.InstancedMesh(poleGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, poles.length));
  poles.forEach(([x, z], i) => { d.position.set(x, 0, z); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.updateMatrix(); pm.setMatrixAt(i, d.matrix); });
  pm.count = poles.length; pm.name = 'vista-poles'; stats.poles = poles.length;
  group.add(pm);
  if (wireVerts.length) {
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
    const wl = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1a1a1a })); wl.name = 'vista-wires';
    group.add(wl);
  }

  // ---------- ring 2: hazy skyline on a curved strip ----------
  {
    const pos = [], colors = [], alphas = [], idx = [];
    const segN = low ? 160 : 280;
    const RX = BX + 330, RZ = BZ + 330;
    const skyCols = [0xb3a48f, 0xa89c8c, 0xb8a892];
    const base = new THREE.Color(0xb9a58c);
    let vi = 0;
    const quad = (pts, cols, al) => {
      for (let k = 0; k < 4; k++) { pos.push(...pts[k]); colors.push(cols[k].r, cols[k].g, cols[k].b); alphas.push(al[k]); }
      idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); vi += 4;
    };
    const at = (t, rScale = 1) => { const a = t * Math.PI * 2; return [Math.sin(a) * RX * rScale, Math.cos(a) * RZ * rScale]; };
    const profile = (t) => {
      // treeline + rooftops
      const n = Math.sin(t * 140.0) * 0.5 + Math.sin(t * 57.0 + 1.3) * 0.5 + Math.sin(t * 311.0) * 0.25;
      return 7 + n * 2.2 + (Math.sin(t * 23.0) > 0.6 ? 3 : 0);
    };
    for (let i = 0; i < segN; i++) {
      const t0 = i / segN, t1 = (i + 1) / segN;
      const [x0, z0] = at(t0), [x1, z1] = at(t1);
      const h0 = profile(t0), h1 = profile(t1);
      const c = new THREE.Color(skyCols[i % 3]);
      quad([[x0, -3, z0], [x1, -3, z1], [x1, h1, z1], [x0, h0, z0]], [base, base, c, c], [0, 0, 1, 1]);
      // fade top into haze
      quad([[x0, h0, z0], [x1, h1, z1], [x1, h1 + 9, z1], [x0, h0 + 9, z0]], [c, c, c, c], [1, 1, 0, 0]);
    }
    // landmarks placed by angle: grain elevator, water tower, church, downtown towers
    const landmark = (t, widthM, height, kind) => {
      const a = t * Math.PI * 2;
      const cx = Math.sin(a) * RX, cz = Math.cos(a) * RZ;
      const tx = Math.cos(a), tz = -Math.sin(a);
      const P = (u, y) => [cx + tx * u, y, cz + tz * u];
      const c = new THREE.Color(kind === 'tower' ? 0x8d9098 : 0xa3957f), b = base;
      const w = widthM / 2;
      if (kind === 'elevator') {
        quad([P(-w, -3), P(w, -3), P(w, height), P(-w, height)], [b, b, c, c], [0, 0, 1, 1]);
        quad([P(-w, height), P(w, height), P(w * 0.5, height + 7), P(-w * 0.5, height + 7)], [c, c, c, c], [1, 1, 1, 1]);
      } else if (kind === 'water') {
        quad([P(-1.2, -3), P(1.2, -3), P(1.2, height - 8), P(-1.2, height - 8)], [b, b, c, c], [0, 0, 1, 1]);
        quad([P(-w, height - 8), P(w, height - 8), P(w, height), P(-w, height)], [c, c, c, c], [1, 1, 1, 1]);
        quad([P(-w, height), P(w, height), P(0, height + 4), P(0, height + 4)], [c, c, c, c], [1, 1, 1, 1]);
      } else if (kind === 'church') {
        quad([P(-w, -3), P(w, -3), P(w, height * 0.55), P(-w, height * 0.55)], [b, b, c, c], [0, 0, 1, 1]);
        quad([P(-w * 0.45, height * 0.55), P(w * 0.45, height * 0.55), P(w * 0.45, height * 0.8), P(-w * 0.45, height * 0.8)], [c, c, c, c], [1, 1, 1, 1]);
        quad([P(-w * 0.45, height * 0.8), P(w * 0.45, height * 0.8), P(0, height), P(0, height)], [c, c, c, c], [1, 1, 1, 1]);
      } else {
        quad([P(-w, -3), P(w, -3), P(w, height), P(-w, height)], [b, b, c, c], [0, 0, 1, 1]);
      }
    };
    landmark(0.03, 16, 34, 'elevator');
    landmark(0.27, 12, 36, 'water');
    landmark(0.52, 12, 38, 'church');
    landmark(0.74, 18, 30, 'elevator');
    for (const [t, w, h] of [[0.40, 14, 40], [0.415, 10, 52], [0.43, 16, 34], [0.445, 9, 46], [0.39, 12, 28]]) landmark(t, w, h, 'tower');
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute('skyAlpha', new THREE.Float32BufferAttribute(alphas, 1));
    g.setIndex(idx);
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float skyAlpha; varying float vSkyA;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkyA = skyAlpha;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSkyA;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vSkyA;');
    };
    m.customProgramCacheKey = () => 'vista-skyline';
    const sky = new THREE.Mesh(g, m);
    sky.name = 'vista-skyline'; sky.renderOrder = -5; sky.frustumCulled = false;
    group.add(sky);
  }

  group.traverse(o => { if (o.isMesh || o.isLineSegments) { o.castShadow = false; o.receiveShadow = false; } });
  scene.add(group);
  return { group, stats, exits };
}
