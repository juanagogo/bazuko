import { expect, test } from '@playwright/test';
import { BOTTOMS, FABRIC, LEATHER } from '../../src/character/creatorWardrobe.js';

test('probar estilos, cancelar y volver a editar conserva solo los cambios aceptados', async ({ page }) => {
  const tab = id => page.locator('#cr-tab-' + id).click();
  const option = id => page.locator('[data-clave="' + id + '"]');
  const saved = () => page.evaluate(() => window.__game.save.load()?.look);
  const preview = page.locator('#creator-canvas');
  await page.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem('bazuko.graphics_quality', 'baja');
  });
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#creator-modal')).toBeVisible({ timeout: 120_000 });
  await page.locator('#cr-name').fill('Camilo');
  await option('origen:migrante').click();
  await tab('cara');
  await option('ojos:0').focus();
  await page.keyboard.press('ArrowRight');
  await expect(option('ojos:1')).toBeFocused();
  await expect(option('ojos:1')).toHaveAttribute('aria-pressed', 'true');
  await option('barba:bigote').click();
  await tab('ropa');
  await option('calzado:zapatos').click();
  await option('calzado:3').click();
  await expect(option('patron:original')).toHaveAttribute('aria-pressed', 'true');
  await expect(preview).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
  await page.locator('#creator-done').click();
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click({ timeout: 120_000 });
  await expect.poll(() => page.evaluate(() => window.__game.paused)).toBe(false);
  const before = await saved();
  expect(before).toMatchObject({ nombre: 'Camilo', origen: 'migrante', ojos: 1,
    real: { calzado: 'zapatos', tonoCalzado: LEATHER.castaño, barba: 'bigote' } });
  expect(before.real.tonos).toBeUndefined();

  await page.keyboard.press('p');
  await tab('estilo');
  await option('estilo:La del parche').click();
  await tab('cara');
  await expect(page.getByRole('group', { name: 'Barba' })).toHaveCount(0);
  await expect(option('ojos:2')).toBeVisible();
  await page.locator('.cr-undo').click();
  await expect(option('barba:bigote')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#creator-random').click();
  // Comprobar el cierre antes de que Chromium retire el foco por su cuenta al dibujar otro cuadro.
  await page.evaluate(() => {
    const modal = document.querySelector('#creator-modal');
    modal.addEventListener('keydown', () => {
      window.focoEnCreadorAlCerrar = modal.contains(document.activeElement);
    }, { once: true });
  });
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.focoEnCreadorAlCerrar)).toBe(false);
  await expect(page.locator('#creator-modal')).toBeHidden();
  expect(await saved()).toEqual(before);
  expect(await page.evaluate(() => window.__game.look)).toEqual(before);

  await page.keyboard.press('p');
  await expect(page.locator('#creator-modal')).toBeVisible();
  await tab('ropa');
  await expect(option('calzado:3')).toHaveAttribute('aria-pressed', 'true');
  await option('patron:franela').click();
  await option('arriba:1').click();
  await option('abajo:4').click();
  await expect(preview).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
  await page.locator('#creator-done').click();
  await expect.poll(saved).toMatchObject({ nombre: 'Camilo', origen: 'migrante', ojos: 1, real: {
    calzado: 'zapatos', tonos: { patron: 'franela', arriba: FABRIC.azul, abajo: BOTTOMS.musgo, calzado: LEATHER.castaño }
  } });
});
