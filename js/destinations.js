// Destination databank + coordinate -> environment resolution.
// Any coordinate/year produces a deterministic world; a handful of coordinates
// are known places whose appearance also depends on the year.
import { mulberry32, hashString } from './util.js';

export const EARTH = { x: 427, y: 118, z: 902 };
export const MOON = { x: 427, y: 118, z: 903 };
export const MARS = { x: 431, y: 119, z: 899 };
export const RIFT = { x: 666, y: 13, z: 77 };
export const YEAR_MIN = -99999999, YEAR_MAX = 99999999;

export const PRESETS = [
  { name: 'Earth — present day', x: 427, y: 118, z: 902, year: 2026 },
  { name: 'Earth — Roman Empire', x: 427, y: 118, z: 902, year: 79 },
  { name: 'Earth — Victorian era', x: 427, y: 118, z: 902, year: 1888 },
  { name: 'Earth — Late Cretaceous', x: 427, y: 118, z: 902, year: -66000000 },
  { name: 'Earth — year 802,701', x: 427, y: 118, z: 902, year: 802701 },
  { name: 'Earth — the red sun', x: 427, y: 118, z: 902, year: 99000000 },
  { name: 'The Moon — 1969', x: 427, y: 118, z: 903, year: 1969 },
  { name: 'Mars — colony era', x: 431, y: 119, z: 899, year: 2350 },
  { name: 'Ringed giant — high orbit', x: 449, y: 120, z: 880, year: 3100 },
  { name: 'Stellar nursery', x: 512, y: 340, z: 610, year: 50000 },
  { name: 'Temporal rift (refuel)', x: 666, y: 13, z: 77, year: 0 },
  { name: 'Glacies — ice world', x: 233, y: 780, z: 145, year: 4200 },
  { name: 'Verdance — jungle moon', x: 801, y: 222, z: 390, year: 12005 },
  { name: 'Thalassa — ocean world', x: 150, y: 505, z: 950, year: 7777 },
  { name: 'Shardfields — crystal desert', x: 902, y: 61, z: 488, year: 31337 },
  { name: 'Galactic core', x: 500, y: 500, z: 500, year: 1000000 },
  { name: 'The last star', x: 0, y: 0, z: 0, year: 99999999 },
];

const same = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;

const baseAudio = { wind: 0, gust: 0, rain: 0, city: 0, surf: 0, vortex: 0 };

