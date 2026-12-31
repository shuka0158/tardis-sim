// The rest of the ship: a maze of roundel corridors behind the console room's
// back door, rebuilt after every trip, with five rooms at its ends: engine
// room (hull repair), library (flight log), observatory (live sky + orrery),
// wardrobe (hats) and a swimming pool.
import * as THREE from 'three';
import { Control, Lever, Rotary, Gauge, Lamp } from './controls.js';
import { makeGaugeFace, makeHexCeiling, makeFloorPlate } from './textures.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ROOM_R, INNER_W, INNER_H } from './room.js';
import { mulberry32, clamp, damp } from './util.js';
import { mergeStatic } from './merge.js';
import { makeHat, HATS } from './hats.js';
import { PRESETS } from './destinations.js';
import { audio } from './audio.js';

export const CELL = 5;          // grid cell size (m)
export const CW = 2.6;          // corridor width
export const CH = 3.4;          // corridor height
const GW = 11, GH = 11;         // grid size in cells
const EC = 5;                   // entry column (straight behind the inner door)
export const WING_Z0 = -ROOM_R - 0.4; // where the corridors begin
const RB = 7.5;                 // room half-size (rooms span 3x3 cells)
const PR = 0.3;                 // player radius
const LANE = INNER_W / 2 - 0.3; // walkable half-width through the inner door

// N is toward the console room (+z in the world)
const DIRS = [
  { dc: 0, dr: -1, x: 0, z: 1 },
  { dc: 1, dr: 0, x: 1, z: 0 },
  { dc: 0, dr: 1, x: 0, z: -1 },
  { dc: -1, dr: 0, x: -1, z: 0 },
];
const cellX = (c) => (c - EC) * CELL;
const cellZ = (r) => WING_Z0 - CELL / 2 - r * CELL;
const key = (c, r) => r * GW + c;

const ROOM_TYPES = ['engine', 'library', 'observatory', 'wardrobe', 'pool'];
const ROOM_NAMES = { engine: 'ENGINE ROOM', library: 'LIBRARY', observatory: 'OBSERVATORY', wardrobe: 'WARDROBE', pool: 'SWIMMING POOL' };

// ------------------------------------------------------------------ maze
function generate(seed) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const rnd = mulberry32(seed * 7919 + attempt * 104729);
    const owner = new Int8Array(GW * GH).fill(-1); // room index per cell
    const rooms = [];
    const order = [...ROOM_TYPES].sort(() => rnd() - 0.5);
    let ok = true;
    for (let i = 0; i < order.length; i++) {
      let placed = false;
      for (let tries = 0; tries < 80 && !placed; tries++) {
        const c0 = Math.floor(rnd() * (GW - 2)), r0 = Math.floor(rnd() * (GH - 2));
        if (r0 <= 1 && c0 + 2 >= EC - 1 && c0 <= EC + 1) continue; // keep the entry area clear
        let free = true;
        for (let dc = -1; dc <= 3 && free; dc++) for (let dr = -1; dr <= 3 && free; dr++) {
          const c = c0 + dc, r = r0 + dr;
          if (c < 0 || r < 0 || c >= GW || r >= GH) continue;
          const inner = dc >= 0 && dc <= 2 && dr >= 0 && dr <= 2;
          if (inner && owner[key(c, r)] !== -1) free = false;
          // keep a one-cell gap between rooms so corridors can run between them
          if (!inner && owner[key(c, r)] !== -1) free = false;
        }
        if (!free) continue;
        for (let dc = 0; dc < 3; dc++) for (let dr = 0; dr < 3; dr++) owner[key(c0 + dc, r0 + dr)] = i;
        rooms.push({ type: order[i], c0, r0 });
        placed = true;
      }
      if (!placed) { ok = false; break; }
    }
    if (!ok) continue;
    // flood fill free cells from the entry
    const reach = new Uint8Array(GW * GH);
    const q = [[EC, 0]]; reach[key(EC, 0)] = 1;
    while (q.length) {
      const [c, r] = q.shift();
      for (const d of DIRS) {
        const nc = c + d.dc, nr = r + d.dr;
        if (nc < 0 || nr < 0 || nc >= GW || nr >= GH) continue;
        const k = key(nc, nr);
        if (reach[k] || owner[k] !== -1) continue;
        reach[k] = 1; q.push([nc, nr]);
      }
    }
    // a door for every room: the free cell in the middle of one of its sides
    for (const room of rooms) {
      const cands = [];
      const sides = [
        { c: room.c0 + 1, r: room.r0 - 1, dir: 0 },
        { c: room.c0 + 3, r: room.r0 + 1, dir: 1 },
        { c: room.c0 + 1, r: room.r0 + 3, dir: 2 },
        { c: room.c0 - 1, r: room.r0 + 1, dir: 3 },
      ];
      for (const s of sides) if (s.c >= 0 && s.r >= 0 && s.c < GW && s.r < GH && reach[key(s.c, s.r)]) cands.push(s);
      if (!cands.length) { ok = false; break; }
      const s = cands[Math.floor(rnd() * cands.length)];
      room.door = s; // the corridor cell, and the direction from the room toward it
    }
    if (!ok) continue;
    // recursive-backtracker maze over the reachable cells
    const links = new Map(); // cellKey -> Set(dirIndex)
    const link = (c, r, di) => { const k = key(c, r); if (!links.has(k)) links.set(k, new Set()); links.get(k).add(di); };
    const seen = new Uint8Array(GW * GH);
    const stack = [[EC, 0]]; seen[key(EC, 0)] = 1;
    while (stack.length) {
      const [c, r] = stack[stack.length - 1];
      const opts = [];
      DIRS.forEach((d, di) => {
        const nc = c + d.dc, nr = r + d.dr;
        if (nc < 0 || nr < 0 || nc >= GW || nr >= GH) return;
        const k = key(nc, nr);
        if (!reach[k] || seen[k]) return;
        opts.push([nc, nr, di]);
      });
      if (!opts.length) { stack.pop(); continue; }
      const [nc, nr, di] = opts[Math.floor(rnd() * opts.length)];
      link(c, r, di); link(nc, nr, (di + 2) % 4);
      seen[key(nc, nr)] = 1; stack.push([nc, nr]);
    }
    // a few loops so it is a labyrinth rather than a tree
    for (let r = 0; r < GH; r++) for (let c = 0; c < GW; c++) {
      if (!reach[key(c, r)]) continue;
      for (const di of [1, 2]) {
        const d = DIRS[di], nc = c + d.dc, nr = r + d.dr;
        if (nc >= GW || nr >= GH || !reach[key(nc, nr)]) continue;
        if (links.get(key(c, r))?.has(di)) continue;
        if (rnd() < 0.09) { link(c, r, di); link(nc, nr, (di + 2) % 4); }
      }
    }
    // the entry opens north into the console room, room doors open into rooms
    link(EC, 0, 0);
    for (const room of rooms) link(room.door.c, room.door.r, (room.door.dir + 2) % 4);
    // path distance to the console room, and the way back, for signs and alarms
    const dist = new Int16Array(GW * GH).fill(-1), back = new Int8Array(GW * GH).fill(-1);
    const bq = [[EC, 0]]; dist[key(EC, 0)] = 0; back[key(EC, 0)] = 0;
    while (bq.length) {
      const [c, r] = bq.shift();
      for (const di of links.get(key(c, r)) || []) {
        const d = DIRS[di], nc = c + d.dc, nr = r + d.dr;
        if (nc < 0 || nr < 0 || nc >= GW || nr >= GH) continue;
        const k = key(nc, nr);
        if (!reach[k] || dist[k] !== -1) continue;
        dist[k] = dist[key(c, r)] + 1; back[k] = (di + 2) % 4; bq.push([nc, nr]);
      }
    }
    return { rooms, links, reach, dist, back, seed };
  }
  throw new Error('could not generate the interior');
}

// ------------------------------------------------------------------ helpers
function canvasTex(w, h, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}

// a plane facing +z in its own frame, with UVs in metres / tile
function quad(w, h, mat, tile = 1.2) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / tile), uv.getY(i) * (h / tile));
  return new THREE.Mesh(g, mat);
}

class Clickable extends Control {
  constructor(name, hint, labelFn) { super(name, { hint }); this.labelFn = labelFn; }
  label() { return this.labelFn ? this.labelFn() : ''; }
  grab() { this.down = true; audio.click(this.pan(), 0.9); }
  release() { if (this.down) { this.down = false; this.emit('click'); } }
}

// drag sideways to spin, flick to let it coast
class Spinner extends Control {
  constructor(name, hint, target) { super(name, { hint }); this.target = target; this.vel = 0.15; this.held = false; }
  grab(ctx) { this.held = true; this.lastX = ctx.pointer.x; this.lastT = performance.now(); this.vel = 0; audio.click(this.pan(), 0.6); }
  drag(ctx) {
    const now = performance.now();
    const d = (ctx.pointer.x - this.lastX) * 0.012;
    this.target.rotation.y += d;
    this.vel = d / Math.max(0.008, (now - this.lastT) / 1000);
    this.lastX = ctx.pointer.x; this.lastT = now;
  }
  release() { this.held = false; this.vel = clamp(this.vel, -12, 12); }
  wheel(dy) { this.vel += -Math.sign(dy) * 1.5; }
  update(dt) { if (!this.held) { this.target.rotation.y += this.vel * dt; this.vel *= Math.exp(-dt * 0.5); } }
}

