// Procedural PBR texture generation. Everything is drawn into canvases at runtime,
// height fields are converted to tangent-space normal maps with a Sobel filter.
import * as THREE from 'three';
import { makeNoise2D, mulberry32 } from './util.js';

const maxAniso = { value: 8 };
export function setMaxAnisotropy(v) { maxAniso.value = v; }

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function toTexture(c, { srgb = false, repeat = [1, 1], wrap = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = maxAniso.value;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// Height field helper backed by Float32Array.
class Height {
  constructor(w, h, fill = 0.5) { this.w = w; this.h = h; this.d = new Float32Array(w * h).fill(fill); }
  get(x, y) { x = ((x % this.w) + this.w) % this.w; y = ((y % this.h) + this.h) % this.h; return this.d[y * this.w + x]; }
  set(x, y, v) { this.d[y * this.w + x] = v; }
  // Draw from a 2D canvas (red channel) into the height field.
  fromCanvas(c) {
    const img = c.getContext('2d').getImageData(0, 0, this.w, this.h).data;
    for (let i = 0; i < this.w * this.h; i++) this.d[i] = img[i * 4] / 255;
    return this;
  }
  toNormalCanvas(strength = 2) {
    const c = canvas(this.w, this.h);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(this.w, this.h);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const tl = this.get(x - 1, y - 1), t = this.get(x, y - 1), tr = this.get(x + 1, y - 1);
        const l = this.get(x - 1, y), r = this.get(x + 1, y);
        const bl = this.get(x - 1, y + 1), b = this.get(x, y + 1), br = this.get(x + 1, y + 1);
        const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
        const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
        let nx = -dx * strength, ny = dy * strength, nz = 1;
        const len = Math.hypot(nx, ny, nz);
        nx /= len; ny /= len; nz /= len;
        const i = (y * this.w + x) * 4;
        img.data[i] = (nx * 0.5 + 0.5) * 255;
        img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
        img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }
}

function grainCanvas(w, h, seed, base, amp, scale = 8, octaves = 5, streak = 1) {
  const n = makeNoise2D(seed);
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const period = scale;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = n.fbm((x / w) * scale, (y / h) * scale * streak, octaves, period);
      const g = Math.max(0, Math.min(255, (base + (v - 0.5) * amp) * 255));
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Fine grain roughness map, used on most metals to break up reflections.
export function makeGrainRoughness(seed = 7, base = 0.4, amp = 0.35) {
  const c = grainCanvas(256, 256, seed, base, amp, 16, 5);
  // add a handful of scratches
  const ctx = c.getContext('2d');
  const rnd = mulberry32(seed * 3);
  ctx.globalAlpha = 0.25;
  for (let i = 0; i < 60; i++) {
    ctx.strokeStyle = rnd() > 0.5 ? '#222' : '#ccc';
    ctx.lineWidth = rnd() * 0.8 + 0.2;
    ctx.beginPath();
    const x = rnd() * 256, y = rnd() * 256, a = rnd() * Math.PI, l = 10 + rnd() * 60;
    ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  return toTexture(c);
}

// Brushed metal: streaky roughness along one axis.
export function makeBrushed(seed = 3) {
  const w = 512, h = 512;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#6a6a6a'; ctx.fillRect(0, 0, w, h);
  const rnd = mulberry32(seed);
  for (let i = 0; i < 2500; i++) {
    const y = rnd() * h;
    const g = 70 + rnd() * 90;
    ctx.strokeStyle = `rgba(${g},${g},${g},${0.08 + rnd() * 0.15})`;
    ctx.lineWidth = rnd() * 1.4 + 0.3;
    ctx.beginPath();
    const x = rnd() * w;
    ctx.moveTo(x - 200, y); ctx.lineTo(x + 200 + rnd() * 300, y + (rnd() - 0.5) * 2);
    ctx.stroke();
  }
  return toTexture(c);
}

// Knurled grip normal map (vertical ridges + cross hatch), tile around cylinders.
export function makeKnurl() {
  const w = 256, h = 64;
  const hf = new Height(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = Math.abs(((x + y) % 16) - 8) / 8;
    const b = Math.abs(((x - y + 1024) % 16) - 8) / 8;
    hf.set(x, y, Math.min(a, b));
  }
  return toTexture(hf.toNormalCanvas(1.6));
}

// Console panel surface: dark bronze sheet with engraved circular glyph work,
// riveted border and wear. Returns {map, normalMap, roughnessMap}.
export function makeConsolePanel(seed = 11, tint = [86, 62, 40]) {
  const S = 1024;
  const rnd = mulberry32(seed);
  const noise = makeNoise2D(seed);
  // height
  const hc = canvas(S, S); const h = hc.getContext('2d');
  h.fillStyle = 'rgb(160,160,160)'; h.fillRect(0, 0, S, S);
  // engraved concentric glyphs
  h.lineCap = 'round';
  for (let g = 0; g < 26; g++) {
    const cx = rnd() * S, cy = rnd() * S, r = 18 + rnd() * 90;
    h.strokeStyle = 'rgb(90,90,90)';
    h.lineWidth = 2 + rnd() * 3;
    h.beginPath(); h.arc(cx, cy, r, 0, Math.PI * 2); h.stroke();
    if (rnd() > 0.3) { h.beginPath(); h.arc(cx, cy, r * (0.45 + rnd() * 0.3), rnd() * 6, rnd() * 6 + 3); h.stroke(); }
    const dots = Math.floor(rnd() * 4);
    for (let d = 0; d < dots; d++) {
      const a = rnd() * Math.PI * 2;
      h.fillStyle = 'rgb(80,80,80)';
      h.beginPath(); h.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4 + rnd() * 8, 0, Math.PI * 2); h.fill();
    }
    if (rnd() > 0.5) {
      const a = rnd() * Math.PI * 2;
      h.beginPath(); h.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      h.lineTo(cx + Math.cos(a) * (r + 40 + rnd() * 80), cy + Math.sin(a) * (r + 40 + rnd() * 80)); h.stroke();
    }
  }
  // panel seams in a grid
  h.strokeStyle = 'rgb(60,60,60)'; h.lineWidth = 3;
  for (let i = 1; i < 4; i++) {
    h.beginPath(); h.moveTo(0, (i * S) / 4); h.lineTo(S, (i * S) / 4); h.stroke();
  }
  // rivets along seams
  for (let i = 0; i <= 4; i++) {
    for (let x = 12; x < S; x += 42) {
      const y = (i * S) / 4 + (i === 0 ? 14 : i === 4 ? -14 : 12);
      const grad = h.createRadialGradient(x - 1, y - 1, 0, x, y, 7);
      grad.addColorStop(0, 'rgb(255,255,255)'); grad.addColorStop(1, 'rgb(160,160,160)');
      h.fillStyle = grad; h.beginPath(); h.arc(x, y, 6, 0, Math.PI * 2); h.fill();
    }
  }
  const hf = new Height(S, S).fromCanvas(hc);
  // subtle hammered noise
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    hf.d[y * S + x] += (noise.fbm(x / 64, y / 64, 3) - 0.5) * 0.06;
  }
  const normalMap = toTexture(hf.toNormalCanvas(2.4));

  // albedo
  const cc = canvas(S, S); const c = cc.getContext('2d');
  const img = c.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const n = noise.fbm(x / 180, y / 180, 5);
    const n2 = noise.fbm(x / 20 + 100, y / 20, 2);
    const engraved = hf.d[i] < 0.5 ? 0.55 : 1;
    const patina = Math.max(0, n - 0.55) * 2.2; // greenish patina in patches
    const k = (0.75 + n * 0.5 + (n2 - 0.5) * 0.15) * engraved;
    img.data[i * 4] = Math.min(255, tint[0] * k * (1 - patina * 0.4));
    img.data[i * 4 + 1] = Math.min(255, tint[1] * k * (1 + patina * 0.3));
    img.data[i * 4 + 2] = Math.min(255, tint[2] * k * (1 + patina * 0.25));
    img.data[i * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  const map = toTexture(cc, { srgb: true });

  // roughness: engraving is rougher, polished worn areas smoother
  const rc = canvas(S, S); const r = rc.getContext('2d');
  const rimg = r.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const n = noise.fbm(x / 90 + 50, y / 90, 4);
    let v = 0.32 + n * 0.3;
    if (hf.d[i] < 0.5) v += 0.25;
    v = Math.min(1, v) * 255;
    rimg.data[i * 4] = rimg.data[i * 4 + 1] = rimg.data[i * 4 + 2] = v; rimg.data[i * 4 + 3] = 255;
  }
  r.putImageData(rimg, 0, 0);
  const roughnessMap = toTexture(rc);
  return { map, normalMap, roughnessMap };
}

// Wall tile with one backlit roundel. Tileable. Returns maps + emissive.
export function makeRoundelTile(seed = 5) {
  const S = 512;
  const noise = makeNoise2D(seed);
  const hf = new Height(S, S, 0.6);
  const cx = S / 2, cy = S / 2;
  const R = S * 0.38;
  const albedo = new Uint8ClampedArray(S * S * 4);
  const rough = new Uint8ClampedArray(S * S * 4);
  const emis = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const dx = x - cx, dy = y - cy;
    const d = Math.hypot(dx, dy);
    let ht = 0.6;
    // panel bevel at tile edge
    const edge = Math.min(x, y, S - 1 - x, S - 1 - y);
    if (edge < 4) ht = 0.25; else if (edge < 14) ht = 0.25 + ((edge - 4) / 10) * 0.35;
    // roundel: raised lip, then bowl
    let inBowl = 0;
    if (d < R + 14 && d >= R) ht = 0.6 + Math.sin(((d - R) / 14) * Math.PI) * 0.18;
    if (d < R) {
      const t = d / R;
      ht = 0.15 + Math.pow(t, 3) * 0.45; // bowl curving up to lip
      inBowl = 1;
    }
    const grain = noise.fbm(x / 40, y / 40, 4, S / 40);
    ht += (grain - 0.5) * 0.03;
    hf.d[i] = ht;
    // albedo: warm ivory composite panels, bowl slightly lighter (lit diffuser)
    let base = 0.72 + (grain - 0.5) * 0.12;
    if (edge < 6) base *= 0.35;
    let rr = 150, gg = 140, bb = 126;
    if (inBowl) { rr = 236; gg = 214; bb = 176; base = 0.85 + (grain - 0.5) * 0.06; }
    albedo[i * 4] = rr * base; albedo[i * 4 + 1] = gg * base; albedo[i * 4 + 2] = bb * base; albedo[i * 4 + 3] = 255;
    const rv = inBowl ? 0.25 : 0.55 + (grain - 0.5) * 0.25;
    rough[i * 4] = rough[i * 4 + 1] = rough[i * 4 + 2] = rv * 255; rough[i * 4 + 3] = 255;
    // emissive glow concentrated toward centre of bowl
    let e = 0;
    if (inBowl) { const t = d / R; e = 0.35 + 0.45 * Math.pow(1 - t, 1.5) + 0.35 * Math.exp(-Math.pow((t - 0.82) / 0.08, 2)); e *= 0.9 + (grain - 0.5) * 0.25; }
    emis[i * 4] = 255 * e; emis[i * 4 + 1] = 190 * e; emis[i * 4 + 2] = 110 * e; emis[i * 4 + 3] = 255;
  }
  const put = (arr) => { const c = canvas(S, S); const ctx = c.getContext('2d'); const img = ctx.createImageData(S, S); img.data.set(arr); ctx.putImageData(img, 0, 0); return c; };
  return {
    map: toTexture(put(albedo), { srgb: true }),
    roughnessMap: toTexture(put(rough)),
    emissiveMap: toTexture(put(emis), { srgb: true }),
    normalMap: toTexture(hf.toNormalCanvas(3.2)),
  };
}

// Industrial diamond tread floor plate.
export function makeFloorPlate(seed = 9) {
  const S = 512;
  const noise = makeNoise2D(seed);
  const hf = new Height(S, S, 0.4);
  const albedo = new Uint8ClampedArray(S * S * 4);
  const rough = new Uint8ClampedArray(S * S * 4);
  const cell = 32;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    // alternating diagonal bars
    const cxI = Math.floor(x / cell), cyI = Math.floor(y / cell);
    const lx = (x % cell) - cell / 2, ly = (y % cell) - cell / 2;
    const flip = (cxI + cyI) % 2 === 0;
    const ax = flip ? (lx + ly) / Math.SQRT2 : (lx - ly) / Math.SQRT2;
    const ay = flip ? (lx - ly) / Math.SQRT2 : (lx + ly) / Math.SQRT2;
    const bar = Math.max(0, 1 - Math.pow(ax / 12, 2) - Math.pow(ay / 2.6, 2));
    let ht = 0.4 + Math.sqrt(bar) * 0.35;
    const edge = Math.min(x, y, S - 1 - x, S - 1 - y);
    if (edge < 3) ht = 0.1;
    const grain = noise.fbm(x / 50, y / 50, 5, S / 50);
    const dirt = noise.fbm(x / 120 + 7, y / 120, 4, S / 120);
    hf.d[i] = ht + (grain - 0.5) * 0.04;
    let k = 0.42 + (grain - 0.5) * 0.15 - Math.max(0, dirt - 0.5) * 0.4;
    if (bar > 0) k += 0.12 * bar; // worn polished tops
    if (edge < 3) k *= 0.3;
    albedo[i * 4] = 120 * k + 8; albedo[i * 4 + 1] = 118 * k + 8; albedo[i * 4 + 2] = 115 * k + 10; albedo[i * 4 + 3] = 255;
    const r = bar > 0 ? 0.3 : 0.65 + (dirt - 0.5) * 0.3;
    rough[i * 4] = rough[i * 4 + 1] = rough[i * 4 + 2] = Math.min(1, r) * 255; rough[i * 4 + 3] = 255;
  }
  const put = (arr) => { const c = canvas(S, S); const ctx = c.getContext('2d'); const img = ctx.createImageData(S, S); img.data.set(arr); ctx.putImageData(img, 0, 0); return c; };
  return {
    map: toTexture(put(albedo), { srgb: true }),
    roughnessMap: toTexture(put(rough)),
    normalMap: toTexture(hf.toNormalCanvas(2.5)),
  };
}

