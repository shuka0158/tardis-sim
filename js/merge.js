// Static batching: bakes every non-moving, non-interactive mesh under a root
// into one mesh per material to cut draw calls by an order of magnitude.
// Anything under an object flagged userData.dynamic, or itself pickable
// (userData.control), is left untouched.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function normalise(geo) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

export function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const walk = (obj, blocked) => {
    const isBlocked = blocked || obj.userData.dynamic === true;
    if (obj.isMesh && !obj.isInstancedMesh && !isBlocked && !obj.userData.control && !obj.userData.keep && obj.material && !Array.isArray(obj.material) && obj.material.visible !== false) {
      const key = obj.material.uuid;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(obj);
    }
    for (const c of obj.children) walk(c, isBlocked);
  };
  walk(root, false);
  let removed = 0, added = 0;
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const geos = [];
    let cast = false, receive = false;
    for (const m of list) {
      const g = normalise(m.geometry);
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      geos.push(g);
      cast = cast || m.castShadow; receive = receive || m.receiveShadow;
    }
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, list[0].material);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    mesh.name = `merged:${list[0].material.type}`;
    root.add(mesh);
    added++;
    for (const m of list) { m.parent.remove(m); removed++; }
  }
  return { removed, added };
}
