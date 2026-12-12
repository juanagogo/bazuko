import * as THREE from 'three';
import { SpatialGrid } from '../core/SpatialGrid.js';
import { OrientedBox } from '../utils/OrientedBox.js';
import { pedestrianContact } from './pedestrianContact.js';
import { firstResidentContact } from '../entities/npc/bodyContact.js';
import { PLAYER_RADIUS } from '../utils/constants.js';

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
    this._postCandidates = [];
    this._gpsStart = new THREE.Vector3();
    this._footContact = {};
    this._firstContact = {};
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

  /** Mobiliario. Los postes son cilindros, las bancas siguen su giro, incluso en la orilla del lago. */
  addFallObstacle(minX, minZ, maxX, maxZ, minY, maxY, contactRadius = 0, bench = null) {
    const box = new THREE.Box3(new THREE.Vector3(minX, minY, minZ), new THREE.Vector3(maxX, maxY, maxZ));
    const entry = contactRadius > 0 ? { box, contactRadius } : { box };
    if (bench) {
      entry.bench = bench;
      entry.layered = true;
      entry.obb = new OrientedBox();
      box.getCenter(entry.obb.center);
      entry.obb.halfSize.set(.83, (maxY - minY) / 2, .3);
      entry.obb.setYaw(bench.rot);
    }
    this._fallGrid.insert(entry, minX, minZ, maxX, maxZ);
  }

  queryFallObstacles(minX, minZ, maxX, maxZ, result = []) { return this._fallGrid.query(minX, minZ, maxX, maxZ, result); }

  /** El GPS y El Chato comprueban el espacio entre centros con el radio de cada cuerpo. */
  postBlocksGroundPath(ax, az, bx, bz, groundY, r = PLAYER_RADIUS) {
    const nearby = this.queryFallObstacles(Math.min(ax, bx) - r, Math.min(az, bz) - r,
      Math.max(ax, bx) + r, Math.max(az, bz) + r, this._postCandidates);
    const start = this._gpsStart.set(ax, groundY, az);
    for (const entry of nearby) {
      if ((entry.contactRadius || entry.bench) && pedestrianContact(start, bx - ax, bz - az, r, entry, this._footContact)) return true;
    }
    return false;
  }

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

  /** Desplaza el círculo de los pies y conserva la componente tangencial al rozar un sólido. */
  resolveMove(currentPos, delta, radius = PLAYER_RADIUS, result = new THREE.Vector3(), people = null, contact = null) {
    const pos = result.copy(currentPos);
    if (contact) contact.resident = null;
    const dx = delta.x, dz = delta.z;
    for (const entry of this.dynamicColliders) {
      const hit = this._footContact;
      if (!pedestrianContact(pos, 0, 0, radius, entry, hit) || hit.depth <= 1e-8) continue;
      // Un vehículo puede haber avanzado sobre la persona. También el empujón se barre:
      // si una pared impide salir por ese lado, podrá caminar a lo largo de ella hasta quedar libre.
      this._slide(pos, hit.nx * hit.depth, hit.nz * hit.depth, radius, entry, people);
    }
    this._slide(pos, dx, dz, radius, null, people, contact);
    return pos;
  }

  _slide(pos, dx, dz, radius, ignore, people, contact) {
    // En dos dimensiones dos normales distintas pueden cerrar una esquina. El tercer contacto
    // cubre el paso desde una esquina redonda hasta la cara del objeto contiguo.
    for (let i = 0; i < 3 && Math.abs(dx) + Math.abs(dz) > 1e-10; i++) {
      const first = this._firstContact;
      first.time = Infinity;
      const minX = Math.min(pos.x, pos.x + dx) - radius, maxX = Math.max(pos.x, pos.x + dx) + radius;
      const minZ = Math.min(pos.z, pos.z + dz) - radius, maxZ = Math.max(pos.z, pos.z + dz) + radius;
      const nearby = this.queryStatic(minX, minZ, maxX, maxZ, this._moveCandidates);
      // Si apareció encajado entre mobiliario (p. ej. torniquete y taquilla), no cabe el
      // radio habitual. Recupera el espacio disponible conforme camina hacia el pasillo.
      let clearance = radius;
      if (!ignore) for (const entry of nearby) {
        if (entry.layered && pedestrianContact(pos, 0, 0, clearance, entry, this._footContact)) {
          clearance = Math.max(0, clearance - this._footContact.depth);
        }
      }
      for (const entry of nearby) this._contactBefore(first, pos, dx, dz, entry.layered ? clearance : radius, entry);
      for (const entry of this.queryFallObstacles(minX, minZ, maxX, maxZ, this._postCandidates)) {
        if (entry.contactRadius > 0 || entry.bench) this._contactBefore(first, pos, dx, dz, radius, entry);
      }
      for (const entry of this.dynamicColliders) {
        if (entry !== ignore) this._contactBefore(first, pos, dx, dz, radius, entry);
      }
      const neighbor = people && firstResidentContact(pos, dx, dz, radius, people, first);
      if (first.time === Infinity) { pos.x += dx; pos.z += dz; return; }
      // Distinguir el primer obstáculo que frenó al caminante del que tocó
      // al seguir por la tangente. Un empuje de vehículo queda fuera de aquí.
      if (contact && !i && neighbor) {
        contact.resident = neighbor;
        contact.nx = -first.nx;
        contact.nz = -first.nz;
      }
      pos.x += dx * first.time;
      pos.z += dz * first.time;
      if (first.entry && !first.entry.obb && !first.entry.contactRadius && first.time > 0) {
        // Al llegar a una cara ortogonal queda exactamente a un radio del muro.
        const { min, max } = first.entry.box, r = first.entry.layered ? clearance : radius;
        if (first.nx === -1) pos.x = min.x - r;
        else if (first.nx === 1) pos.x = max.x + r;
        if (first.nz === -1) pos.z = min.z - r;
        else if (first.nz === 1) pos.z = max.z + r;
      }
      const inward = dx * first.nx + dz * first.nz;
      dx = (dx - inward * first.nx) * (1 - first.time);
      dz = (dz - inward * first.nz) * (1 - first.time);
    }
  }

  _contactBefore(first, pos, dx, dz, radius, entry) {
    const hit = this._footContact;
    if (!pedestrianContact(pos, dx, dz, radius, entry, hit) || hit.time >= first.time) return;
    // Un solape previo puede reducirse o mantenerse al caminar de lado. Solo corta el
    // paso que se mete más en el objeto. Esto también libera huecos entre banca y muro.
    if (dx * hit.nx + dz * hit.nz >= -1e-10) return;
    first.time = hit.time;
    first.nx = hit.nx;
    first.nz = hit.nz;
    first.entry = entry;
  }
}
