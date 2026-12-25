/**
 * Global tuning. Most of the look & feel can be changed from this file.
 * The visual language follows the early "Grand Luxury Tree" video version:
 * midnight black, champagne gold, deep green and berry red.
 */

export const CONFIG = {
  colors: {
    bg: 0x000000,
    fog: 0x000000,
    champagneGold: 0xffd45a,
    deepGreen: 0x051f0c,
    accentRed: 0xa31014,
  },

  /**
   * Particle counts are tiered by device. The original video build drew 1500
   * decorations as 1500 separate meshes; here they are InstancedMesh batches.
   * The low tier still has enough gold to look dense on a 390px screen.
   */
  quality: {
    high:   { count: 1500, dustCount: 2500, pixelRatio: 2.0 },
    medium: { count: 1050, dustCount: 1500, pixelRatio: 1.6 },
    low:    { count: 820,  dustCount: 1000, pixelRatio: 1.5 },
  },

  particles: {
    treeHeight: 24,
    treeRadius: 8,
  },

  camera: {
    fov: 42,
    focusDistance: 12,
    minDistance: 28,
    maxDistance: 96,
    polarMin: Math.PI * 0.24,
    polarMax: Math.PI * 0.7,
  },

  photos: {
    maxCount: 30,
    loops: 3,
    placeholderCount: 5,
    manifest: './images/manifest.json',
    maxSide: 900,
  },

  gestures: {
    fistExtensionRatio: 1.5,
    openExtensionRatio: 1.7,
    pinchRatio: 0.35,
    minHandSize: 0.02,
    stableFrames: 3,
  },

  bloom: {
    threshold: 0.66,
    strength: 0.52,
    radius: 0.42,
  },

  render: {},
};

/**
 * Runtime state shared between modules.
 * scatterScale is a plain object so this module stays dependency-free.
 */
export const STATE = {
  mode: 'TREE',                 // TREE | SCATTER | FOCUS
  previousMode: 'TREE',         // where a focused photo returns to
  focusTarget: null,            // the THREE.Group currently brought forward
  focusParticle: null,          // its Particle (for per-photo focus scale)
  focusWorldPos: null,          // THREE.Vector3, set by main.js
  hand: { detected: false, x: 0, y: 0 },
  rotation: { x: 0, y: 0 },
  userControllingCamera: false,
  scatterScale: { x: 1, y: 1, z: 1 },
  gestureActive: false,
  ready: false,
  reduceMotion: false,
  quality: 'high',
  dpr: 1,
};

/** Reshape the scatter sphere so the galaxy fills a portrait phone nicely. */
export function scatterScaleForAspect(aspect) {
  const s = Math.max(0.58, Math.min(1, aspect / 1.3));
  return {
    x: s,
    y: Math.max(0.84, Math.min(1, 0.84 + (aspect - 0.46) * 0.23)),
    z: s,
  };
}

/**
 * Pick a quality tier and write it back into CONFIG.
 * ?quality=high|medium|low forces a tier (useful for previews / recording).
 */
export function applyQuality() {
  const forced = new URLSearchParams(location.search).get('quality');
  const valid = forced !== null && Object.prototype.hasOwnProperty.call(CONFIG.quality, forced);
  const tier = valid ? forced : detectTier();
  const q = CONFIG.quality[tier];
  CONFIG.particles.count = q.count;
  CONFIG.particles.dustCount = q.dustCount;
  CONFIG.render.pixelRatio = q.pixelRatio;
  CONFIG.activeQuality = tier;
  STATE.quality = tier;
  return tier;
}

function detectTier() {
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  const narrow = Math.min(window.innerWidth, window.innerHeight) < 500;
  if (coarse && (narrow || cores <= 4)) return 'low';
  if (coarse || cores <= 4 || narrow) return 'medium';
  return 'high';
}
