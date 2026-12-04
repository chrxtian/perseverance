import * as THREE from 'three';
import { mulberry32, noise3 } from './noise.js';
import { heightAt } from './terrain.js';

const VARIANTS = 3;

function rockGeometry(seed) {
  const geo = new THREE.IcosahedronGeometry(1, 3);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise3(v.x * 1.6 + seed, v.y * 1.6, v.z * 1.6) * 0.6 + noise3(v.x * 4 + seed, v.y * 4, v.z * 4) * 0.25;
    v.multiplyScalar(0.7 + n * 0.7);
    v.y *= 0.7;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Rocas instanciadas: cúmulos dispersos + algunos peñascos de primer plano. */
export function createRocks() {
  const rng = mulberry32(7);
  const placements = [];

  // Peñascos de primer plano (encuadre de la composición)
  [[-14, -18, 2.2], [16, -26, 2.6], [-6, -40, 3.0], [30, -60, 3.6], [-30, -80, 4.2], [8, -12, 1.3]].forEach(
    ([x, z, s]) => placements.push({ x, z, s }),
  );

  // Cúmulos: densos cerca del encuadre, dispersos a lo lejos
  const addClusters = (count, spread, zNear, zFar) => {
    for (let k = 0; k < count; k++) {
      const cx = (rng() - 0.5) * spread, cz = zNear - rng() * (zNear - zFar);
      const n = 6 + Math.floor(rng() * 14);
      for (let i = 0; i < n; i++) {
        const x = cx + (rng() - 0.5) * 20, z = cz + (rng() - 0.5) * 20;
        if (Math.abs(x) < 3 && z > 8) continue; // no tapar la cámara
        placements.push({ x, z, s: 0.25 + Math.pow(rng(), 2.5) * 2.0 });
      }
    }
  };
  addClusters(34, 140, 10, -140);
  addClusters(30, 320, 30, -330);

  const buckets = Array.from({ length: VARIANTS }, () => []);
  placements.forEach((pl, i) => buckets[i % VARIANTS].push(pl));

  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true });
  const group = new THREE.Group();
  // Peñascos que el rover no puede atravesar (las rocas pequeñas se pisan)
  group.userData.colliders = placements.filter((pl) => pl.s >= 0.7).map((pl) => ({ x: pl.x, z: pl.z, r: pl.s * 0.8 }));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), color = new THREE.Color();

  buckets.forEach((list, vi) => {
    const mesh = new THREE.InstancedMesh(rockGeometry(vi * 17 + 3), material, list.length);
    list.forEach((pl, i) => {
      e.set(rng() * 0.5, rng() * Math.PI * 2, rng() * 0.5);
      q.setFromEuler(e);
      const sx = pl.s * (0.8 + rng() * 0.5), sz = pl.s * (0.8 + rng() * 0.5);
      m.compose(new THREE.Vector3(pl.x, heightAt(pl.x, pl.z) + pl.s * 0.05, pl.z), q, new THREE.Vector3(sx, pl.s, sz));
      mesh.setMatrixAt(i, m);
      color.setHSL(0.045 + rng() * 0.02, 0.35 + rng() * 0.1, 0.2 + rng() * 0.1);
      mesh.setColorAt(i, color);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}
