import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { setMaxAnisotropy } from './textures.js';
import { createMaterials } from './materials.js';
import { buildRoom, ROOM_R } from './room.js';
import { buildConsole } from './console.js';
import { Exterior } from './exterior.js';
import { Scanner } from './scanner.js';
import { Effects } from './effects.js';
import { Player, FRONT_Z } from './player.js';
import { buildShell, portalVisible } from './shell.js';
import { buildWing } from './wing.js';
import { Interaction } from './interaction.js';
import { HUD } from './hud.js';
import { Game } from './game.js';
import { audio } from './audio.js';
import { mergeStatic } from './merge.js';

// Renders the exterior world first, then the interior on top with a fresh
// depth buffer, so the outside only shows through the doorway.
class DualScenePass extends Pass {
  constructor(exterior, interior, camera, extCamera) {
    super();
    this.exterior = exterior; this.interior = interior; this.camera = camera; this.extCamera = extCamera;
    this.drawExterior = true;
    // outside: the world is drawn last, with the doorway masked so the room shows through
    this.outside = false; this.drawInterior = true;
    this.needsSwap = false;
  }
  render(renderer, writeBuffer, readBuffer) {
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, true);
    if (this.outside) {
      if (this.drawInterior) { renderer.render(this.interior, this.camera); renderer.clearDepth(); }
      renderer.render(this.exterior, this.extCamera);
      renderer.autoClear = auto;
      return;
    }
    if (this.drawExterior) {
      renderer.render(this.exterior, this.extCamera);
      renderer.clearDepth();
    }
    renderer.render(this.interior, this.camera);
    renderer.autoClear = auto;
  }
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const loadbar = document.querySelector('#loadbar i');
const loadtext = document.getElementById('loadtext');
const progress = (p, text) => { loadbar.style.transform = `scaleX(${p})`; if (text) loadtext.textContent = text; };

