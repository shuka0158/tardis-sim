// Builds the world outside the doors from an environment descriptor.
// Rendered in its own scene before the interior, so it only shows through the
// open doorway and on the scanner.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeNoise2D, mulberry32, smoothstep, hashString } from './util.js';

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */`
uniform vec3 uTop, uHorizon, uSunColor, uSunDir, uNeb1, uNeb2;
uniform float uSunSize, uStars, uNebula, uHaze, uTime, uGround;
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55));
  col = mix(col, uHorizon * 0.6, smoothstep(0.0, -0.25, h) * uGround);
  // stars
  vec3 sp = d * 420.0;
  vec3 cell = floor(sp);
  float rnd = hash(cell);
  float star = step(0.9965 - uStars * 0.0025, rnd);
  vec3 local = fract(sp) - 0.5;
  float tw = 0.7 + 0.3 * sin(uTime * (2.0 + rnd * 6.0) + rnd * 40.0);
  float sMask = smoothstep(0.32, 0.0, length(local)) * star * tw;
  vec3 starCol = mix(vec3(1.0, 0.85, 0.7), vec3(0.7, 0.85, 1.0), hash(cell + 3.1));
  float skyDark = 1.0 - clamp(dot(col, vec3(0.33)) * 2.5, 0.0, 1.0);
  col += starCol * sMask * uStars * skyDark * 3.0;
  // nebula
  if (uNebula > 0.0) {
    float n = fbm(d * 2.4 + vec3(0.0, 0.0, uTime * 0.003));
    float n2 = fbm(d * 5.0 + 11.0);
    float neb = smoothstep(0.42, 0.85, n) * uNebula;
    col += mix(uNeb1, uNeb2, n2) * neb * 1.6;
    col += uNeb2 * pow(smoothstep(0.55, 0.95, n2 * n), 2.0) * uNebula * 2.0;
    // dust lanes
    col *= 1.0 - smoothstep(0.55, 0.75, fbm(d * 4.0 + 5.0)) * 0.5 * uNebula;
  }
  // sun disc + glow
  float sd = dot(d, normalize(uSunDir));
  float disc = smoothstep(1.0 - uSunSize * uSunSize * 0.5 - 0.00002, 1.0 - uSunSize * uSunSize * 0.45, sd);
  col += uSunColor * disc * (18.0 / (1.0 + uSunSize * 60.0));
  col += uSunColor * pow(max(sd, 0.0), 220.0) * 1.5;
  col += uSunColor * pow(max(sd, 0.0), 12.0) * 0.35 * (0.3 + uHaze) / (1.0 + uSunSize * 8.0);
  // horizon haze band
  col = mix(col, uHorizon, smoothstep(0.2, 0.0, abs(h)) * uHaze * 0.6);
  gl_FragColor = vec4(col, 1.0);
}`;

const VORTEX_FRAG = /* glsl */`
uniform float uTime, uIntensity, uDanger;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * noise(p); p *= 2.02; a *= 0.5; } return s; }
void main() {
  // u = angle around tunnel, v = depth
  float ang = vUv.x * 6.2831853;
  float depth = 1.0 - vUv.y;
  vec2 p = vec2(vUv.x * 8.0 + depth * 6.0 + uTime * 0.15, depth * 40.0 - uTime * 2.2);
  // keep seamless around the circumference
  vec2 q = vec2(cos(ang), sin(ang)) * 2.5;
  float n = fbm(vec2(q.x + depth * 30.0 - uTime * 1.8, q.y + depth * 12.0) + fbm(p * 0.5));
  float swirl = fbm(vec2(q.x * 1.5 + n * 2.0, q.y * 1.5 + depth * 50.0 - uTime * 3.0));
  vec3 a = mix(vec3(0.05, 0.25, 0.9), vec3(0.9, 0.35, 0.05), smoothstep(0.35, 0.7, n));
  vec3 b = mix(vec3(0.6, 0.9, 1.0), vec3(1.0, 0.85, 0.5), swirl);
  vec3 col = mix(a, b, pow(swirl, 3.0) * 1.5);
  col = mix(col, vec3(1.0, 0.15, 0.05), uDanger * smoothstep(0.4, 0.8, n));
  float lightning = step(0.985, hash(vec2(floor(uTime * 8.0), floor(depth * 20.0)))) * smoothstep(0.6, 0.9, swirl);
  col += vec3(0.8, 0.9, 1.0) * lightning * 4.0;
  float fade = smoothstep(1.0, 0.75, depth);
  gl_FragColor = vec4(col * (0.6 + uIntensity * 1.6) * fade + vec3(0.6, 0.8, 1.0) * (1.0 - fade) * 2.0, 1.0);
}`;

function softDot() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.4, 'rgba(255,255,255,0.5)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function windowTexture(style, seed) {
  const rnd = mulberry32(seed);
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const wallCol = style === 'victorian' ? '#3a2a22' : style === 'future' ? '#cfd6e0' : '#1c1f26';
  g.fillStyle = wallCol; g.fillRect(0, 0, 256, 256);
  const e = document.createElement('canvas'); e.width = 256; e.height = 256;
  const ge = e.getContext('2d'); ge.fillStyle = '#000'; ge.fillRect(0, 0, 256, 256);
  const cols = style === 'victorian' ? 4 : 8, rows = style === 'victorian' ? 4 : 8;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const w = 256 / cols, h = 256 / rows;
    const px = x * w + w * 0.22, py = y * h + h * (style === 'victorian' ? 0.15 : 0.25);
    const ww = w * 0.56, wh = h * (style === 'victorian' ? 0.6 : 0.5);
    g.fillStyle = style === 'future' ? '#1a2a3a' : '#0a0c10'; g.fillRect(px, py, ww, wh);
    if (rnd() < (style === 'victorian' ? 0.35 : 0.5)) {
      const warm = style === 'victorian' ? `rgb(255,${150 + rnd() * 60},${60 + rnd() * 40})` : rnd() > 0.3 ? `rgb(255,${200 + rnd() * 50},${150 + rnd() * 60})` : `rgb(${160 + rnd() * 60},${200 + rnd() * 50},255)`;
      ge.fillStyle = warm; ge.fillRect(px, py, ww, wh);
      g.fillStyle = warm; g.fillRect(px, py, ww, wh);
    }
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const emi = new THREE.CanvasTexture(e); emi.colorSpace = THREE.SRGBColorSpace; emi.wrapS = emi.wrapT = THREE.RepeatWrapping;
  return { map, emi };
}

