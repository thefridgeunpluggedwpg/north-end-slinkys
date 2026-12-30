// All textures are drawn in code on 2D canvases. Nothing is loaded from disk or the network.
import * as THREE from 'three';
import { makeRng, makeNoise2D, fbm } from './rng.js';

function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function tex(c, { srgb = true, repeat = [1, 1], aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  return t;
}

// Build a normal map from a height field (canvas greyscale in red channel).
function normalFromHeight(hc, strength = 2.0) {
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = canvas(w, h); const ctx = out.getContext('2d');
  const img = ctx.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1);
    const i = (y * w + x) * 4;
    img.data[i] = (-dx / len * 0.5 + 0.5) * 255;
    img.data[i + 1] = (dy / len * 0.5 + 0.5) * 255; // canvas y down; flip handled by flipY default ok for tiling
    img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

const clamp255 = (v) => Math.max(0, Math.min(255, v));

// ---------- Asphalt: aggregate grain, patches, cracks, tar seams ----------
export function asphaltTextures(size = 512, seed = 11) {
  const noise = makeNoise2D(seed), n2 = makeNoise2D(seed + 7), rng = makeRng(seed + 3);
  const c = canvas(size), ctx = c.getContext('2d');
  const hc = canvas(size), hctx = hc.getContext('2d');
  const img = ctx.createImageData(size, size), himg = hctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * 6, v = y / size * 6;
    const grain = fbm(noise, u * 9, v * 9, 3);
    const macro = fbm(n2, u * 0.7, v * 0.7, 3);
    const stones = rng() > 0.93 ? rng() * 40 : 0;
    const base = 74 + grain * 34 + macro * 16 + stones;
    const i = (y * size + x) * 4;
    img.data[i] = clamp255(base * 1.02); img.data[i + 1] = clamp255(base); img.data[i + 2] = clamp255(base * 0.98); img.data[i + 3] = 255;
    const hv = clamp255(128 + grain * 90 + stones * 2);
    himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv; himg.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); hctx.putImageData(himg, 0, 0);
  // repair patches: slightly darker rectangles with tar edges
  for (let k = 0; k < 3; k++) {
    const px = rng() * size, py = rng() * size, pw = 60 + rng() * 120, ph = 50 + rng() * 110;
    ctx.fillStyle = 'rgba(40,40,42,0.28)'; ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(18,18,18,0.7)'; ctx.lineWidth = 3; ctx.strokeRect(px, py, pw, ph);
  }
  // cracks
  for (let k = 0; k < 9; k++) {
    let x = rng() * size, y = rng() * size, a = rng() * Math.PI * 2;
    ctx.strokeStyle = 'rgba(20,20,22,0.55)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y);
    hctx.strokeStyle = 'rgba(40,40,40,0.8)'; hctx.lineWidth = 1.5; hctx.beginPath(); hctx.moveTo(x, y);
    for (let s = 0; s < 30; s++) { a += (rng() - 0.5) * 0.9; x += Math.cos(a) * 6; y += Math.sin(a) * 6; ctx.lineTo(x, y); hctx.lineTo(x, y); }
    ctx.stroke(); hctx.stroke();
  }
  return { map: tex(c), normalMap: tex(normalFromHeight(hc, 1.6), { srgb: false }) };
}

