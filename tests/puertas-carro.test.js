import test from 'node:test';
import assert from 'node:assert/strict';
import { Raycaster, Scene, Vector3 } from 'three';
import { Car } from '../src/entities/Car.js';
import { CAR_MODEL_IDS } from '../src/world/bogota/carModels.js';
import { getCarBody } from '../src/world/bogota/VehicleBody.js';
import { escenario, entrada, completarTransicion } from './helpers/carjack-fisica.js';

const modelos = CAR_MODEL_IDS.filter(id => id !== 'buseta');
const vehiculo = (modelo, kind = 'carro') => new Car(new Scene(), new Vector3(), 0, { model: modelo, kind, variant: 3 });
const mallas = c => [c.vehicle.bodyVisual, c.vehicle.trimMesh, c.vehicle.glassMesh, c._mirrorMesh];
const originales = c => mallas(c).map(m => m.geometry);

function apertura(car, lado) {
  const { model, bodyVisual, glassMesh } = car.vehicle, body = getCarBody(model);
  const [x0, x1] = body.spec.gaps.doors[0], x = x0 + (x1 - x0) * .42;
  const existe = (m, y) => {
    const origen = new Vector3(x, y, lado * 2), rumbo = new Vector3(0, 0, -lado);
    const rayo = new Raycaster(origen, rumbo, 0, 2 - body.sideZ(x, y) + .08);
    return rayo.intersectObject(m, false).length > 0;
  };
  car.group.updateMatrixWorld(true);
  return [existe(bodyVisual, body.belt(x) - .18), existe(glassMesh, (body.belt(x) + body.edge(x)) / 2)];
}

test('en toda la flota privada y en los taxis gira solo la hoja escogida y se despeja un vano real', () => {
  for (const [modelo, tipo] of [...modelos.map(id => [id]), ['citadino', 'taxi'], ['sedanPopular', 'taxi']]) {
    const car = vehiculo(modelo, tipo), vecino = vehiculo(modelo, tipo);
    const base = originales(car), cuerpo = car.vehicle.bodyVisual;
    const hijos = [...cuerpo.children];
    const manija = car.driverDoorHandle();
    for (const lado of [-1, 1]) {
      assert.deepEqual(apertura(car, lado), [true, true]);
      const random = Math.random;
      let azar = 0, puerta;
      try {
        Math.random = () => { azar++; return .75; };
        puerta = car.abrirPuerta(lado);
        puerta.mover(1);
      } finally { Math.random = random; }
      assert.equal(azar, 0, modelo);
      assert.deepEqual(apertura(car, lado), [false, false], modelo);
      assert.deepEqual(apertura(car, -lado), [true, true], modelo);
      assert.deepEqual(apertura(vecino, lado), [true, true], modelo);
      assert.equal(puerta.pivote.parent, cuerpo);
      assert.ok(puerta.pivote.rotation.y * lado > .92);
      for (const [i, hoja] of puerta.pivote.children.slice(0, 4).entries()) {
        assert.equal(hoja.material, mallas(car)[i].material);
        assert.ok(hoja.geometry.index.count >= 6, modelo);
        assert.ok(hoja.geometry.attributes.position.array.every(Number.isFinite));
        assert.equal(originales(vecino)[i], base[i]);
      }
      if (lado < 0) assert.ok(car.driverDoorHandle().z < manija.z - .4, modelo);
      else assert.ok(car.driverDoorHandle().equals(manija), modelo);
      car.cerrarPuerta();
      assert.deepEqual(cuerpo.children, hijos);
      for (let i = 0; i < base.length; i++) assert.equal(originales(car)[i], base[i]);
    }
    car.dispose(); vecino.dispose();
  }
});

