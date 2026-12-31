// Interactive console controls. Every control owns its geometry, reacts to
// pointer drag/click/wheel through screen-space projection (so it feels right
// from any viewing angle) and animates with damped motion.
import * as THREE from 'three';
import { audio } from './audio.js';
import { clamp, damp } from './util.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

function screenAngle(p, c) { return Math.atan2(p.y - c.y, p.x - c.x); }
function wrapPi(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }

export class Control {
  constructor(name, opts = {}) {
    this.name = name;
    this.id = opts.id || name;
    this.hint = opts.hint || '';
    this.root = new THREE.Group();
    this.root.name = name;
    this.pickables = [];
    this.listeners = [];
    this.locked = false;
    this._pan = 0;
    this.mats = opts.mats;
  }
  pick(mesh) { mesh.userData.control = this; this.pickables.push(mesh); return mesh; }
  listen(fn) { this.listeners.push(fn); return this; }
  emit(evt, data) { for (const l of this.listeners) l(evt, data, this); }
  pan() { return this._pan; }
  label() { return ''; }
  grab() {}
  drag() {}
  release() {}
  wheel() {}
  update() {}
  // Project a point in the local space of obj to screen pixels using ctx.
  static screen(ctx, obj, local = _v2.set(0, 0, 0)) {
    obj.updateWorldMatrix(true, false);
    _v.copy(local).applyMatrix4(obj.matrixWorld);
    return ctx.project(_v);
  }
}

// ---------------------------------------------------------------------------
// LEVER: rotates about local X. steps = number of detent positions (>=2).
export class Lever extends Control {
  constructor(name, opts) {
    super(name, opts);
    const m = opts.mats;
    this.steps = opts.steps ?? 2;
    this.minA = opts.minAngle ?? -0.55;
    this.maxA = opts.maxAngle ?? 0.55;
    this.length = opts.length ?? 0.22;
    this.index = opts.initial ?? 0;
    this.value = this.index / (this.steps - 1);
    this.raw = this.value;
    this.vis = this.value;
    this.valueNames = opts.valueNames || null;
    this.weight = opts.weight ?? 1;
    this.momentary = opts.momentary ?? null; // index it springs back to

    // housing with slot
    const hw = opts.housingWidth ?? 0.07, hl = opts.housingLength ?? this.length * 1.05;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(hw, 0.03, hl), m.gunmetal);
    housing.position.y = 0.015; housing.castShadow = true; housing.receiveShadow = true;
    this.root.add(housing);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(hw * 0.28, 0.002, hl * 0.86), m.blackMetal);
    slot.position.y = 0.0305; this.root.add(slot);
    const trimGeo = new THREE.BoxGeometry(hw * 1.12, 0.008, hl * 1.06);
    const trim = new THREE.Mesh(trimGeo, m.brass); trim.position.y = 0.004; this.root.add(trim);
    // notch marks
    for (let i = 0; i < this.steps; i++) {
      const a = this.minA + (this.maxA - this.minA) * (i / (this.steps - 1));
      const mark = new THREE.Mesh(new THREE.BoxGeometry(hw * 0.75, 0.002, 0.003), m.brass);
      mark.position.set(0, 0.031, Math.sin(a) * hl * 0.43);
      this.root.add(mark);
    }
    this.pivot = new THREE.Group(); this.pivot.userData.dynamic = true;
    this.pivot.position.y = 0.02;
    this.root.add(this.pivot);
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, hw * 0.9, 16), m.chrome);
    axle.rotation.z = Math.PI / 2; this.pivot.add(axle);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.009, this.length, 16), m.chrome);
    rod.position.y = this.length / 2; rod.castShadow = true; this.pivot.add(rod);
    let handle;
    const hs = opts.handle || 'ball';
    if (hs === 'ball') {
      handle = new THREE.Mesh(new THREE.SphereGeometry(0.024, 32, 20), opts.handleMat || m.bakelite);
    } else if (hs === 'grip') {
      handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.075, 24), opts.handleMat || m.bakeliteKnurl);
    } else { // T-bar
      handle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.12, 20), opts.handleMat || m.redPlastic);
      handle.rotation.z = Math.PI / 2;
      const caps = [-1, 1].map((s) => { const c = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 16, 10), m.chrome); c.position.x = s * 0.06; return c; });
      caps.forEach((c) => this.pivot.add(c)); this.capMeshes = caps;
    }
    handle.position.y = this.length + (hs === 'grip' ? 0.03 : 0);
    handle.castShadow = true;
    if (this.capMeshes) this.capMeshes.forEach((c) => { c.position.y = handle.position.y; this.pick(c); });
    this.pivot.add(handle);
    this.handle = handle;
    this.pick(handle); this.pick(rod);
    this.tipLocal = new THREE.Vector3(0, this.length, 0);
    this._applyAngle(this.vis);
  }
  angleOf(v) { return this.minA + (this.maxA - this.minA) * v; }
  _applyAngle(v) { this.pivot.rotation.x = this.angleOf(v); }
  label() {
    if (this.valueNames) return this.valueNames[this.index];
    return this.steps > 2 ? `${this.index}` : (this.index ? 'ON' : 'OFF');
  }
  set(index, silent = false) {
    index = clamp(Math.round(index), 0, this.steps - 1);
    const changed = index !== this.index;
    this.index = index; this.value = this.raw = index / (this.steps - 1);
    if (changed && !silent) this.emit('change', index);
  }
  grab(ctx) {
    if (this.locked) { this._lockedGrab = true; return; }
    this._lockedGrab = false;
    // measure screen direction of motion
    const a0 = this.pivot.rotation.x;
    const p0 = Control.screen(ctx, this.pivot, this.tipLocal);
    this.pivot.rotation.x = a0 + 0.05;
    const p1 = Control.screen(ctx, this.pivot, this.tipLocal);
    this.pivot.rotation.x = a0;
    this.pivot.updateWorldMatrix(true, false);
    const dx = p1.x - p0.x, dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) { this.dir = { x: 0, y: -1 }; this.pxPerRad = 200; }
    else { this.dir = { x: dx / len, y: dy / len }; this.pxPerRad = len / 0.05; }
    this.startRaw = this.raw;
    this.startPtr = { ...ctx.pointer };
    audio.tick(this.pan(), 0.5);
  }
  drag(ctx) {
    if (this._lockedGrab) return;
    const d = (ctx.pointer.x - this.startPtr.x) * this.dir.x + (ctx.pointer.y - this.startPtr.y) * this.dir.y;
    const range = this.maxA - this.minA;
    const raw = clamp(this.startRaw + d / this.pxPerRad / range, 0, 1);
    this.raw = raw;
    const idx = Math.round(raw * (this.steps - 1));
    if (idx !== this.index) {
      this.index = idx;
      if (this.steps > 2) audio.tick(this.pan(), 0.7);
      this.emit('change', idx);
    }
  }
  release() {
    if (this._lockedGrab) { this.emit('locked'); audio.clunk(this.pan(), 0.4); return; }
    const prev = this.value;
    this.value = this.raw = this.index / (this.steps - 1);
    if (this.momentary !== null && this.index !== this.momentary) {
      this.emit('pulse', this.index);
      this.index = this.momentary; this.value = this.raw = this.index / (this.steps - 1);
      this.emit('change', this.index);
    }
    if (prev !== this.value || this.steps === 2) audio.clunk(this.pan(), this.weight);
  }
  wheel(delta) {
    if (this.locked) return;
    this.set(this.index + (delta > 0 ? -1 : 1));
    this.raw = this.value;
    audio.clunk(this.pan(), this.weight * 0.6);
  }
  update(dt, dragging) {
    const target = dragging ? this.raw : this.value;
    this.vis = damp(this.vis, target, dragging ? 30 : 16, dt);
    this._applyAngle(this.vis);
  }
}

