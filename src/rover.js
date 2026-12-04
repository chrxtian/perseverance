import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { groundHeight, TERRAIN_LIMIT } from './terrain.js';
import { STAMP_LENGTH } from './tracks.js';

const MODEL_URL = '/models/perseverance.glb';
const REAL_WIDTH = 2.7; // m, ancho real con ruedas (NASA)
const MAX_SPEED = 4; // m/s (el real hace 0,04: aquí se acelera para poder explorar)
const REVERSE_FACTOR = 0.6;
const TURN_RATE = 0.9; // rad/s
const ROVER_RADIUS = 1.7; // para chocar con peñascos
const CAMERA_NAME = /cam|lens|watson/i;
const NOT_CAMERA = /cover|wiring|calibration/i;

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

/** Separa la malla fusionada de ruedas en 6 pivotes (uno por rueda) para poder hacerlas rodar. */
function splitWheels(model) {
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse((o) => {
    if (o.isMesh && (o.name === 'Wheels_objs' || o.parent?.name === 'Wheels_objs')) meshes.push(o);
  });
  if (!meshes.length) throw new Error('No se encontró la malla Wheels_objs');

  // Vértices en espacio del modelo → agrupar en 6 (lado x, 3 ejes por k-means 1D sobre z)
  const v = new THREE.Vector3();
  const verts = meshes.map((mesh) => {
    const pos = mesh.geometry.attributes.position;
    return Array.from({ length: pos.count }, (_, i) => v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).clone());
  });
  const all = verts.flat();
  let zs = [Math.min(...all.map((p) => p.z)), 0, Math.max(...all.map((p) => p.z))];
  const zCluster = (z) => zs.reduce((best, c, i) => (Math.abs(z - c) < Math.abs(z - zs[best]) ? i : best), 0);
  for (let it = 0; it < 8; it++) {
    const sum = [0, 0, 0], cnt = [0, 0, 0];
    all.forEach((p) => { const k = zCluster(p.z); sum[k] += p.z; cnt[k]++; });
    zs = zs.map((c, i) => (cnt[i] ? sum[i] / cnt[i] : c));
  }
  const clusterOf = (p) => (p.x > 0 ? 3 : 0) + zCluster(p.z);

  const boxes = Array.from({ length: 6 }, () => new THREE.Box3());
  all.forEach((p) => boxes[clusterOf(p)].expandByPoint(p));

  const wheels = boxes.map((box, id) => {
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    return { id, center, box, radius: Math.max(size.y, size.z) / 2, pivot: new THREE.Group(), side: center.x > 0 ? 1 : -1 };
  });

  meshes.forEach((mesh, mi) => {
    const src = mesh.geometry;
    const index = src.index.array;
    const tris = Array.from({ length: 6 }, () => []);
    for (let i = 0; i < index.length; i += 3) tris[clusterOf(verts[mi][index[i]])].push(index[i], index[i + 1], index[i + 2]);
    const origin = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
    wheels.forEach((w, id) => {
      const geo = src.clone();
      geo.setIndex(tris[id]);
      const part = new THREE.Mesh(geo, mesh.material);
      part.position.copy(origin).sub(w.center); // la malla ya está en coordenadas del modelo (solo traslación)
      w.pivot.add(part);
    });
    mesh.parent.remove(mesh);
  });
  wheels.forEach((w) => { w.pivot.position.copy(w.center); model.add(w.pivot); });
  return wheels;
}

