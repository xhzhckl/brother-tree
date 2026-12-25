/**
 * Three.js stage: renderer, camera, lights, environment reflections, bloom
 * and OrbitControls. Camera framing for the tree itself lives in main.js so
 * it can follow the real UI layout on every screen.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CONFIG, STATE } from './config.js';

export let scene;
export let camera;
export let renderer;
export let composer;
export let controls;
export let mainGroup;
export let bloomPass;

export const clock = new THREE.Clock();

export function initScene() {
  const container = document.getElementById('canvas-container');

  scene = new THREE.Scene();
  scene.background = new THREE.Color(CONFIG.colors.bg);
  scene.fog = new THREE.FogExp2(CONFIG.colors.fog, 0.0095);

  camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, window.innerWidth / window.innerHeight, 0.1, 260);
  camera.position.set(0, 2, 52);

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.setClearColor(0x000000, 1);
  renderer.toneMapping = THREE.ReinhardToneMapping;
  renderer.toneMappingExposure = 2.2;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  mainGroup = new THREE.Group();
  scene.add(mainGroup);

  setupEnvironment();
  setupLights();
  setupControls();
  setupPostProcessing();

  const pr = Math.min(window.devicePixelRatio || 1, CONFIG.render.pixelRatio ?? 2);
  STATE.dpr = pr;
  resizeRenderer(window.innerWidth, window.innerHeight, pr);
}

function setupEnvironment() {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  if (typeof envScene.dispose === 'function') envScene.dispose();
  pmrem.dispose();
}

function setupLights() {
  scene.add(new THREE.AmbientLight(0xffffff, 0.62));

  // Warm light buried inside the tree makes the gold baubles glow from within.
  const innerLight = new THREE.PointLight(0xffaa33, 2.4, 22, 1.5);
  innerLight.position.set(0, 5, 0);
  mainGroup.add(innerLight);

  const spotGold = new THREE.SpotLight(0xffcc66, 1150);
  spotGold.position.set(30, 40, 40);
  spotGold.angle = 0.5;
  spotGold.penumbra = 0.5;
  scene.add(spotGold);

  // A cool rim from behind adds depth against the black night.
  const spotBlue = new THREE.SpotLight(0x6688ff, 650);
  spotBlue.position.set(-30, 20, -30);
  scene.add(spotBlue);

  const fill = new THREE.DirectionalLight(0xffeebb, 0.85);
  fill.position.set(0, 0, 50);
  scene.add(fill);
}

function setupControls() {
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.enablePan = false;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.75;
  controls.minDistance = CONFIG.camera.minDistance;
  controls.maxDistance = CONFIG.camera.maxDistance;
  controls.minPolarAngle = CONFIG.camera.polarMin;
  controls.maxPolarAngle = CONFIG.camera.polarMax;
  controls.target.set(0, 2, 0);

  // Pause the gentle tree auto-spin while the user is orbiting the camera.
  controls.addEventListener('start', () => {
    STATE.userControllingCamera = true;
  });
  controls.addEventListener('end', () => {
    STATE.userControllingCamera = false;
  });
  controls.update();
}

function setupPostProcessing() {
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    1.35,
    CONFIG.bloom.radius,
    CONFIG.bloom.threshold
  );
  bloomPass.strength = CONFIG.bloom.strength;
  bloomPass.radius = CONFIG.bloom.radius;
  bloomPass.threshold = CONFIG.bloom.threshold;

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloomPass);
}

export function resizeRenderer(width, height, pixelRatio) {
  if (!renderer || !composer) return;
  const pr = Math.max(0.75, Math.min(pixelRatio || 1, 2));
  STATE.dpr = pr;
  renderer.setPixelRatio(pr);
  renderer.setSize(width, height);
  if (composer.setPixelRatio) composer.setPixelRatio(pr);
  composer.setSize(width, height);
}
