/**
 * One particle: a small glass/wood bauble, a candy cane, a dust mote or a
 * gold-framed memory photo. Each one eases between three target shapes:
 *   TREE    → a tight spiral forming the tree
 *   SCATTER → a full 3D galaxy of ornaments, photos and gold dust
 *   FOCUS   → one chosen photo floats in front of the camera, the rest scatter
 *
 * Batching: ornaments and dust are *not* in the scene graph as thousands of
 * meshes. Their Object3D holders are only transform containers; each frame we
 * write the composed matrix into an InstancedMesh slot. 1500 ornaments + 2500
 * dust motes → a handful of draw calls instead of 4000.
 */
import * as THREE from 'three';
import { CONFIG, STATE } from './config.js';
import { camera, mainGroup, clock } from './scene.js';
import { damp } from './utils.js';

const _tmpScale = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();
const _invMatrix = new THREE.Matrix4();

export const particleSystem = [];
export const instancedMeshes = [];

export function registerInstancedMesh(mesh) {
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  instancedMeshes.push(mesh);
  return mesh;
}

export class Particle {
  constructor(mesh, type, isDust = false, instanced = null) {
    this.mesh = mesh;
    this.type = type;
    this.isDust = isDust;
    this.instanced = instanced;

    this.posTree = new THREE.Vector3();
    this.posScatter = new THREE.Vector3();
    this.posScatterBase = new THREE.Vector3();

    this.baseScale = mesh.scale.x;
    this.focusScale = 4.2;
    this.photoW = 1.4;
    this.photoH = 1.4;

    const speedMult = type === 'PHOTO' ? 0.3 : 2.0;
    this.spinSpeed = new THREE.Vector3(
      (Math.random() - 0.5) * speedMult,
      (Math.random() - 0.5) * speedMult,
      (Math.random() - 0.5) * speedMult
    );
    this.scalePhase = Math.random() * Math.PI * 2;

    this.calculatePositions();

    // A little arrival choreography: every light starts in the galaxy and
    // gathers into the tree. (On reduced-motion devices we skip the swirl.)
    if (!STATE.reduceMotion) this.mesh.position.copy(this.posScatter);
    else if (type !== 'PHOTO') this.mesh.position.copy(this.posTree);
    if (isDust) this.mesh.scale.setScalar(0);
  }

  calculatePositions() {
    this.randomizeScatterPosition(this.isDust ? 12 : 8, this.isDust ? 20 : 12);

    if (this.type === 'PHOTO') {
      // photos.js lays all photos out together on a golden spiral
      return;
    }

    const h = CONFIG.particles.treeHeight;
    const t = Math.pow(Math.random(), 0.8);
    const y = t * h - h / 2;
    const rMax = Math.max(CONFIG.particles.treeRadius * (1.0 - t), 0.5);
    const angle = t * 50 * Math.PI + Math.random() * Math.PI;
    const r = rMax * (0.8 + Math.random() * 0.4);
    this.posTree.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
  }

  randomizeScatterPosition(minR, spread) {
    const radius = minR + Math.random() * spread;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    this.posScatterBase.set(
      radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.sin(phi) * Math.sin(theta),
      radius * Math.cos(phi)
    );
    this.applyScatterScale();
  }

  applyScatterScale() {
    const s = STATE.scatterScale;
    this.posScatter.set(this.posScatterBase.x * s.x, this.posScatterBase.y * s.y, this.posScatterBase.z * s.z);
  }

  update(dt, mode, focusTargetMesh) {
    const isFocused = mode === 'FOCUS' && this.mesh === focusTargetMesh;

    let target;
    if (isFocused && STATE.focusWorldPos) {
      // Convert the world-space "in front of camera" position into mainGroup
      // local space so the focused memory stays pinned as the tree drifts.
      _invMatrix.copy(mainGroup.matrixWorld).invert();
      target = _tmpTarget.copy(STATE.focusWorldPos).applyMatrix4(_invMatrix);
    } else if (mode === 'SCATTER' || mode === 'FOCUS') {
      target = this.posScatter;
    } else {
      target = this.posTree;
    }

    const k = isFocused ? 4.6 : mode === 'TREE' ? 2.3 : mode === 'FOCUS' ? 3.2 : 2.8;
    this.mesh.position.lerp(target, damp(k, dt));

    if (mode === 'SCATTER') {
      this.mesh.rotation.x += this.spinSpeed.x * dt;
      this.mesh.rotation.y += this.spinSpeed.y * dt;
      this.mesh.rotation.z += this.spinSpeed.z * dt;
    } else if (mode === 'TREE') {
      if (this.type === 'PHOTO') {
        // Face the photo outward on the tree. The tiny flip keeps the image,
        // rather than the gold backing, facing the viewer on both sides.
        this.mesh.lookAt(0, this.mesh.position.y, 0);
        this.mesh.rotateY(Math.PI);
      } else {
        const back = damp(1.2, dt);
        this.mesh.rotation.x = THREE.MathUtils.lerp(this.mesh.rotation.x, 0, back);
        this.mesh.rotation.z = THREE.MathUtils.lerp(this.mesh.rotation.z, 0, back);
        this.mesh.rotation.y += 0.5 * dt;
      }
    }

    if (isFocused) this.mesh.lookAt(camera.position);

    let targetScale = this.baseScale;
    if (this.isDust) {
      // Gold dust only materialises once the tree blooms into a galaxy.
      targetScale = mode === 'TREE'
        ? 0
        : this.baseScale * (0.8 + 0.4 * Math.sin(clock.elapsedTime * 4 + this.scalePhase));
    } else if (mode === 'SCATTER' && this.type === 'PHOTO') {
      targetScale = this.baseScale * 2.9;
    } else if (mode === 'FOCUS') {
      targetScale = isFocused ? this.focusScale : this.baseScale * 0.8;
    }

    this.mesh.scale.lerp(_tmpScale.setScalar(targetScale), damp(isFocused ? 5.5 : 4, dt));

    if (this.instanced) {
      this.mesh.updateMatrix();
      this.instanced.mesh.setMatrixAt(this.instanced.index, this.mesh.matrix);
    }
  }
}

export function updateParticles(dt, mode, focusTarget) {
  for (let i = 0; i < particleSystem.length; i++) {
    particleSystem[i].update(dt, mode, focusTarget);
  }
  for (let i = 0; i < instancedMeshes.length; i++) {
    instancedMeshes[i].instanceMatrix.needsUpdate = true;
  }
}

export function applyScatterScaleToParticles() {
  for (let i = 0; i < particleSystem.length; i++) {
    particleSystem[i].applyScatterScale();
  }
}
