// Shared PBR material library.
import * as THREE from 'three';
import * as T from './textures.js';

export function createMaterials() {
  const grain = T.makeGrainRoughness(7, 0.45, 0.4);
  const brushed = T.makeBrushed(3);
  const knurl = T.makeKnurl();

  const m = {};
  m.brass = new THREE.MeshStandardMaterial({ color: 0xc8954a, metalness: 1, roughness: 0.32, roughnessMap: grain });
  m.brassDark = new THREE.MeshStandardMaterial({ color: 0x8a6232, metalness: 1, roughness: 0.42, roughnessMap: grain });
  m.copper = new THREE.MeshStandardMaterial({ color: 0xb66a42, metalness: 1, roughness: 0.35, roughnessMap: grain });
  m.chrome = new THREE.MeshStandardMaterial({ color: 0xe8e8ec, metalness: 1, roughness: 0.12 });
  m.steel = new THREE.MeshStandardMaterial({ color: 0x9a9da3, metalness: 1, roughness: 0.38, roughnessMap: brushed });
  m.gunmetal = new THREE.MeshStandardMaterial({ color: 0x3d3f44, metalness: 0.9, roughness: 0.45, roughnessMap: grain });
  m.blackMetal = new THREE.MeshStandardMaterial({ color: 0x18181a, metalness: 0.8, roughness: 0.5, roughnessMap: grain });
  m.bakelite = new THREE.MeshPhysicalMaterial({ color: 0x120d0a, metalness: 0, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.2 });
  m.bakeliteKnurl = new THREE.MeshPhysicalMaterial({ color: 0x120d0a, metalness: 0, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.3, normalMap: knurl, normalScale: new THREE.Vector2(0.8, 0.8) });
  m.redPlastic = new THREE.MeshPhysicalMaterial({ color: 0xa3150f, roughness: 0.3, clearcoat: 0.7 });
  m.creamPlastic = new THREE.MeshPhysicalMaterial({ color: 0xe8dcc0, roughness: 0.35, clearcoat: 0.5 });
  m.yellowPlastic = new THREE.MeshPhysicalMaterial({ color: 0xd4a016, roughness: 0.3, clearcoat: 0.6 });
  m.rubber = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
  m.cable = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.55, metalness: 0.1 });
  m.cableRed = new THREE.MeshStandardMaterial({ color: 0x5a1612, roughness: 0.5 });
  // Reflective transparent glass (no transmission pass: far cheaper, looks the same at this scale)
  m.glass = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0, roughness: 0.03, ior: 1.5, specularIntensity: 1,
    transparent: true, opacity: 0.14, depthWrite: false, envMapIntensity: 1.6,
  });
  m.glassTint = new THREE.MeshPhysicalMaterial({
    color: 0xbfe6ff, metalness: 0, roughness: 0.05, ior: 1.45, specularIntensity: 1, clearcoat: 1, clearcoatRoughness: 0.05,
    transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4,
  });
  m.screenBezel = new THREE.MeshStandardMaterial({ color: 0x24211d, metalness: 0.7, roughness: 0.4 });

  const panel = T.makeConsolePanel(11);
  for (const k of ['map', 'normalMap', 'roughnessMap']) { panel[k].repeat.set(0.55, 0.55); panel[k].offset.set(0.5, 0.5); }
  m.consolePanel = new THREE.MeshStandardMaterial({
    map: panel.map, normalMap: panel.normalMap, roughnessMap: panel.roughnessMap,
    metalness: 0.6, roughness: 1, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.7,
  });
  m.consoleBody = new THREE.MeshStandardMaterial({ color: 0x5a4430, metalness: 0.85, roughness: 0.5, roughnessMap: grain });

  // emissive lamp materials are created per-instance (so they can blink); helpers:
  m.makeLamp = (color, intensity = 3) => new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(0.3), emissive: new THREE.Color(color), emissiveIntensity: intensity, roughness: 0.25,
  });
  m.makeLabel = (text, opts) => new THREE.MeshStandardMaterial({ map: T.makeLabelTexture(text, opts), metalness: 0.6, roughness: 0.45 });
  return m;
}