// Open-mesh grating: alpha map + normal.
export function makeGrating() {
  const S = 256;
  const hf = new Height(S, S, 0);
  const alpha = new Uint8ClampedArray(S * S * 4);
  const cell = 32, bar = 6;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const bx = Math.abs((x % cell) - cell / 2), by = Math.abs((y % cell) - cell / 2);
    const onX = bx > cell / 2 - bar / 2, onY = by > cell / 2 - bar / 2;
    const solid = onX || onY;
    let ht = 0;
    if (onX) ht = Math.max(ht, Math.cos(((cell / 2 - bx) / (bar / 2)) * Math.PI / 2));
    if (onY) ht = Math.max(ht, Math.cos(((cell / 2 - by) / (bar / 2)) * Math.PI / 2) * 0.8);
    hf.d[i] = ht;
    const a = solid ? 255 : 0;
    alpha[i * 4] = alpha[i * 4 + 1] = alpha[i * 4 + 2] = a; alpha[i * 4 + 3] = 255;
  }
  const c = canvas(S, S); const ctx = c.getContext('2d'); const img = ctx.createImageData(S, S); img.data.set(alpha); ctx.putImageData(img, 0, 0);
  return { alphaMap: toTexture(c), normalMap: toTexture(hf.toNormalCanvas(3)) };
}