// ---------------------------------------------------------------------------
// ROTARY: knob/dial rotating about local Y.
// mode 'continuous': unlimited turns; emits 'step' with +/-1 every 360/stepsPerRev deg.
// mode 'switch': N positions spread over sweep angle; emits 'change' with index.
export class Rotary extends Control {
  constructor(name, opts) {
    super(name, opts);
    const m = opts.mats;
    this.mode = opts.mode || 'continuous';
    this.radius = opts.radius ?? 0.035;
    this.stepsPerRev = opts.stepsPerRev ?? 36;
    this.positions = opts.positions ?? 6;
    this.sweep = opts.sweep ?? Math.PI * 1.25;
    this.index = opts.initial ?? 0;
    this.valueNames = opts.valueNames || null;
    this.formatter = opts.formatter || null;
    this.angle = this.mode === 'switch' ? this._angleOfIndex(this.index) : 0;
    this.visAngle = this.angle;
    this.accum = 0;

    const r = this.radius;
    const style = this.style = opts.style || 'knob';
    // bezel ring with scale marks
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.45, r * 1.55, 0.006, 48), m.brass);
    bezel.position.y = 0.003; bezel.receiveShadow = true; this.root.add(bezel);
    const marks = this.mode === 'switch' ? this.positions : 24;
    for (let i = 0; i < marks; i++) {
      const a = this.mode === 'switch' ? this._angleOfIndex(i) : (i / marks) * Math.PI * 2;
      const mk = new THREE.Mesh(new THREE.BoxGeometry(0.0025, 0.0015, r * 0.28), this.mode === 'switch' ? m.creamPlastic : m.blackMetal);
      mk.position.set(Math.sin(a) * r * 1.3, 0.0065, Math.cos(a) * r * 1.3);
      mk.rotation.y = a; this.root.add(mk);
    }
    this.spin = new THREE.Group(); this.spin.userData.dynamic = true; this.spin.position.y = 0.006; this.root.add(this.spin);
    if (style === 'knob') {
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.2, r * 0.25, 40), m.chrome);
      skirt.position.y = r * 0.125; this.spin.add(skirt);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r, r * 0.8, 40), m.bakeliteKnurl);
      body.position.y = r * 0.25 + r * 0.4; body.castShadow = true; this.spin.add(body);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r * 0.88, r * 0.12, 40), m.brass);
      cap.position.y = r * 1.11; this.spin.add(cap);
      const pointer = new THREE.Mesh(new THREE.BoxGeometry(r * 0.12, r * 0.06, r * 0.75), m.creamPlastic);
      pointer.position.set(0, r * 1.18, r * 0.42); this.spin.add(pointer);
      this.pick(body); this.pick(cap); this.pick(skirt);
    } else if (style === 'chicken') { // pointer-shaped rotary switch knob
      const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.75, r * 0.85, r * 0.35, 32), m.bakelite);
      base.position.y = r * 0.175; this.spin.add(base);
      const shape = new THREE.Shape();
      shape.moveTo(-r * 0.3, -r * 0.55); shape.lineTo(r * 0.3, -r * 0.55); shape.lineTo(r * 0.14, r * 1.2); shape.lineTo(-r * 0.14, r * 1.2); shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: r * 0.55, bevelEnabled: true, bevelSize: r * 0.06, bevelThickness: r * 0.06, bevelSegments: 3 });
      geo.rotateX(-Math.PI / 2); geo.rotateY(Math.PI);
      const fin = new THREE.Mesh(geo, opts.knobMat || m.bakelite);
      fin.position.y = r * 0.3; fin.castShadow = true; this.spin.add(fin);
      const line = new THREE.Mesh(new THREE.BoxGeometry(r * 0.08, r * 0.02, r * 1.2), m.creamPlastic);
      line.position.set(0, r * 0.98, r * 0.45); this.spin.add(line);
      this.pick(base); this.pick(fin);
    } else if (style === 'wheel') { // spoked brass handwheel
      const rim = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.09, 14, 56), m.brass);
      rim.rotation.x = Math.PI / 2; rim.position.y = r * 0.35; rim.castShadow = true; this.spin.add(rim);
      for (let i = 0; i < 5; i++) {
        const arm = new THREE.Group(); arm.rotation.y = (i / 5) * Math.PI * 2; arm.position.y = r * 0.35;
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.04, r * 0.05, r, 10), m.brass);
        sp.rotation.z = Math.PI / 2; sp.position.x = r / 2;
        arm.add(sp); this.spin.add(arm);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.18, r * 0.22, r * 0.4, 24), m.chrome);
      hub.position.y = r * 0.3; this.spin.add(hub);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.08, r * 0.08, r * 0.55, 16), m.bakelite);
      grip.position.set(0, r * 0.65, r); grip.castShadow = true; this.spin.add(grip);
      this.pick(rim); this.pick(hub); this.pick(grip);
      [rim, hub, grip].forEach((x) => (x.userData.bigTarget = true));
    }
    this._applyAngle(this.visAngle);
  }
  _angleOfIndex(i) {
    if (this.positions <= 1) return 0;
    return -this.sweep / 2 + this.sweep * (i / (this.positions - 1));
  }
  _applyAngle(a) { this.spin.rotation.y = -a; }
  label() {
    if (this.formatter) return this.formatter(this);
    if (this.mode === 'switch') return this.valueNames ? this.valueNames[this.index] : String(this.index + 1);
    return '';
  }
  set(index, silent = false) {
    if (this.mode !== 'switch') return;
    index = clamp(index, 0, this.positions - 1);
    const changed = index !== this.index;
    this.index = index; this.angle = this._angleOfIndex(index);
    if (changed && !silent) this.emit('change', index);
  }
  // Visual spin for continuous dials set programmatically.
  nudge(steps) { this.angle += (steps * Math.PI * 2) / this.stepsPerRev; }
  _rotSign(ctx) {
    const c = Control.screen(ctx, this.root, new THREE.Vector3(0, 0, 0));
    const a = Control.screen(ctx, this.root, new THREE.Vector3(0, 0, this.radius));
    const b = Control.screen(ctx, this.root, new THREE.Vector3(Math.sin(0.1) * this.radius, 0, Math.cos(0.1) * this.radius));
    // our rotation is spin.rotation.y = -angle, so increasing angle moves the
    // point from local +z toward local -x
    const bb = Control.screen(ctx, this.root, new THREE.Vector3(-Math.sin(0.1) * this.radius, 0, Math.cos(0.1) * this.radius));
    void b;
    return Math.sign(wrapPi(screenAngle(bb, c) - screenAngle(a, c))) || 1;
  }
  grab(ctx) {
    if (this.locked) { this._lockedGrab = true; return; }
    this._lockedGrab = false;
    this.center = Control.screen(ctx, this.root, new THREE.Vector3(0, 0.01, 0));
    this.sign = this._rotSign(ctx);
    this.lastA = screenAngle(ctx.pointer, this.center);
    this.lastPtr = { ...ctx.pointer };
    this.lastDist = 0;
    this.dragAngle = this.angle;
    // screen radius of the knob decides when a gesture counts as "circling"
    const rim = Control.screen(ctx, this.root, new THREE.Vector3(this.radius, 0, 0));
    this.circleR = Math.max(this.style === 'wheel' ? 12 : 16, Math.hypot(rim.x - this.center.x, rim.y - this.center.y) * 1.05);
  }
  drag(ctx) {
    if (this._lockedGrab) return;
    const dist = Math.hypot(ctx.pointer.x - this.center.x, ctx.pointer.y - this.center.y);
    const a = screenAngle(ctx.pointer, this.center);
    let dA;
    if (dist > this.circleR && this.lastDist > this.circleR) dA = wrapPi(a - this.lastA) * this.sign; // circling
    else dA = ((ctx.pointer.x - this.lastPtr.x) - (ctx.pointer.y - this.lastPtr.y)) * 0.02; // up/right = clockwise
    this.lastA = a; this.lastDist = dist; this.lastPtr = { ...ctx.pointer };
    this._rotateBy(dA);
  }
  _rotateBy(dA) {
    if (this.mode === 'switch') {
      this.dragAngle = clamp(this.dragAngle + dA, -this.sweep / 2 - 0.1, this.sweep / 2 + 0.1);
      const idx = clamp(Math.round(((this.dragAngle + this.sweep / 2) / this.sweep) * (this.positions - 1)), 0, this.positions - 1);
      if (idx !== this.index) { this.index = idx; audio.clunk(this.pan(), 0.35); this.emit('change', idx); }
      this.angle = this._angleOfIndex(this.index);
    } else {
      this.angle += dA;
      this.accum += dA;
      const stepA = (Math.PI * 2) / this.stepsPerRev;
      while (this.accum >= stepA) { this.accum -= stepA; this.emit('step', 1); audio.ratchet(this.pan()); }
      while (this.accum <= -stepA) { this.accum += stepA; this.emit('step', -1); audio.ratchet(this.pan()); }
    }
  }
  release() { if (this._lockedGrab) this.emit('locked'); }
  wheel(delta) {
    if (this.locked) return;
    if (this.mode === 'switch') { this.set(this.index + (delta > 0 ? -1 : 1)); audio.clunk(this.pan(), 0.35); }
    else { const s = delta > 0 ? -1 : 1; this.angle += (s * Math.PI * 2) / this.stepsPerRev; this.emit('step', s); audio.ratchet(this.pan()); }
  }
  update(dt) {
    this.visAngle = damp(this.visAngle, this.angle, 25, dt);
    this._applyAngle(this.visAngle);
  }
}

