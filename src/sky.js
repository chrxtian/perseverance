import * as THREE from 'three';

/** Color de la bruma del horizonte; también se usa como color de niebla. */
export const HAZE_COLOR = new THREE.Color('#e9b98a');

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vDir;
  uniform vec3 sunDir;
  uniform vec3 haze;
  uniform vec3 mid;
  uniform vec3 zenith;
  uniform vec3 sunColor;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; }
    return s;
  }

  void main() {
    vec3 d = normalize(vDir);
    float e = max(d.y, 0.0);

    // Degradado caramelo: bruma rosada-beige -> caramelo -> ámbar profundo
    vec3 col = mix(haze, mid, smoothstep(0.0, 0.32, e));
    col = mix(col, zenith, smoothstep(0.22, 0.95, e));

    // Nubes de polvo suaves cerca del horizonte
    vec2 uv = d.xz / (e + 0.28) * 1.3;
    float dust = fbm(uv + vec2(3.0, 7.0));
    col = mix(col, haze, smoothstep(0.4, 0.85, dust) * 0.4 * (1.0 - smoothstep(0.0, 0.8, e)));

    // Banda de bruma densa en el horizonte
    col = mix(col, haze, exp(-e * 9.0) * 0.85);

    // Sol: halo de dispersión + disco
    float c = max(dot(d, normalize(sunDir)), 0.0);
    col += sunColor * (pow(c, 6.0) * 0.28 + pow(c, 40.0) * 0.5 + pow(c, 400.0) * 1.3);
    col += sunColor * smoothstep(0.99975, 0.9999, c) * 8.0;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSky(sunDir) {
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      sunDir: { value: sunDir.clone() },
      haze: { value: HAZE_COLOR },
      mid: { value: new THREE.Color('#d9914f') },
      zenith: { value: new THREE.Color('#b0683a') },
      sunColor: { value: new THREE.Color('#ffc78a') },
    },
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2000, 48, 32), material);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}
