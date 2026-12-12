// Previsualiza un plano o dibuja la secuencia completa para codificarla fuera
// del juego. No se cargan ni se modifican las partidas del navegador habitual.
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { PLANOS, CUADROS_INTRO, FPS_INTRO as fps } from '../../src/ui/planosIntro.js';

const nombre = process.argv[2];
const indice = PLANOS.findIndex(p => p.id === nombre);
if (indice < 0) throw new Error('Elige un plano de ' + PLANOS.map(p => p.id).join(', '));
const { inicio } = PLANOS[indice];
const total = (PLANOS[indice + 1]?.inicio ?? CUADROS_INTRO) - inicio;
const todas = process.argv.includes('--todas');
const tinta = process.argv.includes('--tinta');
const ancho = todas ? 1920 : Number(process.env.ANCHO || 1280);
const alto = Math.round(ancho * 9 / 16);
const carpeta = 'work/intro/' + (todas ? 'recorrido' : nombre);
const fotos = new Set((process.env.FOTOS || '0,0.5,1').split(',').map(t => Math.round(Number(t) * (total - 1))));
const puerto = 5271 + ['amanecer', 'buseta', 'chato', 'metro', 'transmi', 'lago', 'mercado', 'plaza'].indexOf(nombre);
await mkdir(carpeta, { recursive: true });
const server = await createServer({ server: {
  host: '127.0.0.1', port: puerto, strictPort: true, open: false, hmr: false,
  watch: null
}, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: ancho, height: alto }, deviceScaleFactor: 1 });
  const errores = [];
  page.on('pageerror', e => { errores.push(e.message); console.error(e); });
  page.on('console', m => {
    if (m.type() === 'error' || m.text().startsWith('PLANO')) console.log(m.text().slice(0, 480));
  });
  await page.addInitScript(() => {
    let semilla = 89123;
    Math.random = () => ((semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0) / 4294967296);
    localStorage.setItem('bazuko.graphics_quality', 'alta');
    localStorage.setItem('bazuko.audio_muted', 'true');
  });
  await page.goto('http://127.0.0.1:' + puerto + '/?aspecto=realista&calidad=alta&intro=0', { waitUntil: 'commit' });
  await page.locator('#cr-name').fill('Camilo', { timeout: 120000 });
  await page.locator('#creator-done').click();
  await page.waitForFunction(() => window.__game?._running, null, { timeout: 180000 });
  await page.evaluate(async ({ nombre, tinta, ancho, alto }) => {
    const g = window.__game;
    g._running = false;
    g.audio.setPaused(true);
    g.renderer.adaptResolution = () => {};
    g.clock.hour = 6 + 25 / 60;
    g.weather.setWeather('soleado', false);
    g.weather.wetness = 0;
    g.sceneMgr.setTimeOfDay(g.clock.hour, g.weather, g.clock.day);
    const { montar } = await import('/tools/intro/' + nombre + '.mjs');
    const cuadro = await montar(g);
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho; lienzo.height = alto;
    const ctx = lienzo.getContext('2d', { alpha: false });
    const pintar = tinta ? (await import('/tools/intro/tinta.mjs')).pintar : null;
    window.dibujar = (desde, hasta, inicio, fps) => {
      const camara = g.cameraRig.camera;
      for (let i = desde; i <= hasta; i++) cuadro(i / fps, i ? 1 / fps : 0);
      camara.updateMatrixWorld(true);
      g.renderer.render(g.sceneMgr.scene, camara, g.player.root, [g.sceneMgr.sun], false);
      ctx.drawImage(g.renderer.instance.domElement, 0, 0, ancho, alto);
      if (pintar) {
        ctx.save();
        ctx.scale(ancho / 1920, alto / 1080);
        pintar(ctx, (inicio + hasta) / fps);
        ctx.restore();
      }
      return lienzo.toDataURL('image/png').split(',')[1];
    };
  }, { nombre, tinta, ancho, alto });
  let desde = 0;
  for (let i = 0; i < total; i++) {
    if (!todas && !fotos.has(i)) continue;
    const datos = await page.evaluate(args => window.dibujar(...args), [desde, i, inicio, fps]);
    const ruta = carpeta + '/' + String(todas ? i + inicio : i).padStart(3, '0') + '.png';
    await writeFile(ruta, Buffer.from(datos, 'base64'));
    if (!todas || i % 30 === 0 || i === total - 1) console.log(nombre, ruta);
    desde = i + 1;
  }
  if (errores.length) throw new Error(errores.join(' '));
} finally {
  await browser?.close();
  await server.close();
}