// ---------------------------------------------------------------------------
// TOGGLE: bat-handle toggle switch flipping about local X.
export class Toggle extends Control {
  constructor(name, opts) {
    super(name, opts);
    const m = opts.mats;
    this.on = opts.initial ?? false;
    this.vis = this.on ? 1 : 0;
    this.onLabel = opts.onLabel || 'ON';
    this.offLabel = opts.offLabel || 'OFF';
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.045), m.chrome);
    plate.position.y = 0.002; this.root.add(plate);
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.008, 6), m.chrome);
    nut.position.y = 0.008; this.root.add(nut);
    this.pivot = new THREE.Group(); this.pivot.userData.dynamic = true; this.pivot.position.y = 0.01; this.root.add(this.pivot);
    const bat = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0028, 0.034, 12), m.chrome);
    bat.position.y = 0.017; bat.castShadow = true; this.pivot.add(bat);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 16, 10), opts.tipMat || m.chrome);
    tip.position.y = 0.035; this.pivot.add(tip);
    this.pick(bat); this.pick(tip); this.pick(nut); this.pick(plate);
    // bigger invisible hit area for usability
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.05, 0.05), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.025; this.root.add(hit); this.pick(hit);
    this._apply();
  }
  _apply() { this.pivot.rotation.x = (this.vis * 2 - 1) * 0.42; }
  label() { return this.on ? this.onLabel : this.offLabel; }
  set(v, silent = false) {
    v = !!v; if (v === this.on) return;
    this.on = v; if (!silent) this.emit('change', v);
  }
  grab(ctx) {
    this.startPtr = { ...ctx.pointer }; this._flipped = false;
    if (this.locked) { this._lockedGrab = true; return; }
    this._lockedGrab = false;
    const p0 = Control.screen(ctx, this.pivot, new THREE.Vector3(0, 0.035, 0));
    this.pivot.rotation.x += 0.1;
    const p1 = Control.screen(ctx, this.pivot, new THREE.Vector3(0, 0.035, 0));
    this.pivot.rotation.x -= 0.1; this.pivot.updateWorldMatrix(true, false);
    const dx = p1.x - p0.x, dy = p1.y - p0.y, l = Math.hypot(dx, dy) || 1;
    this.dir = { x: dx / l, y: dy / l };
  }
  drag(ctx) {
    if (this._lockedGrab || this._flipped) return;
    const d = (ctx.pointer.x - this.startPtr.x) * this.dir.x + (ctx.pointer.y - this.startPtr.y) * this.dir.y;
    if (d > 10 && !this.on) { this._flip(true); }
    else if (d < -10 && this.on) { this._flip(false); }
  }
  _flip(v) { this._flipped = true; this.on = v; audio.toggle(this.pan(), v); this.emit('change', v); }
  release(ctx) {
    if (this._lockedGrab) { this.emit('locked'); audio.tick(this.pan(), 0.4); return; }
    const moved = Math.hypot(ctx.pointer.x - this.startPtr.x, ctx.pointer.y - this.startPtr.y);
    if (!this._flipped && moved < 8) this._flip(!this.on);
  }
  wheel(delta) { if (!this.locked) { const v = delta < 0; if (v !== this.on) this._flip(v); } }
  update(dt) { this.vis = damp(this.vis, this.on ? 1 : 0, 40, dt); this._apply(); }
}

