import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Vector3 } from 'three';
import { MecanicaTaller } from '../src/entities/MecanicaTaller.js';
import { TECNICO_TALLER } from '../src/world/bogota/TallerEstacion.js';

function escenario(t) {
  const scene = new Scene();
  const luz = new MecanicaTaller(scene, []);
  const pie = new Vector3(150, .12, 110.6);
  const cam = { position: new Vector3(150, 1.65, 108.4) };
  const taller = { detenido: false, enTaller: false, avance: 0, tecla: null };
  const coche = { group: { rotation: { y: -Math.PI / 2 } }, position: new Vector3(154, .12, 91), danos: { ultimo: 'frente' } };
  const juego = { car: null, taller };
  const cuadros = (n, active = true) => {
    for (let i = 0; i < n; i++) luz.update(1 / 60, pie, juego, cam, active);
  };
  t.after(() => luz.dispose());
  return { scene, luz, pie, cam, taller, coche, juego, cuadros, reply: luz.pose.movement.reply };
}

test('la mecánica no carga de lejos, solo saluda al acercarse y queda congelada en pausa', async t => {
  const { scene, luz, cam, cuadros, reply } = escenario(t);
  cam.position.set(86, 2, 70);
  cuadros(15);
  assert.equal(luz.ready, undefined);
  assert.equal(luz.root.parent, null);
  cam.position.set(150, 1.65, 109);
  cuadros(4, false);
  assert.equal(luz.ready, undefined);
  const azar = t.mock.method(Math, 'random', () => .73);
  cuadros(1);
  await luz.ready;
  cuadros(29);
  assert.equal(luz.root.parent === scene, true);
  assert.equal(luz.body.look.nombre, 'Luz');
  assert.equal(luz.root.position.y, TECNICO_TALLER.y);
  assert.equal(luz.root.position.z, TECNICO_TALLER.z);
  assert.ok(reply.hand > .76 && reply.smile);
  const antes = [luz.t, reply.hand, luz.root.rotation.y];
  cuadros(80, false);
  assert.deepEqual([luz.t, reply.hand, luz.root.rotation.y], antes);
  cuadros(160);
  assert.ok(reply.hand < .01);
  assert.equal(azar.mock.callCount(), 0, 'el personaje y sus gestos no consumen el azar de la ciudad');
  cam.position.set(150, 2, 117);
  cuadros(4);
  assert.equal(luz.root.parent, null);
  assert.ok(!luz.root.visible);
  luz.dispose();
  cam.position.set(150, 1.65, 109);
  cuadros(60);
  assert.equal(luz.root.parent, null);
  assert.equal(luz.body, null);
});

test('Luz indica cómo entrar y frenar, atiende el pago y confirma solo al terminar', async t => {
  const { luz, cuadros, cam, juego, coche, taller, reply } = escenario(t);
  await luz.preparar();
  juego.car = coche;
  const brazos = luz.pose.movement.taller;
  cam.position.set(154, 1.3, 90);
  cuadros(30);
  assert.ok(brazos.guiar > .9 && brazos.alto === 0 && brazos.orden === 0);
  assert.ok(luz.pose.conversationEye.x > 154, 'atiende a quien conduce por la izquierda');
  taller.enTaller = true;
  coche.position.z = 99;
  cam.position.z = 98;
  cuadros(36);
  assert.ok(brazos.guiar < .03 && brazos.alto > .9);
  Object.assign(taller, { detenido: true, tecla: 'KeyQ', avance: .45 });
  cuadros(28);
  assert.ok(brazos.alto < .03 && brazos.orden > .9);
  Object.assign(taller, { tecla: null, avance: 0 });
  cuadros(45);
  assert.ok(brazos.orden < .01 && !reply.smile && luz.listo === Infinity);
  coche.danos = null;
  luz.confirmar();
  cuadros(29);
  assert.ok(reply.smile && reply.hand > .72);
  cuadros(90);
  assert.ok(!reply.smile && reply.hand < .02);
});

test('con movimiento reducido la atención conserva la mirada sin agitar las manos', async t => {
  const { luz, coche, juego, taller, reply, cuadros } = escenario(t);
  const anterior = globalThis.matchMedia, media = { matches: true };
  globalThis.matchMedia = () => media;
  t.after(() => {
    media.matches = false;
    if (anterior) globalThis.matchMedia = anterior;
    else delete globalThis.matchMedia;
  });
  await luz.preparar();
  const brazos = luz.pose.movement.taller;
  for (let i = 0; i < 120; i++) {
    if (i === 30) { juego.car = coche; coche.position.z = 99; }
    if (i === 48) taller.enTaller = true;
    if (i === 60) Object.assign(taller, { detenido: true, tecla: 'KeyE', avance: .55 });
    if (i === 86) { coche.danos = null; luz.confirmar(); }
    cuadros(1);
    assert.deepEqual([reply.hand, reply.nod, brazos.alto, brazos.guiar, brazos.orden], [0, 0, 0, 0, 0]);
  }
  assert.ok(reply.smile && luz.atencion > .95);
});
