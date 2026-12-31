// The console room: dodecagonal chamber with backlit roundel walls, a domed
// ribbed ceiling, sunken grated pit around the console, the main doors and
// assorted furniture.
import * as THREE from 'three';
import * as T from './textures.js';
import { Control } from './controls.js';
import { audio } from './audio.js';
import { damp } from './util.js';
import { makeHat } from './hats.js';

export const ROOM_R = 7.0;            // wall apothem
export const WALL_H = 5.2;
export const ROOM_TOP = 7.6;
export const PIT_R = 3.2;
export const DOOR_W = 1.7, DOOR_H = 2.6;
export const INNER_W = 1.8, INNER_H = 2.6; // door at the back, into the rest of the ship
const SEG_W = 2 * ROOM_R * Math.tan(Math.PI / 12);

class DoorLeaves extends Control {
  constructor(name, opts) { super(name, opts); }
  label() { return this.isOpen ? 'OPEN' : 'CLOSED'; }
  release() { this.emit('toggle'); }
}

function tube(points, radius, mat, segs = 64) {
  const curve = new THREE.CatmullRomCurve3(points);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, radius, 10, false), mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function buildRoom(mats) {
  const group = new THREE.Group();
  group.name = 'room';

  // ------------------------------------------------------------ materials
  const roundel = T.makeRoundelTile(5);
  for (const k of Object.keys(roundel)) roundel[k].repeat.set(1, 1);
  const wallMat = new THREE.MeshStandardMaterial({
    map: roundel.map, normalMap: roundel.normalMap, roughnessMap: roundel.roughnessMap,
    emissiveMap: roundel.emissiveMap, emissive: new THREE.Color(1, 0.86, 0.66), emissiveIntensity: 0.8,
    metalness: 0.1, roughness: 1, normalScale: new THREE.Vector2(1.4, 1.4),
  });
  const plate = T.makeFloorPlate(9);
  for (const k of Object.keys(plate)) plate[k].repeat.set(14, 14);
  const floorMat = new THREE.MeshStandardMaterial({ map: plate.map, normalMap: plate.normalMap, roughnessMap: plate.roughnessMap, metalness: 0.8, roughness: 1 });
  const grate = T.makeGrating();
  grate.alphaMap.repeat.set(14, 14); grate.normalMap.repeat.set(14, 14);
  const grateMat = new THREE.MeshStandardMaterial({ color: 0x7a7c80, metalness: 0.9, roughness: 0.42, alphaMap: grate.alphaMap, normalMap: grate.normalMap, alphaTest: 0.5, side: THREE.DoubleSide });
  const hex = T.makeHexCeiling(31);
  hex.map.repeat.set(10, 4); hex.normalMap.repeat.set(10, 4);
  const ceilMat = new THREE.MeshStandardMaterial({ map: hex.map, normalMap: hex.normalMap, metalness: 0.5, roughness: 0.7, side: THREE.DoubleSide });
  const wood = T.makePaintedWood(21);
  const doorMat = new THREE.MeshStandardMaterial({ map: wood.map, normalMap: wood.normalMap, roughnessMap: wood.roughnessMap, roughness: 1, metalness: 0 });

  // ------------------------------------------------------------ walls
  // Wall piece in wall-local coords (x across the wall, y up) with UVs in
  // roundel tiles (3 across, 4 high) so cut pieces line up with full walls.
  const wallPiece = (x0, x1, y0, y1) => {
    const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, ((p.getX(i) + SEG_W / 2) / SEG_W) * 3, ((p.getY(i) - 0.35) / (WALL_H - 0.85)) * 4);
    }
    return g;
  };
  const doorWall = new THREE.Group();
  let innerWall = null;
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    const w = new THREE.Group();
    w.position.set(Math.sin(a) * ROOM_R, 0, Math.cos(a) * ROOM_R);
    w.rotation.y = a + Math.PI;
    group.add(w);
    if (k === 0) {
      const pieces = [
        wallPiece(-SEG_W / 2, -DOOR_W / 2 - 0.18, 0, WALL_H),
        wallPiece(DOOR_W / 2 + 0.18, SEG_W / 2, 0, WALL_H),
        wallPiece(-DOOR_W / 2 - 0.18, DOOR_W / 2 + 0.18, DOOR_H + 0.22, WALL_H),
      ];
      pieces.forEach((g) => { const m = new THREE.Mesh(g, wallMat); m.receiveShadow = true; w.add(m); });
      w.add(doorWall);
    } else if (k === 6) {
      const pieces = [
        wallPiece(-SEG_W / 2, -INNER_W / 2 - 0.16, 0, WALL_H),
        wallPiece(INNER_W / 2 + 0.16, SEG_W / 2, 0, WALL_H),
        wallPiece(-INNER_W / 2 - 0.16, INNER_W / 2 + 0.16, INNER_H + 0.2, WALL_H),
      ];
      pieces.forEach((g) => { const m = new THREE.Mesh(g, wallMat); m.receiveShadow = true; w.add(m); });
      innerWall = w;
    } else {
      const m = new THREE.Mesh(wallPiece(-SEG_W / 2, SEG_W / 2, 0, WALL_H), wallMat);
      m.receiveShadow = true; w.add(m);
    }
    // skirting and cornice
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(SEG_W, 0.35, 0.08), mats.gunmetal);
    skirt.position.set(0, 0.175, 0.04); skirt.receiveShadow = true;
    if (k !== 0 && k !== 6) w.add(skirt);
    else {
      const sw = (SEG_W - (k === 0 ? DOOR_W + 0.36 : INNER_W + 0.32)) / 2;
      [-1, 1].forEach((s) => { const sk = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.35, 0.08), mats.gunmetal); sk.position.set(s * (SEG_W / 2 - sw / 2), 0.175, 0.04); w.add(sk); });
    }
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(SEG_W, 0.32, 0.22), mats.brassDark);
    cornice.position.set(0, WALL_H - 0.16, 0.11); cornice.castShadow = true; w.add(cornice);
    const upl = new THREE.Mesh(new THREE.PlaneGeometry(SEG_W, 0.05), new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffc890, emissiveIntensity: 4 }));
    upl.rotation.x = -Math.PI / 2; upl.position.set(0, WALL_H + 0.001, 0.15); w.add(upl);
  }
  // corner pillars
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6 + Math.PI / 12;
    const r = ROOM_R / Math.cos(Math.PI / 12) - 0.12;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, WALL_H, 12), mats.brassDark);
    p.position.set(Math.sin(a) * r, WALL_H / 2, Math.cos(a) * r); p.castShadow = true; p.receiveShadow = true;
    group.add(p);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.3, 12), mats.gunmetal);
    base.position.set(Math.sin(a) * r, 0.15, Math.cos(a) * r); group.add(base);
  }

  // ------------------------------------------------------------ doors
  const frameMat = mats.brassDark;
  const jamb = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; doorWall.add(m); return m; };
  // doorWall local: +z points into the room (the wall group is rotated to face inward)
  jamb(0.18, DOOR_H + 0.22, 0.5, -DOOR_W / 2 - 0.09, (DOOR_H + 0.22) / 2, -0.15);
  jamb(0.18, DOOR_H + 0.22, 0.5, DOOR_W / 2 + 0.09, (DOOR_H + 0.22) / 2, -0.15);
  jamb(DOOR_W + 0.36, 0.22, 0.5, 0, DOOR_H + 0.11, -0.15);
  const sill = jamb(DOOR_W, 0.04, 0.5, 0, 0.02, -0.15); sill.material = mats.steel;
  // plaque above the doors
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.2), mats.makeLabel('MIND THE STEP', { w: 512, h: 84, font: 'bold 40px Georgia, serif' }));
  plaque.position.set(0, DOOR_H + 0.42, 0.02); doorWall.add(plaque);

  const doorCtl = new DoorLeaves('Main doors', { mats, hint: 'Click to open or close the doors.' });
  const leafW = DOOR_W / 2 - 0.005;
  const windowMat = new THREE.MeshStandardMaterial({ color: 0xe8eef0, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.35, transparent: true, opacity: 0.92 });
  const makeLeaf = (side) => {
    const hinge = new THREE.Group(); hinge.userData.dynamic = true;
    hinge.position.set(side * DOOR_W / 2, 0, 0.02);
    doorWall.add(hinge);
    const leaf = new THREE.Group(); hinge.add(leaf);
    const dir = -side; // leaf extends toward the centre
    const slab = new THREE.Mesh(new THREE.BoxGeometry(leafW, DOOR_H - 0.02, 0.06), doorMat);
    slab.position.set(dir * leafW / 2, DOOR_H / 2, 0); slab.castShadow = true; slab.receiveShadow = true; leaf.add(slab);
    doorCtl.pick(slab);
    // raised moulding panels (lower) + window grid (upper)
    const mould = (w, h, x, y) => {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), doorMat);
      f.position.set(dir * leafW / 2 + x, y, 0.035); leaf.add(f); doorCtl.pick(f);
      const inner = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, h - 0.08, 0.025), doorMat);
      inner.position.set(dir * leafW / 2 + x, y, 0.033); leaf.add(inner);
    };
    mould(leafW - 0.14, 0.5, 0, 0.42);
    mould(leafW - 0.14, 0.5, 0, 1.02);
    mould(leafW - 0.14, 0.38, 0, 1.52);
    // windows
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.17), windowMat);
      pane.position.set(dir * leafW / 2 + (c - 0.5) * 0.19, 2.02 + r * 0.21, 0.032); leaf.add(pane);
    }
    const sash = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.035), doorMat);
    sash.position.set(dir * leafW / 2, 2.12, 0.012); leaf.add(sash);
    // handle
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 12), mats.brass);
    handle.position.set(dir * (leafW - 0.09), 1.1, 0.08); leaf.add(handle);
    const hb = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.02), mats.brass); hb.position.set(dir * (leafW - 0.09), 1.1, 0.04); leaf.add(hb);
    doorCtl.pick(handle);
    // hinges
    for (const y of [0.3, 1.3, 2.3]) { const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 10), mats.brass); hg.position.set(0, y, 0.03); leaf.add(hg); }
    return hinge;
  };
  const leftHinge = makeLeaf(-1), rightHinge = makeLeaf(1);
  doorCtl.leaves = [leftHinge, rightHinge];
  const doors = {
    control: doorCtl, open: 0, target: 0, windowMat,
    setOpen(v) { this.target = v ? 1 : 0; doorCtl.isOpen = !!v; },
    update(dt) {
      this.open = damp(this.open, this.target, 2.6, dt);
      const ang = this.open * 1.45;
      // hinges at the doorWall-local edges; +z is into the room
      leftHinge.rotation.y = -ang;
      rightHinge.rotation.y = ang;
    },
  };

  // ------------------------------------------------------------ inner door
  // A sliding pair of roundel panels at the back of the room, leading to the
  // corridors. It opens by itself when someone walks up to it.
  const ijamb = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.brassDark); m.position.set(x, y, z); m.castShadow = true; innerWall.add(m); return m; };
  ijamb(0.16, INNER_H + 0.2, 0.5, -INNER_W / 2 - 0.08, (INNER_H + 0.2) / 2, -0.15);
  ijamb(0.16, INNER_H + 0.2, 0.5, INNER_W / 2 + 0.08, (INNER_H + 0.2) / 2, -0.15);
  ijamb(INNER_W + 0.32, 0.2, 0.5, 0, INNER_H + 0.1, -0.15);
  const isill = ijamb(INNER_W, 0.03, 0.5, 0, 0.015, -0.15); isill.material = mats.steel;
  const iplaque = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.16), mats.makeLabel('INTERIOR', { w: 512, h: 80, bg: '#1d1710', fg: '#e8c77a', font: 'bold 46px Georgia' }));
  iplaque.position.set(0, INNER_H + 0.42, 0.02); innerWall.add(iplaque);
  const panelMat = wallMat.clone();
  const innerPanels = [-1, 1].map((side) => {
    const pg = new THREE.Group(); pg.userData.dynamic = true; innerWall.add(pg);
    const pw = INNER_W / 2;
    const geo = new THREE.BoxGeometry(pw, INNER_H, 0.05);
    // roundel UVs on the front face so the doors match the walls
    const uv = geo.attributes.uv, pos = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + side * pw / 2 + INNER_W / 2) / 1.25, (pos.getY(i) + INNER_H / 2 - 0.35) / 1.09);
    const slab = new THREE.Mesh(geo, panelMat); slab.position.set(side * pw / 2, INNER_H / 2, 0.06); slab.castShadow = true; pg.add(slab);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.03, INNER_H, 0.07), mats.brass); edge.position.set(side > 0 ? 0.015 : -0.015, INNER_H / 2, 0.06); pg.add(edge);
    return pg;
  });
  const innerDoor = {
    open: 0, target: 0,
    setTarget(v) { if (v !== this.target) { this.target = v; audio.slide(v === 1); } },
    update(dt) {
      this.open = damp(this.open, this.target, 5, dt);
      innerPanels[0].position.x = -this.open * (INNER_W / 2 + 0.02);
      innerPanels[1].position.x = this.open * (INNER_W / 2 + 0.02);
    },
  };

  // ------------------------------------------------------------ floor
  const outerR = ROOM_R / Math.cos(Math.PI / 12) + 0.05;
  const floorGeo = new THREE.RingGeometry(PIT_R, outerR, 12, 4, Math.PI / 12);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true; group.add(floor);
  // grated pit ring
  const grateGeo = new THREE.RingGeometry(1.0, PIT_R, 64, 4);
  grateGeo.rotateX(-Math.PI / 2);
  const grating = new THREE.Mesh(grateGeo, grateMat);
  grating.receiveShadow = true; grating.castShadow = true; grating.position.y = -0.005; group.add(grating);
  // grating support beams
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, PIT_R - 1.0), mats.gunmetal);
    b.position.set(Math.sin(a) * (PIT_R + 1.0) / 2, -0.08, Math.cos(a) * (PIT_R + 1.0) / 2); b.rotation.y = a; group.add(b);
  }
  const pitWall = new THREE.Mesh(new THREE.CylinderGeometry(PIT_R, PIT_R, 0.9, 64, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a2a2c, metalness: 0.7, roughness: 0.6, side: THREE.BackSide }));
  pitWall.position.y = -0.45; group.add(pitWall);
  const pitFloor = new THREE.Mesh(new THREE.CircleGeometry(PIT_R, 64), new THREE.MeshStandardMaterial({ color: 0x101012, metalness: 0.5, roughness: 0.8 }));
  pitFloor.rotation.x = -Math.PI / 2; pitFloor.position.y = -0.9; group.add(pitFloor);
  const pitGlowMat = new THREE.MeshStandardMaterial({ color: 0, emissive: 0x3ad8ff, emissiveIntensity: 1.1 });
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5 + i * 0.6, 0.025, 8, 96), pitGlowMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = -0.86; group.add(ring);
  }
  // pipes and cable bundles in the pit
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    const pts = [];
    for (let s = 0; s <= 6; s++) { const r = 1.1 + (s / 6) * (PIT_R - 1.15); pts.push(new THREE.Vector3(Math.sin(a + s * 0.08) * r, -0.75 + Math.sin(s) * 0.05, Math.cos(a + s * 0.08) * r)); }
    group.add(tube(pts, 0.045, k % 2 ? mats.copper : mats.cable, 32));
  }
  const pitLight = new THREE.PointLight(0x3ad8ff, 5, 7, 1.6); pitLight.position.set(0, -0.55, 0); group.add(pitLight);
  // centre cap under console
  const cap = new THREE.Mesh(new THREE.CircleGeometry(1.02, 48), mats.gunmetal); cap.rotation.x = -Math.PI / 2; cap.position.y = 0.002; group.add(cap);
  // pit rim trim
  const rim = new THREE.Mesh(new THREE.TorusGeometry(PIT_R, 0.04, 8, 96), mats.brass);
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.01; group.add(rim);
  // railing segments around the pit, open toward the door and the back
  const railMat = mats.brass;
  const railR = PIT_R + 0.12;
  const postGeo = new THREE.CylinderGeometry(0.025, 0.03, 1.0, 10);
  [[0.45, 1.45], [1.75, 2.75], [3.55, 4.55], [4.85, 5.85]].forEach(([a0, a1]) => {
    const pts = []; for (let s = 0; s <= 24; s++) { const a = a0 + (a1 - a0) * (s / 24); pts.push(new THREE.Vector3(Math.sin(a) * railR, 1.0, Math.cos(a) * railR)); }
    group.add(tube(pts, 0.028, railMat, 48));
    const mid = pts.map((p) => p.clone().setY(0.55));
    group.add(tube(mid, 0.016, railMat, 48));
    for (let s = 0; s <= 3; s++) { const a = a0 + (a1 - a0) * (s / 3); const p = new THREE.Mesh(postGeo, railMat); p.position.set(Math.sin(a) * railR, 0.5, Math.cos(a) * railR); p.castShadow = true; group.add(p); }
  });

  // ------------------------------------------------------------ ceiling
  const cornerR = ROOM_R / Math.cos(Math.PI / 12);
  const profile = [
    new THREE.Vector2(0.86, ROOM_TOP), new THREE.Vector2(2.2, ROOM_TOP - 0.15), new THREE.Vector2(4.2, ROOM_TOP - 0.6),
    new THREE.Vector2(6.0, ROOM_TOP - 1.4), new THREE.Vector2(cornerR - 0.05, WALL_H),
  ];
  const ceilGeo = new THREE.LatheGeometry(profile, 12, Math.PI / 12);
  const ceiling = new THREE.Mesh(ceilGeo, ceilMat); ceiling.receiveShadow = true; group.add(ceiling);
  // ribs
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6 + Math.PI / 12;
    const pts = profile.slice().reverse().map((p) => new THREE.Vector3(Math.sin(a) * (p.x - 0.12), p.y - 0.12, Math.cos(a) * (p.x - 0.12)));
    pts[0].set(Math.sin(a) * (cornerR - 0.15), WALL_H - 0.1, Math.cos(a) * (cornerR - 0.15));
    group.add(tube(pts, 0.07, mats.brassDark, 48));
  }
  // recessed downlights in the ceiling ring
  const dlMat = new THREE.MeshStandardMaterial({ color: 0, emissive: 0xfff0d8, emissiveIntensity: 5 });
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.12, 24), dlMat);
    const r = 4.9, y = ROOM_TOP - 0.92;
    d.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
    d.lookAt(0, -10, 0); group.add(d);
    const bez = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 8, 24), mats.chrome);
    bez.position.copy(d.position); bez.lookAt(0, -10, 0); group.add(bez);
  }
  // ceiling ring light around rotor shaft
  const haloMat = new THREE.MeshStandardMaterial({ color: 0, emissive: 0x7ee8ff, emissiveIntensity: 3 });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.05, 10, 64), haloMat);
  halo.rotation.x = Math.PI / 2; halo.position.y = ROOM_TOP - 0.12; group.add(halo);

  // cables sagging from the ceiling to the rotor shaft
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + 0.35;
    const r0 = 2.6 + (k % 3) * 0.55, y0 = ROOM_TOP - 0.2 - (r0 - 2.6) * 0.18;
    const r1 = 0.62, y1 = 4.1 + (k % 4) * 0.35;
    const sag = 0.7 + (k % 3) * 0.35;
    const pts = [];
    for (let s2 = 0; s2 <= 8; s2++) {
      const f = s2 / 8;
      const r = r0 + (r1 - r0) * f, aa = a + f * 0.12;
      pts.push(new THREE.Vector3(Math.sin(aa) * r, y0 + (y1 - y0) * f - Math.sin(f * Math.PI) * sag, Math.cos(aa) * r));
    }
    group.add(tube(pts, 0.02 + (k % 3) * 0.009, k === 4 ? mats.cableRed : mats.cable, 48));
  }

  // ------------------------------------------------------------ furniture
  // hat stand by the door
  const stand = new THREE.Group(); stand.position.set(-1.9, 0, ROOM_R - 0.6); group.add(stand);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.85, 12), mats.bakelite); pole.position.y = 0.925; pole.castShadow = true; stand.add(pole);
  for (let i = 0; i < 4; i++) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.4, 8), mats.bakelite);
    const a = (i / 4) * Math.PI * 2; leg.position.set(Math.cos(a) * 0.15, 0.08, Math.sin(a) * 0.15); leg.rotation.set(Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1); stand.add(leg);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 12, Math.PI), mats.brass); hook.position.set(Math.cos(a) * 0.06, 1.72, Math.sin(a) * 0.06); hook.rotation.y = -a; stand.add(hook);
  }
  const scarfMat = new THREE.MeshStandardMaterial({ color: 0x8a2a1a, roughness: 0.95 });
  const scarf = tube([new THREE.Vector3(0.06, 1.74, 0), new THREE.Vector3(0.12, 1.3, 0.04), new THREE.Vector3(0.1, 0.85, 0.06), new THREE.Vector3(0.14, 0.55, 0.02)], 0.04, scarfMat, 24);
  scarf.scale.set(1, 1, 0.4); stand.add(scarf);
  const hatHolder = new THREE.Group(); hatHolder.userData.dynamic = true;
  hatHolder.position.set(-0.05, 1.855, 0.03); hatHolder.rotation.z = 0.12; stand.add(hatHolder);
  const setHat = (kind) => { hatHolder.clear(); hatHolder.add(makeHat(kind)); };
  setHat('trilby');

  // leather armchair
  const chair = new THREE.Group(); chair.position.set(4.6, 0, 3.2); chair.rotation.y = -2.3; group.add(chair);
  const leather = new THREE.MeshPhysicalMaterial({ color: 0x4a2414, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.6 });
  const rbox = (w, h, d, x, y, z) => { const geo = new THREE.BoxGeometry(w, h, d, 4, 4, 4); const p = geo.attributes.position; const v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 0.9 + 0.1 * Math.cos(v.x / w * 2) * Math.cos(v.y / h * 2) * Math.cos(v.z / d * 2); p.setXYZ(i, v.x * k, v.y * k, v.z * k); } geo.computeVertexNormals(); const m = new THREE.Mesh(geo, leather); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; chair.add(m); };
  rbox(0.9, 0.42, 0.8, 0, 0.32, 0); rbox(0.9, 0.75, 0.2, 0, 0.75, -0.36); rbox(0.18, 0.35, 0.8, -0.44, 0.6, 0); rbox(0.18, 0.35, 0.8, 0.44, 0.6, 0);
  for (const [x, z] of [[-0.38, -0.32], [0.38, -0.32], [-0.38, 0.32], [0.38, 0.32]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.12, 8), mats.brassDark); l.position.set(x, 0.06, z); chair.add(l); }
  // side table with books and a lamp
  const table = new THREE.Group(); table.position.set(5.4, 0, 2.0); group.add(table);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 32), new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 0.4 })); top.position.y = 0.62; top.castShadow = true; table.add(top);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.6, 12), mats.brassDark); leg.position.y = 0.3; table.add(leg);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.03, 24), mats.brassDark); foot.position.y = 0.015; table.add(foot);
  const bookCols = [0x6a1a1a, 0x1a3a5a, 0x2a4a2a, 0x5a4a1a];
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.045, 0.16), new THREE.MeshStandardMaterial({ color: bookCols[i], roughness: 0.8 })); b.position.set(-0.06, 0.665 + i * 0.046, 0.05); b.rotation.y = i * 0.25; b.castShadow = true; table.add(b); }
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.04, 20), mats.brass); lampBase.position.set(0.15, 0.66, -0.1); table.add(lampBase);
  const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.35, 8), mats.brass); lampPole.position.set(0.15, 0.84, -0.1); table.add(lampPole);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.14, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a5a3a, emissive: 0xffb060, emissiveIntensity: 0.6, side: THREE.DoubleSide, roughness: 0.6 }));
  shade.position.set(0.15, 1.02, -0.1); table.add(shade);
  shade.material.emissiveIntensity = 1.6;

  // toolbox and spare parts near the wall
  const toolbox = new THREE.Group(); toolbox.position.set(-4.8, 0, -3.6); toolbox.rotation.y = 0.9; group.add(toolbox);
  const tb = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.3), mats.redPlastic); tb.position.y = 0.15; tb.castShadow = true; toolbox.add(tb);
  const tbh = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 6, 16, Math.PI), mats.chrome); tbh.position.y = 0.3; toolbox.add(tbh);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.7), new THREE.MeshStandardMaterial({ color: 0x6a5032, roughness: 0.9 })); crate.position.set(0.6, 0.275, -0.4); crate.rotation.y = 0.3; crate.castShadow = true; toolbox.add(crate);
  const spare = new THREE.Mesh(new THREE.TorusKnotGeometry(0.1, 0.03, 64, 8), mats.copper); spare.position.set(0.6, 0.62, -0.4); toolbox.add(spare);

  // ------------------------------------------------------------ lights
  const hemi = new THREE.HemisphereLight(0xffe8d0, 0x202830, 0.5);
  group.add(hemi);
  const key = new THREE.SpotLight(0xfff0dc, 45, 14, 0.62, 0.6, 1.6);
  key.position.set(1.2, ROOM_TOP - 0.4, 2.0); key.target.position.set(0, 1, 0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0002; key.shadow.normalBias = 0.02;
  key.shadow.camera.near = 1; key.shadow.camera.far = 12;
  group.add(key, key.target);

  const sconces = [];
  [Math.PI / 2, -Math.PI / 2, Math.PI].forEach((a) => {
    const r = ROOM_R - 0.3;
    const s = { position: new THREE.Vector3(Math.sin(a) * r, 3.2, Math.cos(a) * r), intensity: 0 };
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 10), new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffc080, emissiveIntensity: 6 }));
    bulb.position.copy(s.position); group.add(bulb);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8), mats.brass); arm.rotation.x = Math.PI / 2;
    arm.position.set(Math.sin(a) * (r + 0.15), 3.2, Math.cos(a) * (r + 0.15)); arm.rotation.y = a; group.add(arm);
    const shadeS = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 0.18, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0xc8954a, metalness: 1, roughness: 0.3, side: THREE.DoubleSide }));
    shadeS.position.copy(s.position).add(new THREE.Vector3(0, 0.12, 0)); group.add(shadeS);
    sconces.push({ light: s, bulb });
  });
  // light spilling in from outside when the doors are open: a fake volumetric
  // shaft plus a glow on the floor (much cheaper than another real light)
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(0) }, uOpen: { value: 0 } },
    vertexShader: `varying float vAlong; varying vec3 vN; varying vec3 vV;
      void main(){ vAlong = uv.y; vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpen; varying float vAlong; varying vec3 vN; varying vec3 vV;
      void main(){ float face = pow(abs(dot(normalize(vN), normalize(vV))), 2.5);
        gl_FragColor = vec4(uColor * uOpen * face * pow(vAlong, 2.0) * 0.16, 1.0); }`,
  });
  // soft cone from the doorway spreading into the room and down to the floor
  const shaftGeo = new THREE.CylinderGeometry(1.0, 2.1, 4.2, 32, 1, true);
  shaftGeo.rotateX(Math.PI / 2); // top (narrow) toward +z = the doors
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  shaft.scale.set(0.95, 0.75, 1);
  shaft.position.set(0, 1.0, ROOM_R - 2.05); shaft.rotation.x = 0.22;
  shaft.userData.keep = true; shaft.renderOrder = 5; group.add(shaft);
  const poolMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: shaftMat.uniforms,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uColor; uniform float uOpen; varying vec2 vUv;
      void main(){ vec2 p = (vUv - vec2(0.5, 1.0)) * vec2(1.6, 1.0); float d = length(p);
        gl_FragColor = vec4(uColor * uOpen * smoothstep(1.0, 0.0, d) * 0.9, 1.0); }`,
  });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.6), poolMat);
  pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.012, ROOM_R - 1.85); pool.userData.keep = true; group.add(pool);
  const spill = { color: shaftMat.uniforms.uColor.value, set intensity(v) { shaftMat.uniforms.uOpen.value = v; } };

  const base = {
    wallEmissive: wallMat.emissiveIntensity, key: key.intensity, hemi: hemi.intensity,
    sconce: 6, dl: dlMat.emissiveIntensity, halo: haloMat.emissiveIntensity,
  };
  const alertColor = new THREE.Color(1, 0.12, 0.06), normalColor = new THREE.Color(1, 0.86, 0.66);
  const TINTS = [new THREE.Color(1, 0.86, 0.66), new THREE.Color(0.85, 0.92, 1), new THREE.Color(0.55, 1, 0.8), new THREE.Color(0.8, 0.6, 1)];
  const room = {
    group, doors, innerDoor, setHat, wallMat, floorMat, grateMat, pitGlowMat, haloMat, spill, key,
    dimmer: 0.75, alert: 0, flicker: 0, power: 1,
    setTint(i) { normalColor.copy(TINTS[i] || TINTS[0]); },
    update(dt, t) {
      doors.update(dt);
      innerDoor.update(dt);
      const flick = this.flicker > 0 ? (Math.random() < this.flicker ? 0.25 + Math.random() * 0.4 : 1) : 1;
      const k = (0.25 + this.dimmer * 1.0) * this.power * flick;
      const pulse = this.alert > 0 ? (0.6 + 0.4 * Math.sin(t * 4)) : 1;
      wallMat.emissiveIntensity = base.wallEmissive * k * pulse;
      wallMat.emissive.copy(normalColor).lerp(alertColor, this.alert);
      key.intensity = base.key * k;
      hemi.intensity = base.hemi * k;
      dlMat.emissiveIntensity = base.dl * k;
      haloMat.emissive.setHex(0x7ee8ff).lerp(alertColor, this.alert);
      for (const s of sconces) s.bulb.material.emissiveIntensity = 6 * k;
    },
  };
  return room;
}
