// Prop placement rules + checker for the North End street map (shared by North End Drive and Slinkys).
// Zones are derived from LAYOUT, footprints from the colliders the generators actually push, and
// vertical placement from the rendered instance matrices. Pure data in, violation list out, so the
// same code runs in the browser (?check=1) and in the headless test runner.
import * as THREE from 'three';

export const RULES = {
  sidewalkClear: 1.22,     // PROWAG R302.2 minimum continuous clear width (1.22 m / 48 in)
  cartGap: 1.0,            // City of Winnipeg: carts an arm's length (one metre) apart and from structures
  wireClear: 8.0,          // existing map rule: tree trunks >= 8 m from a pole/wire line
  intersectionPad: 1.0,    // keep props this far outside an intersection box
  garageApron: 3.0,        // clear depth in front of a garage door facing the lane
  doorClear: 1.2,          // clear depth in front of a house door / steps
  groundTol: 0.08,         // allowed float / sink (m)
  overlapTol: 0.05,
};

// ---------- zones ----------
export function buildZones(L, opts = {}) {
  const END_Z = L.outerCrossZ + L.crossHalf + 14, END_X = L.sideX + 46;
  const NS = [-L.sideX, 0, L.sideX], EW = [-L.outerCrossZ, -L.crossZ, L.crossZ, L.outerCrossZ];
  const LANES = [-L.sideX - L.laneX, -L.laneX, L.laneX, L.sideX + L.laneX];
  const rects = [];
  const add = (zone, x0, x1, z0, z1, extra = {}) => rects.push({ zone, x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), ...extra });
  for (const xc of NS) {
    add('road', xc - L.roadHalf, xc + L.roadHalf, -END_Z, END_Z);
    for (const s of [-1, 1]) {
      add('boulevard', xc + s * L.roadHalf, xc + s * L.walkOut0, -END_Z, END_Z);
      add('sidewalk', xc + s * L.walkOut0, xc + s * L.walkOut1, -END_Z, END_Z, { axis: 'z', c: xc + s * (L.walkOut0 + L.walkOut1) / 2, half: (L.walkOut1 - L.walkOut0) / 2 });
    }
  }
  for (const zc of EW) {
    add('road', -END_X, END_X, zc - L.crossHalf, zc + L.crossHalf);
    for (const s of [-1, 1]) {
      add('boulevard', -END_X, END_X, zc + s * L.crossHalf, zc + s * L.walkOut0);
      add('sidewalk', -END_X, END_X, zc + s * L.walkOut0, zc + s * L.walkOut1, { axis: 'x', c: zc + s * (L.walkOut0 + L.walkOut1) / 2, half: (L.walkOut1 - L.walkOut0) / 2 });
    }
  }
  for (const lx of LANES) add('lane', lx - L.laneHalf, lx + L.laneHalf, -(END_Z - 6), END_Z - 6);
  const intersections = [];
  for (const xc of NS) for (const zc of EW) intersections.push({ x0: xc - L.roadHalf - RULES.intersectionPad, x1: xc + L.roadHalf + RULES.intersectionPad, z0: zc - L.crossHalf - RULES.intersectionPad, z1: zc + L.crossHalf + RULES.intersectionPad });
  for (const lx of LANES) for (const zc of EW) intersections.push({ x0: lx - L.laneHalf - 0.5, x1: lx + L.laneHalf + 0.5, z0: zc - L.crossHalf - 0.5, z1: zc + L.crossHalf + 0.5 });
  const wireLines = [
    ...NS.map(xc => ({ axis: 'z', c: xc + (L.roadHalf + 1.0), a0: -END_Z, a1: END_Z })),
    ...EW.map(zc => ({ axis: 'x', c: zc - (L.crossHalf + 1.0), a0: -END_X, a1: END_X })),
  ];
  return { rects, intersections, wireLines, NS, EW, LANES, END_X, END_Z, bounds: { x: L.boundX, z: L.boundZ }, mansion: opts.mansion || null };
}

