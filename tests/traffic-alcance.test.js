import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Car, TrafficSignals, TrafficSystem } from './helpers/traffic-world.js';
import { TrafficRoute } from '../src/world/bogota/TrafficRoute.js';
import { frenarTrafico } from '../src/systems/impactoCarro.js';
import { alVolante, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

function recta(t, taxi = false) {
  const escena = new Scene(), ruta = new TrafficRoute(0, 260, 0, 90, 3.2);
  const trafico = new TrafficSystem(escena, [ruta], { carsPerRoute: 0, random: () => .5 });
  t.after(() => trafico.dispose());
  // Los ordinales 3 y 5 ponen un taxi y un sedán de los que circulan en la ciudad.
  trafico._spawnCount = taxi ? 2 : 4;
  const conductor = trafico._spawn(escena, ruta, 40 - 3.2, false);
  return { escena, ruta, trafico, conductor, otro: conductor.car };
}

async function choque(t, fisica, hz, v, marcha, { taxi = false, deFrente = false, hueco = .09 } = {}) {
  const { escena, trafico, conductor, otro } = recta(t, taxi);
  const carro = new Car(escena, new Vector3(), deFrente ? Math.PI : 0, {
    kind: 'carro', model: 'sedanDeportivo', variant: 3
  });
  t.after(() => carro.dispose());
  const contacto = (carro.length + otro.length) / 2, sentido = deFrente ? -1 : 1;
  carro.position.x = otro.position.x - sentido * (contacto + hueco);
  const e = escenario(t, { carro, opciones: { fisica } });
  e.juego.traffic = trafico;
  trafico.setParkedCars([carro]);
  const cajas = () => e.juego.collisions.setVehicles([carro, otro]);
  cajas();
  if (fisica) await alVolante(e);
  else subir(e);
  manejar(e, .5);
  conductor.speed = marcha;
  e.sistema.speed = v;
  e.sistema.chasis?.chasis.setLinvel({ x: sentido * v, y: 0, z: 0 }, true);
  const choques = [], soltar = entrada();
  let x0, pico = 0, inicial, separacion = Infinity, medioSegundo, segundo, cuadros = 0;
  window.addEventListener('vehicle-impact', ev => {
    choques.push(ev.detail);
    x0 ??= otro.position.x;
  });
  for (let i = 0; i < hz * 1.2; i++) {
    cajas();
    e.sistema.update(1 / hz, soltar);
    const x = otro.position.x;
    trafico.update(1 / hz, { player: e.juego.player.position });
    assert.ok(Math.abs(otro.position.x - x - conductor.speed / hz) < 1e-7, 'avanza solo por la ruta');
    assert.equal(otro.position.z, 0);
    separacion = Math.min(separacion, (otro.position.x - carro.position.x) * sentido - contacto);
    if (!choques.length) continue;
    cuadros++;
    inicial ??= conductor.speed;
    if (cuadros <= hz / 3) pico = Math.max(pico, conductor.speed);
    if (cuadros === hz / 2) medioSegundo = otro.position.x - x0;
    if (cuadros === hz) segundo = otro.position.x - x0;
  }
  const caso = [fisica ? 'Rapier' : 'habitual', hz, v, marcha, deFrente].join(' ');
  assert.equal(choques.length, 1, caso);
  assert.equal(choques[0].other, otro);
  assert.ok(separacion > -.03, caso + ' separación ' + separacion);
  assert.ok((otro.position.x - carro.position.x) * sentido > contacto);
  e.sistema.reset();
  return { inicial, pico, medioSegundo, segundo, velocidad: choques[0].speed, conductor };
}

for (const fisica of [false, true]) {
  test('el sedán alcanzado recibe velocidad y el taxi apenas detenido frena en 90 cm en ' +
      (fisica ? 'Rapier' : 'conducción habitual'), async t => {
    for (const hz of [20, 30, 60, 120]) {
      const fuerte = await choque(t, fisica, hz, 12, 1);
      assert.ok(fuerte.pico > 3.8 && fuerte.pico <= 4.01);
      assert.ok(fuerte.medioSegundo > 1.26 && fuerte.medioSegundo < 1.34);
      assert.ok(fuerte.segundo > 1.51 && fuerte.segundo < 1.6);
      assert.ok(fuerte.conductor.speed < .25 && fuerte.conductor.impactStop);
      const suave = await choque(t, fisica, hz, 3.6, 1);
      assert.ok(suave.inicial > 1.32 && suave.inicial < 1.6);
      assert.ok(!suave.conductor.impactStop);
      const taxi = await choque(t, fisica, hz, 12, 0, { taxi: true });
      assert.ok(taxi.inicial > 2.8 && taxi.inicial <= 3);
      assert.ok(Math.abs(taxi.segundo - .9) < .001 && taxi.conductor.speed === 0);
    }
  });

  test('el frontal no empuja al vecino en sentido contrario en ' + (fisica ? 'Rapier' : 'conducción habitual'), async t => {
    for (const hz of [20, 30, 60, 120]) {
      const frontal = await choque(t, fisica, hz, 12, 4, { deFrente: true });
      assert.ok(Math.abs(frontal.velocidad - 16) < .1);
      assert.ok(frontal.conductor.impactStop && frontal.conductor.speed === 0);
      assert.equal(frontal.pico, 0);
      assert.equal(frontal.segundo, 0);
      const suave = await choque(t, fisica, hz, 2, 1, { deFrente: true, taxi: true, hueco: .012 });
      assert.ok(Math.abs(suave.velocidad - 3) < .1);
      assert.equal(suave.segundo, 0);
      assert.ok(!suave.conductor.impactStop);
    }
  });
}

function recibir({ trafico, otro }, rapidez = 12, longitud = 4.2, coseno = 1) {
  const sistema = { game: { traffic: trafico }, car: { length: longitud, width: 1.8 } };
  const contacto = { otro, nx: -coseno, nz: Math.sqrt(1 - coseno ** 2) };
  frenarTrafico(sistema, contacto, rapidez);
  frenarTrafico(sistema, contacto, rapidez); // consolidación del mismo golpe en Rapier
}

test('el tamaño y la orientación modulan el alcance, una puerta no transmite empuje al carril', t => {
  function avance(largo, coseno) {
    const e = recta(t);
    const x = e.otro.position.x;
    recibir(e, 6, largo, coseno);
    for (let i = 0; i < 60; i++) e.trafico.update(1 / 60);
    return e.otro.position.x - x;
  }
  const fuerte = avance(4.8, 1), corto = avance(3.6, 1), diagonal = avance(4.8, .65);
  assert.ok(fuerte > corto && corto > diagonal && diagonal > 0);
  assert.equal(avance(4.8, 0), 0);
});

test('un rojo, una fila, el jugador, un peatón o bajarse impiden el empuje sin guardarlo para después', t => {
  for (const motivo of ['rojo', 'fila', 'peatón', 'jugador', 'conductor fuera']) {
    const e = recta(t), { escena, ruta, conductor, otro, trafico } = e;
    const x = otro.position.x;
    const opciones = {}, persona = new Vector3(43, 0, 0);
    if (motivo === 'rojo') {
      const semaforo = trafico.signals = new TrafficSignals();
      semaforo.nodes = [{ x0: 43, x1: 51, z0: -3, z1: 3 }];
      semaforo.update(22);
    } else if (motivo === 'fila') {
      const lider = trafico._spawn(escena, ruta, conductor.distance + 6.1, false);
      trafico.hold(lider.car);
    } else if (motivo === 'peatón') opciones.pedestrians = [{ position: persona }];
    else if (motivo === 'jugador') opciones.player = persona;
    else trafico.hold(otro);
    recibir(e);
    trafico.update(.2, opciones);
    assert.equal(otro.position.x, x, motivo);
    assert.equal(conductor.speed, 0, motivo);
    assert.ok(!conductor.empujeAlcance, motivo);
    trafico.signals = null;
    for (const v of trafico.vehicles) trafico.hold(v.car, false);
    trafico.update(.5);
    assert.equal(otro.position.x, x, motivo);
    assert.deepEqual(persona.toArray(), [43, 0, 0]);
  }
});

test('si alguien entra en plena frenada corta el impulso y después se reanuda la circulación', t => {
  const e = recta(t), { trafico, otro, conductor } = e;
  recibir(e);
  trafico.update(.15);
  const x = otro.position.x;
  assert.ok(x > 40.3 && conductor.speed > 2);
  const position = new Vector3(x + otro.length / 2 + .9, 0, 0);
  trafico.update(.2, { pedestrians: [{ position }] });
  assert.equal(otro.position.x, x);
  assert.equal(conductor.speed, 0);
  for (let j = 0; j < 6 * 60; j++) trafico.update(1 / 60);
  assert.ok(!conductor.impactStop && otro.position.x > x + 2);
});

test('el impulso sigue el arco de la ruta y respeta su velocidad de curva aun en un cuadro largo', t => {
  const { ruta, trafico, conductor, otro } = recta(t);
  const inicio = conductor.distance = ruta.segments[0].length;
  const giro = ruta.segments[1], esperado = new Vector3(), direccion = new Vector3();
  ruta.sample(inicio, otro.position, direccion);
  recibir({ trafico, otro });
  const limite = Math.sqrt(giro.radius * 1.8);
  for (const dt of [.1, .016, .25, .1, .3]) {
    trafico.update(dt);
    ruta.sample(conductor.distance, esperado, direccion);
    assert.ok(otro.position.distanceTo(esperado) < 1e-8);
    assert.ok(Math.abs(otro.group.rotation.y - Math.atan2(-direccion.z, direccion.x)) < 1e-8);
    assert.ok(conductor.speed <= limite);
  }
  assert.ok(conductor.distance > inicio + .5 && conductor.distance < inicio + .6);
  assert.equal(conductor.speed, 0);
});

test('la caja del tráfico despierta al arrancar y vuelve a dormir al detenerse', async t => {
  const { trafico, conductor, otro } = recta(t);
  const e = escenario(t);
  e.carro.position.x = 32;
  e.juego.traffic = trafico;
  e.juego.collisions.setVehicles([e.carro, otro]);
  const fisica = await alVolante(e);
  manejar(e, 1);
  const cuerpo = fisica.obstaculos.get(e.juego.collisions.dynamicColliders[1]).cuerpo;
  assert.ok(cuerpo.isSleeping());
  conductor.speed = 4;
  manejar(e, 1 / 60);
  assert.ok(!cuerpo.isSleeping());
  assert.ok(Math.abs(cuerpo.translation().x - 40 - 4 / 60) < .0001);
  conductor.speed = 0;
  manejar(e, 1);
  assert.ok(cuerpo.isSleeping());
});
