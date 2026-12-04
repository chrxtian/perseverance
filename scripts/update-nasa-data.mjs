// Refresca la copia local del historial de manejos de Perseverance (NASA/JPL, MMGIS).
// El juego la lee desde /data/ porque el servidor de la NASA (S3 + CloudFront) no siempre envía
// la cabecera CORS, y desde el navegador la descarga directa falla de forma intermitente.
// Uso: npm run update-data   (en redes con proxy TLS corporativo: node --use-system-ca scripts/update-nasa-data.mjs)
import { mkdirSync, writeFileSync } from 'node:fs';

const URL = 'https://mars.nasa.gov/mmgis-maps/M20/Layers/json/M20_waypoints.json';
const OUT = 'public/data/M20_waypoints.json';

try {
  const response = await fetch(URL, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`La NASA respondió ${response.status}`);
  const text = await response.text();
  const ends = JSON.parse(text).features.map((f) => f.properties).filter((p) => p.final === 'y');
  if (ends.length < 2) throw new Error('El archivo no trae manejos finalizados (final = "y")');
  mkdirSync('public/data', { recursive: true });
  writeFileSync(OUT, text);
  console.log(`${OUT}: ${(text.length / 1024).toFixed(0)} KB · ${ends.length} manejos · último sol ${Math.max(...ends.map((p) => p.sol))}`);
} catch (error) {
  const tls = /certificate|SELF_SIGNED/i.test(`${error.message} ${error.cause?.code ?? ''} ${error.cause?.message ?? ''}`);
  console.error(`No se pudo actualizar: ${error.message}${tls ? ' (certificado TLS: prueba con node --use-system-ca scripts/update-nasa-data.mjs)' : ''}`);
  process.exit(1);
}