const inRect = (r, x, z, pad = 0) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;

// axis-aligned bounds of a footprint
export function footprintBounds(p) {
  if (p.r == null && p.hw == null && typeof p.type === 'string' && p.type.startsWith('cart')) return cartFootprint(p);
  if (p.r != null) return { x0: p.x - p.r, x1: p.x + p.r, z0: p.z - p.r, z1: p.z + p.r };
  const c = Math.abs(Math.cos(p.ry || 0)), s = Math.abs(Math.sin(p.ry || 0));
  const hw = c * p.hw + s * p.hd, hd = s * p.hw + c * p.hd;
  return { x0: p.x - hw, x1: p.x + hw, z0: p.z - hd, z1: p.z + hd };
}
const overlapArea = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0));
const boxesOverlap = (a, b, tol = 0) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > tol && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > tol;
const gapBetween = (a, b) => Math.hypot(Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1)), Math.max(0, Math.max(a.z0, b.z0) - Math.min(a.z1, b.z1)));

// zones touched by a footprint (sampled on a small grid so partial overlaps count)
export function zonesAt(Z, fb) {
  const hits = new Map();
  const nx = 4, nz = 4;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const x = fb.x0 + (fb.x1 - fb.x0) * i / nx, z = fb.z0 + (fb.z1 - fb.z0) * j / nz;
    for (const r of Z.rects) if (inRect(r, x, z)) hits.set(r.zone, (hits.get(r.zone) || 0) + 1);
  }
  return hits;
}

function sidewalkClearWidth(Z, sw, fb) {
  // remaining walkable width across the sidewalk band beside the prop
  if (sw.axis === 'z') {
    const lo = sw.c - sw.half, hi = sw.c + sw.half;
    if (fb.x1 <= lo || fb.x0 >= hi) return sw.half * 2;
    return Math.max(fb.x0 - lo, hi - fb.x1, 0);
  }
  const lo = sw.c - sw.half, hi = sw.c + sw.half;
  if (fb.z1 <= lo || fb.z0 >= hi) return sw.half * 2;
  return Math.max(fb.z0 - lo, hi - fb.z1, 0);
}

const inMansion = (Z, x, z) => !!Z.mansion && x > Z.mansion.x0 && x < Z.mansion.x1 && z > Z.mansion.z0 && z < Z.mansion.z1;
const LANDSCAPE = new Set(['shrub', 'hedge', 'urn', 'lamppost', 'bench', 'tree', 'column', 'stone-marker']);

function wireDist(Z, x, z) {
  let best = Infinity;
  for (const w of Z.wireLines) {
    const d = w.axis === 'z' ? Math.hypot(x - w.c, z - Math.max(w.a0, Math.min(w.a1, z))) : Math.hypot(x - Math.max(w.a0, Math.min(w.a1, x)), z - w.c);
    best = Math.min(best, d);
  }
  return best;
}

// Which prop types are "street furniture" that must never sit on a sidewalk walking path.
const SIDEWALK_BLOCKERS = new Set(['bin', 'dumpster', 'cart', 'cart-garbage', 'cart-recycling', 'bench', 'trash', 'parked-car', 'fence']);
const INDUSTRIAL = new Set(['bin', 'dumpster']);
const SMALL = new Set(['bin', 'dumpster', 'cart', 'cart-garbage', 'cart-recycling', 'bench', 'trash', 'hydrant', 'sign', 'parked-car', 'urn', 'lamppost', 'street-prop']);

