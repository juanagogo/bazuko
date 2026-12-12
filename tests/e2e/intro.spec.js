import { expect, test } from '@playwright/test';

const pelicula = '.intro video';
const creador = '#creator-modal';
const esperar = { timeout: 120_000 };

test('la película llega al final, entrega el foco al juego y se puede repetir sin salir de la pausa', async ({ page }) => {
  const errores = [];
  const pedidos = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('request', r => { if (r.url().endsWith('/intro/bazuko.webm')) pedidos.push(r.url()); });
  await page.addInitScript(() => {
    localStorage.setItem('bazuko.audio_volume', '0.35');
    localStorage.setItem('bazuko.graphics_quality', 'baja');
    document.addEventListener('ended', e => {
      if (e.target.matches('.intro video')) window.duracionIntro = e.target.currentTime;
    }, true);
  });
  await page.goto('/?intro=auto', { waitUntil: 'commit' });
  const video = page.locator(pelicula);
  await expect(video).toBeVisible();
  await page.waitForFunction(selector => document.querySelector(selector)?.currentTime > .1, pelicula, { timeout: 12_000 });
  expect(await video.evaluate(v => [v.muted, v.volume, v.videoWidth, v.videoHeight])).toEqual([true, .35, 1920, 1080]);
  await page.getByRole('button', { name: 'Activar sonido' }).click();
  await expect(video).toHaveJSProperty('muted', false);
  await expect(page.locator(creador)).toBeHidden();
  await expect(page.locator(creador)).toBeVisible(esperar);
  expect(await page.evaluate(() => window.duracionIntro)).toBeCloseTo(26.4, 1);
  await expect(video).toHaveCount(0);
  await page.locator('#cr-name').fill('Luis');
  await page.locator('#creator-done').click();
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click(esperar);
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Controles' }).click();
  const repetir = page.getByRole('button', { name: 'Ver intro' });
  const partida = () => page.evaluate(() => {
    const g = window.__game;
    return [g.paused, g._pauseTab, g.clock.hour, ...g.player.position.toArray()];
  });
  await page.waitForFunction(() => window.__game.paused);
  const antes = await partida();
  await repetir.click();
  await expect(video).toBeVisible();
  await expect(video).toHaveJSProperty('muted', false);
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Saltar' })).toBeFocused();
  for (const tecla of ['e', 'm', 'F2', 'Escape']) await page.keyboard.press(tecla);
  await expect(video).toHaveCount(0);
  await expect(repetir).toBeFocused();
  expect(await partida()).toEqual(antes);
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('bazuko.audio_muted'))).toBeNull();
  const total = pedidos.length;
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('#menu-title')).toHaveText('Nota del desarrollador', esperar);
  // El HUD se actualiza en el primer cuadro de juego después de la nota.
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click();
  await expect(page.locator('#player-name')).toHaveText('Luis');
  expect(pedidos).toHaveLength(total);
  expect(errores).toEqual([]);
});

test('movimiento reducido y acceso directo, con opción de saltar la intro forzada', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let solicitado = false;
  page.on('request', r => { if (r.url().endsWith('/intro/bazuko.webm')) solicitado = true; });
  await page.goto('/?intro=auto', { waitUntil: 'commit' });
  await expect(page.locator(creador)).toBeVisible(esperar);
  expect(solicitado).toBe(false);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/?intro=0', { waitUntil: 'commit' });
  await expect(page.locator(creador)).toBeVisible(esperar);
  expect(solicitado).toBe(false);
  await page.goto('/?intro=1', { waitUntil: 'commit' });
  await page.getByRole('button', { name: 'Saltar' }).click();
  await expect(page.locator(pelicula)).toHaveCount(0);
  await expect(page.locator(creador)).toBeVisible(esperar);
});

test('la ciudad sigue cargando si el navegador no recibe el video', async ({ page }) => {
  await page.route('**/intro/bazuko.webm', route => route.abort());
  await page.goto('/?intro=1', { waitUntil: 'commit' });
  await expect(page.locator(creador)).toBeVisible(esperar);
  await expect(page.locator('.intro')).toHaveCount(0);
  await expect(page.locator('#loading-retry')).toBeHidden();
});

test('en pausa se puede recorrer Bogotá, ver el metro y volver a reproducir el TransMi', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/?intro=1', { waitUntil: 'commit' });
  const video = page.locator(pelicula);
  await page.waitForFunction(selector => document.querySelector(selector)?.currentTime > .1, pelicula, { timeout: 12000 });
  await page.keyboard.press('Space');
  await expect(video).toHaveJSProperty('paused', true);
  const lugares = page.getByRole('navigation', { name: 'Lugares de Bogotá' });
  await expect(lugares.getByRole('button')).toHaveCount(8);
  const ver = async (nombre, inicio, fin) => {
    const boton = lugares.getByRole('button', { name: nombre, exact: true });
    await expect(boton).toHaveAttribute('aria-current', 'true');
    await expect(boton).toBeInViewport({ ratio: 1 });
    await expect(video).toHaveJSProperty('seeking', false);
    const tiempo = await video.evaluate(v => v.currentTime);
    expect(tiempo).toBeGreaterThan(inicio);
    expect(tiempo).toBeLessThan(fin);
  };
  await lugares.getByRole('button', { name: 'Metro', exact: true }).click();
  await ver('Metro', 2.4, 6);
  await page.keyboard.press('ArrowRight');
  await ver('TransMilenio', 6, 9.6);
  await page.keyboard.press('ArrowLeft');
  await ver('Metro', 2.4, 6);
  await lugares.getByRole('button', { name: 'TransMilenio', exact: true }).click();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(video).toHaveJSProperty('paused', false);
  await expect(lugares).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator(creador)).toBeVisible(esperar);
});
