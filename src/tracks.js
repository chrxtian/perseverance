import * as THREE from 'three';
import { groundHeight } from './terrain.js';

const MAX_STAMPS = 20000; // ~3 min de conducción continua con 6 ruedas; luego se reciclan las más viejas
export const STAMP_WIDTH = 0.405; // ancho real de la rueda (m)
export const STAMP_LENGTH = 0.27; // = separación entre sellos para que el patrón sea continuo

/** Alfa con tacos en V (como los de las ruedas del Perseverance), 8 repeticiones a lo largo del sello. */
function createTreadTexture() {
  const W = 64, H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1), v = y / H;
      const phase = (v * 8 + Math.abs(u - 0.5) * 2.4) % 1;
      const cleat = phase < 0.5 ? 1 : 0.4;
      const edge = Math.min(1, Math.min(u, 1 - u) * 9); // bordes suaves
      const a = cleat * edge * 255;
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = a;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/** Huellas de ruedas: un InstancedMesh circular de sellos pegados al terreno. */
export function createTracks() {
  const geo = new THREE.PlaneGeometry(STAMP_WIDTH, STAMP_LENGTH);
  geo.rotateX(-Math.PI / 2); // x = ancho, z = sentido de avance
  const mat = new THREE.MeshStandardMaterial({
    color: '#1a0c06',
    alphaMap: createTreadTexture(),
    transparent: true,
    opacity: 0.85,
    roughness: 1,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX_STAMPS);
  mesh.count = 0;
  mesh.frustumCulled = false; // el bounding inicial (todo en el origen) es inválido
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;

  let next = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  const n = new THREE.Vector3(), f = new THREE.Vector3(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const unit = new THREE.Vector3(1, 1, 1);
  const E = 0.25;

  /** Deja un sello en (x, z) orientado según el rumbo (dirX, dirZ). */
  mesh.userData.stamp = (x, z, dirX, dirZ) => {
    const h = groundHeight(x, z);
    n.set(-(groundHeight(x + E, z) - groundHeight(x - E, z)) / (2 * E), 1, -(groundHeight(x, z + E) - groundHeight(x, z - E)) / (2 * E)).normalize();
    f.set(dirX, 0, dirZ);
    f.addScaledVector(n, -f.dot(n)).normalize();
    s.crossVectors(n, f);
    q.setFromRotationMatrix(m.makeBasis(s, n, f));
    p.set(x, h, z).addScaledVector(n, 0.03);
    m.compose(p, q, unit);
    mesh.setMatrixAt(next, m);
    mesh.instanceMatrix.addUpdateRange(next * 16, 16);
    mesh.instanceMatrix.needsUpdate = true;
    next = (next + 1) % MAX_STAMPS;
    mesh.count = Math.max(mesh.count, next === 0 ? MAX_STAMPS : next);
  };
  return mesh;
}
