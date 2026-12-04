# Plan: Paisaje de Marte cinematográfico (Vite + Three.js)

## Context
Carpeta `C:\Repos\Perseverance` vacía (solo `AGENTS.md`). Se quiere un paisaje marciano "de película" que el usuario ve en vivo en el navegador de Cursor, más un `npm run check` para que yo me autorevise con una captura y los errores de consola. Entorno verificado: Node 24.22.1, npm 11.19.1, Chrome en `C:\Program Files\Google\Chrome\Application\chrome.exe`, puerto 5173 libre.

## Paso 0 — guardar este plan
Copiar este documento a `C:\Repos\Perseverance\PLAN.md` (pedido explícito del usuario) antes de construir.

## Fase 1 — algo visible en <2 min
1. `npm init -y`, `npm i three`, `npm i -D vite playwright-core` (playwright-core NO descarga navegadores).
2. Archivos: `index.html`, `src/main.js`, `vite.config.js` (`server: { port: 5173, strictPort: true, host: true }`), scripts `dev`, `build`, `check`.
3. Escena mínima en `src/main.js`: renderer con sombras, plano de terreno con desplazamiento por ruido (dunas), cielo degradado caramelo, luz direccional cálida baja, fog, dos esferas como lunas, un puñado de rocas.
4. Arrancar `npm run dev` en segundo plano de inmediato y avisar al usuario: `http://localhost:5173`.

## Fase 2 — mejoras (la escena se mantiene en pocos archivos)
- **Terreno** (`src/terrain.js`): ruido fBm + ridged para crestas de dunas asimétricas, rizado de viento fino en shader/normal, color arena óxido con variación (tonos ocre/siena), malla ~256² con LOD simple; sombras suaves (`PCFSoftShadowMap`, `shadow.radius`, bias ajustado).
- **Cielo** (`src/sky.js`): domo con ShaderMaterial: degradado caramelo (cenit ocre-naranja → horizonte rosado-beige), halo de dispersión alrededor del sol, banda de polvo en el horizonte, ruido suave de polvo. Fog del mismo color del horizonte.
- **Sol**: disco + glow, elevación ~15°, luz cálida (`#ffb877`), intensidad alta + luz hemisférica ámbar tenue de relleno. `ACESFilmicToneMapping`, exposición ajustada.
- **Lunas** (`src/moons.js`): Fobos (mayor, irregular, con ruido en vértices + textura procedural de cráteres) y Deimos (más pequeña/lejana), ambas en el campo de visión de la cámara por defecto, iluminadas por el sol (fase correcta), visibles pero tenues contra el cielo diurno.
- **Rocas** (`src/rocks.js`): `InstancedMesh` de icosaedros deformados con ruido, `flatShading`, escala y rotación aleatorias con semilla fija, agrupadas en cúmulos, proyectan sombra.
- **Atmósfera**: partículas de polvo flotando (Points, muy sutiles), deriva lenta de cámara para sensación cinematográfica; leve viñeta vía CSS.
- Exponer `window.__sceneReady = true` tras renderizar unos frames (lo usa el check).

## `npm run check` (`scripts/check.mjs`)
- `playwright-core` → `chromium.launch({ executablePath: process.env.CHROME_PATH ?? <ruta Chrome detectada>, headless: true, args: ['--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--use-angle=swiftshader'] })` (fallback WebGL por software si no hay GPU en headless).
- Si `http://localhost:5173` no responde, levanta Vite vía API (`createServer`) y lo cierra al terminar.
- Captura 1280×720 (esperando `window.__sceneReady`, timeout 30 s) → `check/screenshot.png`.
- Registra `console.error`/`warning`, `pageerror` y `requestfailed`; los imprime en lista; exit code 1 si hay errores.
- Añadir `check/` a `.gitignore`.

## Bucle de revisión (máx. 3 rondas)
Tras cada mejora grande: `npm run check` → leo `check/screenshot.png` → corrijo. Checklist de "listo":
dunas visibles · rocas con sombras · cielo caramelo con polvo · sol cálido de tarde con sombras suaves · dos lunas visibles · 0 errores de consola.
Si tras 3 rondas algo falta, lo reporto honestamente en vez de seguir.

## Verificación
- `npm run check` termina con exit 0 y "0 errores".
- Revisión visual de la captura contra el checklist.
- El servidor dev queda corriendo en `http://localhost:5173` para que el usuario lo vea en Cursor.

## Notas
- JavaScript plano (sin TS) para velocidad; sin dependencias extra salvo `three`, `vite`, `playwright-core`.
- Sin git en la carpeta; no se hacen commits.
