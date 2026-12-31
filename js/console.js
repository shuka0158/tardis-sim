// The hexagonal flight console, time rotor, monitor arm and every control on it.
import * as THREE from 'three';
import { Control, Lever, Rotary, Toggle, GuardCover, Button, Plunger, Slider, HoldPlate, Lamp, Gauge } from './controls.js';
import { Display } from './display.js';
import { makeGaugeFace, LabelAtlas } from './textures.js';
import { audio } from './audio.js';
import { clamp, damp } from './util.js';

export const RO = 1.55, RI = 0.6, YO = 0.92, YI = 1.25;
const TILT = Math.atan2(YI - YO, RO - RI);
const SLOPE_LEN = Math.hypot(YI - YO, RO - RI);
const HALF_IN = RI * Math.tan(Math.PI / 6), HALF_OUT = RO * Math.tan(Math.PI / 6);
export const CONSOLE_RADIUS = RO / Math.cos(Math.PI / 6);

export const PANEL_NAMES = ['FLIGHT', 'NAVIGATION', 'CHRONOMETRY', 'SYSTEMS', 'SCANNER', 'TEMPORAL'];

function beam(p1, p2, radius, mat, segs = 12) {
  const d = new THREE.Vector3().subVectors(p2, p1);
  const len = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, segs), mat);
  m.position.copy(p1).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// Swivelling monitor arm: drag sideways to swing it around the rotor column.
class Swivel extends Control {
  constructor(name, opts) {
    super(name, opts);
    this.angle = opts.initial ?? 0; this.vis = this.angle;
    this.arm = opts.arm; this.probe = opts.probe;
  }
  label() { return 'DRAG TO SWIVEL'; }
  grab(ctx) {
    const a0 = this.arm.rotation.y;
    const p0 = Control.screen(ctx, this.probe);
    this.arm.rotation.y = a0 + 0.05;
    const p1 = Control.screen(ctx, this.probe);
    this.arm.rotation.y = a0; this.arm.updateWorldMatrix(true, true);
    const dx = p1.x - p0.x, dy = p1.y - p0.y, l = Math.hypot(dx, dy);
    this.dir = l > 0.5 ? { x: dx / l, y: dy / l } : { x: 1, y: 0 };
    this.pxPerRad = Math.max(l / 0.05, 80);
    this.startPtr = { ...ctx.pointer }; this.startA = this.angle;
    audio.clunk(this.pan(), 0.3);
  }
  drag(ctx) {
    const d = (ctx.pointer.x - this.startPtr.x) * this.dir.x + (ctx.pointer.y - this.startPtr.y) * this.dir.y;
    const prev = this.angle;
    this.angle = this.startA + d / this.pxPerRad;
    if (Math.floor(prev * 6) !== Math.floor(this.angle * 6)) audio.tick(this.pan(), 0.3);
  }
  wheel(delta) { this.angle += delta > 0 ? -0.15 : 0.15; }
  update(dt) { this.vis = damp(this.vis, this.angle, 10, dt); this.arm.rotation.y = this.vis; }
}

