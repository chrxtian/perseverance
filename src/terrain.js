import * as THREE from 'three';
import { fbm, smoothstep } from './noise.js';

const SIZE = 900;
const SEGMENTS = 440;

/** Altura del terreno: dunas asimétricas (suave a barlovento, cara de deslizamiento empinada) + ondulación suave. */
export function heightAt(x, z) {
  const warp = (fbm(x * 0.008 + 10, z * 0.008) - 0.5) * 90;
  const p = (x * 0.8 + z * 0.6 + warp) * 0.028;
  const s = p - Math.floor(p);
  const saw = s < 0.78 ? s / 0.78 : (1 - s) / 0.22;
  const crest = smoothstep(0, 1, saw);
  const amp = 2.2 + fbm(x * 0.01 - 5, z * 0.01 + 3) * 4.5;
  const big = (fbm(x * 0.004 + 20, z * 0.004 - 7) - 0.5) * 22;
  const fine = (fbm(x * 0.06, z * 0.06) - 0.5) * 0.8;
  return crest * amp + big + fine;
}

/**
 * Altura de la malla visible (no de la función continua): interpola los mismos triángulos que
 * PlaneGeometry, para que el rover y las huellas queden pegados al suelo que se ve.
 */
export function groundHeight(x, z) {
  const cell = SIZE / SEGMENTS, half = SIZE / 2;
  const gx = (x + half) / cell, gz = (z + half) / cell;
  const ix = Math.max(0, Math.min(SEGMENTS - 1, Math.floor(gx)));
  const iz = Math.max(0, Math.min(SEGMENTS - 1, Math.floor(gz)));
  const u = gx - ix, v = gz - iz;
  const x0 = -half + ix * cell, z0 = -half + iz * cell;
  const ha = heightAt(x0, z0), hb = heightAt(x0, z0 + cell);
  const hc = heightAt(x0 + cell, z0 + cell), hd = heightAt(x0 + cell, z0);
  return u + v <= 1 ? ha + u * (hd - ha) + v * (hb - ha) : hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
}

/** Límite jugable del terreno (m desde el centro). */
export const TERRAIN_LIMIT = SIZE / 2 - 10;

/** Textura periódica de rizado de viento + grano, usada como map y bumpMap. */
function createRippleTexture(renderer) {
  const N = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(N, N);
  const TAU = Math.PI * 2;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      const phase = u * 16 - v * 12 + 0.12 * Math.sin(TAU * u * 3) + 0.09 * Math.sin(TAU * v * 4);
      const ripple = 0.5 + 0.5 * Math.sin(TAU * phase);
      const grain = 0.85 + Math.random() * 0.15;
      const val = (0.62 + 0.38 * ripple) * grain * 255;
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(110, 110);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

export function createTerrain(renderer) {
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const trough = new THREE.Color('#8a4a2c');
  const sand = new THREE.Color('#c7773f');
  const crestC = new THREE.Color('#e0a468');
  const basalt = new THREE.Color('#5a3a2e');
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, h);
    const t = smoothstep(-6, 8, h);
    c.copy(trough).lerp(sand, Math.min(1, t * 1.6)).lerp(crestC, Math.max(0, t - 0.55) * 1.8);
    const patch = smoothstep(0.58, 0.78, fbm(x * 0.012 + 40, z * 0.012 - 15));
    c.lerp(basalt, patch * 0.55);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const tex = createRippleTexture(renderer);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: tex,
    bumpMap: tex,
    bumpScale: 0.5,
    roughness: 1,
    metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
