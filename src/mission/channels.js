// Los 4 canales del control de misión: nombre, unidad, cómo se muestra y qué significa (frase calculada con los datos).
const fmt = (n, digits = 0) =>
  n.toLocaleString('es', { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace('-', '−'); // signo menos tipográfico

/** 354,2 segundos → "5 min 54 s" (se redondea antes de partir, para no obtener "19 min 60 s"). */
export function minutesToText(minutes) {
  const total = Math.round(minutes * 60);
  return `${Math.floor(total / 60)} min ${total % 60} s`;
}

// `describe` recibe { latest, stats }: el dato actual y { first, last, min, max } del historial (cada uno es un dato).
export const CHANNELS = [
  {
    key: 'distance',
    name: 'Distancia recorrida',
    unit: 'km',
    display: (v) => [fmt(v, 1), 'km'],
    axis: (v) => fmt(v, 0),
    describe: ({ stats }) => {
      const marathons = stats.last.value / 42.195;
      const equals = marathons >= 1 ? `${fmt(marathons, 1)} maratones` : `${fmt(marathons * 100)} % de una maratón`;
      return `Lo que Percy ha manejado desde que aterrizó. Equivale a ${equals}.`;
    },
  },
  {
    key: 'elevation',
    name: 'Altura del terreno',
    unit: 'm',
    display: (v) => [fmt(v), 'm'],
    axis: (v) => fmt(v),
    describe: ({ stats }) => {
      const rise = stats.last.value - stats.first.value;
      return `Altura sobre el «nivel del mar» de Marte. Ha ${rise >= 0 ? 'subido' : 'bajado'} ${fmt(Math.abs(rise))} m desde que empezó a manejar; el punto más alto fue ${fmt(stats.max.value)} m.`;
    },
  },
  {
    key: 'tilt',
    name: 'Inclinación',
    unit: '°',
    display: (v) => [`${fmt(v, 1)}°`, ''],
    axis: (v) => fmt(v),
    describe: ({ stats }) =>
      `Cuánto se ladea Percy respecto al suelo plano (0° es plano). Máxima: ${fmt(stats.max.value, 1)}° en el sol ${stats.max.sol}.`,
  },
  {
    key: 'lightTime',
    name: 'Luz Tierra–Marte',
    unit: 'min',
    display: (v) => [minutesToText(v), ''],
    axis: (v) => fmt(v),
    describe: ({ latest }) =>
      `Lo que tarda una señal de radio entre Marte y la Tierra (hoy a ${fmt(latest.distanceKm / 1e6)} millones de km). Orden y respuesta: el doble, ${minutesToText(latest.value * 2)}.`,
  },
];
