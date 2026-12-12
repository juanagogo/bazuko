import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Raycaster, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Cambuche } from '../src/entities/Cambuche.js';
import { apoyoCambuche } from '../src/entities/cambuche/apoyo.js';
import { modeloDelCambuche } from './helpers/modelo-cambuche.js';

const armado = { base: true, techo: true, paredes: true, cama: true };
function sitio(t) {
  const c = new Cambuche(new Scene(), new Vector3(112.98, .06, 94.64));
  const mundo = (x, z, y = 0) => c.group.localToWorld(new Vector3(x, y, z));
  function apoyo(x, z, superficie = c.position.y) {
    const p = mundo(x, z);
    return apoyoCambuche(c, p.x, p.z, superficie);
  }
  function bota(x, z) {
    const p = mundo(x, z);
    return apoyo(x, z).apoyoCambuche(p.x, p.z) - c.position.y;
  }
  t.after(() => { if (!c._disposed) c.dispose(); });
  return { c, mundo, apoyo, bota };
}

test('el terreno del distrito se conserva lejos, sin base y en otras capas', t => {
  const { c, apoyo } = sitio(t);
  const piso = Object.freeze({ layer: 'ground', height: .06, ceilingY: 3 });
  assert.equal(apoyo(0, 0, piso), piso);
  c.setBuilt(armado);
  const visita = t.mock.method(c.pieces.base, 'traverseVisible');
  const puente = { height: 8, layer: 'viaduct' };
  assert.equal(apoyo(0, 0, puente), puente);
  assert.equal(apoyo(0, 4, piso), piso);
  assert.equal(visita.mock.callCount(), 0);
  const cerca = apoyo(.56, .48, piso);
  assert.ok(cerca.height > piso.height);
  assert.equal(cerca.ceilingY, piso.ceilingY);
  assert.equal(cerca.layer, 'ground');
  assert.equal(apoyo(.56, .48, .65).height, .65, 'una baldosa más alta sigue dando apoyo');
  c.dispose();
  assert.equal(apoyo(0, 0, piso), piso);
});

test('la bota sigue las tres hojas de cartón, incluso al girar y volver a plantar el cambuche', t => {
  const { c, mundo, apoyo, bota } = sitio(t);
  c.setBuilt({ base: true });
  const visita = t.mock.method(c.pieces.base, 'traverseVisible');
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  const muestra = apoyo(.3, -.6).apoyoCambuche;
  for (const yaw of [c.group.rotation.y, -.84]) {
    c.group.rotation.y = yaw;
    c.position.set(-6, .44, 19);
    c.group.updateWorldMatrix(true, true);
    for (const x of [-1.1, -.19, .72]) for (const z of [-.8, 0, .28, .92]) {
      ray.ray.origin.copy(mundo(x, z, 1));
      const [hit] = ray.intersectObject(c.pieces.base);
      assert.ok(Math.abs(bota(x, z) - (1 - hit.distance)) < .002);
      assert.equal(apoyo(x, z).apoyoCambuche, muestra);
    }
  }
  assert.equal(visita.mock.callCount(), 1);
  assert.equal(bota(.48, 1.75), 0, 'fuera del cartón se pisa la calle');
});

test('las botas sienten el borde de la cama y el cuerpo sube gradualmente', t => {
  const { c, apoyo, bota } = sitio(t);
  c.setBuilt({ base: true, techo: true });
  assert.ok(bota(-.4, -.6) < .1);
  c.setBuilt(armado);
  assert.ok(Math.abs(bota(-.4, -.6) - .362) < .004);
  let anterior = apoyo(.3, -.6).height;
  for (let i = 1; i <= 30; i++) {
    const y = apoyo(.3 - i * .02, -.6).height;
    assert.ok(Math.abs(y - anterior) < .04);
    anterior = y;
  }
  assert.ok(anterior > c.position.y + .35);
  c.setBuilt({ base: true });
  assert.ok(bota(-.4, -.6) < .1);
});

test('el GLB sustituye la cama provisional. El forro manda sobre las arrugas y la almohada cede', async t => {
  const { c, mundo, apoyo, bota } = sitio(t);
  c.setBuilt(armado);
  const antes = apoyo(.3, 0);
  t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
  await c.preloadModel();
  const ahora = apoyo(.3, 0);
  assert.notEqual(ahora.apoyoCambuche, antes.apoyoCambuche);
  assert.ok(ahora.height > antes.height + .20);
  for (const [x, z] of [[.3, 0], [0, 0], [-.2, -.48], [-.88, -.48]]) {
    assert.ok(Math.abs(bota(x, z) - .315) < .012);
  }
  const interior = c.encima.children.find(o => o.geometry?.userData.apoyoCambuche);
  const rayo = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  for (const [x, z] of [[.60, .72], [.56, .48], [.48, .2]]) {
    rayo.ray.origin.copy(mundo(x, z, .6));
    const [carton] = rayo.intersectObject(interior);
    assert.ok(Math.abs(bota(x, z) - (.6 - carton.distance)) < .004);
  }
  assert.ok(bota(-.75, .32) < .1, 'la repisa no es un escalón');
});
