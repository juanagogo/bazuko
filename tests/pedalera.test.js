import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Matrix4, Ray, Scene, Triangle, Vector3 } from 'three';
import { Car } from '../src/entities/Car.js';
import { Batch } from '../src/world/bogota/carParts.js';
import { cabinFirewall } from '../src/world/bogota/cabinaCarro.js';
import { getCarGeometry } from '../src/world/bogota/VehicleBody.js';

// Ubicar en la moldura los triángulos del cortafuegos, incluidos los del
// abanico superior. Al chocar se consultan en la copia local del vehículo.
function cortafuegos(geo) {
  const { body, spec, trim, batches } = geo, { interior } = spec;
  const lote = new Batch();
  cabinFirewall(lote, body, interior.front ?? spec.windshield[1] - .03, interior.floor - .08);
  const { start, end } = batches.trim.pedalera;
  assert.equal(end - start, lote.pedalera.end);
  const p = trim.attributes.position.array;
  assert.deepEqual(p.subarray(3 * start, 3 * (start + lote.count)), Float32Array.from(lote.P));
  const indices = lote.I.map(i => i + start);
  return posicion => {
    const caras = [];
    for (let i = 0; i < indices.length; i += 3) {
      const t = new Triangle().setFromAttributeAndIndices(posicion, indices[i], indices[i + 1], indices[i + 2]);
      caras.push({ t, caja: new Box3().setFromPoints([t.a, t.b, t.c]) });
    }
    return caras;
  };
}

// Dos superficies se pueden cruzar aun si ningún vértice cae sobre la otra.
// Medir las aristas de cada una contra los triángulos de la opuesta.
const rayo = new Ray(), punto = new Vector3();
function atraviesa({ a, b, c }, cara) {
  function corta(inicio, fin) {
    rayo.origin.copy(inicio);
    rayo.direction.subVectors(fin, inicio);
    return rayo.intersectTriangle(cara.a, cara.b, cara.c, false, punto) &&
      punto.distanceToSquared(inicio) <= rayo.direction.lengthSq();
  }
  return corta(a, b) || corta(b, c) || corta(c, a);
}

function comprobarCruces({ index, attributes }, caras, etiqueta, local, techo = Infinity) {
  const cara = new Triangle(), limites = new Box3();
  for (let i = 0; i < index.count; i += 3) {
    cara.setFromAttributeAndIndices(attributes.position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
    const puntos = [cara.a, cara.b, cara.c];
    if (local) for (const p of puntos) p.applyMatrix4(local);
    limites.setFromPoints(puntos);
    for (const { t, caja } of caras) {
      if (!limites.intersectsBox(caja)) continue;
      // El borde superior sí se une al marco del vidrio, sobre el tablero.
      if (atraviesa(cara, t) || atraviesa(t, cara)) assert.ok(punto.y >= techo, etiqueta + ' en ' + punto.toArray());
    }
  }
}

function comprobarGiro(car, caras, giro) {
  const { bodyVisual, frontWheelPivots, wheels } = car.vehicle;
  for (const pivote of frontWheelPivots) pivote.rotation.y = giro;
  car.group.updateMatrixWorld(true);
  const inversa = bodyVisual.matrixWorld.clone().invert();
  for (const m of wheels.filter(r => r.userData.front)) {
    const local = new Matrix4().multiplyMatrices(inversa, m.matrixWorld);
    comprobarCruces(m.geometry, caras, car.vehicle.model + ' giro ' + giro, local);
  }
}

function comprobarCierre(caras, model) {
  // Las caras con distinto acabado tienen índices distintos. Comparar las
  // posiciones reales, también cuando el borde exterior ya se ha doblado.
  const bordes = new Set();
  for (const { t: { a, b, c } } of caras) {
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const clave = [u.toArray().join(), v.toArray().join()].sort().join('/');
      if (bordes.has(clave)) bordes.delete(clave);
      else bordes.add(clave);
    }
  }
  // Quedan solo las aristas del contorno. En el furgón la base sigue los
  // dos resaltos y la coronación sigue las ocho cuerdas del parabrisas.
  assert.equal(bordes.size, model === 'buseta' ? 8 : 17, model + ' rendija dentro del panel');
}

for (const model of ['buseta', 'furgon']) test(model + ' conserva el hueco de los pies al girar, chocar y reparar', t => {
  const geo = getCarGeometry(model), { spec, trim, batches } = geo;
  const panel = cortafuegos(geo), antes = trim.attributes.position;
  const { pedalera, pisoPedalera } = batches.trim;
  assert.equal(Boolean(pisoPedalera), model === 'furgon');
  for (const choque of ['frontal', 'esquina', 'lateral']) {
    const kind = model === 'buseta' ? 'buseta' : 'carro';
    const car = new Car(new Scene(), new Vector3(), 0, { kind, model, traffic: true, variant: 1 });
    t.after(() => car.dispose());
    const { trimMesh, bodyVisual, wheels } = car.vehicle;
    assert.equal(wheels.filter(r => r.userData.front).length, 2);
    const chapa = bodyVisual.geometry;
    const golpe = {
      frontal: { u: car.length / 2, v: 0, a: -1, b: 0 },
      esquina: { u: car.length / 2, v: -car.width * .27, a: -1, b: .18 },
      lateral: { u: spec.interior.dash, v: -car.width / 2, a: 0, b: 1 }
    }[choque];
    let desplazamiento = 0;
    for (const dt of [0, .017, .035, .05, .08, .38]) {
      if (dt) car.update(dt);
      const p = trimMesh.geometry.attributes.position, caras = panel(p);
      comprobarCierre(caras, model);
      comprobarCruces(bodyVisual.geometry, caras, model + ' chapa ' + choque, null, spec.interior.belt);
      for (const giro of [-.54, 0, .54]) comprobarGiro(car, caras, giro);
      for (const tramo of [pedalera, pisoPedalera].filter(Boolean)) {
        let fijos = 0;
        for (let i = tramo.start; i < tramo.end; i++) {
          const delta = new Vector3().fromBufferAttribute(p, i).distanceTo(new Vector3().fromBufferAttribute(antes, i));
          if (Math.abs(antes.getZ(i)) <= tramo.inner + 1e-6) {
            fijos++;
            assert.equal(delta, 0, model + ' apoyo desplazado en ' + i);
          } else if (tramo === pedalera) desplazamiento = Math.max(desplazamiento, delta);
        }
        assert.equal(fijos, tramo === pisoPedalera ? 8 : model === 'furgon' ? 20 : 2);
      }
      if (!dt) car.recibirChoque({ ...golpe, ancho: car.width }, 1);
    }
    assert.ok(desplazamiento > .03, 'cede el borde exterior junto al golpe');
    assert.notEqual(bodyVisual.geometry, chapa);
    if (choque === 'esquina') {
      // La sucesión de golpes pliega la esquina hacia el eje delantero.
      for (let i = 0; i < 4; i++) {
        car.recibirChoque({ ...golpe, ancho: car.width }, 1);
        car.update(.04);
      }
      const caras = panel(trimMesh.geometry.attributes.position);
      comprobarCierre(caras, model);
      comprobarCruces(bodyVisual.geometry, caras, model + ' tras otro choque', null, spec.interior.belt);
      for (const giro of [-.54, 0, .54]) comprobarGiro(car, caras, giro);
    }
    assert.ok(car.reparar());
    assert.equal(trimMesh.geometry, trim);
    assert.equal(bodyVisual.geometry, chapa);
  }
});
