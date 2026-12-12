import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Raycaster, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Cambuche } from '../src/entities/Cambuche.js';
import { modeloDelCambuche } from './helpers/modelo-cambuche.js';

const armado = { base: true, techo: true, paredes: true, cama: true };

function preparar(t) {
  const casa = new Cambuche(new Scene(), new Vector3(112.98, .06, 94.64));
  t.after(() => { if (!casa._disposed) casa.dispose(); });
  const mundo = (x, z, y = 0) => casa.group.localToWorld(new Vector3(x, y, z));
  const libre = (x, z, y) => {
    const p = mundo(x, z, y);
    return casa.espacioLibre(p.x, p.y, p.z);
  };
  return { casa, mundo, libre };
}

test('ni el patio ni las demás mejoras hacen que se agache sin techo', t => {
  const { casa, libre } = preparar(t);
  assert.equal(libre(0, 0), Infinity);
  casa.setBuilt({ ...armado, techo: false, vela: true, fogon: true });
  assert.equal(libre(0, 0), Infinity);
  assert.equal(libre(-.5, -.2), Infinity);
  casa.setBuilt(armado);
  assert.equal(libre(.3, 1.82), Infinity); // asiento
  assert.equal(libre(.6, -2.16), Infinity); // ropa tendida
  assert.equal(libre(0, 1.5), Infinity);
  assert.equal(libre(0, 0, 2.5), Infinity);
  assert.ok(libre(0, .9) < libre(0, 0) && libre(0, 0) < libre(0, -.8));
  casa.setBuilt({ base: true });
  assert.equal(libre(0, 0), Infinity);
  casa.setBuilt(armado);
  casa.dispose();
  assert.equal(libre(0, 0), Infinity);
});

test('el perfil se calcula cerca una vez, admite giros y desniveles sin gastar azar', t => {
  const { casa, libre } = preparar(t);
  casa.setBuilt({ base: true, techo: true });
  const visita = t.mock.method(casa.pieces.techo, 'traverse');
  const azar = t.mock.method(Math, 'random');
  for (let i = 0; i < 50; i++) assert.equal(libre(5 + i, 0), Infinity);
  assert.equal(visita.mock.callCount(), 0);
  const centro = libre(0, 0), fondo = libre(.31, -.63);
  assert.ok(centro > 1.63 && centro < 1.72, 'la cubierta deja margen sobre el lado del colchón');
  assert.ok(Math.abs(libre(0, 0, .12) - centro + .12) < 1e-6);
  assert.ok(Math.abs(libre(0, 0, -.06) - centro - .06) < 1e-6);
  casa.setBuilt(armado);
  casa.position.set(-7, .43, 15);
  casa.group.rotation.y = -1.37;
  assert.ok(Math.abs(libre(.31, -.63) - fondo) < .005);
  assert.equal(casa.espacioLibre(112.98, .06, 94.64), Infinity);
  for (let i = 0; i < 100; i++) libre(i * .01, .1);
  assert.equal(visita.mock.callCount(), 1);
  assert.equal(azar.mock.callCount(), 0);
});

test('de la entrada al colchón queda margen bajo la cara interior, con lona o con el GLB de la partida', async t => {
  const { casa, mundo, libre } = preparar(t);
  t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
  casa.setBuilt(armado);
  const provisional = libre(.56, .48);
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  // Trayecto local para una persona de radio 40 cm. El ancho de la cabeza se
  // comprueba aparte con rayos a 20 cm de la vertical de los pies.
  for (const completo of [false, true]) {
    if (completo) await casa.preloadModel();
    casa.group.updateWorldMatrix(true, true);
    const techo = completo ? casa.model : casa.pieces.techo;
    for (const [x, z] of [[.60, .72], [.56, .48], [.48, .20], [.30, 0], [0, 0], [-.2, -.48]]) {
      const limite = libre(x, z);
      assert.ok(limite >= 1.20 && limite < (completo ? 1.64 : 1.81), `${x}, ${z} bajo ${completo ? 'la casa' : 'la lona'}: ${limite}`);
      let bajo = Infinity;
      for (let i = 0; i < 12; i++) {
        const angulo = i * Math.PI / 6;
        ray.ray.origin.copy(mundo(x + .2 * Math.cos(angulo), z + .2 * Math.sin(angulo), 4));
        for (const hit of ray.intersectObject(techo)) {
          const y = hit.point.y - casa.position.y;
          if (y > 1.1) bajo = Math.min(bajo, y);
        }
      }
      assert.ok(Number.isFinite(bajo) && limite + .065 <= bajo, `${x}, ${z}: ${limite} bajo ${bajo}`);
    }
  }
  assert.ok(libre(.56, .48) < provisional - .18, 'se sustituye el perfil al cargar el modelo');
  assert.equal(libre(.69, 1), Infinity, 'la cortina deja pasar');
  assert.equal(libre(.3, 1.82), Infinity);
  assert.equal(libre(1.25, -1.82), Infinity);
  // La cabeza no cabe bajo la tabla del nombre ni dentro del muro. Son
  // obstáculos del borde, ajenos al corredor. La pose tiene un límite físico.
  assert.equal(libre(-1, 1.60), 1.20);
  assert.equal(libre(0, .65), 1.20);
  casa.setBuilt({ base: true, techo: true });
  assert.equal(libre(.56, .48), provisional);
});