// ---------- the checker ----------
// props: [{ type, x, z, r | hw,hd,ry, y0?, y1?, src }]  structures: colliders of houses/garages/fences
export function checkPlacement({ props, structures, doors = [], garages = [], zones, ground = () => 0 }) {
  const Z = zones;
  const v = [];
  const add = (type, p, detail) => v.push({ rule: type, prop: p.type, x: +p.x.toFixed(2), z: +p.z.toFixed(2), detail });
  const fbs = props.map(footprintBounds);
  for (let i = 0; i < props.length; i++) {
    const p = props[i], fb = fbs[i];
    const hits = zonesAt(Z, fb);
    // 1. sidewalk clear path
    if (hits.has('sidewalk')) {
      for (const sw of Z.rects) {
        if (sw.zone !== 'sidewalk') continue;
        const swb = { x0: sw.x0, x1: sw.x1, z0: sw.z0, z1: sw.z1 };
        if (!boxesOverlap(fb, swb, 0.02)) continue;
        const clear = sidewalkClearWidth(Z, sw, fb);
        if (clear < RULES.sidewalkClear) add('sidewalk-blocked', p, 'clear width ' + clear.toFixed(2) + ' m < ' + RULES.sidewalkClear + ' m');
      }
    }
    // 2. driving surfaces: roads, lanes
    if (hits.has('road')) add('on-road', p, 'footprint on a street');
    if (hits.has('lane') && p.type !== 'parked-car' && !inMansion(Z, p.x, p.z)) add('on-lane', p, 'footprint on a back lane');
    // 3. industrial bins only in lanes-edge service spots, parking lots, behind businesses
    if (INDUSTRIAL.has(p.type)) {
      const ok = p.service === true;
      if (!ok) add('industrial-bin-misplaced', p, 'industrial bin outside a parking lot / service spot');
    }
    // 4. intersections
    if (SMALL.has(p.type) || p.type === 'tree' || p.type === 'pole') {
      for (const it of Z.intersections) if (boxesOverlap(fb, it, 0)) { if (p.type !== 'pole' && p.type !== 'tree' || hits.has('road')) add('intersection', p, 'in or beside an intersection'); break; }
    }
    // 5. trees and wires
    if (p.type === 'tree') {
      const d = wireDist(Z, p.x, p.z);
      if (d < RULES.wireClear) add('tree-under-wires', p, 'trunk ' + d.toFixed(2) + ' m from wire line');
    }
    // 6. doors / steps
    for (const d of doors) if (boxesOverlap(fb, d, 0)) { add('blocks-door', p, 'in front of a door or steps'); break; }
    // 7. garage aprons
    for (const g of garages) if (boxesOverlap(fb, g, 0)) { add('blocks-garage', p, 'in front of a garage door'); break; }
    // 8. overlap structures
    for (const s of structures) {
      const sb = footprintBounds(s);
      if (boxesOverlap(fb, sb, RULES.overlapTol)) { if (inMansion(Z, p.x, p.z) && LANDSCAPE.has(p.type) && LANDSCAPE.has(s.kind)) continue; add('overlaps-' + (s.kind || 'structure'), p, 'overlaps ' + (s.kind || 'structure')); break; }
    }
    // 9. floating / sunken
    if (p.y0 != null) {
      const g = ground(p.x, p.z);
      if (p.y0 - g > RULES.groundTol) add('floating', p, 'bottom ' + (p.y0 - g).toFixed(2) + ' m above ground');
      else if (g - p.y0 > RULES.groundTol + 0.1) add('sunken', p, 'bottom ' + (g - p.y0).toFixed(2) + ' m below ground');
    }
    // 10. outside map
    if (Math.abs(p.x) > Z.bounds.x + 2 || Math.abs(p.z) > Z.bounds.z + 16) add('outside-map', p, 'outside play area');
  }
  // 11. props overlapping each other
  for (let i = 0; i < props.length; i++) for (let j = i + 1; j < props.length; j++) {
    if (boxesOverlap(fbs[i], fbs[j], RULES.overlapTol)) { if (inMansion(Z, props[i].x, props[i].z) && LANDSCAPE.has(props[i].type) && LANDSCAPE.has(props[j].type)) continue; add('overlaps-prop', props[i], 'overlaps ' + props[j].type + ' at (' + props[j].x.toFixed(1) + ', ' + props[j].z.toFixed(1) + ')'); }
    else if ((props[i].type.startsWith('cart')) && (props[j].type.startsWith('cart'))) {
      const g = gapBetween(fbs[i], fbs[j]);
      if (g < RULES.cartGap - 0.02 && g > 0.0 && Math.hypot(props[i].x - props[j].x, props[i].z - props[j].z) < 3) add('carts-too-close', props[i], 'gap ' + g.toFixed(2) + ' m < 1 m');
    }
  }
  // 12. carts an arm's length from structures
  for (let i = 0; i < props.length; i++) {
    if (!props[i].type.startsWith('cart')) continue;
    for (const s of structures) {
      if (s.kind === 'fence') continue; // carts may stand by their own fence; fences are thin
      const g = gapBetween(fbs[i], footprintBounds(s));
      if (g > RULES.overlapTol && g < RULES.cartGap - 0.02) { add('cart-near-structure', props[i], 'gap ' + g.toFixed(2) + ' m to ' + s.kind); break; }
    }
  }
  const byRule = {};
  for (const x of v) byRule[x.rule] = (byRule[x.rule] || 0) + 1;
  return { total: v.length, byRule, violations: v };
}

