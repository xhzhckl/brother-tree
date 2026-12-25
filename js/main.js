/**
 * Grand Luxury Tree · v2 memory edition
 *
 * Pipeline:
 *   boot → quality tier → Three stage → instanced ornaments + dust + memory
 *   cards → UI → camera fit → first frame → loader curtain lifts.
 *
 * Three shapes live in STATE.mode:
 *   TREE     a breathing, slowly turning gold Christmas tree
 *   SCATTER  palm open: 1500 ornaments + 2500 gold dust bloom into a galaxy
 *   FOCUS    pinch/tap a photo: it flies to the camera, everything else scatters
 *
 * Camera gestures are an optional layer (js/gestures.js). Touch, mouse,
 * buttons, double-tap and keyboard always remain available.
 */
import * as THREE from 'three';
import { CONFIG, STATE, applyQuality, scatterScaleForAspect } from './config.js';
import {
  initScene, camera, renderer, composer, controls, mainGroup, clock, resizeRenderer,
} from './scene.js';
import { createTree, createDust, updateStar } from './tree.js';
import { initPhotos, loadInitialPhotos, handleImageUpload, getPhotoParticles } from './photos.js';
import { updateParticles, applyScatterScaleToParticles } from './particle.js';
import {
  initUI, setModeUI, showToast, hideLoader, showLoaderError, setGestureBusy,
  setGestureUI, setGestureStatus, getLayoutMetrics, hideToast,
} from './ui.js';
import { damp } from './utils.js';

const params = new URLSearchParams(location.search);
const demoOn = params.get('demo') === '1';
const coverMode = params.get('cover') === '1';
const adaptiveOn = params.get('adaptive') !== '0';

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3();

let tapTrack = null;
let lastTap = null;
const activePointers = new Set();
let lastBucket = '';
let cameraFit = { z: 50, targetY: 2, topPad: 150, bottomPad: 780 };
let userTouched = false;
let gestureApi = null;
let gestureActive = false;
let gestureBusy = false;
let adaptiveRatioCap = 2;
let currentPixelRatio = 1;
let perf = { frames: 0, time: 0, slowWindows: 0 };
let demoTimer = 0;
let resizeRaf = 0;
let revealScheduled = false;
let booted = false;

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */

