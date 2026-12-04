const DAY_MS = 86400000;

/** Copia local y curada de fotos de la NASA (ver public/data/photos.json). */
export async function loadPhotos() {
  const res = await fetch('/data/photos.json');
  if (!res.ok) throw new Error(`No se pudo cargar photos.json (${res.status})`);
  return res.json();
}

/** "hace N días" en días UTC completos entre la toma y ahora. */
export function daysAgoText(isoDate, now = Date.now()) {
  const n = Math.max(0, Math.floor(now / DAY_MS) - Math.floor(Date.parse(isoDate) / DAY_MS));
  if (n === 0) return 'hoy';
  return n === 1 ? 'hace 1 día' : `hace ${n} días`;
}
