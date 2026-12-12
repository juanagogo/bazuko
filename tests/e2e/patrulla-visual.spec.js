import { expect, test } from '@playwright/test';

test('la sala muestra la patrulla, ambos lados del uniforme y la iluminación nocturna', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /Shader Error|WebGLProgram/.test(message.text())) errors.push(message.text());
  });
  await page.goto('/sala.html?prueba=patrulla');
  const cameraX = () => page.evaluate(() => window.__sala.cameraRig.camera.matrixWorld.elements[8]);
  const front = page.getByRole('button', { name: 'Uniforme de frente' });
  await expect(front).toBeVisible({ timeout: 120000 });
  const wheelbase = await page.evaluate(() => {
    const scene = window.__sala.scene;
    return scene.getObjectByName('Eje delantero dirigible').position.x - scene.getObjectByName('Eje trasero').position.x;
  });
  expect(wheelbase).toBeCloseTo(2.745, 2);
  await page.getByRole('button', { name: 'Frente de la patrulla' }).click();
  await expect.poll(cameraX).toBeGreaterThan(.7);
  await page.getByRole('button', { name: 'Perfil de la patrulla' }).click();
  await expect.poll(cameraX).toBeCloseTo(0, 2);
  const door = page.getByRole('button', { name: 'Abrir o cerrar puerta' });
  const doorAngle = () => page.evaluate(() => window.__sala.scene.getObjectByName('Puerta del conductor').rotation.y);
  await door.click();
  await expect.poll(doorAngle).toBeLessThan(-.8);
  await door.click();
  await expect.poll(() => page.evaluate(() => window.__sala.scene.getObjectByName('Puerta del conductor').visible)).toBe(false);
  await page.getByRole('button', { name: 'Portón trasero' }).click();
  await expect.poll(cameraX).toBeLessThan(-.65);
  await front.click();
  await expect.poll(cameraX).toBeGreaterThan(.9);
  await page.getByRole('button', { name: 'Uniforme de espalda' }).click();
  await expect.poll(cameraX).toBeLessThan(-.9);
  await page.getByRole('button', { name: 'Noche' }).click();
  await expect.poll(() => page.evaluate(() => window.__sala.hour)).toBe(22);
  await page.getByRole('button', { name: 'Conjunto' }).click();
  await expect.poll(cameraX).toBeGreaterThan(.4);
  await expect.poll(cameraX).toBeLessThan(.85);
  expect(errors).toEqual([]);
});