// ---------------------------------------------------------------------------
// GUARD COVER: hinged flip-up safety cover. Opens/closes on click; when closed
// it locks the control it protects.
export class GuardCover extends Control {
  constructor(name, opts) {
    super(name, opts);
    const m = opts.mats;
    this.open = false; this.vis = 0;
    this.target = opts.target; this.target.locked = true;
    this.hinge = new THREE.Group(); this.hinge.userData.dynamic = true; this.hinge.position.set(0, 0.004, -0.032); this.root.add(this.hinge);
    const lidMat = new THREE.MeshPhysicalMaterial({ color: 0xc81d12, roughness: 0.2, transparent: true, opacity: 0.78, clearcoat: 1, depthWrite: false });
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.05, 0.068), lidMat);
    lid.position.set(0, 0.025, 0.034); lid.castShadow = true; this.hinge.add(lid);
    const hingeBar = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 10), m.chrome);
    hingeBar.rotation.z = Math.PI / 2; this.hinge.add(hingeBar);
    // stripes
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.047, 0.003, 0.012), m.yellowPlastic);
    stripe.position.set(0, 0.051, 0.05); this.hinge.add(stripe);
    this.pick(lid); this.pick(stripe);
    this.lid = lid;
  }
  label() { return this.open ? 'COVER OPEN' : 'COVER CLOSED'; }
  release(ctx) {
    void ctx;
    this.open = !this.open; this.target.locked = !this.open;
    audio.click(this.pan(), 0.6); audio.clunk(this.pan(), 0.3);
    if (!this.open && this.target.on !== undefined && this.target.on && this.closeForcesOff) this.target.set(false);
    // lid must not block picking the switch when open
    this.lid.userData.control = this;
    this.emit('change', this.open);
  }
  update(dt) {
    this.vis = damp(this.vis, this.open ? 1 : 0, 12, dt);
    this.hinge.rotation.x = -this.vis * 1.9;
  }
}