function boot() {
  try {
    absolutizeSocialMeta();
    if (coverMode) document.body.classList.add('ui-hidden-all');
    STATE.reduceMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    applyQuality();

    STATE.scatterScale = scatterScaleForAspect(window.innerWidth / window.innerHeight);
    STATE.focusWorldPos = new THREE.Vector3(0, 2, 35);

    initScene();
    currentPixelRatio = STATE.dpr;
    adaptiveRatioCap = currentPixelRatio;

    initPhotos();
    createTree();
    createDust();

    initUI({
      onSetMode: (mode) => {
        userTouched = true;
        setMode(mode);
      },
      onFocus: () => {
        userTouched = true;
        focusRandom();
      },
      onEscape: () => {
        if (document.body.classList.contains('ui-hidden-all')) {
          document.body.classList.remove('ui-hidden-all');
          return;
        }
        if (STATE.mode === 'FOCUS') {
          exitFocus();
          lastTap = null;
        }
      },
      onFilesSelected: (event) => {
        handleFilesSelected(event);
      },
      onToggleGesture: () => {
        toggleGesture();
      },
    });

    setupPointerTaps();
    setupResize();
    setupDebugHook();
    window.addEventListener('pagehide', () => {
      if (gestureActive && gestureApi) gestureApi.stopGestureControl();
    });
    document.addEventListener('visibilitychange', () => {
      // Do not keep the camera warm while the chat is in the background.
      if (document.hidden && gestureActive && gestureApi) {
        gestureApi.stopGestureControl();
      }
    });

    lastBucket = bucketFor(window.innerWidth, window.innerHeight);
    STATE.scatterScale = scatterScaleForAspect(window.innerWidth / window.innerHeight);
    applyScatterScaleToParticles();
    applyCameraFit(true);

    STATE.ready = true;
    booted = true;

    // Start the render loop first, then lift the curtain after the first frame.
    animate();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        hideLoader();
      });
    });

    // Fonts can swap after the very first frame; if nobody touched anything,
    // refit once with the final Cinzel metrics (also keeps hero/dock spacing tight).
    if (document.fonts && document.fonts.ready) {
      Promise.race([
        document.fonts.load('400 40px Cinzel', 'Merry Christmas').catch(() => {}),
        wait(1200),
      ]).then(() => {
        if (!userTouched && STATE.mode === 'TREE' && !document.body.classList.contains('ui-hidden-all')) {
          applyCameraFit(true);
        }
      });
    }

    // Default cards arrive from the galaxy just after the ornaments begin to land.
    loadInitialPhotos().catch((err) => console.warn('[tree] 默认回忆加载失败', err));

    if (demoOn) startDemo();
  } catch (error) {
    console.error('[tree] 启动失败', error);
    showLoaderError('当前浏览器无法启动 WebGL，请换用新版微信或 Chrome / Edge 再试。');
  }
}

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** Make relative OG images absolute for clients that execute page JS. */
function absolutizeSocialMeta() {
  try {
    const metas = document.querySelectorAll('meta[property="og:image"], meta[itemprop="image"]');
    metas.forEach((meta) => {
      const value = meta.getAttribute('content') || '';
      if (value && !/^https?:\/\//i.test(value)) meta.setAttribute('content', new URL(value, location.href).href);
    });
    if (!document.querySelector('meta[property="og:url"]')) {
      const urlMeta = document.createElement('meta');
      urlMeta.setAttribute('property', 'og:url');
      urlMeta.setAttribute('content', location.href.split('#')[0]);
      document.head.appendChild(urlMeta);
    }
  } catch {
    // metadata is progressive enhancement only
  }
}

/* --------------------------------------------------------------------------
   Camera framing (tree + focused photo)
   -------------------------------------------------------------------------- */

function bucketFor(w, h) {
  return w > h * 1.08 ? 'landscape' : 'portrait';
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Frame the whole tree inside the window between the title/Add button and the
 * bottom dock. Returns the camera distance and vertical look target.
 */
function computeFit() {
  const W = Math.max(1, window.innerWidth);
  const H = Math.max(1, window.innerHeight);
  const aspect = W / H;
  const ui = getLayoutMetrics();
  const topPad = coverMode ? Math.max(70, H * 0.15) : ui.heroBottom + 10;
  const bottomPad = coverMode ? H - Math.max(24, H * 0.065) : ui.dockTop - 8;
  const usableH = Math.max(150, bottomPad - topPad);
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));

  // World-space bounds of the tree incl. crown and a little breathing room.
  const halfW = 11.15;
  const topY = 14.95;
  const bottomY = -13.25;
  const zW = halfW / (tan * aspect);
  const zH = ((topY - bottomY) * H) / (2 * tan * usableH * 0.95);
  const z = clamp(Math.max(50, zW, zH), coverMode ? 40 : 44, 98);

  const pxPerUnit = H / (2 * z * tan);
  const desiredCenter = (topPad + bottomPad) / 2;
  const treeCenter = (topY + bottomY) / 2;
  const targetY = treeCenter + (desiredCenter - H / 2) / pxPerUnit;

  return { z, targetY, topPad, bottomPad, usableH };
}

function applyCameraFit(resetPosition) {
  const fit = computeFit();
  cameraFit = fit;
  controls.minDistance = Math.max(22, fit.z * 0.56);
  controls.maxDistance = Math.max(58, fit.z * 1.55);
  if (resetPosition) {
    camera.position.set(0, fit.targetY, fit.z);
    controls.target.set(0, fit.targetY, 0);
    controls.update();
  }
}

/** Position a focused photo in front of the camera, inside the usable HUD gap. */
function computeFocusTransform() {
  const p = STATE.focusParticle;
  if (!p) return;
  const W = Math.max(1, window.innerWidth);
  const H = Math.max(1, window.innerHeight);
  camera.updateMatrixWorld(true);

  const dist = CONFIG.camera.focusDistance;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const visH = 2 * dist * tan;
  const visW = visH * (W / H);
  const ui = getLayoutMetrics();
  const top = ui.heroBottom + 8;
  const bottom = ui.dockTop - 8;
  const usablePx = Math.max(140, bottom - top);
  const centerPx = (top + bottom) / 2;
  const pxToWorld = visH / H;

  _dir.set(0, 0, -1).applyQuaternion(camera.quaternion);
  _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  STATE.focusWorldPos
    .copy(camera.position)
    .addScaledVector(_dir, dist)
    .addScaledVector(_up, (H / 2 - centerPx) * pxToWorld);

  // Fit the framed photo to 78% of screen width and at most 64% of the usable height.
  const maxW = visW * 0.78;
  const maxH = usablePx * pxToWorld * 0.64;
  p.focusScale = Math.max(0.6, Math.min(maxW / p.photoW, maxH / p.photoH));
}

