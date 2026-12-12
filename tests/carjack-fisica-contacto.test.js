import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Bogota, Car } from './helpers/traffic-world.js';
import { alVolante, caja, carroDePrueba, entrada, escenario, manejar } from './helpers/carjack-fisica.js';
import { viaductSurface } from '../src/world/bogota/ColpatriaViaduct.js';

async function arrancar(escena, velocidad = 15) {
  const fisica = await alVolante(escena);
  manejar(escena, .5);
  escena.sistema.speed = velocidad;
  fisica.chasis.setLinvel(fisica.frente.clone().multiplyScalar(velocidad), true);
  const impactos = [];
  window.addEventListener('vehicle-impact', evento => impactos.push(evento.detail));
  return { fisica, impactos };
}

function solape(fisica, entrada) {
  const obstaculo = fisica.obstaculos.get(entrada).colisionador;
  return -(obstaculo.contactCollider(fisica.caja, 0)?.distance ?? 0);
}

// Medir la chapa transformada antes y después de abollarla. Una caja
// sin penetración por sí sola no garantiza que el capó quede a la vista.
function extremo(carro, sentido) {
  carro.group.updateMatrixWorld(true);
  const panel = carro.vehicle.bodyVisual, vertices = panel.geometry.attributes.position;
  const punto = new Vector3();
  let limite = -Infinity;
  for (let i = 0; i < vertices.count; i++) {
    punto.fromBufferAttribute(vertices, i).applyMatrix4(panel.matrixWorld);
    limite = Math.max(limite, sentido * punto.x);
  }
  return sentido * limite;
}

test('a velocidad máxima la chapa toca el muro o el estacionado sin hundirse un paso completo', async t => {
  const cara = 4.775;
  for (const contraCarro of [true, false]) for (const hz of [30, 60, 120]) {
    const modelo = model => new Car(new Scene(), new Vector3(), 0, { kind: 'carro', model, variant: 3 });
    const carro = modelo('sedanDeportivo'), otro = contraCarro ? modelo('hatchPopular') : null;
    const muro = caja(cara, -20, cara + .2, 20, 0, 4);
    const e = escenario(t, { carro, estaticas: otro ? [] : [muro] });
    const c = e.juego.collisions;
    if (otro) {
      otro.position.x = cara + otro.length / 2;
      e.juego.cars.push(otro);
    }
    c.setVehicles(e.juego.cars);
    const { fisica, impactos } = await arrancar(e);
    const acelerar = entrada(1);
    let maxPanel = -Infinity, maxFisico = 0;
    for (let i = 0; i < hz / 2; i++) {
      c.setVehicles(e.juego.cars);
      e.sistema.update(1 / hz, acelerar);
      carro.update(1 / hz, null);
      otro?.update(1 / hz, null);
      maxFisico = Math.max(maxFisico, solape(fisica, otro ? c.dynamicColliders[1] : muro));
      if (carro.position.x > 2) maxPanel = Math.max(maxPanel, extremo(carro, 1) - (otro ? extremo(otro, -1) : cara));
    }
    assert.ok(maxFisico < .021, `${hz} Hz, chasis a ${maxFisico} m`);
    assert.ok(maxPanel > -.2 && maxPanel < .03, `${hz} Hz, chapa a ${maxPanel} m`);
    assert.equal(impactos.length, 1);
    assert.ok(Math.abs(impactos[0].x - cara) < .03 && impactos[0].speed > 11.5);
    assert.equal(e.juego.stats.salud, 95);
    assert.ok(carro.danos?.ultimo && (!otro || otro.danos?.ultimo));
    e.sistema.reset();
    carro.dispose();
    otro?.dispose();
  }
});

test('la rampa real de Colpatria mantiene la cota de apoyo al frenar contra una cara vertical', async t => {
  const ciudad = new Bogota();
  ciudad.map = ciudad._layout();
  const cara = 34.8, muro = caja(70, cara, 80, cara + .28, viaductSurface(75, cara), 12);
  const carro = carroDePrueba({ x: 75, z: 10, y: .02, rumbo: -Math.PI / 2 });
  const e = escenario(t, { carro, estaticas: [muro], suelo: ciudad.getMovementGroundHeight.bind(ciudad) });
  const { fisica, impactos } = await arrancar(e);
  let pico = 0, altura = 0;
  manejar(e, 2, entrada(1), 60, () => {
    const { x, y, z } = carro.position;
    altura = Math.max(altura, y);
    if (z < 30) return;
    const profundidad = solape(fisica, muro);
    if (profundidad > 0) assert.ok(Math.abs(y - viaductSurface(x, z)) < .12);
    pico = Math.max(pico, profundidad);
  });
  assert.ok(altura > 5.8 && pico > 0 && pico < .021);
  assert.equal(impactos.length, 1);
  assert.equal(e.juego.stats.salud, 95);
});

