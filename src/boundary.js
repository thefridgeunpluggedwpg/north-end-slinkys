// Soft invisible boundary around a rectangular map, plus small road-closed barricades at street ends.
// Self-contained (three only). No visible wall effect.
//
//   const boundary = createBoundary({ bounds: { x: 124, z: 214 }, exits: [{ axis:'z', c:0, half:4.3, s:1, kind:'street' }, ...] });
//   boundary.addBarricades(scene, { low });          // visual only
//   // each physics step, after the vehicle update:
//   boundary.applyCar(vehicle, dt);                  // vehicle: { x, z, vx, vz, heading, dimensions:{length,width} }
//   // walking games (shooter): each step
//   boundary.constrainWalker(player, radius, dt);    // player: { x, z, vx?, vz? }
//   boundary.safetyColliders(6)                      // optional hard boxes well behind the soft line
import * as THREE from 'three';

export function createBoundary({ bounds = { x: 124, z: 214 }, exits = [], margin = 7, inset = 0 } = {}) {
  const BX = bounds.x - inset, BZ = bounds.z - inset;

  // distance from centre to the rectangle edge along the body's extent
  function limitFor(axis, sign, ext) { return (axis === 'x' ? BX : BZ) - ext; }

  function soften(body, extX, extZ, dt) {
    // For each side: if moving outward inside the margin, cap outward speed proportionally to remaining distance.
    const sides = [
      ['x', 1, extX], ['x', -1, extX], ['z', 1, extZ], ['z', -1, extZ],
    ];
    for (const [axis, sign, ext] of sides) {
      const lim = limitFor(axis, sign, ext);
      const pos = sign * body[axis];
      const dist = lim - pos; // remaining distance to the stop line
      const v = sign * (axis === 'x' ? body.vx || 0 : body.vz || 0);
      if (dist < margin && v > 0) {
        // allowed outward speed falls linearly to zero at the line; never reverses the motion
        // cap depends only on remaining distance, so it eases down instead of compounding each step
        const allowed = Math.max(0, dist) * (46 / margin);
        if (v > allowed) {
          const nv = allowed;
          if (axis === 'x') body.vx = sign * nv; else body.vz = sign * nv;
        }
      }
      if (dist < 0) {
        // safety clamp: ease back onto the line without bounce
        body[axis] = sign * lim;
        const vv = axis === 'x' ? body.vx || 0 : body.vz || 0;
        if (sign * vv > 0) { if (axis === 'x') body.vx = 0; else body.vz = 0; }
      }
    }
  }

  function applyCar(vh, dt) {
    const d = vh.dimensions || { length: 4.775, width: 1.963 };
    const fx = Math.sin(vh.heading), fz = Math.cos(vh.heading);
    const rx = fz, rz = -fx;
    const extX = Math.abs(fx) * d.length / 2 + Math.abs(rx) * d.width / 2;
    const extZ = Math.abs(fz) * d.length / 2 + Math.abs(rz) * d.width / 2;
    soften(vh, extX, extZ, dt);
    if (typeof vh.sync === 'function') vh.sync();
  }

  function constrainWalker(p, radius = 0.4, dt = 1 / 60) {
    const hasV = typeof p.vx === 'number' && typeof p.vz === 'number';
    if (hasV) { soften(p, radius, radius, dt); return p; }
    p.x = Math.max(-(BX - radius), Math.min(BX - radius, p.x));
    p.z = Math.max(-(BZ - radius), Math.min(BZ - radius, p.z));
    return p;
  }

  function safetyColliders(behind = 6) {
    const x = bounds.x + behind, z = bounds.z + behind;
    return [
      { type: 'box', kind: 'perimeter', x: 0, z, hw: x + 2, hd: 1 },
      { type: 'box', kind: 'perimeter', x: 0, z: -z, hw: x + 2, hd: 1 },
      { type: 'box', kind: 'perimeter', x, z: 0, hw: 1, hd: z + 2 },
      { type: 'box', kind: 'perimeter', x: -x, z: 0, hw: 1, hd: z + 2 },
    ];
  }

  // ---------- road-closed barricades + pylons (one instanced mesh) ----------
  function barricadeParts() {
    const parts = [];
    const push = (g, hex) => {
      const gg = g.index ? g.toNonIndexed() : g;
      const c = new THREE.Color(hex), n = gg.attributes.position.count, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      gg.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'color'].includes(k)) gg.deleteAttribute(k);
      parts.push(gg);
    };
    // board as flat striped quads (double sided), legs as thin boxes. Local: spans x.
    const W = 3.2, N = 6;
    for (let i = 0; i < N; i++) {
      const g = new THREE.PlaneGeometry(W / N, 0.32);
      g.translate(-W / 2 + (i + 0.5) * W / N, 0.95, 0);
      push(g, i % 2 ? 0xe8641c : 0xf1ece2);
    }
    const b = (w, h, d, x, y, z, hex) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); push(g, hex); };
    for (const sx of [-1, 1]) { b(0.08, 1.15, 0.08, sx * 1.35, 0.57, 0, 0xdddddd); b(0.08, 0.06, 0.9, sx * 1.35, 0.03, 0, 0xcccccc); }
    return parts;
  }
  function pylonParts() {
    const parts = [];
    const push = (g, hex) => {
      const gg = g.index ? g.toNonIndexed() : g;
      const c = new THREE.Color(hex), n = gg.attributes.position.count, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      gg.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'color'].includes(k)) gg.deleteAttribute(k);
      parts.push(gg);
    };
    const base = new THREE.BoxGeometry(0.38, 0.05, 0.38); base.translate(0, 0.025, 0); push(base, 0x222222);
    const cone = new THREE.CylinderGeometry(0.04, 0.15, 0.7, 5, 1, true); cone.translate(0, 0.4, 0); push(cone, 0xe8641c);
    const band = new THREE.CylinderGeometry(0.086, 0.104, 0.12, 5, 1, true); band.translate(0, 0.42, 0); push(band, 0xf1ece2);
    return parts;
  }

  function addBarricades(scene, { low = false } = {}) {
    const group = new THREE.Group(); group.name = 'boundary-barricades';
    const spots = [];
    for (const e of exits) {
      if (e.kind === 'lane' && low) continue;
      const bound = e.axis === 'z' ? BZ : BX;
      const along = e.s * (bound + 0.9); // just past the stop line, so the nose stops before it
      const rot = e.axis === 'z' ? 0 : Math.PI / 2;
      const put = (lateral, shift, kind) => {
        const a = along + e.s * shift;
        const x = e.axis === 'z' ? e.c + lateral : a;
        const z = e.axis === 'z' ? a : e.c + lateral;
        spots.push({ x, z, rot, kind });
      };
      const hw = e.half;
      if (e.kind === 'lane') { put(0, 0, 'barricade'); put(-hw - 0.3, 0.2, 'pylon'); put(hw + 0.3, 0.2, 'pylon'); }
      else {
        put(-hw * 0.5, 0, 'barricade'); put(hw * 0.5, 0, 'barricade');
        for (const lat of [-hw - 0.6, -0.0, hw + 0.6]) put(lat, 0.9, 'pylon');
      }
    }
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const merge = (parts) => {
      // simple merge
      const pos = [], nor = [], col = [];
      for (const g of parts) { pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); col.push(...g.attributes.color.array); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      return g;
    };
    const d = new THREE.Object3D();
    const out = {};
    for (const kind of ['barricade', 'pylon']) {
      const list = spots.filter(s => s.kind === kind);
      const m = new THREE.InstancedMesh(merge(kind === 'barricade' ? barricadeParts() : pylonParts()), mat, Math.max(1, list.length));
      list.forEach((s, i) => { d.position.set(s.x, 0.0, s.z); d.rotation.set(0, s.rot, 0); d.scale.set(1, 1, 1); d.updateMatrix(); m.setMatrixAt(i, d.matrix); });
      m.count = list.length; m.castShadow = false; m.receiveShadow = false; m.name = 'boundary-' + kind;
      group.add(m); out[kind] = list.length;
    }
    scene.add(group);
    return { group, ...out };
  }

  return { applyCar, constrainWalker, safetyColliders, addBarricades, bounds: { x: BX, z: BZ } };
}

// Default street exits for North End Drive's layout.
export function northEndExits() {
  const out = [];
  for (const c of [-74, 0, 74]) for (const s of [-1, 1]) out.push({ axis: 'z', c, half: 4.3, s, kind: 'street' });
  for (const c of [-193.5, -64.5, 64.5, 193.5]) for (const s of [-1, 1]) out.push({ axis: 'x', c, half: 4.0, s, kind: 'street' });
  for (const c of [-111, -37, 37, 111]) for (const s of [-1, 1]) out.push({ axis: 'z', c, half: 2.6, s, kind: 'lane' });
  return out;
}
