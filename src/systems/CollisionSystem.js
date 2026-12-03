import * as THREE from 'three';
import { SpatialGrid } from '../core/SpatialGrid.js';
import { OrientedBox } from '../utils/OrientedBox.js';

export class CollisionSystem {
  constructor() {
    this.colliders = []; // { box: THREE.Box3, mesh }
    this.dynamicColliders = [];
    this.cameraCeilings = new Set();
    this.cameraOccluders = new Set();
    this._vehicles = new Map();
    this._staticGrid = new SpatialGrid();
    this._staticOrder = new Map();
    this._fallGrid = new SpatialGrid();
    this._moveCandidates = [];
    this._cameraCandidates = [];
    this._occlusionCandidates = [];
  }

  /** Registra un mesh como sólido. size opcional para hitbox custom. */
  add(mesh, size) {
    const box = size
      ? new THREE.Box3().setFromCenterAndSize(
          mesh.position.clone().setY(mesh.position.y + size.y / 2),
          size
        )
      : new THREE.Box3().setFromObject(mesh);
    this.colliders.push({ box, mesh });
    this.invalidateStaticIndex();
  }

  clear() {
    this.colliders = []; this.dynamicColliders = []; this._vehicles.clear();
    this.cameraCeilings.clear();
    this.cameraOccluders.clear();
    this.invalidateStaticIndex(); this._staticGrid.clear(); this._staticOrder.clear(); this._fallGrid.clear();
  }

  /** Volumen bajo un cielo raso que limita la altura de la cámara. */
  addCameraCeiling(box) {
    this.cameraCeilings.add(box);
    return () => this.cameraCeilings.delete(box);
  }

  /** Volumen visual que acorta el brazo de cámara sin entrar en el índice de colisiones. */
  addCameraOccluder(box, approach = .84, minimumArm) {
    const cover = { box, approach, minimumArm };
    this.cameraOccluders.add(cover);
    return () => this.cameraOccluders.delete(cover);
  }

  /** Volumen de caída del mobiliario. Un radio positivo identifica su cilindro de contacto. */
  addFallObstacle(minX, minZ, maxX, maxZ, minY, maxY, contactRadius = 0) {
    const box = new THREE.Box3(new THREE.Vector3(minX, minY, minZ), new THREE.Vector3(maxX, maxY, maxZ));
    // Bancas y toldos también reservan espacio de caída, con huecos que dejan pasar la mano.
    this._fallGrid.insert(contactRadius > 0 ? { box, contactRadius } : { box }, minX, minZ, maxX, maxZ);
  }

  queryFallObstacles(minX, minZ, maxX, maxZ, result = []) { return this._fallGrid.query(minX, minZ, maxX, maxZ, result); }

  /** Dónde no cabe un cuerpo que cae: lo sólido, lo que solo ocupa sitio y los carros que estén ahí. Se pregunta al caer, no por cuadro. */
  queryFallRoom(minX, minZ, maxX, maxZ, result = []) {
    this.queryStatic(minX, minZ, maxX, maxZ, result);
    const extra = this.queryFallObstacles(minX, minZ, maxX, maxZ, this._fallCandidates ??= []);
    for (let i = 0; i < extra.length; i++) result.push(extra[i]);
    for (const entry of this.dynamicColliders) {
      const { min, max } = entry.box;
      if (max.x > minX && min.x < maxX && max.z > minZ && min.z < maxZ) result.push(entry);
    }
    return result;
  }

  invalidateStaticIndex() { this._indexedColliders = null; }

  queryStatic(minX, minZ, maxX, maxZ, result = this._cameraCandidates) {
    // Los constructores de distritos también añaden cajas directamente al array.
    if (this._indexedColliders !== this.colliders || this._indexedCount !== this.colliders.length) {
      this._staticGrid.clear(); this._staticOrder.clear();
      this.colliders.forEach((entry, index) => {
        const { min, max } = entry.box;
        this._staticGrid.insert(entry, min.x, min.z, max.x, max.z);
        this._staticOrder.set(entry, index);
      });
      this._indexedColliders = this.colliders;
      this._indexedCount = this.colliders.length;
    }
    this._staticGrid.query(minX, minZ, maxX, maxZ, result);
    // Mantener el orden de resolución anterior, incluso si una caja ocupa varias celdas.
    result.sort((a, b) => this._staticOrder.get(a) - this._staticOrder.get(b));
    return result;
  }