// Painted timber for the doors: deep blue paint over vertical grain with chips.
export function makePaintedWood(seed = 21) {
  const W = 512, H = 1024;
  const noise = makeNoise2D(seed);
  const hf = new Height(W, H, 0.5);
  const albedo = new Uint8ClampedArray(W * H * 4);
  const rough = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const grain = noise.fbm(x / 6, y / 160, 4);
    const ring = Math.sin(x / 7 + noise.fbm(x / 60, y / 90, 3) * 12) * 0.5 + 0.5;
    const chip = noise.fbm(x / 30 + 40, y / 30, 4) > 0.71;
    hf.d[i] = 0.5 + (grain - 0.5) * 0.15 + ring * 0.03 - (chip ? 0.08 : 0);
    let r = 18, g = 38, b = 78;
    const k = 0.85 + (grain - 0.5) * 0.35;
    if (chip) { r = 92; g = 64; b = 40; }
    albedo[i * 4] = r * k; albedo[i * 4 + 1] = g * k; albedo[i * 4 + 2] = b * k; albedo[i * 4 + 3] = 255;
    const rv = chip ? 0.85 : 0.45 + (grain - 0.5) * 0.2;
    rough[i * 4] = rough[i * 4 + 1] = rough[i * 4 + 2] = rv * 255; rough[i * 4 + 3] = 255;
  }
  const put = (arr) => { const c = canvas(W, H); const ctx = c.getContext('2d'); const img = ctx.createImageData(W, H); img.data.set(arr); ctx.putImageData(img, 0, 0); return c; };
  return {
    map: toTexture(put(albedo), { srgb: true }),
    roughnessMap: toTexture(put(rough)),
    normalMap: toTexture(hf.toNormalCanvas(1.5)),
  };
}

