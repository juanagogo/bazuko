import * as THREE from 'three';
import { articulatedBus, ARTICULATED_BUS_SIZE } from './props.js';
import { createArticulatedBus } from './ArticulatedBusRig.js';
import { TERMINAL, setPlatformDoors } from './TransitTerminal.js';

const ACCELERATION = 1.1, BRAKING = 4, CRUISE_SPEED = 5;
const STOP_SECONDS = 4, END_FADE_METERS = 6, BRAKE_LIGHT_HOLD = 1;
const GATE_SECONDS = 1.8;
const smooth = THREE.MathUtils.smoothstep;

/** Apertura de las puertas según lo que falta de parada: abren al detenerse y cierran antes de arrancar. */
export function doorOpening(dwellRemaining) {
  if (dwellRemaining <= 0) return 0;
  return smooth(STOP_SECONDS - dwellRemaining, .3, 1.05) * smooth(dwellRemaining, .2, .95);
}

const rememberMaterial = (materials, material) => {
  // Cada material vuelve a lo suyo al terminar el relevo: el vidrio sigue transparente y el resto opaco.
  materials.set(material, { opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite });
};

/** Servicio hacia el norte por el carril exclusivo, con relevo en los extremos. */
export class BusService {
  constructor({ x, startZ, endZ, stationZ = null, height = 0.02, groundHeight = null, pathX = null, depot = null }) {
    if (startZ === endZ || (stationZ !== null && !(stationZ > Math.min(startZ,endZ) && stationZ < Math.max(startZ,endZ)))) throw new Error('La estación debe quedar dentro del recorrido del bus.');
    this.group = articulatedBus();
    this.group.userData.noMerge = true;
    this.group.name = 'Bus troncal Caracas';
    this.position = this.group.position;
    this.length = ARTICULATED_BUS_SIZE.length;
    this.width = ARTICULATED_BUS_SIZE.width;
    this.startZ = startZ;
    this.endZ = endZ;
    this.direction = Math.sign(endZ - startZ);
    this.depot = depot;
    this.gateTime = 0;
    this.stationZ = stationZ;
    this.height = height;
    this.groundHeight = groundHeight;
    this.laneX = x;
    this.brakeHold = 0;
    this.pathX = pathX;
    this.position.set(x, groundHeight?.(x, startZ) ?? height, startZ);
    this.speed = 0;
    this.servedStation = stationZ === null;
    this.dwellRemaining = 0;
    this.doorOpen = 0;
    this.night = false;
    this.materials = new Map();
    this.group.traverse(mesh => {
      if (!mesh.isMesh) return;
      rememberMaterial(this.materials, mesh.material);
    });
    this._alignToGround();
    this._updateVisibility();
  }

  _clearance(position) {
    if (position.y + 1.8 < this.position.y - .2 || position.y > this.position.y + 3) return Infinity;
    const h = this.heading;
    const dx = position.x - this.position.x, dz = position.z - this.position.z;
    if (Math.abs(dx * -h.z + dz * h.x) > this.width / 2 + .55) return Infinity;
    const ahead = dx * h.x + dz * h.z;
    if (ahead < -this.length / 2 - .55) return Infinity;
    return Math.max(0, ahead - this.length / 2 - .8);
  }

  get heading() {
    const dx = this.pathX ? this.pathX(this.position.z + this.direction * .01, this.laneX) - this.pathX(this.position.z - this.direction * .01, this.laneX) : 0;
    const scale = Math.hypot(dx, .02);
    return { x: dx / scale, z: this.direction * .02 / scale };
  }

  _alignRoute() {
    if (this.pathX) this.position.x = this.pathX(this.position.z, this.laneX);
    const h = this.heading;
    // YXZ conserva la inclinación de las rampas al girar sobre el eje vertical.
    this.group.rotation.order = 'YXZ';
    this.group.rotation.y = h.x === 0 ? (this.direction < 0 ? 0 : Math.PI) : Math.atan2(-h.x, -h.z);
  }

  preloadModel() {
    return this._modelPromise ??= createArticulatedBus().then(rig => {
      if (this._disposed) { rig.dispose(); return; }
      const geometries = new Set();
      this.group.traverse(object => { if (object.geometry) geometries.add(object.geometry); });
      for (const child of [...this.group.children]) this.group.remove(child);
      for (const geometry of geometries) geometry.dispose();
      for (const material of this.materials.keys()) material.dispose();
      this.materials.clear();
      this.rig = rig;
      this.relevo?.vincular(rig);
      rig.setDestination(this.direction);
      rig.setNight(this.night);
      this.group.userData.wheels = rig.wheels;
      this.group.add(rig.root);
      rig.root.traverse(object => {
        for (const material of [object.material].flat().filter(Boolean)) rememberMaterial(this.materials, material);
      });
      this._articulate();
      this._updateVisibility();
    });
  }

