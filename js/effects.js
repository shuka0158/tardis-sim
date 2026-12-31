// Particle effects: electrical sparks with flash lights, floating dust motes.
import * as THREE from 'three';

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.6)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    const N = 600;
    this.N = N;
    this.pos = new Float32Array(N * 3);
    this.col = new Float32Array(N * 3);
    this.vel = new Float32Array(N * 3);
    this.life = new Float32Array(N);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const tex = dotTexture();
    this.points = new THREE.Points(this.geo, new THREE.PointsMaterial({ size: 0.035, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.cursor = 0;
    this.flashes = [];

    // dust motes drifting in the light
    const D = 700;
    const dp = new Float32Array(D * 3);
    for (let i = 0; i < D; i++) {
      const r = Math.sqrt(Math.random()) * 6.4, a = Math.random() * Math.PI * 2;
      dp[i * 3] = Math.sin(a) * r; dp[i * 3 + 1] = Math.random() * 6.5; dp[i * 3 + 2] = Math.cos(a) * r;
    }
    this.dustGeo = new THREE.BufferGeometry(); this.dustGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dust = new THREE.Points(this.dustGeo, new THREE.PointsMaterial({ size: 0.012, map: tex, color: 0xffe8c8, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.dust.frustumCulled = false;
    scene.add(this.dust);
  }

  sparks(origin, strength = 1) {
    const n = Math.floor(60 * strength);
    for (let i = 0; i < n; i++) {
      const k = this.cursor; this.cursor = (this.cursor + 1) % this.N;
      this.pos[k * 3] = origin.x; this.pos[k * 3 + 1] = origin.y; this.pos[k * 3 + 2] = origin.z;
      const a = Math.random() * Math.PI * 2, up = 1 + Math.random() * 2.5, sp = 0.6 + Math.random() * 2;
      this.vel[k * 3] = Math.cos(a) * sp; this.vel[k * 3 + 1] = up; this.vel[k * 3 + 2] = Math.sin(a) * sp;
      this.life[k] = 0.4 + Math.random() * 0.9;
    }

  }

  update(dt, t) {
    for (let k = 0; k < this.N; k++) {
      if (this.life[k] <= 0) { this.col[k * 3] = this.col[k * 3 + 1] = this.col[k * 3 + 2] = 0; continue; }
      this.life[k] -= dt;
      this.vel[k * 3 + 1] -= 9.8 * dt;
      this.pos[k * 3] += this.vel[k * 3] * dt; this.pos[k * 3 + 1] += this.vel[k * 3 + 1] * dt; this.pos[k * 3 + 2] += this.vel[k * 3 + 2] * dt;
      if (this.pos[k * 3 + 1] < 0.01) { this.pos[k * 3 + 1] = 0.01; this.vel[k * 3 + 1] *= -0.35; this.vel[k * 3] *= 0.5; this.vel[k * 3 + 2] *= 0.5; }
      const l = Math.min(1, this.life[k] * 2);
      this.col[k * 3] = 6 * l; this.col[k * 3 + 1] = 3.2 * l * l; this.col[k * 3 + 2] = 1.2 * l * l * l;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;

    this.dust.rotation.y = t * 0.01;
    this.dust.position.y = Math.sin(t * 0.1) * 0.1;
  }
}
