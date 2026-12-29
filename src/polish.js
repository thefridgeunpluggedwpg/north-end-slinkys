// Rendering polish pass (JMBA polish, Dec 28 2026): surface maps, grass, grounding,
// sky, atmosphere and post. Purely visual: no colliders, physics or controls are touched.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { makeRng, makeNoise2D, fbm } from './rng.js';
import { radialSprite } from './textures.js';
import { LAYOUT } from './block.js';

const clamp255 = (v) => Math.max(0, Math.min(255, v));
function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function dataTex(c, repeat = [1, 1]) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  return t;
}
function normalFromHeight(hc, strength = 2.0) {
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = canvas(w, h), ctx = out.getContext('2d');
  const img = ctx.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1);
    const i = (y * w + x) * 4;
    img.data[i] = (-dx / len * 0.5 + 0.5) * 255;
    img.data[i + 1] = (dy / len * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}
// grey canvas filled per pixel by fn(u, v, x, y) -> 0..255
function greyField(size, fn) {
  const c = canvas(size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = clamp255(fn(x / size, y / size, x, y));
    const i = (y * size + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---------- surface map sets ----------
function asphaltRoughness(size, seed) {
  // dry aggregate is rough; worn wheel tracks and a few damp patches are smoother
  const n = makeNoise2D(seed), n2 = makeNoise2D(seed + 9), rng = makeRng(seed + 2);
  const c = greyField(size, (u, v) => {
    const grain = fbm(n, u * 40, v * 40, 3);
    const patch = fbm(n2, u * 3, v * 3, 4);
    return 215 + grain * 30 - Math.max(0, patch) * 40;
  });
  const ctx = c.getContext('2d');
  // damp / wet patches: soft dark (smooth) blobs
  for (let k = 0; k < 7; k++) {
    const x = rng() * size, y = rng() * size, r = size * (0.05 + rng() * 0.09);
    const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    g.addColorStop(0, 'rgba(70,70,70,0.85)'); g.addColorStop(1, 'rgba(70,70,70,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.6 + rng() * 0.5), rng() * 3, 0, Math.PI * 2); ctx.fill();
  }
  return c;
}
function concreteRoughness(size, seed, slabs = 4) {
  const n = makeNoise2D(seed);
  const c = greyField(size, (u, v) => 205 + fbm(n, u * 18, v * 18, 3) * 35);
  const ctx = c.getContext('2d');
  ctx.strokeStyle = 'rgba(120,120,120,0.9)'; ctx.lineWidth = Math.max(2, size / 128);
  for (let k = 0; k <= slabs; k++) {
    const p = (k / slabs) * size;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
  }
  return c;
}
function grassMaps(size, seed) {
  const n = makeNoise2D(seed), n2 = makeNoise2D(seed + 4);
  const h = greyField(size, (u, v) => 128 + fbm(n, u * 30, v * 30, 3) * 70 + fbm(n2, u * 6, v * 6, 3) * 40);
  const r = greyField(size, (u, v) => 225 + fbm(n, u * 24, v * 24, 2) * 25);
  return { normal: normalFromHeight(h, 1.4), rough: r };
}
function sidingMaps(size, seed) {
  // horizontal lap boards: each board shades from a shadowed top lip to a lit lower edge
  const n = makeNoise2D(seed);
  const boards = 8;
  const h = greyField(size, (u, v) => {
    const b = (v * boards) % 1;
    const lip = b < 0.08 ? b / 0.08 * 0.4 : 0.4 + (b - 0.08) / 0.92 * 0.6;
    return 60 + lip * 150 + fbm(n, u * 60, v * 8, 2) * 18;
  });
  const r = greyField(size, (u, v) => {
    const b = (v * boards) % 1;
    return (b < 0.08 ? 170 : 205) + fbm(n, u * 30, v * 6, 2) * 30;
  });
  return { normal: normalFromHeight(h, 2.2), rough: r };
}
function roofRoughness(size, seed) {
  const n = makeNoise2D(seed);
  return greyField(size, (u, v) => 215 + fbm(n, u * 20, v * 20, 3) * 35);
}
function woodMaps(size, seed) {
  const n = makeNoise2D(seed);
  const h = greyField(size, (u, v) => {
    const grain = fbm(n, u * 3, v * 40, 3);
    const rings = Math.sin((u * 6 + grain * 1.5) * Math.PI * 2) * 0.5;
    return 128 + rings * 50 + grain * 40;
  });
  const r = greyField(size, (u, v) => 215 + fbm(n, u * 4, v * 30, 2) * 30);
  return { normal: normalFromHeight(h, 1.2), rough: r };
}
function foundationMaps(size, seed) {
  const n = makeNoise2D(seed);
  const h = greyField(size, (u, v) => 128 + fbm(n, u * 22, v * 22, 4) * 90);
  return { normal: normalFromHeight(h, 1.8) };
}

// ---------- sky: late-afternoon gradient, warm sun glow, soft cloud streaks ----------
export function richSkyTexture(sunDir) {
  const W = 1024, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0.0, '#173a74');
  g.addColorStop(0.28, '#3a68a6');
  g.addColorStop(0.44, '#8aa6c6');
  g.addColorStop(0.50, '#f0c89a');
  g.addColorStop(0.56, '#c2a98e');
  g.addColorStop(1.0, '#6d6762');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // equirect: u = atan2(z, x) / 2pi + 0.5, v = asin(y) / pi + 0.5 (canvas y down -> flip)
  const d = sunDir.clone().normalize();
  const u = (Math.atan2(d.z, d.x) / (Math.PI * 2) + 0.5) * W;
  const v = (0.5 - Math.asin(d.y) / Math.PI) * H;
  for (const cx of [u - W, u, u + W]) {
    const halo = ctx.createRadialGradient(cx, v, 4, cx, v, 230);
    halo.addColorStop(0, 'rgba(255,236,200,0.95)');
    halo.addColorStop(0.08, 'rgba(255,214,150,0.75)');
    halo.addColorStop(0.35, 'rgba(255,190,130,0.28)');
    halo.addColorStop(1, 'rgba(255,190,130,0)');
    ctx.fillStyle = halo; ctx.fillRect(cx - 240, v - 240, 480, 480);
    const disc = ctx.createRadialGradient(cx, v, 0, cx, v, 16);
    disc.addColorStop(0, 'rgba(255,252,240,1)'); disc.addColorStop(0.7, 'rgba(255,240,210,0.95)'); disc.addColorStop(1, 'rgba(255,230,190,0)');
    ctx.fillStyle = disc; ctx.beginPath(); ctx.arc(cx, v, 16, 0, Math.PI * 2); ctx.fill();
  }
  // thin high cloud streaks
  const rng = makeRng(77), n = makeNoise2D(5);
  for (let k = 0; k < 26; k++) {
    const x = rng() * W, y = H * (0.12 + rng() * 0.3), len = 80 + rng() * 220, th = 3 + rng() * 9;
    const a = 0.08 + rng() * 0.14 + Math.max(0, fbm(n, k, 0.3, 2)) * 0.05;
    const cg = ctx.createLinearGradient(x, 0, x + len, 0);
    cg.addColorStop(0, 'rgba(255,240,225,0)'); cg.addColorStop(0.5, `rgba(255,240,225,${a.toFixed(3)})`); cg.addColorStop(1, 'rgba(255,240,225,0)');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(x + len / 2, y, len / 2, th, 0, 0, Math.PI * 2); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

// ---------- height fog (mist pooling low in the street) ----------
function installHeightFog() {
  // patched per material through onBeforeCompile; chunks are still #include form there
  return (material) => {
    if (!material.fog) return;
    const prev = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      if (prev) prev(shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace('#include <fog_pars_vertex>', '#include <fog_pars_vertex>\nvarying float vFogWorldY;')
        .replace('#include <fog_vertex>', `#include <fog_vertex>
        #ifdef USE_FOG
        {
          vec4 fwP = vec4(transformed, 1.0);
          #ifdef USE_BATCHING
            fwP = batchingMatrix * fwP;
          #endif
          #ifdef USE_INSTANCING
            fwP = instanceMatrix * fwP;
          #endif
          fwP = modelMatrix * fwP;
          vFogWorldY = fwP.y;
        }
        #endif`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\nvarying float vFogWorldY;')
        .replace('#include <fog_fragment>', `#ifdef USE_FOG
          float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
          #ifdef FOG_EXP2
            fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #endif
          float lowPool = exp(-max(vFogWorldY, 0.0) * 0.11);
          fogFactor = clamp(fogFactor * (0.72 + 0.55 * lowPool), 0.0, 1.0);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
        #endif`);
    };
    material.customProgramCacheKey = () => 'heightfog';
    material.needsUpdate = true;
  };
}

// ---------- instanced grass tufts ----------
function tuftGeometry() {
  // three crossed blades-cards, tapering; vertex colour dark at root, light at tip
  const pos = [], col = [], uv = [], idx = [];
  const blades = 2; // crossed pair: half the alpha-tested overdraw of the old 4-card tuft
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI + 0.3;
    const dx = Math.cos(a) * 0.5, dz = Math.sin(a) * 0.5;
    const base = pos.length / 3;
    const lean = 0.22;
    pos.push(-dx, 0, -dz, dx, 0, dz, dx + lean * dx * 2, 1, dz + lean * dz * 2, -dx + lean * dx * 2, 1, -dz + lean * dz * 2);
    col.push(0.45, 0.5, 0.35, 0.45, 0.5, 0.35, 1.15, 1.1, 0.8, 1.15, 1.1, 0.8);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function bladeAlpha() {
  const s = 64, c = canvas(s), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#fff';
  for (let k = 0; k < 11; k++) {
    const x0 = 3 + k * 5.6;
    const tip = 3 + ((k * 37) % 22);
    const bend = ((k * 13) % 7) - 3;
    ctx.beginPath(); ctx.moveTo(x0 - 1.3, s); ctx.quadraticCurveTo(x0 - 0.6 + bend * 0.4, s * 0.5, x0 + bend, tip); ctx.quadraticCurveTo(x0 + 0.8 + bend * 0.4, s * 0.55, x0 + 1.3, s); ctx.closePath(); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace;
  return t;
}

function addGrass(scene, block, low) {
  const L = LAYOUT;
  const rng = makeRng(4242);
  const spots = [];
  const zA = -(L.crossZ - L.crossHalf), zB = -zA;
  const treeNear = (x, z) => (block.treeSpots || []).some(t => Math.hypot(t.x - x, t.z - z) < 0.55);
  // boulevards between kerb and sidewalk
  for (const sx of [-1, 1]) {
    const x0 = L.roadHalf + 0.25, x1 = L.walkOut0 - 0.08;
    const step = low ? 0.72 : 0.50;
    for (let x = x0; x < x1; x += step) for (let z = zA + 0.3; z < zB; z += step) {
      const px = sx * (x + rng() * step * 0.8), pz = z + rng() * step * 0.8;
      if (treeNear(px, pz)) continue;
      spots.push([px, L.kerbTop - 0.01, pz, 0.8 + rng() * 0.5]);
    }
  }
  // front yards between sidewalk and house fronts
  for (const h of block.houses) {
    const s = h.side;
    const fx0 = L.walkOut1 + 0.15, fx1 = Math.abs(h.world.frontX) - 0.25;
    const z0 = h.z - L.lotPitch / 2 + 0.5, z1 = h.z + L.lotPitch / 2 - 0.5;
    const step = low ? 0.95 : 0.66;
    for (let x = fx0; x < fx1; x += step) for (let z = z0; z < z1; z += step) {
      // leave the front walk to the door clearer
      const pz = z + rng() * step * 0.8;
      if (Math.abs(pz - h.z) < 0.55 && rng() < 0.8) continue;
      spots.push([s * (x + rng() * step * 0.8), 0.0, pz, 0.9 + rng() * 0.6]);
    }
  }
  // the empty garden lot on the west side
  {
    const step = low ? 0.9 : 0.62;
    for (let x = L.walkOut1 + 0.2; x < L.lotFront + 6; x += step) for (let z = -L.lotPitch * 0.45; z < L.lotPitch * 0.45; z += step) {
      spots.push([-(x + rng() * step * 0.8), 0.0, z + rng() * step * 0.8, 0.9 + rng() * 0.7]);
    }
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0x5d7a30, alphaMap: bladeAlpha(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, vertexColors: true });
  // cheap translucency: warm glow when looking toward the low sun
  const sunDir = new THREE.Vector3(-45, 30, 22).normalize();
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = { value: sunDir };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float backLit = pow(max(dot(normalize(vViewPosition), normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz)), 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.85, 0.45) * backLit * 0.55;`);
  };
  const mesh = new THREE.InstancedMesh(tuftGeometry(), mat, spots.length);
  const d = new THREE.Object3D();
  spots.forEach(([x, y, z, s], i) => {
    d.position.set(x, y, z);
    d.rotation.set(0, rng() * Math.PI, 0);
    const w = 0.56 * s; // wider tufts keep the boulevards lush with fewer instances
    d.scale.set(w, (0.11 + rng() * 0.08) * s, w);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    const tint = 0.85 + rng() * 0.3;
    mesh.setColorAt(i, new THREE.Color(tint, tint * (0.95 + rng() * 0.1), tint * 0.85));
  });
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'grass-tufts';
  scene.add(mesh);
  return spots.length;
}

// ---------- ambient occlusion / grounding decals ----------
function aoTexture() {
  const s = 128, c = canvas(s), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.55, 'rgba(0,0,0,0.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(c);
}
function addGrounding(scene, block) {
  const tex = aoTexture();
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
  const items = [];
  for (const t of block.treeSpots || []) items.push([t.x, LAYOUT.kerbTop + 0.005, t.z, 1.6 * t.s, 1.6 * t.s]);
  for (const h of block.houses) {
    const s = h.side;
    const front = Math.abs(h.world.frontX);
    // soft band where the foundation meets the yard
    items.push([s * (front - 0.6), 0.006, h.z, 2.2, h.d + 1.2]);
  }
  const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const d = new THREE.Object3D();
  items.forEach(([x, y, z, w, l], i) => { d.position.set(x, y, z); d.scale.set(w, 1, l); d.rotation.set(0, 0, 0); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix); });
  mesh.renderOrder = 1;
  mesh.name = 'grounding-ao';
  scene.add(mesh);
}

// ---------- sunbeams: soft additive shafts slanting down from the low sun ----------
function shaftTexture() {
  const w = 64, h = 256, c = canvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const across = 1 - Math.abs((x / w) * 2 - 1);
    const along = y / h; // 0 top -> 1 bottom
    const a = Math.pow(across, 2.2) * Math.sin(Math.PI * Math.min(1, along * 1.05)) * (0.35 + 0.65 * along);
    const i = (y * w + x) * 4;
    img.data[i] = 255; img.data[i + 1] = 226; img.data[i + 2] = 180; img.data[i + 3] = Math.round(a * 255);
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}
function addSunbeams(scene, low, mode) {
  if (mode === 'off') return;
  const sunDir = new THREE.Vector3(-45, 30, 22).normalize();
  const mat = new THREE.MeshBasicMaterial({ map: shaftTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: low ? 0.045 : 0.055, side: THREE.DoubleSide, fog: false });
  const spots = [[-3.5, -20], [4.5, -6], [-4.0, 12], [3.0, 28], [-2.0, -34]];
  const group = new THREE.Group(); group.name = 'sunbeams';
  for (const [x, z] of spots) {
    const len = 26;
    for (const rot of [0, Math.PI / 2]) {
      const g = new THREE.PlaneGeometry(2.2, len);
      g.translate(0, -len / 2, 0); // top at origin
      const m = new THREE.Mesh(g, mat);
      // align plane's +Y (up) with sun direction so the shaft runs down along the light
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sunDir);
      m.rotateY(rot);
      m.position.set(x + sunDir.x * len, sunDir.y * len, z + sunDir.z * len);
      m.renderOrder = 2;
      group.add(m);
    }
  }
  scene.add(group);
}

// ---------- subtle ground relief (visual only, stays below the road plane) ----------
function displaceGround(scene) {
  let ground = null;
  scene.traverse(o => { if (o.isMesh && o.geometry?.type === 'PlaneGeometry' && o.material?.userData?.surf === 'grass' && o.geometry.parameters.width > 150) ground = o; });
  if (!ground) return false;
  const size = ground.geometry.parameters.width;
  const g = new THREE.PlaneGeometry(size, size, 48, 48);
  const n = makeNoise2D(909), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const h = fbm(n, x * 0.08, y * 0.08, 3) * 0.5 + 0.5;
    p.setZ(i, -0.07 * h); // plane local z becomes world -y after rotation
  }
  g.computeVertexNormals();
  ground.geometry.dispose();
  ground.geometry = g;
  return true;
}


// ---------- wet road patches: glossy puddles that mirror the sky ----------
function puddleTexture(seed) {
  const s = 256, c = canvas(s), ctx = c.getContext('2d');
  const n = makeNoise2D(seed);
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (x / s) * 2 - 1, dy = (y / s) * 2 - 1;
    const ang = Math.atan2(dy, dx);
    const edge = 0.62 + fbm(n, Math.cos(ang) * 1.6 + 3, Math.sin(ang) * 1.6 + 3, 3) * 0.28;
    const r = Math.hypot(dx, dy);
    const a = 1 - Math.min(1, Math.max(0, (r - edge + 0.16) / 0.16));
    const i = (y * s + x) * 4;
    const m8 = Math.round(a * 255); img.data[i] = m8; img.data[i + 1] = m8; img.data[i + 2] = m8; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace;
  return t;
}
function addPuddles(scene) {
  const spots = [
    // x, z, width, length, rotation
    [-2.6, -30.5, 2.2, 3.6, 0.2], [2.9, -22, 1.8, 3.0, -0.3], [-1.2, -12, 2.6, 4.2, 0.1],
    [3.1, -3, 1.6, 2.6, 0.4], [-3.0, 6.5, 2.0, 3.4, -0.15], [1.6, 15, 2.4, 3.8, 0.25],
    [-2.2, 27, 1.9, 3.1, 0.0], [2.4, 36, 2.2, 3.2, -0.35], [12, 64.6, 3.4, 2.0, 0.1],
    [-14, -64.4, 3.0, 1.9, -0.1], [0.6, -38.5, 1.5, 2.2, 0.3],
  ];
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2a2724, roughness: 0.08, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.04,
    envMapIntensity: 0.55, transparent: true, alphaMap: puddleTexture(12), depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1,
  });
  const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  const d = new THREE.Object3D();
  spots.forEach(([x, z, w, l, ry], i) => { d.position.set(x, 0.006, z); d.rotation.set(0, ry, 0); d.scale.set(w, 1, l); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix); });
  mesh.receiveShadow = true;
  mesh.name = 'puddles';
  scene.add(mesh);
}

// ---------- colour grade (after tone mapping + sRGB output) ----------
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.08 }, uContrast: { value: 1.07 }, uWarm: { value: 0.035 }, uVignette: { value: 0.22 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSat; uniform float uContrast; uniform float uWarm; uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = (col - 0.5) * uContrast + 0.5;
      // warm highlights, slightly cool shadows (late-day split tone)
      col += uWarm * vec3(1.0, 0.55, -0.35) * smoothstep(0.35, 1.0, l);
      col += vec3(-0.012, 0.0, 0.02) * (1.0 - smoothstep(0.0, 0.45, l));
      vec2 q = vUv - 0.5;
      col *= 1.0 - uVignette * dot(q, q) * 1.2;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

const params0 = new URLSearchParams(location.search).get('beams') || 'on';
export function applyPolish({ renderer, scene, camera, block, carModel, low, sun }) {
  const size = low ? 256 : 512;
  const report = { passes: [] };

  // sky + environment reflections
  const sunDir = new THREE.Vector3(-45, 30, 22).normalize();
  const sky = richSkyTexture(sunDir);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(sky).texture;
  scene.environmentIntensity = 0.95;
  scene.background = sky;
  pmrem.dispose();
  report.passes.push('procedural sky + PMREM env');

  // surface maps
  const aRough = dataTex(asphaltRoughness(size, 11));
  const cRough = dataTex(concreteRoughness(size, 21));
  const gm = grassMaps(size, 31);
  const gNorm = dataTex(gm.normal), gRough = dataTex(gm.rough);
  const sm = sidingMaps(size, 41);
  const sNorm = dataTex(sm.normal), sRough = dataTex(sm.rough);
  const rRough = dataTex(roofRoughness(size, 51));
  const wm = woodMaps(256, 61);
  const wNorm = dataTex(wm.normal), wRough = dataTex(wm.rough);
  const fNorm = dataTex(foundationMaps(256, 71).normal);

  const seen = new Set();
  const applyFog = installHeightFog();
  scene.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      const s = m.userData?.surf;
      if (s === 'asphalt' || s === 'lane') {
        m.roughnessMap = aRough; m.roughness = 1.0; m.envMapIntensity = 1.35;
        m.normalScale = new THREE.Vector2(0.9, 0.9);
      } else if (s === 'concrete' || s === 'kerb') {
        m.roughnessMap = cRough; m.roughness = 1.0;
        if (m.normalMap) m.normalScale = new THREE.Vector2(0.9, 0.9);
      } else if (s === 'grass') {
        m.normalMap = gNorm; m.normalScale = new THREE.Vector2(0.7, 0.7); m.roughnessMap = gRough;
      } else if (s === 'siding') {
        // layer lap-board relief on top of the existing siding normal by replacing with the stronger board map
        m.normalMap = sNorm; m.normalScale = new THREE.Vector2(0.75, 0.75); m.roughnessMap = sRough; m.roughness = 1.0;
      } else if (s === 'roof') {
        m.roughnessMap = rRough; m.roughness = 1.0;
        if (m.normalMap) m.normalScale = new THREE.Vector2(1.1, 1.1);
      } else if (s === 'wood') {
        m.normalMap = wNorm; m.normalScale = new THREE.Vector2(0.6, 0.6); m.roughnessMap = wRough; m.roughness = 1.0;
      } else if (s === 'foundation') {
        m.normalMap = fNorm; m.normalScale = new THREE.Vector2(0.9, 0.9);
      } else if (s === 'leaf') {
        // subsurface-like translucency: warm tint bleeding through the leaf cards
        m.emissive = new THREE.Color(0x6a4a12); m.emissiveIntensity = 0.28;
      }
      applyFog(m);
      m.needsUpdate = true;
    }
  });
  // car paint: deeper clearcoat reflections of the new sky
  carModel.traverse((o) => {
    const m = o.material;
    if (!m) return;
    if (m.isMeshPhysicalMaterial && m.clearcoat >= 1 && m.metalness > 0.5) m.envMapIntensity = 1.35;
    if (!seen.has(m)) { seen.add(m); applyFog(m); }
  });
  report.passes.push('roughness/normal maps');

  // softer, slightly lifted shadows so they read soft rather than ink-black
  sun.shadow.intensity = 0.82;
  sun.shadow.normalBias = 0.03;
  scene.traverse(o => { if (o.isHemisphereLight) o.intensity = 0.85; });

  report.groundRelief = displaceGround(scene);
  report.grassTufts = addGrass(scene, block, low);
  addGrounding(scene, block);
  // puddle decals rendered as pale blobs rather than wet asphalt, so they stay off
  // sunbeam planes drew a hard diagonal streak across the sky, so they stay off

  // warm horizon haze, a touch closer than before so depth reads
  scene.fog = new THREE.Fog(0xdcc3a2, low ? 55 : 75, low ? 200 : 260);

  // Direct rendering (no EffectComposer / UnrealBloomPass): the composer cost a full-res
  // MSAA half-float target plus the bloom mip chain every frame. ACES tone mapping and sRGB
  // output now happen in the materials; the colour grade + vignette run as cheap CSS filters
  // on the canvas, composited by the browser for free.
  const canvas = renderer.domElement;
  canvas.style.filter = 'saturate(1.08) contrast(1.06) sepia(0.07)';
  if (!document.getElementById('grade-vignette')) {
    const vg = document.createElement('div');
    vg.id = 'grade-vignette';
    vg.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1;background:radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(20,12,6,0.30) 100%);';
    canvas.insertAdjacentElement('afterend', vg);
  }
  const render = () => renderer.render(scene, camera);
  const composer = { setPixelRatio() {}, setSize() {} }; // kept for callers; nothing to resize
  const bloom = null;
  report.passes.push('direct render + ACES, CSS grade');
  return { render, composer, bloom, report };
}