function setupResize() {
  window.addEventListener('resize', scheduleResize, { passive: true });
  window.addEventListener('orientationchange', () => window.setTimeout(scheduleResize, 160), { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', scheduleResize, { passive: true });
  }
  document.addEventListener('gesturestart', (event) => event.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (event) => event.preventDefault(), { passive: false });
}

function scheduleResize() {
  if (resizeRaf) return;
  resizeRaf = window.requestAnimationFrame(() => {
    resizeRaf = 0;
    handleResize();
  });
}

function handleResize() {
  if (!booted) return;
  const W = Math.max(1, window.innerWidth);
  const H = Math.max(1, window.innerHeight);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  getLayoutMetrics();

  const bucket = bucketFor(W, H);
  if (bucket !== lastBucket) {
    lastBucket = bucket;
    applyCameraFit(true);
  }

  STATE.scatterScale = scatterScaleForAspect(W / H);
  applyScatterScaleToParticles();
  currentPixelRatio = Math.min(window.devicePixelRatio || 1, adaptiveRatioCap);
  resizeRenderer(W, H, currentPixelRatio);

  if (STATE.mode === 'FOCUS') computeFocusTransform();
  perf = { frames: 0, time: 0, slowWindows: 0 };
}

/* --------------------------------------------------------------------------
   State & modes
   -------------------------------------------------------------------------- */

function setMode(mode, { announce = true } = {}) {
  if (mode !== 'TREE' && mode !== 'SCATTER') return;
  const changed = STATE.mode !== mode;
  STATE.mode = mode;
  STATE.focusTarget = null;
  STATE.focusParticle = null;
  controls.enabled = true;
  setModeUI(mode, { announce });
  lastTap = null;
  if (changed) hideToast();
}

function focusRandom(announce = true) {
  const photos = getPhotoParticles();
  if (!photos.length) {
    showToast('还没有回忆照片，先点 Add Memories 添加一张吧');
    return;
  }
  let pool = photos;
  if (STATE.mode === 'FOCUS' && STATE.focusParticle && photos.length > 1) {
    pool = photos.filter((p) => p !== STATE.focusParticle);
  }
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  const fallbackPrevious = STATE.mode === 'FOCUS' ? STATE.previousMode : STATE.mode;
  enterFocus(chosen, fallbackPrevious, announce);
}

function enterFocus(particle, returnMode, announce = true) {
  const prev = returnMode === 'SCATTER' ? 'SCATTER' : 'TREE';
  STATE.previousMode = STATE.mode === 'FOCUS' ? STATE.previousMode : prev;
  STATE.mode = 'FOCUS';
  STATE.focusParticle = particle;
  STATE.focusTarget = particle.mesh;
  controls.enabled = false;
  computeFocusTransform();
  setModeUI('FOCUS', { announce });
  lastTap = null;
  userTouched = true;
}

function exitFocus(returnMode, announce = true) {
  if (STATE.mode !== 'FOCUS') return;
  const next = returnMode || STATE.previousMode || 'TREE';
  STATE.focusParticle = null;
  STATE.focusTarget = null;
  STATE.mode = next === 'SCATTER' ? 'SCATTER' : 'TREE';
  controls.enabled = true;
  setModeUI(STATE.mode, { announce });
  lastTap = null;
}

/* --------------------------------------------------------------------------
   Tap, double-tap, photo picking
   -------------------------------------------------------------------------- */

function setupPointerTaps() {
  const el = renderer.domElement;

  el.addEventListener('pointerdown', (event) => {
    activePointers.add(event.pointerId);
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    if (activePointers.size === 1) {
      tapTrack = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        t: performance.now(),
        moved: false,
        multi: false,
      };
    } else {
      if (tapTrack) tapTrack.multi = true;
      lastTap = null;
    }
  });

  el.addEventListener('pointermove', (event) => {
    if (!tapTrack || tapTrack.id !== event.pointerId || tapTrack.moved) return;
    if (Math.hypot(event.clientX - tapTrack.x, event.clientY - tapTrack.y) > 8) {
      tapTrack.moved = true;
      lastTap = null;
    }
  });

  const endTap = (event) => {
    activePointers.delete(event.pointerId);
    if (!tapTrack || tapTrack.id !== event.pointerId) return;
    const track = tapTrack;
    if (activePointers.size > 0) {
      tapTrack = null;
      return;
    }
    tapTrack = null;
    if (event.type === 'pointercancel' || track.moved || track.multi) return;
    if (performance.now() - track.t > 460) return;
    userTouched = true;
    handleCanvasTap(event.clientX, event.clientY);
  };

  el.addEventListener('pointerup', endTap);
  el.addEventListener('pointercancel', endTap);
}

