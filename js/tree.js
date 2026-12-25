/**
 * The tree itself: hundreds of tiny gift boxes, polished gold baubles, red
 * berries and candy canes spiralling around a cone, plus a faceted golden
 * diamond on top (the crown from the video version) and floating gold dust.
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { mainGroup, clock } from './scene.js';
import { Particle, particleSystem, registerInstancedMesh } from './particle.js';
import { createCaneTexture } from './utils.js';

let topDiamond = null;

export function createTree() {
  const caneCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.5, 0),
    new THREE.Vector3(0, 0.3, 0),
    new THREE.Vector3(0.1, 0.5, 0),
    new THREE.Vector3(0.3, 0.4, 0),
  ]);

  const geo = {
    sphere: new THREE.SphereGeometry(0.5, 26, 18),
    box: new THREE.BoxGeometry(0.55, 0.55, 0.55),
    cane: new THREE.TubeGeometry(caneCurve, 16, 0.08, 8, false),
  };

  const mat = {
    gold: new THREE.MeshStandardMaterial({
      color: CONFIG.colors.champagneGold,
      metalness: 1.0,
      roughness: 0.1,
      envMapIntensity: 2.0,
      emissive: 0x443300,
      emissiveIntensity: 0.3,
    }),
    green: new THREE.MeshStandardMaterial({
      color: CONFIG.colors.deepGreen,
      metalness: 0.2,
      roughness: 0.8,
      emissive: 0x002200,
      emissiveIntensity: 0.2,
    }),
    red: new THREE.MeshPhysicalMaterial({
      color: CONFIG.colors.accentRed,
      metalness: 0.3,
      roughness: 0.2,
      clearcoat: 1.0,
      emissive: 0x330000,
    }),
    cane: new THREE.MeshStandardMaterial({ map: createCaneTexture(), roughness: 0.4 }),
  };

  const kinds = [
    { type: 'BOX', geo: geo.box, mat: mat.green, weight: 0.40 },
    { type: 'GOLD_BOX', geo: geo.box, mat: mat.gold, weight: 0.30 },
    { type: 'GOLD_SPHERE', geo: geo.sphere, mat: mat.gold, weight: 0.22 },
    { type: 'RED', geo: geo.sphere, mat: mat.red, weight: 0.05 },
    { type: 'CANE', geo: geo.cane, mat: mat.cane, weight: 0.03 },
  ];

  const assignments = rollKinds(kinds, CONFIG.particles.count);

  kinds.forEach((kind, k) => {
    const total = assignments[k];
    if (!total) return;
    const instanced = makeInstancedMesh(kind.geo, kind.mat, total);

    for (let i = 0; i < total; i++) {
      const holder = new THREE.Object3D();
      holder.scale.setScalar(0.4 + Math.random() * 0.5);
      holder.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      particleSystem.push(new Particle(holder, kind.type, false, { mesh: instanced, index: i }));
    }
  });

  topDiamond = createTopDiamond();
  mainGroup.add(topDiamond);
}

function rollKinds(kinds, total) {
  const counts = new Array(kinds.length).fill(0);
  for (let i = 0; i < total; i++) {
    let r = Math.random();
    let k = 0;
    while (k < kinds.length - 1 && (r -= kinds[k].weight) >= 0) k++;
    counts[k]++;
  }
  return counts;
}

function makeInstancedMesh(geometry, material, count) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  registerInstancedMesh(mesh);
  mainGroup.add(mesh);
  return mesh;
}

function createTopDiamond() {
  // The early video build used a faceted octahedron diamond, not a flat star.
  // It stays at the top in every mode, just like the crown in the reference.
  const geometry = new THREE.OctahedronGeometry(1.2, 0);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffdd88,
    emissive: 0xffaa00,
    emissiveIntensity: 1.05,
    metalness: 1.0,
    roughness: 0.0,
  });
  const diamond = new THREE.Mesh(geometry, material);
  diamond.position.set(0, CONFIG.particles.treeHeight / 2 + 1.2, 0);
  diamond.scale.set(0.86, 1.12, 0.86);
  return diamond;
}

export function updateStar() {
  if (!topDiamond) return;
  const t = clock.elapsedTime;
  topDiamond.rotation.y = t * 0.35;
  topDiamond.scale.setScalar(1 + 0.035 * Math.sin(t * 1.8));
  topDiamond.scale.y *= 1.14;
  topDiamond.material.emissiveIntensity = 1.0 + 0.22 * Math.sin(t * 2.1);
}

/** Gold dust that only materialises when the tree blooms into a galaxy. */
export function createDust() {
  const count = CONFIG.particles.dustCount;
  if (!count) return;

  const geometry = new THREE.TetrahedronGeometry(0.08, 0);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffeebb,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const instanced = makeInstancedMesh(geometry, material, count);

  for (let i = 0; i < count; i++) {
    const holder = new THREE.Object3D();
    holder.scale.setScalar(0.5 + Math.random());
    particleSystem.push(new Particle(holder, 'DUST', true, { mesh: instanced, index: i }));
  }
}
