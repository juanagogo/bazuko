import { test, expect } from '@playwright/test';

test('la GPU conserva el cielo de día y de noche en cada cara y rugosidad', async ({ page }) => {
  await page.goto('/sala.html?prueba=carros');
  await page.waitForFunction(() => window.__sala?.scene.environment);
  const result = await page.evaluate(() => {
    const { renderer, scene } = window.__sala;
    const mix = renderer.environmentMix;
    const gpu = renderer.instance;
    const gl = gpu.getContext();
    const previous = gpu.getRenderTarget();
    const previousFace = gpu.getActiveCubeFace();
    const previousLevel = gpu.getActiveMipmapLevel();
    const texture = scene.environment;

    // Leer el framebuffer real detecta tanto un cubo negro como niveles sin dibujar.
    function sample(amount) {
      mix.update(amount);
      const values = [];
      for (let level = 0; level < texture.mipmaps.length; level++) {
        const center = Math.floor(texture.mipmaps[level].width / 2);
        for (let face = 0; face < 6; face++) {
          gpu.setRenderTarget(mix.target, face, level);
          const color = new Float32Array(4);
          gl.readPixels(center, center, 1, 1, gl.RGBA, gl.FLOAT, color);
          values.push(color[0], color[1], color[2]);
        }
      }
      gpu.setRenderTarget(previous, previousFace, previousLevel);
      return values;
    }

    try {
      return {
        cube: texture.isCubeTexture && texture.isPMREMTexture,
        levels: texture.mipmaps.length,
        day: sample(1), night: sample(0), dusk: sample(0.5), error: gl.getError()
      };
    } finally {
      gpu.setRenderTarget(previous, previousFace, previousLevel);
    }
  });

  expect(result.cube).toBe(true);
  expect(result.levels).toBeGreaterThan(1);
  expect(result.error).toBe(0);
  for (let level = 0; level < result.levels; level++) {
    const start = level * 18;
    const day = result.day.slice(start, start + 18);
    const night = result.night.slice(start, start + 18);
    expect(Math.max(...night), `noche, nivel ${level}`).toBeGreaterThan(0);
    expect(Math.max(...day.map((v, i) => Math.abs(v - night[i]))), `ciclo, nivel ${level}`).toBeGreaterThan(0.01);
    for (let i = 0; i < 18; i++) {
      const expected = (day[i] + night[i]) / 2;
      expect(Math.abs(result.dusk[start + i] - expected)).toBeLessThan(0.002 * Math.max(1, expected));
    }
  }
});
