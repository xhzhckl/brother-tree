/**
 * Memories: default gold-on-black cards (reminiscent of the video's
 * "WISH U / HAPPY" card), local files listed in images/manifest.json, and
 * photos chosen via the Add Memories button. Each memory hangs on the tree
 * as a gold-framed 3D photo and can be picked for the FOCUS state.
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { mainGroup, renderer } from './scene.js';
import { Particle, particleSystem } from './particle.js';
import { createPlaceholderTexture } from './utils.js';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const photoMeshGroup = new THREE.Group();

const FRAME_GEO = new THREE.BoxGeometry(1.4, 1.4, 0.05);
const FRAME_MAT = new THREE.MeshStandardMaterial({
  color: CONFIG.colors.champagneGold,
  metalness: 1.0,
  roughness: 0.1,
  envMapIntensity: 1.9,
  emissive: 0x3a2500,
  emissiveIntensity: 0.22,
});

let layoutQueued = false;

export function initPhotos() {
  mainGroup.add(photoMeshGroup);
}

export function getPhotoParticles() {
  return particleSystem.filter((p) => p.type === 'PHOTO');
}

export function photoCount() {
  return getPhotoParticles().length;
}

/** Load images listed in images/manifest.json; fall back to generated cards. */
export async function loadInitialPhotos() {
  const local = await readManifest();
  if (local.length) {
    // Decode in parallel, then add in manifest order so the golden spiral on
    // the tree is deterministic (and follows the order chosen by the owner).
    const textures = await Promise.all(local.map((name) => loadManifestTexture('./images/' + encodeURI(name))));
    for (const texture of textures) {
      if (texture) addPhotoToScene(texture);
    }
  }
  if (photoCount() === 0) {
    for (let i = 0; i < CONFIG.photos.placeholderCount; i++) {
      addPhotoToScene(createPlaceholderTexture(i));
    }
  }
  return photoCount();
}

async function readManifest() {
  try {
    const res = await fetch(CONFIG.photos.manifest, { cache: 'no-cache' });
    if (!res.ok) return [];
    const list = await res.json();
    return Array.isArray(list)
      ? list.filter((name) => typeof name === 'string' && name.trim()).slice(0, CONFIG.photos.maxCount)
      : [];
  } catch {
    // No manifest or offline static preview: generated placeholder cards win.
    return [];
  }
}

async function loadManifestTexture(url) {
  const texture = await loadTextureFromUrl(url);
  if (!texture) console.warn('[tree] 回忆照片加载失败：' + url);
  return texture;
}

/**
 * Decode any local image URL, downscale it on a canvas to ≤900px on the long
 * side, and return a CanvasTexture. Downscaling keeps GPU memory and texture
 * upload time tiny on phones even if someone picks 12MP camera photos.
 */
function loadTextureFromUrl(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        if (!iw || !ih) {
          resolve(null);
          return;
        }
        const scale = Math.min(1, CONFIG.photos.maxSide / Math.max(iw, ih));
        const w = Math.max(1, Math.round(iw * scale));
        const h = Math.max(1, Math.round(ih * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        resolve(texture);
      } catch (error) {
        console.warn('[tree] 无法处理图片', error);
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Turn a texture into a gold-framed memory and hang it on the golden spiral.
 * Returns the new Particle, or null if the limit has been reached.
 */
export function addPhotoToScene(texture) {
  if (photoCount() >= CONFIG.photos.maxCount) {
    texture.dispose();
    return null;
  }

  let width = 1.2;
  let height = 1.2;
  if (texture.image && texture.image.width && texture.image.height) {
    const aspect = texture.image.width / texture.image.height;
    if (aspect > 1) height = width / aspect;
    else width = height * aspect;
  }
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // Shared frame geometry is scaled to hug non-square photos too.
  const frame = new THREE.Mesh(FRAME_GEO, FRAME_MAT);
  frame.scale.set(width / 1.2, height / 1.2, 1);

  const photo = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false })
  );
  photo.position.z = 0.041;

  const group = new THREE.Group();
  group.add(frame);
  group.add(photo);
  group.scale.setScalar(0.8);

  photoMeshGroup.add(group);
  const particle = new Particle(group, 'PHOTO');
  particle.photoW = 1.4 * (width / 1.2);
  particle.photoH = 1.4 * (height / 1.2);
  group.userData.photoParticle = particle;
  particleSystem.push(particle);

  queueLayout();
  return particle;
}

function queueLayout() {
  if (layoutQueued) return;
  layoutQueued = true;
  queueMicrotask(() => {
    layoutQueued = false;
    updatePhotoLayout();
  });
}

/** Arrange photos along a golden spiral hugging the outside of the tree. */
export function updatePhotoLayout() {
  const photos = getPhotoParticles();
  if (!photos.length) return;

  const fullH = CONFIG.particles.treeHeight;
  const h = fullH * 0.9;
  const stepY = h / photos.length;

  photos.forEach((p, i) => {
    const y = -h / 2 + stepY * i + stepY / 2;
    const normalizedH = (y + fullH / 2) / fullH;
    const r = Math.max(CONFIG.particles.treeRadius * (1.0 - normalizedH), 1.0) + 2.6;
    const angle = normalizedH * Math.PI * 2 * CONFIG.photos.loops + i * GOLDEN_ANGLE;
    p.posTree.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
  });
}

/**
 * Add selected image files. Resolves to the array of successfully created
 * photo particles (in selection order), so the UI can focus the first one.
 */
export async function handleImageUpload(event) {
  const input = event.target;
  const files = Array.from(input.files || []).filter((f) => f.type.startsWith('image/'));
  const originalCount = input.files ? input.files.length : 0;
  // Clear immediately so picking the same file twice still fires `change`.
  input.value = '';

  if (!files.length) return { requested: originalCount, added: [] };

  const room = CONFIG.photos.maxCount - photoCount();
  if (room <= 0) {
    console.warn('[tree] 已达到回忆照片上限 ' + CONFIG.photos.maxCount);
    return { requested: files.length, added: [] };
  }

  const jobs = files.slice(0, room).map(async (file) => {
    const url = URL.createObjectURL(file);
    try {
      const texture = await loadTextureFromUrl(url);
      if (!texture) {
        console.warn('[tree] 无法读取图片：' + file.name);
        return null;
      }
      return addPhotoToScene(texture);
    } finally {
      URL.revokeObjectURL(url);
    }
  });

  const added = (await Promise.all(jobs)).filter(Boolean);
  return { requested: files.length, added, originalCount };
}
