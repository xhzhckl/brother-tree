/**
 * Minimal HUD: the big MERRY CHRISTMAS title, Add Memories, a compact
 * three-mode dock with an optional gesture toggle, camera preview, toast and
 * keyboard shortcuts. No modal onboarding — every action is always visible.
 */
import { STATE } from './config.js';

const TIPS = {
  TREE: '拖动旋转 · 双击空白散成星云',
  SCATTER: '轻点照片查看 · 双击空白聚成树',
  FOCUS: '轻点空白处，让回忆归位',
};

const ANNOUNCE = {
  TREE: '圣诞树已聚合。',
  SCATTER: '回忆树已散成星云。轻点一张照片可放大查看。',
  FOCUS: '正在查看一张回忆照片。轻点空白处让它归位。',
};

let els = null;
let handlers = null;
let currentMode = '';
let toastTimer = 0;

export function initUI(nextHandlers) {
  handlers = nextHandlers;
  els = {
    loader: document.getElementById('loader'),
    addBtn: document.getElementById('add-btn'),
    fileInput: document.getElementById('file-input'),
    modeTip: document.getElementById('mode-tip'),
    modeButtons: Array.from(document.querySelectorAll('.mode-btn')),
    gestureBtn: document.getElementById('gesture-btn'),
    webcamWrapper: document.getElementById('webcam-wrapper'),
    statusInfo: document.getElementById('status-info'),
    toast: document.getElementById('toast'),
    live: document.getElementById('live'),
    layer: document.getElementById('ui-layer'),
  };

  els.addBtn.addEventListener('click', () => {
    els.fileInput.click();
  });
  els.fileInput.addEventListener('change', (event) => {
    if (handlers.onFilesSelected) handlers.onFilesSelected(event);
  });

  els.modeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.action === 'focus') handlers.onFocus();
      else handlers.onSetMode(button.dataset.mode.toUpperCase());
    });
  });

  els.gestureBtn.addEventListener('click', () => {
    if (handlers.onToggleGesture) handlers.onToggleGesture();
  });

  window.addEventListener('keydown', onKeyDown);
  setModeUI('TREE', { announce: false });
}

function onKeyDown(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
  const key = event.key.toLowerCase();

  if (key === 'h') {
    event.preventDefault();
    document.body.classList.toggle('ui-hidden-all');
  } else if (key === 't') {
    handlers.onSetMode('TREE');
  } else if (key === 's') {
    handlers.onSetMode('SCATTER');
  } else if (key === 'f') {
    handlers.onFocus();
  } else if (key === 'g') {
    handlers.onToggleGesture();
  } else if (key === 'escape') {
    handlers.onEscape();
  }
}

/** Sync the mode tabs, subtitle and screen-reader announcement. */
export function setModeUI(mode, { announce = true } = {}) {
  if (!els) return;
  const changed = currentMode !== mode;
  currentMode = mode;
  document.body.dataset.mode = mode.toLowerCase();
  els.modeButtons.forEach((button) => {
    const isModeButton = Boolean(button.dataset.mode);
    const active = isModeButton ? button.dataset.mode.toUpperCase() === mode : mode === 'FOCUS';
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  els.modeTip.textContent = TIPS[mode] || '';
  if (announce && changed) els.live.textContent = ANNOUNCE[mode] || '';
}

export function showToast(message, duration = 2400) {
  if (!els) return;
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    els.toast.classList.remove('is-visible');
  }, duration);
}

export function hideToast() {
  if (!els) return;
  els.toast.classList.remove('is-visible');
}

export function hideLoader() {
  if (!els || !els.loader) return;
  els.loader.classList.add('is-hidden');
  const loader = els.loader;
  window.setTimeout(() => loader.remove(), 950);
}

export function showLoaderError(message) {
  if (!els || !els.loader) return;
  const text = els.loader.querySelector('.loader-text');
  const sub = els.loader.querySelector('.loader-sub');
  const spinner = els.loader.querySelector('.spinner');
  if (spinner) spinner.style.display = 'none';
  if (text) text.textContent = 'Cannot start the scene';
  if (sub) sub.textContent = message;
}

export function setGestureBusy(busy) {
  if (!els) return;
  els.gestureBtn.classList.toggle('is-busy', busy);
  els.gestureBtn.setAttribute('aria-busy', busy ? 'true' : 'false');
  if (busy) els.gestureBtn.setAttribute('aria-label', '正在开启手势控制');
}

export function setGestureUI(active) {
  if (!els) return;
  els.gestureBtn.classList.remove('is-busy');
  els.gestureBtn.setAttribute('aria-busy', 'false');
  els.gestureBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
  els.gestureBtn.setAttribute('aria-label', active ? '关闭摄像头手势控制' : '开启摄像头手势控制');
  els.webcamWrapper.hidden = !active;
}

export function setGestureStatus(text) {
  if (!els) return;
  els.statusInfo.textContent = text;
}

/** Used by the camera-fit code so the tree never hides behind the HUD. */
export function getLayoutMetrics() {
  const hero = document.querySelector('.hero').getBoundingClientRect();
  const dock = document.getElementById('dock').getBoundingClientRect();
  if (els && els.layer) {
    els.layer.style.setProperty('--hero-bottom', Math.round(hero.bottom) + 'px');
    els.layer.style.setProperty('--dock-top', Math.round(dock.top) + 'px');
  }
  return { heroBottom: hero.bottom, dockTop: dock.top, width: window.innerWidth, height: window.innerHeight };
}

export function getToastElement() {
  return els ? els.toast : null;
}