// ---------- gathering props from a built scene ----------
const COLLIDER_PROP_TYPES = { tree: 'tree', pole: 'pole', bin: 'bin', hydrant: 'hydrant', lamppost: 'lamppost', bench: 'bench', 'street-prop': 'street-prop', shrub: 'shrub', urn: 'urn', dumpster: 'dumpster', cart: 'cart' };
const STRUCTURE_KINDS = new Set(['house', 'garage', 'fence', 'porch', 'steps', 'column', 'fountain', 'hedge', 'stone-marker']);

export function propsFromColliders(colliders, streetProps = []) {
  const props = [], structures = [];
  for (const c of colliders) {
    if (c.kind === 'perimeter') continue;
    if (STRUCTURE_KINDS.has(c.kind)) { structures.push(c); continue; }
    if (c.kind === 'street-prop') continue; // handled from the placed list so the model name is known
    const t = COLLIDER_PROP_TYPES[c.kind];
    if (t) props.push({ type: t, x: c.x, z: c.z, r: c.r ?? Math.max(c.hw, c.hd), service: c.service === true, src: 'collider' });
    else if (c.type === 'circle') props.push({ type: c.kind || 'unknown', x: c.x, z: c.z, r: c.r, src: 'collider' });
  }
  for (const s of streetProps) {
    const map = { Dumpster: 'dumpster', Trash: 'trash', Bench: 'bench', Hydrant: 'hydrant' };
    props.push({ type: map[s.name] || s.name, x: s.x, z: s.z, r: s.r, ry: s.ry, service: s.service === true, src: 'street-prop' });
  }
  return { props, structures };
}

// vertical extents from rendered instances, matched to props by x/z
export function attachVertical(scene, props, names) {
  const found = [];
  const m = new THREE.Matrix4(), box = new THREE.Box3();
  scene.updateMatrixWorld(true);
  scene.traverse(o => {
    if (!o.isMesh) return;
    const n = names[o.name];
    if (!n) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const count = o.isInstancedMesh ? o.count : 1;
    for (let i = 0; i < count; i++) {
      if (o.isInstancedMesh) { o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); } else m.copy(o.matrixWorld);
      box.copy(o.geometry.boundingBox).applyMatrix4(m);
      const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
      found.push({ type: n, x: cx, z: cz, y0: box.min.y, y1: box.max.y });
    }
  });
  for (const p of props) {
    let best = null, bd = 0.6;
    for (const f of found) {
      if (p.type.startsWith('cart') ? !f.type.startsWith('cart') : f.type !== p.type && !(p.type === 'dumpster' && f.type === 'dumpster')) continue;
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d < bd) { bd = d; best = f; }
    }
    if (best) { p.y0 = best.y0; p.y1 = best.y1; }
  }
  return found;
}

