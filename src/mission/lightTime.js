// Distancia Tierra–Marte y tiempo de luz, calculados con los elementos keplerianos aproximados de JPL
// (E. M. Standish, "Keplerian Elements for Approximate Positions of the Major Planets", tabla 1, válida 1800–2050).
// Precisión: suficiente para minutos y segundos de luz; no es una efeméride de navegación.

export const AU_KM = 149597870.7;
export const LIGHT_KM_S = 299792.458;

// [valor en J2000, variación por siglo juliano]
const EARTH_MOON_BARYCENTER = {
  a: [1.00000261, 0.00000562], e: [0.01671123, -0.00004392], I: [-0.00001531, -0.01294668],
  L: [100.46457166, 35999.37244981], peri: [102.93768193, 0.32327364], node: [0, 0],
};
const MARS = {
  a: [1.52371034, 0.00001847], e: [0.0933941, 0.00007882], I: [1.84969142, -0.00813131],
  L: [-4.55343205, 19140.30268499], peri: [-23.94362959, 0.44441088], node: [49.55953891, -0.29257343],
};

const rad = (deg) => (deg * Math.PI) / 180;

/** Posición heliocéntrica (UA, ecliptica J2000) de un planeta en el siglo juliano T desde J2000. */
function position(el, T) {
  const v = (k) => el[k][0] + el[k][1] * T;
  const a = v('a'), e = v('e'), inc = rad(v('I')), node = rad(v('node'));
  const argPeri = rad(v('peri')) - node;
  let M = (v('L') - v('peri')) % 360;
  if (M > 180) M -= 360;
  if (M < -180) M += 360;
  M = rad(M);

  // Ecuación de Kepler: E - e·sin(E) = M
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 12; i++) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-12) break;
  }
  const xp = a * (Math.cos(E) - e);
  const yp = a * Math.sqrt(1 - e * e) * Math.sin(E);

  const cw = Math.cos(argPeri), sw = Math.sin(argPeri), cO = Math.cos(node), sO = Math.sin(node), ci = Math.cos(inc), si = Math.sin(inc);
  return [
    (cw * cO - sw * sO * ci) * xp + (-sw * cO - cw * sO * ci) * yp,
    (cw * sO + sw * cO * ci) * xp + (-sw * sO + cw * cO * ci) * yp,
    sw * si * xp + cw * si * yp,
  ];
}

/** Distancia Tierra–Marte (km) en el instante `utcMs` (milisegundos Unix). */
export function earthMarsDistanceKm(utcMs) {
  const julianDay = utcMs / 86400000 + 2440587.5;
  const T = (julianDay - 2451545.0) / 36525;
  const e = position(EARTH_MOON_BARYCENTER, T), m = position(MARS, T);
  return Math.hypot(m[0] - e[0], m[1] - e[1], m[2] - e[2]) * AU_KM;
}

/** Tiempo que tarda una señal de radio de Marte a la Tierra, en segundos. */
export const lightTimeSeconds = (utcMs) => earthMarsDistanceKm(utcMs) / LIGHT_KM_S;
