import { Vector3 } from 'three';

/** Distancia horizontal desde un punto hasta la carrocería orientada de un carro. */
export function distanceToCarBody(point, car) {
  const h = car.group.rotation.y, fx = Math.cos(h), fz = -Math.sin(h);
  const dx = point.x - car.position.x, dz = point.z - car.position.z;
  const along = dx * fx + dz * fz, side = -dx * fz + dz * fx;
  return Math.hypot(Math.max(0, Math.abs(along) - car.length / 2), Math.max(0, Math.abs(side) - car.width / 2));
}

const horizontal = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

/** Camina directo si cabe. Desde el otro lado compara el paso por el capó y por el baúl. */
export function pathToDriverDoor(car, from, door, groundAt) {
  const clearance = Math.max(.12, Math.min(.4, distanceToCarBody(from, car), distanceToCarBody(door, car)) - .01);
  const point = new Vector3();
  function clear(points) {
    let previous = from, y = from.y;
    for (const next of points) {
      const samples = Math.max(1, Math.ceil(horizontal(previous, next) / .16));
      for (let i = 1; i <= samples; i++) {
        point.lerpVectors(previous, next, i / samples);
        if (distanceToCarBody(point, car) < clearance) return false;
        y = groundAt(point.x, point.z, y);
        if (y === null) return false;
      }
      previous = next;
    }
    return true;
  }
  if (clear([door])) return [door];

  const side = car.vehicle?.driverDoor?.side ?? -1;
  const halfWidth = car.width / 2 + .46, halfLength = car.length / 2 + .46;
  let shortest = Infinity, best = null;
  for (const end of [-halfLength, halfLength]) {
    const passenger = car.group.localToWorld(new Vector3(end, 0, -side * halfWidth));
    const driver = car.group.localToWorld(new Vector3(end, 0, side * halfWidth));
    // Quien ya está al frente del capó puede ir a la segunda esquina directamente.
    for (const route of [[driver, door], [passenger, driver, door]]) {
      let length = 0, previous = from;
      for (const next of route) { length += horizontal(previous, next); previous = next; }
      if (length < shortest && clear(route)) { shortest = length; best = route; }
    }
  }
  return best;
}
