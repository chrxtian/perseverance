import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { existsSync, mkdirSync } from 'node:fs';

const URL = process.env.CHECK_URL ?? 'http://localhost:5173';
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!executablePath) {
  console.error('No se encontró Chrome. Define CHROME_PATH.');
  process.exit(2);
}

const isUp = await fetch(URL).then((r) => r.ok, () => false);
const server = isUp ? null : await createServer({ logLevel: 'error' }).then((s) => s.listen());

const problems = [];
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-angle=swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => {
    // "GL Driver Message" son avisos de rendimiento de SwiftShader/ANGLE en headless, no errores de la app.
    if (m.text().includes('GL Driver Message')) return;
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()} (${r.failure()?.errorText})`));

  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 30000 });
  await page.waitForTimeout(500);

  // Control de misión: los 4 canales deben cargar con números reales dentro de rangos físicos plausibles
  await page.waitForFunction(() => window.__mission?.ready === true, null, { timeout: 30000 });
  await page.waitForTimeout(2200); // deja correr el canal en vivo (1 dato por segundo)
  const mission = await page.evaluate(() => ({
    channels: window.__mission.channels,
    cards: Object.fromEntries(
      [...document.querySelectorAll('.mc-card')].map((card) => [
        card.dataset.channel,
        {
          text: `${card.querySelector('.mc-num').textContent} ${card.querySelector('.mc-unit').textContent}`.trim(),
          says: card.querySelector('.mc-says').textContent,
          chartPathLength: card.querySelector('.mc-line')?.getAttribute('d')?.length ?? 0,
        },
      ]),
    ),
  }));
  const EXPECTED = {
    distance: { min: 1, max: 500 }, // km
    elevation: { min: -8000, max: 0 }, // m sobre el geoide
    tilt: { min: 0, max: 45 }, // grados
    lightTime: { min: 3, max: 22.5 }, // minutos: límites físicos de la distancia Tierra–Marte
  };
  console.log('Control de misión:');
  for (const [key, range] of Object.entries(EXPECTED)) {
    const channel = mission.channels[key];
    const card = mission.cards[key];
    if (!channel || !card) { problems.push(`misión: falta el canal "${key}"`); continue; }
    if (!channel.ok) { problems.push(`misión: "${key}" no cargó (${channel.error})`); continue; }
    if (!Number.isFinite(channel.value) || channel.value < range.min || channel.value > range.max) {
      problems.push(`misión: "${key}" vale ${channel.value}, fuera de ${range.min}..${range.max}`);
    }
    if (channel.count < 2 || card.chartPathLength < 20) problems.push(`misión: "${key}" sin gráfica (${channel.count} puntos)`);
    if (!card.says.trim() || /undefined|NaN|Cargando/.test(card.says + card.text)) problems.push(`misión: "${key}" muestra texto inválido: "${card.text}" / "${card.says}"`);
    console.log(` - ${channel.name}: ${card.text} · ${channel.count} puntos · ${channel.provider}`);
  }
  if (Object.keys(mission.channels).length !== 4) problems.push(`misión: se esperaban 4 canales y hay ${Object.keys(mission.channels).length}`);
  if ((mission.channels.lightTime?.updates ?? 0) < 2) problems.push('misión: el tiempo de luz no se actualiza en vivo');

  mkdirSync('check', { recursive: true });
  await page.screenshot({ path: 'check/screenshot.png' });

  // La tecla T oculta el panel y otra vez T lo muestra
  const panelState = () =>
    page.evaluate(() => {
      const panel = document.getElementById('mission-control');
      return { hiddenClass: panel.classList.contains('is-hidden'), visibility: getComputedStyle(panel).visibility };
    });
  if ((await panelState()).visibility !== 'visible') problems.push('misión: el panel debería estar visible al cargar');
  // La transición CSS tarda más con el renderizado por software: se espera al estado final, no un tiempo fijo
  const settle = (visibility) =>
    page
      .waitForFunction((v) => getComputedStyle(document.getElementById('mission-control')).visibility === v, visibility, { timeout: 5000 })
      .catch(() => {});
  await page.keyboard.press('KeyT');
  await settle('hidden');
  const afterHide = await panelState();
  if (!afterHide.hiddenClass || afterHide.visibility !== 'hidden') problems.push(`misión: T no ocultó el panel (${JSON.stringify(afterHide)})`);
  await page.screenshot({ path: 'check/screenshot-hidden.png' });
  await page.keyboard.press('KeyT');
  await settle('visible');
  const afterShow = await panelState();
  if (afterShow.hiddenClass || afterShow.visibility !== 'visible') problems.push(`misión: T no volvió a mostrar el panel (${JSON.stringify(afterShow)})`);
  console.log(` - Tecla T: oculta ${afterHide.hiddenClass ? 'sí' : 'NO'}, muestra ${afterShow.hiddenClass ? 'NO' : 'sí'}`);

  // Cámaras: cada punto brillante muestra su nombre y, al hacer clic, abre una foto real
  await page.waitForFunction(() => window.__cameras?.ready === true, null, { timeout: 30000 });
  const CAMERAS = { mastcam: 'Mastcam-Z', navcam: 'NavCam', hazcam: 'HazCam delantera', watson: 'WATSON' };
  const viewerState = () => page.evaluate(() => {
    const v = document.querySelector('.cam-viewer');
    return { open: !!v && !v.hidden, state: v?.dataset.state ?? null };
  });
  const waitViewer = (state, timeout = 25000) =>
    page.waitForFunction((s) => {
      const v = document.querySelector('.cam-viewer');
      return s === 'closed' ? !v || v.hidden : !!v && !v.hidden && v.dataset.state === s;
    }, state, { timeout });
  const photoInfo = () => page.evaluate(() => {
    const img = document.querySelector('.cam-photo');
    return { src: img.currentSrc, loaded: img.complete && img.naturalWidth > 0, width: img.naturalWidth, legend: document.querySelector('.cam-legend').innerText.replace(/\s+/g, ' ').trim() };
  });
  console.log('Cámaras:');
  const spots = await page.evaluate((keys) => keys.map((k) => ({ k, ...window.__cameras.screenPosition(k) })), Object.keys(CAMERAS));
  spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => {
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d < 20) problems.push(`cámaras: los puntos de "${a.k}" y "${b.k}" están a ${d.toFixed(0)} px y no se distinguen`);
  }));
  for (const [key, name] of Object.entries(CAMERAS)) {
    try {
      const pos = await page.evaluate((k) => window.__cameras.screenPosition(k), key);
      if (!pos || pos.x < 0 || pos.y < 0 || pos.x > 1280 || pos.y > 720) { problems.push(`cámaras: "${key}" fuera de pantalla (${JSON.stringify(pos)})`); continue; }
      const covered = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName !== 'CANVAS', pos);
      if (covered) { problems.push(`cámaras: el punto de "${key}" está tapado por otro elemento`); continue; }

      await page.mouse.move(pos.x - 60, pos.y - 60);
      await page.mouse.move(pos.x, pos.y);
      const tip = await page.evaluate(() => { const t = document.querySelector('.cam-tip'); return { shown: !t.hidden, text: t.textContent }; });
      if (!tip.shown || !tip.text.includes(name)) problems.push(`cámaras: "${key}" sin etiqueta de nombre (${JSON.stringify(tip)})`);

      await page.mouse.click(pos.x, pos.y);
      await waitViewer('revealed');
      const info = await photoInfo();
      if (!info.loaded) problems.push(`cámaras: "${key}" abrió el visor pero la foto no cargó (${info.src})`);
      if (info.width < 800) problems.push(`cámaras: la foto de "${key}" es pequeña (${info.width}px)`);
      if (!info.legend.includes(name) || !/sol \d+/.test(info.legend) || !/(hace \d+ días?|hoy)/.test(info.legend)) problems.push(`cámaras: leyenda incompleta en "${key}": "${info.legend}"`);
      await page.screenshot({ path: `check/camera-${key}.png` });
      console.log(` - ${name}: ${info.legend}`);

      if (key === 'mastcam') {
        // Con el visor abierto el juego no recibe teclas: el rover no se mueve
        const before = await page.evaluate(() => ({ ...window.__rover.userData.state }));
        await page.keyboard.down('KeyW');
        await page.waitForTimeout(600);
        await page.keyboard.up('KeyW');
        const after = await page.evaluate(() => ({ ...window.__rover.userData.state }));
        if (Math.hypot(after.x - before.x, after.z - before.z) > 0.01) problems.push('cámaras: el rover se movió con el visor abierto');
        // → muestra otra foto de la misma cámara
        await page.keyboard.press('ArrowRight');
        await waitViewer('revealed');
        const next = await photoInfo();
        if (next.src === info.src || !next.loaded) problems.push('cámaras: la flecha → no cambió a otra foto');
        // clic amplía
        await page.click('.cam-stage');
        if (!(await page.evaluate(() => document.querySelector('.cam-viewer').classList.contains('is-large')))) problems.push('cámaras: el clic no amplió la foto');
      }

      await page.keyboard.press('Escape');
      await waitViewer('closed', 5000);
    } catch (e) {
      problems.push(`cámaras: "${key}" falló: ${e.message.split('\n')[0]}`);
      await page.keyboard.press('Escape');
    }
  }

  // Arrastrar desde un punto brillante orbita y NO abre la foto
  const dragFrom = await page.evaluate(() => window.__cameras.screenPosition('navcam'));
  await page.mouse.move(dragFrom.x, dragFrom.y);
  await page.mouse.down();
  await page.mouse.move(dragFrom.x - 80, dragFrom.y + 10, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  if ((await viewerState()).open) problems.push('cámaras: arrastrar abrió una foto');
} catch (e) {
  problems.push(`check: ${e.message}`);
} finally {
  await browser.close();
  await server?.close();
}

console.log('Captura: check/screenshot.png');
if (problems.length) {
  console.log(`Errores (${problems.length}):`);
  problems.forEach((p) => console.log(` - ${p}`));
  process.exit(1);
}
console.log('0 errores de consola');