// ---------------------------------------------------------------------------
// BUTTON: momentary push button (optionally illuminated).
export class Button extends Control {
  constructor(name, opts) {
    super(name, opts);
    const m = opts.mats;
    this.r = opts.radius ?? 0.016;
    this.pressed = false; this.vis = 0;
    this.travel = opts.travel ?? 0.006;
    this.lampColor = opts.lampColor ?? null;
    this.text = opts.text || '';
    const bez = new THREE.Mesh(new THREE.CylinderGeometry(this.r * 1.35, this.r * 1.45, 0.008, 32), opts.bezelMat || m.chrome);
    bez.position.y = 0.004; this.root.add(bez);
    this.cap = new THREE.Group(); this.cap.userData.dynamic = true; this.cap.position.y = 0.008; this.root.add(this.cap);
    let capMat = opts.capMat || m.redPlastic;
    if (this.lampColor !== null) { capMat = m.makeLamp(this.lampColor, 0.6); this.lampMat = capMat; }
    const shape = opts.shape || 'round';
    let cap;
    if (shape === 'mushroom') {
      cap = new THREE.Mesh(new THREE.SphereGeometry(this.r * 1.3, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
      cap.scale.y = 0.6; cap.position.y = 0.012;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(this.r * 0.7, this.r * 0.7, 0.014, 24), m.chrome);
      stem.position.y = 0.006; this.cap.add(stem); this.pick(stem);
    } else if (shape === 'square') {
      cap = new THREE.Mesh(new THREE.BoxGeometry(this.r * 1.7, 0.012, this.r * 1.7), capMat); cap.position.y = 0.006;
    } else {
      cap = new THREE.Mesh(new THREE.CylinderGeometry(this.r, this.r * 1.02, 0.012, 32), capMat); cap.position.y = 0.006;
    }
    cap.castShadow = true;
    this.cap.add(cap); this.pick(cap); this.pick(bez);
    if (this.text) {
      const lbl = new THREE.Mesh(new THREE.PlaneGeometry(this.r * 1.6, this.r * 0.8), m.makeLabel(this.text, { w: 128, h: 64, bg: '#00000000', fg: '#f4ead2', font: 'bold 40px Arial' }));
      lbl.material.transparent = true; lbl.material.alphaTest = 0.1;
      lbl.rotation.x = -Math.PI / 2; lbl.position.y = (shape === 'square' ? 0.0125 : 0.0125);
      this.cap.add(lbl);
    }
  }
  label() { return this.text || ''; }
  grab() { this.pressed = true; audio.click(this.pan(), 1.1); this.emit('press'); }
  release() { if (this.pressed) { this.pressed = false; audio.click(this.pan(), 0.8); this.emit('release'); } }
  wheel() {}
  setLamp(intensity) { if (this.lampMat) this.lampMat.emissiveIntensity = intensity; }
  update(dt) {
    this.vis = damp(this.vis, this.pressed ? 1 : 0, 40, dt);
    this.cap.position.y = 0.008 - this.vis * this.travel;
  }
}

// ---------------------------------------------------------------------------
// PLUNGER: T-handle pump rod pushed down along local Y, springs back.
export class Plunger extends Control {
  constructor(name, opts) {
    super(name, opts);
    const m = opts.mats;
    this.travel = opts.travel ?? 0.07;
    this.depth = 0; this.raw = 0;
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.07, 32, 1, true), m.brass);
    cyl.position.y = 0.035; cyl.castShadow = true; this.root.add(cyl);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.065, 24, 1, true), m.glass);
    glass.position.y = 0.035; this.root.add(glass);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.005, 10, 32), m.chrome);
    collar.rotation.x = Math.PI / 2; collar.position.y = 0.07; this.root.add(collar);
    this.fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 20), m.makeLamp(0x33ffd0, 1.6));
    this.fluid.position.y = 0.032; this.fluid.scale.y = 0.3; this.fluid.userData.dynamic = true; this.root.add(this.fluid);
    this.rod = new THREE.Group(); this.rod.userData.dynamic = true; this.root.add(this.rod);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 12), m.chrome);
    shaft.position.y = 0.1; this.rod.add(shaft);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.075, 16), m.bakeliteKnurl);
    t.rotation.z = Math.PI / 2; t.position.y = 0.162; t.castShadow = true; this.rod.add(t);
    const knobs = [-1, 1].map((s) => { const k = new THREE.Mesh(new THREE.SphereGeometry(0.012, 16, 10), m.brass); k.position.set(s * 0.04, 0.162, 0); this.rod.add(k); return k; });
    this.pick(t); this.pick(shaft); knobs.forEach((k) => this.pick(k));
    this.charge = 0;
  }
  label() { return `${Math.round(this.charge * 100)}%`; }
  grab(ctx) {
    const p0 = Control.screen(ctx, this.root, new THREE.Vector3(0, 0.16, 0));
    const p1 = Control.screen(ctx, this.root, new THREE.Vector3(0, 0.16 - this.travel, 0));
    const dx = p1.x - p0.x, dy = p1.y - p0.y, l = Math.hypot(dx, dy);
    this.dir = l > 1 ? { x: dx / l, y: dy / l } : { x: 0, y: 1 };
    this.pxLen = Math.max(l, 25);
    this.startPtr = { ...ctx.pointer };
    this.armed = true;
  }
  drag(ctx) {
    const d = (ctx.pointer.x - this.startPtr.x) * this.dir.x + (ctx.pointer.y - this.startPtr.y) * this.dir.y;
    this.raw = clamp(d / this.pxLen, 0, 1);
    if (this.raw > 0.85 && this.armed) { this.armed = false; this._pumped(); }
    if (this.raw < 0.3) this.armed = true;
  }
  _pumped() { audio.pump(this.pan()); this.emit('pump'); }
  release(ctx) {
    const moved = Math.hypot(ctx.pointer.x - this.startPtr.x, ctx.pointer.y - this.startPtr.y);
    if (moved < 6) { this.raw = 1; this._pumped(); setTimeout(() => { this.raw = 0; }, 140); return; }
    this.raw = 0;
  }
  wheel(delta) { if (delta > 0) { this.raw = 1; this._pumped(); setTimeout(() => { this.raw = 0; }, 140); } }
  update(dt) {
    this.depth = damp(this.depth, this.raw, 28, dt);
    this.rod.position.y = -this.depth * this.travel;
    this.fluid.scale.y = 0.15 + this.charge * 0.85;
    this.fluid.position.y = 0.004 + 0.03 * this.fluid.scale.y;
  }
}