function planetTexture(color, seed, banded) {
  const rnd = mulberry32(seed);
  const n = makeNoise2D(seed);
  const W = 512, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); const img = g.createImageData(W, H);
  const base = new THREE.Color(color);
  const alt = base.clone().offsetHSL(rnd() * 0.1 - 0.05, 0, -0.15);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v;
    if (banded) v = Math.sin(y * 0.12 + n.fbm(x / 60, y / 20, 4, W / 60) * 6) * 0.5 + 0.5;
    else v = n.fbm(x / 50, y / 50, 6, W / 50);
    const col = base.clone().lerp(alt, v);
    const i = (y * W + x) * 4;
    img.data[i] = col.r * 255; img.data[i + 1] = col.g * 255; img.data[i + 2] = col.b * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  return t;
}

function earthTexture() {
  const n = makeNoise2D(42);
  const W = 512, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const land = n.fbm(x / 70, y / 70, 6, W / 70);
    const cloud = n.fbm(x / 25 + 100, y / 35, 5, W / 25);
    const lat = Math.abs(y / H - 0.5) * 2;
    let r, gg, b;
    if (lat > 0.85) { r = gg = b = 235; } else if (land > 0.52) { r = 70; gg = 110; b = 50; if (land > 0.6) { r = 140; gg = 120; b = 80; } } else { r = 20; gg = 50; b = 120; }
    const cl = smoothstep(0.5, 0.7, cloud);
    r = r * (1 - cl) + 245 * cl; gg = gg * (1 - cl) + 245 * cl; b = b * (1 - cl) + 250 * cl;
    const i = (y * W + x) * 4;
    img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function ringTexture(seed) {
  const rnd = mulberry32(seed);
  const c = document.createElement('canvas'); c.width = 512; c.height = 8;
  const g = c.getContext('2d');
  for (let x = 0; x < 512; x++) {
    const a = (Math.sin(x * 0.08 + rnd() * 0.5) * 0.3 + 0.5) * (x < 40 || x > 490 ? 0.1 : 1) * (rnd() > 0.97 ? 0.1 : 1);
    const v = 180 + rnd() * 60;
    g.fillStyle = `rgba(${v},${v * 0.92},${v * 0.8},${a})`; g.fillRect(x, 0, 1, 8);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Exterior {
  constructor(doorZ) {
    this.doorZ = doorZ;
    this.scene = new THREE.Scene();
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.time = 0;
    this.dot = softDot();
    this.env = null;
    this.mode = 'world';
    this.hoverOffset = 0; this.hoverTarget = 0;
    // persistent sky
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 1) }, uNeb1: { value: new THREE.Color() }, uNeb2: { value: new THREE.Color() },
        uSunSize: { value: 0.02 }, uStars: { value: 0 }, uNebula: { value: 0 }, uHaze: { value: 0 }, uTime: { value: 0 }, uGround: { value: 1 },
      },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(950, 48, 24), this.skyMat);
    this.sky.frustumCulled = false; this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    this.scene.add(this.hemi);
    // vortex tunnel
    this.vortexMat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: VORTEX_FRAG, side: THREE.BackSide, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uIntensity: { value: 0.5 }, uDanger: { value: 0 } },
    });
    const tunnelGeo = new THREE.CylinderGeometry(40, 6, 900, 64, 1, true);
    tunnelGeo.rotateX(-Math.PI / 2); // axis along z: wide end near the doors, narrow end far away
    this.vortex = new THREE.Mesh(tunnelGeo, this.vortexMat);
    this.vortex.position.set(0, 1.5, doorZ + 440);
    this.vortex.visible = false; this.vortex.frustumCulled = false;
    this.scene.add(this.vortex);
    // scanner camera (mounted on the outside of the shell above the doors)
    this.scanCam = new THREE.PerspectiveCamera(62, 4 / 3, 0.1, 2000);
    this.scanCam.position.set(0, 2.1, doorZ + 0.6);
    this.scanCam.lookAt(0, 1.6, doorZ + 30);
    this.scene.add(this.scanCam);
    this.particles = null;
    this.animated = [];
  }

  clear() {
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => { for (const k of ['map', 'emissiveMap', 'alphaMap']) if (m[k] && m[k] !== this.dot) m[k].dispose(); m.dispose(); });
      }
    });
    this.scene.remove(this.root);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.particles = null; this.animated = [];
  }

  setVortex(on) {
    this.mode = on ? 'vortex' : 'world';
    this.vortex.visible = on;
    this.root.visible = !on;
    this.sky.visible = !on;
    this.scene.fog = on ? null : this._fog;
  }

  build(env, { hover = false } = {}) {
    this.clear();
    this.heightAt = null;
    this.env = env;
    const dz = this.doorZ;
    const rnd = mulberry32(hashString(JSON.stringify(env.coords || env.name)));
    const s = env.sky;
    const u = this.skyMat.uniforms;
    u.uTop.value.set(s.top); u.uHorizon.value.set(s.horizon); u.uSunColor.value.set(s.sunColor);
    u.uSunDir.value.set(...s.sunDir).normalize(); u.uSunSize.value = s.sunSize;
    u.uStars.value = s.stars || 0; u.uNebula.value = s.nebula || 0; u.uHaze.value = s.haze || 0;
    u.uNeb1.value.set(s.nebulaColor || 0); u.uNeb2.value.set(s.nebulaColor2 || 0);
    u.uGround.value = env.type === 'space' ? 0 : 1;

    this.sun.color.set(s.sunColor); this.sun.intensity = env.light * 0.7;
    this.sun.position.set(...s.sunDir).normalize().multiplyScalar(100).add(new THREE.Vector3(0, 0, dz));
    this.sun.target.position.set(0, 0, dz);
    this.hemi.color.set(env.ambient); this.hemi.groundColor.set(env.ground ? env.ground.c2 : 0x111111);
    this.hemi.intensity = env.type === 'space' ? 0.4 : env.night ? 0.3 : 0.65;

    if (env.fog && env.type !== 'space') this._fog = new THREE.FogExp2(env.fog.color, env.fog.density);
    else this._fog = null;
    this.scene.fog = this._fog;

    if (env.type === 'planet' && env.ground) this._buildGround(env, rnd);
    for (const b of env.bodies || []) this._buildBody(b);
    for (const p of env.props || []) this._buildProp(p, env, rnd);
    this._buildWeather(env.weather, env);
    this.hoverTarget = hover && env.type === 'planet' ? -28 : 0;
    this.hoverOffset = this.hoverTarget;
    this.root.position.y = this.hoverOffset;
    this.setVortex(false);
  }

  // ------------------------------------------------------------------ ground
  _buildGround(env, rnd) {
    const g = env.ground, dz = this.doorZ;
    const size = 1400, seg = 220;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const noise = makeNoise2D(Math.floor(rnd() * 1e6));
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c1 = new THREE.Color(g.c1), c2 = new THREE.Color(g.c2), tmp = new THREE.Color();
    const craters = g.craters ? Array.from({ length: 40 }, () => ({ x: (rnd() - 0.5) * 500, z: dz + 20 + rnd() * 400, r: 4 + rnd() * 30 })) : [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i) + dz + size / 2 - 40;
      pos.setZ(i, z);
      const d = Math.hypot(x, z - dz);
      const flat = smoothstep(8, 70, d);
      let h = (noise.fbm(x * g.scale, z * g.scale, 6) - 0.45) * g.height * 2;
      if (g.dunes) h = (Math.sin(x * 0.03 + noise.fbm(x * 0.01, z * 0.01, 3) * 8) * 0.5 + 0.5) * g.height * 0.6 + h * 0.4;
      for (const c of craters) {
        const cd = Math.hypot(x - c.x, z - c.z) / c.r;
        if (cd < 1.4) h += cd < 1 ? -(1 - cd * cd) * c.r * 0.25 : Math.sin((cd - 1) / 0.4 * Math.PI) * c.r * 0.06;
      }
      if (g.island) h = h * 0.6 - smoothstep(60, 160, d) * 8 + 1.5;
      if (g.lava) h -= smoothstep(0.55, 0.7, noise.fbm(x * 0.02 + 9, z * 0.02, 4)) * 6;
      h *= flat;
      // keep the landing spot flat and the doorway clear
      if (d < 8) h = 0;
      pos.setY(i, h - 0.02);
      const v = noise.fbm(x * 0.05 + 50, z * 0.05, 4);
      tmp.copy(c1).lerp(c2, Math.min(1, Math.max(0, v * 1.4 - 0.2 + (h / Math.max(1, g.height)) * 0.3)));
      if (g.street && Math.abs(x) < 6) tmp.multiplyScalar(0.7);
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: g.street ? 0.55 : 0.95, metalness: 0 });
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    this.root.add(ground);
    this.heightAt = (x, z) => {
      // approximate: sample by raycast-free lookup on the grid
      const gx = Math.round(((x + size / 2) / size) * seg);
      const gz = Math.round(((z - (dz + size / 2 - 40) + size / 2) / size) * seg);
      if (gx < 0 || gz < 0 || gx > seg || gz > seg) return 0;
      return pos.getY(gz * (seg + 1) + gx);
    };
    if (g.water || g.lava) {
      const wm = g.lava
        ? new THREE.MeshStandardMaterial({ color: 0x200400, emissive: 0xff4a0a, emissiveIntensity: 2.2, roughness: 0.6 })
        : new THREE.MeshPhysicalMaterial({ color: g.water, roughness: 0.06, metalness: 0.2, clearcoat: 1, transparent: true, opacity: 0.88 });
      const water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400, 1, 1), wm);
      water.rotation.x = -Math.PI / 2; water.position.set(0, g.lava ? -1.5 : -0.4, dz + 500);
      this.root.add(water);
      if (!g.lava) this.animated.push((t) => { water.position.y = -0.4 + Math.sin(t * 0.6) * 0.08; });
    }
    // the ship's own footprint shadow / scuff
    const scuff = new THREE.Mesh(new THREE.CircleGeometry(2.2, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    scuff.rotation.x = -Math.PI / 2; scuff.position.set(0, 0.01, dz + 0.4 - 1.15); this.root.add(scuff);
  }

  _scatter(count, rnd, minD = 12, maxD = 260, spread = 1.3) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const a = (rnd() - 0.5) * 2 * spread;
      const d = minD + Math.pow(rnd(), 1.4) * (maxD - minD);
      const x = Math.sin(a) * d, z = this.doorZ + Math.cos(a) * d;
      // things close to the doorway are kept small so they never block the view
      out.push({ x, z, y: this.heightAt ? this.heightAt(x, z) : 0, r: rnd(), near: Math.min(1, Math.max(0.12, (d - 4) / 45)) });
    }
    return out;
  }

  _instanced(geo, mat, items, place) {
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    items.forEach((it, i) => {
      const r = place(it, i, { p, q, s, e });
      m.compose(r.p, r.q, r.s); mesh.setMatrixAt(i, m);
      if (r.color) mesh.setColorAt(i, r.color);
    });
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.root.add(mesh);
    return mesh;
  }

  // ------------------------------------------------------------------ props
  _buildProp(p, env, rnd) {
    const dz = this.doorZ;
    switch (p.kind) {
      case 'rocks': {
        const geo = new THREE.DodecahedronGeometry(1, 1);
        const n = makeNoise2D(7);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const v = new THREE.Vector3().fromBufferAttribute(pos, i);
          v.multiplyScalar(0.75 + n.fbm(v.x * 2 + 5, v.y * 2 + v.z, 3) * 0.6); pos.setXYZ(i, v.x, v.y * 0.7, v.z);
        }
        geo.computeVertexNormals();
        const col = new THREE.Color(env.ground ? env.ground.c2 : 0x777777);
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
        this._instanced(geo, mat, this._scatter(p.count, rnd, 6, 220), (it, i, o) => {
          const sc = (0.3 + Math.pow(it.r, 3) * 4) * it.near;
          o.p.set(it.x, it.y + sc * 0.2, it.z); o.e.set(it.r * 3, it.r * 7, 0); o.q.setFromEuler(o.e); o.s.set(sc, sc, sc);
          return { ...o, color: col.clone().offsetHSL(0, 0, (it.r - 0.5) * 0.15) };
        });
        break;
      }
      case 'trees': {
        const style = p.style || 'oak';
        const trunkMat = new THREE.MeshStandardMaterial({ color: style === 'dead' ? 0x2a2420 : 0x4a3424, roughness: 0.9 });
        let leafGeo, leafMat, trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 1, 7);
        trunkGeo.translate(0, 0.5, 0);
        const leafCol = new THREE.Color(0x2e5a22);
        if (style === 'conifer' || style === 'cypress') {
          const parts = [0, 1, 2].map((k) => { const c = new THREE.ConeGeometry(style === 'cypress' ? 0.7 - k * 0.15 : 1.8 - k * 0.45, style === 'cypress' ? 3.5 : 2.2, 8); c.translate(0, 1.2 + k * (style === 'cypress' ? 1.4 : 1.1), 0); return c; });
          leafGeo = mergeGeometries(parts); leafCol.set(0x24401c);
        } else if (style === 'palm') {
          const parts = [];
          for (let k = 0; k < 7; k++) { const pl = new THREE.BoxGeometry(0.5, 0.05, 2.6); pl.translate(0, 0, 1.3); pl.rotateX(0.35); pl.rotateY((k / 7) * Math.PI * 2); pl.translate(0, 1, 0); parts.push(pl); }
          leafGeo = mergeGeometries(parts); leafCol.set(0x3a6a22);
          trunkGeo = new THREE.CylinderGeometry(0.12, 0.2, 1, 7); trunkGeo.translate(0, 0.5, 0);
        } else if (style === 'alien') {
          const cap = new THREE.SphereGeometry(1.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); cap.scale(1, 0.5, 1); cap.translate(0, 1, 0);
          leafGeo = cap; leafCol.setHSL(p.hue ?? 0.8, 0.6, 0.4);
        } else if (style === 'dead') {
          const parts = [];
          for (let k = 0; k < 4; k++) { const b = new THREE.CylinderGeometry(0.04, 0.08, 1.4, 5); b.translate(0, 0.7, 0); b.rotateZ(0.7); b.rotateY(k * 1.7); b.translate(0, 0.6 + k * 0.15, 0); parts.push(b); }
          leafGeo = mergeGeometries(parts); leafCol.set(0x2a2420);
        } else {
          const parts = [0, 1, 2, 3].map((k) => { const sp = new THREE.IcosahedronGeometry(1.1 + (k % 2) * 0.3, 1); sp.translate(Math.cos(k * 1.9) * 0.8, 1.4 + (k % 3) * 0.5, Math.sin(k * 1.9) * 0.8); return sp; });
          leafGeo = mergeGeometries(parts);
        }
        leafMat = new THREE.MeshStandardMaterial({
          color: 0xffffff, roughness: 0.85, flatShading: true,
          emissive: style === 'alien' ? leafCol.clone() : new THREE.Color(0), emissiveIntensity: style === 'alien' ? 0.35 : 0,
        });
        const items = this._scatter(p.count, rnd, 10, 240);
        const heights = items.map((it) => (style === 'palm' ? 6 + it.r * 5 : style === 'cypress' ? 5 + it.r * 4 : 3 + it.r * 6));
        this._instanced(trunkGeo, trunkMat, items, (it, i, o) => {
          o.p.set(it.x, it.y - 0.2, it.z); o.e.set((it.r - 0.5) * (style === 'palm' ? 0.4 : 0.08), it.r * 9, 0); o.q.setFromEuler(o.e);
          o.s.set(1 + it.r * 0.5, heights[i], 1 + it.r * 0.5); return o;
        });
        this._instanced(leafGeo, leafMat, items, (it, i, o) => {
          const sc = style === 'palm' ? 1.2 : 1 + it.r * 1.2;
          const tilt = (it.r - 0.5) * (style === 'palm' ? 0.4 : 0.08);
          o.p.set(it.x + Math.sin(tilt) * heights[i] * 0, it.y - 0.2 + heights[i] - (style === 'palm' ? 1 : 1.2), it.z);
          o.e.set(0, it.r * 9, 0); o.q.setFromEuler(o.e); o.s.set(sc, sc, sc);
          return { ...o, color: leafCol.clone().offsetHSL((it.r - 0.5) * 0.05, 0, (it.r - 0.5) * 0.12) };
        });
        break;
      }
      case 'ferns': {
        const parts = [0, 1, 2].map((k) => { const pl = new THREE.PlaneGeometry(1.2, 0.8); pl.rotateY((k / 3) * Math.PI); pl.translate(0, 0.4, 0); return pl; });
        const geo = mergeGeometries(parts);
        const mat = new THREE.MeshStandardMaterial({ color: 0x3a6a26, roughness: 0.9, side: THREE.DoubleSide });
        this._instanced(geo, mat, this._scatter(p.count, rnd, 5, 120), (it, i, o) => {
          o.p.set(it.x, it.y, it.z); o.e.set(0, it.r * 6, 0); o.q.setFromEuler(o.e); const sc = 0.6 + it.r * 1.2; o.s.set(sc, sc, sc);
          return { ...o, color: new THREE.Color(0x3a6a26).offsetHSL((it.r - 0.5) * 0.06, 0, (it.r - 0.5) * 0.1) };
        });
        break;
      }
      case 'city': this._buildCity(p, rnd); break;
      case 'lamps': {
        const mat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.6, roughness: 0.5 });
        const head = new THREE.MeshStandardMaterial({ color: 0xffd8a0, emissive: 0xffb860, emissiveIntensity: 6 });
        for (let i = 0; i < p.count; i++) {
          const side = i % 2 ? 1 : -1, zz = dz + 6 + Math.floor(i / 2) * 14;
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 4.2, 8), mat);
          pole.position.set(side * 5.5, 2.1, zz); this.root.add(pole);
          const h = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), head);
          h.position.set(side * 5.5, 4.3, zz); this.root.add(h);
          if (i < 4) { const pl = new THREE.PointLight(0xffb870, 18, 18, 2); pl.position.set(side * 5.5, 4.1, zz); this.root.add(pl); }
        }
        break;
      }
      case 'ruins': {
        const stone = new THREE.MeshStandardMaterial({ color: p.intact ? 0xd8ccb4 : 0x9a9488, roughness: 0.85 });
        const colGeo = mergeGeometries([
          (() => { const g = new THREE.CylinderGeometry(0.45, 0.5, 6, 16); g.translate(0, 3, 0); return g; })(),
          (() => { const g = new THREE.BoxGeometry(1.3, 0.35, 1.3); g.translate(0, 6.15, 0); return g; })(),
          (() => { const g = new THREE.BoxGeometry(1.3, 0.3, 1.3); g.translate(0, 0.15, 0); return g; })(),
        ]);
        // temple: two colonnades flanking the approach
        const items = [];
        for (let i = 0; i < p.count; i++) {
          const side = i % 2 ? 1 : -1; const row = Math.floor(i / 2);
          items.push({ x: side * 7, z: dz + 18 + row * 4.2, r: rnd(), y: 0 });
        }
        this._instanced(colGeo, stone, items, (it, i, o) => {
          const broken = !p.intact && it.r < 0.5;
          o.p.set(it.x, -0.1, it.z); o.e.set(broken ? 0.1 : 0, it.r, broken ? (it.r - 0.25) * 0.5 : 0); o.q.setFromEuler(o.e);
          o.s.set(1, broken ? 0.3 + it.r : 1, 1); return o;
        });
        if (p.intact) {
          const lastZ = dz + 18 + (Math.ceil(p.count / 2) - 1) * 4.2;
          const beamGeo = new THREE.BoxGeometry(1.6, 0.9, lastZ - dz - 16);
          [-7, 7].forEach((x) => { const b = new THREE.Mesh(beamGeo, stone); b.position.set(x, 6.75, (dz + 18 + lastZ) / 2); b.castShadow = true; this.root.add(b); });
          const roofShape = new THREE.Shape(); roofShape.moveTo(-8.5, 0); roofShape.lineTo(8.5, 0); roofShape.lineTo(0, 3.2); roofShape.closePath();
          const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(roofShape, { depth: lastZ - dz - 16, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: 0xa04a2a, roughness: 0.8 }));
          roof.position.set(0, 7.2, dz + 17); roof.castShadow = true; this.root.add(roof);
          const pedi = new THREE.Mesh(new THREE.BoxGeometry(16, 0.6, lastZ - dz - 14), stone); pedi.position.set(0, 7.2, (dz + 18 + lastZ) / 2); this.root.add(pedi);
        }
        // scattered blocks
        const blk = new THREE.BoxGeometry(1.2, 0.6, 0.8);
        this._instanced(blk, stone, this._scatter(40, rnd, 16, 90, 1.1), (it, i, o) => {
          o.p.set(it.x, it.y + 0.2, it.z); o.e.set(it.r, it.r * 5, 0); o.q.setFromEuler(o.e); o.s.set(1, 1, 1); return o;
        });
        break;
      }
      case 'cottages': {
        const wall = new THREE.MeshStandardMaterial({ color: 0xd8cbb0, roughness: 0.9 });
        const roofM = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 1 });
        const winM = new THREE.MeshStandardMaterial({ color: 0x302010, emissive: 0xffa040, emissiveIntensity: 1.5 });
        this._scatter(p.count, rnd, 30, 160, 0.9).forEach((it) => {
          const g = new THREE.Group(); g.position.set(it.x, it.y, it.z); g.rotation.y = it.r * 6;
          const b = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 4), wall); b.position.y = 1.5; b.castShadow = true; g.add(b);
          const r = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 3.6, 2.4, 4, 1), roofM); r.position.y = 4.2; r.rotation.y = Math.PI / 4; r.scale.set(1.2, 1, 0.85); g.add(r);
          const w = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), winM); w.position.set(1.4, 1.6, 2.01); g.add(w);
          this.root.add(g);
        });
        break;
      }
      case 'volcano': {
        const geo = new THREE.ConeGeometry(160, 120, 48, 6, true);
        const n = makeNoise2D(3); const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          const k = 1 + (n.fbm(Math.atan2(z, x) * 3 + 10, y * 0.03, 4) - 0.5) * 0.35;
          pos.setXYZ(i, x * k, y > 58 ? 40 : y, z * k);
        }
        geo.computeVertexNormals();
        const v = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 1, flatShading: true }));
        v.position.set(-140, 40, dz + 520); this.root.add(v);
        const glow = new THREE.Mesh(new THREE.CircleGeometry(26, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5a10).multiplyScalar(3) }));
        glow.rotation.x = -Math.PI / 2; glow.position.set(-140, 80.5, dz + 520); this.root.add(glow);
        // smoke column
        const smokeMat = new THREE.SpriteMaterial({ map: this.dot, color: 0x5a5250, transparent: true, opacity: 0.35, depthWrite: false, fog: true });
        const puffs = [];
        for (let i = 0; i < 26; i++) { const sp = new THREE.Sprite(smokeMat); this.root.add(sp); puffs.push({ sp, o: i / 26 }); }
        this.animated.push((t) => puffs.forEach(({ sp, o }) => {
          const k = (t * 0.02 + o) % 1;
          sp.position.set(-140 + Math.sin(k * 4 + o * 10) * 10 + k * 60, 85 + k * 140, dz + 520 + k * 30);
          const sc = 20 + k * 80; sp.scale.set(sc, sc, 1);
        }));
        break;
      }
      case 'icebergs': {
        const geo = new THREE.OctahedronGeometry(1, 1);
        const pos = geo.attributes.position; const r2 = mulberry32(5);
        for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * (0.7 + r2() * 0.5), pos.getY(i) * (1 + r2()), pos.getZ(i) * (0.7 + r2() * 0.5));
        geo.computeVertexNormals();
        const mat = new THREE.MeshPhysicalMaterial({ color: 0xcfe6ff, roughness: 0.15, clearcoat: 1, flatShading: true });
        this._instanced(geo, mat, this._scatter(p.count, rnd, 14, 260), (it, i, o) => {
          const sc = (2 + Math.pow(it.r, 2) * 14) * it.near; o.p.set(it.x, it.y, it.z); o.e.set(0, it.r * 5, (it.r - 0.5) * 0.3); o.q.setFromEuler(o.e); o.s.set(sc, sc * (1 + it.r), sc); return o;
        });
        break;
      }
      case 'crystals': {
        const geo = new THREE.OctahedronGeometry(1, 0); geo.scale(0.4, 2.4, 0.4); geo.translate(0, 1.8, 0);
        const col = new THREE.Color().setHSL(p.hue ?? 0.6, 0.7, 0.6);
        const mat = new THREE.MeshPhysicalMaterial({ color: col, emissive: col, emissiveIntensity: 0.6, roughness: 0.05, clearcoat: 1, flatShading: true });
        this._instanced(geo, mat, this._scatter(p.count, rnd, 6, 200), (it, i, o) => {
          const sc = (0.5 + Math.pow(it.r, 2) * 5) * (0.35 + it.near * 0.65); o.p.set(it.x, it.y - 0.3, it.z); o.e.set((it.r - 0.5) * 0.8, it.r * 7, (it.r - 0.3) * 0.6); o.q.setFromEuler(o.e); o.s.set(sc, sc, sc);
          return { ...o, color: col.clone().offsetHSL((it.r - 0.5) * 0.15, 0, 0) };
        });
        break;
      }
      case 'domes': {
        const glass = new THREE.MeshPhysicalMaterial({ color: 0xd8f0ff, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.35, depthWrite: false });
        const base = new THREE.MeshStandardMaterial({ color: 0xbababa, metalness: 0.7, roughness: 0.3 });
        const inside = new THREE.MeshStandardMaterial({ color: 0x2a5a2a, emissive: 0xffe0a0, emissiveIntensity: 0.4 });
        this._scatter(p.count, rnd, 40, 220, 0.8).forEach((it) => {
          const r = 8 + it.r * 16;
          const d = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass); d.position.set(it.x, it.y, it.z); this.root.add(d);
          const b = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.5, r + 1, 1.2, 32), base); b.position.set(it.x, it.y + 0.3, it.z); this.root.add(b);
          const g = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.5, 24), inside); g.position.set(it.x, it.y + 0.9, it.z); this.root.add(g);
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3020).multiplyScalar(4) }));
          beacon.position.set(it.x, it.y + r + 0.3, it.z); this.root.add(beacon);
          this.animated.push((t) => { beacon.visible = Math.sin(t * 3 + it.r * 10) > 0.6; });
        });
        break;
      }
      case 'flag': {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 8), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.8, roughness: 0.3 }));
        pole.position.set(6, 1.1, dz + 22); this.root.add(pole);
        const f = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.75), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, side: THREE.DoubleSide, roughness: 0.7 }));
        f.position.set(6.6, 1.8, dz + 22); this.root.add(f);
        const lander = new THREE.Group(); lander.position.set(14, 0, dz + 40);
        const body = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.1, 1.6, 8), new THREE.MeshStandardMaterial({ color: 0xc8a040, metalness: 0.9, roughness: 0.35 }));
        body.position.y = 1.6; lander.add(body);
        for (let k = 0; k < 4; k++) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 0.8 })); const a = k * Math.PI / 2 + Math.PI / 4; leg.position.set(Math.cos(a) * 2, 1, Math.sin(a) * 2); leg.rotation.z = Math.cos(a) * 0.4; leg.rotation.x = -Math.sin(a) * 0.4; lander.add(leg); }
        this.root.add(lander);
        break;
      }
      case 'asteroids': {
        const geo = new THREE.IcosahedronGeometry(1, 1);
        const pos = geo.attributes.position; const r2 = mulberry32(11);
        for (let i = 0; i < pos.count; i++) { const k = 0.7 + r2() * 0.5; pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.8, pos.getZ(i) * k); }
        geo.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({ color: 0x6a625a, roughness: 0.95, flatShading: true });
        const items = Array.from({ length: p.count }, () => ({ x: (rnd() - 0.5) * 300, y: (rnd() - 0.5) * 120, z: dz + 25 + rnd() * 300, r: rnd() }));
        const mesh = this._instanced(geo, mat, items, (it, i, o) => {
          const sc = 0.4 + Math.pow(it.r, 3) * 9; o.p.set(it.x, it.y, it.z); o.e.set(it.r * 9, it.r * 4, 0); o.q.setFromEuler(o.e); o.s.set(sc, sc, sc); return o;
        });
        this.animated.push((t) => { mesh.rotation.z = t * 0.004; mesh.position.y = Math.sin(t * 0.1) * 2; });
        break;
      }
      case 'riftCrack': {
        const mat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
          uniforms: { uTime: { value: 0 } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
          fragmentShader: `uniform float uTime; varying vec2 vUv;
            float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
            float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
            void main(){ vec2 p=vUv-0.5; float r=length(p); float a=atan(p.y,p.x);
              float sw=n(vec2(a*3.0+uTime*0.5, r*12.0-uTime*1.5))+n(vec2(a*7.0-uTime, r*30.0))*0.5;
              float core=smoothstep(0.5,0.0,r); float ring=smoothstep(0.08,0.0,abs(r-0.22-sw*0.05));
              vec3 c=mix(vec3(0.5,0.1,1.0),vec3(0.1,0.9,1.0),sw*0.7)*(core*sw*1.6+ring*2.5);
              gl_FragColor=vec4(c*0.8, 1.0); }`,
        });
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), mat);
        plane.position.set(-10, 15, dz + 160); plane.rotation.y = Math.PI; this.root.add(plane);
        this.animated.push((t) => { mat.uniforms.uTime.value = t; plane.rotation.z = t * 0.05; });
        break;
      }
      default: break;
    }
  }

  _buildCity(p, rnd) {
    const dz = this.doorZ;
    const style = p.style;
    const tex = windowTexture(style, Math.floor(rnd() * 1e6));
    const geos = [];
    const blocks = [];
    // street grid: main avenue straight ahead of the door, cross streets every 30m
    for (let gx = -6; gx <= 6; gx++) {
      for (let gz = 0; gz < 14; gz++) {
        if (gx === 0) continue; // the avenue straight ahead of the doors
        const cx = Math.sign(gx) * (15 + (Math.abs(gx) - 1) * 24);
        const cz = dz + 16 + gz * 26;
        if (rnd() < 0.15) continue;
        const nb = style === 'victorian' ? 2 : 1;
        for (let b = 0; b < nb; b++) {
          let w = 10 + rnd() * 8, d = 10 + rnd() * 8, h;
          if (Math.abs(gx) === 1) w = Math.min(w, 16); // keep a clear avenue
          if (style === 'victorian') { h = 8 + rnd() * 9; w = 11; d = 9 + rnd() * 4; }
          else if (style === 'modern') h = 14 + Math.pow(rnd(), 2) * (Math.abs(gx) < 3 && gz > 3 ? 140 : 60);
          else h = 30 + Math.pow(rnd(), 1.5) * 200;
          blocks.push({ x: cx, z: cz + (b ? 12 : 0), w, d: nb > 1 ? d * 0.9 : d, h });
        }
      }
    }
    blocks.forEach((bk) => {
      const g = new THREE.BoxGeometry(bk.w, bk.h, bk.d);
      const uv = g.attributes.uv; const nrm = g.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
        const fw = nx > 0.5 ? bk.d : bk.w;
        if (ny > 0.5) { uv.setXY(i, 0.02, 0.02); continue; }
        uv.setXY(i, uv.getX(i) * fw / (style === 'victorian' ? 12 : 16), uv.getY(i) * bk.h / (style === 'victorian' ? 12 : 16));
      }
      g.translate(bk.x, bk.h / 2 - 0.2, bk.z);
      geos.push(g);
      if (style === 'victorian') {
        for (let c = 0; c < 3; c++) { const ch = new THREE.BoxGeometry(0.8, 2.2, 0.8); ch.translate(bk.x - bk.w / 3 + c * bk.w / 3, bk.h + 1.1, bk.z); const cu = ch.attributes.uv; for (let i = 0; i < cu.count; i++) cu.setXY(i, 0.02, 0.02); geos.push(ch); }
        const roof = new THREE.BoxGeometry(bk.w + 0.6, 0.5, bk.d + 0.6); roof.translate(bk.x, bk.h, bk.z); const ru = roof.attributes.uv; for (let i = 0; i < ru.count; i++) ru.setXY(i, 0.02, 0.02); geos.push(roof);
      }
      if (style === 'future' && rnd() < 0.5) { const sp = new THREE.CylinderGeometry(0.2, 1.4, bk.h * 0.25, 6); sp.translate(bk.x, bk.h + bk.h * 0.125, bk.z); const su = sp.attributes.uv; for (let i = 0; i < su.count; i++) su.setXY(i, 0.02, 0.02); geos.push(sp); }
    });
    const merged = mergeGeometries(geos);
    const mat = new THREE.MeshStandardMaterial({
      map: tex.map, emissiveMap: tex.emi, emissive: 0xffffff, emissiveIntensity: style === 'future' ? 1.2 : 2.2,
      roughness: style === 'future' ? 0.3 : 0.8, metalness: style === 'future' ? 0.5 : 0,
    });
    const city = new THREE.Mesh(merged, mat);
    city.castShadow = true; city.receiveShadow = true;
    this.root.add(city);
    // aircraft warning lights on tall towers
    if (style !== 'victorian') {
      const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2010).multiplyScalar(5) });
      const tall = blocks.filter((b) => b.h > 60).slice(0, 30);
      const lights = tall.map((b) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), red); m.position.set(b.x, b.h + 0.5, b.z); this.root.add(m); return m; });
      this.animated.push((t) => { const on = Math.sin(t * 2.5) > 0.3; lights.forEach((l) => (l.visible = on)); });
    }
    // drifting traffic: glowing dots moving along the avenue / sky lanes
    if (style !== 'victorian') {
      const cars = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.8, 3.8), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffe0b0, emissiveIntensity: 1.5 }), 24);
      const m4 = new THREE.Matrix4();
      const carData = Array.from({ length: 24 }, (_, i) => ({ lane: i % 2 ? 2.2 : -2.2, off: rnd() * 400, speed: 8 + rnd() * 10, y: style === 'future' ? 20 + rnd() * 60 : 0.4 }));
      this.root.add(cars);
      this.animated.push((t) => {
        carData.forEach((c, i) => {
          const zz = ((c.off + t * c.speed * (c.lane > 0 ? 1 : -1)) % 400 + 400) % 400;
          m4.makeTranslation(c.lane + (style === 'future' ? Math.sin(i) * 30 : 0), c.y, dz + 14 + zz); cars.setMatrixAt(i, m4);
        });
        cars.instanceMatrix.needsUpdate = true;
      });
    }
  }

  _buildBody(b) {
    const dz = this.doorZ;
    const dir = new THREE.Vector3(...b.dir).normalize();
    const pos = dir.clone().multiplyScalar(800).add(new THREE.Vector3(0, 0, dz));
    let mat;
    if (b.kind === 'earth') mat = new THREE.MeshStandardMaterial({ map: earthTexture(), roughness: 0.7, fog: false });
    else { const tex = planetTexture(b.color, b.seed || 1, b.kind === 'ringed'); mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.04, roughness: 0.9, fog: false }); }
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(b.size, 64, 32), mat);
    sphere.position.copy(pos); sphere.rotation.z = 0.3;
    this.root.add(sphere);
    this.animated.push((t) => { sphere.rotation.y = t * 0.01; });
    if (b.kind === 'ringed') {
      const ringGeo = new THREE.RingGeometry(b.size * 1.35, b.size * 2.3, 128, 1);
      const uv = ringGeo.attributes.uv; const p = ringGeo.attributes.position;
      for (let i = 0; i < uv.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)); uv.setXY(i, (r - b.size * 1.35) / (b.size * 0.95), 0.5); }
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshStandardMaterial({ map: ringTexture(b.seed || 3), transparent: true, side: THREE.DoubleSide, roughness: 1, depthWrite: false, fog: false }));
      ring.position.copy(pos); ring.rotation.x = -Math.PI / 2 + 0.75; ring.rotation.y = 0.35;
      this.root.add(ring);
    }
  }

  _buildWeather(kind, env) {
    if (!kind || kind === 'none') return;
    const dz = this.doorZ;
    const N = kind === 'rain' ? 5000 : kind === 'fireflies' ? 300 : 3000;
    const box = { x: 60, y: 30, z: 80 };
    const posArr = new Float32Array(N * 3);
    const vel = new Float32Array(N);
    const r = mulberry32(99);
    for (let i = 0; i < N; i++) {
      posArr[i * 3] = (r() - 0.5) * box.x; posArr[i * 3 + 1] = r() * box.y; posArr[i * 3 + 2] = dz + 2 + r() * box.z;
      vel[i] = 0.5 + r();
    }
    let obj;
    if (kind === 'rain') {
      const lines = new Float32Array(N * 6);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(lines, 3));
      obj = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x9fb0c0, transparent: true, opacity: 0.35 }));
      this.animated.push((t, dt) => {
        for (let i = 0; i < N; i++) {
          posArr[i * 3 + 1] -= dt * 22 * vel[i]; posArr[i * 3] += dt * 2;
          if (posArr[i * 3 + 1] < 0) { posArr[i * 3 + 1] += box.y; posArr[i * 3] = (Math.random() - 0.5) * box.x; }
          lines[i * 6] = posArr[i * 3]; lines[i * 6 + 1] = posArr[i * 3 + 1]; lines[i * 6 + 2] = posArr[i * 3 + 2];
          lines[i * 6 + 3] = posArr[i * 3] - 0.06; lines[i * 6 + 4] = posArr[i * 3 + 1] + 0.7; lines[i * 6 + 5] = posArr[i * 3 + 2];
        }
        geo.attributes.position.needsUpdate = true;
      });
    } else {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      const color = kind === 'snow' ? 0xffffff : kind === 'ash' ? 0x8a7a70 : kind === 'fireflies' ? new THREE.Color(0xd8ff60).multiplyScalar(4) : new THREE.Color(env.fog ? env.fog.color : 0xc0a080);
      const size = kind === 'snow' ? 0.18 : kind === 'fireflies' ? 0.25 : kind === 'ash' ? 0.12 : 0.08;
      obj = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, map: this.dot, transparent: true, depthWrite: false, blending: kind === 'fireflies' ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: kind === 'dust' ? 0.5 : 0.9 }));
      this.animated.push((t, dt) => {
        for (let i = 0; i < N; i++) {
          if (kind === 'fireflies') {
            posArr[i * 3] += Math.sin(t * 0.7 + i) * dt * 0.5; posArr[i * 3 + 1] = 0.5 + (Math.sin(t * 0.3 + i * 1.7) * 0.5 + 0.5) * 4;
          } else {
            const fall = kind === 'snow' ? 1.2 : kind === 'ash' ? 0.8 : 0.2;
            posArr[i * 3 + 1] -= dt * fall * vel[i];
            posArr[i * 3] += dt * (kind === 'dust' ? 6 : 1.2) * (Math.sin(t * 0.5 + i) * 0.5 + 0.7);
            if (posArr[i * 3 + 1] < 0) posArr[i * 3 + 1] += box.y;
            if (posArr[i * 3] > box.x / 2) posArr[i * 3] -= box.x;
          }
        }
        geo.attributes.position.needsUpdate = true;
      });
    }
    obj.frustumCulled = false;
    this.root.add(obj);
  }

  update(dt, t, { vortexIntensity = 0.5, danger = 0 } = {}) {
    this.time = t;
    this.skyMat.uniforms.uTime.value = t;
    this.vortexMat.uniforms.uTime.value = t;
    this.vortexMat.uniforms.uIntensity.value = vortexIntensity;
    this.vortexMat.uniforms.uDanger.value = danger;
    if (this.mode === 'world') for (const a of this.animated) a(t, dt);
    this.hoverOffset += (this.hoverTarget - this.hoverOffset) * Math.min(1, dt * 0.8);
    this.root.position.y = this.hoverOffset;
  }

  setHover(on) { if (this.env && this.env.type === 'planet') this.hoverTarget = on ? -28 : 0; }

  // A rough single colour for light spilling in through the open doors.
  spillColor() {
    if (this.mode === 'vortex') return new THREE.Color(0x6ab0ff);
    if (!this.env) return new THREE.Color(0);
    const c = new THREE.Color(this.env.sky.horizon).lerp(new THREE.Color(this.env.sky.sunColor), 0.4);
    return c.multiplyScalar(this.env.night ? 0.25 : this.env.type === 'space' ? 0.3 : 1);
  }
}