// ---------- Concrete sidewalk slabs ----------
export function concreteTexture(size = 512, seed = 21, slabs = 4) {
  const noise = makeNoise2D(seed), rng = makeRng(seed + 1);
  const c = canvas(size), ctx = c.getContext('2d');
  const hc = canvas(size), hctx = hc.getContext('2d');
  const img = ctx.createImageData(size, size), himg = hctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const g = fbm(noise, x / size * 14, y / size * 14, 4);
    const stain = fbm(noise, x / size * 2.2 + 40, y / size * 2.2, 3);
    const base = 156 + g * 22 + stain * 18;
    const i = (y * size + x) * 4;
    img.data[i] = clamp255(base); img.data[i + 1] = clamp255(base * 0.985); img.data[i + 2] = clamp255(base * 0.95); img.data[i + 3] = 255;
    const hv = clamp255(150 + g * 60);
    himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv; himg.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); hctx.putImageData(himg, 0, 0);
  const step = size / slabs;
  for (let k = 0; k <= slabs; k++) {
    for (const horiz of [true, false]) {
      ctx.strokeStyle = 'rgba(60,58,54,0.75)'; ctx.lineWidth = 3;
      hctx.strokeStyle = 'rgba(20,20,20,1)'; hctx.lineWidth = 4;
      ctx.beginPath(); hctx.beginPath();
      if (horiz) { ctx.moveTo(0, k * step); ctx.lineTo(size, k * step); hctx.moveTo(0, k * step); hctx.lineTo(size, k * step); }
      else { ctx.moveTo(k * step, 0); ctx.lineTo(k * step, size); hctx.moveTo(k * step, 0); hctx.lineTo(k * step, size); }
      ctx.stroke(); hctx.stroke();
    }
  }
  // a few cracks and stains per slab
  for (let k = 0; k < 5; k++) {
    let x = rng() * size, y = rng() * size, a = rng() * 6.28;
    ctx.strokeStyle = 'rgba(70,66,60,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 14; s++) { a += (rng() - 0.5) * 1.1; x += Math.cos(a) * 7; y += Math.sin(a) * 7; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  return { map: tex(c), normalMap: tex(normalFromHeight(hc, 2.2), { srgb: false }) };
}

// ---------- Grass with worn patches and clover variation ----------
export function grassTexture(size = 512, seed = 31) {
  const noise = makeNoise2D(seed), n2 = makeNoise2D(seed + 5), rng = makeRng(seed + 2);
  const c = canvas(size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * 8, v = y / size * 8;
    const blade = fbm(noise, u * 12, v * 12, 3);
    const patch = fbm(n2, u * 0.9, v * 0.9, 3);
    const dry = Math.max(0, patch) * 1.2;
    const i = (y * size + x) * 4;
    const g = 92 + blade * 40 + patch * 18;
    img.data[i] = clamp255(58 + blade * 26 + dry * 60);
    img.data[i + 1] = clamp255(g);
    img.data[i + 2] = clamp255(40 + blade * 18 + dry * 10);
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (let k = 0; k < 2600; k++) {
    const x = rng() * size, y = rng() * size;
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(140,160,80,0.35)' : 'rgba(30,50,20,0.35)';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rng() - 0.5) * 3, y - 2 - rng() * 3); ctx.stroke();
  }
  return tex(c);
}

// ---------- Horizontal wood lap siding (tint via material colour) ----------
export function sidingTexture(size = 512, seed = 41) {
  const noise = makeNoise2D(seed), rng = makeRng(seed + 4);
  const c = canvas(size), ctx = c.getContext('2d');
  const hc = canvas(size), hctx = hc.getContext('2d');
  ctx.fillStyle = '#e8e4dc'; ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#b0b0b0'; hctx.fillRect(0, 0, size, size);
  const boards = 10, bh = size / boards;
  for (let b = 0; b < boards; b++) {
    const y0 = b * bh;
    // subtle board tone differences
    ctx.fillStyle = `rgba(${rng() > 0.5 ? '255,255,255' : '60,50,40'},${0.03 + rng() * 0.05})`;
    ctx.fillRect(0, y0, size, bh);
    // lap shadow under each board edge
    const grad = ctx.createLinearGradient(0, y0, 0, y0 + bh);
    grad.addColorStop(0, 'rgba(0,0,0,0.0)'); grad.addColorStop(0.78, 'rgba(0,0,0,0.05)'); grad.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = grad; ctx.fillRect(0, y0, size, bh);
    hctx.fillStyle = '#d0d0d0'; hctx.fillRect(0, y0, size, bh * 0.85);
    hctx.fillStyle = '#303030'; hctx.fillRect(0, y0 + bh * 0.85, size, bh * 0.15);
  }
  // grain
  const img = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const g = noise(x / size * 60, y / size * 3) * 10 + noise(x / size * 6, y / size * 40) * 6;
    const i = (y * size + x) * 4;
    img.data[i] = clamp255(img.data[i] + g); img.data[i + 1] = clamp255(img.data[i + 1] + g); img.data[i + 2] = clamp255(img.data[i + 2] + g);
  }
  ctx.putImageData(img, 0, 0);
  // weathering streaks
  for (let k = 0; k < 12; k++) {
    const x = rng() * size;
    ctx.fillStyle = `rgba(70,65,55,${0.04 + rng() * 0.06})`; ctx.fillRect(x, 0, 2 + rng() * 6, size);
  }
  return { map: tex(c), normalMap: tex(normalFromHeight(hc, 2.5), { srgb: false }) };
}

