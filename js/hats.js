// Hats for the wardrobe and the hat stand in the console room.
import * as THREE from 'three';

export const HATS = {
  trilby: { name: 'Brown trilby' },
  bowler: { name: 'Bowler hat' },
  fez: { name: 'Fez' },
  stetson: { name: 'Stetson' },
  tophat: { name: 'Top hat' },
  flatcap: { name: 'Flat cap' },
};

const mat = (color, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough });

// Builds a hat with its brim resting at y = 0, crown upward. About 0.34 m across.
export function makeHat(kind) {
  const g = new THREE.Group();
  const add = (geo, m, y = 0, sx = 1, sz = 1) => { const o = new THREE.Mesh(geo, m); o.position.y = y; o.scale.set(sx, 1, sz); o.castShadow = true; g.add(o); return o; };
  switch (kind) {
    case 'bowler': {
      const m = mat(0x15130f, 0.75);
      add(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 32), m, 0.006, 1, 0.9);
      add(new THREE.SphereGeometry(0.095, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), m, 0.01, 1, 0.9).scale.y = 1.15;
      add(new THREE.CylinderGeometry(0.097, 0.097, 0.022, 32), mat(0x0a0908, 0.5), 0.022, 1, 0.9);
      break;
    }
    case 'fez': {
      const m = mat(0x9a1414, 0.8);
      add(new THREE.CylinderGeometry(0.07, 0.085, 0.13, 32), m, 0.065);
      const tassel = add(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 6), mat(0x111111), 0.13);
      tassel.position.x = 0.03; tassel.rotation.z = 0.9;
      add(new THREE.SphereGeometry(0.012, 10, 8), mat(0x111111), 0.12).position.x = 0.07;
      break;
    }
    case 'stetson': {
      const m = mat(0x7a5634, 0.85);
      const brim = new THREE.LatheGeometry([new THREE.Vector2(0.09, 0.0), new THREE.Vector2(0.15, 0.012), new THREE.Vector2(0.2, 0.04), new THREE.Vector2(0.2, 0.048), new THREE.Vector2(0.15, 0.02), new THREE.Vector2(0.09, 0.01)], 40);
      add(brim, m, 0, 1, 0.85);
      add(new THREE.CylinderGeometry(0.085, 0.1, 0.13, 32), m, 0.075, 1, 0.85);
      add(new THREE.CylinderGeometry(0.101, 0.101, 0.02, 32), mat(0x2a1a0e, 0.6), 0.025, 1, 0.85);
      break;
    }
    case 'tophat': {
      const m = mat(0x0c0c0e, 0.5);
      add(new THREE.CylinderGeometry(0.17, 0.17, 0.01, 32), m, 0.005, 1, 0.88);
      add(new THREE.CylinderGeometry(0.1, 0.095, 0.2, 32), m, 0.105, 1, 0.88);
      add(new THREE.CylinderGeometry(0.097, 0.097, 0.035, 32), mat(0x3a0c10, 0.5), 0.03, 1, 0.88);
      break;
    }
    case 'flatcap': {
      const m = mat(0x5d5a4c, 0.95);
      add(new THREE.SphereGeometry(0.11, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), m, 0.0, 1, 1.1).scale.y = 0.45;
      const peak = add(new THREE.CylinderGeometry(0.1, 0.1, 0.01, 24, 1, false, -0.9, 1.8), m, 0.01, 1, 0.9);
      peak.position.z = 0.04;
      break;
    }
    default: { // trilby
      const m = mat(0x3a2a1c, 0.95);
      add(new THREE.CylinderGeometry(0.17, 0.17, 0.012, 32), m, 0.006, 1, 0.9);
      add(new THREE.CylinderGeometry(0.085, 0.1, 0.11, 24), m, 0.062, 1, 0.9);
      add(new THREE.CylinderGeometry(0.101, 0.101, 0.025, 24), mat(0x1a1210, 0.6), 0.025, 1, 0.9);
    }
  }
  return g;
}
