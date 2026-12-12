// El mapa de entorno alumbra todo material PBR: cambiarlo de golpe hacía saltar el brillo del piso.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { EnvironmentMix } from '../src/core/Renderer.js';
import { SceneManager } from '../src/core/Scene.js';

const sizes = [256, 128, 64, 32, 16, 8];
// PMREMGenerator r187 guarda la irradiancia difusa en 8×8. Sus mipmaps incluyen el nivel base.
const baked = () => {
  const target = new THREE.WebGLCubeRenderTarget(sizes[0], {
    type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace,
    minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: false, depthBuffer: false
  });
  target.texture.mipmaps = sizes.map(size => ({ width: size, height: size }));
  target.texture.isPMREMTexture = true;
  return target;
};
const fakeGl = () => ({
  drawn: [], target: 'el de antes', face: 4, level: 2,
  getRenderTarget() { return this.target; },
  getActiveCubeFace() { return this.face; },
  getActiveMipmapLevel() { return this.level; },
  setRenderTarget(target, face, level) { Object.assign(this, { target, face, level }); },
  render(box, camera) {
    const direction = camera.getWorldDirection(new THREE.Vector3()).toArray().map(n => Math.round(n) || 0);
    this.drawn.push({ target: this.target, face: this.face, level: this.level, direction,
      viewport: this.target.viewport.toArray(), sourceLod: box.material.uniforms.sourceLod.value });
  }
});

test('las seis caras de cada rugosidad se mezclan en un cubo PMREM que los materiales pueden reutilizar', () => {
  const gl = fakeGl(), day = baked(), night = baked(), mix = new EnvironmentMix(gl, day, night), texture = mix.texture;
  assert.ok(mix.target.isWebGLCubeRenderTarget && texture.isCubeTexture && texture.isPMREMTexture);
  assert.equal(texture.mapping, THREE.CubeReflectionMapping);
  assert.equal(texture.type, THREE.HalfFloatType);
  assert.equal(texture.colorSpace, THREE.LinearSRGBColorSpace);
  assert.equal(texture.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(texture.generateMipmaps, false, 'una reducción automática borraría el filtrado de rugosidad');
  assert.deepEqual(texture.mipmaps, day.texture.mipmaps);
  assert.deepEqual([mix.target.width, mix.target.height], [256, 256]);
  assert.equal(mix.target.depthBuffer, false);
  const directions = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  mix.update(.3);
  assert.deepEqual(gl.drawn, sizes.flatMap((size, level) => directions.map((direction, face) => ({
    target: mix.target, face, level, direction, viewport: [0, 0, size, size], sourceLod: level
  }))));
  assert.deepEqual(mix.target.viewport.toArray(), [0, 0, 256, 256]);
  mix.update(1); mix.update(0);
  assert.equal(mix.texture, texture, 'al no cambiar de textura ningún material busca programa');
});

test('solo dibuja cuando el cambio se notaría, llega a los extremos y devuelve el destino', () => {
  const gl = fakeGl(), mix = new EnvironmentMix(gl, baked(), baked());
  assert.equal(mix.update(1), true, 'la primera vez siempre: compila al cargar y no en el primer atardecer');
  assert.equal(mix.update(1), false);
  assert.equal(mix.update(.9995), false, 'este paso no se ve en el piso');
  assert.equal(mix.amount, 1);
  assert.equal(mix.update(.9), true);
  assert.ok(Math.abs(mix.material.uniforms.dayAmount.value - .9) < 1e-9);
  assert.equal(mix.update(.0005), true);
  assert.equal(mix.update(0), true, 'el extremo se alcanza aunque el último paso sea mínimo');
  assert.equal(mix.update(.0005), false);
  assert.equal(mix.update(1), true);
  assert.equal(gl.drawn.length, 5 * 6 * sizes.length);
  assert.deepEqual([gl.target, gl.face, gl.level], ['el de antes', 4, 2]);
});

test('si una cara falla, devuelve el destino y repinta toda la mezcla aunque se recupere la hora anterior', t => {
  const gl = fakeGl(), mix = new EnvironmentMix(gl, baked(), baked());
  mix.update(.2);
  const render = gl.render;
  const fallo = t.mock.method(gl, 'render', function (box, camera) {
    if (this.face === 3 && this.level === 1) throw new Error('dibujo interrumpido');
    render.call(this, box, camera);
  });
  assert.throws(() => mix.update(.8), /dibujo interrumpido/);
  assert.deepEqual([gl.target, gl.face, gl.level], ['el de antes', 4, 2]);
  assert.deepEqual(mix.target.viewport.toArray(), [0, 0, 256, 256]);
  fallo.mock.restore();
  gl.drawn.length = 0;
  assert.equal(mix.update(.2), true);
  assert.equal(gl.drawn.length, 6 * sizes.length);
});

test('cambiar los mapas libera sus destinos y conservar la textura permite restaurarla con la misma hora', () => {
  const gl = fakeGl(), day = baked(), night = baked(), nextDay = baked(), nextNight = baked();
  const mix = new EnvironmentMix(gl, day, night), texture = mix.texture, released = [];
  for (const resource of [day, night, nextDay, nextNight, mix.target, mix.box.geometry, mix.material]) {
    resource.addEventListener('dispose', () => released.push(resource));
  }
  mix.update(.5);
  mix.setMaps(nextDay, nextNight);
  assert.deepEqual(released, [day, night]);
  assert.equal(mix.material.uniforms.dayMap.value, nextDay.texture);
  assert.equal(mix.material.uniforms.nightMap.value, nextNight.texture);
  assert.equal(mix.update(.5), true);
  assert.equal(mix.texture, texture);
  mix.dispose();
  assert.deepEqual(released, [day, night, nextDay, nextNight, mix.target, mix.box.geometry, mix.material]);
});

test('el atardecer y el amanecer funden el entorno sin saltos y sin tocar scene.environment', () => {
  const manager = new SceneManager(), marker = new THREE.Texture();
  manager.scene.environment = marker;
  for (const [from, to, falling] of [[17, 19, true], [5.5, 7, false]]) {
    let previous = null, biggest = 0, low = 1, high = 0;
    for (let hour = from; hour <= to; hour += 1 / 150) { // cada 1 s real, 24 horas en una real
      manager.setTimeOfDay(hour);
      const amount = manager.scene.userData.environmentDay;
      assert.ok(amount >= 0 && amount <= 1);
      if (previous !== null) {
        biggest = Math.max(biggest, Math.abs(amount - previous));
        assert.ok(falling ? amount <= previous + 1e-9 : amount >= previous - 1e-9, `${hour}: no oscila`);
      }
      previous = amount; low = Math.min(low, amount); high = Math.max(high, amount);
    }
    assert.deepEqual([low, high], [0, 1], 'recorre todo el fundido');
    assert.ok(biggest < .05, `de un segundo al siguiente cambia ${biggest}`);
    assert.equal(manager.scene.environment, marker);
  }
});
