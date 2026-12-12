import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Scene, Vector3 } from 'three';
import { CAR_MODELS } from '../src/world/bogota/carModels.js';
import { ROW } from '../src/world/bogota/carLoft.js';
import { getCarGeometry } from '../src/world/bogota/VehicleBody.js';
import { makeVehicle } from '../src/world/bogota/vehicles.js';
import { steeringWheel } from '../src/world/bogota/cabinaCarro.js';
import { AntenasJugador } from '../src/world/bogota/antenaCarro.js';

const modelos = Object.keys(CAR_MODELS);
const tipo = id => id === 'buseta' ? 'buseta' : id === 'todoterrenoPatrulla' ? 'police' : 'carro';
const auto = (t, model, parked = false) => {
  const v = makeVehicle(tipo(model), 3, { beams: false, model, parked });
  t.after(() => v.dispose());
  return v;
};
const posiciones = geo => geo.attributes.position.array;
const cerca = (a, b) => Math.abs(a - b) < 1e-6;

test('desde los ojos se ve la calle por el panorámico y bajo las rodillas hay piso en los dos puestos', t => {
  const material = new MeshBasicMaterial(), transparente = new MeshBasicMaterial({ side: DoubleSide });
  t.after(() => { material.dispose(); transparente.dispose(); });
  for (const id of modelos) {
    const { spec, trim, lamp, glass } = getCarGeometry(id, tipo(id));
    const { interior, driver } = spec;
    const interiorMeshes = [new Mesh(trim, material), new Mesh(lamp, material)];
    const vista = new Raycaster(new Vector3(driver.x + .12, driver.h - .15, driver.z), new Vector3(1, 0, 0));
    assert.ok(vista.intersectObject(new Mesh(glass, transparente), false).length, id);
    assert.equal(vista.intersectObjects(interiorMeshes, false).length, 0, id);
    for (const z of [-driver.z, driver.z]) {
      const piso = new Raycaster(new Vector3(interior.seat + .3, interior.floor + .04, z), new Vector3(0, -1, 0));
      const [hit] = piso.intersectObjects(interiorMeshes, false);
      assert.ok(hit && cerca(hit.point.y, interior.floor - (id === 'buseta' ? 0 : .08)), id);
    }
  }
});

test('el borde inferior del panorámico se une al tablero sin rendijas en toda la curva', t => {
  const material = new MeshBasicMaterial();
  t.after(() => material.dispose());
  for (const id of modelos) {
    const { body, spec, trim, lamp, paint } = getCarGeometry(id, tipo(id));
    const { driver, windshield, windshieldFrit = .03 } = spec;
    const paneles = [trim, lamp, paint].map(g => new Mesh(g, material));
    const ojos = new Vector3(driver.x + .1, driver.h - .15, driver.z);
    const base = body.st(windshield[1] - windshieldFrit);
    for (const lado of [-1, 1]) for (let r = ROW.T2; r < ROW.TC; r++) {
      const a = new Vector3(...body.pos(base, r)), b = new Vector3(...body.pos(base, r + 1));
      for (const u of [.05, .5, .95]) {
        const punto = a.clone().lerp(b, u);
        punto.z *= lado;
        punto.y -= .003; // Tres milímetros por debajo de la arista del vidrio.
        const rayo = new Raycaster(ojos, punto.clone().sub(ojos).normalize(), 0, ojos.distanceTo(punto) + .005);
        assert.ok(rayo.intersectObjects(paneles, false).length, id);
      }
    }
  }
});

test('el aro gira con las manos sin desplazar columna ni tablero, y solo en la instancia conducida', t => {
  for (const id of modelos) {
    const v = auto(t, id), vecino = auto(t, id), base = vecino.trimMesh.geometry;
    const { start, end } = getCarGeometry(id, tipo(id)).batches.trim.wheel;
    const { x, y, z, tilt } = steeringWheel(CAR_MODELS[id].interior);
    const centro = new Vector3(x, y, z), eje = new Vector3(Math.cos(tilt), Math.sin(tilt), 0);
    const original = posiciones(base).slice();
    assert.equal(v.trimMesh.geometry, base);
    v.girarVolante(.51);
    const propia = v.trimMesh.geometry;
    assert.notEqual(propia, base);
    assert.deepEqual(posiciones(base), original);
    assert.deepEqual(posiciones(propia).subarray(0, start * 3), original.subarray(0, start * 3));
    assert.deepEqual(posiciones(propia).subarray(end * 3), original.subarray(end * 3));
    for (let i = start; i < end; i++) {
      const esperado = new Vector3().fromArray(original, i * 3).sub(centro).applyAxisAngle(eje, -.51).add(centro);
      const actual = new Vector3().fromBufferAttribute(propia.attributes.position, i);
      assert.ok(esperado.distanceTo(actual) < 1e-6, id);
    }
    const version = propia.attributes.position.version;
    v.girarVolante(.510001);
    assert.equal(propia.attributes.position.version, version, 'no reenviar cambios imperceptibles');
    assert.equal(v.reparar(), false, 'solo giró');
    let liberada = 0;
    propia.addEventListener('dispose', () => liberada++);
    v.girarVolante(0);
    assert.equal(v.trimMesh.geometry, base);
    assert.equal(liberada, 1);
  }
});

