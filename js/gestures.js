/**
 * Optional webcam hand control, powered by MediaPipe Hand Landmarker.
 *
 * Important design rule: none of this is required to enjoy the tree. The
 * module is lazy-loaded only when the visitor taps the 手势 button, requests
 * the camera from a genuine user gesture, and is fully self-hosted (no CDN).
 */
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { CONFIG, STATE } from './config.js';
import { classifyLandmarks } from './gesture-math.js';

const WASM_BASE = new URL('../vendor/mediapipe/wasm', import.meta.url).href.replace(/\/$/, '');
const MODEL_PATH = new URL('../vendor/mediapipe/hand_landmarker.task', import.meta.url).href;
const LABEL = {
  fist: '握拳 · 聚成树',
  open: '张开手掌 · 散开星云',
  pinch: '捏合 · 看一张回忆',
};

let landmarker = null;
let videoEl = null;
let stream = null;
let raf = 0;
let running = false;
let initializing = false;
let lastVideoTime = -1;
let consecutiveErrors = 0;
let callbacks = null;
let candidate = null;
let candidateCount = 0;
let activeGesture = null;
let lastStatus = '';
let lastHandDetected = false;

function status(text) {
  if (text === lastStatus) return;
  lastStatus = text;
  if (callbacks) callbacks.onStatus(text);
}

export function gestureIsStarting() {
  return initializing;
}

export function gestureIsRunning() {
  return running;
}

/**
 * Ask for the camera and start recognising hands.
 * @returns {Promise<boolean>} whether gesture control is now active
 */
export async function startGestureControl(video, handlers) {
  if (running) return true;
  if (initializing) return false;
  initializing = true;
  callbacks = handlers;
  videoEl = video;
  lastStatus = '';

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera API is not available');
    }

    status('正在请求摄像头…');
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30 },
      },
    });
    videoEl.srcObject = stream;
    videoEl.muted = true;
    try {
      await videoEl.play();
    } catch {
      // Some webviews wait for the next frame; the loop below handles it.
    }

    status('正在唤醒手势识别…');
    if (!landmarker) {
      const vision = await FilesetResolver.forVisionTasks(WASM_BASE);
      try {
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 1,
        });
      } catch (gpuError) {
        // SwiftShader / low-end webviews may not offer a stable GPU delegate.
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 1,
        });
      }
    }

    running = true;
    lastVideoTime = -1;
    consecutiveErrors = 0;
    candidate = null;
    candidateCount = 0;
    activeGesture = null;
    lastHandDetected = false;
    callbacks?.onActive?.(true);
    status('伸手进入画面');
    raf = requestAnimationFrame(predict);
    return true;
  } catch (error) {
    console.warn('[tree] 手势控制不可用', error);
    stopGestureControl();
    callbacks?.onFail?.(error);
    return false;
  } finally {
    initializing = false;
  }
}

export function stopGestureControl() {
  running = false;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  if (videoEl) {
    try { videoEl.pause(); } catch { /* noop */ }
    videoEl.srcObject = null;
  }
  lastVideoTime = -1;
  consecutiveErrors = 0;
  candidate = null;
  candidateCount = 0;
  activeGesture = null;
  lastHandDetected = false;
  STATE.hand.detected = false;
  callbacks?.onHand?.({ detected: false, x: 0, y: 0 });
  callbacks?.onActive?.(false);
}

function predict() {
  if (!running) return;
  raf = requestAnimationFrame(predict);
  if (!landmarker || !videoEl || videoEl.readyState < 2) return;
  if (videoEl.currentTime === lastVideoTime) return;
  lastVideoTime = videoEl.currentTime;

  try {
    const result = landmarker.detectForVideo(videoEl, performance.now());
    consecutiveErrors = 0;
    handleResult(result);
  } catch (error) {
    consecutiveErrors++;
    if (consecutiveErrors === 30) {
      console.warn('[tree] 手势识别连续异常', error);
      status('识别暂时异常 · 仍可点下方按钮');
    }
  }
}

function handleResult(result) {
  if (!result.landmarks || result.landmarks.length === 0) {
    STATE.hand.detected = false;
    if (lastHandDetected) {
      lastHandDetected = false;
      callbacks?.onHand?.({ detected: false, x: 0, y: 0 });
    }
    candidate = null;
    candidateCount = 0;
    activeGesture = null;
    status('未检测到手');
    return;
  }

  const lm = result.landmarks[0];
  const read = classifyLandmarks(lm, CONFIG.gestures);
  if (!read.valid) {
    STATE.hand.detected = false;
    if (lastHandDetected) {
      lastHandDetected = false;
      callbacks?.onHand?.({ detected: false, x: 0, y: 0 });
    }
    candidate = null;
    candidateCount = 0;
    activeGesture = null;
    status('把手再靠近一点');
    return;
  }

  STATE.hand.detected = true;
  STATE.hand.x = read.x;
  STATE.hand.y = read.y;
  lastHandDetected = true;
  callbacks?.onHand?.({ detected: true, x: read.x, y: read.y });

  if (!read.gesture) {
    candidate = null;
    candidateCount = 0;
    activeGesture = null;
    status('握拳 · 张开 · 或捏合');
    return;
  }

  if (read.gesture !== candidate) {
    candidate = read.gesture;
    candidateCount = 1;
  } else {
    candidateCount++;
  }
  status(LABEL[read.gesture]);

  if (candidateCount >= CONFIG.gestures.stableFrames && activeGesture !== read.gesture) {
    activeGesture = read.gesture;
    callbacks?.onGesture?.(read.gesture);
  }
}