function earthEra(year) {
  if (year < -60000000 && year > -70000000) {
    return {
      name: 'Earth', sub: 'Late Cretaceous', type: 'planet',
      sky: { top: 0x3f7fd0, horizon: 0xe8d9b0, sunColor: 0xfff0c8, sunDir: [0.4, 0.5, 0.75], sunSize: 0.02, stars: 0, haze: 0.5 },
      fog: { color: 0xcfd4b8, density: 0.008 },
      ground: { c1: 0x46602a, c2: 0x6b5a34, height: 9, scale: 0.012 },
      props: [{ kind: 'ferns', count: 260 }, { kind: 'trees', count: 120, style: 'palm' }, { kind: 'volcano' }],
      weather: 'none', light: 3.2, ambient: 0x7f8f6a, audio: { ...baseAudio, wind: 0.25, gust: 0.12 },
    };
  }
  if (year < -10000) {
    return {
      name: 'Earth', sub: 'Prehistoric', type: 'planet',
      sky: { top: 0x5682c4, horizon: 0xd8d8c8, sunColor: 0xfff4d8, sunDir: [-0.3, 0.45, 0.8], sunSize: 0.02, stars: 0, haze: 0.4 },
      fog: { color: 0xc4c8c0, density: 0.01 },
      ground: { c1: 0x5d6b3a, c2: 0x7e7558, height: 14, scale: 0.01 },
      props: [{ kind: 'trees', count: 160, style: 'conifer' }, { kind: 'rocks', count: 60 }],
      weather: 'none', light: 3, ambient: 0x7a8088, audio: { ...baseAudio, wind: 0.4, gust: 0.25 },
    };
  }
  if (year < 500) {
    return {
      name: 'Earth', sub: 'Roman province', type: 'planet',
      sky: { top: 0x2f6fd6, horizon: 0xf0dcb4, sunColor: 0xffefcc, sunDir: [0.5, 0.62, 0.6], sunSize: 0.02, stars: 0, haze: 0.35 },
      fog: { color: 0xe6d8b8, density: 0.006 },
      ground: { c1: 0xb49a68, c2: 0x8a7a4c, height: 6, scale: 0.008 },
      props: [{ kind: 'ruins', count: 26, intact: true }, { kind: 'trees', count: 40, style: 'cypress' }, { kind: 'volcano' }],
      weather: 'none', light: 3.6, ambient: 0x9c8e74, audio: { ...baseAudio, wind: 0.2, gust: 0.1 },
    };
  }
  if (year < 1700) {
    return {
      name: 'Earth', sub: 'Medieval countryside', type: 'planet',
      sky: { top: 0x6a8cb8, horizon: 0xd0d4d0, sunColor: 0xfff0dc, sunDir: [-0.5, 0.35, 0.7], sunSize: 0.02, stars: 0, haze: 0.5 },
      fog: { color: 0xb9c0bd, density: 0.014 },
      ground: { c1: 0x4b6a30, c2: 0x5e5a3a, height: 10, scale: 0.012 },
      props: [{ kind: 'trees', count: 200, style: 'oak' }, { kind: 'cottages', count: 12 }],
      weather: 'none', light: 2.6, ambient: 0x7a8690, audio: { ...baseAudio, wind: 0.35, gust: 0.25 },
    };
  }
  if (year < 1945) {
    return {
      name: 'Earth', sub: 'Industrial city, foggy night', type: 'planet',
      sky: { top: 0x0b0f18, horizon: 0x3a3630, sunColor: 0xe8e0c8, sunDir: [0.3, 0.25, 0.9], sunSize: 0.012, stars: 0.15, haze: 0.9, moon: true },
      fog: { color: 0x2e2c28, density: 0.045 },
      ground: { c1: 0x2a2826, c2: 0x34302a, height: 0, scale: 0.01, street: true },
      props: [{ kind: 'city', count: 90, style: 'victorian' }, { kind: 'lamps', count: 16 }],
      weather: 'rain', light: 0.35, ambient: 0x3c4250, night: true, audio: { ...baseAudio, rain: 0.35, city: 0.15, wind: 0.15 },
    };
  }
  if (year < 2100) {
    return {
      name: 'Earth', sub: 'Metropolis at night', type: 'planet',
      sky: { top: 0x070b1c, horizon: 0x40345a, sunColor: 0xdfe4ff, sunDir: [-0.2, 0.3, 0.9], sunSize: 0.012, stars: 0.25, haze: 0.6, moon: true },
      fog: { color: 0x1a1a2a, density: 0.012 },
      ground: { c1: 0x222226, c2: 0x2a2a30, height: 0, scale: 0.01, street: true },
      props: [{ kind: 'city', count: 160, style: 'modern' }, { kind: 'lamps', count: 22 }],
      weather: 'none', light: 0.4, ambient: 0x404a70, night: true, audio: { ...baseAudio, city: 0.4, wind: 0.1 },
    };
  }
  if (year < 50000) {
    return {
      name: 'Earth', sub: 'Future arcology', type: 'planet',
      sky: { top: 0x1a2a6a, horizon: 0xff9a6a, sunColor: 0xffc890, sunDir: [0.6, 0.12, 0.78], sunSize: 0.03, stars: 0.3, haze: 0.5 },
      fog: { color: 0x8a6a7a, density: 0.006 },
      ground: { c1: 0x40465a, c2: 0x6a6a7a, height: 2, scale: 0.01 },
      props: [{ kind: 'city', count: 120, style: 'future' }, { kind: 'trees', count: 50, style: 'oak' }],
      weather: 'none', light: 2, ambient: 0x8a7a9a, audio: { ...baseAudio, city: 0.25, wind: 0.15 },
    };
  }
  if (year < 10000000) {
    return {
      name: 'Earth', sub: 'Overgrown ruins of the far future', type: 'planet',
      sky: { top: 0x3c78c8, horizon: 0xe8e4c8, sunColor: 0xfff0d0, sunDir: [-0.4, 0.55, 0.7], sunSize: 0.022, stars: 0, haze: 0.4 },
      fog: { color: 0xc0d0b0, density: 0.009 },
      ground: { c1: 0x3e6a2a, c2: 0x6a7a40, height: 8, scale: 0.01 },
      props: [{ kind: 'ruins', count: 30, intact: false }, { kind: 'trees', count: 180, style: 'oak' }, { kind: 'ferns', count: 120 }],
      weather: 'fireflies', light: 3, ambient: 0x8aa08a, audio: { ...baseAudio, wind: 0.3, gust: 0.15 },
    };
  }
  return {
    name: 'Earth', sub: 'Under a swollen red sun', type: 'planet',
    sky: { top: 0x2a0a08, horizon: 0xc8401a, sunColor: 0xff5a24, sunDir: [0.45, 0.32, 0.85], sunSize: 0.2, stars: 0.4, haze: 0.5 },
    fog: { color: 0x5a2014, density: 0.01 },
    ground: { c1: 0x4a2a1c, c2: 0x2a1a14, height: 12, scale: 0.01 },
    props: [{ kind: 'rocks', count: 140 }],
    weather: 'ash', light: 2.2, ambient: 0x803020, audio: { ...baseAudio, wind: 0.5, gust: 0.4 },
  };
}