test('girar y chocar comparten una copia de molduras y la reparación respeta la posición de las manos', t => {
  for (const id of ['sedanPopular', 'furgon', 'buseta']) {
    const v = auto(t, id, true), parqueada = v.trimMesh.geometry;
    const { start, end } = getCarGeometry(id, tipo(id)).batches.trim.wheel;
    const aro = () => posiciones(v.trimMesh.geometry).slice(start * 3, end * 3);
    v.separarRuedas(true);
    const sana = v.trimMesh.geometry;
    v.girarVolante(-.45);
    const doblada = v.trimMesh.geometry, girado = aro();
    v.abollar({ u: v.length / 2, v: 0, a: -1, b: 0, ancho: v.width }, 1);
    v.animarAbolladuras(.027);
    v.girarVolante(.4);
    v.animarAbolladuras(.8);
    v.girarVolante(-.45);
    assert.equal(v.trimMesh.geometry, doblada);
    assert.deepEqual(aro(), girado);
    v.girarVolante(0);
    assert.equal(v.trimMesh.geometry, doblada, 'debe conservar el golpe al enderezar');
    assert.notDeepEqual(posiciones(doblada), posiciones(sana), id);
    v.separarRuedas(false);
    v.separarRuedas(true);
    v.girarVolante(-.45);
    assert.equal(v.reparar(), true);
    assert.deepEqual(aro(), girado);
    v.girarVolante(0);
    assert.equal(v.trimMesh.geometry, sana);
    v.separarRuedas(false);
    assert.equal(v.trimMesh.geometry, parqueada);
  }
});

test('el velocímetro usa km/h en ambos sentidos y la aguja conserva su lectura al girar, chocar y reparar', t => {
  for (const id of modelos) {
    const v = auto(t, id), original = v.trimMesh.geometry;
    const { end, dial } = getCarGeometry(id, tipo(id)).batches.trim.wheel;
    const aguja = () => posiciones(v.trimMesh.geometry).slice(end * 3, (end + 4) * 3);
    const punta = () => {
      const p = aguja();
      return { derecha: ((p[8] + p[11]) / 2 - dial.z) / dial.dz, arriba: ((p[7] + p[10]) / 2 - dial.y) / dial.dy };
    };
    assert.ok(punta().derecha < 0 && punta().arriba < 0);
    v.girarVolante(0, 60 / 3.6);
    const { position, normal } = v.trimMesh.geometry.attributes;
    assert.deepEqual(position.updateRanges, [{ start: end * 3, count: 12 }], 'en recta solo se envían los cuatro vértices de la aguja');
    assert.equal(normal.version, 0);
    assert.ok(Math.abs(punta().derecha) < .0001 && punta().arriba > 19, id);
    assert.deepEqual(posiciones(v.trimMesh.geometry).subarray(0, end * 3), posiciones(original).subarray(0, end * 3));
    assert.deepEqual(posiciones(v.trimMesh.geometry).subarray((end + 4) * 3), posiciones(original).subarray((end + 4) * 3));
    v.girarVolante(0, 12);
    const aDoce = aguja();
    assert.ok(punta().derecha < 0 && punta().arriba > 0);
    v.girarVolante(.48, -12);
    assert.deepEqual(aguja(), aDoce);
    v.abollar({ u: v.length / 2, v: 0, a: -1, b: 0, ancho: v.width }, .92);
    v.animarAbolladuras(.04);
    assert.deepEqual(aguja(), aDoce);
    assert.equal(v.reparar(), true);
    assert.deepEqual(aguja(), aDoce);
    v.girarVolante(0);
    assert.equal(v.trimMesh.geometry, original);
  }
});

test('bajo una losa el volante sigue girando en la misma copia con la antena plegada', t => {
  const v = auto(t, 'sedanPopular'), carro = { group: v.group, vehicle: v };
  new Scene().add(carro.group);
  const antenas = new AntenasJugador();
  t.after(() => antenas.liberar());
  v.girarVolante(.2);
  const base = v.trimMesh.geometry, { inicio, fin, y, alto } = base.userData.antena;
  const h = y + alto * .5, { start, end } = getCarGeometry(v.model).batches.trim.wheel;
  const losas = new Set([{ p: new Vector3(-10, h, -10), q: new Vector3(10, h, -10), r: new Vector3(0, h, 10), thickness: .04 }]);
  const distrito = { getFallDeckTriangles: () => losas };
  antenas.actualizar(carro, distrito);
  const plegada = v.trimMesh.geometry;
  const antena = geo => posiciones(geo).slice(inicio * 3, fin * 3);
  assert.notDeepEqual(antena(plegada), antena(base));
  for (const giro of [.4, -.5, .7, -.1]) {
    v.girarVolante(giro);
    antenas.actualizar(carro, distrito);
    assert.equal(v.trimMesh.geometry, plegada);
    assert.deepEqual(posiciones(plegada).slice(start * 3, end * 3), posiciones(base).slice(start * 3, end * 3));
    assert.notDeepEqual(antena(plegada), antena(base));
  }
  v.abollar({ u: v.length / 2, v: 0, a: -1, b: 0, ancho: v.width }, .95);
  antenas.actualizar(carro, distrito);
  const chocada = v.trimMesh.geometry;
  assert.notEqual(chocada, plegada);
  for (const velocidad of [11, 7, 2]) {
    v.girarVolante(.2, velocidad);
    v.animarAbolladuras(1 / 60);
    antenas.actualizar(carro, distrito);
    assert.equal(v.trimMesh.geometry, chocada);
    assert.deepEqual(posiciones(chocada).slice(0, inicio * 3), posiciones(base).slice(0, inicio * 3));
    assert.notDeepEqual(antena(chocada), antena(base));
  }
  antenas.liberar();
  assert.equal(v.trimMesh.geometry, base);
});
