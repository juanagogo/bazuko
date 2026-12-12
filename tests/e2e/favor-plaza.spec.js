import { expect, test } from '@playwright/test';

async function entrar(page) {
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click({ timeout: 150_000 });
  await page.waitForFunction(() => !window.__game.paused && !window.__game._loading);
}

async function acercarse(page, lugar) {
  await page.evaluate(lugar => {
    const g = window.__game;
    const punto = lugar === 'plaza' ? g.plazaFavor.stall.position : g.comedor.gpsWaypoint;
    const suelo = g.world.active.getMovementGroundHeight(punto.x, punto.z, 0);
    g.player.resetGrounding();
    g.player.velocity.set(0, 0, 0);
    g.player.position.set(punto.x, suelo, punto.z);
    g.player.root.position.copy(g.player.position);
    g.player.root.rotation.y = Math.PI;
  }, lugar);
  await page.waitForFunction(lugar => {
    const g = window.__game;
    return g.interaction.currentTarget === (lugar === 'plaza' ? g.plazaFavor.stall : g.comedor);
  }, lugar);
}

const porciones = page => page.evaluate(() => window.__game.inventory.count('papaCriolla'));
const fase = page => page.evaluate(() => window.__game.plazaFavor.phase);

test('la canasta llega al comedor y la porción del día siguiente solo se cobra una vez tras recargar', async ({ page }) => {
  test.setTimeout(420_000);
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('bazuko.graphics_quality', 'baja'); });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#creator-modal')).toBeVisible({ timeout: 120_000 });
  await page.locator('#cr-name').fill('Lucía');
  await page.locator('#creator-done').click();
  await entrar(page);

  const aviso = page.locator('#interaction-prompt');
  const antes = await porciones(page);
  await acercarse(page, 'plaza');
  await expect(aviso).toContainText('Llevar la canasta');
  await page.keyboard.press('KeyE');
  await expect.poll(() => fase(page)).toBe('carrying');
  await page.reload({ waitUntil: 'commit' });
  await entrar(page);
  expect(await fase(page)).toBe('carrying');

  await acercarse(page, 'comedor');
  await expect(aviso).toContainText('Entregar la canasta');
  await page.keyboard.press('KeyE');
  await expect.poll(() => fase(page)).toBe('delivered');
  const diaEntrega = await page.evaluate(() => window.__game.plazaFavor.deliveredDay);
  await acercarse(page, 'plaza');
  await expect(aviso).toContainText('Hablar con la vendedora');
  await page.keyboard.press('KeyE');
  expect(await porciones(page)).toBe(antes);

  // La simulación cruza medianoche por el reloj que utiliza la partida.
  await page.evaluate(() => { const c = window.__game.clock; c.hour = 23.995; c.setSpeed(1); });
  await page.waitForFunction(dia => window.__game.clock.day > dia, diaEntrega);
  await expect(aviso).toContainText('Recoger mi porción');
  await page.keyboard.press('KeyE');
  await expect.poll(() => porciones(page)).toBe(antes + 1);
  await page.reload({ waitUntil: 'commit' });
  await entrar(page);
  expect(await fase(page)).toBe('claimed');
  expect(await porciones(page)).toBe(antes + 1);

  await acercarse(page, 'plaza');
  await expect(aviso).toContainText('Hablar con la vendedora');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => !window.__game.input.pressedThisFrame.has('KeyE'));
  expect(await porciones(page)).toBe(antes + 1);
  expect(errores).toEqual([]);
});
