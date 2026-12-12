import { test, expect } from '@playwright/test';

test('en la pista el mismo frenazo se pasa en mojado y el golpe se borra al repetir', async ({ page }) => {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/sala.html?prueba=frenada');
  const panel = page.locator('#sala-panel');
  const piso = page.locator('#pista-piso');
  const mejor = page.locator('#pista-mejor');
  const paso = id => expect(page.locator('#pista')).toHaveAttribute('data-paso', id, { timeout: 45_000 });
  const foto = async nombre => {
    if (process.env.PISTA_SHOTS) await page.screenshot({ path: process.env.PISTA_SHOTS + '/' + nombre + '.png' });
  };
  await paso('salida');
  await expect(panel).toBeHidden();
  await expect(page.locator('#carjack-hud')).toHaveCount(0);
  await expect(piso).toHaveText('Pista seca');
  await expect(mejor).toHaveText('—');
  await page.waitForFunction(() => window.__sala.cameraRig.camera.position.z > 26);
  await foto('salida');
  await page.keyboard.press('y');

  async function frenar(metros, resultado, captura) {
    // Parar el reloj a la misma distancia de la raya para que la latencia al
    // enviar las teclas desde Playwright no cambie el resultado.
    await page.evaluate(m => {
      const s = window.__sala;
      const medir = () => {
        const car = s.carjack.car;
        if (car.position.z - car.length / 2 + 23 > m) return;
        s.paused = true;
        s.updaters.delete(medir);
      };
      s.updaters.add(medir);
    }, metros);
    await page.keyboard.down('w');
    await page.waitForFunction(() => window.__sala.paused, null, { timeout: 45000 });
    await paso('frenar');
    await page.keyboard.up('w');
    if (captura) await foto('aviso-' + captura);
    await page.keyboard.down('Space');
    await page.evaluate(() => { window.__sala.paused = false; });
    await paso(resultado);
    await page.keyboard.up('Space');
    if (captura) await foto(captura);
  }

  await frenar(6.15, 'acierto', 'acierto');
  const seco = await mejor.innerText();
  expect(seco).toMatch(/cm|m/);
  await page.keyboard.press('m');
  await paso('salida');
  await expect(piso).toHaveText('Pista mojada');
  await expect(mejor).toHaveText('—');
  await frenar(6.15, 'largo');
  await expect(mejor).toHaveText('—');
  await page.keyboard.press('n');
  await paso('salida');
  await page.locator('#sala-panel-toggle').click();
  await page.getByRole('button', { name: 'Noche' }).click();
  await page.getByRole('button', { name: 'Pausar' }).click();
  await expect(page.locator('#sala-pausa')).toBeVisible();
  await page.keyboard.down('w');
  await page.keyboard.press('c');
  await page.waitForFunction(() => window.__sala.cameraRig.camera.position.z < 26);
  await expect(page.locator('#pista-velocidad')).toHaveText('0');
  await page.keyboard.up('w');
  expect(await page.evaluate(() => window.__sala.carjack.car.vehicle.beam.visible)).toBe(true);
  await foto('panel');
  await page.keyboard.press('n');
  await page.waitForFunction(() => window.__sala.cameraRig.camera.position.z > 26);
  await page.keyboard.press('Escape');
  await expect(page.locator('#sala-pausa')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await page.locator('#sala-panel-toggle').click();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await foto('noche');
  await frenar(8.9, 'acierto', 'mojado');
  const mojado = await mejor.innerText();
  expect(mojado).toMatch(/cm|m/);
  await page.keyboard.press('m');
  await paso('salida');
  await expect(mejor).toHaveText(seco);
  await page.locator('#sala-panel-toggle').click();
  await page.getByRole('button', { name: 'Día' }).click();
  await page.locator('#sala-panel-toggle').click();
  await page.keyboard.down('w');
  await paso('choque');
  await page.keyboard.up('w');
  expect(await page.evaluate(() => window.__sala.carjack.car.danos.frente)).toBeGreaterThan(.3);
  await page.keyboard.press('c');
  await page.waitForFunction(() => window.__sala.cameraRig.camera.position.z < window.__sala.carjack.car.position.z);
  await foto('choque');
  await page.keyboard.down('s');
  await page.waitForFunction(() => window.__sala.carjack.car.position.z > -25);
  await page.keyboard.up('s');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => Math.abs(window.__sala.carjack.speed) < .1);
  await page.keyboard.up('Space');
  await foto('abolladura');
  await page.keyboard.press('n');
  await paso('salida');
  expect(await page.evaluate(() => {
    const { carjack, stats, steal } = window.__sala;
    return [!!carjack.car.danos, stats.salud, steal.buscado];
  })).toEqual([false, 100, 0]);
  await page.keyboard.press('m');
  await expect(piso).toHaveText('Pista mojada');
  await expect(mejor).toHaveText(mojado);
  expect(await page.evaluate(() => window.__sala.audio.loadErrors.size)).toBe(0);
  await expect(page.locator('#sala-error')).toBeHidden();
  expect(errores).toEqual([]);
});