// ---------- Asphalt shingles ----------
export function shingleTexture(size = 512, seed = 51) {
  const rng = makeRng(seed), noise = makeNoise2D(seed);
  const c = canvas(size), ctx = c.getContext('2d');
  const hc = canvas(size), hctx = hc.getContext('2d');
  ctx.fillStyle = '#bdb7ae'; ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#808080'; hctx.fillRect(0, 0, size, size);
  // 3-tab asphalt: 12 horizontal courses, 5 tabs each (tab/exposure = 12/5 = 2.4).
  // Texture v runs up the slope, u along the eave. Canvas y runs downward, flipY puts
  // canvas bottom at v=0, so the butt edge of a course is its low-v (down-slope) edge.
  const rows = 12, rh = size / rows, cols = 5, cw = size / cols;
  const slot = Math.max(2, size / 170);
  for (let r = 0; r < rows; r++) {
    // r = 0 is the bottom row of the canvas = lowest course
    const yTop = size - (r + 1) * rh, yBot = size - r * rh;
    const off = (r % 2) * cw * 0.5;
    for (let k = -1; k <= cols; k++) {
      const x0 = k * cw + off;
      const t = rng();
      const v = 165 + t * 55;
      ctx.fillStyle = 'rgb(' + (v | 0) + ',' + ((v * 0.97) | 0) + ',' + ((v * 0.93) | 0) + ')';
      ctx.fillRect(x0, yTop, cw, rh);
      // granule variation
      ctx.fillStyle = 'rgba(255,255,255,' + (0.02 + rng() * 0.05) + ')';
      ctx.fillRect(x0, yTop, cw, rh * 0.35);
      // vertical slot between tabs, running up-slope
      ctx.fillStyle = 'rgba(12,10,9,0.8)';
      ctx.fillRect(x0 - slot / 2, yTop, slot, rh);
      hctx.fillStyle = 'rgb(185,185,185)';
      hctx.fillRect(x0, yTop, cw, rh);
      hctx.fillStyle = 'rgb(60,60,60)';
      hctx.fillRect(x0 - slot / 2, yTop, slot, rh);
    }
    // butt edge / shadow line on the down-slope side of the course
    const sh = Math.max(2, rh * 0.16);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, yBot - sh, size, sh);
    hctx.fillStyle = 'rgb(235,235,235)';
    hctx.fillRect(0, yBot - sh * 0.5, size, sh * 0.5);
    hctx.fillStyle = 'rgb(25,25,25)';
    hctx.fillRect(0, yBot - sh, size, sh * 0.5);
  }
  const img = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const g = fbm(noise, x / size * 40, y / size * 40, 2) * 22;
    const i = (y * size + x) * 4;
    img.data[i] = clamp255(img.data[i] + g); img.data[i + 1] = clamp255(img.data[i + 1] + g); img.data[i + 2] = clamp255(img.data[i + 2] + g);
  }
  ctx.putImageData(img, 0, 0);
  return { map: tex(c), normalMap: tex(normalFromHeight(hc, 2.0), { srgb: false }) };
}

