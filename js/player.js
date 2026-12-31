// First-person walker: WASD/arrow movement, drag-to-look, zoom, crouch,
// collisions with the console, pit railings, walls and furniture.
import * as THREE from 'three';
import { clamp, damp } from './util.js';
import { CONSOLE_RADIUS } from './console.js';
import { ROOM_R, PIT_R, DOOR_W, INNER_W } from './room.js';
import { SHELL_W } from './shell.js';

export const FRONT_Z = ROOM_R + 0.4; // outer face of the doorway
const LANE = DOOR_W / 2 - 0.3;      // half-width you can walk through the doors
const ILANE = INNER_W / 2 - 0.3;    // same for the inner door at the back
const OUT_RANGE = 90;               // how far you may wander from the ship

const RAIL_R = PIT_R + 0.12;
const RAIL_SEGS = [[0.45, 1.45], [1.75, 2.75], [3.55, 4.55], [4.85, 5.85]];
const OBSTACLES = [
  { x: 4.6, z: 3.2, r: 0.65 }, { x: 5.4, z: 2.0, r: 0.42 }, { x: -1.9, z: ROOM_R - 0.6, r: 0.3 }, { x: -4.6, z: -3.7, r: 0.9 },
];

export class Player {
  constructor(camera, dom) {
    this.camera = camera;
    this.pos = new THREE.Vector3(0, 0, 2.6);
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = -0.32;
    this.targetYaw = this.yaw; this.targetPitch = this.pitch;
    this.eye = 1.68; this.eyeTarget = 1.68;
    this.fov = 70; this.fovTarget = 70;
    this.keys = new Set();
    this.bob = 0;
    this.shake = 0;
    this.lookAtTarget = null;
    this.enabled = true;
    this.floating = false; this.floatAmt = 0;
    // 'inside' the console room or 'outside' on the landing site
    this.zone = 'inside';
    // set every frame by main: can the doorway be walked through, and why not
    this.exit = { open: false, allowed: false, reason: '' };
    this.groundAt = null; // (x, z) => ground height outside
    this.groundY = 0;
    this.onBlocked = null;
    this.onZone = null;
    this.inner = { open: false }; // inner door state, set by main
    this.wing = null;             // corridor collision provider
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      this.keys.add(e.code);
      if (e.code === 'KeyC' || e.code === 'ControlLeft') this.eyeTarget = this.eyeTarget > 1.4 ? 1.22 : 1.68;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    void dom;
  }

  look(dx, dy) {
    const s = 0.0032 * (this.fov / 70);
    this.targetYaw -= dx * s;
    this.targetPitch = clamp(this.targetPitch - dy * s, -1.45, 1.35);
    this.lookAtTarget = null;
  }

  zoom(delta) { this.fovTarget = clamp(this.fovTarget + delta * 0.03, 22, 80); }

  focusOn(point) {
    const d = new THREE.Vector3().subVectors(point, this.camera.position);
    this.targetYaw = Math.atan2(-d.x, -d.z);
    // keep yaw continuous
    while (this.targetYaw - this.yaw > Math.PI) this.targetYaw -= Math.PI * 2;
    while (this.targetYaw - this.yaw < -Math.PI) this.targetYaw += Math.PI * 2;
    this.targetPitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  }

  _collide(prev, next) {
    if (this.zone === 'outside') return this._collideOutside(prev, next);
    if (this.zone === 'wing') {
      if (this.wing) next = this.wing.collide(prev, next);
      if (next.z > -ROOM_R - 0.05 && Math.abs(next.x) < ILANE + 0.05) { this.zone = 'inside'; if (this.onZone) this.onZone('inside'); }
      return next;
    }
    // walking through the inner door at the back
    if (this.inner.open && next.z < -(ROOM_R - 0.6) && Math.abs(next.x) < ILANE + 0.02) {
      next.x = Math.max(-ILANE, Math.min(ILANE, next.x));
      if (next.z < -ROOM_R - 0.15) { this.zone = 'wing'; if (this.onZone) this.onZone('wing'); }
      return next;
    }
    // walking through the open doorway
    const inLane = this.exit.open && next.z > 0 && Math.abs(next.x) < LANE + 0.02;
    if (inLane && next.z > ROOM_R - 0.6) {
      next.x = Math.max(-LANE, Math.min(LANE, next.x));
      if (!this.exit.allowed && next.z > ROOM_R + 0.02) {
        next.z = ROOM_R + 0.02;
        if (this.onBlocked && next.z - prev.z >= 0 && this.vel.z > 0.3) this.onBlocked(this.exit.reason);
      }
      if (next.z > FRONT_Z + 0.12) { this.zone = 'outside'; if (this.onZone) this.onZone('outside'); }
      return next;
    }
    // console + inner keep-out
    const minR = CONSOLE_RADIUS + 0.33;
    let r = Math.hypot(next.x, next.z);
    if (r < minR) { next.x *= minR / r; next.z *= minR / r; r = minR; }
    // walls (inscribed circle of the dodecagon, a little inset)
    const maxR = ROOM_R - 0.38;
    if (r > maxR) { next.x *= maxR / r; next.z *= maxR / r; r = maxR; }
    // railings: block crossing the rail ring inside a railed arc
    const a = (Math.atan2(next.x, next.z) + Math.PI * 2) % (Math.PI * 2);
    const onSeg = RAIL_SEGS.some(([a0, a1]) => a > a0 - 0.05 && a < a1 + 0.05);
    if (onSeg) {
      const pr = Math.hypot(prev.x, prev.z);
      const inside = pr < RAIL_R;
      const lim = inside ? RAIL_R - 0.28 : RAIL_R + 0.28;
      if (inside && r > lim) { next.x *= lim / r; next.z *= lim / r; }
      if (!inside && r < lim) { next.x *= lim / r; next.z *= lim / r; }
    }
    for (const o of OBSTACLES) {
      const dx = next.x - o.x, dz = next.z - o.z, d = Math.hypot(dx, dz), m = o.r + 0.3;
      if (d < m) { next.x = o.x + (dx / d) * m; next.z = o.z + (dz / d) * m; }
    }
    return next;
  }