// ---------- Winnipeg residential rolling carts (240 L) ----------
// Dark grey/black garbage cart and blue recycling cart: tapered body, hinged lid, two wheels, rear handle.
// Built once and GPU-instanced. No logos or text.
export const CART = { w: 0.58, d: 0.72, h: 1.07, r: 0.42 };

export function cartGeometry() {
  const parts = [];
  const push = (g, hex) => {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
    const c = new THREE.Color(hex), n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    parts.push(g);
  };
  const body = '#ffffff', dark = '#1b1c1e', lid = '#d9d9d9';
  // body: slightly tapered, wider at the top
  const b = new THREE.CylinderGeometry(1, 0.86, 0.86, 4, 1); b.rotateY(Math.PI / 4); b.scale(0.40, 1, 0.47); b.translate(0, 0.57, 0);
  push(b, body);
  // rim
  const rim = new THREE.BoxGeometry(0.62, 0.05, 0.72); rim.translate(0, 0.99, 0); push(rim, body);
  // lid with a raised centre and a front lip
  const l = new THREE.BoxGeometry(0.64, 0.05, 0.76); l.translate(0, 1.035, 0.01); push(l, lid);
  const dome = new THREE.BoxGeometry(0.46, 0.035, 0.52); dome.translate(0, 1.075, 0.0); push(dome, lid);
  // hinge at the back
  const hinge = new THREE.BoxGeometry(0.5, 0.05, 0.05); hinge.rotateZ(Math.PI / 2); hinge.translate(0, 1.02, -0.37); push(hinge, dark);
  // handle bar behind the top
  const bar = new THREE.BoxGeometry(0.5, 0.045, 0.045); bar.translate(0, 0.97, -0.45); push(bar, dark);
  for (const s of [-1, 1]) { const arm = new THREE.BoxGeometry(0.035, 0.035, 0.1); arm.translate(s * 0.22, 0.97, -0.4); push(arm, dark); }
  // axle + two wheels at the back bottom
  const axle = new THREE.BoxGeometry(0.62, 0.036, 0.036); axle.translate(0, 0.13, -0.27); push(axle, dark);
  for (const s of [-1, 1]) { const w = new THREE.CylinderGeometry(0.13, 0.13, 0.06, 8); w.rotateZ(Math.PI / 2); w.translate(s * 0.31, 0.13, -0.27); push(w, dark); }
  // front foot so the cart stands level
  const foot = new THREE.BoxGeometry(0.36, 0.08, 0.12); foot.translate(0, 0.04, 0.26); push(foot, dark);
  // ribs on the front face
  for (const yy of [0.5, 0.76]) { const rib = new THREE.BoxGeometry(0.4, 0.025, 0.02); rib.translate(0, yy, 0.40 - (0.95 - yy) * 0.06); push(rib, '#e6e6e6'); }
  // merge
  const merged = parts[0].clone();
  const attrs = ['position', 'normal', 'color'];
  const out = {};
  for (const a of attrs) {
    const size = parts[0].attributes[a].itemSize;
    const total = parts.reduce((s, g) => s + g.attributes[a].array.length, 0);
    const arr = new Float32Array(total); let o = 0;
    for (const g of parts) { arr.set(g.attributes[a].array, o); o += g.attributes[a].array.length; }
    out[a] = new THREE.BufferAttribute(arr, size);
  }
  const geo = new THREE.BufferGeometry();
  for (const a of attrs) geo.setAttribute(a, out[a]);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  return geo;
}

export function cartMaterial() {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.0 });
}

export const CART_COLOURS = { garbage: '#2b2d30', recycling: '#1f5fbf' };

