import { expect, test } from '@playwright/test';
import { PASAJE, travelMinutes } from '../../src/systems/Transit.js';

async function abrir(page) {
  await page.addInitScript(() => {
    localStorage.clear();
    let seed = 89123;
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  });
  await page.goto('/?intro=0', { waitUntil: 'commit' });
  await expect(page.locator('#creator-modal')).toBeVisible({ timeout: 120_000 });
  await page.locator('#cr-name').fill('Sara');
  await page.locator('#creator-done').click();
  await expect(page.locator('#loading-screen')).toBeHidden({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click();
  await page.evaluate(() => {
    window.__boletos = [];
    window.addEventListener('transit-trip', ({ detail }) => window.__boletos.push(detail));
    const g = window.__game;
    g.clock.hour = 23.95;
    g.stats.dinero = 20000;
    g.dog.befriend();
    g.weather.setWeather('llovizna', false);
    g.weather.nextChange = Infinity;
  });
}

async function taquilla(page, id) {
  await page.evaluate(id => {
    const g = window.__game, stop = g.street.stops.find(s => s.stop.id === id);
    const { x, z } = g.street.arrivalSpot(stop.stop);
    g.player.position.set(x, g.world.active.getMovementGroundHeight(x, z, 0), z);
    g.player.root.position.copy(g.player.position);
    g.player.velocity.set(0, 0, 0);
    g.player.resetGrounding();
    g.cameraRig._snap = true;
    // Despejar la E de caricia al probar el lector.
    g.dog.resetNear(g.player.position.clone().addScalar(6));
  }, id);
  await expect(page.locator('#interaction-prompt')).toContainText('viajar');
  await page.keyboard.press('KeyE');
  await expect(page.locator('.viaje')).toBeVisible();
}

const destino = (page, texto) => page.locator('.viaje .rows li').filter({ hasText: texto }).getByRole('button');

test('el viaje se paga una vez al subir, se completa o se puede saltar y devuelve los controles al bajar', async ({ page }) => {
  test.setTimeout(200_000);
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', msg => {
    if (/GL_INVALID_|WebGL: INVALID_|Shader Error|\[Transporte\]/.test(msg.text())) errores.push(msg.text());
  });
  await abrir(page);
  const vista = page.locator('#viaje-abordo');
  const salto = page.getByRole('button', { name: 'Saltar trayecto' });
  let cantidad = 0;
  for (const [from, to, nombre, tipo, saltar] of [
    ['portal', 'metro72', 'Calle 72', 'b12', 'tecla'],
    ['metro72', 'metro26', 'Calle 26', 'metro', 'completo'],
    ['metro26', 'portal', 'Portal del Centro', 'b12', 'botón']
  ]) {
    await taquilla(page, from);
    const antes = await page.evaluate(([from, to]) => {
      const g = window.__game;
      const parada = id => g.street.stops.find(s => s.stop.id === id).stop;
      return { time: g.clock.day * 24 + g.clock.hour, saldo: g.stats.dinero, camara: g.cameraRig.mode,
        a: parada(from), b: parada(to) };
    }, [from, to]);
    await destino(page, nombre).click();
    await expect(vista).toBeVisible();
    await expect(vista.locator('strong')).toHaveText(nombre);
    await expect(salto).toBeFocused();
    await page.waitForFunction(() => window.__game.transitRide.time >= .35);
    await page.keyboard.press('KeyM');
    await page.keyboard.press('KeyV');
    await page.keyboard.press('F2');
    const dentro = await page.evaluate(() => {
      const g = window.__game, r = g.transitRide;
      return { time: g.clock.day * 24 + g.clock.hour, saldo: g.stats.dinero, camara: g.cameraRig.mode,
        tipo: r.path.kind, activo: r.active && g.paused && g.input.locked, menu: g.menu.isOpen,
        foto: !!g.photoMode?.active, grupo: r.overlay.group.parent === r.camera,
        avisos: window.__boletos.length, lluvia: g.weather.rainParticles?.visible,
        repetido: g.street.travel(r.trip.from, r.trip.to, { modo: 'pagar' }).motivo };
    });
    expect(dentro.time).toBeCloseTo(antes.time + travelMinutes(antes.a, antes.b) / 60, 4);
    expect(dentro).toMatchObject({ tipo, saldo: antes.saldo - PASAJE, activo: true, menu: false,
      camara: antes.camara, foto: false, grupo: true, avisos: cantidad, lluvia: false, repetido: 'viajando' });
    if (saltar === 'tecla') await page.keyboard.press('Escape');
    if (saltar === 'botón') await salto.click();
    if (saltar === 'completo') {
      await page.waitForFunction(() => window.__game.transitRide.time >= 3);
      expect(await page.evaluate(() => window.__game.clock.day * 24 + window.__game.clock.hour)).toBe(dentro.time);
    }
    await expect(vista).toBeHidden({ timeout: 18_000 });
    await expect(page.locator('#viaje-fundido')).toBeHidden();
    cantidad++;
    const despues = await page.evaluate(b => {
      const g = window.__game;
      return { libre: !g.paused && !g.input.locked && !g.transitRide.camera && !g.transitRide.overlay,
        saldo: g.stats.dinero, avisos: window.__boletos, salto: g.player.position.y,
        distancia: Math.hypot(g.player.position.x - b.x, g.player.position.z - b.z),
        chato: g.player.position.distanceTo(g.dog.position) };
    }, antes.b);
    expect(despues.avisos).toHaveLength(cantidad);
    expect(despues.avisos.at(-1)).toMatchObject({ from, to, modo: 'pagar' });
    expect(despues.saldo).toBe(dentro.saldo);
    expect(despues.libre).toBe(true);
    expect(despues.distancia).toBeLessThan(2.4);
    expect(despues.chato).toBeLessThan(8);
  }
  await page.keyboard.press('KeyM');
  await expect.poll(() => page.evaluate(() => window.__game.menu.isOpen)).toBe(true);
  expect(errores).toEqual([]);
});

test('saldo insuficiente y viaje instantáneo con movimiento reducido', async ({ page }) => {
  test.setTimeout(160_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await abrir(page);
  await page.evaluate(() => { window.__game.stats.dinero = 0; });
  await taquilla(page, 'metro26');
  await expect(page.getByRole('button', { name: /Pagar pasaje/ })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.evaluate(dinero => { window.__game.stats.dinero = dinero; }, PASAJE);
  await taquilla(page, 'metro26');
  await destino(page, 'Calle 72').click();
  await expect(page.locator('#viaje-abordo')).toBeHidden();
  expect(await page.evaluate(() => {
    const g = window.__game;
    return { saldo: g.stats.dinero, libre: !g.paused && !g.input.locked, avisos: window.__boletos.length };
  })).toEqual({ saldo: 0, libre: true, avisos: 1 });
});