const PLANET_NAMES_A = ['Kas', 'Vel', 'Or', 'Thal', 'Zen', 'Myr', 'Quor', 'Aster', 'Hel', 'Pyx', 'Dra', 'Lun', 'Cael', 'Ix', 'Sol', 'Nyx', 'Ar', 'Tel'];
const PLANET_NAMES_B = ['ara', 'ion', 'eth', 'uvia', 'os', 'ax', 'irra', 'enne', 'uun', 'aris', 'oth', 'ix', 'ella', 'umbra', 'ia'];

function proceduralPlanet(x, y, z, year) {
  const rnd = mulberry32(hashString(`${x}|${y}|${z}`));
  const name = PLANET_NAMES_A[Math.floor(rnd() * PLANET_NAMES_A.length)] + PLANET_NAMES_B[Math.floor(rnd() * PLANET_NAMES_B.length)] + (rnd() > 0.6 ? ` ${['II', 'III', 'IV', 'Prime', 'Minor', 'VII'][Math.floor(rnd() * 6)]}` : '');
  if (rnd() < 0.18) {
    // empty space with something to look at
    const hue = rnd();
    return {
      name, sub: 'Deep space', type: 'space',
      sky: { top: 0x000000, horizon: 0x000000, sunColor: hsl(hue, 0.6, 0.8), sunDir: [rnd() - 0.5, rnd() - 0.3, 1], sunSize: 0.01 + rnd() * 0.02, stars: 1, nebula: 0.5 + rnd() * 0.5, nebulaColor: hsl(hue, 0.7, 0.45), nebulaColor2: hsl((hue + 0.3) % 1, 0.7, 0.4) },
      bodies: [{ kind: rnd() > 0.5 ? 'ringed' : 'planet', size: 40 + rnd() * 80, dir: [rnd() - 0.5, rnd() * 0.4 - 0.3, 1], color: hsl(rnd(), 0.4, 0.5), seed: Math.floor(rnd() * 1e6) }],
      props: [{ kind: 'asteroids', count: 60 }], weather: 'none', light: 2.5, ambient: 0x202838, audio: { ...baseAudio },
    };
  }
  const kinds = ['desert', 'ice', 'jungle', 'barren', 'toxic', 'ocean', 'crystal', 'volcanic'];
  const kind = kinds[Math.floor(rnd() * kinds.length)];
  const skyHue = rnd();
  const night = rnd() < 0.25;
  const base = {
    name, sub: '', type: 'planet', night,
    sky: { top: hsl(skyHue, 0.6, night ? 0.05 : 0.35), horizon: hsl((skyHue + 0.08) % 1, 0.5, night ? 0.12 : 0.7), sunColor: hsl(rnd() * 0.15, 0.5, 0.85), sunDir: [rnd() - 0.5, 0.2 + rnd() * 0.5, 0.8], sunSize: 0.01 + rnd() * 0.05, stars: night ? 1 : rnd() * 0.3, haze: rnd() * 0.6 },
    fog: { color: hsl((skyHue + 0.05) % 1, 0.3, night ? 0.06 : 0.55), density: 0.004 + rnd() * 0.02 },
    bodies: rnd() > 0.35 ? [{ kind: rnd() > 0.6 ? 'ringed' : 'planet', size: 10 + rnd() * 50, dir: [rnd() - 0.5, 0.25 + rnd() * 0.4, 1], color: hsl(rnd(), 0.4, 0.55), seed: Math.floor(rnd() * 1e6) }] : [],
    weather: 'none', light: night ? 0.5 : 2 + rnd() * 1.5, ambient: hsl(skyHue, 0.3, night ? 0.2 : 0.45),
    audio: { ...baseAudio, wind: 0.2 + rnd() * 0.4, gust: rnd() * 0.3 },
  };
  const gh = rnd();
  switch (kind) {
    case 'desert': Object.assign(base, { sub: 'Desert world', ground: { c1: hsl(0.08 + gh * 0.05, 0.5, 0.5), c2: hsl(0.06, 0.4, 0.35), height: 16, scale: 0.006, dunes: true }, props: [{ kind: 'rocks', count: 50 }], weather: rnd() > 0.5 ? 'dust' : 'none' }); break;
    case 'ice': Object.assign(base, { sub: 'Frozen world', ground: { c1: 0xdde8f4, c2: 0x9ab4d0, height: 20, scale: 0.01 }, props: [{ kind: 'icebergs', count: 40 }], weather: 'snow' }); break;
    case 'jungle': Object.assign(base, { sub: 'Jungle world', ground: { c1: hsl(0.3 + gh * 0.15, 0.6, 0.25), c2: hsl(0.25, 0.5, 0.18), height: 12, scale: 0.012 }, props: [{ kind: 'trees', count: 260, style: 'alien', hue: rnd() }, { kind: 'ferns', count: 140 }], weather: 'fireflies' }); break;
    case 'barren': Object.assign(base, { sub: 'Airless rock', ground: { c1: 0x7a7470, c2: 0x4a4644, height: 10, scale: 0.015, craters: true }, props: [{ kind: 'rocks', count: 120 }], audio: { ...baseAudio } }); base.sky.top = 0x000000; base.sky.horizon = 0x050505; base.sky.stars = 1; base.fog.density = 0.001; base.fog.color = 0x000000; break;
    case 'toxic': Object.assign(base, { sub: 'Toxic swamp world', ground: { c1: 0x4a5a14, c2: 0x2a3010, height: 5, scale: 0.01, water: 0x6a8a10 }, props: [{ kind: 'trees', count: 80, style: 'dead' }], weather: 'dust' }); base.fog.color = 0x7a8a30; base.fog.density = 0.03; break;
    case 'ocean': Object.assign(base, { sub: 'Ocean world', ground: { c1: 0xc8b890, c2: 0x8a7a5a, height: 4, scale: 0.01, water: 0x14506a, island: true }, props: [{ kind: 'trees', count: 30, style: 'palm' }], weather: rnd() > 0.5 ? 'rain' : 'none' }); base.audio.surf = 0.6; break;
    case 'crystal': Object.assign(base, { sub: 'Crystal desert', ground: { c1: hsl(gh, 0.3, 0.6), c2: hsl(gh, 0.2, 0.4), height: 8, scale: 0.01 }, props: [{ kind: 'crystals', count: 90, hue: rnd() }] }); break;
    case 'volcanic': Object.assign(base, { sub: 'Volcanic world', ground: { c1: 0x2a2220, c2: 0x141010, height: 18, scale: 0.01, lava: true }, props: [{ kind: 'rocks', count: 90 }, { kind: 'volcano' }], weather: 'ash' }); base.fog.color = 0x3a1a10; break;
  }
  void year;
  return base;
}