// Build two instanced meshes (garbage, recycling) from a list of placements [{type,x,z,ry}].
export function buildCartMeshes(list, { castShadow = true } = {}) {
  const geo = cartGeometry(), mat = cartMaterial();
  const group = new THREE.Group(); group.name = 'residential-carts';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  for (const [type, name] of [['cart-garbage', 'cartGarbage'], ['cart-recycling', 'cartRecycling']]) {
    const items = list.filter(c => c.type === type);
    if (!items.length) continue;
    const im = new THREE.InstancedMesh(geo, mat, items.length);
    im.name = name;
    items.forEach((c, i) => {
      e.set(0, c.ry || 0, 0); q.setFromEuler(e);
      im.setMatrixAt(i, m.compose(pos.set(c.x, c.y || 0, c.z), q, one));
      im.setColorAt(i, new THREE.Color(type === 'cart-garbage' ? CART_COLOURS.garbage : CART_COLOURS.recycling));
    });
    im.castShadow = castShadow; im.receiveShadow = true; im.computeBoundingSphere();
    group.add(im);
  }
  return group;
}

// Industrial dumpster: dark green steel box with a sloped lid, for parking lots / service spots only.
export function dumpsterGeometry() {
  const parts = [];
  const push = (g, hex) => {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
    const c = new THREE.Color(hex), n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    parts.push(g);
  };
  const body = new THREE.BoxGeometry(1.8, 1.15, 1.1); body.translate(0, 0.68, 0); push(body, '#ffffff');
  const lid = new THREE.BoxGeometry(1.84, 0.06, 1.14); lid.rotateX(-0.12); lid.translate(0, 1.3, 0); push(lid, '#d0d0d0');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const leg = new THREE.BoxGeometry(0.1, 0.12, 0.1); leg.translate(sx * 0.8, 0.06, sz * 0.45); push(leg, '#1b1c1e'); }
  for (const sx of [-1, 1]) { const rib = new THREE.BoxGeometry(0.04, 0.9, 1.12); rib.translate(sx * 0.5, 0.68, 0); push(rib, '#e0e0e0'); }
  const attrs = ['position', 'normal', 'color'];
  const geo = new THREE.BufferGeometry();
  for (const a of attrs) {
    const total = parts.reduce((s, g) => s + g.attributes[a].array.length, 0);
    const arr = new Float32Array(total); let o = 0;
    for (const g of parts) { arr.set(g.attributes[a].array, o); o += g.attributes[a].array.length; }
    geo.setAttribute(a, new THREE.BufferAttribute(arr, parts[0].attributes[a].itemSize));
  }
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  return geo;
}

// ---------- generation-time placement ----------
const STRUCT = new Set(['house', 'garage', 'fence', 'porch', 'steps', 'column', 'fountain', 'hedge', 'stone-marker']);

