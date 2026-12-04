import './viewer.css';
import { daysAgoText } from './photos.js';

const REVEAL_EASING = 'cubic-bezier(0.3, 0.6, 0.3, 1)';

/** Descarga una imagen; resuelve true si llegó entera y false si el servidor no la entregó o no es una imagen. */
const preload = (url) => new Promise((resolve) => {
  const probe = new Image();
  probe.onload = () => resolve(probe.naturalWidth > 0);
  probe.onerror = () => resolve(false);
  probe.src = url;
});

/**
 * Visor de fotos: obturador + flash, la foto se revela de arriba abajo y se queda hasta Esc.
 * @param {{ credit: string, cameras: Record<string, { photos: Array<{ file: string, instrumentName: string, sol: number, date: string }> }> }} data
 */
export function createViewer(data) {
  const root = document.createElement('div');
  root.className = 'cam-viewer';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Foto tomada por Perseverance');
  root.innerHTML = `
    <div class="cam-stage"><img class="cam-photo" alt="" decoding="async" /><div class="cam-scan"></div></div>
    <div class="cam-legend">
      <p class="cam-caption"><strong class="cam-name"></strong> <span class="cam-meta"></span></p>
      <p class="cam-help"><span class="cam-count"></span><span>← → más fotos</span><span>clic: ampliar</span><span><kbd>Esc</kbd> volver al juego</span></p>
    </div>
    <div class="cam-shutter"><i></i><i></i></div>
    <div class="cam-flash"></div>`;
  document.body.append(root);

  const $ = (sel) => root.querySelector(sel);
  const stage = $('.cam-stage'), img = $('.cam-photo'), scan = $('.cam-scan');
  const [bladeTop, bladeBottom] = root.querySelectorAll('.cam-shutter i');
  const flash = $('.cam-flash');
  const name = $('.cam-name'), meta = $('.cam-meta'), count = $('.cam-count');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ms = (n) => (reduced ? 1 : n);
  const done = (animations) => Promise.all(animations.map((a) => a.finished.catch(() => {})));

  let current = null; // { key, index }
  let token = 0; // invalida secuencias en curso al cambiar de foto o cerrar

  const shutter = () => {
    const duration = ms(380);
    const blade = (el, from) => el.animate(
      [{ transform: `translateY(${from})` }, { transform: 'translateY(0)', offset: 0.4 }, { transform: `translateY(${from})` }],
      { duration, easing: 'ease-in-out' },
    );
    return done([
      blade(bladeTop, '-101%'),
      blade(bladeBottom, '101%'),
      flash.animate([{ opacity: 0 }, { opacity: 0.95, offset: 0.38 }, { opacity: 0 }], { duration }),
    ]);
  };

  async function show(index, withShutter) {
    const my = ++token;
    const { photos } = data.cameras[current.key];
    current.index = (index + photos.length) % photos.length;
    const photo = photos[current.index];

    img.getAnimations().forEach((a) => a.cancel());
    scan.getAnimations().forEach((a) => a.cancel());
    root.dataset.state = withShutter ? 'shutter' : 'loading';
    name.textContent = photo.instrumentName;
    meta.textContent = `sol ${photo.sol} · ${daysAgoText(photo.date)} · ${data.credit}`;
    count.textContent = `${current.index + 1} / ${photos.length}`;
    img.alt = `${photo.instrumentName}, sol ${photo.sol}`;
    const url = `/${photo.file}`;
    const loading = preload(url);

    if (withShutter) await shutter();
    const ok = await loading;
    if (my !== token) return;
    if (!ok) {
      console.error(`[Perseverance] No se pudo cargar la foto ${url}`);
      root.dataset.state = 'error';
      meta.textContent = `No se pudo cargar la foto: ${url}`;
      return;
    }
    img.src = url; // ya está en caché del navegador
    await img.decode().catch(() => {}); // solo para evitar un parpadeo; si falla, se muestra igual
    if (my !== token) return;

    root.dataset.state = 'revealing';
    const timing = { duration: ms(2400), easing: REVEAL_EASING, fill: 'both' };
    const reveal = img.animate(
      [{ clipPath: 'inset(0 0 100% 0)', filter: 'blur(10px) brightness(1.9)' }, { clipPath: 'inset(0 0 0 0)', filter: 'blur(0) brightness(1)' }],
      timing,
    );
    scan.animate([{ top: '0%' }, { top: '100%' }], timing);
    await reveal.finished.catch(() => {});
    if (my !== token) return;
    root.dataset.state = 'revealed';
    preload(`/${photos[(current.index + 1) % photos.length].file}`); // precarga la siguiente
  }

  function close() {
    token++;
    current = null;
    root.hidden = true;
    root.classList.remove('is-large');
    delete root.dataset.state;
    [img, scan, flash, bladeTop, bladeBottom].forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
  }

  stage.addEventListener('click', () => root.classList.toggle('is-large'));

  // En captura y con stopPropagation: con el visor abierto el juego (WASD, T…) no recibe teclas
  window.addEventListener('keydown', (e) => {
    if (!current) return;
    e.stopPropagation();
    if (e.code === 'Escape') close();
    else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') show(current.index + (e.code === 'ArrowRight' ? 1 : -1), false);
    else return;
    e.preventDefault();
  }, true);

  return {
    isOpen: () => current !== null,
    open(key) {
      if (!data.cameras[key]?.photos.length) return;
      current = { key, index: 0 };
      root.hidden = false;
      show(0, true);
    },
    close,
  };
}
