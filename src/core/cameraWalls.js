import { Box3, Vector3 } from 'three';
import { smoothstep } from '../character/jumpMotion.js';

const local = new Vector3(), axis = new Vector3(), bounds = new Box3();

// Distancia a una cara de entrada. Al pasar de lado por una esquina la vista
// empieza a recogerse antes de que el rayo central toque la arista. En plena
// cara manda siempre la distancia de contacto, incluso en un cuadro largo.
function face(distance, reach, t, a, b, minA, maxA, minB, maxB, width, vertical) {
  if (!(t >= 0 && t < reach + .05)) return distance;
  const side = Math.max(minA - a, a - maxA, 0);
  const edge = Math.max(minB - b, b - maxB, 0);
  const stop = Math.max(0, t - .05);
  if (side === 0 && edge === 0) return Math.min(distance, stop);
  // Una pared paralela al viajero o un bordillo por debajo de la vista
  // no deben acercar la cámara al cuerpo al avanzar junto a ellos.
  width = Math.min(width, t * 1.85);
  if (side >= width || edge >= (vertical ? .25 : width)) return distance;
  const fade = smoothstep(0, 1, Math.max(side / width, edge / (vertical ? .25 : width)));
  return Math.min(distance, stop + (reach - stop) * fade);
}

export function wallDistance(origin, direction, reach, margin, approach, collisions, corte = 0) {
  const endX = origin.x + direction.x * reach, endZ = origin.z + direction.z * reach;
  const pad = approach + margin;
  const nearby = collisions?.queryStatic?.(Math.min(origin.x, endX) - pad, Math.min(origin.z, endZ) - pad,
    Math.max(origin.x, endX) + pad, Math.max(origin.z, endZ) + pad) ?? collisions?.colliders ?? [];
  let distance = reach;
  for (const { box, obb, cambuche } of nearby) {
    if (cambuche && corte >= 1) continue;
    const previa = distance;
    let p = origin, d = direction;
    if (obb) {
      // La caja mundial de una baranda inclinada también ocupa parte del
      // carril. Hacer la prueba en sus ejes reales, como al mover el carro.
      p = local.subVectors(origin, obb.center).applyQuaternion(obb.inverse);
      d = axis.copy(direction).applyQuaternion(obb.inverse);
      bounds.min.copy(obb.halfSize).negate();
      bounds.max.copy(obb.halfSize);
    } else bounds.copy(box);
    const { min, max } = bounds.expandByScalar(margin);
    if (bounds.containsPoint(p)) {
      if (!cambuche || !corte) return 0;
      distance = Math.min(distance, corte * reach);
      continue;
    }
    if ((d.y >= 0 && p.y >= max.y) || (d.y <= 0 && p.y <= min.y)) continue;
    if (d.x) {
      const t = ((d.x > 0 ? min.x : max.x) - p.x) / d.x;
      distance = face(distance, reach, t, p.z + d.z * t, p.y + d.y * t, min.z, max.z, min.y, max.y, approach, true);
    }
    if (d.z) {
      const t = ((d.z > 0 ? min.z : max.z) - p.z) / d.z;
      distance = face(distance, reach, t, p.x + d.x * t, p.y + d.y * t, min.x, max.x, min.y, max.y, approach, true);
    }
    if (d.y) {
      const t = ((d.y > 0 ? min.y : max.y) - p.y) / d.y;
      distance = face(distance, reach, t, p.x + d.x * t, p.z + d.z * t, min.x, max.x, min.z, max.z, approach, false);
    }
    if (cambuche && corte > 0) distance = Math.min(previa, distance + (reach - distance) * corte);
  }
  return distance;
}
