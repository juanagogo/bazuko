import { Quaternion, Vector3 } from 'three';

const up = new Vector3(0, 1, 0);
const extent = new Vector3();
const offset = new Vector3();
const cross = new Vector3();
const epsilon = 1e-7;

/** Caja de colisión con los ejes del objeto. La envolvente mundial solo selecciona candidatos. */
export class OrientedBox {
  constructor() {
    this.center = new Vector3();
    this.halfSize = new Vector3();
    this.quaternion = new Quaternion();
    this.inverse = new Quaternion();
    this.axes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  }

  setYaw(yaw) {
    this.setRotation(this.quaternion.setFromAxisAngle(up, yaw));
  }

  setRotation(q) {
    this.quaternion.copy(q);
    this.inverse.copy(q).invert();
    this.axes[0].set(1, 0, 0).applyQuaternion(q);
    this.axes[1].set(0, 1, 0).applyQuaternion(q);
    this.axes[2].set(0, 0, 1).applyQuaternion(q);
  }

  getBounds(out) {
    extent.set(0, 0, 0);
    for (let i = 0; i < 3; i++) {
      const axis = this.axes[i], half = this.halfSize.getComponent(i);
      extent.x += Math.abs(axis.x) * half;
      extent.y += Math.abs(axis.y) * half;
      extent.z += Math.abs(axis.z) * half;
    }
    out.min.copy(this.center).sub(extent);
    out.max.copy(this.center).add(extent);
    return out;
  }
}

const aligned = new OrientedBox();

function projectedRadius(box, axis) {
  return Math.abs(box.axes[0].dot(axis)) * box.halfSize.x
    + Math.abs(box.axes[1].dot(axis)) * box.halfSize.y
    + Math.abs(box.axes[2].dot(axis)) * box.halfSize.z;
}

// Distancia que hay que desplazarse en el piso para separarlas sobre este eje.
// Un eje vertical también puede separarlas (la calle bajo el puente).
function depthOnAxis(a, b, axis, best, normal) {
  const norm = axis.lengthSq();
  if (norm < epsilon * epsilon) return best;
  const signed = offset.dot(axis);
  const overlap = projectedRadius(a, axis) + projectedRadius(b, axis) - Math.abs(signed);
  if (overlap <= epsilon * Math.sqrt(norm)) return 0;
  const horizontal = Math.hypot(axis.x, axis.z);
  if (horizontal <= epsilon) return best;
  const depth = overlap / horizontal;
  if (depth >= best) return best;
  if (normal) normal.set(axis.x, 0, axis.z).multiplyScalar((signed < 0 ? -1 : 1) / horizontal);
  return depth;
}

/** Penetración horizontal en metros. Si es positiva, normal apunta desde el sólido hacia fuera. */
export function horizontalBoxDepth(body, bounds, entry, normal) {
  if (!entry.box || !bounds.intersectsBox(entry.box)) return 0;
  const solid = entry.obb ?? aligned;
  if (!entry.obb) {
    entry.box.getCenter(solid.center);
    entry.box.getSize(solid.halfSize).multiplyScalar(.5);
  }
  offset.subVectors(body.center, solid.center);
  let depth = Infinity;
  for (let i = 0; i < 3; i++) {
    depth = depthOnAxis(body, solid, body.axes[i], depth, normal);
    depth = depthOnAxis(body, solid, solid.axes[i], depth, normal);
    if (depth === 0) return 0;
  }
  // Entre cajas verticales sus seis caras ya incluyen todos los ejes separadores.
  if (body.axes[1].y === 1 && solid.axes[1].y === 1) return depth;
  for (const a of body.axes) for (const b of solid.axes) {
    depth = depthOnAxis(body, solid, cross.crossVectors(a, b), depth, normal);
    if (depth === 0) return 0;
  }
  return depth;
}
