import { expect, test } from '@playwright/test';

test('el agua de las llantas se dibuja en Baja y Alta y queda oculta detrás de una superficie', async ({ page }) => {
  await page.route('**/muestra-estelas', route => route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
  await page.goto('/muestra-estelas');
  const samples = await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js');
    const { EstelasLlantas } = await import('/src/systems/EstelasLlantas.js');
    const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('canvas') });
    const width = 160, height = 96;
    const target = new THREE.WebGLRenderTarget(width, height);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, width / height, .1, 30);
    camera.position.set(0, 1.7, 8);
    camera.lookAt(0, .35, 0);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(18, 14), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    wall.position.z = 4;
    scene.add(wall);
    const spray = new EstelasLlantas(scene);
    const car = { group: new THREE.Group(), position: new THREE.Vector3(), length: 4.2, width: 1.8 };
    const traffic = { car, speed: 12 };
    const game = {
      player: { position: new THREE.Vector3() }, traffic: { vehicles: [traffic] },
      renderer: {}, weather: {}, world: { active: { getGroundTypeAt: () => 'road' } }
    };
    const pixels = new Uint8Array(width * height * 4);
    function visiblePixels(blocked) {
      wall.visible = blocked;
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) >= 3) count++;
      }
      return count;
    }
    function drive(quality, wetness) {
      spray.reset();
      game.renderer.effectiveQuality = quality;
      game.weather.wetness = wetness;
      car.position.x = -2.4;
      for (let i = 0; i < 32; i++) {
        car.position.x += traffic.speed / 60;
        spray.update(1 / 60, game);
      }
      return { exposed: visiblePixels(false), blocked: visiblePixels(true) };
    }
    try {
      return { dry: drive('baja', 0), low: drive('baja', 1), high: drive('alta', 1) };
    } finally {
      spray.dispose();
      wall.geometry.dispose();
      wall.material.dispose();
      target.dispose();
      renderer.dispose();
    }
  });
  expect(samples.dry.exposed).toBe(0);
  for (const wet of [samples.low, samples.high]) {
    expect(wet.exposed).toBeGreaterThan(30);
    expect(wet.blocked).toBe(0);
  }
});