function pickPhotoAt(clientX, clientY) {
  const photos = getPhotoParticles();
  if (!photos.length) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  camera.updateMatrixWorld(true);
  raycaster.setFromCamera(pointerNdc, camera);
  const groups = photos.map((p) => p.mesh);
  const hits = raycaster.intersectObjects(groups, true);
  for (const hit of hits) {
    let obj = hit.object;
    while (obj) {
      if (obj.userData && obj.userData.photoParticle) return obj.userData.photoParticle;
      obj = obj.parent;
    }
  }
  return null;
}

function handleCanvasTap(x, y) {
  // While a memory is in focus, any tap on the dark stage lets it fly home.
  if (STATE.mode === 'FOCUS') {
    exitFocus();
    return;
  }

  const hit = pickPhotoAt(x, y);
  if (hit) {
    enterFocus(hit, STATE.mode);
    return;
  }

  const now = performance.now();
  if (lastTap && now - lastTap.t < 340 && Math.hypot(x - lastTap.x, y - lastTap.y) < 38) {
    lastTap = null;
    // A double tap on the night sky toggles between tree and galaxy.
    setMode(STATE.mode === 'TREE' ? 'SCATTER' : 'TREE');
    return;
  }
  lastTap = { x, y, t: now };
}

/* --------------------------------------------------------------------------
   Add Memories
   -------------------------------------------------------------------------- */

async function handleFilesSelected(event) {
  const input = event.target;
  const total = input.files ? input.files.length : 0;
  if (!total) return;
  userTouched = true;
  showToast('正在把回忆挂上圣诞树…', 1500);

  const returnMode = STATE.mode === 'FOCUS' ? STATE.previousMode : STATE.mode;
  const result = await handleImageUpload(event);
  if (!result.added.length) {
    showToast('没有读取到图片，换一张 JPG / PNG 再试试');
    return;
  }

  const first = result.added[0];
  if (result.added.length > 1) {
    showToast(`已挂上 ${result.added.length} 张回忆 · 先看这一张`, 2600);
  } else {
    showToast('回忆已挂上圣诞树 · 正在为你放大', 2400);
  }

  // Let the new memory visibly fly from the galaxy to the tree, then bring
  // it close so the first thing the user sees is their own photo in gold.
  window.setTimeout(() => {
    if (STATE.focusParticle === first && STATE.mode === 'FOCUS') return;
    if (STATE.mode === 'FOCUS') return;
    enterFocus(first, returnMode);
  }, 520);
}

/* --------------------------------------------------------------------------
   Optional camera gestures (lazy loaded, never blocks the page)
   -------------------------------------------------------------------------- */

function gestureErrorText(error) {
  const name = error && error.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return '没有获得摄像头权限，仍可用按钮、触控或双击操作';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return '没有找到可用摄像头，仍可用按钮操作';
  }
  return '手势控制暂时无法启动，仍可用按钮操作';
}