async function init() {
  const canvas = document.getElementById('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

  const interior = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.02, 60);
  const extCamera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 3000);

  progress(0.08, 'Forging brass and bakelite…'); await nextFrame();
  const mats = createMaterials();
  progress(0.25, 'Raising the walls…'); await nextFrame();
  const room = buildRoom(mats);
  interior.add(room.group);

  progress(0.45, 'Wiring the console…'); await nextFrame();
  const scanner = new Scanner(renderer);
  const cons = buildConsole(mats, { scannerMaterial: scanner.material });
  interior.add(cons.group);
  // swing the monitor over the SCANNER panel to start with
  cons.controls.monitor.angle = cons.controls.monitor.vis = (4 * Math.PI) / 3;

  const effects = new Effects(interior);
  progress(0.6, 'Charting the outside world…'); await nextFrame();
  const exterior = new Exterior(ROOM_R);
  const shell = buildShell(mats, FRONT_Z);
  shell.group.visible = false;
  exterior.scene.add(shell.group);

  const hud = new HUD();
  const game = new Game({ cons, room, exterior, scanner, hud, effects });

  progress(0.7, 'Rearranging the corridors…'); await nextFrame();
  const wing = buildWing(mats, { room, exterior, game, hud });
  interior.add(wing.group); interior.add(wing.light);
  room.setHat(game.s.hat);

  progress(0.75, 'Batching geometry…'); await nextFrame();
  const mr = mergeStatic(room.group), mc = mergeStatic(cons.group);
  console.info(`static batching: room ${mr.removed}→${mr.added}, console ${mc.removed}→${mc.added}`);
  progress(0.8, 'Polishing reflections…'); await nextFrame();
  // environment reflections captured from the room itself
  const pmrem = new THREE.PMREMGenerator(renderer);
  cons.update(0.016, 0, null); room.update(0.016, 0);
  wing.group.visible = false;
  const envRT = pmrem.fromScene(interior, 0.035, 0.05, 30, { position: new THREE.Vector3(0, 1.8, 3.2), size: 256 });
  interior.environment = envRT.texture;
  interior.environmentIntensity = 0.55;
  pmrem.dispose();

  // ---------------------------------------------------------------- post
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  const dual = new DualScenePass(exterior.scene, interior, camera, extCamera);
  composer.addPass(dual);
  const outline = new OutlinePass(new THREE.Vector2(window.innerWidth, window.innerHeight), interior, camera);
  outline.edgeStrength = 2.6; outline.edgeGlow = 0.4; outline.edgeThickness = 1.2; outline.pulsePeriod = 0;
  outline.visibleEdgeColor.set(0x9ffff0); outline.hiddenEdgeColor.set(0x1a4a40);
  composer.addPass(outline);
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.38, 0.45, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  // a whisper of noise after tone mapping removes banding in dark gradients
  const dither = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uSeed: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uSeed; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
      void main(){ vec4 c = texture2D(tDiffuse, vUv); float n = h(gl_FragCoord.xy) + h(gl_FragCoord.xy + 17.17) - 1.0; gl_FragColor = vec4(c.rgb + n / 255.0, c.a); }`,
  });
  composer.addPass(dither);

  const player = new Player(camera, canvas);
  const insideControls = [...cons.controlList, room.doors.control, ...wing.controls];
  const interaction = new Interaction({ dom: canvas, camera, player, controls: insideControls, hud, outline });
  shell.control.listen((evt) => { if (evt === 'toggle') game.setDoors(!game.doorsOpen, 'door'); });
  // stepping in and out through the doorway
  const exitReason = () => {
    const env = exterior.env;
    if (game.state === 'vortex' || game.state === 'demat' || game.state === 'mat') return 'vortex';
    if (!env || env.type !== 'planet' || !exterior.heightAt) return 'space';
    if (Math.abs(exterior.hoverOffset) > 0.5) return 'hover';
    return '';
  };
  const BLOCKED = {
    vortex: 'Stepping out into the time vortex would be the last step you ever took.',
    space: 'There is nothing out there to stand on. Just vacuum and a very long fall.',
    hover: 'The ship is hovering well above the ground. Land it first.',
    closed: 'The doors are shut. Click them to open.',
  };
  let blockedAt = -10;
  player.onBlocked = (why) => {
    const now = performance.now() / 1000;
    if (now - blockedAt < 4 || !BLOCKED[why]) return;
    blockedAt = now; hud.message(BLOCKED[why], 'warn', 4);
  };
  player.groundAt = (x, z) => (exterior.heightAt ? Math.max(exterior.heightAt(x, z), -0.3) : 0) + exterior.root.position.y;
  let visitedFor = null;
  player.wing = wing;
  let wingVisited = false;
  player.onZone = (zone) => {
    if (zone === 'wing' && !wingVisited) {
      wingVisited = true;
      hud.message('The rest of the ship. It rearranges itself after every trip; the glowing floor arrows always point back to the console room.', 'good', 8);
    }
    game.inWing = zone === 'wing';
    const out = zone === 'outside';
    game.outside = out;
    shell.group.visible = out;
    dual.outside = out;
    interaction.setControls(out ? [shell.control] : insideControls);
    const here = JSON.stringify(game.s.location);
    if (out && visitedFor !== here) {
      visitedFor = here;
      const env = exterior.env;
      hud.message(`You step outside: ${env.name}${env.sub ? ' — ' + env.sub : ''}.`, 'good', 5);
    }
  };

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    camera.aspect = extCamera.aspect = w / h;
    camera.updateProjectionMatrix(); extCamera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------------------------------------------------------------- settings
  const optShadows = document.getElementById('optShadows');
  const optBloom = document.getElementById('optBloom');
  const optQuality = document.getElementById('optQuality');
  try { const q = localStorage.getItem('tardis-sim-quality'); if (q) optQuality.value = q; } catch { /* ignore */ }
  optShadows.addEventListener('change', () => { room.key.castShadow = optShadows.checked; });
  optBloom.addEventListener('change', () => { bloom.enabled = optBloom.checked; });
  // resolution by quality level; Auto and High adapt to keep the frame rate smooth
  const Q = {
    auto: { min: 0.6, max: () => Math.min(window.devicePixelRatio, 1.25), adapt: true, shadow: 2048 },
    high: { min: 0.85, max: () => Math.min(window.devicePixelRatio, 1.5), adapt: true, shadow: 2048 },
    ultra: { min: 1, max: () => Math.min(window.devicePixelRatio, 2), adapt: false, shadow: 4096 },
  };
  const quality = () => Q[optQuality.value] || Q.high;
  const maxRatio = () => quality().max();
  const applyQuality = () => {
    const q = quality();
    ratio = Math.max(q.min, maxRatio());
    renderer.setPixelRatio(ratio); resize();
    if (room.key.shadow.mapSize.x !== q.shadow) { room.key.shadow.mapSize.set(q.shadow, q.shadow); if (room.key.shadow.map) { room.key.shadow.map.dispose(); room.key.shadow.map = null; } }
    try { localStorage.setItem('tardis-sim-quality', optQuality.value); } catch { /* ignore */ }
  };
  let ratio = maxRatio();
  let adaptT = 0, adaptFrames = 0, adaptStart = performance.now();
  const adapt = () => {
    adaptFrames++;
    const now = performance.now();
    if (now - adaptStart < 1000) return;
    const fps = (adaptFrames * 1000) / (now - adaptStart);
    adaptFrames = 0; adaptStart = now; adaptT++;
    if (adaptT < 5 || document.hidden || !quality().adapt || window.__lockScale) return; // let shaders settle first
    let next = ratio;
    if (fps < 38) next = Math.max(quality().min, ratio * (fps < 26 ? 0.85 : 0.92));
    else if (fps > 55 && ratio < maxRatio()) next = Math.min(maxRatio(), ratio * 1.06);
    if (Math.abs(next - ratio) > 0.02) { ratio = next; renderer.setPixelRatio(ratio); resize(); }
    window.__renderScale = ratio;
  };
  optQuality.addEventListener('change', applyQuality);
  applyQuality();
  document.getElementById('resetSave').addEventListener('click', () => { if (confirm('Reset the ship to factory state?')) game.resetSave(); });
  document.querySelector('#help [data-close]').addEventListener('click', () => hud.toggleHelp(false));
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH' || e.code === 'F1') { e.preventDefault(); hud.toggleHelp(); }
    if (e.code === 'Escape') { hud.toggleHelp(false); hud.hideLog(); }
    if (e.code === 'KeyJ') hud.toggleChecklist();
  });

  // warm-up compile so the first frames don't hitch
  progress(0.92, 'Compiling shaders…'); await nextFrame();
  renderer.compile(interior, camera);
  renderer.compile(exterior.scene, extCamera);

  // ---------------------------------------------------------------- loop
  const timer = new THREE.Timer();
  timer.connect(document);
  let t = 0;
  let fpsAcc = 0, fpsN = 0, frameNo = 0;
  let alarmT = 0, alarmFor = null, lastTrips = game.s.trips, reshufflePending = false, roomHidden = false;
  const roomMeshes = [];
  for (const root of [room.group, cons.group]) root.traverse((o) => { if ((o.isMesh || o.isPoints) && o.visible) roomMeshes.push(o); });
  renderer.shadowMap.autoUpdate = false;
  const renderExteriorTo = (target) => {
    renderer.setRenderTarget(target);
    const sv = shell.group.visible; shell.group.visible = false;
    renderer.render(exterior.scene, exterior.scanCam);
    shell.group.visible = sv;
    renderer.setRenderTarget(null);
  };

  function frame() {
    timer.update();
    const dt = Math.min(0.05, timer.getDelta());
    t += dt;
    const P = window.__prof; let pt = P ? performance.now() : 0;
    const mark = P ? (k) => { const n = performance.now(); P[k] = (P[k] || 0) + n - pt; pt = n; } : () => {};
    game.update(dt, t); mark('game');
    const snap = game.snapshot();
    player.floating = !snap.gravity;
    const why = exitReason();
    player.exit.open = room.doors.open > 0.8;
    player.exit.allowed = player.exit.open && !why;
    player.exit.reason = why;
    // if the ship leaves while you're outside... it can't: but be safe
    if (player.zone === 'outside' && why) { player.pos.set(0, 0, ROOM_R - 0.8); player.zone = 'inside'; player.onZone('inside'); }
    player.update(dt, snap.flight.shake);
    if (player.keys.size) interaction.refreshHover();
    interaction.update(); mark('player+pick');
    cons.update(dt, t, interaction.grabbed); mark('console');
    room.update(dt, t);
    effects.update(dt, t); mark('room+fx');
    exterior.update(dt, t, { vortexIntensity: 0.4 + snap.flight.turbulence, danger: snap.alert ? 0.6 : 0 }); mark('exterior');
    // door light spill
    const open = room.doors.open;
    room.spill.color.copy(exterior.spillColor());
    room.spill.intensity = open;
    dual.drawExterior = open > 0.003 && player.zone !== 'wing';
    // ---- the inner door and the corridors behind it
    const toInner = Math.hypot(player.pos.x, player.pos.z + ROOM_R);
    room.innerDoor.setTarget((player.zone === 'inside' && toInner < 2.8) || (player.zone === 'wing' && toInner < 4.5) ? 1 : 0);
    player.inner.open = room.innerDoor.open > 0.8;
    wing.group.visible = player.zone === 'wing' || room.innerDoor.open > 0.01;
    const hideRoom = player.zone === 'wing' && toInner > 9;
    if (hideRoom !== roomHidden) { roomHidden = hideRoom; for (const m of roomMeshes) m.visible = !hideRoom; }
    wing.update(dt, t, { player, inWing: player.zone === 'wing', alert: !!snap.alert, grabbed: interaction.grabbed });
    game.awayExtra = player.zone === 'wing' ? 6 + wing.distanceHome(player.pos.x, player.pos.z) * 1.6 : 0;
    if (snap.alert && player.zone === 'wing') {
      alarmT -= dt;
      if (alarmT <= 0) { alarmT = 2.6; audio.bell(0.5); }
      if (alarmFor !== snap.alert.title) { alarmFor = snap.alert.title; hud.message(`Alarm at the console: ${snap.alert.title}! Follow the red arrows back.`, 'warn', 6); }
    } else { alarmT = 0; if (!snap.alert) alarmFor = null; }
    // the corridors move after every trip (never while you're in them)
    if (game.s.trips !== lastTrips) { lastTrips = game.s.trips; reshufflePending = true; }
    if (reshufflePending && player.zone === 'inside' && room.innerDoor.open < 0.01) {
      reshufflePending = false;
      wing.rebuild(1 + Math.floor(Math.random() * 1e6));
      if (wingVisited) hud.message('Somewhere behind the inner door, the corridors have rearranged themselves.', 'info', 5);
    }
    shell.update(dt, t, open, !!(exterior.env && exterior.env.night));
    if (dual.outside) dual.drawInterior = portalVisible(shell.portal, camera);
    extCamera.position.copy(camera.position); extCamera.quaternion.copy(camera.quaternion);
    if (extCamera.fov !== camera.fov) { extCamera.fov = camera.fov; extCamera.updateProjectionMatrix(); }
    scanner.update(dt, t, snap, renderExteriorTo); mark('scanner');
    hud.update(snap); mark('hud');
    renderer.shadowMap.needsUpdate = (frameNo++ & 1) === 0;
    dither.uniforms.uSeed.value = (frameNo % 64) * 0.731;
    composer.render(dt); mark('render');
    adapt();
    if (P) P.frames = (P.frames || 0) + 1;
    fpsN++;
    const now = performance.now();
    if (!fpsAcc) fpsAcc = now;
    if (now - fpsAcc > 2000) { window.__fps = (fpsN * 1000) / (now - fpsAcc); fpsAcc = now; fpsN = 0; }
    requestAnimationFrame(frame);
  }

  progress(1, 'Ready.');
  const enter = document.getElementById('enter');
  enter.disabled = false;
  enter.focus();
  enter.addEventListener('click', async () => {
    await audio.start();
    audio.setVolume(cons.controls.volume.index / 10);
    document.getElementById('start').classList.add('gone');
    hud.message('Welcome aboard. Press H for the flight manual.', 'good', 6);
  });
  requestAnimationFrame(frame);
  // debug handle
  window.__sim = { wing, shell, game, cons, room, exterior, player, camera, renderer, scanner, interaction, audio, composer, bloom, outline, dual, rt, interior };
}

init().catch((err) => {
  console.error(err);
  loadtext.textContent = `Failed to start: ${err.message}`;
});
