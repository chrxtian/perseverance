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
  mkdirSync('check', { recursive: true });
  await page.screenshot({ path: 'check/screenshot.png' });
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
