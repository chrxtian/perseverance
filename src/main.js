import * as THREE from 'three';
import { createTerrain, groundHeight } from './terrain.js';
import { createSky, HAZE_COLOR } from './sky.js';
import { createMoons } from './moons.js';
import { createRocks } from './rocks.js';
import { createDust } from './dust.js';
import { createTracks } from './tracks.js';
import { loadRover } from './rover.js';
import { createMissionControl } from './mission/panel.js';
import { loadPhotos } from './cameras/photos.js';
import { createHotspots } from './cameras/hotspots.js';
import { createViewer } from './cameras/viewer.js';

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
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 600 });
sun.shadow.radius = 3;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.06;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight('#ffc99a', '#a9582f', 1.0));

const sky = createSky(sunDir);
const terrain = createTerrain(renderer);
const moons = createMoons();
const dust = createDust(0);
const rocks = createRocks();
const tracks = createTracks();
scene.add(sky, terrain, rocks, moons, dust, tracks);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 4000);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

createMissionControl(); // panel de telemetría real; la tecla T lo oculta

// Entrada: WASD o flechas
const KEYS = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
const keys = { forward: false, back: false, left: false, right: false };
window.addEventListener('keydown', (e) => { if (KEYS[e.code] && !e.ctrlKey && !e.metaKey && !e.altKey) { keys[KEYS[e.code]] = true; e.preventDefault(); } });
window.addEventListener('keyup', (e) => { if (KEYS[e.code]) keys[KEYS[e.code]] = false; });
window.addEventListener('blur', () => Object.keys(keys).forEach((k) => (keys[k] = false)));

const SPAWN = { x: -18, z: -6, yaw: Math.PI }; // zona llana y sin rocas, mirando hacia -Z
// Cámara orbital: yaw respecto al rumbo del rover, elevación y distancia al rover
const ORBIT_DEFAULT = { yaw: 0, pitch: Math.atan2(3.2, 8), distance: Math.hypot(3.2, 8) };
const orbit = { ...ORBIT_DEFAULT };
let rover = null;
let hotspots = null; // puntos sobre las cámaras del rover
let viewer = null; // visor de fotos
const camYawState = { yaw: SPAWN.yaw };
const camTarget = new THREE.Vector3();
const lookAt = new THREE.Vector3();

loadRover(renderer, tracks, rocks.userData.colliders, SPAWN).then((r) => {
  rover = r;
  scene.add(r);
  window.__rover = r; // para depurar
  return loadPhotos();
}).then((photos) => {
  viewer = createViewer(photos);
  hotspots = createHotspots({ rover, camera, canvas, cameras: photos.cameras });
  window.__cameras = { ready: true, screenPosition: hotspots.screenPosition }; // para depurar y para npm run check
});

function followCamera(dt) {
  const p = rover ? rover.position : new THREE.Vector3(SPAWN.x, groundHeight(SPAWN.x, SPAWN.z), SPAWN.z);
  const yaw = rover ? rover.userData.state.yaw : SPAWN.yaw;
  const diff = Math.atan2(Math.sin(yaw - camYawState.yaw), Math.cos(yaw - camYawState.yaw));
  camYawState.yaw += diff * (1 - Math.exp(-2.2 * dt));
  const heading = camYawState.yaw + orbit.yaw;
  const flat = Math.cos(orbit.pitch) * orbit.distance;
  camTarget.set(p.x - Math.sin(heading) * flat, 0, p.z - Math.cos(heading) * flat);
  camTarget.y = Math.max(p.y + Math.sin(orbit.pitch) * orbit.distance, groundHeight(camTarget.x, camTarget.z) + 1.5); // nunca bajo el suelo
  if (dt === 0) camera.position.copy(camTarget);
  else camera.position.lerp(camTarget, 1 - Math.exp(-6 * dt));
  camera.position.y = Math.max(camera.position.y, groundHeight(camera.position.x, camera.position.z) + 1.0);
  camera.lookAt(lookAt.set(p.x, p.y + 1.2, p.z));
  return p;
}

// Ratón: arrastrar orbita alrededor del rover, la rueda acerca o aleja, doble clic vuelve detrás;
// un clic sin arrastre sobre un punto brillante abre la foto de esa cámara
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';
canvas.style.cursor = 'grab';
const CLICK_MAX_PX = 5;
let dragging = false;
let downAt = null;
canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  downAt = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
  hotspots?.clearHover();
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) {
    canvas.style.cursor = hotspots?.hover(e.clientX, e.clientY) ? 'pointer' : 'grab';
    return;
  }
  orbit.yaw -= e.movementX * 0.006;
  orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + e.movementY * 0.004, 0.05, 1.35);
});
const endDrag = () => {
  dragging = false;
  canvas.style.cursor = 'grab';
};
canvas.addEventListener('pointerup', (e) => {
  const isClick = downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < CLICK_MAX_PX;
  endDrag();
  const key = isClick ? hotspots?.pick(e.clientX, e.clientY) : null;
  if (!key) return;
  hotspots.clearHover();
  Object.keys(keys).forEach((k) => (keys[k] = false)); // el rover se detiene mientras se ve la foto
  viewer.open(key);
});
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', () => hotspots?.clearHover());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  orbit.distance = THREE.MathUtils.clamp(orbit.distance * Math.exp(e.deltaY * 0.001), 4, 22);
}, { passive: false });
canvas.addEventListener('dblclick', () => Object.assign(orbit, ORBIT_DEFAULT));
window.__camera = camera; // para depurar

followCamera(0);
let frames = 0;
let last = 0;
renderer.setAnimationLoop((ms) => {
  const t = ms / 1000;
  const dt = Math.min(t - last, 0.1);
  last = t;
  rover?.userData.update(dt, keys);
  const p = followCamera(dt);
  // El sol (y su mapa de sombras) acompaña al rover
  sun.target.position.copy(p);
  sun.position.copy(p).addScaledVector(sunDir, 250);
  sky.position.copy(camera.position);
  moons.position.copy(camera.position);
  dust.position.set(p.x, p.y - 1, p.z + 25);
  moons.userData.update(t);
  dust.userData.update(dt, t);
  hotspots?.update(t);
  renderer.render(scene, camera);
  if (++frames >= 5 && rover) window.__sceneReady = true;
});
