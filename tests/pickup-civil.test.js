import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Raycaster, Vector3 } from 'three';
import { getCarBody } from '../src/world/bogota/VehicleBody.js';
import { makeVehicle } from '../src/world/bogota/vehicles.js';

function pickup() {
  const vehicle = makeVehicle('carro', 11, { model: 'pickup', beams: false });
  vehicle.group.updateMatrixWorld(true);
  return vehicle;
}

const surface = (mesh, origin, direction) => new Raycaster(new Vector3(...origin), new Vector3(...direction))
  .intersectObject(mesh, false)[0]?.point;

test('la toma central del capó y las cuatro aletas tienen relieve en la chapa de la doble cabina', () => {
  const vehicle = pickup(), body = getCarBody('pickup'), paint = vehicle.bodyVisual;
  const scoop = (x, z) => surface(paint, [x, 3, z], [0, -1, 0]).y - body.topY(x, z);
  assert.ok(Math.abs(scoop(1.42, 0)) < .012, 'la toma nace a ras del capó');
  assert.ok(scoop(1.94, 0) > .04, 'la boca sobresale delante');
  assert.ok(Math.abs(scoop(1.94, .34)) < .015, 'el guardabarros queda por fuera de la toma');
  for (const axle of [body.spec.axleR, body.spec.axleF]) {
    for (const side of [-1, 1]) {
      const y = body.spec.archY + body.spec.archR + .034;
      const lip = surface(paint, [axle, y, 2 * side], [0, 0, -side]);
      assert.ok(lip && Math.abs(lip.z) - body.sideZ(axle, y) > .014, 'el hombro estampado sobresale del costado');
    }
  }
  vehicle.dispose();
});

test('en el platón caben objetos en el centro y los dos pasos de rueda ocupan parte de la caja', () => {
  const vehicle = pickup(), body = getCarBody('pickup');
  const trim = vehicle.bodyVisual.children.find(mesh => mesh.name === 'Molduras e interior');
  const floor = (x, z) => surface(trim, [x, 3, z], [0, -1, 0]).y;
  const axle = body.spec.axleR, center = floor(axle, 0);
  assert.ok(body.edge(axle) - center > .35, 'la compuerta encierra un cajón hondo');
  for (const side of [-1, 1]) {
    const arch = floor(axle, side * .66);
    assert.ok(arch - center > .14, 'el revestimiento se levanta sobre la rueda');
    assert.ok(Math.abs(floor(axle - .82, side * .66) - center) < .025, 'el piso recupera el ancho detrás de la rueda');
  }
  vehicle.dispose();
});
