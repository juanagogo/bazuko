import { test, expect } from '@playwright/test';

test('la práctica puntúa el bloqueo real, admite la respuesta y repone los dos cuerpos al repetir', async ({ page }) => {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  await page.goto('/sala.html?prueba=guardia&aspecto=realista');
  const cartel = page.locator('#sala-guardia');
  const paso = id => expect(cartel).toHaveAttribute('data-paso', id);
  const estado = () => page.evaluate(() => {
    const { stats, npcs } = window.__sala;
    return [stats.salud, stats.energia, npcs.length, npcs[0].health];
  });
  await page.getByRole('button', { name: '0,5×' }).click({ timeout: 90_000 });
  await page.evaluate(() => {
    const audio = window.__sala.audio;
    window.sonidosDefensa = [];
    for (const efecto of ['playPunchHit', 'playThud']) {
      const reproducir = audio[efecto].bind(audio);
      audio[efecto] = (...args) => { window.sonidosDefensa.push(efecto); return reproducir(...args); };
    }
  });
  if (process.env.PISTA_SHOTS) {
    const foto = nombre => page.screenshot({ path: process.env.PISTA_SHOTS + '/' + nombre + '.png' });
    await foto('defensa-dia');
    await page.getByRole('button', { name: /Noche/ }).click();
    await page.locator('#sala-panel-toggle').click();
    await foto('defensa-noche');
    await page.locator('#sala-panel-toggle').click();
    await page.getByRole('button', { name: /Día/ }).click();
  }
  await paso('inicio');
  await page.keyboard.press('g');
  // Parar el reloj en el aviso para que el tiempo que tarda Playwright en
  // enviar la tecla no afecte al instante de levantar la guardia.
  await page.waitForFunction(() => {
    const sala = window.__sala, aviso = sala.npcs[0]._counter;
    if (aviso?.phase !== 'windup' || aviso.elapsed < .16) return false;
    return sala.paused = true;
  });
  await paso('aviso');
  await page.keyboard.down('u');
  await page.evaluate(() => { window.__sala.paused = false; });
  await paso('justo');
  if (process.env.PISTA_SHOTS) {
    await page.evaluate(() => { window.__sala.paused = true; });
    await page.screenshot({ path: process.env.PISTA_SHOTS + '/defensa-justo.png' });
    await page.evaluate(() => { window.__sala.paused = false; });
  }
  expect(await page.evaluate(() => window.sonidosDefensa)).toEqual(['playPunchHit', 'playThud']);
  expect(await estado()).toEqual([100, 92, 1, 88]);
  await page.keyboard.up('u');
  await page.keyboard.press('g');
  await paso('respuesta');
  await expect(cartel.locator('strong')).toHaveText('1 / 1');
  expect((await estado())[3]).toBeLessThan(88);

  await page.evaluate(() => { window.__anterior = window.__sala.npcs[0]; });
  await page.keyboard.press('n');
  await paso('inicio');
  expect(await estado()).toEqual([100, 100, 1, 100]);
  expect(await page.evaluate(() => window.__anterior._disposed && !window.__anterior.root.parent)).toBe(true);
  await page.getByRole('button', { name: '1×', exact: true }).click();
  await page.keyboard.press('g');
  await page.keyboard.down('u');
  await paso('cubierto');
  await page.keyboard.up('u');
  await expect(cartel.locator('strong')).toHaveText('1 / 2');
  const [parcial, energia] = await estado();
  expect(parcial).toBeLessThan(100);
  expect(parcial).toBeGreaterThanOrEqual(95);
  expect(energia).toBe(90);

  await page.getByRole('button', { name: 'Repetir con N' }).click();
  await paso('inicio');
  await page.keyboard.press('g');
  await paso('golpe');
  await expect(cartel.locator('strong')).toHaveText('1 / 3');
  expect((await estado())[0]).toBeLessThan(parcial);
  await page.keyboard.press('n');
  await paso('inicio');
  await page.keyboard.press('Escape');
  await expect(page.locator('#sala-pausa')).toBeVisible();
  expect(await page.evaluate(() => window.__sala.audio._paused)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#sala-pausa')).toBeHidden();
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__sala.player.position.x < -13.4);
  await page.keyboard.up('w');
  expect(await page.evaluate(() => window.__sala.player.position.x)).toBeGreaterThan(-13.93);
  expect(errores).toEqual([]);
});
