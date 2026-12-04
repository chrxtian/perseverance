import * as THREE from 'three';

const HIT_RADIUS = 24; // px
const MARKER_SIZE = 0.08; // fracción de la altura de pantalla (sizeAttenuation: false)

// Dónde colocar el punto de cada cámara, en la caja de su pieza (fracciones x, y, z del sistema del rover)
// más una elevación en metros. Mastcam-Z y NavCam comparten la cabeza del mástil: se separan para poder pulsarlas.
const ANCHORS = {
  mastcam: { at: [0.9, 1, 0.5], lift: 0.18 },
  navcam: { at: [0.05, 0.5, 0.5], lift: 0 },
  hazcam: { at: [0.5, 0, 0.5], lift: 0 },
};

/** Anillo cian con borde oscuro: se distingue sobre el rover blanco y sobre el terreno rojo. */
function createMarkerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(64, 64, 20, 64, 64, 64);
  glow.addColorStop(0, 'rgba(139,233,255,0.55)');
  glow.addColorStop(1, 'rgba(139,233,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(8,18,26,0.6)';
  ctx.beginPath(); ctx.arc(64, 64, 31, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8be9ff'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(64, 64, 26, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#e8fbff';
  ctx.beginPath(); ctx.arc(64, 64, 8, 0, Math.PI * 2); ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Caja de una pieza en el sistema del rover (independiente de hacia dónde mire el rover). */
function boxInRoverSpace(part, rover) {
  const toRover = rover.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  part.traverse((m) => {
    if (!m.isMesh) return;
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld).applyMatrix4(toRover));
  });
  return box;
}

/**
 * Puntos que brillan sobre las piezas-cámara del modelo. Se dibujan sin prueba de profundidad
 * para que siempre se vean; el hover se resuelve en pantalla (más fiable que un raycast a sprites).
 * @param {{ rover: THREE.Object3D, camera: THREE.Camera, canvas: HTMLCanvasElement, cameras: Record<string, { part: string, name: string }> }} opts
 */
export function createHotspots({ rover, camera, canvas, cameras }) {
  rover.updateMatrixWorld(true);
  const texture = createMarkerTexture();
  const parts = rover.userData.cameras;
  const spots = [];

  Object.entries(cameras).forEach(([key, { part: partName, name }], i) => {
    const part = parts.find((o) => o.name === partName);
    if (!part) {
      console.warn(`[Perseverance] No se encontró la pieza de cámara "${partName}"`);
      return;
    }
    const { at, lift } = { at: [0.5, 0.5, 0.5], lift: 0, ...ANCHORS[key] };
    const box = boxInRoverSpace(part, rover);
    const anchor = new THREE.Vector3(...at).multiply(box.getSize(new THREE.Vector3())).add(box.min);
    anchor.y += lift;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture, sizeAttenuation: false, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    }));
    sprite.position.copy(part.worldToLocal(rover.localToWorld(anchor)));
    sprite.userData.size = MARKER_SIZE / part.getWorldScale(new THREE.Vector3()).x; // el sprite hereda la escala del modelo
    sprite.renderOrder = 10;
    part.add(sprite);
    spots.push({ key, name, phase: i * 1.7, sprite, screen: new THREE.Vector2() });
  });

  const tip = document.createElement('div');
  tip.className = 'cam-tip';
  tip.hidden = true;
  document.body.append(tip);

  const world = new THREE.Vector3();
  const project = (spot) => {
    const rect = canvas.getBoundingClientRect();
    spot.sprite.getWorldPosition(world).project(camera);
    spot.visible = world.z < 1;
    spot.screen.set(rect.left + ((world.x + 1) / 2) * rect.width, rect.top + ((1 - world.y) / 2) * rect.height);
    return spot.screen;
  };

  /** Punto más cercano al cursor (x, y en px de ventana), si está a ≤ HIT_RADIUS. */
  const nearest = (x, y) => {
    let best = null, bestD = HIT_RADIUS;
    spots.forEach((s) => {
      project(s);
      const d = Math.hypot(s.screen.x - x, s.screen.y - y);
      if (s.visible && d <= bestD) { best = s; bestD = d; }
    });
    return best;
  };

  let hovered = null;
  const api = {
    /** Actualiza el resaltado y la etiqueta; devuelve la clave de la cámara bajo el cursor o null. */
    hover(x, y) {
      hovered = nearest(x, y);
      tip.hidden = !hovered;
      if (hovered) {
        tip.innerHTML = '';
        const strong = document.createElement('strong');
        strong.textContent = hovered.name;
        tip.append(strong, ' · clic: foto');
        tip.style.transform = `translate(${x + 16}px, ${y + 14}px)`;
      }
      return hovered?.key ?? null;
    },
    pick: (x, y) => nearest(x, y)?.key ?? null,
    clearHover() {
      hovered = null;
      tip.hidden = true;
    },
    /** Posición en pantalla (px de ventana) del punto de una cámara. */
    screenPosition(key) {
      const s = spots.find((o) => o.key === key);
      if (!s) return null;
      const { x, y } = project(s);
      return { x, y };
    },
    update(t) {
      spots.forEach((s) => {
        const on = s === hovered;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + s.phase);
        s.sprite.material.opacity = on ? 1 : 0.8 + 0.2 * pulse;
        s.sprite.scale.setScalar(s.sprite.userData.size * (on ? 1.3 : 0.92 + 0.14 * pulse));
      });
    },
  };
  api.update(0);
  return api;
}
