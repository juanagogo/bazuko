import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { getCarGeometry } from '../src/world/bogota/VehicleBody.js';
import { LAMP } from '../src/world/bogota/carModels.js';
import { CarBody, ROW } from '../src/world/bogota/carLoft.js';
import { makeVehicle } from '../src/world/bogota/vehicles.js';

const models = ['citadino', 'sedanPopular'];

test('al cerrar el frente las filas de chapa no se pliegan ni dejan rendija en las piezas en espejo', () => {
  for (const model of models) {
    const { body } = getCarGeometry(model);
    for (let s = 0; s < body.ns; s++) for (let row = ROW.BELT; row < ROW.E; row++) {
      assert.ok(body.y(s, row + 1) >= body.y(s, row) - .00001, `${model}: chapa solapada en estación ${s}, fila ${row}`);
    }
    for (const height of [.40, .55, .67, .73]) assert.equal(body.around('nose', 0, height, .02)[2], 0);
  }
});

test('los parales del citadino y del sedán se inclinan desde el pie de su propia puerta', () => {
  for (const model of models) {
    const { body, spec } = getCarGeometry(model);
    const upperShift = x => {
      const station = body.st(x);
      return body.pos(station, ROW.E)[0] - body.pos(station, ROW.BELT)[0];
    };
    assert.ok(upperShift(spec.windows.at(-1)[0]) < -.07, `${model}: el pilar central cae hacia atrás`);
    assert.ok(upperShift(spec.windows[0][0]) > .10, `${model}: el vidrio trasero se recoge hacia la cabina`);
    const straight = new CarBody({ ...spec, pillarSweep: undefined });
    for (const x of [spec.windshield[1], spec.backlight[0]]) {
      const station = body.st(x);
      assert.deepEqual(body.pos(station, ROW.E), straight.pos(station, ROW.E), `${model}: extremo fijo del panorámico`);
    }
  }
});

test('los extremos de la defensa dejan libre el flanco de las cuatro llantas en la malla dibujada', () => {
  const ray = new THREE.Raycaster();
  for (const model of models) {
    const vehicle = makeVehicle('carro', 1, { model, beams: false });
    vehicle.group.updateMatrixWorld(true);
    assert.equal(getCarGeometry(model, 'taxi').paint, vehicle.bodyVisual.geometry);
    for (const wheel of vehicle.wheels) {
      const { x, y, z } = wheel.parent.position, side = Math.sign(z);
      for (const ratio of [.82, .94, .98]) for (let i = 0; i <= 24; i++) {
        const angle = Math.PI * i / 24, r = vehicle.wheelRadius * ratio;
        ray.ray.origin.set(x + r * Math.cos(angle), y + r * Math.sin(angle), 3 * side);
        ray.ray.direction.set(0, 0, -side);
        const tire = ray.intersectObject(wheel)[0];
        if (!tire) continue;
        const panel = ray.intersectObject(vehicle.bodyVisual, false)[0];
        assert.ok(!panel || panel.distance >= tire.distance - .0004, `${model}: la defensa tapa la rueda en ${ray.ray.origin.x}, ${ray.ray.origin.y}`);
      }
    }
    vehicle.dispose();
  }
});

test('el capacete de cada taxi apoya en la comba del techo y conserva su perfil al encender', () => {
  const signs = models.map(model => {
    const { trim, lamp, body, spec } = getCarGeometry(model, 'taxi');
    const box = new THREE.Box3(), p = new THREE.Vector3();
    for (let i = 0; i < lamp.attributes.position.count; i++) {
      if (lamp.attributes.lamp.getX(i) === LAMP.SIGN) box.expandByPoint(p.fromBufferAttribute(lamp.attributes.position, i));
    }
    const rx = spec.taxiRoofX ?? spec.windshield[0] - .45;
    let contact = 0;
    for (let i = 0; i < trim.attributes.position.count; i++) {
      p.fromBufferAttribute(trim.attributes.position, i);
      if (Math.abs(p.x - rx) < .17 && Math.abs(p.z) > box.max.z && Math.abs(p.y - body.topY(p.x, p.z)) < .005) contact++;
    }
    assert.ok(contact >= 4, `${model}: la peana debe tocar la chapa en ambos extremos`);
    return box.getSize(new THREE.Vector3());
  });
  assert.ok(signs[1].z - signs[0].z > .08, 'el capacete del sedán es más ancho');
  assert.ok(signs[0].y - signs[1].y > .02, 'el del compacto es más alto');
});