test('un poste cilíndrico frena el carro y la reversa oblicua conserva la tangente del muro', async t => {
  for (const reversa of [true, false]) {
    const muro = caja(-5, -14, -4.8, 14), rumbo = reversa ? .42 : 0;
    const carro = carroDePrueba({ rumbo });
    const e = escenario(t, { carro, estaticas: reversa ? [muro] : [] }), c = e.juego.collisions;
    if (!reversa) c.addFallObstacle(4.89, -.14, 5.17, .14, 0, 3, .14);
    const solido = reversa ? muro : c.queryFallObstacles(4, -1, 6, 1)[0];
    const { fisica, impactos } = await arrancar(e, reversa ? -5 : 15);
    let inicio, pico = 0, recorrido = 0;
    manejar(e, 1.5, entrada(reversa ? -1 : 1), 60, () => {
      const profundidad = solape(fisica, solido);
      pico = Math.max(pico, profundidad);
      if (profundidad > 0) inicio ??= carro.position.z;
      if (inicio != null) recorrido = Math.max(recorrido, carro.position.z - inicio);
    });
    assert.ok(pico > 0 && pico < .021);
    assert.equal(impactos.length, 1);
    if (reversa) assert.ok(recorrido > .06 && e.juego.stats.salud === 100);
    else assert.ok(Math.abs(carro.group.rotation.y) < .01 && e.juego.stats.salud === 95);
  }
});

test('un muro en la otra planta no causa frenada ni cambia el apoyo', async t => {
  const suelo = (_x, _z, y) => y > 1.5 ? 2.55 : 0;
  for (const y of [0, 2.55]) {
    const carro = carroDePrueba({ y });
    const muro = caja(4.89, -4, 5.09, 4, y ? 0 : 2.55, y ? 2 : 4);
    const e = escenario(t, { carro, suelo, estaticas: [muro] });
    const { impactos } = await arrancar(e);
    manejar(e, 1, entrada(1), 60, () => {
      assert.ok(Math.abs(carro.position.y - y) < .03 && e.sistema.speed > 14.9);
    });
    assert.ok(carro.position.x > 14.9);
    assert.equal(impactos.length, 0);
  }
});

test('distingue la esquina cruzada en un paso del roce de costado de un centímetro', async t => {
  for (const z of [-1.7, 1.7, 1.79]) for (const hz of [30, 60, 120]) {
    const e = escenario(t), c = e.juego.collisions;
    const { fisica, impactos } = await arrancar(e, 10);
    const otro = carroDePrueba({ x: 7, z });
    e.juego.cars.push(otro);
    const rodar = entrada();
    for (let i = 0; i < hz * 2; i++) {
      c.setVehicles(e.juego.cars);
      e.sistema.update(1 / hz, rodar);
      if (fisica.obstaculos.has(c.dynamicColliders[1])) {
        assert.ok(solape(fisica, c.dynamicColliders[1]) < .021);
      }
    }
    if (z === 1.79) {
      assert.equal(impactos.length, 0);
      assert.equal(otro.position.x, 7);
      assert.ok(e.carro.position.x > 15 && e.juego.stats.salud === 100);
    } else {
      assert.equal(impactos.length, 1);
      assert.ok(otro.group.rotation.y * z < -.05 && e.carro.position.z * z < -.05);
      assert.ok(otro.position.x > 7.1 && e.carro.position.x < 4);
    }
  }
});

test('un roce inicial al aparcar permite pasar de lado o separarse con S sin mover al vecino', async t => {
  for (const lateral of [false, true]) for (const hz of [30, 60, 120]) {
    const e = escenario(t);
    const { impactos } = await arrancar(e, 0);
    const otro = carroDePrueba(lateral ? { z: 1.798 } : { x: 4.19 });
    const origen = otro.position.clone();
    e.juego.cars.push(otro);
    const avanzar = entrada(1), salir = entrada(-1);
    for (let i = 0; i < hz * 1.5; i++) {
      e.juego.collisions.setVehicles(e.juego.cars);
      e.sistema.update(1 / hz, lateral || i < hz * .45 ? avanzar : salir);
      assert.deepEqual(otro.position, origen);
    }
    assert.ok(lateral ? e.carro.position.x > 6 : e.carro.position.x < -2);
    assert.equal(impactos.length, 0);
    assert.equal(e.sistema.empujeParqueados.activos.size, 0);
  }
});