// ---------- Rubble stone / concrete block foundation ----------
export function foundationTexture(size = 256, seed = 61) {
  const rng = makeRng(seed), noise = makeNoise2D(seed);
  const c = canvas(size), ctx = c.getContext('2d');
  ctx.fillStyle = '#6e675d'; ctx.fillRect(0, 0, size, size);
  const rows = 5, rh = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rng() * 30;
    while (x < size) {
      const w = 30 + rng() * 40, v = 120 + rng() * 60;
      ctx.fillStyle = `rgb(${v | 0},${(v * 0.95) | 0},${(v * 0.86) | 0})`;
      ctx.fillRect(x + 2, r * rh + 2, w - 4, rh - 4);
      x += w;
    }
  }
  const img = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const g = fbm(noise, x / size * 30, y / size * 30, 3) * 30;
    const i = (y * size + x) * 4;
    img.data[i] = clamp255(img.data[i] + g); img.data[i + 1] = clamp255(img.data[i + 1] + g); img.data[i + 2] = clamp255(img.data[i + 2] + g);
  }
  ctx.putImageData(img, 0, 0);
  return tex(c);
}

// ---------- Tree leaf canopy with alpha holes ----------
export function leafTexture(size = 256, seed = 71, tint = [150, 120, 50]) {
  const rng = makeRng(seed), noise = makeNoise2D(seed);
  const c = canvas(size), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  for (let k = 0; k < 900; k++) {
    const a = rng() * 6.28, rr = Math.pow(rng(), 0.6) * size * 0.47;
    const x = size / 2 + Math.cos(a) * rr, y = size / 2 + Math.sin(a) * rr * 0.95;
    const shade = 0.65 + rng() * 0.55 + (y / size - 0.5) * -0.25;
    ctx.fillStyle = `rgba(${(tint[0] * shade) | 0},${(tint[1] * shade) | 0},${(tint[2] * shade) | 0},${0.85 + rng() * 0.15})`;
    ctx.beginPath(); ctx.ellipse(x, y, 4 + rng() * 6, 2.5 + rng() * 4, rng() * 3.14, 0, 6.29); ctx.fill();
  }
  const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---------- Bark ----------
export function barkTexture(size = 128, seed = 81) {
  const noise = makeNoise2D(seed);
  const c = canvas(size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const g = noise(x / size * 18, y / size * 2.5) * 0.7 + noise(x / size * 40, y / size * 6) * 0.3;
    const v = 80 + g * 45;
    const i = (y * size + x) * 4;
    img.data[i] = clamp255(v * 1.05); img.data[i + 1] = clamp255(v * 0.92); img.data[i + 2] = clamp255(v * 0.78); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return tex(c);
}

// ---------- Sky dome gradient, late-afternoon ----------
export function skyTexture() {
  const c = canvas(1024, 512), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.0, '#1d3f78');
  g.addColorStop(0.30, '#3d6aa6');
  g.addColorStop(0.46, '#8aa4c4');
  g.addColorStop(0.50, '#e6c39a');
  g.addColorStop(0.56, '#b9a58f');
  g.addColorStop(1.0, '#6f6a66');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

// Soft round sprite for dust / contact shadows
export function radialSprite(inner = 'rgba(0,0,0,0.55)', outer = 'rgba(0,0,0,0)') {
  const c = canvas(128), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// made-up licence plate: plain cream with a coloured band, no real jurisdiction or number
export function plateTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 120;
  const g = c.getContext('2d');
  g.fillStyle = '#ece7da'; g.fillRect(0, 0, 256, 120);
  g.fillStyle = '#2d4a6b'; g.fillRect(0, 0, 256, 26);
  g.fillStyle = '#d9a441'; g.fillRect(96, 8, 64, 10);
  g.fillStyle = '#243447'; g.font = 'bold 58px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('NDR 07', 128, 74);
  g.strokeStyle = '#243447'; g.lineWidth = 4; g.strokeRect(4, 4, 248, 112);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