// ---------------------------------------------------------------------------
// SLIDER: fader knob running in a slot along local Z.
export class Slider extends Control {
  constructor(name, opts) {
    super(name, opts);
    const m = opts.mats;
    this.length = opts.length ?? 0.16;
    this.value = opts.initial ?? 0.5;
    this.raw = this.value; this.vis = this.value;
    this.formatter = opts.formatter || ((v) => `${Math.round(v * 100)}%`);
    const track = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.008, this.length + 0.03), m.gunmetal);
    track.position.y = 0.004; this.root.add(track);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.0015, this.length), m.blackMetal);
    slot.position.y = 0.0085; this.root.add(slot);
    for (let i = 0; i <= 10; i++) {
      const tk = new THREE.Mesh(new THREE.BoxGeometry(i % 5 === 0 ? 0.012 : 0.007, 0.001, 0.0015), m.creamPlastic);
      tk.position.set(0.012, 0.0086, -this.length / 2 + (this.length * i) / 10); this.root.add(tk);
    }
    this.knob = new THREE.Group(); this.knob.userData.dynamic = true; this.root.add(this.knob);
    const k = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.02, 0.016), m.bakeliteKnurl);
    k.position.y = 0.018; k.castShadow = true; this.knob.add(k);
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.027, 0.021, 0.002), m.creamPlastic);
    line.position.y = 0.018; this.knob.add(line);
    this.pick(k); this.pick(track);
    this._apply();
  }
  // value 1 = far end (local -z), 0 = near end (+z)
  _apply() { this.knob.position.z = this.length / 2 - this.vis * this.length; }
  label() { return this.formatter(this.value); }
  set(v, silent) { this.value = this.raw = clamp(v, 0, 1); if (!silent) this.emit('change', this.value); }
  grab(ctx) {
    const p0 = Control.screen(ctx, this.root, new THREE.Vector3(0, 0, this.length / 2));
    const p1 = Control.screen(ctx, this.root, new THREE.Vector3(0, 0, -this.length / 2));
    const dx = p1.x - p0.x, dy = p1.y - p0.y, l = Math.hypot(dx, dy);
    this.dir = l > 1 ? { x: dx / l, y: dy / l } : { x: 0, y: -1 };
    this.pxLen = Math.max(l, 90);
    this.startPtr = { ...ctx.pointer }; this.startVal = this.value;
    this._lastTick = Math.round(this.value * 20);
  }
  drag(ctx) {
    const d = (ctx.pointer.x - this.startPtr.x) * this.dir.x + (ctx.pointer.y - this.startPtr.y) * this.dir.y;
    this.value = this.raw = clamp(this.startVal + d / this.pxLen, 0, 1);
    const tk = Math.round(this.value * 20);
    if (tk !== this._lastTick) { this._lastTick = tk; audio.tick(this.pan(), 0.35); }
    this.emit('change', this.value);
  }
  wheel(delta) { this.set(this.value + (delta > 0 ? -0.05 : 0.05)); audio.tick(this.pan(), 0.35); }
  update(dt) { this.vis = damp(this.vis, this.value, 25, dt); this._apply(); }
}