export function buildConsole(mats, { scannerMaterial, roomHeight = 7.6 }) {
  const group = new THREE.Group();
  group.name = 'console';
  const controls = {};
  const displays = {};
  const lamps = {};
  const gauges = {};
  const panels = [];
  const updaters = [];
  const atlas = new LabelAtlas();

  // ----------------------------------------------------------------- panels
  const shape = new THREE.Shape();
  const L2 = SLOPE_LEN / 2;
  shape.moveTo(-HALF_OUT + 0.012, -L2); shape.lineTo(HALF_OUT - 0.012, -L2);
  shape.lineTo(HALF_IN - 0.012, L2); shape.lineTo(-HALF_IN + 0.012, L2); shape.closePath();
  const panelGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 });
  panelGeo.rotateX(-Math.PI / 2);
  const rMid = (RO + RI) / 2, yMid = (YO + YI) / 2;
  for (let i = 0; i < 6; i++) {
    const outer = new THREE.Group();
    outer.rotation.y = (i * Math.PI) / 3;
    const inner = new THREE.Group();
    inner.position.set(0, yMid, rMid);
    inner.rotation.x = TILT;
    outer.add(inner);
    const mesh = new THREE.Mesh(panelGeo, mats.consolePanel);
    mesh.position.y = -0.036; mesh.receiveShadow = true; mesh.castShadow = true;
    inner.add(mesh);
    group.add(outer);
    panels.push(inner);
    // panel title plate near outer edge
    const plate = new THREE.Mesh(atlas.plate(PANEL_NAMES[i], 0.34, 0.055, { wide: true, font: 'bold 32px Georgia, serif' }), atlas.material);
    plate.rotation.x = -Math.PI / 2; plate.position.set(0, 0.002, L2 - 0.05);
    inner.add(plate);
  }
  const place = (i, x, z, obj, rotY = 0) => {
    const o = obj.root || obj;
    o.position.set(x, 0, z); o.rotation.y = rotY;
    panels[i].add(o);
    return obj;
  };
  const tag = (i, x, z, text, w = 0.12) => {
    const t = new THREE.Mesh(atlas.plate(text, w, w * 0.19), atlas.material);
    t.rotation.x = -Math.PI / 2; t.position.set(x, 0.0015, z); panels[i].add(t);
    return t;
  };

  // ----------------------------------------------------------------- frame
  const corner = (k, r, y) => {
    const a = (k * Math.PI) / 3 + Math.PI / 6;
    return new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r);
  };
  const cOut = RO / Math.cos(Math.PI / 6), cIn = RI / Math.cos(Math.PI / 6);
  for (let k = 0; k < 6; k++) {
    // ridge between panels
    group.add(beam(corner(k, cIn + 0.02, YI + 0.012), corner(k, cOut + 0.01, YO + 0.012), 0.022, mats.brass, 10));
    // outer rail
    group.add(beam(corner(k - 1, cOut + 0.06, YO - 0.01), corner(k, cOut + 0.06, YO - 0.01), 0.026, mats.brass, 14));
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.038, 20, 14), mats.brass);
    knob.position.copy(corner(k, cOut + 0.06, YO - 0.01)); knob.castShadow = true; group.add(knob);
    // rail standoffs
    for (const f of [0.3, 0.7]) {
      const p = corner(k - 1, cOut + 0.06, YO - 0.01).lerp(corner(k, cOut + 0.06, YO - 0.01), f);
      const q = p.clone().setLength(cOut - 0.04); q.y = YO - 0.03;
      group.add(beam(p, q, 0.009, mats.chrome, 8));
    }
  }
  // lip band below panels
  const lip = new THREE.Mesh(new THREE.CylinderGeometry(cOut + 0.005, cOut - 0.01, 0.09, 6, 1, true), mats.consoleBody);
  lip.rotation.y = Math.PI / 6; lip.position.y = YO - 0.07; lip.castShadow = true; group.add(lip);
  // underside skirt with glowing vents
  const skirtTop = YO - 0.115, skirtBot = 0.42;
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(cOut - 0.01, 0.82, skirtTop - skirtBot, 6, 1, true), mats.consoleBody);
  skirt.rotation.y = Math.PI / 6; skirt.position.y = (skirtTop + skirtBot) / 2; skirt.castShadow = true; skirt.receiveShadow = true;
  group.add(skirt);
  const ventMat = new THREE.MeshStandardMaterial({ color: 0x110805, emissive: 0xff7a24, emissiveIntensity: 2.5, roughness: 0.6 });
  const ventSlope = Math.atan2(cOut - 0.82, skirtTop - skirtBot);
  for (let k = 0; k < 6; k++) {
    const g = new THREE.Group(); g.rotation.y = (k * Math.PI) / 3; group.add(g);
    const apoMid = ((cOut - 0.01 + 0.82) / 2) * Math.cos(Math.PI / 6);
    for (let v = 0; v < 5; v++) {
      const vent = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.24), ventMat);
      vent.position.set(-0.24 + v * 0.12, (skirtTop + skirtBot) / 2, apoMid + 0.012);
      vent.rotation.x = -ventSlope; g.add(vent);
    }
    // structural ribs under the console at each corner
    group.add(beam(corner(k, cOut - 0.05, skirtTop - 0.02), corner(k, 0.95, 0.38), 0.03, mats.brassDark, 10));
  }
  // pedestal
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.7, 0.3, 6), mats.gunmetal);
  ped.rotation.y = Math.PI / 6; ped.position.y = 0.27; ped.castShadow = true; group.add(ped);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.12, 0.12, 6), mats.brassDark);
  plinth.rotation.y = Math.PI / 6; plinth.position.y = 0.06; plinth.receiveShadow = true; plinth.castShadow = true; group.add(plinth);
  const ringGlow = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.012, 8, 6), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x52e6ff, emissiveIntensity: 3 }));
  ringGlow.rotation.x = Math.PI / 2; ringGlow.rotation.z = Math.PI / 6; ringGlow.position.y = 0.125; group.add(ringGlow);

  // ----------------------------------------------------------------- rotor
  const rotor = { group: new THREE.Group(), phase: 0, speed: 0, height: 0, color: new THREE.Color(0x63e8ff), baseColor: new THREE.Color(0x63e8ff), danger: 0 };
  group.add(rotor.group);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(cIn + 0.03, cIn + 0.06, 0.12, 6), mats.brass);
  collar.rotation.y = Math.PI / 6; collar.position.y = YI + 0.03; collar.castShadow = true; group.add(collar);
  const collarTop = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.03, 12, 48), mats.chrome);
  collarTop.rotation.x = Math.PI / 2; collarTop.position.y = YI + 0.09; group.add(collarTop);
  const glassBottom = YI + 0.09, glassTop = 2.95;
  const glassH = glassTop - glassBottom;
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, glassH, 48, 1, true), mats.glassTint);
  glass.position.y = (glassTop + glassBottom) / 2; group.add(glass);
  rotor.glass = glass;
  // glass support struts
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const p1 = new THREE.Vector3(Math.sin(a) * 0.43, glassBottom, Math.cos(a) * 0.43);
    const p2 = new THREE.Vector3(Math.sin(a) * 0.43, glassTop, Math.cos(a) * 0.43);
    group.add(beam(p1, p2, 0.012, mats.brass, 8));
  }
  const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.035, 12, 48), mats.brass);
  topRing.rotation.x = Math.PI / 2; topRing.position.y = glassTop; group.add(topRing);
  // core light column
  rotor.coreMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: rotor.color.clone(), emissiveIntensity: 6 });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, glassH, 16), rotor.coreMat);
  core.position.y = (glassTop + glassBottom) / 2; group.add(core);
  // moving elements: lower set rises, upper set descends
  const elementMat = new THREE.MeshPhysicalMaterial({ color: 0xbfefff, emissive: rotor.color.clone(), emissiveIntensity: 1.2, roughness: 0.1, transparent: true, opacity: 0.85 });
  rotor.elementMat = elementMat;
  const mkTier = (dir) => {
    const g = new THREE.Group();
    for (let t = 0; t < 3; t++) {
      const tier = new THREE.Group();
      tier.position.y = dir * t * 0.2;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22 - t * 0.04, 0.012, 10, 40), mats.brass);
      ring.rotation.x = Math.PI / 2; tier.add(ring);
      for (let s = 0; s < 6; s++) {
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.045 - t * 0.008, 0), elementMat);
        const a = (s / 6) * Math.PI * 2;
        crystal.position.set(Math.cos(a) * (0.22 - t * 0.04), 0, Math.sin(a) * (0.22 - t * 0.04));
        crystal.scale.y = 1.8; tier.add(crystal);
      }
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.1 - t * 0.02, 0.1 - t * 0.02, 0.012, 24), mats.chrome);
      tier.add(disc);
      g.add(tier);
    }
    return g;
  };
  rotor.lower = mkTier(1); rotor.lower.userData.dynamic = true; rotor.lower.position.y = glassBottom + 0.12; rotor.group.add(rotor.lower);
  rotor.upper = mkTier(-1); rotor.upper.userData.dynamic = true; rotor.upper.position.y = glassTop - 0.12; rotor.group.add(rotor.upper);
  rotor.light = new THREE.PointLight(rotor.color.clone(), 6, 9, 1.6);
  rotor.light.position.y = 2.0; group.add(rotor.light);
  // housing above the glass up to the ceiling
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.46, 0.22, 6), mats.brass);
  housing.rotation.y = Math.PI / 6; housing.position.y = glassTop + 0.11; housing.castShadow = true; group.add(housing);
  const shaftTop = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.38, roomHeight - glassTop - 0.22, 6, 1, true), mats.gunmetal);
  shaftTop.rotation.y = Math.PI / 6; shaftTop.position.y = (roomHeight + glassTop + 0.22) / 2; group.add(shaftTop);
  for (let k = 0; k < 6; k++) {
    group.add(beam(corner(k, 0.48, glassTop + 0.22), corner(k, 0.85, roomHeight), 0.025, mats.brass, 8));
  }

  // ----------------------------------------------------------------- monitor
  const monitorArm = new THREE.Group(); monitorArm.userData.dynamic = true; group.add(monitorArm);
  const armRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.025, 12, 48), mats.chrome);
  armRing.rotation.x = Math.PI / 2; armRing.position.y = 2.25; monitorArm.add(armRing);
  const armBar = beam(new THREE.Vector3(0, 2.25, 0.46), new THREE.Vector3(0, 2.1, 1.08), 0.022, mats.chrome);
  monitorArm.add(armBar);
  const yoke = beam(new THREE.Vector3(0, 2.1, 1.08), new THREE.Vector3(0, 1.98, 1.1), 0.02, mats.chrome);
  monitorArm.add(yoke);
  const monitor = new THREE.Group();
  monitor.position.set(0, 1.84, 1.14); monitor.rotation.x = -0.12;
  monitorArm.add(monitor);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.38, 0.14), mats.screenBezel);
  box.position.z = -0.06; box.castShadow = true; monitor.add(box);
  const bezelFront = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.4, 0.02), mats.brassDark);
  bezelFront.position.z = 0.01; monitor.add(bezelFront);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.33), scannerMaterial);
  screen.position.z = 0.0215; monitor.add(screen);
  const screenGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.33), mats.glass);
  screenGlass.position.z = 0.026; monitor.add(screenGlass);
  for (const sx of [-1, 1]) {
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 8, 20, Math.PI), mats.chrome);
    h.position.set(sx * 0.27, 0, 0.01); h.rotation.z = sx * -Math.PI / 2; monitor.add(h);
  }
  const screenLight = null;
  const probe = new THREE.Object3D(); probe.position.set(0, 0, 0.03); monitor.add(probe);
  controls.monitor = new Swivel('Scanner monitor', { mats, arm: monitorArm, probe, hint: 'Drag sideways to swing the scanner around the console.' });
  [box, bezelFront, screen, armBar].forEach((m) => controls.monitor.pick(m));
  monitorArm.rotation.y = 0;

  // =============================================================== CONTROLS
  // ---- Panel 0: FLIGHT
  controls.demat = place(0, 0, 0.1, new Lever('Dematerialisation lever', {
    mats, steps: 2, length: 0.27, handle: 'tbar', weight: 1.6, housingWidth: 0.1, valueNames: ['MATERIALISED', 'DEMATERIALISE'],
    hint: 'Pull toward you to dematerialise. Push away to materialise at the destination.',
  }));
  tag(0, 0, 0.36, 'DEMAT', 0.13);
  controls.handbrake = place(0, 0.42, 0.24, new Lever('Handbrake', {
    mats, steps: 2, length: 0.17, handle: 'grip', handleMat: mats.redPlastic, initial: 1, valueNames: ['RELEASED', 'ENGAGED'],
    minAngle: -0.5, maxAngle: 0.5, hint: 'Must be released before take-off. Engage it again after landing.',
  }));
  tag(0, 0.42, 0.39, 'BRAKE');
  controls.throttle = place(0, -0.42, 0.24, new Lever('Vortex throttle', {
    mats, steps: 10, length: 0.18, handle: 'ball', handleMat: mats.creamPlastic, initial: 3,
    valueNames: Array.from({ length: 10 }, (_, i) => `SPEED ${i + 1}`), minAngle: -0.6, maxAngle: 0.6,
    hint: 'Sets speed through the vortex. Faster costs more energy and shakes the ship harder.',
  }));
  tag(0, -0.42, 0.39, 'THROTTLE');
  controls.doors = place(0, 0.24, -0.2, new Rotary('Door control', {
    mats, mode: 'switch', style: 'chicken', positions: 2, sweep: Math.PI * 0.6, radius: 0.034, valueNames: ['CLOSED', 'OPEN'],
    knobMat: mats.redPlastic, hint: 'Opens and closes the main doors. You can also click the doors themselves.',
  }));
  tag(0, 0.24, -0.1, 'DOORS', 0.1);
  displays.status = place(0, -0.25, -0.22, new Display(mats, { chars: 10, style: 'vfd', width: 0.3, height: 0.05 }));
  lamps.ready = place(0, -0.28, -0.36, new Lamp(mats, 0x3cff6a));
  lamps.brake = place(0, -0.18, -0.36, new Lamp(mats, 0xff3020));
  lamps.door = place(0, -0.08, -0.36, new Lamp(mats, 0xffb020));
  lamps.fuel = place(0, 0.02, -0.36, new Lamp(mats, 0xff3020));
  lamps.alarm = place(0, 0.12, -0.36, new Lamp(mats, 0xff2010));

  // ---- Panel 1: NAVIGATION (spatial coordinates)
  ['X', 'Y', 'Z'].forEach((axis, n) => {
    const x = -0.3 + n * 0.3;
    controls['coord' + axis] = place(1, x, 0.2, new Rotary(`${axis} coordinate dial`, {
      mats, mode: 'continuous', radius: 0.042, stepsPerRev: 40, style: 'knob',
      hint: `Turn to set the galactic ${axis} coordinate (000-999). Scroll for single steps.`,
    }));
    displays['coord' + axis] = place(1, x, -0.03, new Display(mats, { chars: 3, style: 'nixie', width: 0.14, height: 0.07 }));
    tag(1, x, 0.07, `${axis}-AXIS`, 0.1);
  });
  lamps.navLock = place(1, 0.0, -0.28, new Lamp(mats, 0x40c8ff, 0.012));
  tag(1, 0, -0.2, 'COORD LOCK', 0.14);
  controls.navRandom = place(1, -0.3, -0.26, new Button('Randomiser', { mats, radius: 0.017, capMat: mats.yellowPlastic, hint: 'Picks completely random coordinates and time.' }));
  tag(1, -0.3, -0.19, 'RANDOM', 0.1);
  controls.navHome = place(1, 0.3, -0.26, new Button('Home coordinates', { mats, radius: 0.017, capMat: mats.creamPlastic, hint: 'Loads Earth, present day.' }));
  tag(1, 0.3, -0.19, 'HOME', 0.1);

  // ---- Panel 2: CHRONOMETRY (time)
  controls.yearCrank = place(2, -0.36, 0.16, new Rotary('Time vector crank', {
    mats, mode: 'continuous', style: 'wheel', radius: 0.085, stepsPerRev: 20,
    hint: 'Crank to move the target year. Multiplier sets years per click.',
  }));
  tag(2, -0.36, 0.3, 'TIME VECTOR', 0.14);
  controls.yearMult = place(2, -0.06, 0.27, new Rotary('Year multiplier', {
    mats, mode: 'switch', style: 'chicken', positions: 5, radius: 0.03, initial: 2, valueNames: ['×1', '×10', '×100', '×1000', '×10000'],
    hint: 'Years per crank click.',
  }));
  tag(2, -0.06, 0.35, 'MULT', 0.08);
  displays.year = place(2, -0.15, -0.2, new Display(mats, { chars: 8, style: 'nixie', width: 0.4, height: 0.09 }));
  displays.keypad = place(2, 0.32, -0.12, new Display(mats, { chars: 7, style: 'vfd', width: 0.2, height: 0.04 }));
  const keys = [['7', '8', '9', 'X'], ['4', '5', '6', 'Y'], ['1', '2', '3', 'Z'], ['±', '0', 'C', 'T']];
  controls.keys = [];
  keys.forEach((row, ri) => row.forEach((k, ci) => {
    const isAssign = ci === 3;
    const b = place(2, 0.25 + ci * 0.048, -0.04 + ri * 0.048, new Button(`Keypad ${k}`, {
      mats, radius: 0.0135, shape: 'square', text: k, travel: 0.004,
      capMat: isAssign ? mats.redPlastic : (k === 'C' || k === '±') ? mats.yellowPlastic : mats.bakelite,
      hint: isAssign ? `Assign typed number to ${k === 'T' ? 'target YEAR' : k + ' coordinate'}` : 'Type a value, then press X / Y / Z / T to assign it.',
    }));
    b.key = k; controls.keys.push(b);
  }));

  // ---- Panel 3: SYSTEMS
  controls.stabilisers = [];
  lamps.stab = [];
  for (let s = 0; s < 4; s++) {
    const x = -0.42 + s * 0.09;
    const t = place(3, x, 0.26, new Toggle(`Stabiliser ${s + 1}`, { mats, initial: true, tipMat: mats.chrome, hint: 'Stabilisers smooth the flight. Each one off makes turbulence worse.' }));
    controls.stabilisers.push(t);
    lamps.stab.push(place(3, x, 0.17, new Lamp(mats, 0x3cff6a)));
  }
  tag(3, -0.285, 0.36, 'STABILISERS', 0.18);
  controls.shields = place(3, 0.2, 0.24, new Toggle('Shields', { mats, initial: true, tipMat: mats.redPlastic, hint: 'Lift the cover first. Shields absorb power surges in flight.' }));
  controls.shieldCover = place(3, 0.2, 0.24, new GuardCover('Shield cover', { mats, target: controls.shields, hint: 'Click to lift / lower the safety cover.' }));
  tag(3, 0.2, 0.36, 'SHIELDS', 0.1);
  lamps.shields = place(3, 0.2, 0.15, new Lamp(mats, 0x40c8ff));
  controls.antigrav = place(3, 0.36, 0.26, new Toggle('Anti-gravitics', { mats, initial: false, tipMat: mats.yellowPlastic, hint: 'Hover instead of landing on the ground. Counters gravity wells in flight.' }));
  tag(3, 0.36, 0.36, 'ANTI-GRAV', 0.1);
  lamps.antigrav = place(3, 0.36, 0.17, new Lamp(mats, 0xffd020));
  gauges.artron = place(3, -0.27, -0.1, new Gauge(mats, makeGaugeFace('ARTRON', { redFrom: 0, max: 100, unit: 'energy %' }), 0.065));
  gauges.hull = place(3, 0.0, -0.13, new Gauge(mats, makeGaugeFace('HULL', { redFrom: 0, max: 100, unit: 'integrity %' }), 0.065));
  gauges.flux = place(3, 0.27, -0.1, new Gauge(mats, makeGaugeFace('FLUX', { max: 10, major: 5, redFrom: 7, unit: 'vortex' }), 0.065));
  controls.collector = place(3, 0.48, 0.0, new Lever('Artron collector', {
    mats, steps: 2, length: 0.12, handle: 'ball', handleMat: mats.yellowPlastic, valueNames: ['STOWED', 'DEPLOYED'],
    hint: 'Deploy while landed to recharge artron energy. Charges much faster at a temporal rift.',
  }));
  tag(3, 0.48, 0.1, 'COLLECTOR', 0.1);

  // ---- Panel 4: SCANNER
  controls.scanModes = [];
  ['NAV', 'STAT', 'VIEW', 'LOG'].forEach((txt, n) => {
    const b = place(4, -0.27 + n * 0.12, 0.28, new Button(`Scanner ${txt}`, { mats, radius: 0.022, shape: 'square', lampColor: 0x40ffd0, text: txt, hint: 'Switch scanner display mode.' }));
    b.mode = txt; controls.scanModes.push(b);
  });
  tag(4, -0.09, 0.37, 'SCANNER MODE', 0.16);
  controls.listUp = place(4, -0.27, 0.07, new Button('Destination list up', { mats, radius: 0.017, capMat: mats.creamPlastic, text: '▲', hint: 'Scroll the destination databank.' }));
  controls.listDown = place(4, -0.17, 0.07, new Button('Destination list down', { mats, radius: 0.017, capMat: mats.creamPlastic, text: '▼', hint: 'Scroll the destination databank.' }));
  controls.listSelect = place(4, -0.04, 0.07, new Button('Load destination', { mats, radius: 0.02, capMat: mats.redPlastic, text: 'SET', hint: 'Load the highlighted databank entry into the navigation dials.' }));
  tag(4, -0.15, 0.14, 'DATABANK', 0.12);
  controls.dimmer = place(4, 0.4, 0.06, new Slider('Lighting dimmer', { mats, length: 0.18, initial: 0.75, hint: 'Interior lighting level.' }));
  tag(4, 0.4, 0.2, 'LIGHTS', 0.08);
  controls.bell = place(4, -0.34, -0.2, new Button('Alarm bell', { mats, radius: 0.026, shape: 'mushroom', capMat: mats.brass, hint: 'Rings the ship alarm bell.' }));
  tag(4, -0.34, -0.12, 'BELL', 0.08);
  controls.fastReturn = place(4, 0.15, -0.22, new Toggle('Fast return', { mats, initial: false, tipMat: mats.redPlastic, hint: 'Lift the cover and flip to set course for your previous landing.' }));
  controls.fastCover = place(4, 0.15, -0.22, new GuardCover('Fast return cover', { mats, target: controls.fastReturn, hint: 'Click to lift / lower the safety cover.' }));
  tag(4, 0.15, -0.1, 'FAST RETURN', 0.14);
  controls.volume = place(4, -0.1, -0.24, new Rotary('Master volume', { mats, mode: 'switch', positions: 11, sweep: Math.PI * 1.5, radius: 0.026, initial: 8, valueNames: Array.from({ length: 11 }, (_, i) => `${i * 10}%`), hint: 'Sound volume.' }));
  tag(4, -0.1, -0.14, 'VOLUME', 0.08);

  // ---- Panel 5: TEMPORAL
  controls.helmic = place(5, -0.32, 0.2, new Rotary('Helmic regulator', {
    mats, mode: 'switch', style: 'chicken', positions: 6, radius: 0.045, initial: 2,
    valueNames: ['I', 'II', 'III', 'IV', 'V', 'VI'], knobMat: mats.brass,
    hint: 'Must match the drift band shown during flight, or the landing goes off target.',
  }));
  tag(5, -0.32, 0.32, 'HELMIC REG.', 0.13);
  controls.compensator = place(5, 0.0, 0.2, new Plunger('Vortex compensator', { mats, hint: 'Pump it to absorb vortex turbulence.' }));
  tag(5, 0.0, 0.32, 'COMPENSATOR', 0.14);
  controls.telepathic = place(5, 0.33, 0.12, new HoldPlate('Telepathic interface', { mats, hint: 'Press and hold: the ship picks somewhere it thinks you should go.' }));
  tag(5, 0.33, 0.25, 'TELEPATHIC', 0.13);
  // gyroscope ornament (spins faster in flight)
  const gyro = new THREE.Group(); place(5, -0.05, -0.22, gyro);
  const gyroBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.02, 24), mats.brass); gyroBase.position.y = 0.01; gyro.add(gyroBase);
  const g1 = new THREE.Group(); g1.userData.dynamic = true; g1.position.y = 0.09; gyro.add(g1);
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.004, 8, 40), mats.brass); g1.add(ringA);
  const g2 = new THREE.Group(); g1.add(g2);
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.004, 8, 40), mats.copper); ringB.rotation.y = Math.PI / 2; g2.add(ringB);
  const g3 = new THREE.Group(); g2.add(g3);
  const rotorDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.008, 32), mats.chrome); g3.add(rotorDisc);
  const stand = beam(new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(0, 0.03, 0), 0.006, mats.brass); gyro.add(stand);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.09, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), mats.glass); dome.position.y = 0.02; gyro.add(dome);
  const gyroState = { speed: 1 };
  updaters.push((dt) => {
    g1.rotation.y += dt * 0.6 * gyroState.speed;
    g2.rotation.x += dt * 1.1 * gyroState.speed;
    g3.rotation.y += dt * 14 * gyroState.speed;
  });
  displays.drift = place(5, 0.3, -0.18, new Display(mats, { chars: 6, style: 'vfd', width: 0.2, height: 0.045 }));
  tag(5, 0.3, -0.09, 'DRIFT BAND', 0.12);
  lamps.turb = place(5, 0.3, -0.3, new Lamp(mats, 0xff3020, 0.012));


  // ---- Ship comfort / functional extras
  controls.rotorTint = place(0, 0.6, 0.3, new Rotary('Rotor resonance tint', {
    mats, mode: 'switch', style: 'chicken', positions: 5, radius: 0.03, valueNames: ['CYAN', 'AMBER', 'EMERALD', 'VIOLET', 'WHITE'],
    hint: 'Retunes the colour of the time rotor.',
  }));
  tag(0, 0.6, 0.4, 'ROTOR TINT', 0.11);
  controls.gravity = place(0, -0.62, 0.32, new Toggle('Artificial gravity', { mats, initial: true, tipMat: mats.yellowPlastic, hint: 'Interior gravity. Switch off at your own risk.' }));
  lamps.gravity = place(0, -0.62, 0.24, new Lamp(mats, 0x3cff6a));
  tag(0, -0.62, 0.41, 'GRAVITY', 0.09);
  controls.airShell = place(0, -0.56, 0.08, new Toggle('Air shell', { mats, initial: false, tipMat: mats.creamPlastic, hint: 'Keeps the air in when the doors are open in flight.' }));
  lamps.airShell = place(0, -0.56, 0.0, new Lamp(mats, 0x40c8ff));
  tag(0, -0.56, 0.16, 'AIR SHELL', 0.09);
  controls.roundelTint = place(4, 0.62, 0.33, new Rotary('Roundel lighting tint', {
    mats, mode: 'switch', style: 'chicken', positions: 4, radius: 0.028, valueNames: ['WARM', 'DAYLIGHT', 'SEA GREEN', 'VIOLET'],
    hint: 'Changes the colour of the wall roundels.',
  }));
  tag(4, 0.62, 0.42, 'WALL TINT', 0.1);
  controls.scannerPower = place(3, -0.6, 0.3, new Toggle('Scanner power', { mats, initial: true, hint: 'Powers the scanner monitor.' }));
  tag(3, -0.6, 0.39, 'SCANNER', 0.08);
  controls.hum = place(3, -0.6, 0.1, new Toggle('Engine hum', { mats, initial: true, hint: 'Background engine drone on/off.' }));
  tag(3, -0.6, 0.19, 'HUM', 0.06);
  controls.chameleon = place(1, 0.6, 0.33, new Button('Chameleon circuit', { mats, radius: 0.02, capMat: mats.creamPlastic, hint: 'Supposed to disguise the ship’s exterior.' }));
  tag(1, 0.6, 0.41, 'CHAMELEON', 0.1);

  // ---- Auxiliary clusters: every one of these is operable.
  const AUX_NAMES = ['Zeiton flow', 'Dimension dam', 'Orthogonal vector', 'Spatial geometry', 'Fluid link', 'Lock flux', 'Mass compensator',
    'Gravitic anomaliser', 'Thermo-buffer', 'Plasma coil', 'Waveform modulator', 'Rift sensor', 'Comms relay', 'Proximity alarm', 'Time path detector',
    'Field stabiliser', 'Temporal grace', 'Ion damper', 'Chrono-filter', 'Tachyon trap', 'Relative dimension bias', 'Reality anchor', 'Vortex sensor',
    'Isomorphic lock', 'Polarity reverser', 'Synchronic feedback', 'Quantum ballast', 'Phase inverter', 'Navigation buffer', 'Conceptual geometer'];
  let auxN = 0;
  const auxName = () => AUX_NAMES[auxN++ % AUX_NAMES.length];
  controls.aux = [];
  lamps.aux = [];
  const auxToggles = (pi, x0, z, n, dx = 0.065, label) => {
    for (let k = 0; k < n; k++) {
      const x = x0 + k * dx;
      const name = auxName();
      const tg = place(pi, x, z, new Toggle(name, { mats, initial: Math.random() > 0.5, tipMat: [mats.chrome, mats.redPlastic, mats.creamPlastic][k % 3], hint: 'Auxiliary system.' }));
      const lp = place(pi, x, z - 0.075, new Lamp(mats, [0x3cff6a, 0xffb020, 0x40c8ff][k % 3], 0.007));
      tg.listen((evt, v) => { if (evt === 'change') lp.set(v ? 'on' : 'off'); });
      lp.set(tg.on ? 'on' : 'off');
      controls.aux.push(tg); lamps.aux.push(lp);
    }
    if (label) tag(pi, x0 + ((n - 1) * dx) / 2, z + 0.085, label, 0.12);
  };
  const auxButtons = (pi, x0, z, n, dx = 0.055, label) => {
    const caps = [mats.redPlastic, mats.yellowPlastic, mats.creamPlastic, mats.bakelite, mats.brass];
    for (let k = 0; k < n; k++) {
      const b = place(pi, x0 + k * dx, z, new Button(auxName(), { mats, radius: 0.014, capMat: caps[k % caps.length], hint: 'Auxiliary system.' }));
      b.listen((evt) => { if (evt === 'press') audio.beep(500 + k * 140 + pi * 40, 0.07, b.pan(), 0.08); });
      controls.aux.push(b);
    }
    if (label) tag(pi, x0 + ((n - 1) * dx) / 2, z + 0.06, label, 0.12);
  };
  const auxKnobs = (pi, x0, z, n, dx = 0.085, label) => {
    for (let k = 0; k < n; k++) {
      controls.aux.push(place(pi, x0 + k * dx, z, new Rotary(auxName(), { mats, mode: 'continuous', radius: 0.022, stepsPerRev: 24, hint: 'Auxiliary trim.' })));
    }
    if (label) tag(pi, x0 + ((n - 1) * dx) / 2, z + 0.07, label, 0.12);
  };
  auxButtons(0, 0.42, -0.06, 4, 0.05, 'AUX');
  auxKnobs(1, -0.58, 0.33, 2, 0.085, 'FINE VECTOR');
  auxButtons(1, -0.12, 0.4, 5, 0.06);
  auxToggles(2, 0.48, 0.3, 3, 0.07, 'TEMPORAL GRACE');
  auxKnobs(2, 0.2, -0.32, 2, 0.08);
  auxToggles(3, 0.08, 0.1, 4, 0.06);
  auxButtons(4, 0.3, -0.3, 3, 0.055);
  auxToggles(5, -0.55, -0.02, 3, 0.07, 'TACHYON');
  auxKnobs(5, 0.55, 0.3, 2, 0.08, 'TRIM');
  auxButtons(5, -0.36, -0.3, 4, 0.05);

  // label everything with panel/pan info for audio
  const controlList = [];
  const collect = (c) => { if (Array.isArray(c)) c.forEach(collect); else if (c instanceof Control) controlList.push(c); };
  Object.values(controls).forEach(collect);

  // ----------------------------------------------------------------- update
  const lampList = [];
  Object.values(lamps).forEach((l) => (Array.isArray(l) ? lampList.push(...l) : lampList.push(l)));
  const displayList = Object.values(displays);
  const gaugeList = Object.values(gauges);

  function update(dt, t, dragging) {
    for (const c of controlList) c.update(dt, dragging === c);
    for (const l of lampList) l.update(dt, t);
    for (const d of displayList) d.update(dt, t);
    for (const g of gaugeList) g.update(dt, t);
    for (const u of updaters) u(dt, t);
    // rotor animation
    rotor.phase += dt * rotor.speed * 2.4;
    const h = rotor.speed > 0.01 ? (Math.sin(rotor.phase) * 0.5 + 0.5) : rotor.height * 0.97;
    rotor.height = damp(rotor.height, h * clamp(rotor.speed, 0, 1), 6, dt);
    rotor.lower.position.y = glassBottom + 0.12 + rotor.height * 0.42;
    rotor.upper.position.y = glassTop - 0.12 - rotor.height * 0.42;
    rotor.lower.rotation.y += dt * (0.15 + rotor.speed * 1.4);
    rotor.upper.rotation.y -= dt * (0.15 + rotor.speed * 1.4);
    const base = rotor.baseColor.clone().lerp(new THREE.Color(0xff3a1a), rotor.danger);
    const pulse = 0.65 + rotor.height * 0.9 + Math.sin(t * 2) * 0.05;
    rotor.coreMat.emissive.copy(base); rotor.coreMat.emissiveIntensity = 1.2 + pulse * 2.2;
    elementMat.emissive.copy(base); elementMat.emissiveIntensity = 0.4 + pulse * 1.1;
    rotor.light.color.copy(base); rotor.light.intensity = 3 + pulse * 7;
    gyroState.speed = 1 + rotor.speed * 6;
  }

  // world-space points on each panel (for sparks)
  const panelPoint = (i, x = 0, z = 0) => { panels[i].updateWorldMatrix(true, false); return new THREE.Vector3(x, 0.03, z).applyMatrix4(panels[i].matrixWorld); };

  return { group, controls, controlList, displays, lamps, gauges, rotor, panels, update, panelPoint, ventMat, ringGlow, screenLight, monitorArm };
}