  /** Consulta conservadora del volumen cámara/jugador; admite falsos positivos. */
  mayOccludePlayer(camera, player) {
    const margin = .8;
    const candidates = this.queryStatic(Math.min(camera.x, player.x - margin), Math.min(camera.z, player.z - margin),
      Math.max(camera.x, player.x + margin), Math.max(camera.z, player.z + margin), this._occlusionCandidates);
    const minY = Math.min(camera.y, player.y), maxY = Math.max(camera.y, player.y + 2.2);
    const minX = Math.min(camera.x, player.x - margin), maxX = Math.max(camera.x, player.x + margin);
    const minZ = Math.min(camera.z, player.z - margin), maxZ = Math.max(camera.z, player.z + margin);
    const intersects = ({ box }) => box.max.x >= minX && box.min.x <= maxX && box.max.z >= minZ && box.min.z <= maxZ && box.max.y >= minY && box.min.y <= maxY;
    return candidates.some(intersects) || this.dynamicColliders.some(intersects);
  }

  /** Cada vehículo conserva sus ejes locales y una envolvente mundial para buscarlo. */
  setVehicles(cars = [], bus = null) {
    const present = new Set(cars);
    const buses = new Set([bus].flat().filter(Boolean));
    for (const vehicle of buses) present.add(vehicle);
    for (const vehicle of this._vehicles.keys()) if (!present.has(vehicle)) this._vehicles.delete(vehicle);
    this.dynamicColliders.length = 0;
    for (const vehicle of present) {
      // El articulado espera fuera de servicio en el extremo de la troncal hasta que puede aparecer.
      if (buses.has(vehicle) && vehicle.group.visible === false) continue;
      let entry = this._vehicles.get(vehicle);
      if (!entry) { entry = { vehicle, box: new THREE.Box3() }; this._vehicles.set(vehicle, entry); }
      const isBus = buses.has(vehicle);
      entry.isBus = isBus;
      const obb = entry.obb ??= new OrientedBox();
      // +X es el frente de un carro, −Z el del articulado.
      obb.halfSize.set((isBus ? vehicle.width : vehicle.length) / 2, (isBus ? 3.5 : 1.65) / 2,
        (isBus ? vehicle.length : vehicle.width) / 2);
      if (vehicle.group.quaternion) obb.setRotation(vehicle.group.quaternion);
      else obb.setYaw(vehicle.group.rotation.y);
      obb.center.copy(vehicle.position).addScaledVector(obb.axes[1], obb.halfSize.y);
      obb.getBounds(entry.box);
      this.dynamicColliders.push(entry);
    }
  }

  /**
   * Resuelve el movimiento del player (radio `radius`).
   * Devuelve nueva posición válida.
   */
  resolveMove(currentPos, delta, radius = 0.4, result = new THREE.Vector3()) {
    const pos = result.copy(currentPos);
    // Un vehículo que avanza lentamente empuja hacia la cara más próxima.
    for (const entry of this.dynamicColliders) {
      const { box, obb } = entry;
      if (pos.y > box.max.y || pos.y + 1.6 < box.min.y) continue;
      if (pos.x <= box.min.x - radius || pos.x >= box.max.x + radius ||
          pos.z <= box.min.z - radius || pos.z >= box.max.z + radius) continue;
      // A pie se conserva el deslizamiento por los costados del tráfico. La dirección
      // al volante sí prueba ambas carrocerías en sus propios ejes.
      if (obb && entry.isBus !== false) { this._pushFromOriented(pos, radius, obb); continue; }
      const x0 = box.min.x - radius, x1 = box.max.x + radius;
      const z0 = box.min.z - radius, z1 = box.max.z + radius;
      if (pos.x <= x0 || pos.x >= x1 || pos.z <= z0 || pos.z >= z1) continue;
      const distances = [pos.x - x0, x1 - pos.x, pos.z - z0, z1 - pos.z];
      const face = distances.indexOf(Math.min(...distances));
      if (face === 0) pos.x = x0; else if (face === 1) pos.x = x1;
      else if (face === 2) pos.z = z0; else pos.z = z1;
    }

    this._moveAxis(pos, radius, 'x', 'z', delta.x);
    this._moveAxis(pos, radius, 'z', 'x', delta.z);

    return pos;
  }

