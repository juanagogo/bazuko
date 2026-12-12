import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Cambuche } from '../src/entities/Cambuche.js';
import { actualizarCortina, MaquetaConCortina } from '../src/entities/cambuche/cortina.js';
import { crearGalibo } from '../src/entities/cambuche/galibo.js';
import { cloneFinishedShelter } from '../src/ui/ShelterPreview.js';
import { CHARACTER_SCALE } from '../src/utils/constants.js';
import { buildRainCover } from '../src/world/RainCover.js';
import { modeloDelCambuche } from './helpers/modelo-cambuche.js';

const armado = { base: true, paredes: true, techo: true, cama: true };

async function preparar(t, completo = false) {
  const casa = new Cambuche(new Scene(), new Vector3(112.98, .06, 94.64));
  t.after(() => casa.dispose());
  casa.group.rotation.y = -1.37;
  casa.setBuilt(armado);
  if (completo) {
    t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
    await casa.preloadModel();
  }
  const malla = (completo ? casa.encima : casa.pieces.paredes).children[0];
  const escala = completo ? 1 : CHARACTER_SCALE, z = completo ? .74 : .82 * escala;
  const jugador = {
    position: new Vector3(), root: { rotation: { y: casa.group.rotation.y + Math.PI } },
    modelKind: 'realista', movement: { espacioLibre: 1.32 }, game: { cameraRig: { reducedMotion: false } }
  };
  const ubicar = (x, dz) => casa.group.localToWorld(jugador.position.set(x, 0, z + dz));
  return { casa, malla, escala, jugador, ubicar };
}

for (const completo of [false, true]) {
  test((completo ? 'GLB' : 'maqueta') + ' · la cobija cede en ambos sentidos, se balancea y vuelve al reposo', async t => {
    const { casa, malla, escala, jugador, ubicar } = await preparar(t, completo);
    const g = malla.geometry, { position, normal, color } = g.attributes;
    const reposo = position.array.slice(), iniciales = normal.array.slice(), tonos = color.array.slice();
    const otras = [g.index, g.attributes.uv, malla.material];
    const estructura = completo ? casa.model : casa.pieces.techo;
    const techo = completo ? casa.encima : estructura;
    const galibo = () => crearGalibo(casa.group, estructura, completo ? casa.encima : null);
    const perfil = galibo(), lluvia = buildRainCover(techo);
    const paso = n => { for (let i = 0; i < n; i++) casa.update(1 / 60, jugador); };
    for (const sentido of [-1, 1]) {
      jugador.root.rotation.y = casa.group.rotation.y + (sentido < 0 ? Math.PI : 0);
      ubicar(.60, -.12 * sentido);
      paso(20);
      assert.equal(position.updateRanges.length, 1);
      const [{ start, count }] = position.updateRanges, fin = start + count;
      assert.equal(count, 10 * 14 * 6 * 3);
      assert.deepEqual(normal.updateRanges, position.updateRanges);
      assert.deepEqual(position.array.subarray(0, start), reposo.subarray(0, start));
      assert.deepEqual(position.array.subarray(fin), reposo.subarray(fin));
      assert.deepEqual(normal.array.subarray(0, start), iniciales.subarray(0, start));
      assert.deepEqual(normal.array.subarray(fin), iniciales.subarray(fin));
      assert.deepEqual(color.array, tonos);
      assert.equal(g.index, otras[0]);
      assert.equal(g.attributes.uv, otras[1]);
      assert.equal(malla.material, otras[2]);
      assert.ok(malla.castShadow && malla.receiveShadow);
      const extremo = () => position.array[fin - 1] - reposo[fin - 1];
      assert.ok(sentido * extremo() > .18, 'el ruedo acompaña a quien entra o sale');
      const v = new Vector3();
      for (let i = start; i < fin; i += 3) {
        v.fromArray(position.array, i);
        assert.ok(g.boundingBox.containsPoint(v) && g.boundingSphere.containsPoint(v));
        assert.ok(v.x * escala < .37, 'libra la cabeza y el torso');
        if (completo && v.y > .48 && v.y < .95) {
          assert.ok(v.x > .11 && v.x < .235, 'entre el cartón del GLB y la manga del personaje');
        }
        assert.ok(Math.abs(v.fromArray(normal.array, i).length() - 1) < 1e-6);
      }
      const version = position.version;
      ubicar(.6, 1.7 * sentido);
      casa.update(0, jugador);
      assert.equal(position.version, version, 'la pausa no modifica el paño');
      cloneFinishedShelter(casa);
      assert.equal(position.version, version);
      assert.deepEqual(galibo(), perfil);
      const actual = buildRainCover(techo);
      assert.deepEqual(actual.texture.image.data, lluvia.texture.image.data);
      actual.dispose();
      paso(24);
      assert.ok(sentido * extremo() < -.02, 'pasa una vez por la vertical de vuelta');
      paso(120);
      assert.deepEqual(position.array, reposo);
      assert.deepEqual(normal.array, iniciales);
      const quieta = position.version;
      paso(30);
      assert.equal(position.version, quieta, 'en reposo no hay envíos a la GPU');
    }
    lluvia.dispose();
  });
}

test('el agache anticipa el roce. El movimiento reducido evita el vaivén y no se consume azar', async t => {
  const { casa, malla, jugador, ubicar } = await preparar(t);
  const { position } = malla.geometry.attributes, reposo = position.array.slice();
  const azar = t.mock.method(Math, 'random');
  const soporte = new MaquetaConCortina(1);
  soporte.amarre([0, 1, 0], [1, 1, 0], .007);
  soporte.partes[0].dispose();
  assert.equal(Math.random, azar);
  const paso = () => actualizarCortina(casa, 1 / 60, jugador, true);
  for (const x of [-.3, 1.52]) { ubicar(x, 0); paso(); }
  ubicar(.6, .52);
  jugador.movement.espacioLibre = Infinity;
  paso();
  jugador.movement.espacioLibre = 1.34;
  jugador.atWheel = true;
  paso();
  assert.equal(position.version, 0);
  jugador.atWheel = false;
  paso();
  assert.equal(position.version, 1, 'el cuello llega antes que los pies');
  for (let i = 0; i < 90; i++) paso();
  assert.equal(position.version, 1);
  ubicar(.6, -1.3);
  paso();
  assert.deepEqual(position.array, reposo);
  assert.equal(azar.mock.callCount(), 0);
});

test('un cambio de piezas no deja el paño abierto al volver a construir', async t => {
  const { casa, malla, jugador, ubicar } = await preparar(t, true);
  const provisional = casa.pieces.paredes.children[0].geometry.attributes.position;
  const completo = malla.geometry.attributes.position;
  const original = completo.array.slice();
  ubicar(.6, .1);
  casa.update(.1, jugador);
  assert.equal(provisional.version, 0);
  assert.notDeepEqual(completo.array, original);
  casa.setBuilt({ ...armado, cama: false });
  casa.update(.1, jugador);
  assert.deepEqual(completo.array, original);
  assert.equal(provisional.version, 1);
});

test('el vuelo de la tela no depende de la frecuencia de dibujo', async t => {
  const { casa, malla, jugador, ubicar } = await preparar(t);
  const { position } = malla.geometry.attributes;
  const vuelo = fps => {
    actualizarCortina(casa, 1 / fps, null, true);
    ubicar(.61, .09);
    for (let i = 0; i < fps / 4; i++) actualizarCortina(casa, 1 / fps, jugador);
    for (let i = 0; i < fps / 4; i++) actualizarCortina(casa, 1 / fps, null);
    return position.array.slice();
  };
  assert.deepEqual(vuelo(24), vuelo(144));
});
