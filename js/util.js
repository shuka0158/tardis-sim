// Small shared helpers: seeded randomness, noise, math.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// 2D value noise with smooth interpolation, tileable when period given.
export function makeNoise2D(seed = 1) {
  const rand = mulberry32(seed);
  const SIZE = 256;
  const perm = new Uint16Array(SIZE * 2);
  const vals = new Float32Array(SIZE);
  for (let i = 0; i < SIZE; i++) { perm[i] = i; vals[i] = rand(); }
  for (let i = SIZE - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < SIZE; i++) perm[i + SIZE] = perm[i];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function lattice(ix, iy, period) {
    if (period) { ix = ((ix % period) + period) % period; iy = ((iy % period) + period) % period; }
    return vals[perm[(perm[ix & 255] + iy) & 511]];
  }
  function noise(x, y, period = 0) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const u = fade(fx), v = fade(fy);
    const a = lattice(ix, iy, period), b = lattice(ix + 1, iy, period);
    const c = lattice(ix, iy + 1, period), d = lattice(ix + 1, iy + 1, period);
    return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
  }
  function fbm(x, y, octaves = 5, period = 0) {
    let sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(x * freq, y * freq, period ? period * freq : 0);
      norm += amp; amp *= 0.5; freq *= 2;
    }
    return sum / norm;
  }
  return { noise, fbm };
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));
export const wrap = (v, min, max) => { const r = max - min; return ((((v - min) % r) + r) % r) + min; };

export function formatYear(y) {
  y = Math.round(y);
  const fmt = (v) => (v >= 10000 ? v.toLocaleString('en-US') : String(v));
  if (y < 0) return `${fmt(Math.abs(y))} BC`;
  return `${fmt(y)} AD`;
}

export function pad(n, width, ch = '0') {
  const s = String(Math.abs(Math.round(n)));
  return (n < 0 ? '-' : '') + s.padStart(width, ch);
}
