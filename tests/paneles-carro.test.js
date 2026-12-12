import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Raycaster, Scene, Vector3 } from 'three';
import { LAMP } from '../src/world/bogota/carModels.js';
import { CAR_MODELS, Car } from './helpers/traffic-world.js';
import { alVolante, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

function auto(t, model = 'sedanNoventero', rumbo = 0) {
  const kind = model === 'todoterrenoPatrulla' ? 'police' : model === 'buseta' ? 'buseta' : 'carro';
  const car = new Car(new Scene(), new Vector3(), rumbo, { model, kind, variant: 5 });
  t.after(() => car.dispose());
  return car;
}

const golpe = (car, v = 0, ancho = car.width) => ({ u: car.length / 2, v, a: -1, b: 0, ancho });
const posiciones = mesh => mesh.geometry.attributes.position;

test('la pared hunde ambos extremos y un poste concentra el pliegue al centro en cada modelo', t => {
  for (const model of Object.keys(CAR_MODELS)) {
    const car = auto(t, model), malla = car.vehicle.bodyVisual, original = posiciones(malla);
    const hundir = ancho => {
      car.recibirChoque(golpe(car, 0, ancho), 1);
      const actual = posiciones(malla);
      let extremo = 0;
      for (let i = 0; i < original.count; i++) {
        if (Math.abs(original.getZ(i)) < car.width * .31) continue;
        extremo = Math.max(extremo, original.getX(i) - actual.getX(i));
      }
      assert.ok(car.danos.frente > .3, model);
      assert.ok(car.reparar());
      return extremo;
    };
    assert.ok(hundir(car.width) > hundir(0) + .15, model);
  }
});

test('ni el choque repetido ni el rebote meten chapa en el neumático o doblan las ventanas', t => {
  for (const [model, spec] of Object.entries(CAR_MODELS)) {
    const car = auto(t, model), v = car.vehicle, p = posiciones(v.bodyVisual);
    const cristal = v.group.getObjectByName('Vidrios'), sano = cristal.geometry;
    const ruedas = v.asientosRuedas();
    for (const sentido of [1, -1]) {
      const choque = { ...golpe(car), u: sentido * car.length / 2, a: -sentido };
      for (let i = 0; i < 5; i++) car.recibirChoque(choque, 1);
      car.recibirChoque({ u: 0, v: sentido * car.width / 2, a: 0, b: -sentido, ancho: 1 }, 1);
      car.update(1 / 30);
      assert.equal(cristal.geometry, sano, model);
      const q = posiciones(v.bodyVisual);
      for (const [x, z] of ruedas) {
        for (let i = 0; i < q.count; i++) {
          if (Math.abs(q.getZ(i) - z) >= spec.wheel.width / 2) continue;
          // El radio de rodadura incluye el hombro redondeado del citadino.
          const radioInicial = Math.hypot(p.getX(i) - x, p.getY(i) - spec.r);
          const r = Math.hypot(q.getX(i) - x, q.getY(i) - spec.r);
          assert.ok(r >= Math.min(spec.r, radioInicial) - .005, model + ' rueda ' + x + ', vértice ' + i);
        }
      }
      assert.ok(car.reparar());
      assert.equal(posiciones(v.bodyVisual), p);
    }
  }
});

test('el taller reconoce un golpe en la hoja de la puerta de buseta aunque no toque el esmalte', t => {
  const car = auto(t, 'buseta'), v = car.vehicle, base = v.trimMesh.geometry;
  car.recibirChoque({ u: car.length / 12, v: car.width / 2, a: 0, b: -1, ancho: 0 }, .4);
  assert.equal(car.danos.ultimo, 'derecha');
  assert.ok(car.danos.derecha > .025);
  assert.notEqual(v.trimMesh.geometry, base);
  assert.ok(car.reparar());
  assert.equal(v.trimMesh.geometry, base);
});

test('el parachoques deformado sigue detrás del centro de la placa al golpear de frente o de esquina', t => {
  const rayo = new Raycaster(), centro = new Vector3(), esquina = new Vector3();
  for (const model of Object.keys(CAR_MODELS)) {
    const car = auto(t, model), v = car.vehicle, lamparas = v.group.getObjectByName('Lámparas y placas');
    const { lamp, position } = lamparas.geometry.attributes;
    for (const signo of [1, -1]) {
      const indices = [];
      for (let i = 0; i < lamp.count; i++) {
        if (lamp.getX(i) === LAMP.PLATE && position.getX(i) * signo > car.length / 2 - .28 &&
            Math.abs(position.getZ(i)) < .21) indices.push(i);
      }
      if (model === 'buseta' && signo < 0) continue; // Número pintado, sin placa en el centro.
      assert.equal(indices.length, 4, model);
      for (const z of [0, -.62, .62]) {
        car.recibirChoque({ ...golpe(car, z, z ? 0 : car.width), u: signo * car.length / 2, a: -signo }, 1);
        centro.set(0, 0, 0);
        for (const i of indices) centro.add(esquina.fromBufferAttribute(posiciones(lamparas), i));
        centro.multiplyScalar(.25);
        rayo.ray.origin.set(5 * signo, centro.y, centro.z);
        rayo.ray.direction.set(-signo, 0, 0);
        const primero = rayo.intersectObjects([v.trimMesh, lamparas], false)[0];
        assert.equal(primero?.object === lamparas && lamp.getX(primero.face.a), LAMP.PLATE, model);
        car.reparar();
      }
    }
  }
});

test('se intercambia el tono en el contacto y se quita en el taller sin repintar la flota', t => {
  const a = auto(t), b = auto(t, 'hatchPopular'), vecino = auto(t);
  const punto = (car, lado) => ({ u: 0, v: lado * car.width / 2, a: 0, b: -lado, ancho: .84 });
  const opuesto = punto(b, -1);
  a.recibirChoque({ ...punto(a, 1), otro: b, opuesto }, .92);
  b.recibirChoque(opuesto, .92);
  const sano = vecino.vehicle.bodyVisual;
  assert.equal(sano.material, a.vehicle.bodyVisual.material);
  assert.equal(sano.geometry.attributes.roce, undefined);
  for (const [car, otro, lado] of [[a, b, 1], [b, a, -1]]) {
    const v = car.vehicle, tono = otro.vehicle.bodyVisual.material.color;
    const { roce, position } = v.bodyVisual.geometry.attributes;
    assert.equal(roce.array.byteLength, 4 * position.count);
    let tocados = 0;
    for (let i = 0; i < roce.count; i++) {
      if (!roce.getW(i)) continue;
      tocados++;
      assert.ok(position.getZ(i) * lado > 0 && Math.abs(position.getX(i)) < 1.2);
      assert.ok(Math.abs(roce.getX(i) - tono.r) < .004 && Math.abs(roce.getY(i) - tono.g) < .004 &&
        Math.abs(roce.getZ(i) - tono.b) < .004);
    }
    assert.ok(tocados > 0);
    const moldura = v.trimMesh.geometry.attributes.roce.array.slice();
    car.setPlayerDriver(true);
    car.setPlayerDriver(false);
    assert.deepEqual(v.trimMesh.geometry.attributes.roce.array, moldura);
    assert.ok(car.reparar());
    assert.equal(v.trimMesh.geometry.attributes.roce, undefined);
    assert.equal(v.bodyVisual.geometry.attributes.roce, undefined);
  }
});

test('la vibración es local, se pausa y vuelve al mismo hundimiento al cambiar de ruedas', t => {
  const car = auto(t), v = car.vehicle, original = posiciones(v.bodyVisual);
  const amplitud = intensidad => {
    car.setPlayerDriver(true);
    car.usarSuspensionFisica(true);
    car.recibirChoque(golpe(car, .62, 0), intensidad);
    const p = posiciones(v.bodyVisual), reposo = p.array.slice();
    const resto = posiciones(v.trimMesh).array.slice();
    const danos = { ...car.danos };
    car.update(1 / 30);
    let maximo = 0;
    for (let i = 0; i < p.count; i++) {
      const d = Math.abs(p.getX(i) - reposo[3 * i]);
      if (original.getZ(i) < 0 || original.getX(i) < 0) assert.equal(d, 0);
      maximo = Math.max(maximo, d);
    }
    assert.equal(v.bodyVisual.rotation.z, 0);
    assert.equal(v.bodyVisual.position.y, 0);
    const pausa = p.array.slice();
    car.update(0);
    assert.deepEqual(p.array, pausa);
    car.setPlayerDriver(false);
    car.update(.7);
    assert.deepEqual(p.array, reposo);
    assert.deepEqual(posiciones(v.trimMesh).array.subarray(0, resto.length), resto);
    assert.deepEqual(car.danos, danos);
    const version = p.version;
    car.update(.1);
    assert.equal(p.version, version);
    assert.ok(car.reparar());
    return maximo;
  };
  const leve = amplitud(.4), grave = amplitud(1);
  assert.ok(leve > .001 && grave > .02 && grave > 2 * leve);
});

test('un segundo golpe en pleno rebote deja exactamente el mismo daño que después de asentarse', t => {
  const a = auto(t), b = auto(t);
  for (const car of [a, b]) {
    car.recibirChoque(golpe(car), .78);
    car.update(car === a ? .04 : 1);
    car.recibirChoque(golpe(car, -.5, 0), .6);
  }
  assert.deepEqual(a.danos, b.danos);
  for (const pieza of ['bodyVisual', 'trimMesh']) {
    assert.deepEqual(posiciones(a.vehicle[pieza]).array, posiciones(b.vehicle[pieza]).array);
  }
  for (let i = 0; i < 4; i++) a.update(1 / 120);
  b.update(1 / 30);
  assert.deepEqual(posiciones(a.vehicle.bodyVisual).array, posiciones(b.vehicle.bodyVisual).array);
});

for (const fisica of [false, true]) {
  test('las ruedas exteriores recorren más y el freno de mano bloquea solo las traseras en ' +
      (fisica ? 'Rapier' : 'conducción habitual'), async t => {
    const rumbo = Math.PI - .06, car = auto(t, 'sedanNoventero', rumbo);
    const e = escenario(t, { carro: car, opciones: { fisica } });
    if (fisica) await alVolante(e); else subir(e);
    manejar(e, .5);
    e.sistema.speed = 15;
    e.sistema.chasis?.chasis.setLinvel({ x: 15 * Math.cos(rumbo), y: 0, z: -15 * Math.sin(rumbo) }, true);
    const ruedas = car.vehicle.wheels;
    const giros = () => ruedas.map(rueda => -rueda.rotation.z);
    const libres = giros();
    manejar(e, .25, entrada(0, 1));
    const curva = giros();
    for (const eje of [0, 2]) {
      const interior = curva[eje] - libres[eje], exterior = curva[eje + 1] - libres[eje + 1];
      assert.ok(exterior > interior && interior > 0 && exterior - interior < 3);
    }
    manejar(e, .2, entrada(0, 1, true));
    const bloqueadas = giros();
    manejar(e, .1, entrada(0, 1, true));
    const derrape = giros();
    assert.ok(derrape[0] > bloqueadas[0] && derrape[1] > bloqueadas[1]);
    assert.deepEqual(derrape.slice(2), bloqueadas.slice(2));
    manejar(e, .3, entrada(1));
    const salida = giros();
    assert.ok(salida[2] > derrape[2] && salida[3] > derrape[3]);
  });
}