  dispose() {
    this._disposed = true;
    this.relevo?.dispose();
    this.rig?.dispose();
  }

  /** Las secciones del modelo siguen el eje del carril por separado (curvas y rampas del viaducto). */
  _articulate(dt = 0) {
    this.rig?.articulate(this, dt);
  }

  _alignToGround() {
    this._alignRoute();
    if (this.groundHeight) {
      this.position.y = this.groundHeight(this.position.x, this.position.z);
      const h = this.heading;
      const front = this.groundHeight(this.position.x + h.x * this.length / 2, this.position.z + h.z * this.length / 2);
      const rear = this.groundHeight(this.position.x - h.x * this.length / 2, this.position.z - h.z * this.length / 2);
      this.group.rotation.x = Math.atan2(front - rear, this.length);
      // El chasis tiene longitud: sus ruedas delanteras alcanzan la rampa antes que el centro.
      // Cinco apoyos evitan que la carrocería corte el tablero en las entradas y la cresta.
      const slope = Math.tan(this.group.rotation.x);
      for (const fraction of [-.5, -.25, 0, .25, .5]) {
        const offset = fraction * this.length;
        this.position.y = Math.max(this.position.y,
          this.groundHeight(this.position.x - h.x * offset, this.position.z - h.z * offset) + offset * slope);
      }
    }
  }

  _updateVisibility() {
    // El lago conserva su fundido. En el Portal todo el bus entra por la boca
    // de la cochera y el relevo solo ocurre con la persiana cerrada.
    const z = this.position.z;
    const lake = Math.max(this.startZ, this.endZ) - z;
    const north = this.depot ? (z === this.depot.z && !this.gateTime ? 0 : Infinity)
      : z - Math.min(this.startZ, this.endZ);
    const opacity = THREE.MathUtils.clamp(Math.min(north, lake) / END_FADE_METERS, 0, 1);
    this.group.visible = opacity > 0;
    const fading = opacity < 1;
    for (const [material, base] of this.materials) {
      const transparent = base.transparent || fading;
      if (material.transparent !== transparent) { material.transparent = transparent; material.needsUpdate = true; }
      material.opacity = base.opacity * opacity;
      material.depthWrite = fading ? false : base.depthWrite;
    }
  }

  /** Luces interiores, faros y reflejo del vidrio; solo emisivos, sin luces nuevas. */
  setNight(isNight) {
    this.night = isNight;
    this.rig?.setNight(isNight);
  }

  /** Puertas del bus y, si para en el Portal, las de la estación enfrentadas a su carril. */
  _updateDoors() {
    this.doorOpen = doorOpening(this.dwellRemaining);
    this.rig?.setDoors(this.doorOpen);
    if (this.stationZ === TERMINAL.z) setPlatformDoors(this.direction, this.doorOpen);
    this.depot?.mover(this.direction, smooth(this.gateTime, 0, GATE_SECONDS));
  }

  // Al entrar hay margen para abrir aun a velocidad de crucero. Al salir,
  // espera en reposo hasta abrir y solo cierra cuando ha pasado la cola.
  _waitForGate(step) {
    const entering = this.direction < 0, parked = this.position.z === this.depot.z;
    const gap = this.position.z - this.length / 2 - this.depot.portonZ;
    const open = entering ? !parked && gap < CRUISE_SPEED * GATE_SECONDS + 2 : gap < .8;
    this.gateTime = THREE.MathUtils.clamp(this.gateTime + (open ? step : -step), 0, GATE_SECONDS);
    return parked && (entering ? this.gateTime > 0 : this.gateTime < GATE_SECONDS);
  }

  // En la recta del Portal el jugador puede cruzarse de punta en un carro
  // largo sin que su centro alcance el carril. Si ya quedó junto al costado
  // del articulado, este tiene que poder despejarlo para que ambos salgan.
  _drivenClearance(car) {
    const p = car.position;
    const ahead = this.direction * (p.z - this.position.z) - this.length / 2;
    if (ahead <= 0 || p.y + 2 < this.position.y - .2 || p.y > this.position.y + 3) return Infinity;
    const c = Math.abs(Math.cos(car.group.rotation.y)), s = Math.abs(Math.sin(car.group.rotation.y));
    const halfX = (c * car.length + s * car.width) / 2;
    if (Math.abs(p.x - this.position.x) >= this.width / 2 + halfX) return Infinity;
    return Math.max(0, ahead - (s * car.length + c * car.width) / 2 - .8);
  }

