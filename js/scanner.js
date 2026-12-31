// Scanner monitor: a CRT shader compositing a 2D canvas UI with the live
// exterior camera feed.
import * as THREE from 'three';
import { formatYear, pad } from './util.js';
import { PRESETS } from './destinations.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const FRAG = /* glsl */`
uniform sampler2D uUI, uView;
uniform float uMix, uTime, uStatic, uPower;
varying vec2 vUv;
float rand(vec2 c){ return fract(sin(dot(c, vec2(12.9898,78.233))) * 43758.5453); }
void main(){
  vec2 uv = vUv;
  vec2 cc = uv - 0.5;
  float d = dot(cc, cc);
  uv = 0.5 + cc * (1.0 + d * 0.12); // barrel distortion
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
  float jitter = (rand(vec2(uTime, floor(uv.y * 120.0))) - 0.5) * 0.004 * uStatic;
  vec3 ui = texture2D(uUI, uv + vec2(jitter, 0.0)).rgb;
  vec3 view = texture2D(uView, vec2(uv.x + jitter, uv.y)).rgb;
  view = view / (1.0 + view); // tonemap the HDR feed
  view = mix(vec3(dot(view, vec3(0.3,0.59,0.11))), view, 0.85) * vec3(0.9, 1.05, 1.0);
  vec3 base = mix(ui, view + ui * 0.9, uMix);
  float scan = 0.82 + 0.18 * sin(uv.y * 720.0);
  float roll = 0.94 + 0.06 * sin(uv.y * 8.0 - uTime * 3.0);
  float noise = rand(uv * 500.0 + uTime) * uStatic;
  vec3 col = base * scan * roll + noise * 0.35;
  col *= 1.0 - d * 1.6; // vignette
  gl_FragColor = vec4(col * 1.45 * uPower, 1.0);
}`;

export class Scanner {
  constructor(renderer) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024; this.canvas.height = 768;
    this.ctx = this.canvas.getContext('2d');
    this.ui = new THREE.CanvasTexture(this.canvas);
    this.ui.colorSpace = THREE.SRGBColorSpace;
    this.rt = new THREE.WebGLRenderTarget(512, 384, { type: THREE.HalfFloatType });
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uUI: { value: this.ui }, uView: { value: this.rt.texture }, uMix: { value: 0 }, uTime: { value: 0 }, uStatic: { value: 0.1 }, uPower: { value: 1 } },
      toneMapped: false,
    });
    this.mode = 'NAV';
    this.listIndex = 0;
    this.log = [];
    this.redrawTimer = 0;
    this.renderer = renderer;
    this.staticBurst = 0;
  }

  setMode(m) { this.mode = m; this.staticBurst = 0.8; }
  addLog(text) {
    const d = new Date();
    this.log.push(`${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}:${pad(d.getSeconds(), 2)}  ${text}`);
    if (this.log.length > 60) this.log.shift();
  }

  _frame(title, sub) {
    const g = this.ctx;
    const W = 1024, H = 768;
    const bg = g.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, W * 0.7);
    bg.addColorStop(0, '#062a24'); bg.addColorStop(1, '#010806');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(80,255,200,0.07)'; g.lineWidth = 1;
    for (let x = 0; x < W; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0; y < H; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.fillStyle = '#7dffd8'; g.font = 'bold 40px "Courier New", monospace';
    g.fillText(title, 40, 64);
    g.font = '24px "Courier New", monospace'; g.fillStyle = '#3fbf9c';
    if (sub) g.fillText(sub, 40, 98);
    g.strokeStyle = '#3fbf9c'; g.lineWidth = 2; g.beginPath(); g.moveTo(40, 112); g.lineTo(W - 40, 112); g.stroke();
    // decorative rotating circular glyphs (original ornament)
    const t = performance.now() / 1000;
    g.save(); g.translate(W - 90, 60); g.strokeStyle = 'rgba(125,255,216,0.6)';
    for (let i = 0; i < 3; i++) {
      g.beginPath(); g.arc(0, 0, 18 + i * 12, t * (i % 2 ? -0.8 : 0.6) + i, t * (i % 2 ? -0.8 : 0.6) + i + 4.5); g.stroke();
      const a = t * (0.5 + i * 0.3);
      g.beginPath(); g.arc(Math.cos(a) * (18 + i * 12), Math.sin(a) * (18 + i * 12), 4, 0, 7); g.fill();
    }
    g.restore();
  }

  _bar(x, y, w, h, v, color = '#7dffd8', warn = 0.25) {
    const g = this.ctx;
    g.strokeStyle = '#3fbf9c'; g.lineWidth = 2; g.strokeRect(x, y, w, h);
    g.fillStyle = v < warn ? '#ff5a3a' : color;
    g.fillRect(x + 3, y + 3, Math.max(0, (w - 6) * Math.min(1, v)), h - 6);
  }

  draw(s) {
    const g = this.ctx;
    const W = 1024, H = 768;
    g.textBaseline = 'alphabetic';
    const tgt = s.target;
    if (this.mode === 'NAV') {
      this._frame('NAVIGATION', `LOCATION: ${s.location.name.toUpperCase()}  ·  ${formatYear(s.location.year)}`);
      g.font = '26px "Courier New", monospace';
      const top = Math.max(0, Math.min(this.listIndex - 5, PRESETS.length - 11));
      for (let i = 0; i < 11; i++) {
        const idx = top + i; if (idx >= PRESETS.length) break;
        const p = PRESETS[idx]; const y = 156 + i * 36;
        if (idx === this.listIndex) { g.fillStyle = 'rgba(125,255,216,0.22)'; g.fillRect(34, y - 27, 600, 35); }
        g.fillStyle = idx === this.listIndex ? '#e8fff8' : '#58d8b4';
        g.fillText(`${idx === this.listIndex ? '▶' : ' '} ${p.name}`, 40, y);
      }
      g.fillStyle = '#7dffd8'; g.font = 'bold 26px "Courier New", monospace';
      g.fillText('TARGET', 680, 156);
      g.font = '26px "Courier New", monospace'; g.fillStyle = '#c8fff0';
      g.fillText(`X ${pad(tgt.x, 3)}`, 680, 196); g.fillText(`Y ${pad(tgt.y, 3)}`, 680, 232); g.fillText(`Z ${pad(tgt.z, 3)}`, 680, 268);
      g.fillText(formatYear(tgt.year), 680, 304);
      g.fillStyle = '#58d8b4'; g.font = '22px "Courier New", monospace';
      const words = (s.targetPreview || '').toUpperCase();
      g.fillText(words.slice(0, 26), 680, 344); g.fillText(words.slice(26, 52), 680, 372);
      g.fillStyle = '#7dffd8'; g.fillText(`DIST  ${s.distance.toFixed(1)} u`, 680, 420);
      g.fillStyle = s.cost > s.artron ? '#ff6a4a' : '#7dffd8';
      g.fillText(`COST  ${s.cost.toFixed(1)} %`, 680, 450);
      if (s.flight.state === 'vortex' || s.flight.state === 'demat' || s.flight.state === 'mat') {
        g.fillStyle = '#7dffd8'; g.font = 'bold 28px "Courier New", monospace';
        g.fillText('IN FLIGHT', 40, 600);
        this._bar(40, 620, W - 80, 36, s.flight.progress, '#7dffd8', -1);
        g.font = '22px "Courier New", monospace';
        g.fillText(s.flight.progress >= 1 ? 'ARRIVED IN VORTEX ORBIT — PUSH DEMAT LEVER TO MATERIALISE' : `${Math.round(s.flight.progress * 100)}% — ETA ${Math.max(0, s.flight.eta).toFixed(0)} s`, 40, 690);
      } else {
        g.fillStyle = '#3fbf9c'; g.font = '22px "Courier New", monospace';
        g.fillText('▲▼ browse   SET load   RANDOM / HOME on Navigation panel', 40, 600);
        g.fillText('Keypad: type digits, then X / Y / Z / T to assign', 40, 632);
      }
    } else if (this.mode === 'STAT') {
      this._frame('SYSTEM STATUS', `FLIGHT STATE: ${s.flight.state.toUpperCase()}`);
      g.font = '26px "Courier New", monospace';
      const rows = [
        ['ARTRON ENERGY', s.artron / 100], ['HULL INTEGRITY', s.hull / 100], ['STABILISERS', s.stabilisersOn / 4], ['SHIELDS', s.shields ? 1 : 0],
      ];
      rows.forEach(([n, v], i) => {
        const y = 170 + i * 70;
        g.fillStyle = '#7dffd8'; g.fillText(n, 40, y);
        this._bar(380, y - 28, 560, 34, v);
        g.fillStyle = '#e8fff8'; g.fillText(`${Math.round(v * 100)}%`, 860, y);
      });
      g.font = '24px "Courier New", monospace'; g.fillStyle = '#58d8b4';
      const info = [
        `HANDBRAKE      ${s.handbrake ? 'ENGAGED' : 'RELEASED'}`,
        `DOORS          ${s.doorsOpen ? 'OPEN' : 'CLOSED'}`,
        `ANTI-GRAVITICS ${s.antigrav ? 'ON' : 'OFF'}`,
        `HELMIC REG.    ${['I', 'II', 'III', 'IV', 'V', 'VI'][s.helmic]}`,
        `THROTTLE       ${s.throttle + 1}`,
        `COLLECTOR      ${s.collector ? 'DEPLOYED' : 'STOWED'}${s.location.rift ? '  (RIFT!)' : ''}`,
      ];
      info.forEach((l, i) => g.fillText(l, 40, 470 + i * 38));
    } else if (this.mode === 'VIEW') {
      // transparent UI over the camera feed
      g.clearRect(0, 0, W, H);
      g.fillStyle = 'rgba(0,0,0,0)'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#7dffd8'; g.font = 'bold 30px "Courier New", monospace';
      g.fillText(s.flight.state === 'vortex' ? 'TIME VORTEX' : `${s.location.name.toUpperCase()}`, 30, 50);
      g.font = '22px "Courier New", monospace';
      g.fillText(s.flight.state === 'vortex' ? 'EXTERIOR: UNSTABLE' : `${(s.location.sub || '').toUpperCase()}  ·  ${formatYear(s.location.year)}`, 30, 80);
      g.strokeStyle = 'rgba(125,255,216,0.7)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(W / 2 - 30, H / 2); g.lineTo(W / 2 + 30, H / 2); g.moveTo(W / 2, H / 2 - 30); g.lineTo(W / 2, H / 2 + 30); g.stroke();
      g.strokeRect(20, 20, W - 40, H - 40);
      g.fillText('● REC', W - 130, H - 40);
    } else {
      this._frame('FLIGHT LOG', `${this.log.length} ENTRIES`);
      g.font = '22px "Courier New", monospace'; g.fillStyle = '#7dffd8';
      const lines = this.log.slice(-17);
      lines.forEach((l, i) => { g.fillStyle = i === lines.length - 1 ? '#e8fff8' : '#58d8b4'; g.fillText(l.slice(0, 74), 40, 150 + i * 34); });
    }
    // alert overlay
    if (s.alert) {
      const blink = Math.floor(performance.now() / 350) % 2 === 0;
      g.fillStyle = blink ? 'rgba(180,20,10,0.88)' : 'rgba(90,10,5,0.88)';
      g.fillRect(60, H - 220, W - 120, 150);
      g.strokeStyle = '#ffb0a0'; g.lineWidth = 4; g.strokeRect(60, H - 220, W - 120, 150);
      g.fillStyle = '#fff0e8'; g.font = 'bold 34px "Courier New", monospace';
      g.fillText(`⚠ ${s.alert.title}`, 90, H - 170);
      g.font = '24px "Courier New", monospace';
      g.fillText(s.alert.text, 90, H - 130);
      if (s.alert.time !== undefined) { this._bar(90, H - 115, W - 180, 22, s.alert.time, '#ffd0c0', -1); }
    }
    this.ui.needsUpdate = true;
  }

  update(dt, t, state, renderExterior) {
    this.redrawTimer -= dt;
    if (this.redrawTimer <= 0) { this.redrawTimer = 0.1; this.draw(state); }
    this.staticBurst = Math.max(0, this.staticBurst - dt * 2);
    const u = this.material.uniforms;
    u.uTime.value = t;
    u.uMix.value = this.mode === 'VIEW' ? 1 : 0;
    const pw = state.scannerPower ? 1 : 0;
    u.uPower.value += (pw - u.uPower.value) * Math.min(1, dt * (pw ? 3 : 10));
    if (u.uPower.value < 0.02) return;
    u.uStatic.value = 0.05 + this.staticBurst * 0.6 + Math.min(0.12, (state.flight.shake || 0) * 0.12) + (state.hull < 30 ? 0.12 : 0);
    if (this.mode === 'VIEW') renderExterior(this.rt);
  }
}
