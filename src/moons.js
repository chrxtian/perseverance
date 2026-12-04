import * as THREE from 'three';
import { mulberry32, noise3 } from './noise.js';

const DISTANCE = 1500;

/** Textura de cráteres procedural (map + bumpMap). */
function createCraterTexture(seed) {
  const W = 512, H = 256;
  const rng = mulberry32(seed);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#a08b78';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = `rgba(${rng() > 0.5 ? '255,235,215' : '40,30,25'},${0.03 + rng() * 0.05})`;
    ctx.fillRect(rng() * W, rng() * H, 2 + rng() * 6, 2 + rng() * 6);
  }
  for (let i = 0; i < 260; i++) {
    const x = rng() * W, y = rng() * H, r = 2 + Math.pow(rng(), 3) * 22;
    const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    g.addColorStop(0, 'rgba(70,52,42,0.45)');
    g.addColorStop(0.75, 'rgba(95,75,62,0.3)');
    g.addColorStop(0.92, 'rgba(235,215,195,0.4)');
    g.addColorStop(1, 'rgba(160,139,120,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMoon({ azimuthDeg, elevationDeg, angularRadiusDeg, stretch, seed }) {
  const geo = new THREE.SphereGeometry(1, 64, 48);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise3(v.x * 1.4 + seed, v.y * 1.4, v.z * 1.4) * 0.6 + noise3(v.x * 3.5 + seed, v.y * 3.5, v.z * 3.5) * 0.3;
    v.multiplyScalar(0.82 + n * 0.4);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();

  const tex = createCraterTexture(seed);
  const mesh = new THREE.Mesh(
    geo,
    // Emisivo tenue: el sol queda detrás de las lunas (contraluz), así se ve también su lado en sombra
    new THREE.MeshStandardMaterial({
      map: tex,
      bumpMap: tex,
      bumpScale: 0.6,
      emissive: '#ffffff',
      emissiveMap: tex,
      emissiveIntensity: 0.4,
      roughness: 1,
      fog: false,
    }),
  );

  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  mesh.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(DISTANCE);
  const r = DISTANCE * Math.tan(THREE.MathUtils.degToRad(angularRadiusDeg));
  mesh.scale.set(r * stretch.x, r * stretch.y, r * stretch.z);
  return mesh;
}

export function createMoons() {
  const group = new THREE.Group();
  const phobos = createMoon({ azimuthDeg: 12, elevationDeg: 29, angularRadiusDeg: 2.0, stretch: { x: 1.3, y: 1, z: 1.05 }, seed: 11 });
  const deimos = createMoon({ azimuthDeg: 34, elevationDeg: 19, angularRadiusDeg: 0.95, stretch: { x: 1.1, y: 0.95, z: 1 }, seed: 29 });
  group.add(phobos, deimos);
  group.userData.update = (t) => {
    phobos.rotation.y = t * 0.02;
    deimos.rotation.y = t * 0.012;
  };
  return group;
}
