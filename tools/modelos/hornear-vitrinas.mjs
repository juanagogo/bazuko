// node tools/modelos/hornear-vitrinas.mjs
// Alzados del mismo mercado que se dibuja en la ciudad. Día y noche comparten encuadre y visibilidad.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = new URL('../../', import.meta.url);
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  // Solo se sirven módulos locales. Así el rótulo usa la misma tipografía del navegador y no hay que arrancar el juego.
  await page.route('http://mercado.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html', body:
        '<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>' });
    }
    if (!path.startsWith('/src/') && !path.startsWith('/node_modules/three/')) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', path: fileURLToPath(new URL('.' + path, root)) });
  });
  await page.goto('http://mercado.test/');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const png = await page.evaluate(async () => {
    const THREE = await import('three');
    const { buildD69Store, D69_ELEVATIONS: frame } = await import('/src/world/bogota/D69Store.js');
    const { signTexture } = await import('/src/utils/signs.js');
    const scene = new THREE.Scene();
    scene.add(buildD69Store({ createSign: signTexture }));
    const sky = new THREE.HemisphereLight(0xfff6df, 0x909ba9);
    const sun = new THREE.DirectionalLight(0xfff3de);
    sun.position.set(7, 10, -4);
    scene.add(sky, sun);
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, premultipliedAlpha: false });
    const w = frame.width * frame.pixelsPerMeter, h = frame.height * frame.pixelsPerMeter;
    renderer.setSize(2 * w, 2 * h, false);
    renderer.setClearColor(0, 0);
    renderer.setScissorTest(true);
    const mid = frame.bottom + frame.height / 2;
    const camera = new THREE.OrthographicCamera(-frame.width / 2, frame.width / 2, frame.height / 2, -frame.height / 2, .1, 50);
    for (const [row, face] of [frame.east, frame.north].entries()) {
      camera.position.set(face.x + (row === 0 ? 20 : 0), mid, face.z - (row === 1 ? 20 : 0));
      camera.lookAt(face.x, mid, face.z);
      for (const col of [0, 1]) {
        scene.userData.environmentDay = 1 - col;
        sky.intensity = col ? .12 : 1.5;
        sun.intensity = col ? .10 : 1.7;
        renderer.setViewport(col * w, row * h, w, h);
        renderer.setScissor(col * w, row * h, w, h);
        renderer.render(scene, camera);
      }
    }
    const result = renderer.domElement.toDataURL('image/png').split(',')[1];
    renderer.dispose();
    return result;
  });
  if (errors.length) throw new Error(errors.join('\n'));
  await writeFile(new URL('src/world/bogota/dona-ines-alzados.png', root), Buffer.from(png, 'base64'));
} finally {
  await browser.close();
}