// drag to aim (yaw + pitch)
class Aimer extends Control {
  constructor(name, hint, yawObj, pitchObj) { super(name, { hint }); this.yawObj = yawObj; this.pitchObj = pitchObj; }
  grab(ctx) { this.last = { ...ctx.pointer }; audio.creak ? audio.creak() : audio.click(this.pan(), 0.5); }
  drag(ctx) {
    this.yawObj.rotation.y -= (ctx.pointer.x - this.last.x) * 0.006;
    this.pitchObj.rotation.x = clamp(this.pitchObj.rotation.x - (ctx.pointer.y - this.last.y) * 0.006, -1.3, -0.15);
    this.last = { ...ctx.pointer };
  }
  wheel(dy) { this.yawObj.rotation.y += Math.sign(dy) * 0.05; }
}

// ------------------------------------------------------------------ build
export function buildWing(mats, { room, exterior, game, hud }) {
  const group = new THREE.Group(); group.name = 'wing';
  const corridors = new THREE.Group(); group.add(corridors);
  const controls = [];
  const updaters = [];

  // shared materials
  const wallMat = room.wallMat;
  const floorMat = room.floorMat;
  const hex = makeHexCeiling(37);
  const ceilMat = new THREE.MeshStandardMaterial({ map: hex.map, normalMap: hex.normalMap, color: 0x9a9a9a, metalness: 0.45, roughness: 0.75 });
  const fixtureMat = mats.gunmetal;
  const rbox = (w, h, d, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
  // a recessed ceiling light: dark frame with a glowing diffuser
  const ceilingLight = (parent, x, y, z, w, d, mat) => {
    const f = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.05, d + 0.1), fixtureMat); f.position.set(x, y - 0.025, z); parent.add(f);
    const g = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), mat); g.position.set(x, y - 0.055, z); parent.add(g);
  };
  // a hanging lamp with a shade
  const pendant = (parent, x, top, drop, z, shadeMat, bulbColor = 0xffd8a0, r = 0.28) => {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, drop, 6), mats.blackMetal); cord.position.set(x, top - drop / 2, z); parent.add(cord);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.25, r, r * 0.7, 28, 1, true), shadeMat); shade.position.set(x, top - drop - r * 0.3, z); parent.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(r * 0.22, 14, 10), new THREE.MeshStandardMaterial({ color: 0, emissive: bulbColor, emissiveIntensity: 6 })); bulb.position.set(x, top - drop - r * 0.45, z); parent.add(bulb);
  };
  const stripMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffd8a8, emissiveIntensity: 2.2 });
  const panelLightMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff0dc, emissiveIntensity: 1.4 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x3fd8ff, emissiveIntensity: 1.4 });
  const skirtMat = mats.gunmetal;
  const arrowTex = canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 2; i++) {
      const y = 30 + i * 44;
      g.beginPath(); g.moveTo(64, y); g.lineTo(106, y + 34); g.lineTo(88, y + 34); g.lineTo(64, y + 16); g.lineTo(40, y + 34); g.lineTo(22, y + 34); g.closePath(); g.fill();
    }
  });
  const arrowMat = new THREE.MeshBasicMaterial({ map: arrowTex, color: 0x5fe8ff, transparent: true, opacity: 0.55, depthWrite: false });
  const plaqueMat = (text) => mats.makeLabel(text, { w: 512, h: 80, bg: '#1d1710', fg: '#e8c77a', font: 'bold 44px Georgia' });

  // -------------------------------------------------------------- rooms
  const rooms = {};
  const makeShell = (type, { wall, floor, height = 6, ceiling = true }) => {
    const g = new THREE.Group(); g.name = `room-${type}`;
    const fl = quad(RB * 2, RB * 2, floor, 14.5 / 14); fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true; g.add(fl);
    if (ceiling) { const c = quad(RB * 2, RB * 2, ceilMat, 2); c.rotation.x = Math.PI / 2; c.position.y = height; g.add(c); }
    const dh = CH; // door opening height
    for (let s = 0; s < 4; s++) {
      const a = (s * Math.PI) / 2; // s = 0: the door wall at +z
      const w = new THREE.Group(); w.rotation.y = a; w.position.set(Math.sin(a) * RB, 0, Math.cos(a) * RB); g.add(w);
      const piece = (x0, x1, y0, y1) => { const m = quad(x1 - x0, y1 - y0, wall); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); m.rotation.y = Math.PI; w.add(m); return m; };
      if (s === 0) {
        piece(-RB, -CW / 2, 0, height); piece(CW / 2, RB, 0, height); piece(-CW / 2, CW / 2, dh, height);
      } else piece(-RB, RB, 0, height);
      const sk = new THREE.Mesh(new THREE.BoxGeometry(RB * 2, 0.25, 0.06), skirtMat); sk.position.set(0, 0.125, -0.03); if (s !== 0) w.add(sk);
    }
    // name over the door, seen from the corridor
    const plq = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.25), plaqueMat(ROOM_NAMES[type]));
    plq.position.set(0, CH - 0.2, RB + 0.02); g.add(plq);
    group.add(g);
    rooms[type] = { group: g, obstacles: [], type, light: { pos: new THREE.Vector3(0, height - 1, 0), color: 0xffd8b0, intensity: 40, range: 18 } };
    return rooms[type];
  };
  const obstacleRect = (r, x0, z0, x1, z1) => r.obstacles.push({ x0, z0, x1, z1 });
  const obstacleCircle = (r, x, z, rad) => r.obstacles.push({ x0: x - rad, z0: z - rad, x1: x + rad, z1: z + rad, circle: true, cx: x, cz: z, rad });

  buildEngine();
  buildLibrary();
  buildObservatory();
  buildWardrobe();
  buildPool();
  for (const r of Object.values(rooms)) mergeStatic(r.group);

  // ---------------------------------------------------------- engine room
  function buildEngine() {
    const plates = makeFloorPlate(13);
    const metal = new THREE.MeshStandardMaterial({ map: plates.map, normalMap: plates.normalMap, roughnessMap: plates.roughnessMap, color: 0x8a9aa0, metalness: 0.75, roughness: 1 });
    const R = makeShell('engine', { wall: metal, floor: floorMat, height: 7 });
    R.light = { pos: new THREE.Vector3(0, 5.5, -2.5), color: 0x8fe8ff, intensity: 40, range: 20 };
    const g = R.group;
    // wall ribs
    for (let s = 1; s < 4; s++) for (let i = -2; i <= 2; i++) {
      const a = (s * Math.PI) / 2;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.3, 7, 0.3), mats.gunmetal);
      const along = i * 2.8;
      rib.position.set(Math.sin(a) * (RB - 0.15) + Math.cos(a) * along, 3.5, Math.cos(a) * (RB - 0.15) - Math.sin(a) * along);
      g.add(rib);
    }
    // industrial cage lamps around the core
    const cageMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, metalness: 0.8, roughness: 0.5 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      pendant(g, Math.cos(a) * 4.8, 7, 1.6, Math.sin(a) * 4.8, cageMat, 0xbfefff, 0.32);
    }
    // the core
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.9, 0.6, 48), mats.gunmetal); base.position.y = 0.3; g.add(base);
    const hazard = canvasTex(512, 32, (c, w, h) => { for (let x = -h; x < w; x += 32) { c.fillStyle = '#e8b81a'; c.beginPath(); c.moveTo(x, h); c.lineTo(x + 16, 0); c.lineTo(x + 32, 0); c.lineTo(x + 16, h); c.fill(); } }, { repeat: true });
    hazard.repeat.set(1, 1);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 1.92, 0.12, 48, 1, true), new THREE.MeshStandardMaterial({ map: hazard, color: 0x888888, roughness: 0.6 }));
    ring.position.y = 0.55; g.add(ring);
    const capB = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, 0.5, 48), mats.brassDark); capB.position.y = 0.85; g.add(capB);
    const capT = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.2, 0.6, 48), mats.brassDark); capT.position.y = 5.6; g.add(capT);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 4.2, 48, 1, true), mats.glassTint); glass.position.y = 3.2; g.add(glass);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.2, 10), mats.brass); p.position.set(Math.cos(a) * 1.0, 3.2, Math.sin(a) * 1.0); g.add(p); }
    const coreMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x6fe6ff, emissiveIntensity: 1 });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 4.0, 24), coreMat); core.position.y = 3.2; core.userData.dynamic = true; g.add(core);
    const spin = new THREE.Group(); spin.userData.dynamic = true; spin.position.y = 3.2; g.add(spin);
    const rings = [];
    for (let i = 0; i < 3; i++) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(0.62 + i * 0.08, 0.025, 8, 48), mats.brass);
      t.position.y = -1.2 + i * 1.2; spin.add(t); rings.push(t);
    }
    // pipes from the core cap to the walls and ceiling
    const pipeMats = [mats.copper, mats.brassDark, mats.gunmetal];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const p0 = new THREE.Vector3(Math.cos(a) * 1.2, 5.8, Math.sin(a) * 1.2);
      const p1 = new THREE.Vector3(Math.cos(a) * 3.5, 6.6, Math.sin(a) * 3.5);
      const p2 = new THREE.Vector3(Math.cos(a) * 7.2, 6.2 - (i % 3) * 1.4, Math.sin(a) * 7.2);
      const p3 = new THREE.Vector3(Math.cos(a) * 7.3, 0, Math.sin(a) * 7.3);
      const curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3]);
      const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.07 + (i % 2) * 0.04, 10), pipeMats[i % 3]);
      // keep the doorway clear
      if (Math.abs(Math.cos(a) * 7.2) < 2 && Math.sin(a) > 0) continue;
      g.add(m);
    }
    obstacleCircle(R, 0, 0, 1.95);

    // repair bench in front of the core
    const bench = new THREE.Group(); bench.position.set(0, 0, 3.5); g.add(bench);
    const body = new THREE.Mesh(rbox(2.6, 0.95, 0.8, 0.04), mats.gunmetal); body.position.y = 0.475; bench.add(body);
    const top = new THREE.Group(); top.position.set(0, 1.02, 0.05); top.rotation.x = 0.5; bench.add(top);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.04, 0.95), mats.consolePanel); top.add(plate);
    const tag = (text, x, z, w = 0.5) => { const t = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.07), mats.makeLabel(text, { w: 256, h: 40, font: 'bold 24px Georgia' })); t.rotation.x = -Math.PI / 2; t.position.set(x, 0.022, z); top.add(t); };
    tag('HULL REPAIR', 0, -0.4, 0.8);
    const valves = [], gauges = [], lamps = [];
    for (let i = 0; i < 3; i++) {
      const x = -0.85 + i * 0.6;
      const v = new Rotary(`Pressure valve ${i + 1}`, { mats, mode: 'continuous', style: 'wheel', radius: 0.075, stepsPerRev: 24, hint: 'Turn to bring this line\'s pressure into the green.' });
      v.root.position.set(x, 0.02, 0.22); top.add(v.root); controls.push(v); valves.push(v);
      v.setting = 0.2 + Math.random() * 0.6;
      v.listen((evt, d) => { if (evt === 'step') v.setting = clamp(v.setting + d * 0.025, 0, 1); });
      v.label = () => `${Math.round(pressure(i) * 100)} psi`;
      const gauge = new Gauge(mats, makeGaugeFace(`LINE ${i + 1}`, { green: [40, 60], unit: 'psi' }), 0.09);
      gauge.root.position.set(x, 0.02, -0.17); top.add(gauge.root); gauges.push(gauge);
      const lamp = new Lamp(mats, 0x3cff6a, 0.014); lamp.root.position.set(x + 0.17, 0.02, -0.05); top.add(lamp.root); lamps.push(lamp);
    }
    const lever = new Lever('Repair lever', { mats, steps: 2, momentary: 0, length: 0.26, handle: 'grip', hint: 'Hold it pulled while all three lines are in the green to repair the hull. Uses artron energy.', valueNames: ['IDLE', 'REPAIRING'] });
    lever.root.position.set(1.0, 0.02, 0.08); top.add(lever.root); controls.push(lever);
    const drift = [Math.random(), Math.random(), Math.random()].map((v) => (v - 0.5) * 0.3);
    const driftV = [0, 0, 0];
    function pressure(i) { return clamp(valves[i].setting + drift[i], 0, 1); }
    let repairMsgT = 0, wasRepairing = false;
    obstacleRect(R, -1.45, 2.95, 1.45, 4.0);
    updaters.push((dt, t) => {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
      const repairing = lever.index === 1;
      spin.rotation.y += dt * (repairing ? 2.2 : 0.5);
      rings.forEach((r, i) => { r.rotation.x = Math.sin(t * 0.7 + i) * 0.4; r.rotation.z = Math.cos(t * 0.5 + i * 2) * 0.4; });
      let inBand = 0;
      for (let i = 0; i < 3; i++) {
        driftV[i] += (Math.random() - 0.5) * dt * 0.05; driftV[i] *= Math.exp(-dt * 0.4);
        drift[i] = clamp(drift[i] + driftV[i] * dt, -0.3, 0.3);
        const p = pressure(i); gauges[i].set(p); gauges[i].jitter = repairing ? 0.6 : 0.15; gauges[i].update(dt, t);
        const ok = p >= 0.4 && p <= 0.6; if (ok) inBand++;
        lamps[i].set(ok ? 'on' : 'blink', ok ? 0x3cff6a : 0xff3a2a); lamps[i].update(dt, t);
      }
      const s = game.s;
      const working = repairing && inBand === 3 && s.hull < 100 && s.artron > 1;
      coreMat.emissiveIntensity = 0.9 + pulse * 0.5 + (working ? 1.5 + Math.sin(t * 20) * 0.5 : 0);
      R.light.intensity = 30 + pulse * 10 + (working ? 25 : 0);
      if (working) {
        s.hull = Math.min(100, s.hull + dt * 2.5); s.artron = Math.max(0, s.artron - dt * 0.6);
        if (s.hull >= 100) { game.msg('Hull fully repaired.', 'good'); game._save(); }
      }
      repairMsgT -= dt;
      if (repairing && !wasRepairing) {
        if (s.hull >= 100) { hud.message('The hull is already in perfect shape.', 'info'); }
        else if (inBand < 3) { hud.message('Bring all three pressure lines into the green first.', 'warn'); audio.error(); }
        else hud.message('Repairing the hull…', 'good');
      }
      if (wasRepairing && !repairing && s.hull < 100) game._save();
      wasRepairing = repairing;
    });
  }

  // -------------------------------------------------------------- library
  function buildLibrary() {
    const woodTex = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#4a2c18'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 90; i++) { c.strokeStyle = `rgba(${30 + Math.random() * 30},${15 + Math.random() * 15},8,0.35)`; c.lineWidth = 1 + Math.random() * 2; c.beginPath(); const y = Math.random() * h; c.moveTo(0, y); c.bezierCurveTo(w / 3, y + (Math.random() - 0.5) * 20, (2 * w) / 3, y + (Math.random() - 0.5) * 20, w, y); c.stroke(); }
    }, { repeat: true });
    const wood = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.55, metalness: 0 });
    const woodDark = new THREE.MeshStandardMaterial({ map: woodTex, color: 0x8a7a6a, roughness: 0.6 });
    const R = makeShell('library', { wall: woodDark, floor: wood, height: 6 });
    R.light = { pos: new THREE.Vector3(0, 4.2, 0), color: 0xffc98a, intensity: 45, range: 18 };
    const g = R.group;
    // coffered wooden ceiling
    for (let i = -3; i <= 3; i++) {
      const bx = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, RB * 2), wood); bx.position.set(i * 2.1, 5.85, 0); g.add(bx);
      const bz = new THREE.Mesh(new THREE.BoxGeometry(RB * 2, 0.3, 0.22), wood); bz.position.set(0, 5.85, i * 2.1); g.add(bz);
    }
    // brass chandelier
    const ch = new THREE.Group(); ch.position.set(0, 4.3, 0); g.add(ch);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.4, 6), mats.brass); chain.position.y = 0.95; ch.add(chain);
    const candleMat = new THREE.MeshStandardMaterial({ color: 0xf4ead2, roughness: 0.6 });
    const flameMat = new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffc070, emissiveIntensity: 7 });
    for (const [rr, n, y] of [[0.75, 12, 0], [0.45, 8, 0.3]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.025, 8, 48), mats.brass); ring.rotation.x = Math.PI / 2; ring.position.y = y; ch.add(ring);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.02, 0.04, 10), mats.brass); cup.position.set(cx, y + 0.03, cz); ch.add(cup);
        const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8), candleMat); candle.position.set(cx, y + 0.11, cz); ch.add(candle);
        const flame = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), flameMat); flame.scale.y = 1.8; flame.position.set(cx, y + 0.19, cz); ch.add(flame);
      }
    }
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.85, 6), mats.brass); arm.position.set(Math.cos(a) * 0.37, 0.4, Math.sin(a) * 0.37); arm.rotation.set(Math.sin(a) * 0.95, 0, -Math.cos(a) * 0.95); ch.add(arm); }
    // shelves on three walls
    const books = [];
    const shelfRows = 7, rowH = 0.72;
    const runs = [
      { a: Math.PI, len: 14.4 },          // back wall
      { a: Math.PI / 2, len: 14.4 },      // +x wall
      { a: -Math.PI / 2, len: 14.4 },     // -x wall
    ];
    const rnd = mulberry32(42);
    const bookCols = [0x6a1a1a, 0x1a3a5a, 0x2a4a2a, 0x5a4a1a, 0x3a1a3a, 0x7a5a2a, 0x2a2a2a, 0x8a2a14, 0x1a4a4a, 0x5a3a20];
    for (const run of runs) {
      const wg = new THREE.Group(); wg.rotation.y = run.a; wg.position.set(Math.sin(run.a) * (RB - 0.25), 0, Math.cos(run.a) * (RB - 0.25)); g.add(wg);
      // wg local: x along the wall, +z toward the room centre... flip so books face inward
      const back = new THREE.Mesh(new THREE.BoxGeometry(run.len, shelfRows * rowH + 0.2, 0.04), woodDark); back.position.set(0, (shelfRows * rowH + 0.2) / 2, 0.2); wg.add(back);
      for (let i = 0; i <= shelfRows; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(run.len, 0.04, 0.42), wood); b.position.set(0, 0.1 + i * rowH, 0); wg.add(b); }
      for (let k = 0; k <= 8; k++) { const u = new THREE.Mesh(new THREE.BoxGeometry(0.05, shelfRows * rowH + 0.2, 0.44), wood); u.position.set(-run.len / 2 + (k * run.len) / 8, (shelfRows * rowH + 0.2) / 2, 0); wg.add(u); }
      for (let i = 0; i < shelfRows; i++) {
        let x = -run.len / 2 + 0.06;
        while (x < run.len / 2 - 0.1) {
          const bw = 0.035 + rnd() * 0.05, bh = 0.24 + rnd() * 0.16;
          if (rnd() < 0.04) { x += 0.15; continue; } // gaps
          books.push({ wg, x: x + bw / 2, y: 0.12 + i * rowH + bh / 2, w: bw, h: bh, lean: rnd() < 0.05 ? (rnd() - 0.5) * 0.4 : 0, col: bookCols[Math.floor(rnd() * bookCols.length)] });
          x += bw + 0.004;
        }
      }
    }
    // spines: gilt bands and a title panel, tinted per book by the instance colour
    const spineTex = canvasTex(64, 256, (c, w, h) => {
      c.fillStyle = '#b8b0a8'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff3cf';
      for (const y of [18, 30, 214, 228]) c.fillRect(0, y, w, 5);
      c.fillRect(10, 70, w - 20, 54);
      c.fillStyle = '#b8b0a8'; c.fillRect(14, 74, w - 28, 46);
      c.fillStyle = '#fff3cf'; for (let i = 0; i < 3; i++) c.fillRect(18, 82 + i * 12, w - 36 - (i % 2) * 8, 4);
      for (let i = 0; i < 2000; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    });
    const bookMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map: spineTex, roughness: 0.7 }), books.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    g.updateMatrixWorld(true);
    books.forEach((b, i) => {
      b.wg.updateMatrixWorld(true);
      p.set(b.x, b.y, 0.02).applyMatrix4(new THREE.Matrix4().compose(b.wg.position, b.wg.quaternion, new THREE.Vector3(1, 1, 1)));
      e.set(0, b.wg.rotation.y, b.lean); q.setFromEuler(e); sc.set(b.w, b.h, 0.3);
      m4.compose(p, q, sc); bookMesh.setMatrixAt(i, m4);
      col.set(b.col).multiplyScalar(0.7 + rnd() * 0.5); bookMesh.setColorAt(i, col);
    });
    bookMesh.castShadow = false; g.add(bookMesh);
    obstacleRect(R, -RB, -RB, RB, -RB + 0.75); obstacleRect(R, RB - 0.75, -RB, RB, RB); obstacleRect(R, -RB, -RB, -RB + 0.75, RB);
    // ladder
    const lad = new THREE.Group(); lad.position.set(-3, 0, -RB + 1.3); lad.rotation.x = -0.18; g.add(lad);
    for (const x of [-0.25, 0.25]) { const rl = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 5.2, 8), wood); rl.position.set(x, 2.6, 0); lad.add(rl); }
    for (let i = 0; i < 13; i++) { const rg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 8), mats.brass); rg.rotation.z = Math.PI / 2; rg.position.set(0, 0.35 + i * 0.38, 0); lad.add(rg); }
    // rug
    const rugTex = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#5a1a14'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#c8a050'; c.lineWidth = 6; c.strokeRect(14, 14, w - 28, h - 28); c.lineWidth = 2; c.strokeRect(26, 26, w - 52, h - 52);
      c.fillStyle = '#1a2a4a'; c.beginPath(); c.ellipse(w / 2, h / 2, 70, 50, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#c8a050'; c.beginPath(); c.ellipse(w / 2, h / 2, 70, 50, 0, 0, Math.PI * 2); c.stroke();
    });
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(5, 3.6), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 1 })); rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.01, 0.5); g.add(rug);
    // desk + lamp
    const desk = new THREE.Group(); desk.position.set(2.4, 0, -1.5); desk.rotation.y = -0.4; g.add(desk);
    const dtop = new THREE.Mesh(rbox(1.8, 0.06, 0.9, 0.02), wood); dtop.position.y = 0.78; desk.add(dtop);
    const drawers = new THREE.Mesh(rbox(0.5, 0.5, 0.8, 0.02), wood); drawers.position.set(0.6, 0.5, 0); desk.add(drawers);
    for (const yy of [0.38, 0.62]) { const knob = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), mats.brass); knob.position.set(0.6, yy, 0.41); desk.add(knob); }
    for (const [x, z] of [[-0.82, -0.38], [0.82, -0.38], [-0.82, 0.38], [0.82, 0.38]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.76, 0.07), wood); l.position.set(x, 0.38, z); desk.add(l); }
    const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 0.14, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x1a5a2a, emissive: 0xffd08a, emissiveIntensity: 0.6, side: THREE.DoubleSide }));
    lampShade.position.set(-0.6, 1.2, -0.2); desk.add(lampShade);
    const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 8), mats.brass); lampStem.position.set(-0.6, 1.0, -0.2); desk.add(lampStem);
    const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffd8a0, emissiveIntensity: 5 })); lampBulb.position.set(-0.6, 1.14, -0.2); desk.add(lampBulb);
    for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.19), new THREE.MeshStandardMaterial({ color: bookCols[i + 3], roughness: 0.8 })); b.position.set(0.5, 0.835 + i * 0.051, 0.1); b.rotation.y = i * 0.3; desk.add(b); }
    obstacleCircle(R, 2.4, -1.5, 1.1);
    // lectern with the flight log
    const lect = new THREE.Group(); lect.position.set(-1.6, 0, 1.6); lect.rotation.y = 0.5; g.add(lect);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 1.05, 12), wood); post.position.y = 0.53; lect.add(post);
    const lfoot = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.06, 24), wood); lfoot.position.y = 0.03; lect.add(lfoot);
    const slope = new THREE.Group(); slope.position.y = 1.1; slope.rotation.x = 0.45; lect.add(slope);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 0.46), wood); slope.add(board);
    const logCtl = new Clickable('Flight log', 'Click to read the record of every landing.', () => `${(game.s.visited || []).length} entries`);
    const pageTex = canvasTex(256, 192, (c, w, h) => {
      c.fillStyle = '#efe4c8'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#5a4a30'; c.fillRect(w / 2 - 2, 0, 4, h);
      c.fillStyle = '#3a2a1a'; c.font = 'italic 15px Georgia'; c.fillText('Flight Log', 20, 26);
      c.fillStyle = 'rgba(40,30,20,0.55)';
      for (let i = 0; i < 9; i++) { c.fillRect(20, 44 + i * 15, 90 - (i % 3) * 14, 3); c.fillRect(146, 24 + i * 15, 86 - (i % 4) * 12, 3); }
    });
    const pages = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.36), [wood, wood, new THREE.MeshStandardMaterial({ map: pageTex, roughness: 0.9 }), wood, wood, wood]);
    pages.position.y = 0.035; slope.add(pages); logCtl.pick(pages);
    const cover = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.02, 0.4), new THREE.MeshStandardMaterial({ color: 0x4a1410, roughness: 0.6 })); cover.position.y = 0.02; slope.add(cover); logCtl.pick(cover);
    logCtl.listen((evt) => { if (evt === 'click') hud.showLog(game.s.visited || []); });
    controls.push(logCtl);
    obstacleCircle(R, -1.6, 1.6, 0.45);
    // globe
    const globeStand = new THREE.Group(); globeStand.position.set(-3.6, 0, -1.2); g.add(globeStand);
    const gleg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 0.75, 12), wood); gleg.position.y = 0.375; globeStand.add(gleg);
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.014, 8, 40, Math.PI * 1.2), mats.brass); arc.position.y = 1.12; arc.rotation.z = -Math.PI * 0.1; globeStand.add(arc);
    const tilt = new THREE.Group(); tilt.position.y = 1.12; tilt.rotation.z = 0.41; globeStand.add(tilt);
    const ball = new THREE.Group(); ball.userData.dynamic = true; tilt.add(ball);
    const globeTex = canvasTex(512, 256, (c, w, h) => {
      c.fillStyle = '#c9b78a'; c.fillRect(0, 0, w, h);
      const r2 = mulberry32(7);
      c.fillStyle = '#6a7a4a';
      for (let i = 0; i < 26; i++) { const x = r2() * w, y = h * 0.15 + r2() * h * 0.7; c.beginPath(); for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2; const rr = 12 + r2() * 34; c.lineTo(x + Math.cos(a) * rr * 1.4, y + Math.sin(a) * rr); } c.fill(); }
      c.strokeStyle = 'rgba(80,50,20,0.5)'; for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(0, (i * h) / 6); c.lineTo(w, (i * h) / 6); c.stroke(); } for (let i = 0; i < 12; i++) { c.beginPath(); c.moveTo((i * w) / 12, 0); c.lineTo((i * w) / 12, h); c.stroke(); }
    });
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.32, 40, 24), new THREE.MeshStandardMaterial({ map: globeTex, roughness: 0.45, metalness: 0.05 }));
    ball.add(globe);
    const globeCtl = new Spinner('Globe', 'Drag sideways to spin it.', ball); globeCtl.pick(globe); controls.push(globeCtl);
    updaters.push((dt) => globeCtl.update(dt));
    obstacleCircle(R, -3.6, -1.2, 0.45);
    // reading armchair
    const leather = new THREE.MeshStandardMaterial({ color: 0x2a3a24, roughness: 0.6 });
    const chair = new THREE.Group(); chair.position.set(3.8, 0, 2.6); chair.rotation.y = -2.4; g.add(chair);
    const cb = (w, h, d, x, y, z) => { const m = new THREE.Mesh(rbox(w, h, d, 0.08), leather); m.position.set(x, y, z); chair.add(m); };
    cb(0.9, 0.42, 0.8, 0, 0.32, 0); cb(0.9, 0.8, 0.2, 0, 0.78, -0.36); cb(0.18, 0.35, 0.8, -0.44, 0.6, 0); cb(0.18, 0.35, 0.8, 0.44, 0.6, 0);
    obstacleCircle(R, 3.8, 2.6, 0.7);
  }

  // ---------------------------------------------------------- observatory
  function buildObservatory() {
    const R = makeShell('observatory', { wall: wallMat, floor: floorMat, height: 3.2, ceiling: false });
    R.light = { pos: new THREE.Vector3(0, 2.6, 0), color: 0xc8d8ff, intensity: 30, range: 16 };
    const g = R.group;
    // ceiling with a round opening for the dome
    const shape = new THREE.Shape(); shape.moveTo(-RB, -RB); shape.lineTo(RB, -RB); shape.lineTo(RB, RB); shape.lineTo(-RB, RB); shape.closePath();
    const hole = new THREE.Path(); hole.absarc(0, 0, RB - 0.25, 0, Math.PI * 2, true); shape.holes.push(hole);
    const ceil = new THREE.Mesh(new THREE.ShapeGeometry(shape, 48), ceilMat); ceil.rotation.x = Math.PI / 2; ceil.position.y = 3.2; g.add(ceil);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(RB - 0.25, 0.08, 10, 96), mats.brassDark); lip.rotation.x = Math.PI / 2; lip.position.y = 3.2; g.add(lip);
    // the dome shows the real sky outside (or the vortex in flight), sharing the exterior's shader uniforms
    const domeGeo = new THREE.SphereGeometry(RB - 0.3, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2);
    const skyMat = new THREE.ShaderMaterial({ vertexShader: exterior.skyMat.vertexShader, fragmentShader: exterior.skyMat.fragmentShader, uniforms: exterior.skyMat.uniforms, side: THREE.BackSide, depthWrite: true });
    const vortexMat = new THREE.ShaderMaterial({ vertexShader: exterior.vortexMat.vertexShader, fragmentShader: exterior.vortexMat.fragmentShader, uniforms: exterior.vortexMat.uniforms, side: THREE.BackSide });
    const dome = new THREE.Mesh(domeGeo, skyMat); dome.position.y = 3.2; dome.userData.dynamic = true; g.add(dome);
    // brass ribs over the glass
    for (let i = 0; i < 12; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(RB - 0.35, 0.04, 6, 48, Math.PI / 2), mats.brass);
      rib.position.y = 3.2; rib.rotation.set(0, (i / 12) * Math.PI * 2, Math.PI / 2); g.add(rib);
    }
    for (const h of [1.6, 3.2, 4.8]) {
      const rr = Math.sqrt(Math.max(0, (RB - 0.35) ** 2 - h * h));
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.035, 6, 72), mats.brass); hoop.rotation.x = Math.PI / 2; hoop.position.y = 3.2 + h; g.add(hoop);
    }
    // orrery: click a world to set course for it
    const table = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.5, 0.85, 64), new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.35, metalness: 0.1 }));
    table.position.y = 0.425; g.add(table);
    const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.04, 48), mats.brassDark); tableTop.position.y = 0.87; g.add(tableTop);
    const sun = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffc860, emissiveIntensity: 2.2 })); sun.position.y = 1.25; g.add(sun);
    const sunPost = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.38, 8), mats.brass); sunPost.position.y = 1.06; g.add(sunPost);
    const picks = [
      ['The Moon — 1969', 0xcfcfcf, 0.06], ['Mars — colony era', 0xc0582a, 0.07], ['Ringed giant — high orbit', 0xd8b070, 0.11],
      ['Glacies — ice world', 0xbfe4ff, 0.075], ['Verdance — jungle moon', 0x4a9a3a, 0.07], ['Thalassa — ocean world', 0x2a5ac0, 0.08],
    ];
    const orbits = [];
    picks.forEach(([name, color, size], i) => {
      const preset = PRESETS.find((p) => p.name === name);
      if (!preset) return;
      const arm = new THREE.Group(); arm.userData.dynamic = true; arm.position.y = 1.0; arm.rotation.y = i * 1.1; g.add(arm);
      const rad = 0.42 + i * 0.16;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, rad, 6), mats.brass); rod.rotation.z = Math.PI / 2; rod.position.x = rad / 2; arm.add(rod);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18 + (i % 2) * 0.08, 6), mats.brass); stem.position.set(rad, 0.09 + (i % 2) * 0.04, 0); arm.add(stem);
      const planet = new THREE.Mesh(new THREE.SphereGeometry(size, 24, 16), new THREE.MeshStandardMaterial({ color, roughness: 0.5, emissive: color, emissiveIntensity: 0.15 }));
      planet.position.set(rad, 0.2 + (i % 2) * 0.08, 0); arm.add(planet);
      if (name.startsWith('Ringed')) { const ringM = new THREE.Mesh(new THREE.RingGeometry(size * 1.4, size * 2.1, 32), new THREE.MeshStandardMaterial({ color: 0xd8c090, side: THREE.DoubleSide, roughness: 0.6 })); ringM.rotation.x = -1.2; ringM.position.copy(planet.position); arm.add(ringM); }
      const ctl = new Clickable(preset.name, 'Click to set this world as the destination.', () => 'SET COURSE');
      ctl.pick(planet); controls.push(ctl);
      ctl.listen((evt) => {
        if (evt !== 'click') return;
        game.setTarget({ x: preset.x, y: preset.y, z: preset.z, year: preset.year });
        audio.chirp(true);
        game.msg(`Course set from the orrery: ${preset.name}.`, 'good');
      });
      orbits.push({ arm, speed: 0.25 / (1 + i * 0.6) });
    });
    obstacleCircle(R, 0, 0, 1.75);
    // telescope
    const scope = new THREE.Group(); scope.position.set(4.2, 0, -4.2); g.add(scope);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 8), mats.brassDark); leg.position.set(Math.cos(a) * 0.32, 0.7, Math.sin(a) * 0.32); leg.rotation.set(Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22); scope.add(leg); }
    const yaw = new THREE.Group(); yaw.position.y = 1.42; yaw.userData.dynamic = true; scope.add(yaw);
    const pitch = new THREE.Group(); pitch.rotation.x = -0.7; yaw.add(pitch);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 1.7, 24), mats.brass); tube.rotation.x = Math.PI / 2; tube.position.z = -0.35; pitch.add(tube);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.08, 24), mats.blackMetal); lens.rotation.x = Math.PI / 2; lens.position.z = -1.2; pitch.add(lens);
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 12), mats.blackMetal); eye.rotation.x = Math.PI / 2; eye.position.z = 0.55; pitch.add(eye);
    yaw.rotation.y = 0.8;
    const aim = new Aimer('Telescope', 'Drag to aim it at the sky.', yaw, pitch); aim.pick(tube); aim.pick(lens); controls.push(aim);
    obstacleCircle(R, 4.2, -4.2, 0.7);
    // benches
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x3a2414, roughness: 0.45 });
    for (const a of [0.8, 2.4, 3.9, 5.5]) {
      const b = new THREE.Mesh(rbox(1.6, 0.45, 0.45, 0.06), benchMat);
      b.position.set(Math.cos(a) * 4.6, 0.225, Math.sin(a) * 4.6); b.rotation.y = -a + Math.PI / 2; g.add(b);
      obstacleCircle(R, Math.cos(a) * 4.6, Math.sin(a) * 4.6, 0.75);
    }
    updaters.push((dt) => {
      const vortex = exterior.mode === 'vortex';
      dome.material = vortex ? vortexMat : skyMat;
      for (const o of orbits) o.arm.rotation.y += o.speed * dt;
    });
  }

  // -------------------------------------------------------------- wardrobe
  function buildWardrobe() {
    const R = makeShell('wardrobe', { wall: wallMat, floor: floorMat, height: 5 });
    R.light = { pos: new THREE.Vector3(0, 3.6, -1), color: 0xffe2c0, intensity: 35, range: 16 };
    const g = R.group;
    const shadeMat = new THREE.MeshStandardMaterial({ color: 0x2a4a3a, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide });
    for (const x of [-4, 0, 4]) for (const z of [-3.3, 2.5]) pendant(g, x, 5, 1.2, z, shadeMat);
    const rnd = mulberry32(99);
    const cloth = [0x3a2a1c, 0x1a1a22, 0x5a1a1a, 0x2a3a5a, 0x6a5a3a, 0x2a4a2a, 0x8a6a4a, 0x4a2a4a, 0x7a2a1a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
    for (const z of [-4.8, -1.8]) {
      for (const x of [-6, 6]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.0, 10), mats.chrome); post.position.set(x, 1.0, z); g.add(post); }
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 12, 10), mats.chrome); rail.rotation.z = Math.PI / 2; rail.position.set(0, 2.0, z); g.add(rail);
      for (let x = -5.6; x <= 5.6; x += 0.42 + rnd() * 0.12) {
        const coat = new THREE.Group(); coat.position.set(x, 2.0, z); coat.rotation.y = (rnd() - 0.5) * 0.25; g.add(coat);
        const hanger = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.008, 6, 16, Math.PI), mats.brassDark); hanger.position.y = -0.12; hanger.rotation.z = Math.PI; coat.add(hanger);
        const len = 0.8 + rnd() * 0.6;
        const flare = 0.24 + rnd() * 0.06;
        const profile = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.07, -0.01), new THREE.Vector2(0.2, -0.05), new THREE.Vector2(0.22, -0.12), new THREE.Vector2(0.19, -0.35), new THREE.Vector2(0.2, -len * 0.7), new THREE.Vector2(flare, -len), new THREE.Vector2(0.001, -len)];
        const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 14), cloth[Math.floor(rnd() * cloth.length)]);
        body.scale.z = 0.32; body.position.y = -0.13; coat.add(body);
        for (const sx of [-1, 1]) { const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, len * 0.62, 8), body.material); sleeve.position.set(sx * 0.2, -0.13 - len * 0.33, 0); sleeve.rotation.z = sx * 0.08; sleeve.scale.z = 0.9; coat.add(sleeve); }
        if (rnd() < 0.2) { // a long striped scarf over some of them
          const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.18, len + 0.4, 0.02), cloth[(Math.floor(rnd() * 3) + 6) % cloth.length]); scarf.position.set(0.05, -0.2 - (len + 0.4) / 2 + 0.2, 0.08); coat.add(scarf);
        }
      }
      obstacleRect(R, -6.3, z - 0.45, 6.3, z + 0.45);
    }
    // mirror
    const mirror = new THREE.Group(); mirror.position.set(6.9, 0, 3.5); mirror.rotation.y = -Math.PI / 2; g.add(mirror);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 0.08), mats.brassDark); frame.position.y = 1.2; mirror.add(frame);
    const glassM = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.05), new THREE.MeshStandardMaterial({ color: 0xcfd6dc, metalness: 1, roughness: 0.03, envMapIntensity: 1.5 })); glassM.position.set(0, 1.2, 0.045); mirror.add(glassM);
    obstacleRect(R, 6.6, 2.8, RB, 4.2);
    // hat shelf: click a hat to wear it on the console-room hat stand
    const shelf = new THREE.Group(); shelf.position.set(-RB + 0.35, 0, 2.6); shelf.rotation.y = Math.PI / 2; g.add(shelf);
    const sb = new THREE.Mesh(rbox(4.6, 1.0, 0.55, 0.03), new THREE.MeshStandardMaterial({ color: 0x3a2414, roughness: 0.45 })); sb.position.y = 0.5; shelf.add(sb);
    const kinds = Object.keys(HATS);
    const hatCtls = [];
    kinds.forEach((kind, i) => {
      const x = -1.9 + i * 0.76;
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.3, 16), mats.brass); stand.position.set(x, 1.15, 0); shelf.add(stand);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), new THREE.MeshStandardMaterial({ color: 0xd8cfc0, roughness: 0.8 })); head.position.set(x, 1.36, 0); head.scale.y = 1.2; shelf.add(head);
      const holder = new THREE.Group(); holder.userData.dynamic = true; holder.position.set(x, 1.45, 0); shelf.add(holder);
      const hat = makeHat(kind); holder.add(hat);
      const ctl = new Clickable(HATS[kind].name, 'Click to put this hat on the stand by the main doors.', () => (game.s.hat === kind ? 'ON THE STAND' : ''));
      hat.traverse((o) => { if (o.isMesh) ctl.pick(o); });
      ctl.listen((evt) => {
        if (evt !== 'click') return;
        game.s.hat = kind; room.setHat(kind); game._save();
        audio.chirp(true);
        hud.message(`${HATS[kind].name} placed on the hat stand by the main doors.`, 'good');
      });
      controls.push(ctl); hatCtls.push({ holder, kind });
    });
    obstacleRect(R, -RB, 0.2, -RB + 0.8, 5.0);
    updaters.push((dt, t) => { for (const h of hatCtls) h.holder.rotation.y = game.s.hat === h.kind ? Math.sin(t * 1.5) * 0.3 : 0; });
  }

  // ---------------------------------------------------------- swimming pool
  function buildPool() {
    const tileTex = (base, line) => canvasTex(128, 128, (c, w, h) => { c.fillStyle = base; c.fillRect(0, 0, w, h); c.strokeStyle = line; c.lineWidth = 3; for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * 32, 0); c.lineTo(i * 32, h); c.stroke(); c.beginPath(); c.moveTo(0, i * 32); c.lineTo(w, i * 32); c.stroke(); } }, { repeat: true });
    const white = new THREE.MeshStandardMaterial({ map: tileTex('#e8eef0', '#b8c4c8'), color: 0xb8c2c6, roughness: 0.22 });
    const blue = new THREE.MeshStandardMaterial({ map: tileTex('#3a8ab0', '#2a6a8a'), roughness: 0.3 });
    const R = makeShell('pool', { wall: white, floor: white, height: 6 });
    R.light = { pos: new THREE.Vector3(0, 4.5, -1), color: 0xbfeaff, intensity: 22, range: 18 };
    const g = R.group;
    // skylight panels
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) ceilingLight(g, i * 4.2, 6, k * 4.2 - 1, 2.6, 2.6, panelLightMat);
    // hide the floor under the pool, rebuild it as a frame around the basin
    g.remove(g.children[0]);
    const PX = 4, PZ0 = -3.8, PZ1 = 1.4, D = 1.5;
    const floorPiece = (x0, z0, x1, z1) => { const f = quad(x1 - x0, z1 - z0, white); f.rotation.x = -Math.PI / 2; f.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); g.add(f); };
    floorPiece(-RB, -RB, RB, PZ0); floorPiece(-RB, PZ1, RB, RB); floorPiece(-RB, PZ0, -PX, PZ1); floorPiece(PX, PZ0, RB, PZ1);
    const basinFloor = quad(PX * 2, PZ1 - PZ0, blue); basinFloor.rotation.x = -Math.PI / 2; basinFloor.position.set(0, -D, (PZ0 + PZ1) / 2); g.add(basinFloor);
    const side = (w, x, z, ry) => { const s = quad(w, D, blue); s.position.set(x, -D / 2, z); s.rotation.y = ry; g.add(s); };
    side(PX * 2, 0, PZ0, 0); side(PX * 2, 0, PZ1, Math.PI); side(PZ1 - PZ0, -PX, (PZ0 + PZ1) / 2, Math.PI / 2); side(PZ1 - PZ0, PX, (PZ0 + PZ1) / 2, -Math.PI / 2);
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.5 });
    const edge = (w, d, x, z) => { const e = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), edgeMat); e.position.set(x, 0.03, z); g.add(e); };
    edge(PX * 2 + 0.5, 0.25, 0, PZ0 - 0.125); edge(PX * 2 + 0.5, 0.25, 0, PZ1 + 0.125); edge(0.25, PZ1 - PZ0, -PX - 0.125, (PZ0 + PZ1) / 2); edge(0.25, PZ1 - PZ0, PX + 0.125, (PZ0 + PZ1) / 2);
    const waterMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime;
        void main(){
          vec2 p = vUv * vec2(16.0, 10.0);
          float w = sin(p.x * 1.7 + uTime * 1.3) + sin(p.y * 2.3 - uTime * 1.1) + sin((p.x + p.y) * 1.1 + uTime * 0.7) + sin((p.x - p.y) * 2.9 - uTime * 1.7) * 0.5;
          float c = pow(abs(sin(w * 1.3)), 10.0);
          vec3 col = mix(vec3(0.01, 0.12, 0.2), vec3(0.06, 0.32, 0.42), 0.5 + 0.12 * w) + c * 0.45;
          gl_FragColor = vec4(col, 0.72);
        }`,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(PX * 2, PZ1 - PZ0), waterMat); water.rotation.x = -Math.PI / 2; water.position.set(0, -0.22, (PZ0 + PZ1) / 2); water.userData.dynamic = true; g.add(water);
    obstacleRect(R, -PX - 0.25, PZ0 - 0.25, PX + 0.25, PZ1 + 0.25);
    // dancing caustics on the bottom of the pool
    const causticMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: waterMat.uniforms.uTime },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime;
        float c(vec2 p, float t){ vec2 i = p; float v = 0.0; for (int n = 0; n < 3; n++) { float tt = t * (1.0 - 0.3 * float(n)); i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x)); v += 1.0 / length(vec2(p.x / (sin(i.x + tt) / 0.012), p.y / (cos(i.y + tt) / 0.012))); } v /= 3.0; return pow(clamp(1.17 - pow(v, 1.4), 0.0, 1.0), 8.0); }
        void main(){ float v = c(vUv * vec2(10.0, 6.5) * 1.3, uTime * 0.5); gl_FragColor = vec4(vec3(0.35, 0.75, 0.85) * v * 0.9, 1.0); }`,
    });
    const caustics = new THREE.Mesh(new THREE.PlaneGeometry(PX * 2, PZ1 - PZ0), causticMat); caustics.rotation.x = -Math.PI / 2; caustics.position.set(0, -D + 0.01, (PZ0 + PZ1) / 2); caustics.userData.dynamic = true; g.add(caustics);
    // ladder
    for (const x of [-0.3, 0.3]) {
      const rail = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 8, 24, Math.PI), mats.chrome); rail.position.set(PX - 1.2 + x, 0.3, PZ1 - 0.25); rail.rotation.y = Math.PI / 2; g.add(rail);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, D + 0.3, 8), mats.chrome); leg.position.set(PX - 1.2 + x, -D / 2 + 0.15, PZ1 - 0.05); g.add(leg);
    }
    // diving board
    const dbBase = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.6), edgeMat); dbBase.position.set(0, 0.25, PZ0 - 0.9); g.add(dbBase);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 2.4), new THREE.MeshStandardMaterial({ color: 0x2a6a9a, roughness: 0.5 })); board.position.set(0, 0.53, PZ0 + 0.2); g.add(board);
    obstacleRect(R, -0.4, PZ0 - 1.3, 0.4, PZ0);
    // deck chairs
    const canvasMat = new THREE.MeshStandardMaterial({ color: 0xd84a3a, roughness: 0.9 });
    for (const [x, z, ry] of [[-5.6, 3.8, 0.3], [-4.2, 4.6, 0.1], [5.4, 4.2, -0.3]]) {
      const ch = new THREE.Group(); ch.position.set(x, 0, z); ch.rotation.y = ry; g.add(ch);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 1.2), canvasMat); seat.position.set(0, 0.35, 0); seat.rotation.x = 0.15; ch.add(seat);
      const backr = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.8), canvasMat); backr.position.set(0, 0.7, 0.75); backr.rotation.x = -0.9; ch.add(backr);
      for (const sx of [-0.3, 0.3]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 1.8), mats.brassDark); f.position.set(sx, 0.35, 0.3); f.rotation.x = 0.25; ch.add(f); }
      obstacleCircle(R, x, z, 0.85);
    }
    // a rubber duck, because of course
    const duck = new THREE.Group(); duck.userData.dynamic = true; duck.position.set(-1.5, -0.2, -1); g.add(duck);
    const yellow = new THREE.MeshStandardMaterial({ color: 0xffd21a, roughness: 0.35 });
    const dBody = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), yellow); dBody.scale.set(1.2, 0.85, 1); duck.add(dBody);
    const dHead = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), yellow); dHead.position.set(0.09, 0.11, 0); duck.add(dHead);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.06, 10), new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.4 })); beak.rotation.z = -Math.PI / 2; beak.position.set(0.17, 0.1, 0); duck.add(beak);
    const duckCtl = new Clickable('Rubber duck', 'Click it. You know you want to.', () => 'SQUEAK');
    duckCtl.pick(dBody); duckCtl.pick(dHead);
    duckCtl.listen((evt) => { if (evt === 'click') { audio.beep(1500, 0.05, 0, 0.12); setTimeout(() => audio.beep(1900, 0.08, 0, 0.12), 60); duck.userData.hop = 1; } });
    controls.push(duckCtl);
    updaters.push((dt, t) => {
      waterMat.uniforms.uTime.value = t;
      duck.userData.hop = Math.max(0, (duck.userData.hop || 0) - dt * 2.5);
      duck.position.x = -1.5 + Math.sin(t * 0.12) * 2.2; duck.position.z = -1.2 + Math.cos(t * 0.09) * 1.4;
      duck.position.y = -0.2 + Math.sin(t * 1.6) * 0.015 + Math.sin(duck.userData.hop * Math.PI) * 0.12;
      duck.rotation.y = -t * 0.12 + Math.PI / 2;
    });
  }

  // ------------------------------------------------------------ the light
  // One point light follows you around the wing (fixed light count: no shader recompiles).
  const light = new THREE.PointLight(0xffd8b0, 0, 14, 1.6);
  light.castShadow = false;

  // ------------------------------------------------------------ walkability
  const X0 = cellX(0) - CELL / 2, X1 = cellX(GW - 1) + CELL / 2;
  const Z1 = -ROOM_R + 0.15, Z0 = cellZ(GH - 1) - CELL / 2;
  const RES = 0.1;
  const NX = Math.ceil((X1 - X0) / RES), NZ = Math.ceil((Z1 - Z0) / RES);
  const walk = new Uint8Array(NX * NZ);
  const fill = (x0, z0, x1, z1, v) => {
    const i0 = Math.max(0, Math.floor((Math.min(x0, x1) - X0) / RES)), i1 = Math.min(NX - 1, Math.ceil((Math.max(x0, x1) - X0) / RES));
    const j0 = Math.max(0, Math.floor((Math.min(z0, z1) - Z0) / RES)), j1 = Math.min(NZ - 1, Math.ceil((Math.max(z0, z1) - Z0) / RES));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) walk[j * NX + i] = v;
  };
  const fillCircle = (cx, cz, rad, v) => {
    const i0 = Math.max(0, Math.floor((cx - rad - X0) / RES)), i1 = Math.min(NX - 1, Math.ceil((cx + rad - X0) / RES));
    const j0 = Math.max(0, Math.floor((cz - rad - Z0) / RES)), j1 = Math.min(NZ - 1, Math.ceil((cz + rad - Z0) / RES));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = X0 + i * RES, z = Z0 + j * RES; if ((x - cx) ** 2 + (z - cz) ** 2 <= rad * rad) walk[j * NX + i] = v; }
  };
  const canWalk = (x, z) => {
    const i = Math.round((x - X0) / RES), j = Math.round((z - Z0) / RES);
    if (i < 0 || j < 0 || i >= NX || j >= NZ) return false;
    return walk[j * NX + i] === 1;
  };

  // ------------------------------------------------------------ layout
  let layout = null;
  let layoutSeed = 0;
  const roomAt = []; // [{type, cx, cz, rot, minX..}]

  function toWorld(r, lx, lz) {
    const c = Math.cos(r.rot), s = Math.sin(r.rot);
    return [r.cx + lx * c + lz * s, r.cz - lx * s + lz * c];
  }

  function rebuild(seed) {
    layoutSeed = seed;
    layout = generate(seed);
    // clear old corridor geometry
    corridors.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    corridors.clear();
    walk.fill(0);
    roomAt.length = 0;
    const L = (CELL - CW) / 2;
    const add = (m, x, y, z, rx = 0, ry = 0) => { m.position.set(x, y, z); m.rotation.set(rx, ry, 0, 'YXZ'); corridors.add(m); return m; };
    for (let r = 0; r < GH; r++) for (let c = 0; c < GW; c++) {
      const k = key(c, r);
      if (!layout.reach[k]) continue;
      const lk = layout.links.get(k) || new Set();
      const x = cellX(c), z = cellZ(r);
      add(quad(CW, CW, floorMat, 14.5 / 14), x, 0, z, -Math.PI / 2);
      add(quad(CW, CW, ceilMat, 2), x, CH, z, Math.PI / 2);
      ceilingLight(corridors, x, CH, z, 0.5, 0.5, stripMat);
      fill(x - CW / 2 + PR, z - CW / 2 + PR, x + CW / 2 - PR, z + CW / 2 - PR, 1);
      DIRS.forEach((d, di) => {
        const ry = Math.atan2(d.x, d.z); // a plane rotated by ry faces along d
        if (lk.has(di)) {
          const len = L;
          const ax = x + d.x * (CW / 2 + len / 2), az = z + d.z * (CW / 2 + len / 2);
          const fl = quad(d.x ? len : CW, d.x ? CW : len, floorMat, 14.5 / 14); add(fl, ax, 0, az, -Math.PI / 2);
          const ce = quad(d.x ? len : CW, d.x ? CW : len, ceilMat, 2); add(ce, ax, CH, az, Math.PI / 2);
          // light strip along the arm
          ceilingLight(corridors, ax, CH, az, d.x ? len - 0.3 : 0.16, d.x ? 0.16 : len - 0.3, stripMat);
          // side walls of the arm (face inward)
          for (const sgn of [-1, 1]) {
            const px = -d.z * sgn, pz = d.x * sgn; // perpendicular
            add(quad(len, CH, wallMat), ax + px * (CW / 2), CH / 2, az + pz * (CW / 2), 0, Math.atan2(-px, -pz));
            add(new THREE.Mesh(new THREE.BoxGeometry(d.x ? len : 0.04, 0.03, d.x ? 0.04 : len), glowMat), ax + px * (CW / 2 - 0.03), 0.05, az + pz * (CW / 2 - 0.03));
          }
          const ex = x + d.x * CELL / 2, ez = z + d.z * CELL / 2;
          fill(Math.min(x, ex) - (d.x ? 0 : CW / 2 - PR), Math.min(z, ez) - (d.z ? 0 : CW / 2 - PR), Math.max(x, ex) + (d.x ? 0 : CW / 2 - PR), Math.max(z, ez) + (d.z ? 0 : CW / 2 - PR), 1);
        } else {
          add(quad(CW, CH, wallMat), x + d.x * CW / 2, CH / 2, z + d.z * CW / 2, 0, ry + Math.PI);
          add(new THREE.Mesh(new THREE.BoxGeometry(d.x ? 0.04 : CW, 0.03, d.x ? CW : 0.04), glowMat), x + d.x * (CW / 2 - 0.03), 0.05, z + d.z * (CW / 2 - 0.03));
        }
      });
      // corner posts where walls meet
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new THREE.Mesh(new THREE.BoxGeometry(0.14, CH, 0.14), mats.brassDark), x + sx * (CW / 2 - 0.05), CH / 2, z + sz * (CW / 2 - 0.05));
      // a way-home arrow at junctions
      if (lk.size >= 3 && !(c === EC && r === 0)) {
        const d = DIRS[layout.back[k]];
        const ar = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), arrowMat);
        ar.rotation.order = 'YXZ'; ar.rotation.set(-Math.PI / 2, Math.atan2(-d.x, -d.z), 0);
        ar.position.set(x, 0.015, z); corridors.add(ar);
      }
    }
    // end wall around the inner door, with the way back to the console room
    const ez = WING_Z0;
    // these face -z, toward the corridor
    const endPiece = (x0, x1, y0, y1) => add(quad(x1 - x0, y1 - y0, wallMat), (x0 + x1) / 2, (y0 + y1) / 2, ez, 0, Math.PI);
    endPiece(-CW / 2, -INNER_W / 2, 0, CH); endPiece(INNER_W / 2, CW / 2, 0, CH); endPiece(-INNER_W / 2, INNER_W / 2, INNER_H, CH);
    const home = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.22), plaqueMat('CONSOLE ROOM')); home.position.set(0, INNER_H + 0.38, ez - 0.02); home.rotation.y = Math.PI; corridors.add(home);
    // the tunnel through the console-room wall (jambs fill the sides)
    fill(-LANE, WING_Z0 - 0.5, LANE, Z1, 1);
    // rooms
    for (const room of layout.rooms) {
      const R = rooms[room.type];
      const cx = cellX(room.c0 + 1), cz = cellZ(room.r0 + 1);
      const d = DIRS[room.door.dir];
      const rot = Math.atan2(d.x, d.z);
      R.group.position.set(cx, 0, cz); R.group.rotation.y = rot;
      const ra = { type: room.type, cx, cz, rot, R };
      roomAt.push(ra);
      // floor area, then the doorway, then obstacles
      fill(cx - RB + PR, cz - RB + PR, cx + RB - PR, cz + RB - PR, 1);
      const [ax, az] = toWorld(ra, -CW / 2 + PR, RB - 1); const [bx, bz] = toWorld(ra, CW / 2 - PR, RB + 0.2);
      fill(ax, az, bx, bz, 1);
      for (const o of R.obstacles) {
        if (o.circle) { const [wx, wz] = toWorld(ra, o.cx, o.cz); fillCircle(wx, wz, o.rad + PR, 0); }
        else { const [x0, z0] = toWorld(ra, o.x0 - PR, o.z0 - PR); const [x1, z1] = toWorld(ra, o.x1 + PR, o.z1 + PR); fill(x0, z0, x1, z1, 0); }
      }
    }
    // put every room group in the scene graph once
    for (const R of Object.values(rooms)) R.group.updateMatrixWorld(true);
    mergeStatic(corridors);
  }

  // which room (if any) a world point is in
  const whereIs = (x, z) => {
    for (const ra of roomAt) if (Math.abs(x - ra.cx) < RB && Math.abs(z - ra.cz) < RB) return ra;
    return null;
  };
  const cellOf = (x, z) => {
    const c = Math.round(x / CELL + EC), r = Math.round((WING_Z0 - CELL / 2 - z) / CELL);
    if (c < 0 || r < 0 || c >= GW || r >= GH) return null;
    return { c, r };
  };
  // path length back to the console room, in cells
  const distanceHome = (x, z) => {
    const ra = whereIs(x, z);
    if (ra) { const room = layout.rooms.find((q) => q.type === ra.type); return layout.dist[key(room.door.c, room.door.r)] + 2; }
    const cc = cellOf(x, z);
    if (!cc) return 0;
    return Math.max(0, layout.dist[key(cc.c, cc.r)]);
  };

  rebuild(1 + Math.floor(Math.random() * 1e6));

  // ------------------------------------------------------------ per frame
  const _lp = new THREE.Vector3();
  const alarmCol = new THREE.Color(0xff2a1a), normalStrip = new THREE.Color(0xffd8a8), normalGlow = new THREE.Color(0x3fd8ff);
  function update(dt, t, { player, inWing, alert, grabbed }) {
    for (const u of updaters) u(dt, t);
    for (const c of controls) if (!(c instanceof Spinner)) c.update(dt, grabbed === c);
    // light
    const ra = inWing ? whereIs(player.pos.x, player.pos.z) : null;
    if (inWing) {
      if (ra) {
        _lp.copy(ra.R.light.pos); _lp.applyAxisAngle(new THREE.Vector3(0, 1, 0), ra.rot); _lp.x += ra.cx; _lp.z += ra.cz;
        light.position.lerp(_lp, Math.min(1, dt * 4));
        light.color.set(ra.R.light.color); light.distance = ra.R.light.range;
        light.intensity = damp(light.intensity, ra.R.light.intensity, 4, dt);
      } else {
        _lp.set(player.pos.x, CH - 0.4, player.pos.z);
        light.position.lerp(_lp, Math.min(1, dt * 8));
        light.color.set(0xffd8b0); light.distance = 9;
        light.intensity = damp(light.intensity, 9, 4, dt);
      }
    } else light.intensity = damp(light.intensity, 0, 6, dt);
    // alarm: corridors flash red
    const a = alert ? 0.5 + 0.5 * Math.sin(t * 7) : 0;
    stripMat.emissive.copy(normalStrip).lerp(alarmCol, alert ? 0.85 : 0); stripMat.emissiveIntensity = 2.2 * (alert ? 0.4 + a : 1);
    glowMat.emissive.copy(normalGlow).lerp(alarmCol, alert ? 1 : 0); glowMat.emissiveIntensity = alert ? 0.6 + a * 2 : 1.4;
    arrowMat.color.set(alert ? 0xff5040 : 0x5fe8ff); arrowMat.opacity = alert ? 0.45 + a * 0.5 : 0.55;
    if (inWing && alert) light.color.lerp(alarmCol, 0.5 + a * 0.3);
  }

  // player collision in the wing
  function collide(prev, next) {
    const okPrev = canWalk(prev.x, prev.z);
    if (canWalk(next.x, next.z) || !okPrev) return next;
    if (canWalk(next.x, prev.z)) { next.z = prev.z; return next; }
    if (canWalk(prev.x, next.z)) { next.x = prev.x; return next; }
    next.x = prev.x; next.z = prev.z; return next;
  }

  return {
    group, light, controls, rooms, update, collide, rebuild, whereIs, distanceHome, canWalk,
    get seed() { return layoutSeed; },
    get layout() { return layout; },
    roomPosition(type) { const ra = roomAt.find((q) => q.type === type); return ra ? { x: ra.cx, z: ra.cz, rot: ra.rot } : null; },
  };
}
