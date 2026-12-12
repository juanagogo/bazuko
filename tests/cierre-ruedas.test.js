import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { CAR_MODELS } from '../src/world/bogota/carModels.js';
import { getCarGeometry } from '../src/world/bogota/VehicleBody.js';
import { makeVehicle } from '../src/world/bogota/vehicles.js';

test('al ver la rueda opuesta bajo la defensa no hay ranuras entre la cara interior y la banda', t => {
  const material = new MeshBasicMaterial(), rayo = new Raycaster();
  t.after(() => material.dispose());
  for (const id of Object.keys(CAR_MODELS)) {
    const { spec, wheelLeft, wheelRight } = getCarGeometry(id);
    const z = .03 - spec.wheel.width / 2;
    for (const [g, lado] of [[wheelLeft, -1], [wheelRight, 1]]) {
      const rueda = new Mesh(g, material);
      // La banda no se redondea al cerrar el fondo. Se conservan los 22 apoyos
      // del neumático, incluidos los extremos de sus costuras UV.
      const { position, normal, color } = g.attributes;
      const banda = new Set(), tapa = new Set();
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(lado * position.getZ(i) - z) > 1e-6) continue;
        const x = position.getX(i), y = position.getY(i);
        if (color.getW(i) === -2) banda.add(x + '/' + y);
        if (normal.getZ(i) === -lado) tapa.add(x + '/' + y);
      }
      assert.equal(banda.size, 22, id);
      assert.deepEqual(tapa, banda, id);
      // La cara interior debe estar cerrada a medio milímetro del borde de
      // cada cuerda, aunque se mire desde debajo de la carrocería.
      for (let i = 0; i < banda.size; i++) {
        const a = (i + .5) * Math.PI * 2 / banda.size;
        const r = spec.r * Math.cos(Math.PI / banda.size) - .0005;
        rayo.set(new Vector3(r * Math.cos(a), r * Math.sin(a), -lado), new Vector3(0, 0, lado));
        const [toque] = rayo.intersectObject(rueda, false);
        assert.ok(toque && Math.abs(toque.point.z * lado - z) < 1e-6, id + ' arco ' + i);
      }
    }
  }
});

test('el forro de cada paso de rueda conserva su sitio al recibir un alcance, rodar y volver a estacionar', t => {
  for (const model of Object.keys(CAR_MODELS)) {
    const v = makeVehicle('carro', 0, { model, parked: true });
    t.after(() => v.dispose());
    const { trim, batches } = getCarGeometry(model);
    const { start, end } = batches.trim.wheelWells;
    const original = trim.attributes.position.array.subarray(3 * start, 3 * end);
    const juntos = v.trimMesh.geometry;
    assert.ok(original.length > 0, model);
    for (const a of [-1, 1]) {
      const golpe = v.abollar({ u: -a * v.length / 2, v: 0, a, b: 0, ancho: v.width }, 1);
      assert.ok(golpe[a < 0 ? 'frente' : 'atras'] > .3, model);
      for (const avanzar of [true, false]) {
        v.separarRuedas(avanzar);
        v.animarAbolladuras(avanzar ? 1 / 30 : .7);
        const actual = v.trimMesh.geometry.attributes.position.array;
        assert.deepEqual(actual.subarray(3 * start, 3 * end), original, model);
      }
      assert.ok(v.reparar(), model);
      assert.equal(v.trimMesh.geometry, juntos, model);
    }
  }
});

