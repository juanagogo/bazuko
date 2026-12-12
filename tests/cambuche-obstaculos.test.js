import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Raycaster, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Cambuche } from '../src/entities/Cambuche.js';
import { enlazarObstaculos } from '../src/entities/cambuche/obstaculos.js';
import { RINCON } from '../src/data/cambuche.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { pedestrianContact } from '../src/systems/pedestrianContact.js';
import { cloneFinishedShelter } from '../src/ui/ShelterPreview.js';
import { PLAYER_RADIUS } from '../src/utils/constants.js';
import { modeloDelCambuche } from './helpers/modelo-cambuche.js';

const TERMINADO = { base: true, paredes: true, techo: true, cama: true, fogon: true, vela: true };

function sitio(t, piezas) {
  const c = new Cambuche(new Scene(), new Vector3(112.98, .06, 94.64));
  const sistema = new CollisionSystem();
  c.bindCollisions(sistema);
  c.setBuilt(piezas);
  t.after(() => { if (!c._disposed) c.dispose(); });
  const punto = (x, z, y = 0) => c.group.localToWorld(new Vector3(x, y, z));
  const local = p => c.group.worldToLocal(p.clone());
  const mover = (a, b, r) => sistema.resolveMove(a, b.clone().sub(a), r);
  return { c, sistema, punto, local, mover };
}

async function completo(t, modelo) {
  const resultado = sitio(t, TERMINADO);
  if (modelo) {
    t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
    await resultado.c.preloadModel();
  }
  return resultado;
}

test('el cartón y las vistas previas no crean obstáculos. Retirar conserva los sólidos ajenos', t => {
  const { c, sistema } = sitio(t, { base: true });
  c.bindCollisions(null);
  c.setBuilt(TERMINADO);
  enlazarObstaculos(c, null)();
  enlazarObstaculos(c, new Scene())();
  assert.equal(sistema.colliders.length, 0);
  const ajeno = { box: new Box3(new Vector3(), new Vector3(1, 1, 1)) };
  sistema.colliders.push(ajeno);
  const retirar = enlazarObstaculos(c, sistema);
  const zona = () => sistema.queryStatic(110, 92, 116, 98, []);
  assert.ok(zona().length > 0);
  retirar();
  c.group.position.set(152, 1.7, 94.64);
  const quitar = enlazarObstaculos(c, sistema);
  retirar();
  assert.equal(zona().length, 0, 'el índice se renueva incluso al reemplazar el mismo número de cajas');
  const nuevas = sistema.queryStatic(149, 92, 155, 98, []);
  assert.ok(nuevas.length > 0);
  for (const { obb, box, cambuche, layered, mesh } of nuevas) {
    assert.ok(cambuche && layered && obb && box.equals(obb.getBounds(new Box3())));
    assert.ok(Math.abs(box.min.y - mesh.getWorldPosition(new Vector3()).y) < 1e-8);
  }
  quitar();
  assert.deepEqual(sistema.colliders, [ajeno]);
});

test('la lona deja pasar entre los apoyos. Las tablas cierran los lados aun sin techo', t => {
  const { c, punto, mover } = sitio(t, { base: true, techo: true });
  assert.ok(mover(punto(-3, 0), punto(0, 0)).distanceTo(punto(0, 0)) < 1e-8);
  for (const [x, z] of [[-1.84, .897], [1.84, .897], [-1.84, -1.38], [1.84, -1.38], [.45, -2.25], [2.05, -1.4]]) {
    // Desde dentro el mobiliario del patio no interfiere con el barrido.
    assert.ok(mover(punto(x, z - Math.sign(z)), punto(x, z)).distanceTo(punto(x, z)) >= PLAYER_RADIUS);
  }
  c.setBuilt({ base: true, paredes: true });
  assert.ok(mover(punto(-3, 0), punto(0, 0)).distanceTo(punto(0, 0)) > 2.2);
  assert.ok(mover(punto(-3, 0, 3), punto(0, 0, 3)).distanceTo(punto(0, 0, 3)) < 1e-8);
});

test('el guacal, el balde, la olla y el cajón dejan libre el acceso y ocupan solo su sitio', async t => {
  const { c, sistema, punto } = sitio(t, { base: true });
  const ocupado = p => sistema.colliders.some(e => pedestrianContact(p, 0, 0, 0, e, {}));
  for (const { x, z } of [RINCON.guacal, RINCON.balde]) assert.ok(ocupado(punto(x, z)));
  const olla = punto(1.15, 1.495);
  assert.ok(!ocupado(olla));
  c.setBuilt(TERMINADO);
  assert.ok(ocupado(olla));
  assert.ok(ocupado(c.pieces.vela.getWorldPosition(new Vector3())));
  assert.ok(!ocupado(punto(.69, .345)));
  t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
  await c.preloadModel();
  const vela = c.pieces.vela.getWorldPosition(new Vector3());
  assert.ok(ocupado(vela));
  assert.ok(Math.abs(vela.y - c.position.y - .34) < 1e-6);
  assert.ok(!ocupado(punto(.69, .345)));
});