// Ceiling: dark hexagonal acoustic cells.
export function makeHexCeiling(seed = 31) {
  const W = 512, H = 512;
  const noise = makeNoise2D(seed);
  const hf = new Height(W, H, 0.5);
  const albedo = new Uint8ClampedArray(W * H * 4);
  const size = 32; // hex radius in px
  const hx = size * Math.sqrt(3), hy = size * 1.5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    // nearest hex centre (pointy-top) via axial rounding
    const q = ((Math.sqrt(3) / 3) * x - (1 / 3) * y) / size;
    const r = ((2 / 3) * y) / size;
    let rx = Math.round(q), rz = Math.round(r), ry = Math.round(-q - r);
    const dx = Math.abs(rx - q), dz = Math.abs(rz - r), dy = Math.abs(ry + q + r);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy <= dz) rz = -rx - ry;
    const cx = size * Math.sqrt(3) * (rx + rz / 2), cy = size * 1.5 * rz;
    const d = Math.hypot(x - cx, y - cy) / size;
    const ht = d > 0.82 ? 0.75 : 0.35 + d * 0.3;
    const grain = noise.fbm(x / 30, y / 30, 3, W / 30);
    hf.d[i] = ht + (grain - 0.5) * 0.04;
    const k = (d > 0.82 ? 0.5 : 0.26) + (grain - 0.5) * 0.08;
    albedo[i * 4] = 140 * k; albedo[i * 4 + 1] = 120 * k; albedo[i * 4 + 2] = 100 * k; albedo[i * 4 + 3] = 255;
  }
  void hx; void hy;
  const c = canvas(W, H); const ctx = c.getContext('2d'); const img = ctx.createImageData(W, H); img.data.set(albedo); ctx.putImageData(img, 0, 0);
  return { map: toTexture(c, { srgb: true }), normalMap: toTexture(hf.toNormalCanvas(2.5)) };
}