/** Carga el rover oficial de la NASA y devuelve el objeto con su lógica de conducción. */
export async function loadRover(renderer, tracks, colliders, spawn) {
  const draco = new DRACOLoader().setDecoderPath('/draco/');
  const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(MODEL_URL);
  draco.dispose();
  const model = gltf.scene;

  const wheels = splitWheels(model);
  const scale = REAL_WIDTH / (Math.max(...wheels.map((w) => w.box.max.x)) - Math.min(...wheels.map((w) => w.box.min.x)));
  const bottom = Math.min(...wheels.map((w) => w.center.y - w.radius));
  model.scale.setScalar(scale);
  model.position.y = -bottom * scale; // el origen del grupo queda en el plano de contacto

  // Entorno neutro solo para el rover (la escena no tiene envMap y los metales saldrían negros);
  // sin transmisión: forzaría un segundo render de toda la escena.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => {
      if (m.transmission) m.transmission = 0;
      m.envMap = envMap;
      m.envMapIntensity = 0.5;
    });
  });

  // Piezas que son cámaras (se usarán más adelante)
  const cameras = [];
  model.traverse((o) => {
    if (!CAMERA_NAME.test(o.name) || NOT_CAMERA.test(o.name)) return;
    for (let p = o.parent; p && p !== model; p = p.parent) if (CAMERA_NAME.test(p.name)) return; // submallas de una pieza ya listada
    cameras.push(o);
  });
  console.log(`[Perseverance] Piezas que son cámaras (${cameras.length}):\n` + cameras.map((o) => `  - ${o.name}`).join('\n'));

  const root = new THREE.Group();
  root.add(model);
  root.userData.cameras = cameras;

  const contacts = wheels.map((w) => ({ x: w.center.x * scale, z: w.center.z * scale, side: w.side, front: w.center.z > 0, last: null }));
  const halfTrack = Math.max(...contacts.map((c) => c.x));
  const state = { x: spawn.x, z: spawn.z, yaw: spawn.yaw, speed: 0, yawRate: 0 };
  const targetQ = new THREE.Quaternion(), basis = new THREE.Matrix4();
  const fwd = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
  const sum = { front: [0, 0, 0, 0], rear: [0, 0, 0, 0], left: [0, 0, 0, 0], right: [0, 0, 0, 0] };

  /** Apoya el rover en el terreno: altura media de las 6 ruedas e inclinación por plano ajustado. */
  function pose(dt) {
    const c = Math.cos(state.yaw), s = Math.sin(state.yaw);
    Object.values(sum).forEach((a) => a.fill(0));
    let hMean = 0;
    contacts.forEach((k) => {
      k.wx = state.x + k.x * c + k.z * s;
      k.wz = state.z - k.x * s + k.z * c;
      k.h = groundHeight(k.wx, k.wz);
      hMean += k.h / contacts.length;
      for (const [name, on] of [['front', k.front], ['rear', !k.front], ['left', k.side > 0], ['right', k.side < 0]]) {
        if (!on) continue;
        const a = sum[name];
        a[0] += k.wx; a[1] += k.h; a[2] += k.wz; a[3]++;
      }
    });
    const avg = (a) => new THREE.Vector3(a[0] / a[3], a[1] / a[3], a[2] / a[3]);
    fwd.subVectors(avg(sum.front), avg(sum.rear));
    side.subVectors(avg(sum.left), avg(sum.right));
    up.crossVectors(fwd, side).normalize();
    fwd.normalize();
    side.crossVectors(up, fwd);
    targetQ.setFromRotationMatrix(basis.makeBasis(side, up, fwd));
    if (dt === 0) {
      root.quaternion.copy(targetQ);
      root.position.y = hMean;
    } else {
      root.quaternion.slerp(targetQ, 1 - Math.exp(-10 * dt));
      root.position.y = damp(root.position.y, hMean, 10, dt);
    }
    root.position.x = state.x;
    root.position.z = state.z;
  }

  /** Empuja el rover fuera de los peñascos. */
  function collide() {
    for (const r of colliders) {
      const dx = state.x - r.x, dz = state.z - r.z, min = r.r + ROVER_RADIUS, d2 = dx * dx + dz * dz;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 1e-3;
        state.x = r.x + (dx / d) * min;
        state.z = r.z + (dz / d) * min;
      }
    }
  }

  root.userData.update = (dt, keys) => {
    const drive = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
    const turn = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    state.speed = damp(state.speed, drive * MAX_SPEED * (drive < 0 ? REVERSE_FACTOR : 1), 3, dt);
    state.yawRate = damp(state.yawRate, turn * TURN_RATE, 6, dt);
    state.yaw += state.yawRate * dt;
    state.x = THREE.MathUtils.clamp(state.x + Math.sin(state.yaw) * state.speed * dt, -TERRAIN_LIMIT, TERRAIN_LIMIT);
    state.z = THREE.MathUtils.clamp(state.z + Math.cos(state.yaw) * state.speed * dt, -TERRAIN_LIMIT, TERRAIN_LIMIT);
    collide();
    pose(dt);

    wheels.forEach((w, i) => {
      // giro a la izquierda (yawRate > 0): las ruedas derechas (x < 0) van más rápido
      const v = state.speed - w.side * state.yawRate * halfTrack;
      w.pivot.rotation.x += (v * dt) / (w.radius * scale);
      // huella cada STAMP_LENGTH metros recorridos por esa rueda
      const k = contacts[i];
      if (!k.last) { k.last = [k.wx, k.wz]; return; }
      const dx = k.wx - k.last[0], dz = k.wz - k.last[1], d = Math.hypot(dx, dz);
      if (d >= STAMP_LENGTH) {
        tracks.userData.stamp(k.wx, k.wz, dx / d, dz / d);
        k.last = [k.wx, k.wz];
      }
    });
  };

  root.userData.state = state;
  pose(0);
  return root;
}
