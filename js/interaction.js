// Pointer handling: raycast picking, drag-to-operate controls, drag-to-look,
// wheel fine adjust / zoom, hover outline + tooltip.
import * as THREE from 'three';

export class Interaction {
  constructor({ dom, camera, player, controls, hud, outline }) {
    this.dom = dom; this.camera = camera; this.player = player; this.hud = hud; this.outline = outline;
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 6;
    this.pickables = [];
    for (const c of controls) this.pickables.push(...c.pickables);
    this.pointer = { x: 0, y: 0 };
    this.ndc = new THREE.Vector2();
    this.grabbed = null; this.looking = false; this.hovered = null;
    this.lastPtr = null; this.downPtr = null;
    this.needsHover = true;
    const ctx = this.ctx = {
      pointer: this.pointer,
      camera,
      project: (v) => {
        const p = v.clone().project(camera);
        const r = dom.getBoundingClientRect();
        return { x: (p.x * 0.5 + 0.5) * r.width, y: (-p.y * 0.5 + 0.5) * r.height };
      },
    };
    void ctx;
    dom.addEventListener('pointerdown', (e) => this._down(e));
    dom.addEventListener('pointermove', (e) => this._move(e));
    dom.addEventListener('pointerup', (e) => this._up(e));
    dom.addEventListener('pointercancel', (e) => this._up(e));
    dom.addEventListener('wheel', (e) => this._wheel(e), { passive: false });
    dom.addEventListener('dblclick', (e) => this._dbl(e));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setControls(controls) {
    this.pickables = [];
    for (const c of controls) this.pickables.push(...c.pickables);
    this.hovered = null; this.needsHover = true;
  }

  _setPtr(e) {
    const r = this.dom.getBoundingClientRect();
    this.pointer.x = e.clientX - r.left; this.pointer.y = e.clientY - r.top;
    this.ndc.set((this.pointer.x / r.width) * 2 - 1, -(this.pointer.y / r.height) * 2 + 1);
  }

  pick() {
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    for (const h of hits) {
      const c = h.object.userData.control;
      if (c) return { control: c, hit: h };
    }
    return null;
  }

  _down(e) {
    if (e.button === 2 || e.button === 1) { this._setPtr(e); this.looking = true; this.lastPtr = { ...this.pointer }; this.dom.setPointerCapture(e.pointerId); return; }
    this._setPtr(e);
    this.downPtr = { ...this.pointer };
    this.dom.setPointerCapture(e.pointerId);
    const p = this.pick();
    if (p) {
      this.grabbed = p.control;
      const r = this.dom.getBoundingClientRect();
      this.grabbed._pan = ((this.pointer.x / r.width) * 2 - 1) * 0.7;
      this.grabbed.grab(this.ctx, p.hit);
      this.dom.style.cursor = 'grabbing';
      this.hud.setTooltip(this.grabbed, this.pointer, true);
    } else {
      this.looking = true;
      this.lastPtr = { ...this.pointer };
      this.dom.style.cursor = 'move';
    }
  }

  _move(e) {
    this._setPtr(e);
    if (this.grabbed) {
      this.grabbed.drag(this.ctx);
      this.hud.setTooltip(this.grabbed, this.pointer, true);
    } else if (this.looking) {
      this.player.look(this.pointer.x - this.lastPtr.x, this.pointer.y - this.lastPtr.y);
      this.lastPtr = { ...this.pointer };
    } else this.needsHover = true;
  }

  _up(e) {
    this._setPtr(e);
    if (this.grabbed) {
      this.grabbed.release(this.ctx);
      this.grabbed = null;
    }
    this.looking = false;
    try { this.dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    this.dom.style.cursor = '';
    this.needsHover = true;
  }

  _wheel(e) {
    e.preventDefault();
    this._setPtr(e);
    const p = this.pick();
    if (p && !e.ctrlKey) {
      const r = this.dom.getBoundingClientRect();
      p.control._pan = ((this.pointer.x / r.width) * 2 - 1) * 0.7;
      p.control.wheel(e.deltaY);
      this.hud.setTooltip(p.control, this.pointer, false);
    } else this.player.zoom(e.deltaY);
  }

  _dbl(e) {
    this._setPtr(e);
    if (this.pick()) return;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const dir = this.raycaster.ray.direction.clone();
    this.player.focusOn(this.camera.position.clone().addScaledVector(dir, 3));
  }

  update() {
    if (this.grabbed) { this._setOutline(this.grabbed); return; }
    if (!this.needsHover) return;
    this.needsHover = false;
    if (this.looking) { this.hud.setTooltip(null); this._setOutline(null); return; }
    const p = this.pick();
    const c = p ? p.control : null;
    if (c !== this.hovered) { this.hovered = c; }
    this.dom.style.cursor = c ? 'grab' : '';
    this.hud.setTooltip(c, this.pointer, false);
    this._setOutline(c);
  }

  refreshHover() { this.needsHover = true; }

  _setOutline(c) {
    if (!this.outline) return;
    if (!c) { this.outline.selectedObjects = []; return; }
    this.outline.selectedObjects = c.pickables.filter((m) => m.material && m.material.visible !== false && !m.userData.noOutline);
  }
}