// ---------------------------------------------------------------------------
// HOLD PLATE: press-and-hold surface (telepathic interface).
export class HoldPlate extends Control {
  constructor(name, opts) {
    super(name, opts);
    const m = opts.mats;
    this.holding = false; this.held = 0; this.glow = 0;
    const frame = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.01, 6), m.brass);
    frame.position.y = 0.005; frame.rotation.y = Math.PI / 6; this.root.add(frame);
    this.mat = new THREE.MeshPhysicalMaterial({ color: 0x1c1430, emissive: new THREE.Color(0xff9a3c), emissiveIntensity: 0.1, roughness: 0.15, clearcoat: 1 });
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 6), this.mat);
    plate.position.y = 0.008; plate.rotation.y = Math.PI / 6; this.root.add(plate);
    // engraved palm outline (torus segments)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.002, 8, 48), m.brass);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.0145; this.root.add(ring);
    this.pick(plate); this.pick(frame);
  }
  label() { return this.holding ? `LINKING ${Math.min(100, Math.round((this.held / this.required) * 100))}%` : 'PLACE HAND'; }
  grab() { this.holding = true; this.held = 0; audio.telepathic(true); audio.screwdriver(); this.emit('start'); }
  release() { if (!this.holding) return; this.holding = false; audio.telepathic(false); this.emit('end', this.held); }
  update(dt) {
    if (this.holding) {
      this.held += dt;
      if (this.held >= this.required && !this._fired) { this._fired = true; this.emit('complete'); }
    } else this._fired = false;
    this.glow = damp(this.glow, this.holding ? 4 + Math.sin(performance.now() / 90) * 1.5 : 0.15, 6, dt);
    this.mat.emissiveIntensity = this.glow;
  }
}
HoldPlate.prototype.required = 2.2;