  update(dt, { player = null, pedestrians = [], vehicles = [], drivenCar = null } = {}) {
    this.personBlocked = false;
    const speedBefore = this.speed;
    let remaining = Math.min(Math.max(dt, 0), 0.5);
    while (remaining > 1e-8) {
      const step = Math.min(remaining, 0.05);
      remaining -= step;
      if (this.depot && this._waitForGate(step)) continue;
      if (this.dwellRemaining > 0) {
        this.dwellRemaining = Math.max(0, this.dwellRemaining - step);
        continue;
      }
      const heading = this.heading;
      const zPerMeter = Math.abs(heading.z);
      let clearance = this.direction * (this.endZ - this.position.z) / zPerMeter;
      clearance = Math.min(clearance, this.signals?.busClearance(this.position, this.length, this.direction) ?? Infinity);
      if (!this.servedStation) clearance = Math.min(clearance, this.direction * (this.stationZ - this.position.z) / zPerMeter);
      const inCar = drivenCar && this.depot && this.position.z <= TERMINAL.z1;
      if (inCar) clearance = Math.min(clearance, this._drivenClearance(drivenCar));
      let personClearance = player && !inCar ? this._clearance(player) : Infinity;
      for (const npc of pedestrians) personClearance = Math.min(personClearance, this._clearance(npc.position));
      for (const { car } of vehicles) {
        if (car.position.y + 2 < this.position.y - .2 || car.position.y > this.position.y + 3) continue;
        const cos = Math.abs(Math.cos(car.group.rotation.y)), sin = Math.abs(Math.sin(car.group.rotation.y));
        const halfX = cos * car.length / 2 + sin * car.width / 2;
        const halfZ = sin * car.length / 2 + cos * car.width / 2;
        const dx = car.position.x - this.position.x, dz = car.position.z - this.position.z;
        const across = Math.abs(dx * -heading.z + dz * heading.x);
        const sideExtent = Math.abs(heading.z) * halfX + Math.abs(heading.x) * halfZ;
        const ahead = dx * heading.x + dz * heading.z;
        const frontExtent = Math.abs(heading.x) * halfX + Math.abs(heading.z) * halfZ;
        if (across > this.width / 2 + sideExtent + .2 || ahead < -this.length / 2 - frontExtent) continue;
        clearance = Math.min(clearance, Math.max(0, ahead - this.length / 2 - frontExtent - .8));
      }
      this.personBlocked = personClearance < 2.5 || personClearance < Math.min(clearance, 10);
      clearance = Math.min(clearance, personClearance);
      const desiredSpeed = Math.min(CRUISE_SPEED * Math.max(.6, zPerMeter), Math.sqrt(2 * BRAKING * Math.max(0, clearance)));
      const rate = desiredSpeed < this.speed ? BRAKING : ACCELERATION;
      this.speed = THREE.MathUtils.clamp(desiredSpeed, this.speed - rate * step, this.speed + rate * step);
      const travel = Math.min(this.speed * step, Math.max(0, clearance));
      this.position.z += travel * heading.z;
      this._alignRoute();
      this.speed = travel / step;
      if (this.rig) this.rig.roll(travel);
      else for (const wheel of this.group.userData.wheels) wheel.rotateY(travel / 0.5);
      if (!this.servedStation && this.direction * (this.position.z - this.stationZ) >= -1e-8) {
        this.position.z = this.stationZ;
        this.servedStation = true;
        this.speed = 0;
        this.dwellRemaining = STOP_SECONDS;
      }
      if (this.direction * (this.position.z - this.endZ) >= -1e-8) {
        if (this.depot && this.direction < 0 && this.gateTime > 0) {
          this.position.z = this.endZ;
          this.speed = 0;
          continue;
        }
        this.position.z = this.startZ;
        this.servedStation = this.stationZ === null;
        this.relevo?.siguienteBus();
        this.speed = 0;
      }
    }
    this._alignToGround();
    this._articulate(dt);
    this._updateVisibility();
    this._updateDoors();
    this.relevo?.update(this, dt, player);
    // Stops: encendidos mientras frena y mientras está detenido; la retención evita que parpadeen al seguir a otro carro.
    if (dt > 0) {
      const braking = this.speed < speedBefore - 1e-3 || this.speed < .05;
      this.brakeHold = braking ? BRAKE_LIGHT_HOLD : Math.max(0, this.brakeHold - dt);
      this.rig?.setBraking(this.brakeHold > 0);
    }
  }
}
