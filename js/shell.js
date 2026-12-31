// The ship's outer shell as seen from outside: a weathered blue wooden
// call box. Its front doorway lines up exactly with the console-room doors,
// and a depth-only "portal" plane lets the interior show through it, so the
// inside really is bigger than the outside.
import * as THREE from 'three';
import { Control } from './controls.js';
import { makePaintedWood } from './textures.js';

export const SHELL_W = 2.3;      // outer width/depth of the box
export const SHELL_H = 3.35;     // height to the top of the sign boxes
export const SHELL_DOOR_W = 1.7, SHELL_DOOR_H = 2.6;

class ShellDoors extends Control {
  constructor() { super('Ship doors', { hint: 'Click to open or close the doors.' }); this.isOpen = false; }
  label() { return this.isOpen ? 'OPEN' : 'CLOSED'; }
  release() { this.emit('toggle'); }
}

function signTexture(text, { w = 1024, h = 96, font = 'bold 58px Arial, Helvetica, sans-serif', bg = '#0b0f17', fg = '#f4f1e8' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function noticeTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = '#ece6d4'; g.fillRect(0, 0, 256, 320);
  g.strokeStyle = '#2a2a2a'; g.lineWidth = 6; g.strokeRect(10, 10, 236, 300);
  g.fillStyle = '#1d1d1d'; g.textAlign = 'center';
  g.font = 'bold 26px Georgia, serif'; g.fillText('PUBLIC', 128, 58); g.fillText('TELEPHONE', 128, 90);
  g.font = '17px Georgia, serif';
  ['FREE', 'FOR USE OF', 'PUBLIC', '', 'ADVICE & ASSISTANCE', 'OBTAINABLE', 'IMMEDIATELY', '', 'PULL TO OPEN'].forEach((l, i) => g.fillText(l, 128, 132 + i * 21));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildShell(mats, frontZ) {
  const group = new THREE.Group();
  group.name = 'shell';
  const wood = makePaintedWood(77);
  const blue = new THREE.MeshStandardMaterial({ map: wood.map, normalMap: wood.normalMap, roughnessMap: wood.roughnessMap, color: new THREE.Color(2.3, 2.4, 2.6), roughness: 1, metalness: 0 });
  // sky fill so the faces turned away from the sun aren't pitch black
  blue.emissiveMap = wood.map; blue.emissive = new THREE.Color(1, 1, 1); blue.emissiveIntensity = 0.5;
  const blueDark = blue.clone(); blueDark.color.setRGB(1.6, 1.7, 1.9); blueDark.emissiveIntensity = 0.35;
  const frost = new THREE.MeshStandardMaterial({ color: 0xf2efe4, emissive: 0xfff1d0, emissiveIntensity: 0.55, roughness: 0.4 });
  const sign = new THREE.MeshStandardMaterial({ map: signTexture('POLICE   PUBLIC   CALL   BOX'), emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0, roughness: 0.6 });
  sign.emissiveMap = sign.map; sign.emissiveIntensity = 0.5;

  const cz = frontZ - SHELL_W / 2; // centre of the footprint
  const half = SHELL_W / 2;
  const post = 0.28;
  const add = (geo, mat, x, y, z, parent = group) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

  // plinth, corner posts
  add(new THREE.BoxGeometry(SHELL_W + 0.14, 0.14, SHELL_W + 0.14), blueDark, 0, 0.07, cz);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(post, SHELL_H, post), blue, sx * (half - post / 2), SHELL_H / 2, cz + sz * (half - post / 2));

  // one wall face; `front` leaves the doorway open (real leaves are added separately)
  const faceW = SHELL_W - post * 2;
  const makeLeafDetail = (parent, w, x0, dir) => {
    // raised panels below, a frosted 2x3 window above
    for (let i = 0; i < 3; i++) {
      add(new THREE.BoxGeometry(w - 0.16, 0.46, 0.03), blueDark, x0 + dir * w / 2, 0.38 + i * 0.56, 0.035, parent);
    }
    const winY = SHELL_DOOR_H - 0.42;
    add(new THREE.BoxGeometry(w - 0.12, 0.56, 0.04), blue, x0 + dir * w / 2, winY, 0.02, parent);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry((w - 0.26) / 3 - 0.025, 0.2), frost);
      pane.position.set(x0 + dir * w / 2 + (c - 1) * ((w - 0.26) / 3), winY - 0.12 + r * 0.24, 0.042);
      parent.add(pane);
    }
  };
  const makeFace = (front) => {
    const f = new THREE.Group();
    // header with sign box
    add(new THREE.BoxGeometry(faceW, SHELL_H - SHELL_DOOR_H - 0.02, 0.1), blue, 0, (SHELL_H + SHELL_DOOR_H) / 2, -0.05, f);
    const signBox = add(new THREE.BoxGeometry(SHELL_W + 0.1, 0.36, 0.12), blue, 0, SHELL_H - 0.24, 0.08, f);
    void signBox;
    const s = new THREE.Mesh(new THREE.PlaneGeometry(SHELL_W - 0.2, 0.24), sign); s.position.set(0, SHELL_H - 0.24, 0.141); f.add(s);
    // jamb fillers either side of the doorway
    const jw = (faceW - SHELL_DOOR_W) / 2;
    if (jw > 0.005) for (const sx of [-1, 1]) add(new THREE.BoxGeometry(jw, SHELL_DOOR_H, 0.1), blue, sx * (SHELL_DOOR_W / 2 + jw / 2), SHELL_DOOR_H / 2, -0.05, f);
    if (!front) {
      // closed dummy doors
      const leafW = SHELL_DOOR_W / 2;
      add(new THREE.BoxGeometry(SHELL_DOOR_W, SHELL_DOOR_H, 0.08), blue, 0, SHELL_DOOR_H / 2, -0.06, f);
      add(new THREE.BoxGeometry(0.05, SHELL_DOOR_H, 0.03), blueDark, 0, SHELL_DOOR_H / 2, 0.0, f);
      makeLeafDetail(f, leafW, -SHELL_DOOR_W / 2, 1);
      makeLeafDetail(f, leafW, SHELL_DOOR_W / 2, -1);
    }
    return f;
  };
  const faces = [];
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const f = makeFace(k === 0);
    f.position.set(Math.sin(a) * half, 0, cz + Math.cos(a) * half);
    f.rotation.y = a;
    group.add(f); faces.push(f);
  }

  // stepped roof and lamp
  add(new THREE.BoxGeometry(SHELL_W + 0.16, 0.12, SHELL_W + 0.16), blue, 0, SHELL_H + 0.06, cz);
  add(new THREE.BoxGeometry(SHELL_W - 0.06, 0.12, SHELL_W - 0.06), blue, 0, SHELL_H + 0.18, cz);
  const roofGeo = new THREE.ConeGeometry((SHELL_W - 0.2) * Math.SQRT1_2, 0.24, 4, 1);
  roofGeo.rotateY(Math.PI / 4);
  add(roofGeo, blue, 0, SHELL_H + 0.36, cz);
  add(new THREE.CylinderGeometry(0.13, 0.15, 0.06, 16), blueDark, 0, SHELL_H + 0.5, cz);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff0c8, emissiveIntensity: 1.6, roughness: 0.2, transparent: true, opacity: 0.95 });
  const lamp = add(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 16), lampMat, 0, SHELL_H + 0.65, cz);
  lamp.castShadow = false;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    add(new THREE.BoxGeometry(0.02, 0.26, 0.02), blueDark, Math.sin(a) * 0.09, SHELL_H + 0.65, cz + Math.cos(a) * 0.09);
  }
  add(new THREE.CylinderGeometry(0.02, 0.12, 0.08, 16), blueDark, 0, SHELL_H + 0.81, cz);
  const lampLight = new THREE.PointLight(0xffe7b8, 0, 14, 2);
  lampLight.position.set(0, SHELL_H + 0.65, cz);
  group.add(lampLight);

  // working front doors, hinged at the outer edges, swinging outward
  const ctl = new ShellDoors();
  const leafW = SHELL_DOOR_W / 2 - 0.004;
  const makeLeaf = (side) => {
    const hinge = new THREE.Group();
    hinge.position.set(side * SHELL_DOOR_W / 2, 0, frontZ - 0.05);
    group.add(hinge);
    const dir = -side;
    const slab = add(new THREE.BoxGeometry(leafW, SHELL_DOOR_H - 0.02, 0.06), blue, dir * leafW / 2, SHELL_DOOR_H / 2, 0, hinge);
    ctl.pick(slab);
    makeLeafDetail(hinge, leafW, 0, dir);
    if (side < 0) {
      const n = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.38), new THREE.MeshStandardMaterial({ map: noticeTexture(), roughness: 0.7 }));
      n.position.set(dir * leafW / 2, 1.5, 0.054); hinge.add(n); ctl.pick(n);
    }
    const handle = add(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 10), mats.brass, dir * (leafW - 0.08), 1.2, 0.07, hinge);
    ctl.pick(handle);
    const lock = add(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 14), mats.brass, dir * (leafW - 0.08), 1.36, 0.04, hinge);
    lock.rotation.x = Math.PI / 2;
    return hinge;
  };
  const leftHinge = makeLeaf(-1), rightHinge = makeLeaf(1);

  // depth-only portal over the doorway: whatever is behind it is masked out,
  // leaving the (already rendered) console room visible
  const portalMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
  const portal = new THREE.Mesh(new THREE.PlaneGeometry(SHELL_DOOR_W, SHELL_DOOR_H), portalMat);
  portal.position.set(0, SHELL_DOOR_H / 2, frontZ - 0.01);
  portal.renderOrder = -100;
  group.add(portal);
  // the inside faces of the box are never seen except through the portal, where they are masked

  let open = 0;
  return {
    group, control: ctl, portal, lampLight, lampMat, frost,
    centerZ: cz, frontZ,
    update(dt, t, doorsOpen, night) {
      open = doorsOpen;
      ctl.isOpen = open > 0.5;
      const ang = open * 1.5;
      leftHinge.rotation.y = -ang;
      rightHinge.rotation.y = ang;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
      lampMat.emissiveIntensity = 1.2 + pulse * 0.6;
      lampLight.intensity = night ? 3 + pulse * 1.5 : 0;
      portal.visible = open > 0.02;
      frost.emissiveIntensity = night ? 0.9 : 0.35;
      sign.emissiveIntensity = night ? 0.9 : 0.25;
      blue.emissiveIntensity = night ? 0.3 : 0.55; blueDark.emissiveIntensity = night ? 0.2 : 0.38;
    },
  };
}

// Is the portal (doorway) inside the camera frustum? Used to skip the interior render.
const _frustum = new THREE.Frustum(), _m = new THREE.Matrix4(), _box = new THREE.Box3();
export function portalVisible(portal, camera) {
  camera.updateMatrixWorld();
  _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_m);
  portal.updateWorldMatrix(true, false);
  if (!portal.geometry.boundingBox) portal.geometry.computeBoundingBox();
  _box.copy(portal.geometry.boundingBox).applyMatrix4(portal.matrixWorld);
  // the doorway faces +z: from behind it can't be seen
  if (!portal.visible || camera.position.z < portal.position.z) return false;
  return _frustum.intersectsBox(_box);
}