// ---------------------------------------------------------------------------
// Non-interactive instruments
export class Lamp {
  constructor(mats, color = 0x3cff6a, r = 0.008) {
    this.root = new THREE.Group();
    const bez = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.5, r * 1.6, 0.005, 20), mats.chrome);
    bez.position.y = 0.0025; this.root.add(bez);
    this.mat = mats.makeLamp(color, 0.1);
    this.color = new THREE.Color(color);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), this.mat);
    bulb.position.y = 0.004; this.root.add(bulb);
    this.state = 'off'; this.level = 0;
  }
  set(state, color) {
    this.state = state; // 'off' | 'on' | 'blink' | 'fast'
    if (color !== undefined) { this.color.set(color); this.mat.emissive.copy(this.color); this.mat.color.copy(this.color).multiplyScalar(0.3); }
  }
  update(dt, t) {
    let target = 0;
    if (this.state === 'on') target = 1;
    else if (this.state === 'blink') target = Math.sin(t * 5) > 0 ? 1 : 0;
    else if (this.state === 'fast') target = Math.sin(t * 14) > 0 ? 1 : 0;
    this.level = damp(this.level, target, 22, dt);
    this.mat.emissiveIntensity = 0.05 + this.level * 5;
  }
}

export class Gauge {
  constructor(mats, faceTexture, r = 0.05) {
    this.root = new THREE.Group();
    this.face = faceTexture.userData;
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.15, r * 1.25, 0.025, 40), mats.brass);
    housing.position.y = 0.0125; housing.castShadow = true; this.root.add(housing);
    const faceMat = new THREE.MeshStandardMaterial({ map: faceTexture, roughness: 0.6, emissive: 0xffd9a0, emissiveMap: faceTexture, emissiveIntensity: 0.25 });
    const face = new THREE.Mesh(new THREE.CircleGeometry(r, 48), faceMat);
    face.rotation.x = -Math.PI / 2; face.position.y = 0.0252; this.root.add(face);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(r * 1.05, 32, 12, 0, Math.PI * 2, 0, 0.5), mats.glass);
    glass.position.y = 0.025 - r * 1.05 * Math.cos(0.5) + 0.006; this.root.add(glass);
    this.needlePivot = new THREE.Group(); this.needlePivot.userData.dynamic = true;
    // canvas centre was offset down by 18px of 256 -> 18/256*2r
    this.needlePivot.position.set(0, 0.027, (18 / 256) * 2 * r);
    this.root.add(this.needlePivot);
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.0018, 0.0012, r * 0.78), new THREE.MeshStandardMaterial({ color: 0xb01010, roughness: 0.4 }));
    needle.position.z = -r * 0.36; this.needlePivot.add(needle);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.003, 12), mats.blackMetal);
    this.needlePivot.add(hub);
    this.value = 0; this.vis = 0; this.jitter = 0;
  }
  set(v) { this.value = clamp(v, 0, 1); }
  update(dt, t) {
    this.vis = damp(this.vis, this.value + Math.sin(t * 23) * this.jitter * 0.02 + Math.sin(t * 7.3) * this.jitter * 0.03, 6, dt);
    // canvas angle a (0 = +x, clockwise since canvas y down) maps to rotation about Y
    const a = this.face.a0 + (this.face.a1 - this.face.a0) * clamp(this.vis, 0, 1.02);
    // needle points along -z at rotation 0, i.e. canvas angle -PI/2
    this.needlePivot.rotation.y = -(a + Math.PI / 2);
  }
}
