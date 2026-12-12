import { expect, test } from '@playwright/test';

test('la banca del parque comparte espacio con el vecino y el perro, recupera energía y devuelve el paso', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/?intro=0&aspecto=realista&calidad=baja', { waitUntil: 'commit' });
  await expect(page.locator('#creator-modal')).toBeVisible({ timeout: 120_000 });
  await page.locator('#cr-name').fill('Ana');
  await page.locator('#creator-done').click();
  await expect(page.locator('#loading-screen')).toBeHidden({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__game.paused)).toBe(false);

  // Llegamos a pie al lado libre de la banca. La tecla, el giro, el descanso,
  // la aproximación de El Chato y la salida se dejan al bucle real.
  await page.evaluate(() => {
    const g = window.__game, p = g.player, district = g.world.active;
    const spot = district.benchSpots.find(b => b.x === 104 && b.z === 98);
    g.clock.hour = 10;
    g.weather.setWeather('soleado', false);
    Object.assign(g.stats, { energia: 13, salud: 100, hambre: 100, sed: 100, higiene: 100 });
    p.position.set(spot.x + 1.27, spot.y, spot.z + .4);
    p.root.position.copy(p.position);
    p.velocity.set(0, 0, 0);
    p.resetGrounding();
    g.cameraRig.yaw = spot.rot;
    g.cameraRig._snap = true;
    g.dog.befriend();
    const behind = p.position.clone().set(spot.x - 1.9, spot.y, spot.z - .15);
    g.dog.resetNear(behind);
    g.dog.position.copy(behind);
    g.dog.group.position.copy(behind);
  });
  const prompt = page.locator('#interaction-prompt');
  const energy = () => page.evaluate(() => window.__game.stats.energia);
  await expect(prompt).toContainText(/Sentarme en la banca/i);
  const before = await energy();
  await page.keyboard.press('e');
  await expect(prompt).toContainText(/Recuperando energía/i, { timeout: 20_000 });
  await expect(page.locator('#retazo')).toBeHidden();
  await expect.poll(() => page.evaluate(() => !!window.__game.dog._bench?.settled), { timeout: 30_000 }).toBe(true);
  const atRest = await page.evaluate(() => {
    const g = window.__game, neighbor = g.world.active.npcs.find(n => n.stance === 'banca' && n.position.distanceTo(g.player.position) < 1);
    return {
      seat: g.bench.phase, distance: neighbor?.position.distanceTo(g.player.position),
      controlled: g.player.movement.benchWeight, dog: g.dog.position.distanceTo(g.player.position)
    };
  });
  expect(atRest.seat).toBe('rest');
  expect(atRest.controlled).toBe(1);
  expect(atRest.distance).toBeGreaterThan(.67);
  expect(atRest.dog).toBeGreaterThan(.68);
  expect(atRest.dog).toBeLessThan(2.1);
  await expect.poll(energy, { timeout: 15_000 }).toBeGreaterThan(before + .5);

  await page.keyboard.down('s');
  try {
    await page.waitForFunction(() => {
      const { player, bench, world } = window.__game;
      return !bench.active && player.position.x > 105.3 && player.speed > 0 &&
        !world.active.playerFeet && player.movement.benchWeight === 0;
    }, null, { timeout: 15_000 });
  } finally { await page.keyboard.up('s'); }
  await expect(prompt).not.toContainText(/Levantarme|Cancelar/i);
  expect(errors).toEqual([]);
});