function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h * 12) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
}

export function resolveDestination(x, y, z, year) {
  let env;
  const c = { x, y, z };
  if (same(c, EARTH)) env = earthEra(year);
  else if (same(c, MOON)) {
    env = {
      name: 'The Moon', sub: year >= 1969 && year < 1973 ? 'Sea of Tranquility' : 'Lunar highlands', type: 'planet',
      sky: { top: 0x000000, horizon: 0x000000, sunColor: 0xffffff, sunDir: [0.7, 0.35, 0.6], sunSize: 0.012, stars: 1, haze: 0 },
      fog: { color: 0x000000, density: 0.0008 },
      ground: { c1: 0x8a8884, c2: 0x5a5856, height: 6, scale: 0.02, craters: true },
      bodies: [{ kind: 'earth', size: 26, dir: [-0.3, 0.35, 1] }],
      props: [{ kind: 'rocks', count: 80 }, ...(year >= 1969 && year < 2100 ? [{ kind: 'flag' }] : [])],
      weather: 'none', light: 4, ambient: 0x202020, audio: { ...baseAudio },
    };
  } else if (same(c, MARS)) {
    env = {
      name: 'Mars', sub: year > 2200 ? 'Colony domes, Valles rim' : 'Uninhabited plains', type: 'planet',
      sky: { top: 0x8a6a5a, horizon: 0xe0a070, sunColor: 0xfff0e0, sunDir: [0.4, 0.4, 0.8], sunSize: 0.012, stars: 0.05, haze: 0.7 },
      fog: { color: 0xc08060, density: 0.01 },
      ground: { c1: 0xa04a26, c2: 0x6a3018, height: 12, scale: 0.008 },
      props: [{ kind: 'rocks', count: 110 }, ...(year > 2200 ? [{ kind: 'domes', count: 9 }] : [])],
      bodies: [{ kind: 'planet', size: 4, dir: [-0.6, 0.5, 1], color: 0x8a8070, seed: 4 }],
      weather: 'dust', light: 2.4, ambient: 0x8a5a40, audio: { ...baseAudio, wind: 0.45, gust: 0.35 },
    };
  } else if (same(c, RIFT)) {
    env = {
      name: 'Temporal Rift', sub: 'Unstable — artron rich', type: 'space', rift: true,
      sky: { top: 0x000000, horizon: 0x000000, sunColor: 0xffd0ff, sunDir: [0, 0.1, 1], sunSize: 0.0, stars: 1, nebula: 1, nebulaColor: 0x8a2aff, nebulaColor2: 0x20e0ff },
      bodies: [], props: [{ kind: 'riftCrack' }, { kind: 'asteroids', count: 40 }], weather: 'none', light: 1.6, ambient: 0x403060, audio: { ...baseAudio, vortex: 0.5 },
    };
  } else if (x === 449 && y === 120 && z === 880) {
    env = {
      name: 'Ringed giant', sub: 'High orbit', type: 'space',
      sky: { top: 0, horizon: 0, sunColor: 0xfff8e0, sunDir: [-0.7, 0.35, 0.3], sunSize: 0.008, stars: 1, nebula: 0.15, nebulaColor: 0x304060, nebulaColor2: 0x402030 },
      bodies: [{ kind: 'ringed', size: 160, dir: [0.1, -0.15, 1], color: 0xd8b888, seed: 7 }, { kind: 'planet', size: 6, dir: [-0.5, 0.2, 1], color: 0xb0b0a8, seed: 9 }],
      props: [{ kind: 'asteroids', count: 30 }], weather: 'none', light: 3, ambient: 0x202838, audio: { ...baseAudio },
    };
  } else if (x === 512 && y === 340 && z === 610) {
    env = {
      name: 'Stellar nursery', sub: 'Inside a nebula', type: 'space',
      sky: { top: 0, horizon: 0, sunColor: 0xc8e0ff, sunDir: [-0.3, 0.2, 1], sunSize: 0.015, stars: 1, nebula: 1, nebulaColor: 0xd04a7a, nebulaColor2: 0x2a8ad0 },
      bodies: [], props: [{ kind: 'asteroids', count: 20 }], weather: 'none', light: 2, ambient: 0x403048, audio: { ...baseAudio },
    };
  } else if (x === 500 && y === 500 && z === 500) {
    env = {
      name: 'Galactic core', sub: 'A sky full of stars', type: 'planet',
      sky: { top: 0x0a0618, horizon: 0x6a4a3a, sunColor: 0xffe8c0, sunDir: [0, 0.6, 1], sunSize: 0.0, stars: 1, nebula: 0.8, nebulaColor: 0xffb070, nebulaColor2: 0x7a5aff, haze: 0.2 },
      fog: { color: 0x1a1020, density: 0.004 },
      ground: { c1: 0x3a3440, c2: 0x2a2430, height: 14, scale: 0.012 },
      props: [{ kind: 'crystals', count: 50, hue: 0.75 }, { kind: 'rocks', count: 60 }],
      weather: 'none', light: 1.4, ambient: 0x5a4a6a, night: true, audio: { ...baseAudio, wind: 0.15 },
    };
  } else if (x === 0 && y === 0 && z === 0) {
    env = {
      name: 'The last star', sub: 'The end of everything', type: 'space',
      sky: { top: 0, horizon: 0, sunColor: 0xff4010, sunDir: [0, 0, 1], sunSize: 0.12, stars: 0.03, nebula: 0 },
      bodies: [], props: [], weather: 'none', light: 0.8, ambient: 0x200804, audio: { ...baseAudio, wind: 0.05 },
    };
  } else if (x === 233 && y === 780 && z === 145) {
    env = proceduralPlanet(1, 1, 1, year);
    Object.assign(env, { name: 'Glacies', sub: 'Frozen world', ground: { c1: 0xdde8f4, c2: 0x9ab4d0, height: 22, scale: 0.01 }, props: [{ kind: 'icebergs', count: 50 }], weather: 'snow', night: false, light: 2.4 });
    env.sky = { top: 0x5a7ab0, horizon: 0xd8e4f0, sunColor: 0xf0f4ff, sunDir: [0.3, 0.25, 0.9], sunSize: 0.015, stars: 0, haze: 0.6 };
    env.fog = { color: 0xc8d4e4, density: 0.02 }; env.bodies = []; env.audio = { ...baseAudio, wind: 0.6, gust: 0.5 };
  } else if (x === 801 && y === 222 && z === 390) {
    env = {
      name: 'Verdance', sub: 'Jungle moon', type: 'planet',
      sky: { top: 0x2a5a6a, horizon: 0xc8e0a0, sunColor: 0xfff0c0, sunDir: [0.2, 0.6, 0.7], sunSize: 0.02, stars: 0, haze: 0.6 },
      fog: { color: 0x7aa07a, density: 0.025 },
      ground: { c1: 0x2a5a1a, c2: 0x1a3a14, height: 10, scale: 0.012 },
      bodies: [{ kind: 'ringed', size: 70, dir: [-0.4, 0.45, 1], color: 0x9ab0d0, seed: 31 }],
      props: [{ kind: 'trees', count: 300, style: 'alien', hue: 0.85 }, { kind: 'ferns', count: 200 }],
      weather: 'fireflies', light: 2.4, ambient: 0x5a8a6a, audio: { ...baseAudio, wind: 0.15, rain: 0.05 },
    };
  } else if (x === 150 && y === 505 && z === 950) {
    env = {
      name: 'Thalassa', sub: 'Ocean world, storm season', type: 'planet',
      sky: { top: 0x2a3440, horizon: 0x6a7a84, sunColor: 0xd0d8e0, sunDir: [0.2, 0.4, 0.9], sunSize: 0.01, stars: 0, haze: 0.9 },
      fog: { color: 0x5a6670, density: 0.02 },
      ground: { c1: 0xb8a888, c2: 0x7a6a50, height: 3, scale: 0.01, water: 0x0e3a4a, island: true },
      props: [{ kind: 'rocks', count: 30 }], weather: 'rain', light: 1.4, ambient: 0x5a6a7a,
      audio: { ...baseAudio, rain: 0.5, surf: 0.8, wind: 0.4, gust: 0.4 },
    };
  } else if (x === 902 && y === 61 && z === 488) {
    env = {
      name: 'Shardfields', sub: 'Crystal desert', type: 'planet',
      sky: { top: 0x3a1a6a, horizon: 0xf0a0c0, sunColor: 0xffe0f0, sunDir: [-0.4, 0.2, 0.9], sunSize: 0.04, stars: 0.4, haze: 0.4 },
      fog: { color: 0xc090b0, density: 0.008 },
      ground: { c1: 0xd8c0d0, c2: 0x9a8090, height: 8, scale: 0.01, dunes: true },
      bodies: [{ kind: 'planet', size: 30, dir: [0.5, 0.4, 1], color: 0x80a0ff, seed: 99 }],
      props: [{ kind: 'crystals', count: 120, hue: 0.8 }], weather: 'none', light: 2.6, ambient: 0x9a7aa0, audio: { ...baseAudio, wind: 0.3, gust: 0.2 },
    };
  } else {
    env = proceduralPlanet(x, y, z, year);
  }
  env.coords = { x, y, z, year };
  return env;
}

// Distance in "space-time units" used for energy cost and flight duration.
export function travelDistance(a, b) {
  const ds = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const dt = Math.log10(1 + Math.abs(a.year - b.year));
  return ds * 0.2 + dt * 6;
}
