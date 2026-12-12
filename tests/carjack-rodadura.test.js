import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Car } from './helpers/traffic-world.js';
import { alVolante, carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

async function preparar(t, fisica, carro = carroDePrueba()) {
  const e = escenario(t, { carro, opciones: { fisica } });
  if (fisica) await alVolante(e);
  else subir(e);
  manejar(e, .5);
  return e;
}

function velocidad(e, v) {
  e.sistema.speed = v;
  e.sistema.chasis?.chasis.setLinvel({ x: v, y: 0, z: 0 }, true);
}

for (const fisica of [false, true]) {
  const modo = fisica ? 'Rapier' : 'habitual';

  test('desde 54 km/h el piso cambia la frenada y dos ruedas en pasto desvían el carro en ' + modo, async t => {
    async function frenar(tipo, humedad = 0, charco = false) {
      const e = await preparar(t, fisica);
      const barrio = e.juego.world.active;
      barrio.getGroundTypeAt = typeof tipo === 'function' ? tipo : () => tipo;
      if (charco) barrio.streetPuddles = { surfaceAt: () => 1, step() {} };
      e.juego.weather = { wetness: humedad };
      velocidad(e, 15);
      let metros = 0;
      manejar(e, 3.5, entrada(-1), 60, () => { metros = Math.max(metros, e.carro.position.x); });
      e.sistema.reset();
      return metros;
    }
    const seco = await frenar('road'), tierra = await frenar('dirt'), prado = await frenar('grass');
    const mojado = await frenar('road', 1), charco = await frenar('road', 1, true), barro = await frenar('grass', 1);
    assert.ok(seco + .6 < tierra && tierra + .5 < prado);
    assert.ok(mojado + .2 < charco && charco + 2 < barro);
    for (const lado of [-1, 1]) {
      const e = await preparar(t, fisica);
      e.juego.world.active.getGroundTypeAt = (_, z) => z * lado > 0 ? 'grass' : 'road';
      velocidad(e, 15);
      manejar(e, .6, entrada(-1));
      assert.ok(e.carro.group.rotation.y * lado > .005, 'el eje se desvía hacia el asfalto');
      assert.ok(e.sistema.speed > 7.5 && e.sistema.speed < 8.3, 'se frena con las cuatro ruedas');
    }
  });

  test('el pedal carga el eje delantero y Espacio frena más con el trasero en ' + modo, async t => {
    async function pisar(pastoAdelante, mando) {
      const e = await preparar(t, fisica);
      e.juego.world.active.getGroundTypeAt = x => (x > 0) === pastoAdelante ? 'grass' : 'road';
      velocidad(e, 15);
      // El carro avanza un metro. Todavía tiene un eje a cada lado del borde.
      manejar(e, 1 / 15, mando);
      return e.sistema.speed;
    }
    const pedal = entrada(-1), mano = entrada(0, 0, true);
    assert.ok(await pisar(true, pedal) > await pisar(false, pedal) + .05);
    assert.ok(await pisar(false, mano) > await pisar(true, mano) + .1);
  });

  test('al girar con Espacio sale la cola, al soltar se recupera y la trayectoria coincide a 30/60/120 Hz en ' + modo, async t => {
    let referencia;
    for (const hz of [30, 60, 120]) {
      const e = await preparar(t, fisica);
      velocidad(e, 15);
      manejar(e, .6, entrada(0, 1, true), hz);
      const s = e.sistema;
      assert.ok(s.speed > 3 && s.velocidadLateral > 1.5, 'derrape hacia fuera de la curva');
      assert.ok(s._rapidez() < 12 && e.carro.group.rotation.y > .45);
      manejar(e, 1.5, entrada(1), hz);
      assert.ok(s.speed > 9 && Math.abs(s.velocidadLateral) < .2);
      referencia ??= e.carro.position.clone();
      assert.ok(e.carro.position.distanceTo(referencia) < .01);
    }
  });

  test('el capó hundido reduce la aceleración hasta reparar, un roce de pintura no lo hace en ' + modo, async t => {
    const car = new Car(new Scene(), new Vector3(), 0, { model: 'sedanNoventero', variant: 5, kind: 'carro' });
    t.after(() => car.dispose());
    const e = await preparar(t, fisica, car);
    const frente = { u: car.length / 2, v: 0, a: -1, b: 0, ancho: car.width };
    function acelerar() {
      manejar(e, 1.5, entrada(1));
      const v = e.sistema.speed;
      manejar(e, 1.6, entrada(0, 0, true));
      assert.ok(e.sistema._rapidez() < .1);
      return v;
    }
    car.recibirChoque(frente, .25);
    const marcado = acelerar();
    car.recibirChoque(frente, 1);
    const hundido = acelerar();
    assert.ok(hundido > 4 && hundido < marcado * .7, 'puede llegar al taller con menos potencia');
    assert.ok(car.reparar());
    const reparado = acelerar();
    assert.ok(reparado > 9.5 && Math.abs(marcado - reparado) < .03);
  });

  test('el alcance empuja sin catapultar y el golpe de costado gira según dónde pegue en ' + modo, async t => {
    for (const hz of [30, 60, 120]) for (const u of [null, -1.45, 0, 1.45]) {
      const e = await preparar(t, fisica);
      const atras = u === null;
      const otro = carroDePrueba(atras ? { x: -4.27 } : { x: u, z: 3.07, rumbo: Math.PI / 2 });
      otro.traffic = true;
      const conductor = { car: otro, speed: 0 };
      e.juego.traffic.vehicles.push(conductor);
      const ver = () => e.juego.collisions.setVehicles([e.carro, otro]);
      ver();
      manejar(e, .5);
      const impactos = [];
      window.addEventListener('vehicle-impact', ev => impactos.push(ev.detail.speed));
      if (atras) velocidad(e, 6);
      conductor.speed = atras ? 12 : 10;
      let maxima = 0;
      manejar(e, .6, entrada(), hz, () => {
        maxima = Math.max(maxima, e.sistema._rapidez());
        if (atras) otro.position.x += conductor.speed / hz;
        else otro.position.z -= conductor.speed / hz;
        ver();
      });
      assert.equal(impactos.length, 1);
      assert.ok(Math.abs(impactos[0] - (atras ? 6 : 10)) < .15 && conductor.speed < .05);
      if (atras) {
        assert.ok(maxima > 8 && maxima < 11 && e.sistema.speed > 8);
      } else {
        const giro = e.carro.group.rotation.y;
        assert.ok(u ? giro * Math.sign(u) > .12 : Math.abs(giro) < .08);
        assert.ok(e.carro.position.z < -.4 && e.carro.position.z > -2);
      }
      e.sistema.reset();
    }
  });
}
