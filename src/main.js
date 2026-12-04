import * as THREE from 'three';
import { createTerrain, heightAt } from './terrain.js';
import { createSky, HAZE_COLOR } from './sky.js';
import { createMoons } from './moons.js';
import { createRocks } from './rocks.js';
import { createDust } from './dust.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(HAZE_COLOR, 0.0042);

// Sol de tarde: bajo, a la izquierda del encuadre
const az = THREE.MathUtils.degToRad(-32);
const el = THREE.MathUtils.degToRad(15);
const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));

const sun = new THREE.DirectionalLight('#ffb877', 4.0);
sun.target.position.set(0, 0, -45);
sun.position.copy(sun.target.position).addScaledVector(sunDir, 250);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 600 });
sun.shadow.radius = 3;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.06;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight('#ffc99a', '#a9582f', 1.0));

const sky = createSky(sunDir);
const terrain = createTerrain(renderer);
const moons = createMoons();
// Cámara sobre la cresta más alta de los primeros metros, para ver por encima de las dunas cercanas
let camBaseY = -Infinity;
for (let z = 25; z >= -15; z -= 2) camBaseY = Math.max(camBaseY, heightAt(0, z));
camBaseY += 2.2;
const dust = createDust(camBaseY - 2);
scene.add(sky, terrain, createRocks(), moons, dust);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 4000);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let frames = 0;
let last = 0;
renderer.setAnimationLoop((ms) => {
  const t = ms / 1000;
  const dt = Math.min(t - last, 0.1);
  last = t;
  // Deriva lenta de cámara
  camera.position.set(Math.sin(t * 0.07) * 1.5, camBaseY + Math.sin(t * 0.11) * 0.1, 25);
  camera.rotation.set(0.07, Math.sin(t * 0.05) * 0.03, 0, 'YXZ');
  sky.position.copy(camera.position);
  moons.userData.update(t);
  dust.userData.update(dt, t);
  renderer.render(scene, camera);
  if (++frames === 5) window.__sceneReady = true;
});
