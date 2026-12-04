import './panel.css';
import { CHANNELS } from './channels.js';
import { createTelemetry } from './telemetry.js';
import { createLightTimeProvider, createWaypointsProvider } from './providers.js';
import { LANDING_UTC } from './time.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
// Geometría de cada gráfica (viewBox 250×80): margen izquierdo para los valores del eje
const W = 250, H = 80, LEFT = 34, RIGHT = 246, TOP = 6, BOTTOM = 60;

const html = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const svg = (tag, attrs = {}, text) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
};

const summarize = (data) => ({
  first: data[0],
  last: data.at(-1),
  min: data.reduce((a, d) => (d.value < a.value ? d : a)),
  max: data.reduce((a, d) => (d.value > a.value ? d : a)),
});

/** Una columna por píxel; en cada una se conservan el mínimo y el máximo para no perder picos. */
function downsample(data, columnOf) {
  const columns = new Map();
  for (const d of data) {
    const c = Math.round(columnOf(d.utc));
    const col = columns.get(c);
    if (!col) columns.set(c, { min: d, max: d });
    else {
      if (d.value < col.min.value) col.min = d;
      if (d.value > col.max.value) col.max = d;
    }
  }
  return [...columns.values()].flatMap(({ min, max }) => (min === max ? [min] : [min, max].sort((a, b) => a.utc - b.utc)));
}

/** Dibuja la gráfica de toda la misión dentro de `chart` y devuelve cómo mover el punto del dato actual. */
function drawChart(chart, data, domain, channel) {
  let lo = Math.min(...data.map((d) => d.value));
  let hi = Math.max(...data.map((d) => d.value));
  if (lo === hi) { lo -= 1; hi += 1; }
  const x = (utc) => LEFT + ((utc - domain[0]) / (domain[1] - domain[0])) * (RIGHT - LEFT);
  const y = (value) => BOTTOM - ((value - lo) / (hi - lo)) * (BOTTOM - TOP);

  chart.replaceChildren();
  for (const [value, label] of [[hi, channel.axis(hi)], [lo, channel.axis(lo)]]) {
    chart.append(svg('line', { class: 'mc-grid', x1: LEFT, x2: RIGHT, y1: y(value), y2: y(value) }));
    chart.append(svg('text', { class: 'mc-axis', x: LEFT - 4, y: y(value) + 3, 'text-anchor': 'end' }, label));
  }
  for (let year = new Date(domain[0]).getUTCFullYear() + 1; Date.UTC(year, 0, 1) < domain[1]; year++) {
    const tx = x(Date.UTC(year, 0, 1));
    chart.append(svg('line', { class: 'mc-grid', x1: tx, x2: tx, y1: TOP, y2: BOTTOM }));
    chart.append(svg('text', { class: 'mc-axis', x: tx, y: H - 6, 'text-anchor': 'middle' }, String(year)));
  }

  const points = downsample(data, x).map((d) => `${x(d.utc).toFixed(1)},${y(d.value).toFixed(1)}`);
  chart.append(svg('path', { class: 'mc-area', d: `M${points[0].split(',')[0]},${BOTTOM} L${points.join(' L')} L${points.at(-1).split(',')[0]},${BOTTOM} Z` }));
  chart.append(svg('path', { class: 'mc-line', d: `M${points.join(' L')}` }));
  const dot = svg('circle', { class: 'mc-dot', r: 3 });
  chart.append(dot);

  return {
    moveDot(datum) {
      dot.setAttribute('cx', x(Math.min(datum.utc, domain[1])));
      dot.setAttribute('cy', y(datum.value));
    },
  };
}

function buildCard(channel, providerName) {
  const card = html('article', 'mc-card');
  card.dataset.channel = channel.key;
  const value = html('div', 'mc-value');
  const num = html('span', 'mc-num', '—');
  const unit = html('span', 'mc-unit');
  value.append(num, unit);
  const chart = svg('svg', { class: 'mc-chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Gráfica de ${channel.name} durante toda la misión` });
  const says = html('p', 'mc-says', 'Cargando…');
  card.append(html('h3', 'mc-name', channel.name), value, chart, says, html('p', 'mc-source', `Proveedor · ${providerName}`));
  return { card, num, unit, chart, says };
}

/** Panel "Control de misión": 4 canales de telemetría real de Percy. La tecla T lo oculta o lo muestra. */
export function createMissionControl() {
  const telemetry = createTelemetry();
  telemetry.addProvider(createWaypointsProvider());
  telemetry.addProvider(createLightTimeProvider());
  CHANNELS.forEach((channel) => telemetry.addChannel(channel));

  // Estado legible desde fuera (lo usa `npm run check`)
  const mission = (window.__mission = { ready: false, channels: {} });
  const domain = [LANDING_UTC, Date.now()];

  const panel = html('aside', 'mc');
  panel.id = 'mission-control';
  panel.setAttribute('aria-label', 'Control de misión');
  const title = html('header', 'mc-title');
  const hint = html('kbd', null, 'T');
  title.append(html('span', null, 'Control de misión · Perseverance'), hint);
  const footer = html('p', 'mc-foot', 'Datos reales de la NASA/JPL y cálculo en vivo.');
  panel.append(title);

  let lastSol;
  const mounts = telemetry.channels().map(async (channel) => {
    const provider = telemetry.providerFor(channel);
    const ui = buildCard(channel, provider?.name ?? 'sin proveedor');
    panel.append(ui.card);
    const state = (mission.channels[channel.key] = {
      name: channel.name, unit: channel.unit, provider: provider?.name ?? null, ok: false, value: null, count: 0, updates: 0, error: null,
    });
    try {
      const history = await telemetry.request(channel, { start: domain[0], end: domain[1] });
      const stats = summarize(history);
      const chart = drawChart(ui.chart, history, domain, channel);
      const show = (datum) => {
        const [text, unit] = channel.display(datum.value);
        ui.num.textContent = text;
        ui.unit.textContent = unit;
        ui.says.textContent = channel.describe({ latest: datum, stats });
        chart.moveDot(datum);
        state.value = datum.value;
        state.updates += 1;
      };
      show(stats.last); // canales sin datos en vivo: el último dato conocido
      if (telemetry.canSubscribe(channel)) telemetry.subscribe(channel, show);
      if (stats.last.sol !== undefined) lastSol = stats.last.sol;
      state.ok = true;
      state.count = history.length;
    } catch (error) {
      ui.card.classList.add('is-error');
      ui.num.textContent = 'Sin datos';
      ui.says.textContent = `No se pudo cargar: ${error.message}`;
      state.error = error.message;
      console.error(`[mission] ${channel.name}: ${error.message}`);
    }
  });
  panel.append(footer);
  document.body.append(panel);

  Promise.all(mounts).then(() => {
    if (lastSol !== undefined) footer.textContent = `Datos reales de la NASA/JPL. Último manejo registrado: sol ${lastSol}.`;
    mission.ready = true;
  });

  const toggle = () => {
    const hidden = panel.classList.toggle('is-hidden');
    panel.setAttribute('aria-hidden', String(hidden));
    panel.inert = hidden;
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyT' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggle();
  });
}