// Gauge face (analog meter) drawn to canvas.
export function makeGaugeFace(label, { min = 0, max = 100, major = 5, color = '#f0e6cf', redFrom = null, green = null, unit = '' } = {}) {
  const S = 256;
  const c = canvas(S, S); const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
  g.addColorStop(0, color); g.addColorStop(1, '#a89a7c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2 + 18, R = S * 0.38;
  const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2;
  if (green) {
    ctx.strokeStyle = '#2f8a3a'; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.arc(cx, cy, R - 6, a0 + (a1 - a0) * ((green[0] - min) / (max - min)), a0 + (a1 - a0) * ((green[1] - min) / (max - min))); ctx.stroke();
  }
  if (redFrom !== null) {
    ctx.strokeStyle = '#b3261e'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(cx, cy, R - 6, a0 + (a1 - a0) * ((redFrom - min) / (max - min)), a1); ctx.stroke();
  }
  ctx.strokeStyle = '#1b1712'; ctx.fillStyle = '#1b1712';
  const steps = major * 5;
  for (let s = 0; s <= steps; s++) {
    const a = a0 + (a1 - a0) * (s / steps);
    const big = s % 5 === 0;
    ctx.lineWidth = big ? 3 : 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (R - (big ? 18 : 10)), cy + Math.sin(a) * (R - (big ? 18 : 10)));
    ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.stroke();
    if (big) {
      ctx.font = 'bold 17px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const v = Math.round(min + (max - min) * (s / steps));
      ctx.fillText(String(v), cx + Math.cos(a) * (R - 34), cy + Math.sin(a) * (R - 34));
    }
  }
  ctx.font = 'bold 20px Georgia, serif'; ctx.textAlign = 'center';
  ctx.fillText(label, cx, cy + 46);
  if (unit) { ctx.font = 'italic 14px Georgia, serif'; ctx.fillText(unit, cx, cy + 66); }
  const t = toTexture(c, { srgb: true, wrap: false });
  t.userData = { a0, a1, min, max };
  return t;
}

