import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Car } from './helpers/traffic-world.js';
import { alVolante, caja, carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';
import { ParkedNavigation } from '../src/systems/ParkedNavigation.js';
import { horizontalBoxDepth } from '../src/utils/OrientedBox.js';

function montaje(t, otro = carroDePrueba({ x: 4.21 })) {
  const e = escenario(t, { opciones: { fisica: false } });
  e.sistema.car = e.carro;
  e.juego.cars.push(otro);
  const colisiones = e.juego.collisions;
  colisiones.setVehicles(e.juego.cars);
  const empuje = e.sistema.empujeParqueados;
  const golpe = (rapidez = 12, datos = {}) => e.sistema._golpe(rapidez, {
    otro, x: otro.position.x - otro.length / 2, z: otro.position.z, nx: -1, nz: 0, ...datos
  });
  const avanzar = (n = 60) => { for (let i = 0; i < n; i++) empuje.actualizar(1 / 60); };
  return { ...e, otro, empuje, golpe, avanzar, colisiones, barrio: e.juego.world.active };
}

for (const fisica of [false, true]) {
  test('choque real con el estacionado, centrado y en ambas esquinas, a 30/60/120 Hz en ' +
    (fisica ? 'Rapier' : 'conducción habitual'), async t => {
    for (const [z, rumbo] of [[0, 0], [0, Math.PI / 2], [-1.5, Math.PI / 2], [1.5, Math.PI / 2]]) {
      let referencia;
      for (const hz of [30, 60, 120]) {
        const e = escenario(t, { opciones: { fisica } });
        const { sistema, juego, carro } = e;
        if (fisica) await alVolante(e);
        else subir(e);
        manejar(e, .5);
        const otro = carroDePrueba({ x: 7, z, rumbo });
        juego.cars.push(otro);
        sistema.speed = 12;
        sistema.chasis?.chasis.setLinvel({ x: 12, y: 0, z: 0 }, true);
        const mando = entrada();
        const c = juego.collisions;
        for (let i = 0; i < hz * 2; i++) {
          c.setVehicles(juego.cars);
          const [a, b] = c.dynamicColliders;
          const previo = otro.position.clone(), antes = horizontalBoxDepth(b.obb, b.box, a);
          sistema.update(1 / hz, mando);
          assert.ok(otro.position.distanceTo(previo) < .11);
          // El collider del jugador aún está en el inicio de este cuadro.
          // El vecino solo puede reducir un contacto inicial, nunca agravarlo.
          assert.ok(horizontalBoxDepth(b.obb, b.box, a) <= antes + 1e-7);
          assert.equal(b.obb.center.x, otro.position.x);
          if (fisica && (i + 1) % (hz / 60) === 0) {
            const obstaculo = sistema.chasis.obstaculos.get(b);
            assert.equal(obstaculo.cx, otro.position.x);
            assert.equal(obstaculo.cz, otro.position.z);
            assert.ok(obstaculo.rotacion.angleTo(otro.group.quaternion) < 1e-6);
          }
        }
        const dx = otro.position.x - 7, giro = otro.group.rotation.y - rumbo;
        assert.ok(dx > .14 && dx <= .900001 && Math.abs(otro.position.z - z) < .01);
        assert.ok(Math.abs(giro) <= 7.001 * Math.PI / 180);
        if (z) assert.ok(giro * z < -.05);
        else assert.ok(Math.abs(giro) < .001);
        assert.ok(carro.position.x < otro.position.x);
        c.setVehicles(juego.cars);
        const [a, b] = c.dynamicColliders;
        assert.equal(horizontalBoxDepth(b.obb, b.box, a), 0);
        assert.deepEqual(sistema._away, [otro]);
        referencia ??= { dx, giro };
        assert.ok(Math.abs(referencia.dx - dx) < .001 && Math.abs(referencia.giro - giro) < .001);
        sistema.reset();
      }
    }
  });

  test('la chapa devuelve menos impulso que el muro, el peso importa y la reversa lo separa en ' +
    (fisica ? 'Rapier' : 'conducción habitual'), async t => {
    async function frontal(largo, ancho, hz, contraMuro = false) {
      const pared = !largo ? 4.9 : 4.9 + largo;
      const e = escenario(t, { opciones: { fisica },
        estaticas: contraMuro || !largo ? [caja(pared, -3, pared + .2, 3)] : [] });
      const { sistema, juego, carro } = e;
      if (fisica) await alVolante(e);
      else subir(e);
      manejar(e, .5);
      const otro = carroDePrueba({ x: 4.9 + largo / 2, largo, ancho });
      if (largo) juego.cars.push(otro);
      let golpes = 0;
      window.addEventListener('vehicle-impact', () => golpes++);
      sistema.speed = 15;
      sistema.chasis?.chasis.setLinvel({ x: 15, y: 0, z: 0 }, true);
      let maxX = 0;
      const avanzar = entrada(contraMuro ? 1 : 0), salir = entrada(-1);
      for (let i = 0; i < 3 * hz; i++) {
        juego.collisions.setVehicles(juego.cars);
        sistema.update(1 / hz, avanzar);
        maxX = Math.max(maxX, carro.position.x);
      }
      const retroceso = maxX - carro.position.x;
      assert.equal(golpes, 1, 'un solo aviso aun con el acelerador sostenido contra el estacionado');
      assert.ok(Math.abs(sistema.speed) < .05);
      if (contraMuro) {
        assert.equal(otro.position.x, 4.9 + largo / 2);
        for (let i = 0; i < hz; i++) {
          juego.collisions.setVehicles(juego.cars);
          sistema.update(1 / hz, salir);
        }
        assert.ok(sistema.speed < -2 && carro.position.x < maxX - 1, 'S saca el carro sin atascarlo');
        assert.equal(golpes, 1);
      }
      sistema.reset();
      return retroceso;
    }
    const liviano = await frontal(3.7, 1.6, 60), pesado = await frontal(4.8, 2, 60);
    assert.ok(liviano > .08 && pesado < .55);
    for (const hz of [30, 60, 120]) {
      const igual = await frontal(4.2, 1.8, hz);
      assert.ok(liviano < igual && igual < pesado && igual < .35, 'rebote acorde al porte a ' + hz + ' Hz');
      await frontal(4.2, 1.8, hz, true);
    }
    assert.ok(await frontal(0, 0, 60) > 2.5, 'el muro conserva su rebote');
  });
}

test('la masa y la fuerza cambian el alcance, un roce no arranca el carro y la pared nunca lo cruza', t => {
  function distancia(rapidez, largo = 4.2) {
    const x = 2.11 + largo / 2;
    const m = montaje(t, carroDePrueba({ x, largo }));
    m.golpe(rapidez);
    m.avanzar();
    return m.otro.position.x - x;
  }
  assert.equal(distancia(2), 0);
  assert.ok(distancia(9) > distancia(6) && distancia(9, 4.8) < distancia(9, 3.7));
  for (const obstaculo of ['pared', 'poste', 'carro', 'bus', 'losa', 'precipicio', 'agua']) {
    const { barrio, colisiones, juego, otro, golpe, avanzar } = montaje(t);
    const limite = 6.62;
    if (obstaculo === 'pared') colisiones.colliders.push(caja(limite, -.3, limite + .01, .3));
    if (obstaculo === 'poste') colisiones.addFallObstacle(limite, -.1, limite + .2, .1, 0, 3, .1);
    if (obstaculo === 'losa') barrio.getVehicleDeckDepth = (_, b, a) => Math.max(0, a.max.x - limite);
    if (obstaculo === 'precipicio') barrio.getMovementGroundHeight = x => x >= limite ? -7 : 0;
    if (obstaculo === 'agua') barrio.getWaterInfo = x => x >= limite ? { surfaceY: .7 } : null;
    const tercero = carroDePrueba({ x: limite + (obstaculo === 'bus' ? .9 : 2.1) });
    const origen = tercero.position.clone();
    if (obstaculo === 'carro') colisiones.setVehicles([...juego.cars, tercero]);
    if (obstaculo === 'bus') colisiones.setVehicles(juego.cars, tercero);
    golpe();
    avanzar();
    assert.ok(otro.position.x > 4.45 && otro.position.x + otro.length / 2 <= limite + 1e-6, obstaculo);
    assert.deepEqual(tercero.position, origen);
  }
});

test('respeta al jugador, al perro, al vecino y su paso inmediato en el andén, incluso en registros separados', t => {
  for (const cual of ['jugador', 'vecino', 'registro', 'perro', 'paso', 'otra planta']) {
    const { barrio, juego, otro, golpe, avanzar } = montaje(t);
    const persona = { position: new Vector3(6.55, 0, 0) };
    barrio.trafficPedestrians = [];
    if (cual === 'jugador') juego.player.position.copy(persona.position);
    else if (cual === 'perro') juego.dog = persona;
    else if (cual === 'registro') barrio.trafficPedestrians.push(persona);
    else barrio.npcs = [persona];
    if (cual === 'otra planta') persona.position.y = 7.82;
    if (cual === 'paso') Object.assign(persona, {
      position: new Vector3(6.55, .12, 1.8), moving: true, walkSpeed: 1.6, target: new Vector3(6.55, .12, -3)
    });
    const origen = persona.position.clone();
    golpe();
    avanzar();
    assert.deepEqual(persona.position, origen);
    if (cual === 'otra planta') assert.ok(otro.position.x > 5);
    else assert.equal(otro.position.x, 4.21, cual);
  }
});

test('el empuje solo acepta estacionados del distrito y se cancela si sube alguien o desaparece el carro', t => {
  for (const cual of ['trafico', 'conductor', 'buseta', 'otro barrio', 'puerta', 'baja', 'descarte']) {
    const { otro, sistema, juego, empuje, golpe, avanzar } = montaje(t);
    if (cual === 'trafico') juego.traffic.vehicles.push({ car: otro });
    if (cual === 'conductor') otro.driven = true;
    if (cual === 'buseta') otro.kind = 'buseta';
    if (cual === 'otro barrio') juego.cars.pop();
    if (cual === 'puerta') sistema.transition = { car: otro };
    golpe();
    if (cual === 'baja') otro.traffic = true;
    if (cual === 'descarte') otro._disposed = true;
    avanzar();
    assert.equal(otro.position.x, 4.21, cual);
    assert.equal(otro._puesto, undefined);
    assert.equal(empuje.activos.size, 0);
  }
});

test('conserva el dueño y el puesto inicial, actualiza la ocupación GPS y la caja de regreso', t => {
  const { juego, sistema, otro, golpe, avanzar, colisiones, barrio } = montaje(t);
  const gps = new ParkedNavigation({ open: [], width: 0, size: 1, halfLength: 2, halfWidth: .9,
    headroom: 1.7, gps: { zMin: 0, height: 0 } });
  sistema._owned.add(otro);
  otro.vehicle.group.rotation.x = -.07;
  otro.vehicle.group.position.y = .06;
  gps.refresh(juego.cars, juego.cars[0]);
  golpe();
  avanzar();
  assert.ok(gps.refresh(juego.cars, juego.cars[0]));
  assert.equal(gps.cars[0].x, otro.position.x);
  const home = otro._puesto;
  assert.deepEqual(home, { x: 4.21, y: 0, z: 0, h: 0, lift: .06, tilt: -.07, liftFlat: 0 });
  golpe();
  avanzar();
  assert.equal(otro._puesto, home);
  assert.ok(sistema._isOwn(otro));
  assert.deepEqual(sistema._away, [otro]);
  juego.player.position.x = 250;
  barrio.npcs = [{ position: new Vector3(4.21, 0, 0) }];
  sistema._returnAbandoned(2);
  assert.notEqual(otro.position.x, home.x, 'el puesto está ocupado por una persona');
  barrio.npcs.length = 0;
  sistema._returnAbandoned(2);
  assert.equal(otro.position.x, home.x);
  assert.equal(otro.vehicle.group.rotation.x, home.tilt);
  assert.equal(otro.vehicle.group.position.y, home.lift);
  assert.equal(colisiones.dynamicColliders[1].obb.center.x, home.x);
  assert.equal(sistema._away.length, 0);
});

test('un modelo estacionado rueda solo delante, conserva los faros apagados y recupera la moldura', t => {
  const otro = new Car(new Scene(), new Vector3(5, 0, 0), 0, { model: 'sedanNoventero', variant: 5, kind: 'carro' });
  t.after(() => otro.dispose());
  const { golpe, avanzar, barrio } = montaje(t, otro);
  barrio.getMovementGroundHeight = (_, z) => z > .3 ? .12 : 0;
  otro.setNight(true);
  assert.equal(otro.vehicle.wheels.length, 0);
  golpe(10);
  avanzar(4);
  const ruedas = otro.vehicle.wheels;
  assert.equal(ruedas.length, 4);
  assert.ok(ruedas.slice(0, 2).every(r => r.rotation.z < -.1));
  assert.ok(ruedas.slice(2).every(r => r.rotation.z === 0));
  assert.ok(otro.vehicle.group.rotation.x < -.04);
  assert.ok(!otro.vehicle.beam && !otro._lightsOn);
  avanzar();
  assert.equal(otro.vehicle.wheels.length, 0);
  assert.ok(!otro.vehicle.beam && !otro._lightsOn);
});
