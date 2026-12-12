import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ShaderLib, Texture, TextureLoader, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRealisticCharacter } from '../src/character/RealisticCharacter.js';
import { ropaTaller, vestirTaller } from '../src/entities/uniformeTaller.js';
import { withVisualRandom } from '../src/world/bogota/VisualRandom.js';

const vecina = (edad, pelo, ropa, calzado) => ({
  fullChar: { animationProfile: {} }, lodChar: {}, andar: edad,
  look: { real: { sexo: 'mujer', edad, pelo, ropa, calzado } }
});

test('Luz elige primero una adulta y sólo aprovecha prendas de su misma talla con ambos niveles listos', () => {
  const joven = vecina('joven', 'cola', 'saco', 'botas');
  const mayor = vecina('mayor', 'melena', 'saco', 'tenis');
  const primera = vecina('adulto', 'largo', 'blusa', 'zapatos');
  const segunda = vecina('adulto', 'corto', 'saco', 'tenis');
  const pendiente = { ...vecina('adulto', 'cola', 'saco', 'botas'), lodChar: null };
  const hombre = { ...joven, look: { real: { sexo: 'hombre', edad: 'adulto' } } };
  assert.equal(ropaTaller([hombre, pendiente, { ...mayor, fullChar: null }]), null);
  assert.equal(ropaTaller([mayor, joven]).look.real.edad, 'joven');
  assert.equal(ropaTaller([mayor]).look.real.edad, 'mayor');
  const { look, andar } = ropaTaller([hombre, pendiente, joven, mayor, primera, segunda]);
  assert.equal(andar, primera.andar);
  assert.equal(look.nombre, 'Luz');
  assert.equal(look.real.edad, 'adulto');
  assert.equal(look.real.pelo, 'corto');
  assert.equal(look.real.ropa, 'saco');
  assert.equal(look.real.calzado, 'zapatos');
  assert.ok(!look.real.accesorios && !look.delantal);
  assert.equal(primera.look.real.tonos, undefined);
});

// Las mallas y animaciones son las del mapa. Las imágenes no requieren
// decodificación para comprobar huesos, ropa y materiales.
const publicDir = new URL('../public/', import.meta.url);
async function modelo(url) {
  const path = new URL(url.slice(1), publicDir);
  if (url.endsWith('.glb')) {
    const data = readFileSync(path);
    return this.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  }
  const gltf = JSON.parse(readFileSync(path));
  for (const b of gltf.buffers) {
    b.uri = 'data:application/octet-stream;base64,' + readFileSync(new URL(b.uri, path)).toString('base64');
  }
  for (const mesh of gltf.meshes) for (const part of mesh.primitives) delete part.material;
  return this.parseAsync(JSON.stringify(gltf), '');
}

test('el bordado sigue la prenda y la gorra sigue la cabeza sin alterar el catálogo, las manos ni el azar', async t => {
  const fetch = globalThis.fetch;
  globalThis.ProgressEvent ??= class {};
  t.mock.method(globalThis, 'fetch', (url, ...args) => url === '/models/personaje/catalogo.json'
    ? Promise.resolve(new Response(readFileSync(new URL(url.slice(1), publicDir)))) : fetch(url, ...args));
  const mallas = t.mock.method(GLTFLoader.prototype, 'loadAsync', modelo);
  const mapas = t.mock.method(TextureLoader.prototype, 'loadAsync', async () => new Texture());
  const cargas = () => mallas.mock.callCount() + mapas.mock.callCount();
  const lookBase = { real: { sexo: 'mujer', edad: 'adulto', pelo: 'cola', barba: 'ninguna', ropa: 'saco', calzado: 'botas' } };
  const fullChar = await createRealisticCharacter(lookBase);
  const lodChar = await createRealisticCharacter(lookBase, { lod: true });
  t.after(() => { fullChar.dispose(); lodChar.dispose(); });
  const antes = cargas();
  const azar = t.mock.method(Math, 'random', () => .65);
  const { look } = ropaTaller([{ look: lookBase, fullChar, lodChar }]);
  const gorras = [];
  for (const lod of [false, true]) {
    const cuerpo = await createRealisticCharacter(look, { lod, buildVisual: withVisualRandom });
    const { group } = cuerpo;
    const mano = group.getObjectByName('mixamorigRightHand');
    const palma = mano.getWorldPosition(new Vector3());
    const prendas = () => group.getObjectsByProperty('isMesh', true);
    const original = prendas();
    const claves = original.map(m => m.material.customProgramCacheKey());
    const sombras = original.map(m => m.castShadow);
    const quitar = vestirTaller(cuerpo);
    const gorra = group.getObjectByName('Gorra de Luz');
    assert.equal(prendas().length, original.length + 1);
    assert.ok(prendas().every(m => !m.castShadow));
    assert.equal(gorra.parent.name, 'mixamorigHead');
    assert.ok(gorra.geometry.index.count / 3 < 800 && !gorra.castShadow);
    for (const a of Object.values(gorra.geometry.attributes)) assert.ok(a.array.every(Number.isFinite));
    assert.deepEqual(mano.getWorldPosition(new Vector3()), palma);
    gorras.push(gorra);
    const acabados = new Set();
    for (const { material } of prendas()) {
      if (!material.customProgramCacheKey().includes('|taller:')) continue;
      const tipo = material.userData.streetSurface ?? 'gorra';
      acabados.add(tipo);
      const { vertexShader, fragmentShader } = material.isMeshLambertMaterial ? ShaderLib.lambert : ShaderLib.standard;
      const shader = { vertexShader, fragmentShader, uniforms: {} };
      material.onBeforeCompile(shader);
      assert.ok(shader.uniforms.uSunField);
      assert.match(shader.fragmentShader, /varying vec3 vSunFieldNormal;/);
      assert.match(shader.fragmentShader, /reflejoTaller/);
      if (tipo === 'fabric') {
        assert.ok(shader.uniforms.uStreetArm && shader.uniforms.uStreetRestMatrix);
        assert.match(shader.fragmentShader, /letrasLuz\(placa\)/);
        assert.match(shader.fragmentShader, /vStreetRest - vec3\(0\., uStreetArm\.y/);
        assert.ok(!shader.uniforms.uApronCanvas);
      } else assert.doesNotMatch(shader.fragmentShader, /letrasLuz/);
    }
    assert.deepEqual(acabados, new Set(['skin', 'eyes', 'fabric', 'gorra']));
    cuerpo.update(1 / 30, { conversationEye: new Vector3(.56, 1.55, 1.1) });
    const cabeza = gorra.parent.getWorldPosition(new Vector3());
    assert.ok(gorra.getWorldPosition(new Vector3()).distanceTo(cabeza) < .001);
    quitar();
    quitar();
    assert.equal(gorra.parent, null);
    assert.deepEqual(prendas().map(m => m.castShadow), sombras);
    assert.deepEqual(prendas().map(m => m.material.customProgramCacheKey()), claves);
    cuerpo.dispose();
  }
  assert.equal(gorras[0].geometry, gorras[1].geometry);
  assert.equal(gorras[0].material, gorras[1].material);
  assert.equal(fullChar.group.getObjectByName('Gorra de Luz'), undefined);
  assert.ok(fullChar.group.getObjectsByProperty('isMesh', true)
    .every(m => !m.material.customProgramCacheKey().includes('|taller:')));
  assert.equal(cargas(), antes);
  assert.equal(azar.mock.callCount(), 0);
});
