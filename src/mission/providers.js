import { LIGHT_KM_S, earthMarsDistanceKm } from './lightTime.js';
import { LANDING_UTC, SOL_MS, solToUtc } from './time.js';

// Copia local del archivo de la NASA (https://mars.nasa.gov/mmgis-maps/M20/Layers/json/M20_waypoints.json).
// No se pide a mars.nasa.gov desde el navegador: su CDN no siempre envía la cabecera CORS. Se refresca con `npm run update-data`.
const WAYPOINTS_URL = '/data/M20_waypoints.json';

// Campo del archivo de la NASA que alimenta cada canal
const WAYPOINT_FIELDS = {
  distance: (p) => p.dist_total_m / 1000, // m → km, acumulada
  elevation: (p) => p.elev_geoid, // m sobre el geoide de Marte
  tilt: (p) => p.tilt, // grados respecto a la horizontal
};

/**
 * Historial de manejos de Perseverance (NASA/JPL, MMGIS). Solo histórico: no hay `subscribe`.
 * Se usan las filas `final: "y"` (fin de cada manejo). Las `m` (a mitad de manejo) y las `i` (interpoladas)
 * traen `dist_total_m = 0`, y con ellas la distancia acumulada "retrocedería" a cero.
 */
export function createWaypointsProvider() {
  let rows; // una sola descarga para los tres canales
  const load = () =>
    (rows ??= fetch(WAYPOINTS_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`No se pudo leer ${WAYPOINTS_URL} (HTTP ${response.status}). ¿Corriste npm run update-data?`);
        return response.json();
      })
      .then((json) => {
        const ends = json.features.map((f) => f.properties).filter((p) => p.final === 'y');
        if (ends.length < 2) throw new Error('M20_waypoints.json no trae manejos finalizados');
        return ends.sort((a, b) => a.sol - b.sol);
      }));

  return {
    key: 'nasa-waypoints',
    name: 'NASA · M20_waypoints (MMGIS), copia local',
    supportsRequest: (channel) => channel.key in WAYPOINT_FIELDS,
    request: async (channel) => {
      const field = WAYPOINT_FIELDS[channel.key];
      const data = (await load())
        .map((p) => ({ utc: solToUtc(p.sol), value: field(p), sol: p.sol }))
        .filter((d) => Number.isFinite(d.value));
      if (data.length < 2) throw new Error(`Sin valores numéricos para "${channel.key}"`);
      return data;
    },
  };
}

const lightTimeDatum = (utc) => {
  const distanceKm = earthMarsDistanceKm(utc);
  return { utc, value: distanceKm / LIGHT_KM_S / 60, distanceKm }; // minutos
};

/** Tiempo de luz Tierra–Marte calculado en el navegador: histórico (un punto por sol) y en vivo (cada segundo). */
export function createLightTimeProvider() {
  const serves = (channel) => channel.key === 'lightTime';
  return {
    key: 'light-time-live',
    name: 'Cálculo en vivo · efemérides JPL aprox.',
    supportsRequest: serves,
    supportsSubscribe: serves,
    request: async (channel, { start = LANDING_UTC, end = Date.now() } = {}) => {
      const data = [];
      for (let utc = start; utc < end; utc += SOL_MS) data.push(lightTimeDatum(utc));
      data.push(lightTimeDatum(end));
      return data;
    },
    subscribe: (channel, callback) => {
      callback(lightTimeDatum(Date.now()));
      const id = setInterval(() => callback(lightTimeDatum(Date.now())), 1000);
      return () => clearInterval(id);
    },
  };
}