async function toggleGesture() {
  if (gestureBusy) return;
  userTouched = true;

  if (gestureActive) {
    if (gestureApi) gestureApi.stopGestureControl();
    gestureActive = false;
    setGestureUI(false);
    setGestureStatus('手势已关闭');
    showToast('已关闭手势控制 · 按钮和触控依然可用');
    return;
  }

  gestureBusy = true;
  setGestureBusy(true);
  try {
    if (!gestureApi) gestureApi = await import('./gestures.js');
    const video = document.getElementById('webcam');
    const ok = await gestureApi.startGestureControl(video, {
      onActive: (active) => {
        gestureActive = active;
        STATE.gestureActive = active;
        setGestureUI(active);
        if (!active) {
          gestureBusy = false;
          setGestureBusy(false);
        }
      },
      onStatus: (text) => setGestureStatus(text),
      onGesture: (kind) => handleGesture(kind),
      onFail: (error) => {
        gestureActive = false;
        STATE.gestureActive = false;
        setGestureUI(false);
        setGestureBusy(false);
        gestureBusy = false;
        showToast(gestureErrorText(error), 3200);
      },
    });
    if (ok) {
      showToast('张开手掌散开 · 握拳聚成树 · 捏合看回忆', 3800);
    }
  } catch (error) {
    console.warn('[tree] 手势模块加载失败', error);
    gestureActive = false;
    STATE.gestureActive = false;
    setGestureUI(false);
    showToast('手势组件加载失败，仍可用按钮操作');
  } finally {
    gestureBusy = false;
    setGestureBusy(false);
    if (gestureActive) setGestureUI(true);
  }
}

function handleGesture(kind) {
  userTouched = true;
  if (kind === 'fist') {
    if (STATE.mode !== 'TREE') setMode('TREE');
  } else if (kind === 'pinch') {
    if (STATE.mode !== 'FOCUS') focusRandom();
  } else if (kind === 'open') {
    if (STATE.mode !== 'SCATTER') setMode('SCATTER');
  }
}

/* --------------------------------------------------------------------------
   Demo autopilot (?demo=1) — for recording the exact reference flow
   -------------------------------------------------------------------------- */

function startDemo() {
  document.body.classList.add('ui-hidden-all');
  const steps = [
    { mode: 'TREE', wait: 3900 },
    { mode: 'SCATTER', wait: 3600 },
    { mode: 'FOCUS', wait: 3300 },
    { mode: 'SCATTER', wait: 3200 },
    { mode: 'FOCUS', wait: 3000 },
    { mode: 'SCATTER', wait: 2500 },
    { mode: 'TREE', wait: 4300 },
    { mode: 'FOCUS', wait: 3100 },
  ];
  let index = 0;

  const advance = () => {
    const step = steps[index % steps.length];
    if (step.mode === 'FOCUS') focusRandom(false);
    else setMode(step.mode, { announce: false });
    index++;
    demoTimer = window.setTimeout(advance, step.wait);
  };
  window.clearTimeout(demoTimer);
  advance();
}

/* --------------------------------------------------------------------------
   Resize-safe render loop
   -------------------------------------------------------------------------- */

function updateRotation(dt) {
  if (STATE.mode === 'FOCUS') {
    // Hold the galaxy still while a memory is brought forward. Besides
    // feeling calmer, this lets the focused photo settle at the exact centre
    // of the camera without chasing the rotating group.
  } else if (STATE.mode === 'SCATTER' && STATE.hand.detected) {
    const targetY = STATE.hand.x * Math.PI * 0.9;
    const targetX = STATE.hand.y * Math.PI * 0.25;
    const k = damp(3, dt);
    STATE.rotation.y += (targetY - STATE.rotation.y) * k;
    STATE.rotation.x += (targetX - STATE.rotation.x) * k;
  } else if (!STATE.userControllingCamera) {
    const spin = STATE.mode === 'TREE' ? 0.3 : 0.1;
    STATE.rotation.y += spin * (STATE.reduceMotion ? 0.25 : 1) * dt;
    if (STATE.mode === 'TREE') {
      STATE.rotation.x += (0 - STATE.rotation.x) * damp(2, dt);
    }
  }
  mainGroup.rotation.y = STATE.rotation.y;
  mainGroup.rotation.x = STATE.rotation.x;
}

