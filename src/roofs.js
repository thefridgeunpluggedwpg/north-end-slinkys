// Roof helpers: open gable shells (no shingled end caps), slope-aware shingle UVs,
// ridge caps and gable-end siding triangles.
//
// Shingle UV convention: u runs along the eave, v runs up the slope, both in metres
// divided by SHINGLE_TILE. The texture has horizontal courses, so courses stay
// parallel to the eave on every face.
import * as THREE from 'three';

// 5 tabs x 12 courses per tile; tab/exposure = 12/5 = 2.4. Exposure ~0.16 m, tab ~0.384 m.
export const SHINGLE_TILE = 1.92;
// siding texture holds 10 boards across 2.2 m of wall
export const SIDING_TILE = 2.2;

// Open gable roof: ridge along local Z, width along X, base y=0, ridge y=h. No end caps.
export function openGable(w, h, d, { cap = true } = {}) {
  const W = w / 2, D = d / 2;
  const p = [], uv = [];
  const slope = Math.hypot(W, h);
  const T = SHINGLE_TILE;
  const tri = (a, b, c, ua, ub, uc) => { p.push(...a, ...b, ...c); uv.push(...ua, ...ub, ...uc); };
  for (const s of [-1, 1]) {
    const E0 = [s * W, 0, -D], E1 = [s * W, 0, D], R1 = [0, h, D], R0 = [0, h, -D];
    const uE0 = [-D / T, 0], uE1 = [D / T, 0], uR1 = [D / T, slope / T], uR0 = [-D / T, slope / T];
    // winding reversed so the outside (upward) side is the front face
    if (s < 0) { tri(E0, R1, R0, uE0, uR1, uR0); tri(E0, E1, R1, uE0, uE1, uR1); }
    else { tri(E0, R0, R1, uE0, uR0, uR1); tri(E0, R1, E1, uE0, uR1, uE1); }
  }
  if (cap) {
    const cw = 0.15, ch = 0.045;
    const q = (a, b, c, e) => { tri(a, b, c, [0, 0], [1, 0], [1, 1]); tri(a, c, e, [0, 0], [1, 1], [0, 1]); };
    q([-cw, h - 0.01, -D], [-cw, h - 0.01, D], [0, h + ch, D], [0, h + ch, -D]);
    q([0, h + ch, -D], [0, h + ch, D], [cw, h - 0.01, D], [cw, h - 0.01, -D]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// Recompute shingle UVs from positions + face orientation (geometry in its final local frame).
// u along the eave, v up the slope measured along the surface.
export function shingleUV(g, tile = SHINGLE_TILE) {
  const geo = g.index ? g.toNonIndexed() : g;
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    fn.subVectors(b, a).cross(e2.subVectors(c, a)).normalize();
    if (fn.y < 0) fn.negate();
    const hl = Math.hypot(fn.x, fn.z);
    let dx = 0, dz = 1;
    if (hl > 1e-4) { dx = fn.x / hl; dz = fn.z / hl; }
    for (let k = 0; k < 3; k++) {
      const x = pos.getX(i + k), y = pos.getY(i + k), z = pos.getZ(i + k);
      const u = x * -dz + z * dx;
      const v = hl > 1e-4 ? y / Math.max(hl, 0.2) : -(x * dx + z * dz);
      uv[(i + k) * 2] = u / tile;
      uv[(i + k) * 2 + 1] = v / tile;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// Vertical gable triangle with siding UVs in metres, v = world/local height so rows line up with the wall below.
// axis 'z': faces along Z, spans X. axis 'x': faces along X, spans Z. at = plane coordinate.
export function gableSiding({ axis, at, span, y0, h, flip = false }) {
  const S = span / 2;
  const P = (t, y) => axis === 'z' ? [t, y, at] : [at, y, t];
  const A = P(-S, y0), B = P(S, y0), C = P(0, y0 + h);
  const pts = flip ? [A, C, B] : [A, B, C];
  const p = [], uvs = [];
  for (const q of pts) { p.push(...q); const t = axis === 'z' ? q[0] : q[2]; uvs.push(t / SIDING_TILE, q[1] / SIDING_TILE); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

// Shared roof material hook: derive shingle UVs from the (instance-scaled) local
// position and face normal, so u runs along the eave and v up the slope in metres,
// independent of instance scaling.
export function applyRoofUVShader(mat, tile = SHINGLE_TILE) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, renderer) => {
    if (prev) prev(sh, renderer);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoofUv;');
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', [
      '#include <uv_vertex>',
      '{',
      '  vec3 rp = position;',
      '  #ifdef USE_INSTANCING',
      '    rp *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));',
      '  #endif',
      '  vec3 rn = normal;',
      '  if (rn.y < 0.0) rn = -rn;',
      '  float hl = length(rn.xz);',
      '  vec2 down = hl > 1e-4 ? rn.xz / hl : vec2(0.0, 1.0);',
      '  float u = dot(rp.xz, vec2(-down.y, down.x));',
      '  float v = hl > 1e-4 ? rp.y / max(hl, 0.2) : -dot(rp.xz, down);',
      '  vRoofUv = vec2(u, v) / ' + tile.toFixed(3) + ';',
      '}'].join('\n'));
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoofUv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', [
      '#ifdef USE_MAP',
      '  vec4 sampledDiffuseColor = texture2D(map, vRoofUv);',
      '  diffuseColor *= sampledDiffuseColor;',
      '#endif'].join('\n'));
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', [
      '#ifdef USE_NORMALMAP_TANGENTSPACE',
      '  vec3 q0 = dFdx(vViewPosition.xyz);',
      '  vec3 q1 = dFdy(vViewPosition.xyz);',
      '  vec2 st0 = dFdx(vRoofUv);',
      '  vec2 st1 = dFdy(vRoofUv);',
      '  vec3 N = normalize(normal);',
      '  vec3 q1perp = cross(q1, N);',
      '  vec3 q0perp = cross(N, q0);',
      '  vec3 Tg = q1perp * st0.x + q0perp * st1.x;',
      '  vec3 Bg = q1perp * st0.y + q0perp * st1.y;',
      '  float det = max(dot(Tg, Tg), dot(Bg, Bg));',
      '  float scaleN = det == 0.0 ? 0.0 : inversesqrt(det);',
      '  vec3 mapN = texture2D(normalMap, vRoofUv).xyz * 2.0 - 1.0;',
      '  mapN.xy *= normalScale;',
      '  normal = normalize(Tg * mapN.x * scaleN + Bg * mapN.y * scaleN + N * mapN.z);',
      '#endif'].join('\n'));
  };
  mat.customProgramCacheKey = () => 'roof-slope-uv';
  mat.needsUpdate = true;
  return mat;
}