test('la pestaña de la defensa no entra en la banda interior del neumático durante el rebote', t => {
  const material = new MeshBasicMaterial({ side: DoubleSide }), rayo = new Raycaster();
  t.after(() => material.dispose());
  for (const model of Object.keys(CAR_MODELS)) {
    const v = makeVehicle('carro', 0, { model });
    t.after(() => v.dispose());
    const { spec, batches } = getCarGeometry(model);
    const [inicio, fin] = batches.trim.habitaculo;
    const moldura = new Mesh(v.trimMesh.geometry, material);
    const luces = new Mesh(v.group.getObjectByName('Lámparas y placas').geometry, material);
    const mallas = [moldura, luces];
    // Cortes radiales entre los hombros del neumático. La prueba incluye las
    // cuerdas de cada cara, incluso cuando sus vértices caen fuera de la banda.
    rayo.far = spec.r * Math.cos(Math.PI / 22);
    function distancias(sentido) {
      moldura.geometry = v.trimMesh.geometry;
      luces.geometry = v.group.getObjectByName('Lámparas y placas').geometry;
      const valores = [];
      for (const [x, z, lado] of v.asientosRuedas()) {
        if (sentido * x < 0) continue;
        for (const ancho of [.031, .064, spec.wheel.width - .03]) {
          rayo.ray.origin.set(x, spec.r, z + lado * (ancho - spec.wheel.width / 2));
          for (let i = -4; i <= 14; i++) {
            rayo.ray.direction.set(sentido * Math.cos(i * .09), Math.sin(i * .09), 0);
            const contacto = rayo.intersectObjects(mallas, false).find(h =>
              h.object !== moldura || h.faceIndex * 3 < inicio || h.faceIndex * 3 >= fin);
            valores.push(contacto?.distance ?? rayo.far);
          }
        }
      }
      return valores;
    }
    for (const sentido of [1, -1]) {
      const antes = distancias(sentido);
      v.abollar({ u: sentido * v.length / 2, v: 0, a: -sentido, b: 0, ancho: v.width }, 1);
      v.animarAbolladuras(1 / 30);
      const despues = distancias(sentido);
      assert.ok(despues.every((d, i) => d >= antes[i] - 1e-6), model + ' extremo ' + sentido);
      v.reparar();
    }
  }
});

test('el forro del portón no atraviesa el perfil de la chapa ni su defensa al recibir un alcance', t => {
  const rayo = new Raycaster(), blanco = new Vector3(), esquina = new Vector3();
  for (const [model, spec] of Object.entries(CAR_MODELS)) {
    if (!spec.gaps?.hatch) continue;
    const v = makeVehicle('carro', 0, { model });
    t.after(() => v.dispose());
    const { batches, trim } = getCarGeometry(model), { start, end } = batches.trim.hatchLiner;
    const x = trim.attributes.position.getX(start);
    const mallas = [v.trimMesh, v.glassMesh, v.bodyVisual, v.group.getObjectByName('Lámparas y placas'), ...v.wheels];
    v.abollar({ u: -spec.L / 2, v: 0, a: 1, b: 0, ancho: spec.W }, 1);
    const p = v.trimMesh.geometry.attributes.position;
    assert.ok(p.getX(start) - x > .2, model);
    for (const lado of [-1, 1]) {
      rayo.ray.origin.set(x + .54, .93, lado * 2.95);
      for (const u of [.125, .25, .75, .875]) {
        for (const altura of [.04, .25, .5, .75, .94]) {
          const fila = (i, out) => out.fromBufferAttribute(p, i).lerp(esquina.fromBufferAttribute(p, i + 1), u);
          fila(start, blanco).lerp(fila(start + 2, rayo.ray.direction), altura);
          rayo.ray.direction.subVectors(blanco, rayo.ray.origin).normalize();
          const [primero] = rayo.intersectObjects(mallas, false);
          assert.ok(primero && (primero.object !== v.trimMesh || primero.face.a < start || primero.face.a >= end), model);
        }
      }
    }
    assert.ok(v.reparar());
    assert.equal(v.trimMesh.geometry, trim);
    // En el choque de esquina el costado del forro también ha de quedar
    // detrás del stop, incluso en su canto superior, cercano a la ventana.
    const { sideStart, sideEnd } = batches.trim.hatchLiner;
    const inicial = trim.attributes.position;
    for (const lado of [-1, 1]) {
      v.abollar({ u: spec.axleR, v: lado * v.width / 2, a: 0, b: -lado, ancho: 1.79 }, 1);
      const q = v.trimMesh.geometry.attributes.position;
      let cantos = 0;
      for (let i = sideStart; i < sideEnd; i++) {
        if (inicial.getX(i) !== x || inicial.getZ(i) * lado < 0) continue;
        assert.ok((inicial.getZ(i) - q.getZ(i)) * lado > .09, model);
        cantos++;
      }
      assert.equal(cantos, 2, model);
      assert.ok(v.reparar());
    }
  }
});