export function makePlacer({ colliders, zones, mansion = null }) {
  const Z = zones;
  const placed = [];
  const structures = () => colliders.filter(c => STRUCT.has(c.kind));
  const others = () => colliders.filter(c => !STRUCT.has(c.kind) && c.kind !== 'perimeter' && c.type === 'circle');
  const inMansion = (x, z) => mansion && x > mansion.x0 && x < mansion.x1 && z > mansion.z0 && z < mansion.z1;

  function garageAprons() {
    const out = [];
    for (const s of colliders) {
      if (s.kind !== 'garage') continue;
      let lx = Z.LANES[0]; for (const l of Z.LANES) if (Math.abs(l - s.x) < Math.abs(lx - s.x)) lx = l;
      const dir = Math.sign(lx - s.x) || 1, b = footprintBounds(s);
      out.push({ x0: dir > 0 ? b.x1 : b.x0 - RULES.garageApron, x1: dir > 0 ? b.x1 + RULES.garageApron : b.x0, z0: s.z - 1.5, z1: s.z + 1.5 });
    }
    return out;
  }

  // Is a footprint acceptable for a residential cart?
  function cartOk(fb) {
    const hits = zonesAt(Z, fb);
    if (hits.has('sidewalk') || hits.has('road') || hits.has('lane') || hits.has('boulevard')) return false;
    for (const it of Z.intersections) if (boxesOverlap(fb, it)) return false;
    for (const s of structures()) {
      const sb = footprintBounds(s);
      if (boxesOverlap(fb, sb, 0.0)) return false;
      if (s.kind !== 'fence' && gapBetween(fb, sb) < RULES.cartGap + 0.08) return false;
    }
    for (const o of others()) if (boxesOverlap(fb, footprintBounds(o), 0.0) || gapBetween(fb, footprintBounds(o)) < 0.3) return false;
    for (const o of placed) {
      const ob = footprintBounds(o);
      if (boxesOverlap(fb, ob)) return false;
      if (gapBetween(fb, ob) < RULES.cartGap) return false;
    }
    for (const g of garageAprons()) if (boxesOverlap(fb, g)) return false;
    const cx = (fb.x0 + fb.x1) / 2, cz = (fb.z0 + fb.z1) / 2;
    if (inMansion(cx, cz)) return false;
    return true;
  }

  // Place a garbage + recycling pair for one lot, trying candidates in preference order.
  // candidates: [{x, z, ry, ax, az}] where (ax, az) is the unit vector along which the pair is spaced.
  function placeCartPair(candidates) {
    const spacing = 0.62 + RULES.cartGap + 0.1; // cart footprint width + one metre gap + margin
    for (const c of candidates) {
      const a = { type: 'cart-garbage', x: c.x - c.ax * spacing / 2, z: c.z - c.az * spacing / 2, ry: c.ry };
      const b = { type: 'cart-recycling', x: c.x + c.ax * spacing / 2, z: c.z + c.az * spacing / 2, ry: c.ry };
      const fa = cartFootprint(a), fbb = cartFootprint(b);
      if (cartOk(fa) && cartOk(fbb)) {
        placed.push(a, b);
        for (const q of [a, b]) colliders.push({ type: 'circle', kind: 'cart', x: q.x, z: q.z, r: 0.36, h: CART.h });
        return [a, b];
      }
    }
    return null;
  }

  // Industrial dumpster: only at a service spot (lane edge on private ground), never on sidewalk/road/lane.
  function placeDumpster(candidates) {
    for (const c of candidates) {
      const d = { type: 'dumpster', x: c.x, z: c.z, ry: c.ry || 0, hw: 0.92, hd: 0.57, service: true };
      const fb = footprintBounds(d);
      const hits = zonesAt(Z, fb);
      if (hits.has('sidewalk') || hits.has('road') || hits.has('lane')) continue;
      let bad = false;
      for (const s of structures()) if (boxesOverlap(fb, footprintBounds(s), 0) || (s.kind !== 'fence' && gapBetween(fb, footprintBounds(s)) < 0.5)) bad = true;
      for (const o of others()) if (boxesOverlap(fb, footprintBounds(o), 0)) bad = true;
      for (const o of placed) if (boxesOverlap(fb, footprintBounds(o), 0) || gapBetween(fb, footprintBounds(o)) < 0.5) bad = true;
      for (const g of garageAprons()) if (boxesOverlap(fb, g)) bad = true;
      if (inMansion(c.x, c.z)) bad = true;
      if (!bad) { placed.push(d); colliders.push({ type: 'box', kind: 'dumpster', x: d.x, z: d.z, hw: 0.92, hd: 0.57, ry: d.ry, service: true }); return d; }
    }
    return null;
  }

  return { placed, placeCartPair, placeDumpster };
}

export function cartFootprint(c) {
  // oriented box: width across x local, depth along z local; ry rotates
  return footprintBounds({ x: c.x, z: c.z, hw: 0.31, hd: 0.40, ry: c.ry || 0 });
}

export function buildDumpsterMeshes(list) {
  const group = new THREE.Group(); group.name = 'dumpsters';
  if (!list.length) return group;
  const im = new THREE.InstancedMesh(dumpsterGeometry(), cartMaterial(), list.length);
  im.name = 'dumpster';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  list.forEach((d, i) => { e.set(0, d.ry || 0, 0); q.setFromEuler(e); im.setMatrixAt(i, m.compose(pos.set(d.x, 0, d.z), q, one)); im.setColorAt(i, new THREE.Color('#2f4a38')); });
  im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
  group.add(im);
  return group;
}
