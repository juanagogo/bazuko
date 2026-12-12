import { expect, test } from '@playwright/test';

test('el reflejo lee cada frente en su sitio, pierde detalle en mugre y desaparece al dejar la cuadra', async ({ page }) => {
  await page.route('**/muestras-dona-ines', route => route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
  await page.goto('/muestras-dona-ines');
  const values = await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js');
    const { D69_ELEVATIONS: front } = await import('/src/world/bogota/D69Store.js');
    const { installD69Projection, followD69Reflections, setD69ReflectionQuality } = await import('/src/world/bogota/D69Reflections.js');
    const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('canvas') });
    const scene = new THREE.Scene(), camera = new THREE.Camera();
    const w = 96, h = 64, target = new THREE.WebGLRenderTarget(w, h);
    renderer.setRenderTarget(target);
    const u = {
      eye: { value: new THREE.Vector3() }, center: { value: new THREE.Vector3() },
      right: { value: new THREE.Vector3() }, rough: { value: 0 },
    };
    const shader = { uniforms: u, fragmentShader: `
      varying vec2 span;
      uniform vec3 eye, center, right;
      uniform float rough;
      void main() {
        vec3 aim = center + right * span.x + vec3( 0., 1.36 * span.y, 0. );
        gl_FragColor = d69Reflection( eye, normalize( aim - eye ), rough );
      }` };
    installD69Projection(shader);
    const material = followD69Reflections(new THREE.ShaderMaterial({
      ...shader, vertexShader: 'varying vec2 span; void main(){ span = position.xy; gl_Position = vec4( position.xy, 0., 1. ); }',
    }));
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    scene.add(quad);
    const pixels = new Uint8Array(w * h * 4);
    function sample(side, distance, day, roughness, wall = false) {
      const east = side === 'east', face = front[side];
      u.center.value.set(east ? face.x : 48, wall ? 3.43 : 1.65, east ? 166.9 : face.z);
      u.eye.value.copy(u.center.value);
      if (east) u.eye.value.x += distance; else u.eye.value.z -= distance;
      u.right.value.set(east ? 0 : 1.48, 0, east ? 1.48 : 0);
      u.rough.value = roughness;
      scene.userData.environmentDay = day;
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
      let light = 0, alpha = 0, detail = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        light += pixels[i] + pixels[i + 1] + pixels[i + 2];
        alpha += pixels[i + 3];
        if ((i / 4) % w) for (let c = 0; c < 3; c++) detail += Math.abs(pixels[i + c] - pixels[i - 4 + c]);
      }
      return { light, alpha: alpha / (w * h * 255), detail };
    }
    const low = sample('east', 7, 0, .08);
    setD69ReflectionQuality(scene, 'alta');
    for (let i = 0; i < 150 && !u.uD69Elevations.value; i++) {
      material.onBeforeRender(renderer, scene);
      if (!u.uD69Elevations.value) await new Promise(resolve => setTimeout(resolve, 20));
    }
    const result = {
      low, east: sample('east', 7, 0, .08), rough: sample('east', 7, 0, .85),
      north: sample('north', 7, 0, .08), behindEast: sample('east', -7, 0, .08),
      behindNorth: sample('north', -7, 0, .08), leaving: sample('east', 16, 0, .08),
      gone: sample('east', 24, 0, .08), wallDay: sample('north', 7, 1, .1, true),
      wallNight: sample('north', 7, 0, .1, true),
    };
    renderer.dispose();
    return result;
  });
  expect(values.low.alpha).toBe(0);
  expect(values.east.alpha).toBeGreaterThan(.95);
  expect(values.north.alpha).toBeGreaterThan(.95);
  expect(values.north.light).not.toBe(values.east.light);
  expect(values.behindEast.alpha).toBe(0);
  expect(values.behindNorth.alpha).toBe(0);
  expect(values.leaving.alpha).toBeGreaterThan(.02);
  expect(values.leaving.alpha).toBeLessThan(.6);
  expect(values.gone.alpha).toBe(0);
  expect(values.rough.detail).toBeLessThan(values.east.detail * .5);
  expect(values.wallDay.light).toBeGreaterThan(values.wallNight.light * 1.3);
});