  _moveAxis(pos, radius, axis, other, delta) {
    if (delta === 0) return;
    const epsilon = 1e-7;
    const start = pos[axis];
    let end = start + delta;
    for (const { box, vehicle, isBus, layered, obb } of this._movementColliders(pos, radius, axis, delta)) {
      if ((vehicle || layered) && (pos.y > box.max.y || pos.y + 1.6 < box.min.y)) continue;
      // El contacto tangencial no es penetración (incluye error de coma flotante).
      if (pos[other] <= box.min[other] - radius + epsilon ||
          pos[other] >= box.max[other] + radius - epsilon) continue;
      const min = box.min[axis] - radius;
      const max = box.max[axis] + radius;
      if (obb && isBus !== false) {
        if (Math.max(start, end) < min || Math.min(start, end) > max) continue;
        const movement = new THREE.Vector3(); movement[axis] = end - start;
        const t = this._orientedSweep(pos, movement, radius, obb);
        if (t !== null) end = start + (end - start) * Math.max(0, t - epsilon);
        continue;
      }
      if (delta > 0 && start <= min + epsilon && end > min) {
        end = Math.max(start, min);
      } else if (delta < 0 && start >= max - epsilon && end < max) {
        end = Math.min(start, max);
      } else if (start > min + epsilon && start < max - epsilon) {
        // Una posición ya solapada puede salir por el lado más cercano,
        // pero nunca se corrige saltando al otro extremo de una manzana.
        // Entre cajas por capas muy juntas (bancas contra muro) dos cajas pueden prohibirse
        // las salidas: cada una solo limita el eje por donde se sale de ella.
        if (layered && Math.min(pos[other] - box.min[other] + radius, box.max[other] + radius - pos[other]) < Math.min(start - min, max - start)) continue;
        if ((delta > 0 && start < (min + max) / 2) ||
            (delta < 0 && start > (min + max) / 2)) end = start;
      }
    }
    pos[axis] = end;
  }

  _orientedPlayer(pos, radius, obb) {
    const local = new THREE.Vector3(pos.x, pos.y + .8, pos.z).sub(obb.center).applyQuaternion(obb.inverse);
    const half = obb.halfSize.clone();
    for (let i = 0; i < 3; i++) {
      const a = obb.axes[i];
      half.setComponent(i, half.getComponent(i) + radius * Math.hypot(a.x, a.z) + .8 * Math.abs(a.y));
    }
    return { local, half };
  }

  _pushFromOriented(pos, radius, obb) {
    const { local, half } = this._orientedPlayer(pos, radius, obb);
    if (['x','y','z'].some(a => Math.abs(local[a]) >= half[a] - 1e-7)) return;
    let best = Infinity, push = null;
    for (let i = 0; i < 3; i++) {
      const a = obb.axes[i], horizontal = a.x * a.x + a.z * a.z;
      if (horizontal < 1e-6) continue;
      const depth = half.getComponent(i) - Math.abs(local.getComponent(i)) + 1e-6;
      const distance = depth / Math.sqrt(horizontal);
      if (distance < best) { best = distance; push = { a, amount: (local.getComponent(i) < 0 ? -1 : 1) * depth / horizontal }; }
    }
    if (push) { pos.x += push.a.x * push.amount; pos.z += push.a.z * push.amount; }
  }

  _orientedSweep(pos, movement, radius, obb) {
    const { local, half } = this._orientedPlayer(pos, radius, obb);
    const delta = movement.clone().applyQuaternion(obb.inverse);
    let near = 0, far = 1;
    for (const axis of ['x','y','z']) {
      if (Math.abs(delta[axis]) < 1e-10) {
        if (Math.abs(local[axis]) >= half[axis] - 1e-7) return null;
      } else {
        let a = (-half[axis] - local[axis]) / delta[axis], b = (half[axis] - local[axis]) / delta[axis];
        if (a > b) [a,b] = [b,a];
        near = Math.max(near, a); far = Math.min(far, b);
        if (near > far || far < 0) return null;
      }
    }
    return near <= 1 && far > 1e-8 ? near : null;
  }

  *_allColliders() { yield* this.colliders; yield* this.dynamicColliders; }

  *_movementColliders(pos, radius, axis, delta) {
    const endX = pos.x + (axis === 'x' ? delta : 0), endZ = pos.z + (axis === 'z' ? delta : 0);
    yield* this.queryStatic(Math.min(pos.x, endX) - radius, Math.min(pos.z, endZ) - radius,
      Math.max(pos.x, endX) + radius, Math.max(pos.z, endZ) + radius, this._moveCandidates);
    yield* this.dynamicColliders;
  }
}