function monitorPerformance(dt) {
  if (!adaptiveOn || clock.elapsedTime < 3.2 || currentPixelRatio <= 1.001) return;
  perf.frames++;
  perf.time += dt;
  if (perf.time < 1.8) return;

  const fps = perf.frames / perf.time;
  perf.frames = 0;
  perf.time = 0;
  if (fps < 37) {
    perf.slowWindows++;
    if (perf.slowWindows >= 2) {
      adaptiveRatioCap = Math.max(1, currentPixelRatio - 0.35);
      currentPixelRatio = Math.min(window.devicePixelRatio || 1, adaptiveRatioCap);
      resizeRenderer(window.innerWidth, window.innerHeight, currentPixelRatio);
      perf.slowWindows = 0;
    }
  } else {
    perf.slowWindows = 0;
  }
}

function animate() {
  window.requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  updateRotation(dt);
  // Must run before updateParticles: focused photos convert a world target
  // back into mainGroup's local space using matrixWorld.
  mainGroup.updateMatrixWorld(true);
  updateParticles(dt, STATE.mode, STATE.focusTarget);
  updateStar();

  if (controls.enabled) controls.update();
  composer.render();

  monitorPerformance(dt);
}

/* --------------------------------------------------------------------------
   Small read-only debug surface for automated checks
   -------------------------------------------------------------------------- */

function setupDebugHook() {
  window.__GRAND_TREE__ = Object.freeze({
    getState: () => ({
      ready: STATE.ready,
      mode: STATE.mode,
      previousMode: STATE.previousMode,
      quality: CONFIG.activeQuality,
      count: CONFIG.particles.count,
      dustCount: CONFIG.particles.dustCount,
      photoCount: getPhotoParticles().length,
      focusPhoto: STATE.focusParticle ? getPhotoParticles().indexOf(STATE.focusParticle) : -1,
      focusScale: STATE.focusParticle ? Math.round(STATE.focusParticle.focusScale * 100) / 100 : 0,
      gestureActive,
      gestureBusy,
      handDetected: STATE.hand.detected,
      pixelRatio: Math.round(currentPixelRatio * 100) / 100,
      adaptiveCap: Math.round(adaptiveRatioCap * 100) / 100,
      cameraZ: Math.round(camera.position.z * 100) / 100,
      fitZ: Math.round(cameraFit.z * 100) / 100,
      fitTargetY: Math.round(cameraFit.targetY * 100) / 100,
      demo: demoOn,
    }),
    getPhotoParticles: () => getPhotoParticles().map((p, i) => ({
      index: i,
      treeX: p.posTree.x,
      treeY: p.posTree.y,
      treeZ: p.posTree.z,
      photoW: p.photoW,
      photoH: p.photoH,
    })),
    getControlsEnabled: () => controls.enabled,
    getUiHidden: () => document.body.classList.contains('ui-hidden-all'),
    getFocusDebug: () => {
      const p = STATE.focusParticle;
      if (!p) return null;
      camera.updateMatrixWorld(true);
      mainGroup.updateMatrixWorld(true);
      p.mesh.updateWorldMatrix(true, false);
      const world = new THREE.Vector3();
      p.mesh.getWorldPosition(world);
      const ndc = world.clone().project(camera);
      return {
        cameraPosition: camera.position.toArray(),
        cameraQuaternion: camera.quaternion.toArray(),
        controlsTarget: controls.target.toArray(),
        focusWorldPos: STATE.focusWorldPos.toArray(),
        meshWorld: world.toArray(),
        meshLocal: p.mesh.position.toArray(),
        ndc: ndc.toArray(),
        groupRotation: [mainGroup.rotation.x, mainGroup.rotation.y],
        screen: [(ndc.x * 0.5 + 0.5) * window.innerWidth, (-ndc.y * 0.5 + 0.5) * window.innerHeight],
      };
    },
    getPhotoScreenPositions: () => {
      camera.updateMatrixWorld(true);
      mainGroup.updateMatrixWorld(true);
      const out = [];
      const v = new THREE.Vector3();
      getPhotoParticles().forEach((p, index) => {
        p.mesh.getWorldPosition(v);
        v.project(camera);
        out.push({
          index,
          x: Math.round((v.x * 0.5 + 0.5) * window.innerWidth * 10) / 10,
          y: Math.round((-v.y * 0.5 + 0.5) * window.innerHeight * 10) / 10,
          inFront: v.z < 1,
        });
      });
      return out;
    },
  });
}

// Expose read-only helpers immediately so tests can wait for readiness.
setupDebugHook();
boot();
