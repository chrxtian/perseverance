import * as THREE from 'three';
import { mulberry32 } from './noise.js';

const COUNT = 700;
const BOX = { x: 60, y: 14, z: 90 };
const WIND = 1.4;

function createSpriteTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/** Partículas de polvo a la deriva, centradas en la cámara. */
export function createDust(baseY) {
  const rng = mulberry32(99);
  const positions = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) {
    positions[i * 3] = (rng() - 0.5) * BOX.x * 2;
    positions[i * 3 + 1] = baseY + rng() * BOX.y;
    positions[i * 3 + 2] = -rng() * BOX.z + 20;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      map: createSpriteTexture(),
      color: '#f1c79c',
      size: 1.6,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    }),
  );
  points.frustumCulled = false;
  points.userData.update = (dt, t) => {
    const p = geo.attributes.position;
    for (let i = 0; i < COUNT; i++) {
      let x = p.getX(i) + WIND * dt;
      if (x > BOX.x) x -= BOX.x * 2;
      p.setX(i, x);
      p.setY(i, p.getY(i) + Math.sin(t * 0.5 + i) * 0.004);
    }
    p.needsUpdate = true;
  };
  return points;
}
