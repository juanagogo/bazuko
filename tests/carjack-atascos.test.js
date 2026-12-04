import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { Bogota } from '../src/world/districts/Bogota.js';
import { BusService } from '../src/world/bogota/BusService.js';
import { CAR_MODELS } from '../src/world/bogota/carModels.js';
import { caja, carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

const ciudad = new Bogota(), calles = new CollisionSystem();
ciudad.map = ciudad._layout();
ciudad._buildCollisions(ciudad.map, calles);
const suelo = ciudad.getMovementGroundHeight.bind(ciudad);

function sedan(x, z, rumbo) {
  const { L, W, wb } = CAR_MODELS.sedanPopular;
  const auto = carroDePrueba({ x, z, y: suelo(x, z, 0), rumbo, largo: L, ancho: W });
  auto.vehicle.wheelbase = wb;
  return auto;
}

function alVolante(t, carro, estaticas = calles.colliders) {
  const e = escenario(t, { carro, estaticas, suelo, opciones: { fisica: false } });
  subir(e);
  e.sistema._dom = { speed: {}, hud: {} };
  return e;
}

function paradaEnElPortal(t, hz) {
  const e = alVolante(t, sedan(80.42, -26, Math.PI / 2));
  const bus = new BusService(ciudad.getBusRoute());
  bus.position.z = bus.stationZ;
  bus.update(1 / hz);
  e.juego.collisions.setVehicles([e.carro], bus);
  return { e, bus };
}

test('con el articulado parado al costado en el Portal, W deja el tablero en cero y Y permite bajarse', t => {
  for (const hz of [30, 60, 120]) {
    const { e } = paradaEnElPortal(t, hz);
    const inicio = e.carro.position.clone();
    const solape = e.sistema._bodyOverlap(inicio.x, inicio.z, inicio.y, e.carro.group.rotation.y);
    assert.ok(Math.abs(solape - .305) < .001, 'el costado del articulado ocupa 30,5 cm del sedán');
    manejar(e, 3, entrada(1), hz);
    assert.equal(e.carro.position.distanceTo(inicio), 0);
    assert.equal(e.sistema._dom.speed.textContent, '0 km/h');
    e.sistema.update(1 / hz, entrada(0, 0, false, true));
    assert.equal(e.sistema.driving, false);
    assert.equal(e.sistema.transition.kind, 'exit');
    assert.equal(e.juego.stats.salud, 100);
  }
});

test('al partir el articulado del Portal el sedán arranca desde el reposo sin chocar con el bus que se aleja', t => {
  for (const hz of [30, 60, 120]) {
    const { e, bus } = paradaEnElPortal(t, hz);
    const antes = e.carro.position.clone(), gas = entrada(1);
    let primeraRapidez;
    for (let i = 0; i < 9 * hz; i++) {
      bus.update(1 / hz, { player: e.juego.player.position });
      e.juego.collisions.setVehicles([e.carro], bus);
      e.sistema.update(1 / hz, gas);
      const desplazamiento = e.carro.position.distanceTo(antes);
      if (desplazamiento > 0) primeraRapidez ??= desplazamiento * hz;
      antes.copy(e.carro.position);
    }
    assert.ok(bus.position.z < -40 && e.carro.position.z < -27, 'el bus sale y el sedán también puede avanzar');
    assert.ok(primeraRapidez > 0 && primeraRapidez < .4, `arrancó a ${primeraRapidez} m/s a ${hz} Hz`);
    assert.equal(e.juego.stats.salud, 100);
    assert.ok(!e.avisos.includes('¡Me estrellé!'));
  }
});

for (const sentido of [1, -1]) {
  const marcha = sentido > 0 ? 'hacia delante' : 'en reversa';
  test(`encajonado entre un parqueado y Colpatria, el sedán puede enderezar y arrancar ${marcha}`, t => {
    for (const hz of [30, 60, 120]) {
      const rumbo = -sentido * Math.PI / 2, ancho = CAR_MODELS.sedanPopular.W, hueco = ancho + .25;
      const e = alVolante(t, sedan(69 - hueco / 2, 150, rumbo));
      const parqueado = sedan(69 - hueco - ancho / 2, 164, rumbo);
      e.juego.collisions.setVehicles([e.carro, parqueado]);
      for (let i = 0; i < 3 * hz && e.carro.position.z < 161; i++) e.sistema.update(1 / hz, entrada(sentido));
      assert.ok(e.carro.position.z >= 161, 'llega junto al parqueado');
      manejar(e, 3, entrada(sentido, sentido), hz);
      const antes = e.carro.position.clone(), detenidoEn = antes.z;
      manejar(e, 1, entrada(sentido, sentido), hz);
      assert.equal(e.carro.position.distanceTo(antes), 0);
      assert.equal(e.sistema._dom.speed.textContent, '0 km/h');
      let primeraRapidez;
      manejar(e, .8, entrada(sentido, -sentido), hz, () => {
        const desplazamiento = e.carro.position.distanceTo(antes);
        if (desplazamiento > 0) primeraRapidez ??= desplazamiento * hz;
        antes.copy(e.carro.position);
      });
      assert.ok(primeraRapidez > 0 && primeraRapidez < .4, `arrancó a ${primeraRapidez} m/s a ${hz} Hz`);
      const avance = e.carro.position.z - detenidoEn;
      assert.ok(avance > .25 && avance < 2.2, `avanzó ${avance} m en 0,8 s al enderezar`);
    }
  });
}

test('durante un derrape el velocímetro incluye la marcha transversal que impide bajarse con Y', t => {
  const h = 64 * Math.PI / 180;
  const carro = carroDePrueba({ rumbo: h });
  const frente = (carro.length * Math.sin(h) + carro.width * Math.cos(h)) / 2;
  carro.position.z = .07 + frente + 25 * Math.sin(h);
  const e = alVolante(t, carro, [caja(-60, -.07, 60, .07)]);
  let lectura;
  const antes = carro.position.clone(), gas = entrada(1);
  for (let i = 0; i < 240; i++) {
    const marchaPrevia = e.sistema.speed;
    e.sistema.update(1 / 60, gas);
    const enElPiso = Math.hypot(carro.position.x - antes.x, carro.position.z - antes.z) * 60;
    if (Math.abs(marchaPrevia) < .2 && Math.abs(e.sistema.speed) < .2 && enElPiso > 3) {
      lectura = enElPiso * 3.6;
      break;
    }
    antes.copy(carro.position);
  }
  assert.ok(lectura > 10, 'el centro del carro sigue moviéndose al quedar cruzado');
  assert.ok(Math.abs(parseInt(e.sistema._dom.speed.textContent) - lectura) < 1);
  e.sistema.update(0, entrada(0, 0, false, true));
  assert.ok(e.sistema.driving && e.avisos.includes('Tengo que frenar antes de bajarme.'));
});