// Text label plate (engraved brass) for controls.
export function makeLabelTexture(text, { w = 256, h = 48, bg = '#2a2117', fg = '#e7c98a', font = 'bold 26px Georgia, serif' } = {}) {
  const c = canvas(w, h); const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg; ctx.globalAlpha = 0.6; ctx.lineWidth = 2; ctx.strokeRect(3, 3, w - 6, h - 6); ctx.globalAlpha = 1;
  ctx.fillStyle = fg; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 1);
  return toTexture(c, { srgb: true, wrap: false });
}

export { toTexture, canvas as makeCanvas };

// Shared atlas for engraved brass label plates so they can all be batched
// into one draw call.
export class LabelAtlas {
  constructor(size = 2048, slotW = 256, slotH = 48) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d');
    this.size = size; this.slotW = slotW; this.slotH = slotH;
    this.cols = Math.floor(size / slotW); this.n = 0;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = maxAniso.value;
    this.material = new THREE.MeshStandardMaterial({ map: this.texture, metalness: 0.6, roughness: 0.42 });
  }
  // Draws a plate and returns a PlaneGeometry whose UVs point at it.
  plate(text, width, height, { font = 'bold 24px Georgia, serif', wide = false } = {}) {
    const span = wide ? 2 : 1;
    if ((this.n % this.cols) + span > this.cols) this.n += this.cols - (this.n % this.cols);
    const col = this.n % this.cols, row = Math.floor(this.n / this.cols);
    this.n += span;
    const w = this.slotW * span, h = this.slotH;
    const x = col * this.slotW, y = row * this.slotH;
    const g = this.ctx;
    g.fillStyle = '#2a2117'; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(231,201,138,0.6)'; g.lineWidth = 2; g.strokeRect(x + 3, y + 3, w - 6, h - 6);
    g.fillStyle = '#e7c98a'; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, x + w / 2, y + h / 2 + 1, w - 14);
    const geo = new THREE.PlaneGeometry(width, height);
    const uv = geo.attributes.uv;
    const S = this.size;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      uv.setXY(i, (x + u * w) / S, 1 - (y + (1 - v) * h) / S);
    }
    this.texture.needsUpdate = true;
    return geo;
  }
}