test('la foto coloca el cajón en la repisa aunque la partida aún no tenga vela', async t => {
  const { c, sistema } = sitio(t, { base: true });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
  await c.preloadModel();
  const vela = c.pieces.vela;
  const original = vela.getWorldPosition(new Vector3());
  const muebles = [...sistema.colliders];
  const foto = cloneFinishedShelter(c);
  foto.updateMatrixWorld(true);
  const copia = foto.getObjectByProperty('geometry', vela.children[0].geometry).parent;
  assert.ok(copia.visible);
  const pie = copia.getWorldPosition(new Vector3());
  const rayo = new Raycaster(pie.clone().setY(.41), new Vector3(0, -1, 0));
  const [tablero] = rayo.intersectObject(foto.getObjectByName('Cama y forro del cambuche'));
  assert.ok(tablero.point.distanceTo(pie) < .001);
  assert.ok(!vela.visible && !c.model.visible);
  assert.ok(vela.getWorldPosition(new Vector3()).equals(original));
  assert.deepEqual(sistema.colliders, muebles);
  c.setBuilt(TERMINADO);
  assert.ok(vela.position.equals(copia.position) && vela.scale.equals(copia.scale));
  assert.ok(vela.quaternion.equals(copia.quaternion));
});

test('al cargar el GLB las caras de choque siguen las paredes visibles a la altura del cuerpo', async t => {
  const { c, sistema, punto } = await completo(t, true);
  c.group.updateWorldMatrix(true, true);
  const interior = c.encima.children.find(o => o.geometry?.userData.apoyoCambuche);
  const contacto = {};
  for (const [x, z, dx, dz] of [[0, 0, 0, -1], [0, -.5, 1, 0], [0, -.2, -1, 0], [-.5, -.4, 0, 1]]) {
    const origen = punto(x, z, .8);
    const dir = punto(x + dx, z + dz, .8).sub(origen);
    const rayo = new Raycaster(origen, dir);
    const [cara] = rayo.intersectObjects([c.model, interior]);
    let distancia = Infinity;
    for (const e of sistema.colliders) {
      if (pedestrianContact(origen, dir.x * 3, dir.z * 3, PLAYER_RADIUS, e, contacto)) {
        distancia = Math.min(distancia, 3 * contacto.time + PLAYER_RADIUS);
      }
    }
    assert.ok(Math.abs(cara.distance - distancia) < .09);
  }
  for (const [x, z] of [[-1.76, 1.61], [-.27, 1.62]]) {
    assert.ok(sistema.colliders.some(e => e.contactRadius && pedestrianContact(punto(x, z), 0, 0, 0, e, contacto)));
  }
  c.dispose();
  assert.equal(sistema.colliders.length, 0);
});

for (const modelo of [false, true]) {
  const etapa = modelo ? 'GLB' : 'maqueta';
  test(etapa + ' · de la calle al colchón y de vuelta con 12 cm de holgura', async t => {
    const { c, punto, mover } = await completo(t, modelo);
    const cama = c.sleepAnchor().position.setY(c.position.y);
    const pasos = [punto(.69, 1), punto(.60, .72), punto(.56, .48), punto(.48, .2), punto(.30, 0), punto(0, 0), cama];
    for (let i = 1; i < pasos.length; i++) {
      const a = pasos[i - 1], b = pasos[i];
      assert.ok(mover(a, b, PLAYER_RADIUS + .12).distanceTo(b) < 1e-8);
      assert.ok(mover(b, a, PLAYER_RADIUS + .12).distanceTo(a) < 1e-8);
    }
  });

  test(etapa + ' · se entra y sale con las teclas alineadas con la calle', async t => {
    const { c, sistema, local } = await completo(t, modelo);
    const paso = new Vector3(0, 0, -.05);
    for (const x of [.65, .75, .85, .95]) {
      const p = c.position.clone().add(new Vector3(x, 0, 3.2));
      for (let i = 0; i < 70; i++) sistema.resolveMove(p, paso, PLAYER_RADIUS, p);
      assert.ok(local(p).z < .1);
      paso.negate();
      for (let i = 0; i < 70; i++) sistema.resolveMove(p, paso, PLAYER_RADIUS, p);
      assert.ok(local(p).z > 3);
      paso.negate();
    }
  });

  test(etapa + ' · los pasos largos chocan con cada costado, el frente y las dos esquinas del fondo', async t => {
    const { punto, local, mover } = await completo(t, modelo);
    for (const [x, z] of [[-3, -3], [3, -3], [0, -3], [-3, 0], [3, 0], [-1, 2]]) {
      const final = local(mover(punto(0, 0), punto(x, z)));
      assert.ok(Math.abs(final.x) < 1.4 && final.z > -.93 && final.z < .46);
    }
  });
}

test('si se arma encima del jugador puede salir caminando, incluso en las esquinas', async t => {
  const { sistema, punto } = await completo(t, true);
  const hit = {};
  const ocupado = p => sistema.colliders.some(e => pedestrianContact(p, 0, 0, PLAYER_RADIUS, e, hit) && hit.depth > 1e-7);
  function salida(origen) {
    for (let i = 0; i < 8; i++) {
      const paso = new Vector3(Math.cos(i * Math.PI / 4), 0, Math.sin(i * Math.PI / 4)).multiplyScalar(.04);
      const p = origen.clone();
      for (let j = 0; j < 60; j++) {
        sistema.resolveMove(p, paso, PLAYER_RADIUS, p);
        if (!ocupado(p)) return true;
      }
    }
    return false;
  }
  for (const [x, z] of [[-1.44, -.2], [-1.44, -1.12], [-1.47, .45], [-1.4, .68], [1.36, -1.18], [1.24, .36], [-.27, 1.62]]) {
    assert.ok(ocupado(punto(x, z)));
    assert.ok(salida(punto(x, z)));
  }
});