  _collideOutside(prev, next) {
    const half = SHELL_W / 2 + 0.3;
    const cz = FRONT_Z - SHELL_W / 2;
    const dx = next.x, dz = next.z - cz;
    if (Math.abs(dx) < half && Math.abs(dz) < half) {
      const lane = this.exit.open && Math.abs(next.x) < LANE + 0.02 && next.z > FRONT_Z - 0.5;
      if (lane) {
        next.x = Math.max(-LANE, Math.min(LANE, next.x));
        if (next.z < FRONT_Z + 0.04) { this.zone = 'inside'; if (this.onZone) this.onZone('inside'); }
      } else {
        // push out of the box along the shallowest side
        const px = half - Math.abs(dx), pz = half - Math.abs(dz);
        if (px < pz) next.x = Math.sign(dx || 1) * half; else next.z = cz + Math.sign(dz || 1) * half;
        if (!this.exit.open && prev.z > FRONT_Z && Math.abs(prev.x) < LANE && this.vel.z < -0.3 && this.onBlocked) this.onBlocked('closed');
      }
    }
    const r = Math.hypot(next.x, next.z - cz);
    if (r > OUT_RANGE) { next.x *= OUT_RANGE / r; next.z = cz + (next.z - cz) * (OUT_RANGE / r); }
    return next;
  }

  update(dt, shake = 0) {
    const k = this.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const sd = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const turn = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    if (turn) { this.targetYaw -= turn * dt * 1.8; }
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 3.4 : 1.8) * (this.eyeTarget < 1.4 ? 0.55 : 1) * (this.zone === 'outside' ? 1.4 : 1);
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const want = new THREE.Vector3().addScaledVector(fwd, f).addScaledVector(right, sd);
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(this.enabled ? speed : 0);
    this.vel.x = damp(this.vel.x, want.x, 10, dt);
    this.vel.z = damp(this.vel.z, want.z, 10, dt);
    const prev = this.pos.clone();
    const next = this.pos.clone().addScaledVector(this.vel, dt);
    this.pos.copy(this._collide(prev, next));
    const moving = this.vel.length();
    this.bob += moving * dt * 5.5;
    this.yaw = damp(this.yaw, this.targetYaw, 18, dt);
    this.pitch = damp(this.pitch, this.targetPitch, 18, dt);
    this.eye = damp(this.eye, this.eyeTarget, 8, dt);
    const floating = this.floating && this.zone === 'inside';
    this.floatAmt = damp(this.floatAmt, floating ? 1 : 0, floating ? 0.8 : 6, dt);
    const gy = this.zone === 'outside' && this.groundAt ? this.groundAt(this.pos.x, this.pos.z) : 0;
    this.groundY = Math.abs(gy - this.groundY) > 3 ? gy : damp(this.groundY, gy, 12, dt);
    this.fov = damp(this.fov, this.fovTarget, 10, dt);
    // camera
    const t = performance.now() / 1000;
    const sh = shake;
    const sx = (Math.sin(t * 37) + Math.sin(t * 23.3)) * 0.004 * sh;
    const sy = (Math.sin(t * 41.7) + Math.sin(t * 17.1)) * 0.004 * sh;
    const bobY = Math.sin(this.bob * 2) * 0.018 * Math.min(1, moving);
    const bobX = Math.cos(this.bob) * 0.012 * Math.min(1, moving);
    const fl = this.floatAmt;
    const floatY = fl * (0.75 + Math.sin(t * 0.6) * 0.3);
    this.camera.position.set(this.pos.x + right.x * bobX * (1 - fl) + sx, this.groundY + this.eye + bobY * (1 - fl) + sy + floatY, this.pos.z + right.z * bobX * (1 - fl));
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch + sy * 0.6, this.yaw + sx * 0.6, Math.sin(t * 13) * 0.004 * sh + fl * Math.sin(t * 0.43) * 0.12);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
  }
}
