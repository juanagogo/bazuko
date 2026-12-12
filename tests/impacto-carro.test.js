import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Vector3 } from 'three';
import { Car, CAR_MODELS } from './helpers/traffic-world.js';
import { alVolante, caja, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';
import { contactoCarro } from '../src/systems/impactoCarro.js';
import { RastrosChoque } from '../src/systems/RastrosChoque.js';

function auto(t, { x = 0, z = 0, yaw = 0, modelo = 'sedanNoventero', traffic = false } = {}) {
  const car = new Car(new Scene(), new Vector3(x, 0, z), yaw, { model: modelo, variant: 5, kind: 'carro', traffic });
  t.after(() => car.dispose());
  return car;
}
const frente = car => ({ u: car.length / 2, v: 0, a: -1, b: 0, ancho: car.width });
const posiciones = mesh => mesh.geometry.attributes.position.array;
const chapa = car => car.vehicle.bodyVisual;
function medir(base, malla, condicion) {
  let max = 0;
  const p = posiciones(malla);
  for (let j = 0; j < p.length; j += 3) if (condicion(base[j], base[j + 1], base[j + 2])) {
    max = Math.max(max, Math.hypot(base[j] - p[j], base[j + 1] - p[j + 1], base[j + 2] - p[j + 2]));
  }
  return max;
}

test('el borde del obstáculo distingue el centro del parachoques, la esquina y el costado en ejes girados', t => {
  const car = auto(t);
  const pared = contactoCarro(car, caja(-40, -5, 50, -2.1), 0, 0, 0, Math.PI / 2, 0, 1);
  assert.ok(Math.abs(pared.u - 2.1) < .001 && Math.abs(pared.v) < .001);
  assert.ok(Math.abs(pared.ancho - car.width) < 1e-8);
  const poste = { ...caja(.52, -2.3, .74, -2.1), contactRadius: .1 };
  const esquina = contactoCarro(car, poste, 0, 0, 0, Math.PI / 2, 0, 1);
  assert.ok(Math.abs(esquina.v - .63) < .001 && esquina.ancho === 0);
  const lado = contactoCarro(car, caja(.2, -1, .4, -.8), 0, 0, 0, 0, 0, 1);
  assert.ok(Math.abs(lado.u - .3) < .001 && lado.v === -car.width / 2);
});

test('la profundidad del costado no hereda el golpe anterior en el capó', t => {
  const car = auto(t), limpio = auto(t);
  car.recibirChoque(frente(car), 1);
  const roce = { u: car.length / 2 - .35, v: car.width / 2, a: 0, b: -1, ancho: .1 };
  limpio.recibirChoque(roce, .23);
  car.recibirChoque(roce, .23);
  assert.ok(car.danos.frente > .35);
  assert.equal(car.danos.ultimo, 'derecha');
  assert.ok(car.danos.derecha > .001 && car.danos.derecha < .04);
  assert.ok(Math.abs(car.danos.derecha - limpio.danos.derecha) < 1e-6);
});

test('el daño de cada modelo es local, acumulable y limitado, sin mover ejes ni gastar el azar de la ciudad', t => {
  for (const modelo of Object.keys(CAR_MODELS)) {
    const car = auto(t, { modelo }), vecino = auto(t, { modelo });
    const original = chapa(vecino).geometry, base = posiciones(chapa(vecino)).slice();
    assert.equal(chapa(car).geometry, original);
    const antes = Math.random;
    try {
      Math.random = () => { throw new Error('azar compartido'); };
      car.recibirChoque(frente(car), .36);
    } finally { Math.random = antes; }
    const leve = medir(base, chapa(car), x => x > 0);
    assert.notEqual(chapa(car).geometry, original);
    assert.ok(leve > .025 && leve < .15, modelo + ' ' + leve);
    for (let i = 0; i < 14; i++) car.recibirChoque(frente(car), 1);
    const grave = medir(base, chapa(car), x => x > 0);
    assert.ok(grave > .28 && grave < .66, modelo + ' ' + grave);
    assert.equal(medir(base, chapa(car), x => x <= 0), 0);
    assert.deepEqual(posiciones(chapa(vecino)), base);
    assert.ok(posiciones(chapa(car)).every(Number.isFinite));
    assert.ok(chapa(car).geometry.attributes.normal.array.every(Number.isFinite));
    assert.deepEqual(car.position.toArray(), [0, 0, 0]);
    assert.equal(car.length, CAR_MODELS[modelo].L);
    assert.equal(car.width, CAR_MODELS[modelo].W);
  }
});

test('las molduras no se reparan ni se deforman las ruedas por bajar y subir. Se liberan solo los buffers propios', t => {
  const car = auto(t), otra = auto(t), piezas = car.vehicle;
  const original = otra.vehicle.trimMesh.geometry;
  let compartidas = 0, privadas = 0;
  original.addEventListener('dispose', () => compartidas++);
  car.setPlayerDriver(true);
  const cantidad = posiciones(piezas.trimMesh).length;
  car.recibirChoque(frente(car), 1);
  const marca = posiciones(piezas.trimMesh).slice();
  assert.notDeepEqual(marca, posiciones(otra.vehicle.trimMesh).subarray(0, cantidad));
  for (const conducir of [false, true, false]) {
    piezas.trimMesh.geometry.addEventListener('dispose', () => privadas++);
    car.setPlayerDriver(conducir);
    assert.deepEqual(posiciones(piezas.trimMesh).subarray(0, cantidad), marca);
    if (!conducir) assert.deepEqual(posiciones(piezas.trimMesh).subarray(cantidad), posiciones(otra.vehicle.trimMesh).subarray(cantidad));
  }
  chapa(car).geometry.addEventListener('dispose', () => privadas++);
  car.dispose(); car.dispose();
  assert.equal(privadas, 4);
  assert.equal(compartidas, 0);
});

for (const fisica of [false, true]) {
  const modo = fisica ? 'Rapier' : 'habitual';
  test('choque ' + modo + ' con otra carrocería daña solo las caras enfrentadas, frena al conductor y se oye una vez', async t => {
    for (const hz of [30, 144]) {
      const car = auto(t), otro = auto(t, { x: 29, traffic: true, yaw: -Math.PI / 2 });
      const e = escenario(t, { carro: car, opciones: { fisica } }), choques = [], conductor = { car: otro };
      e.juego.traffic.vehicles.push(conductor);
      e.juego.collisions.setVehicles([car, otro]);
      const sonidos = [];
      e.juego.audio = { playCarImpact: (k, auto) => sonidos.push([k, auto]) };
      window.addEventListener('vehicle-impact', e => choques.push(e.detail));
      const base = posiciones(chapa(car)).slice();
      if (fisica) await alVolante(e); else subir(e);
      manejar(e, 3.25, entrada(1), hz);
      assert.equal(choques.length, 1, JSON.stringify(choques.map(e => e.speed)));
      const evento = choques[0];
      assert.equal(evento.other, otro);
      assert.equal(evento.car, car);
      assert.ok(evento.nx < -.95 && Math.abs(evento.nz) < .05);
      assert.ok(Math.abs(evento.x - (29 - otro.width / 2)) < .15);
      assert.ok(medir(base, chapa(car), x => x > 0) > .22);
      assert.equal(medir(base, chapa(car), x => x < 0), 0);
      assert.ok(medir(base, chapa(otro), (x, y, z) => z > .55) > .08);
      assert.equal(medir(base, chapa(otro), (x, y, z) => z < -.35), 0);
      assert.ok(conductor.impactStop && conductor.impactWait > 1);
      assert.deepEqual(sonidos, [[evento.severity, true]]);
      assert.equal(e.avisos.filter(s => s === '¡Me estrellé!').length, 1);
    }
  });
}

for (const fisica of [false, true]) {
  const modo = fisica ? 'Rapier' : 'habitual';
  test('dos carros que avanzan juntos conservan la marcha y de frente se suman las velocidades en ' + modo, async t => {
    for (const hz of [30, 60, 144]) for (const movimiento of [9, 4, -7]) {
      const car = auto(t), otro = auto(t, { x: car.length + .09, traffic: true, yaw: movimiento < 0 ? Math.PI : 0 });
      const e = escenario(t, { carro: car, opciones: { fisica } });
      const choques = [], conductor = { car: otro, speed: 0 };
      const ver = () => e.juego.collisions.setVehicles([car, otro]);
      e.juego.traffic.vehicles.push(conductor);
      window.addEventListener('vehicle-impact', ev => choques.push(ev.detail.speed));
      ver();
      if (fisica) await alVolante(e); else subir(e);
      manejar(e, .5, entrada(), hz);
      e.sistema.speed = 10;
      if (fisica) e.sistema.chasis.chasis.setLinvel({ x: 10, y: 0, z: 0 }, true);
      conductor.speed = Math.abs(movimiento);
      let separacion = Infinity;
      manejar(e, .4, entrada(), hz, () => {
        otro.position.x += Math.sign(movimiento) * conductor.speed / hz;
        ver();
        separacion = Math.min(separacion, otro.position.x - car.position.x - car.length);
      });
      const datos = JSON.stringify({ hz, movimiento, choques, separacion, v: e.sistema.speed, vecino: conductor.speed });
      assert.ok(separacion > -.28, datos);
      if (movimiento === 9) {
        assert.equal(choques.length, 0, datos);
        assert.ok(e.sistema.speed > 7.5, datos);
        assert.equal(e.juego.stats.salud, 100);
        assert.ok(!car.danos && !otro.danos);
      } else {
        assert.equal(choques.length, 1, datos);
        assert.ok(Math.abs(choques[0] - (10 - movimiento)) < .65, datos);
        assert.equal(car.danos.ultimo, 'frente');
        assert.equal(otro.danos.ultimo, movimiento < 0 ? 'frente' : 'atras');
        if (movimiento < 0) assert.ok(conductor.speed < .1 && e.sistema.speed <= 0, datos);
        else assert.ok(e.sistema.speed > .5, datos);
      }
    }
  });
}

test('un alcance lento mueve el carro parado y solo emite una vez aunque el cuadro abarque doce subpasos', t => {
  for (const hz of [10, 30, 60, 144]) {
    const car = auto(t), otro = auto(t, { x: -car.length - .01, traffic: true });
    const e = escenario(t, { carro: car, opciones: { fisica: false } }), choques = [];
    e.juego.collisions.setVehicles([car, otro]);
    subir(e);
    e.juego.traffic.vehicles.push({ car: otro, speed: 3 });
    window.addEventListener('vehicle-impact', ev => choques.push(ev.detail.speed));
    manejar(e, .2, entrada(), hz, () => {
      otro.position.x += 3 / hz;
      e.juego.collisions.setVehicles([car, otro]);
    });
    assert.deepEqual(choques, [3], String(hz));
    assert.equal(car.danos.ultimo, 'atras');
    assert.ok(car.position.x > .5 && car.position.x < .8, String(car.position.x));
    assert.equal(e.juego.stats.salud, 100);
  }
});

test('un cuadro largo mantiene el mismo contacto al alcanzar a otro carro justo en el umbral del roce', async t => {
  const medirToque = async pasos => {
    const car = auto(t), otro = auto(t, { x: car.length + .09, traffic: true });
    const e = escenario(t, { carro: car, opciones: { fisica: true } }), choques = [];
    const conductor = { car: otro, speed: 0 };
    e.juego.traffic.vehicles.push(conductor);
    e.juego.collisions.setVehicles([car, otro]);
    const fisica = await alVolante(e);
    manejar(e, .5);
    window.addEventListener('vehicle-impact', ev => choques.push(ev.detail.speed));
    conductor.speed = 8;
    fisica.chasis.setLinvel({ x: 10, y: 0, z: 0 }, true);
    for (const dt of pasos) {
      e.sistema.update(dt, entrada());
      otro.position.x += conductor.speed * dt;
      e.juego.collisions.setVehicles([car, otro]);
    }
    return { choques, v: e.sistema.speed, x: car.position.x };
  };
  const a = await medirToque(Array(10).fill(1 / 60));
  const b = await medirToque([.016, .016, .1, .016, .016, 1 / 6 - .164]);
  assert.equal(a.choques.length, 1, JSON.stringify(a));
  assert.equal(b.choques.length, 1, JSON.stringify(b));
  assert.ok(Math.abs(a.choques[0] - b.choques[0]) < .005 && Math.abs(a.v - b.v) < .005 && Math.abs(a.x - b.x) < .005);
});

test('en reposo Rapier recibe el impacto de lado y por detrás sin saltar por los aires', async t => {
  for (const lateral of [false, true]) {
    const car = auto(t);
    const otro = auto(t, { x: lateral ? .7 : -car.length - .08,
      z: lateral ? (car.length + car.width) / 2 + .075 : 0, traffic: true, yaw: lateral ? Math.PI / 2 : 0 });
    const e = escenario(t, { carro: car, opciones: { fisica: true } }), choques = [];
    const conductor = { car: otro, speed: 0 };
    e.juego.traffic.vehicles.push(conductor);
    e.juego.collisions.setVehicles([car, otro]);
    const fisica = await alVolante(e);
    manejar(e, .55);
    assert.equal(fisica.inmovil, true);
    window.addEventListener('vehicle-impact', ev => choques.push(ev.detail.speed));
    conductor.speed = 10;
    let altura = 0;
    manejar(e, 1.4, entrada(), 60, () => {
      otro.position[lateral ? 'z' : 'x'] += (lateral ? -1 : 1) * conductor.speed / 60;
      e.juego.collisions.setVehicles([car, otro]);
      altura = Math.max(altura, car.position.y);
    });
    assert.equal(choques.length, 1, JSON.stringify(choques));
    assert.ok(Math.abs(choques[0] - 10) < .2);
    assert.ok(altura < .20, String(altura));
    assert.ok((lateral ? -car.position.z : car.position.x) > .15);
    assert.ok(conductor.speed < .05);
  }
});

test('la caja del carro de tráfico también gira al cruzar el carril del jugador en Rapier', async t => {
  const car = auto(t), otro = auto(t, { x: 8, z: 2, traffic: true });
  const e = escenario(t, { carro: car, opciones: { fisica: true } }), impactos = [];
  const conductor = { car: otro, speed: 0 };
  e.juego.traffic.vehicles.push(conductor);
  e.juego.collisions.setVehicles([car, otro]);
  const fisica = await alVolante(e);
  const iniciales = fisica.mundo.bodies.len();
  manejar(e, .5);
  otro.group.rotation.y = Math.PI / 2;
  conductor.speed = .3;
  e.juego.collisions.setVehicles([car, otro]);
  window.addEventListener('vehicle-impact', ev => impactos.push(ev.detail));
  fisica.chasis.setLinvel({ x: 10, y: 0, z: 0 }, true);
  manejar(e, .9, entrada(), 60, () => {
    otro.position.z -= conductor.speed / 60;
    e.juego.collisions.setVehicles([car, otro]);
  });
  assert.equal(impactos.length, 1);
  assert.equal(impactos[0].other, otro);
  assert.ok(car.position.x < 5.5);
  e.juego.collisions.setVehicles([car]);
  manejar(e, .05);
  assert.equal(fisica.mundo.bodies.len(), iniciales - 1);
});

test('el golpe de reversa deja el capó intacto, el roce de parqueo no cuenta y el reposo vuelve sin deriva', t => {
  const car = auto(t), base = posiciones(chapa(car)).slice(), original = chapa(car).geometry;
  const e = escenario(t, { carro: car, estaticas: [caja(2.14, -4, 2.8, 4), caja(-10, -4, -9, 4)], opciones: { fisica: false } });
  subir(e);
  manejar(e, 1, entrada(1));
  assert.equal(chapa(car).geometry, original);
  manejar(e, 2.7, entrada(-1));
  assert.equal(medir(base, chapa(car), x => x > 0), 0);
  assert.ok(medir(base, chapa(car), x => x < 0) > .05);
  assert.equal(e.juego.stats.salud, 100);
  const inicio = chapa(car).rotation.z;
  car.update(.08);
  assert.ok(chapa(car).rotation.z > inicio);
  const pausa = chapa(car).rotation.z;
  car.update(0);
  assert.equal(chapa(car).rotation.z, pausa);
  for (let i = 0; i < 144; i++) car.update(1 / 144);
  assert.ok(Math.abs(chapa(car).rotation.z - inicio) < 1e-6);
});

test('se desprenden por tandas y dejan libre el otro lado de una pared, incluso en un viaducto', t => {
  const car = auto(t), fx = new RastrosChoque(new Scene());
  t.after(() => fx.dispose());
  const contacto = { ...frente(car), x: 2, y: 6, z: -1, nx: -1, nz: 0 };
  const piso = { getMovementGroundHeight: (_x, _z, actual) => actual > 5 ? 6 : 0 };
  fx.emitir(car, contacto, 1);
  fx.update(1 / 120, piso);
  const activas = fx.piezas.filter(p => p.vida > 0);
  const primera = activas.filter(p => !p.espera);
  assert.ok(primera.length >= 5 && primera.length < activas.length);
  assert.ok(new Set(primera.map(p => p.x.toFixed(2))).size > 4);
  assert.ok(activas.some(p => p.vy < 0) && activas.some(p => p.vy > 0));
  for (let i = 0; i < 22; i++) {
    fx.update(.1, piso);
    assert.ok(activas.every(p => p.x <= 2 && p.y >= 6 && !p.espera));
  }
  assert.ok(activas.every(p => p.quieto && p.y <= 6.01 && p.vuelco === 0));
});

test('entre dos carros los restos se abren hacia ambos lados y rebotan lo mismo a 20, 60 y 120 Hz', t => {
  const car = auto(t), otro = auto(t, { x: 4 });
  const contacto = { ...frente(car), x: 2, y: 0, z: 0, nx: -1, nz: 0, otro };
  let base;
  for (const hz of [20, 60, 120]) {
    const fx = new RastrosChoque(new Scene());
    t.after(() => fx.dispose());
    fx.emitir(car, contacto, 1);
    const todas = fx.piezas.filter(p => p.vida > 0);
    assert.ok(todas.some(p => p.vx > 0) && todas.some(p => p.vx < 0));
    for (let j = 0; j < hz * 2; j++) fx.update(1 / hz);
    const finales = todas.map(p => new Vector3(p.x, p.y, p.z));
    base ??= finales;
    assert.ok(todas.every(p => p.quieto));
    assert.ok(finales.every((p, i) => p.distanceTo(base[i]) < 1e-6));
  }
});

test('el vapor queda en el aire al mover el capó y deriva con el viento a la misma cadencia', t => {
  const car = auto(t), contacto = { ...frente(car), x: 2, y: 0, z: 0, nx: -1, nz: 0 };
  function observar(hz, wind) {
    const fx = new RastrosChoque(new Scene());
    t.after(() => fx.dispose());
    car.group.position.z = 0;
    fx.emitir(car, contacto, .95);
    fx.update(1 / hz, null, wind);
    car.group.position.z = 2;
    for (let i = 1; i < hz; i++) fx.update(1 / hz, null, wind);
    assert.equal(fx.nubes.filter(h => h.visible).length, 7);
    assert.ok(fx.nubes[6].position.z - fx.nubes[0].position.z > 1);
    return fx.nubes.filter(h => h.visible).map(h => h.position);
  }
  const base = observar(20, { x: -.5, y: 0 });
  const lento = observar(60, { x: -.5, y: 0 });
  const opuesto = observar(120, { x: .5, y: 0 });
  assert.ok(base.every((p, i) => p.distanceTo(lento[i]) < 1e-6));
  assert.ok(opuesto[0].x - base[0].x > 1);
});

test('los restos se reciclan, caen al suelo, se congelan en pausa y el vapor se disipa', t => {
  const car = auto(t), scene = new Scene(), fx = new RastrosChoque(scene);
  const contacto = { ...frente(car), x: 2.1, y: 0, z: 0, nx: -1, nz: 0 };
  fx.emitir(car, contacto, .18);
  assert.equal(scene.children.length, 0);
  for (let i = 0; i < 15; i++) fx.emitir(car, contacto, .95);
  assert.equal(scene.children.length, 9);
  fx.update(.035);
  assert.ok(fx.restos.visible && fx.nubes.some(n => n.visible));
  const despues = posiciones(fx.restos).slice();
  fx.update(0);
  assert.deepEqual(posiciones(fx.restos), despues);
  for (let i = 0; i < 480; i++) fx.update(1 / 60);
  assert.ok(!fx.restos.visible && fx.nubes.every(n => !n.visible));
  assert.ok(fx.piezas.every(p => p.quieto && p.y >= 0));
  fx.dispose();
  assert.equal(scene.children.length, 0);
});

test('G al volante avisa desde la posición del carro una sola vez por intervalo y nunca durante la transición', t => {
  const e = escenario(t, { carro: auto(t), opciones: { fisica: false } });
  const pitos = [];
  window.addEventListener('car-honk', ev => pitos.push(ev.detail));
  const mando = { ...entrada(), consumePress: tecla => tecla === 'KeyG' };
  subir(e);
  manejar(e, .45, mando);
  assert.equal(pitos.length, 1);
  assert.equal(pitos[0].driver, e.carro);
  assert.equal(pitos[0].x, e.carro.position.x);
  manejar(e, .65, mando);
  assert.equal(pitos.length, 2);
  assert.ok(e.sistema.avisoPito > 0);
  e.sistema.exit();
  manejar(e, .3, mando);
  assert.equal(pitos.length, 2);
});

test('los cuatro intermitentes de emergencia responden al choque y ceden de nuevo a las direccionales', t => {
  const car = auto(t, { traffic: true });
  const { left, right } = car.vehicle.signalMaterials;
  car.recibirChoque(frente(car), .64);
  car.update(.1);
  assert.ok(left.emissiveIntensity > 1 && right.emissiveIntensity > 1);
  car.animateDrive(0, false, { dt: .01, turnSignal: 'left' });
  car.update(.4);
  assert.ok(left.emissiveIntensity < 1 && right.emissiveIntensity < 1);
  for (let i = 0; i < 300; i++) car.update(1 / 60);
  car.animateDrive(0, false, { dt: .1, turnSignal: 'right' });
  assert.ok(left.emissiveIntensity < 1 && right.emissiveIntensity > 1);
});

test('de noche se apaga únicamente el haz del faro hundido, incluso si se chocó de día', t => {
  for (const lado of [-1, 1]) {
    const car = auto(t, { traffic: true }), vecino = auto(t, { traffic: true });
    const luces = car => car.vehicle.beam.material.userData.lucesActivas.toArray();
    vecino.setNight(true);
    if (lado === 1) car.setNight(true);
    const golpe = { ...frente(car), v: .62 * lado, ancho: .1 };
    car.recibirChoque(golpe, 1);
    car.setNight(true);
    assert.deepEqual(luces(car), lado === -1 ? [0, 1, 1, 1] : [1, 0, 1, 1]);
    assert.deepEqual(luces(vecino), [1, 1, 1, 1]);
    assert.equal(car.danos.ultimo, 'frente');
    assert.ok(car.danos.frente > .24);
    assert.equal(car.danos.atras, 0);
    const fisuras = car.group.getObjectByName('Fisuras del vidrio');
    assert.ok(fisuras && posiciones(fisuras).every(Number.isFinite));
    assert.ok(posiciones(fisuras).length >= 48);
    assert.equal(vecino.group.getObjectByName('Fisuras del vidrio'), undefined);
    car.recibirChoque(golpe, .9);
    assert.equal(car.danos.revision, 2);
    assert.equal(fisuras.parent.children.filter(h => h.name === fisuras.name).length, 1);
    assert.deepEqual(luces(car), lado === -1 ? [0, 1, 1, 1] : [1, 0, 1, 1]);
  }
});

for (const fisica of [false, true]) {
  test('un poste bajo un faro hace girar el carro y solo hunde esa esquina en ' + (fisica ? 'Rapier' : 'manejo habitual'), async t => {
    for (const lado of [-1, 1]) {
      const car = auto(t);
      const e = escenario(t, { carro: car, opciones: { fisica } });
      const z = .61 * lado;
      e.juego.collisions.addFallObstacle(24.89, z - .11, 25.11, z + .11, 0, 3, .11);
      const base = posiciones(chapa(car)).slice(), choques = [];
      window.addEventListener('vehicle-impact', evt => choques.push(evt.detail));
      if (fisica) await alVolante(e); else subir(e);
      let rumbo;
      manejar(e, 3.25, entrada(1), 60, () => {
        if (choques.length && rumbo === undefined) rumbo = car.group.rotation.y;
      });
      assert.equal(choques.length, 1);
      assert.ok(Math.abs(choques[0].z - z) < .11, String(choques[0].z));
      assert.equal(car.danos.ultimo, 'frente');
      assert.ok(medir(base, chapa(car), (x, y, z) => z * lado > .48) > .2);
      assert.equal(medir(base, chapa(car), (x, y, z) => z * lado < -.46), 0);
      assert.ok(car.group.rotation.y * lado < -.015, String([rumbo, car.group.rotation.y]));
    }
  });
}

for (const fisica of [false, true]) {
  test('sin espacio para esquivar el vehículo se detiene ante la persona y puede retroceder en ' + (fisica ? 'Rapier' : 'manejo habitual'), async t => {
    for (const hz of [30, 144]) {
      const car = auto(t), e = escenario(t, { carro: car, opciones: { fisica } });
      const avisos = [], reacciones = [];
      const persona = (x, y, z) => ({ person: {}, position: new Vector3(x, y, z), root: { rotation: { y: 0 } },
        hitLean: { kick: dir => reacciones.push(dir) } });
      const bloqueado = persona(11, 0, 0);
      e.juego.world.active.npcs = [persona(4, 5, 0), persona(7, 0, car.width / 2 + .31), bloqueado];
      e.juego.world.active.minds = { emit: (...params) => avisos.push(params) };
      const original = chapa(car).geometry;
      if (fisica) await alVolante(e); else subir(e);
      manejar(e, 3.2, entrada(1), hz, () => {
        assert.ok(car.position.x + car.length / 2 < 11 - .26);
      });
      assert.ok(Math.abs(11 - car.position.x - car.length / 2 - .27) < .015);
      assert.ok(Math.abs(e.sistema.speed) < .1);
      assert.equal(chapa(car).geometry, original);
      assert.equal(avisos.length, 1);
      assert.equal(avisos[0][0], 'choque');
      assert.equal(reacciones.length, 1);
      assert.ok(reacciones[0].x > .98);
      assert.deepEqual(bloqueado.position.toArray(), [11, 0, 0]);
      assert.equal(e.juego.stats.salud, 100);
      manejar(e, 1.4, entrada(-1), hz);
      assert.ok(car.position.x < 7);
    }
  });
}

test('al resbalar contra una pared se conserva el espacio para el peatón de adelante', t => {
  const car = auto(t);
  const pared = caja(-8, car.width / 2 + .001, 12, 4);
  const e = escenario(t, { carro: car, estaticas: [pared], opciones: { fisica: false } });
  subir(e);
  const persona = { person: {}, position: new Vector3(car.length / 2 + .31, 0, 0), root: { rotation: { y: 0 } } };
  e.juego.world.active.npcs = [persona];
  e.sistema.speed = 12;
  e.sistema.velocidadLateral = 1;
  e.sistema.update(1 / 120, entrada());
  assert.ok(car.position.x > .039 && car.position.x < .041, String(car.position.x));
  assert.ok(car.position.z > 0 && car.position.z < .001);
  assert.equal(e.sistema.speed, 0);
  assert.equal(e.sistema.pasoPeatones.ultimo, persona);
});

test('cuando el carro roza de lado, la salida del peatón cubre todo el largo de la puerta y el capó', t => {
  for (const yaw of [0, .54, Math.PI / 2]) {
    const car = auto(t, { yaw }), e = escenario(t, { carro: car, opciones: { fisica: false } });
    subir(e);
    const c = Math.cos(yaw), s = Math.sin(yaw), d = car.width / 2 + .276;
    const mind = { system: { time: 5 }, leaveTalk() {}, aware: { lookAt() {} } };
    e.juego.world.active.npcs = [{ mind, person: {}, position: new Vector3(s * d, 0, c * d), root: { rotation: { y: 0 } } }];
    e.sistema.velocidadLateral = 3;
    e.sistema.update(1 / 120, entrada());
    assert.ok(Math.abs(mind.despejar.halfWidth - car.length / 2) < 1e-7);
    assert.ok(Math.abs(mind.despejar.halfLength - car.width / 2) < 1e-7);
    assert.equal(e.sistema.velocidadLateral, 0);
  }
});

function mantener(tecla, acelerador = 0) {
  let nueva = true;
  return { ...entrada(acelerador), isDown: k => k === tecla, consumePress(k) {
    if (k !== tecla || !nueva) return false;
    nueva = false;
    return true;
  } };
}

async function estacion(t, fisica = false) {
  const { InventorySystem } = await import('../src/systems/InventorySystem.js');
  const { GAS_STATION } = await import('../src/world/bogota/GasStation.js');
  const { ITEMS } = await import('../src/data/items.js');
  const e = escenario(t, { carro: auto(t, { x: 154, z: 100 }), opciones: { fisica } });
  const g = e.juego;
  g.world.active.gasStation = GAS_STATION;
  g.inventory = new InventorySystem();
  g.inventory.add(ITEMS.chatarra, 2);
  g.stats.dinero = 1500;
  g.clock = { lightsOn: true };
  if (fisica) await alVolante(e); else subir(e);
  return e;
}

for (const fisica of [false, true]) test('el taller devuelve la carrocería, las luces y el vidrio al estado original en ' +
  (fisica ? 'Rapier' : 'manejo habitual'), async t => {
  const e = await estacion(t, fisica), car = e.carro, g = e.juego;
  const base = chapa(car).geometry, molduras = car.vehicle.trimMesh.geometry;
  const luces = () => car.vehicle.beam.material.userData.lucesActivas.toArray();
  const antes = luces();
  for (const pago of ['KeyE', 'KeyQ']) {
    car.recibirChoque({ ...frente(car), v: .62, ancho: .08 }, 1);
    assert.notDeepEqual(luces(), antes);
    let privadas = 0;
    const vapor = g.rastrosChoque = { vapor: { car } };
    chapa(car).geometry.addEventListener('dispose', () => privadas++);
    const tecla = mantener(pago);
    manejar(e, .8, tecla);
    assert.ok(e.sistema.taller.avance > .5 && e.sistema.taller.avance < .6);
    assert.equal(privadas, 0);
    manejar(e, .2, entrada());
    assert.equal(e.sistema.taller.avance, 0);
    assert.ok(car.danos?.ultimo);
    manejar(e, 3.6, mantener(pago));
    assert.equal(privadas, 1);
    assert.equal(vapor.vapor, null);
    assert.equal(g.stats.dinero, pago === 'KeyE' ? 1500 : 600);
    assert.equal(g.inventory.count('chatarra'), 1);
    assert.equal(chapa(car).geometry, base);
    assert.equal(car.vehicle.trimMesh.geometry, molduras);
    assert.equal(car.group.getObjectByName('Fisuras del vidrio'), undefined);
    assert.deepEqual(luces(), antes);
    assert.ok(!car.danos);
    assert.equal(car.reparar(), false);
    assert.equal(car._emergencia, 0);
  }
});

test('solo se cobra al terminar un arreglo aceptado, detenido bajo la marquesina y con el pago elegido', async t => {
  const e = await estacion(t), car = e.carro, g = e.juego;
  const sinCobro = () => {
    assert.equal(g.inventory.count('chatarra'), 2);
    assert.equal(g.stats.dinero, 1500);
    assert.ok(car.danos?.ultimo);
  };
  car.recibirChoque(frente(car), .85);
  car.position.z = 88;
  manejar(e, 2, mantener('KeyE'));
  sinCobro();
  car.position.z = 100;
  manejar(e, .8, mantener('KeyE'));
  manejar(e, 1.8, mantener('KeyE', 1));
  sinCobro();
  manejar(e, 1, entrada(0, 0, true));
  car.position.set(154, 0, 100);
  manejar(e, .8, mantener('KeyQ'));
  assert.ok(e.sistema.taller.avance > .4);
  e.sistema.exit();
  assert.equal(e.sistema.taller.avance, 0);
  sinCobro();
  subir(e);
  g.stats.dinero = 100;
  manejar(e, 3, mantener('KeyQ'));
  assert.equal(g.inventory.count('chatarra'), 2);
  assert.ok(car.danos?.ultimo);
  assert.equal(g.stats.dinero, 100);
  g.inventory.clear();
  g.stats.dinero = 1500;
  manejar(e, 2, mantener('KeyE'));
  assert.ok(car.danos?.ultimo);
  assert.equal(g.stats.dinero, 1500);
});
