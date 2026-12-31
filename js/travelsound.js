// Offline synthesis of the take-off / landing "wheeze": a physical-ish model of
// a metal key dragged along the wound bass strings of a piano. Stick-slip
// friction excites a bank of inharmonic string resonators whose tuning is bent
// up and down each "breath", with a groaning tonal layer and an airy sweep on
// top. Pure function: returns raw stereo samples, so it also runs in Node for tests.

// layer balance (after each layer's own normalisation)
const MIX = { str: 60, groan: 0.26, air: 0.5 };

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Breath shape: fast-ish rise, slower fall, with a little hesitation at the top.
function breath(p) {
  const rise = 0.42;
  if (p < rise) { const x = p / rise; return Math.pow(Math.sin((x * Math.PI) / 2), 1.6); }
  const x = (p - rise) / (1 - rise);
  return Math.pow(Math.cos((x * Math.PI) / 2), 1.25) * (1 - 0.08 * Math.sin(x * Math.PI));
}

/**
 * @param {'demat'|'mat'} kind
 * @param {number} duration seconds
 * @param {number} sampleRate
 * @param {number} channel 0/1: renders a slightly different take per side
 */
export function renderTravel(kind, duration, sampleRate, channel = 0) {
  const N = Math.floor((duration + (kind === 'mat' ? 1.6 : 0.6)) * sampleRate);
  const out = new Float32Array(N);
  const R = rng(1234 + channel * 7919 + (kind === 'mat' ? 31 : 0));
  const dt = 1 / sampleRate;

  // breath timeline (cycle lengths wobble a little, like a hand-made tape loop)
  const cycles = [];
  let tc = kind === 'demat' ? 0.0 : 0.15;
  while (tc < duration) {
    const len = 1.38 + (R() - 0.5) * 0.12;
    cycles.push({ start: tc, len });
    tc += len;
  }
  const nC = cycles.length;
  // per-cycle loudness: take-off fades away, landing builds up
  const level = (i) => {
    const x = nC > 1 ? i / (nC - 1) : 1;
    return kind === 'demat' ? Math.pow(1 - x, 1.6) * 0.92 + 0.04 : 0.1 + Math.pow(x, 1.3) * 0.9;
  };

  // string bank: four low wound strings, 9 slightly inharmonic partials each
  const strings = [73.4, 82.4, 98.0, 110.0];
  const B = 0.00035;
  const fq = [], gn = [], rr = [];
  for (const f0 of strings) {
    for (let k = 1; k <= 9; k++) {
      const f = k * f0 * Math.sqrt(1 + B * k * k) * (1 + (R() - 0.5) * 0.004);
      const t60 = 0.75 / Math.pow(k, 0.4);
      const r = Math.pow(10, -3 / (t60 * sampleRate));
      fq.push(f); rr.push(r);
      // normalise each mode's resonant peak so partial balance is set by 1/sqrt(k)
      gn.push(((1 - r) * 2 * Math.sin((2 * Math.PI * f) / sampleRate)) / Math.sqrt(k));
    }
  }
  const M = fq.length;
  const F = Float64Array.from(fq), G = Float64Array.from(gn), RR = Float64Array.from(rr);
  const R2 = RR.map((r) => r * r), C = new Float64Array(M), Y1 = new Float64Array(M), Y2 = new Float64Array(M);
  const noise = new Float32Array(N);
  for (let n = 0; n < N; n++) noise[n] = R() * 2 - 1;

  // state
  let ph = 0, sawPh = 0, burst = 0, burstAmp = 0, hiss = 0;
  let gLow = 0, gBand = 0, aLow = 0, aBand = 0;
  let ci = 0;
  const BLOCK = 64;
  let s = 0, g = 1, lvl = 0, fG = 0, fA = 0;
  const parts = [0, 0, 0];
  for (let n = 0; n < N; n++) {
    const t = n * dt;
    while (ci < nC - 1 && t >= cycles[ci + 1].start) ci++;
    const cy = cycles[ci];
    const inC = t >= cy.start && t < cy.start + cy.len;
    if ((n & (BLOCK - 1)) === 0) {
      s = inC ? breath((t - cy.start) / cy.len) : 0;
      lvl = level(ci);
      // pitch bend follows the breath: the drag speeds up then slows
      g = 1 + 0.62 * s + 0.03 * Math.sin(t * 5.3 + channel);
      const w0 = (2 * Math.PI * g) / sampleRate;
      for (let m = 0; m < M; m++) C[m] = 2 * RR[m] * Math.cos(F[m] * w0);
      fG = 2 * Math.sin((Math.PI * (240 + 900 * s)) / sampleRate);
      fA = 2 * Math.sin((Math.PI * (320 + 1500 * s * s)) / sampleRate);
    }
    const amp = s * lvl;
    const nz = noise[n];

    // --- stick-slip friction: impulse train whose rate follows drag speed
    ph += (28 + 150 * s) * dt * (0.85 + (nz + 1) * 0.15);
    if (ph >= 1) { ph -= 1; burst = 86; burstAmp = (0.6 + R() * 0.8) * amp; }
    let exc = 0;
    if (burst > 0) { exc = nz * burstAmp; burst--; }
    hiss = hiss * 0.6 + noise[(n * 7) % N] * 0.4;
    exc += hiss * amp * 0.12;

    // --- resonate the strings
    let str = 0;
    for (let m = 0; m < M; m++) {
      const y = C[m] * Y1[m] - R2[m] * Y2[m] + exc * G[m];
      Y2[m] = Y1[m]; Y1[m] = y;
      str += y;
    }

    // --- groaning tonal layer: saw through a resonant state-variable low-pass
    sawPh += 58 * Math.pow(g, 1.25) * dt; if (sawPh >= 1) sawPh -= 1;
    const saw = sawPh * 2 - 1;
    gLow += fG * gBand;
    const gHigh = saw - gLow - 0.3 * gBand;
    gBand += fG * gHigh;
    const groan = gLow * amp;

    // --- airy sweep: band-passed noise riding the breath
    aLow += fA * aBand;
    const aHigh = nz - aLow - 0.7 * aBand;
    aBand += fA * aHigh;
    const air = aBand * amp;

    parts[0] += str * str; parts[1] += groan * groan; parts[2] += air * air;
    out[n] = str * MIX.str + groan * MIX.groan + air * MIX.air;
  }
  if (typeof process !== 'undefined' && process.env && process.env.TRAVEL_DEBUG) console.log('rms str/groan/air', parts.map((v) => Math.sqrt(v / N).toFixed(4)).join(' '));

  // landing: a heavy settling thump at the end
  if (kind === 'mat') {
    const t0 = Math.floor(duration * sampleRate);
    for (let i = 0; i < sampleRate * 1.4 && t0 + i < N; i++) {
      const t = i / sampleRate;
      const e = Math.exp(-t * 4.5);
      out[t0 + i] += (Math.sin(2 * Math.PI * (48 - 10 * t) * t) * 0.9 + (R() * 2 - 1) * Math.exp(-t * 30) * 0.4) * e;
    }
  }

  // gentle saturation, fade in/out edges, normalise
  // high-pass at ~60 Hz (keeps the landing thump's body, drops constant rumble)
  let hpX = 0, hpY = 0; const a = Math.exp(-2 * Math.PI * 80 / sampleRate);
  for (let n = 0; n < N; n++) { const x = out[n]; hpY = a * (hpY + x - hpX); hpX = x; out[n] = hpY; }
  let pre = 0; for (let n = 0; n < N; n++) pre = Math.max(pre, Math.abs(out[n]));
  let peak = 0;
  for (let n = 0; n < N; n++) { const v = Math.tanh((out[n] / (pre || 1)) * 1.2); out[n] = v; peak = Math.max(peak, Math.abs(v)); }
  const fadeIn = Math.floor(sampleRate * 0.05), fadeOut = Math.floor(sampleRate * 0.4);
  const norm = peak > 0 ? 0.92 / peak : 1;
  for (let n = 0; n < N; n++) {
    let e = norm;
    if (n < fadeIn) e *= n / fadeIn;
    if (n > N - fadeOut) e *= (N - n) / fadeOut;
    out[n] *= e;
  }
  return out;
}
