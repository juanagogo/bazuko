import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 720 } });

test('don Álvaro sirve una sola ración, el turno se renueva en la carta y se puede volver a caminar', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/?intro=0&aspecto=realista&calidad=baja', { waitUntil: 'commit' });
  await expect(page.locator('#creator-modal')).toBeVisible({ timeout: 120_000 });
  await page.locator('#cr-name').fill('Luis');
  await page.locator('#creator-done').click();
  await expect(page.locator('#loading-screen')).toBeHidden({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__game.paused)).toBe(false);

  await page.evaluate(() => {
    const g = window.__game, p = g.player;
    const { x, z } = g.comedor.gpsWaypoint;
    g.clock.hour = 12;
    g.weather.setWeather('soleado', false);
    window.almuerzos = 0;
    window.addEventListener('comedor-served', () => ++window.almuerzos);
    Object.assign(g.stats, { hambre: 37, sed: 12, animo: 72, energia: 90, calor: 0 });
    p.position.set(x, g.comedor.position.y, z);
    p.root.position.copy(p.position);
    p.velocity.set(0, 0, 0);
    p.resetGrounding();
    g.cameraRig.yaw = 0;
    g.cameraRig._snap = true;
  });
  const prompt = page.locator('#interaction-prompt');
  const menu = page.locator('[data-mostrador="comedor"]');
  const eat = menu.getByRole('button', { name: 'Recibir almuerzo', exact: true });
  await expect(prompt).toContainText('Almorzar');
  await page.keyboard.press('e');
  await expect(menu.getByRole('heading', { name: 'Sancocho con seco' })).toBeVisible();
  await expect(eat).toBeInViewport({ ratio: 1 });
  const amounts = menu.locator('.comedor-porcion__numero b');
  await expect(amounts).toHaveCount(4);
  const preview = await amounts.allTextContents();
  expect(preview.filter(v => v === '100')).toHaveLength(2);
  const clock = await page.evaluate(() => window.__game.totalGameHours);
  await eat.click();
  await expect(menu.getByRole('heading', { name: '¡Buen provecho!' })).toBeVisible();
  await expect(eat).toHaveCount(0);
  await expect(amounts).toHaveText(preview);
  // Dejamos que avance la animación en la cámara del mostrador con el mundo en pausa.
  await page.waitForFunction(() => window.__game.comedor.servicio.pose.delivered, null, { timeout: 20_000 });
  const served = await page.evaluate(() => {
    const g = window.__game, s = g.stats;
    return {
      clock: g.totalGameHours, hunger: s.hambre, energy: s.energia, water: Math.round(s.sed),
      duplicate: g.serveComedor(), count: window.almuerzos, cook: g.comedor.cocinero.root.visible
    };
  });
  expect(served).toEqual({ clock, hunger: 100, energy: 100, water: 72, duplicate: false, count: 1, cook: true });
  await menu.getByRole('button', { name: 'Volver a la calle' }).click();
  await expect(menu).toHaveCount(0);
  await expect(prompt).toContainText('Comedor');
  await page.keyboard.press('e');
  await expect(menu).toContainText('Ya recibió su almuerzo');
  await expect(menu).toContainText(/Siguiente turno en \d:\d\d/);
  await expect(eat).toHaveCount(0);

  // La vigencia se mide en tiempo real. Simulamos únicamente la antigüedad
  // de la última ración, sin manipular el reloj ni refrescar la carta a mano.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { window.__game.lastComedorTimestamp = Date.now() - 299_500; });
  await expect(eat).toBeInViewport({ ratio: 1, timeout: 8000 });
  await eat.click();
  await page.waitForFunction(() => window.__game.comedor.servicio.pose.delivered, null, { timeout: 1500 });
  expect(await page.evaluate(() => window.almuerzos)).toBe(2);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__game.paused)).toBe(false);
  const start = await page.evaluate(() => window.__game.player.position.z);
  await page.keyboard.down('s');
  try {
    await expect.poll(() => page.evaluate(() => window.__game.player.position.z)).toBeGreaterThan(start + .3);
  } finally {
    await page.keyboard.up('s');
  }
  expect(errors).toEqual([]);
});