test('la manija de la chapa hundida recorre la bisagra, se conservan los roces y las copias se liberan al cerrar', () => {
  for (const modelo of modelos) for (const lado of [-1, 1]) {
    const car = vehiculo(modelo), v = car.vehicle, nuevo = originales(car);
    const centro = () => car.driverDoorHandle(new Vector3(), lado);
    const antes = centro();
    car.recibirChoque({ u: v.driverHandle.x, v: lado * car.width / 2, a: 0, b: -lado, ancho: .55 }, .92);
    car.update(.65);
    const base = originales(car), punto = centro(), raspones = base[0].attributes.roce;
    assert.ok(punto.distanceTo(antes) > .008, modelo);
    const puerta = car.abrirPuerta(lado);
    const chapa = puerta.pivote.children[0].geometry;
    const bajas = [];
    for (const g of [base[0], chapa, v.bodyVisual.geometry]) g.addEventListener('dispose', () => bajas.push(g));
    const { paint } = v.handleVertex;
    const index = lado < 0 ? v.handleVertex.index : v.handleVertex.opposite;
    const hoja = puerta.pivote.children[paint ? 0 : 1];
    assert.ok(hoja.geometry.index.array.includes(index), modelo);
    if (raspones) assert.deepEqual(chapa.attributes.roce.array.slice(0, raspones.array.length), raspones.array);
    for (const k of [.12, .5, 1, .9, .21]) {
      puerta.mover(k);
      const marca = hoja.localToWorld(new Vector3().fromBufferAttribute(hoja.geometry.attributes.position, index));
      assert.ok(marca.distanceTo(centro()) < 1e-6, modelo);
    }
    const fija = v.bodyVisual.geometry;
    car.cerrarPuerta();
    assert.equal(bajas.length, 2);
    assert.ok(bajas.includes(chapa) && bajas.includes(fija));
    for (const [i, m] of mallas(car).entries()) assert.equal(m.geometry, base[i]);
    assert.ok(punto.distanceTo(centro()) < 1e-6);
    assert.ok(car.reparar());
    for (const [i, m] of mallas(car).entries()) assert.equal(m.geometry, nuevo[i]);
    car.dispose();
  }
});

test('un muro limita el recorrido sin desarmar el otro costado ni volver a dibujar un espejo ausente', () => {
  const car = vehiculo('pickup');
  car.mirrors[0].visible = false;
  const base = originales(car);
  const puerta = car.abrirPuerta(-1, (_x, z) => z < -car.width / 2 - .46);
  puerta.mover(1);
  assert.ok(puerta.giro > 0 && puerta.giro < .65);
  assert.equal(puerta.pivote.children[3].visible, false);
  assert.equal(car.abrirPuerta(1, () => true), null);
  assert.equal(puerta.pivote.parent, null);
  for (const [i, m] of mallas(car).entries()) assert.equal(m.geometry, base[i]);
  car.dispose();
});

function fixture(t, modelo = 'citadino') {
  const carro = vehiculo(modelo);
  t.after(() => carro.dispose());
  const f = escenario(t, { carro, opciones: { fisica: false } });
  const sonidos = [];
  f.juego.audio = { playCarDoor(c, estado) { assert.equal(c, carro); sonidos.push(estado); } };
  return { ...f, sonidos };
}

test('subir y bajar con distintas frecuencias conserva sonido, asiento y cierre antes de conducir', t => {
  for (const fps of [24, 30, 60, 120, 144]) {
    const { sistema, juego, carro, sonidos } = fixture(t, 'sedanPopular');
    const paso = 1 / fps;
    const avanzar = () => {
      let maximo = 0, tiempo = 0;
      while (sistema.transition && tiempo < 3) {
        sistema.update(paso, entrada());
        carro.update(paso, juego.player.position);
        tiempo += paso;
        if (carro.puerta) {
          maximo = Math.max(maximo, Math.abs(carro.puerta.pivote.rotation.y));
          assert.equal(carro.marker.visible, false);
        }
      }
      assert.ok(maximo > 1);
      assert.equal(carro.puerta, null);
      assert.equal(sistema.transition, null);
      return tiempo;
    };
    sistema.enter({ car: carro });
    assert.ok(avanzar() < 1.85);
    assert.equal(carro.vehicle.wheels.length, 4);
    assert.equal(juego.player.root.visible, false);
    assert.equal(sistema.exit(), true);
    assert.ok(avanzar() < 1);
    assert.equal(carro.vehicle.wheels.length, 0);
    assert.equal(juego.player.root.visible, true);
    assert.deepEqual(sonidos, ['open', 'close', 'open', 'close']);
  }
});

test('reset, un golpe al salir y la descarga no dejan partes del carro ni sonidos pendientes', t => {
  for (const fase of ['grab', 'slip', 'close', 'stepOut', 'golpe', 'descarga']) {
    const { sistema, juego, carro, sonidos } = fixture(t);
    const base = originales(carro);
    sistema.enter({ car: carro });
    if (['stepOut', 'golpe', 'descarga'].includes(fase)) {
      completarTransicion({ sistema });
      sistema.exit();
    } else {
      for (let i = 0; i < 150 && (!carro.puerta || sistema.transition?.phase !== fase); i++) sistema.update(1 / 60, entrada());
    }
    const pivote = carro.puerta.pivote;
    if (fase === 'descarga') carro.dispose();
    else if (fase === 'golpe') {
      juego.player.isStunned = true;
      sistema.update(1 / 60, entrada());
    } else sistema.reset();
    assert.equal(carro.puerta, null);
    assert.equal(pivote.parent, null);
    assert.equal(sonidos.at(-1), 'open');
    for (const [i, m] of mallas(carro).entries()) assert.equal(m.geometry, base[i]);
  }
});
