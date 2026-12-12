import { Vector3 } from 'three';
import { distanceToCarBody, pathToDriverDoor } from './boardingPath.js';

// Solo al dejar el carro. El nodo peatonal más cercano puede quedar debajo
// de la carrocería. Volvemos a enlazar la misma ruta después de ese nodo.
export function walkFromDoor(car, from, path, groundAt) {
  if (!car?.position || !car.group?.rotation || car._disposed || path.length < 2 ||
      distanceToCarBody(from, car) > 2) return path;
  const floor = from.y ?? car.position.y ?? 0;
  const door = new Vector3(from.x, floor, from.z);
  const h = car.group.rotation.y, s = Math.sin(h), c = Math.cos(h);
  const offset = (from.x - car.position.x) * s + (from.z - car.position.z) * c;
  const side = offset < 0 ? -1 : 1;
  // El GPS se actualiza ya en el primer cuadro de la animación de salida,
  // cuando los pies todavía van desde la puerta hasta el lugar libre.
  const gap = Math.abs(offset) - car.width / 2;
  if (gap > 0 && gap < .4) {
    door.x += s * side * (.7 - gap);
    door.z += c * side * (.7 - gap);
  }
  let remaining = car.length + 3, hit = -1, a = door;
  const sample = new Vector3();
  for (let i = 1; i < path.length && remaining > 0; i++) {
    const b = path[i], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(len / .16));
    for (let n = 1; n <= steps && len * n / steps <= remaining; n++) {
      sample.set(a.x + dx * n / steps, floor, a.z + dz * n / steps);
      if (distanceToCarBody(sample, car) < .38 || groundAt(sample.x, sample.z, floor) === null) {
        hit = i;
        break;
      }
    }
    remaining -= len;
    a = b;
  }
  if (hit < 0) return path;

  // Recorrer al revés el rodeo del abordaje. La puerta que se usó al salir
  // puede ser la del pasajero. Solo se necesita el giro horizontal, sin
  // crear objetos de escena cuyo identificador consume el azar de la partida.
  const position = car.position;
  const group = {
    rotation: { y: h },
    localToWorld(p) { return p.set(position.x + c * p.x + s * p.z, floor, position.z - s * p.x + c * p.z); }
  };
  const shape = { group, position, length: car.length, width: car.width, vehicle: { driverDoor: { side } } };
  const target = new Vector3(path[hit].x, floor, path[hit].z);
  // Un segmento suavizado puede cruzar toda la manzana. Solo se recompone
  // la parte próxima al carro y se conserva la continuación a pie.
  const span = target.distanceTo(door);
  const long = span > car.length + 2;
  if (long) target.lerpVectors(door, target, (car.length + 2) / span);
  const route = pathToDriverDoor(shape, target, door, groundAt);
  if (!route) return null;
  route.reverse();
  if (long) route.push(target);
  return [...route.map(({ x, z }) => ({ x, z })), ...path.slice(hit)];
}
