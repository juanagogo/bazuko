// src/entities/Dog.js
// "El Chato": compañero canino criollo callejero de Bogotá. Único perro del juego.
// Modelo de tools/modelos/generar_perro.py; la animación mueve sus huesos por código.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DOG_LEGS, dogGround, DogStride } from './dogStride.js';
import { DogTrail } from './dogTrail.js';
import { DogPet } from './dogPet.js';
import { DogAlarm } from './dogAlarm.js';
import { DogBench } from './dogBench.js';
import { DogShelter } from './dogShelter.js';
import { DogRide, DOG_CATCH_UP } from './dogRide.js';
import { finishDogMesh } from './dogCoat.js';

export const DOG_COATS = Object.freeze({
  canela: { label: 'Canela', color: '#a8652e' },
  chocolate: { label: 'Chocolate', color: '#5c3a22' },
  negro: { label: 'Negro', color: '#2e2925' },
  crema: { label: 'Crema', color: '#d8c3a0' },
  gris: { label: 'Gris', color: '#7d7872' }
});
export const DOG_ACCESSORIES = Object.freeze({ panuelo: 'Pañuelo rojo', collar: 'Collar azul', gorra: 'Gorra', ninguno: 'Ninguno' });
export const DOG_DEFAULT_LOOK = Object.freeze({ pelaje: 'canela', accesorio: 'panuelo', tamano: 1 });
const SIZE_RANGE = [.8, 1.25];

const STOP_DIST = 2.2;
const BARK_COOLDOWN = 7;
const PET_COOLDOWN = 20;
const LEG = .4; // largo de la pata del modelo, para que la zancada no deslice
const HOME_RADIUS = 5;
/** Metros a los que El Chato oye venir una patrulla. */
export const DOG_POLICE_ALERT = 32;
// Avisa una vez por patrulla que se arrima: no repite hasta que esa se aleje, y nunca antes de 15 s.
const POLICE_BARK_COOLDOWN = 15;
const POLICE_FORGET = 8;   // metros más allá del aviso a los que la da por ida
const POLICE_LOOK = 4;     // segundos que se queda mirando hacia la patrulla
/** Metros alrededor del cambuche donde se le puede pedir que lo cuide. */
export const DOG_GUARD_RANGE = 8;

// Desfase de cada pata (FL, FR, HL, HR). Se permiten vueltas enteras y
// negativas para que al pasar al trote las traseras no se junten a mitad de la mezcla.
const GAITS = [
  { speed: 0, offsets: [.875, .375, .625, .125], swing: .165 }, // paso, con dos o tres apoyos
  { speed: 2.4, offsets: [1, .5, .5, 0], swing: .32 },          // trote
  { speed: 5.2, offsets: [1, .12, .55, -.33], swing: .62 }     // galope
];

const loader = new GLTFLoader();
let modelPromise = null;
const loadModel = () => modelPromise ??= loader.loadAsync(`${import.meta.env?.BASE_URL ?? '/'}models/perro.glb`);

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const smooth = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Corrige una apariencia guardada; acepta un pelaje de la lista o un color #rrggbb. */
export function normalizeDogLook(raw = {}) {
  const look = { ...DOG_DEFAULT_LOOK, ...(raw ?? {}) };
  if (!DOG_COATS[look.pelaje] && !/^#[0-9a-f]{6}$/i.test(look.pelaje)) look.pelaje = DOG_DEFAULT_LOOK.pelaje;
  if (!DOG_ACCESSORIES[look.accesorio]) look.accesorio = DOG_DEFAULT_LOOK.accesorio;
  look.tamano = THREE.MathUtils.clamp(Number(look.tamano) || 1, ...SIZE_RANGE);
  return { pelaje: look.pelaje, accesorio: look.accesorio, tamano: look.tamano };
}

/** Configuración de la antigua mascota personalizable, para no perderla al unificar los perros. */
export function legacyPetLook(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem('vagabundo.mascota_config') ?? 'null');
    if (!saved) return null;
    return normalizeDogLook({
      pelaje: saved.color, accesorio: saved.accesorio === 'bufanda' ? 'panuelo' : saved.accesorio, tamano: saved.tamano
    });
  } catch { return null; }
}

export class Dog {
  constructor(scene, position = new THREE.Vector3(26, 0, 32), look = DOG_DEFAULT_LOOK) {
    this.scene = scene;
    this.kind = 'dog';
    this.title = 'El Chato';
    this.isFriend = false;
    this.time = 0;
    this.sleeping = false;
    this.state = 'idle';
    this.speed = 0;
    this.look = normalizeDogLook(look);
    this._barkTimer = 0;
    this._lastBarkTime = -Infinity;
    this._petCooldown = 0;
    this._pet = null;
    this._alarm = null;
    this._bench = null;
    this._shelter = null;
    this._happy = 0;
    this._hop = 0;
    this._greeting = 0;
    this._separated = false;
    this._scent = null;
    this._sniffLeft = 0;
    this._still = 0;
    this._trail = new DogTrail();
    this.riding = null;
    this._ride = new DogRide(this);
    this._wanderTarget = null;
    this._wanderPause = 2;
    this._phase = 0;
    this._tailPhase = 0;
    this._posture = { sit: 0, lie: 0, sniff: 0, alert: 0, tilt: 0, ears: 0 };
    this.guarding = null;          // puesto desde el que cuida el cambuche; null si sigue al jugador
    this.cambucheCerca = false;    // lo pone el juego: hay cambuche armado y el jugador está junto a él
    this._lastPoliceBark = -Infinity;
    this._heardPatrols = new WeakSet(); // patrullas de las que ya avisó y siguen cerca
    this._policeAt = null;         // hacia dónde mira mientras le ladra a la patrulla
    this._policeLook = 0;
    this._lookAt = null;
    this._delta = new THREE.Vector3();

    this.position = position.clone();
    this.home = position.clone();
    this.group = new THREE.Group();
    this.group.name = 'El Chato';
    this.group.position.copy(this.position);
    this.group.scale.setScalar(this.look.tamano);
    scene.add(this.group);
  }

  preloadModel() {
    return this._modelPromise ??= loadModel().then(gltf => {
      if (this._destroyed) return;
      this._mountModel(gltf.scene);
    });
  }

  _mountModel(source) {
    const model = cloneSkinned(source);
    this._blink = { value: 0 };
    this._wary = { value: 0 };
    model.traverse(object => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
      object.frustumCulled = false; // la malla con huesos se recorta mal al animar
      object.material = object.material.clone();
      if (object.isSkinnedMesh) finishDogMesh(object, this._blink, this._wary);
      if (object.material.name === 'pelaje') this._coat = object.material;
    });
    this.group.add(model);
    this.model = model;
    this._rig = new Map();
    this.group.updateMatrixWorld(true);
    const groupInverse = this.group.getWorldQuaternion(new THREE.Quaternion()).invert();
    model.traverse(bone => {
      if (!bone.isBone) return;
      // Ejes del perro expresados en el espacio de cada hueso en reposo.
      const toLocal = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(groupInverse).invert();
      this._rig.set(bone.name, {
        bone, rest: bone.quaternion.clone(), position: bone.position.clone(),
        axes: [X, Y, Z].map(axis => axis.clone().applyQuaternion(toLocal))
      });
    });
    this._stride = new DogStride(this.group, this._rig);
    this._applyLook();
  }

  setLook(look) {
    this.look = normalizeDogLook({ ...this.look, ...look });
    this._applyLook();
    if (this.riding) this._animate(0);
    return this.look;
  }

  _applyLook() {
    if (this.riding) this._ride.fit();
    else this.group.scale.setScalar(this.look.tamano);
    this._stride?.reset();
    this._coat?.color.set(DOG_COATS[this.look.pelaje]?.color ?? this.look.pelaje);
    if (!this._rig) return;
    if (this._accessory) {
      this._accessory.removeFromParent();
      this._accessory.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
      this._accessory = null;
    }
    const accessory = createAccessory(this.look.accesorio);
    const parent = this._rig.get(this.look.accesorio === 'gorra' ? 'cabeza' : 'cuello')?.bone;
    if (!accessory || !parent) return;
    // Se arma en el espacio del perro en reposo y se ata al hueso conservando la posición.
    this._resetPose();
    this.model.add(accessory);
    this.model.updateMatrixWorld(true);
    parent.attach(accessory);
    this._accessory = accessory;
  }

  befriend() {
    this.isFriend = true;
    this._barkTimer = 0;
    this._happy = 1;
    this._greeting = .9;
  }

  pet(player = null) {
    if (this._petCooldown > 0) return false;
    this._leaveBench();
    this._alarm = null;
    this._pet = DogPet.start(this, player);
    this._petCooldown = PET_COOLDOWN;
    this._happy = 1;
    this._hop = !this._pet && this._posture.lie + this._posture.sit < .2 ? 1 : 0;
    this._greeting = 1.4;
    this._still = 0;
    return true;
  }

  /** Reduce la probabilidad de que noten un robo mientras El Chato distrae cerca. */
  distractionBonus(playerPosition) {
    if (!this.isFriend || this.sleeping || !playerPosition) return 0;
    return this.position.distanceTo(playerPosition) < 6 ? .1 : 0;
  }

  /**
   * Se queda cuidando el cambuche: no sigue al jugador y espanta a los ladrones mientras duerme.
   * Su puesto es su rincón de siempre, a unos pasos del cambuche: encima le quitaría la E.
   */
  guard(position = this.home) {
    if (!this.isFriend || !position || this.riding) return false;
    this._syncShelter();
    this._leaveBench();
    this._alarm = null;
    if (this._pet) this._pet = this._pet.release();
    const nearest = this.navigation?.nearest?.(position) ?? -1;
    this.guarding = nearest >= 0 ? this.navigation.point(nearest) : position.clone();
    this._trail.reset();
    this._ride.reset();
    this._separated = false;
    this._sniffLeft = 0;
    return true;
  }

  stopGuarding() { this.guarding = null; this._trail.reset(); }

  _syncShelter() {
    const casa = this.cambuche;
    if (casa?.built?.base && !casa._disposed) {
      if (this._shelter?.matches(casa)) return;
      this._shelter = new DogShelter(casa);
    } else if (this._shelter) this._shelter = null;
    else return;
    this.navigation?.setShelter?.(this._shelter);
    this._trail.reset();
  }

  interactDistance(p) {
    return this._shelter?.ownsPrompt(p) ? Infinity : this.position.distanceTo(p);
  }

  watchFight(player, other) { DogAlarm.fight(this, player, other); }

  watchCrash(impact) { DogAlarm.crash(this, impact); }

  _leaveBench() {
    if (!this._bench) return;
    this._bench = null;
    this._still = 0;
    this._trail.reset();
  }

  bark(reason = '¡Guau!') {
    if (this.time - this._lastBarkTime < BARK_COOLDOWN) return false;
    this._lastBarkTime = this.time;
    this._posture.alert = 1;
    window.dispatchEvent(new CustomEvent('toast', {
      detail: { text: `El Chato: ${reason}`, type: 'info' }
    }));
    window.dispatchEvent(new CustomEvent('dog-bark'));
    return true;
  }

  update(dt, playerPosition, pickups = [], npcs = [], { patrols = [], wanted = 0, carjack = null, bench = null } = {}) {
    this._syncShelter();
    this.time += dt;
    this._petCooldown = Math.max(0, this._petCooldown - dt);
    this._happy = Math.max(0, this._happy - dt * .25);
    this._hop = Math.max(0, this._hop - dt * 2.2);
    this._greeting = Math.max(0, this._greeting - dt);
    this._sniffLeft = Math.max(0, this._sniffLeft - dt);
    let desiredSpeed = 0;
    let goal = null;
    let gap = Infinity;
    this._lookAt = null;

    if (this._alarm) this._alarm = this._alarm.tick(this, dt, carjack);
    if (this._pet) this._pet = this._pet.approach(this, dt, playerPosition, carjack);
    const seated = bench?.spot && playerPosition && this.isFriend && !this.sleeping && !this.guarding &&
      !this._alarm && !this._pet && !carjack?.car && !this._ride.car &&
      Math.hypot(playerPosition.x - bench.x, playerPosition.z - bench.z) < .4;
    if (this._bench && (!seated || !this._bench.matches(bench, this.look.tamano))) this._leaveBench();
    const porch = this._shelter;
    const atHome = porch && this.isFriend && playerPosition && !this.sleeping && !this._pet &&
      !this._alarm && !seated && !carjack?.car && !this._ride.car;
    if (!atHome && (porch?.waiting || porch?.leaving)) porch.cancel();
    if (this.sleeping) {
      this.state = 'sleep';
    } else if (this.isFriend && this.guarding) {
      // Cuidando: vuelve a su puesto y mira a quien se arrima.
      const dist = Math.hypot(this.guarding.x - this.position.x, this.guarding.z - this.position.z);
      if (dist > (porch ? .16 : 1.2)) { goal = this.guarding; desiredSpeed = dist > 6 ? 3.6 : 1.5; this.state = 'guard'; }
      else {
        this.state = 'idle';
        const near = npcs.find(npc => npc?.position && !npc.koState && npc.position.distanceTo(this.position) < 4);
        if (near) { this._lookAt = near.position; this._posture.alert = 1; this._still = 0; }
        else if (playerPosition && playerPosition.distanceTo(this.position) < 4) this._lookAt = playerPosition;
      }
    } else if (this.isFriend && playerPosition) {
      if ((carjack?.car || this._ride.car) && this._ride.update(dt, playerPosition, carjack, npcs, patrols)) {
        if (!this._alarm && Math.abs(carjack?.speed ?? 0) < .5 &&
            Math.hypot(playerPosition.x - this.position.x, playerPosition.z - this.position.z) < 12) {
          this._sniffAndAlert(dt, pickups, npcs);
        }
        this._watchForPolice(dt, patrols, wanted);
        this._animate(dt);
        return;
      }
      const dist = Math.hypot(playerPosition.x - this.position.x, playerPosition.z - this.position.z);
      // Si quedó muy atrás (bus, viaducto, ruta imposible), aparece cerca del jugador.
      if (dist > DOG_CATCH_UP && !bench && !porch?.inside(playerPosition)) {
        this.resetNear(this._delta.copy(this.position).sub(playerPosition).setY(0).setLength(STOP_DIST + .3).add(playerPosition));
        return this._animate(dt);
      }
      this._trail.track(dt, playerPosition);
      // Un reencuentro es un gesto, sin caricia automática ni efecto sobre
      // el ánimo del jugador. Acortar la distancia al trotar no lo repite.
      if (dist > 6) this._separated = true;
      if (this._separated && dist < 2.6) {
        this._separated = false;
        this._happy = Math.max(.65, this._happy);
        this._greeting = 1.05;
      }
      if (seated) {
        this._bench ??= new DogBench(this, bench);
        goal = this._bench.step(this, dt, playerPosition, npcs);
        if (goal) desiredSpeed = Math.min(3.05, .63 + 1.52 * this.position.distanceTo(goal));
        this.state = goal ? 'follow' : 'idle';
      } else if (dist > STOP_DIST + .001) {
        goal = playerPosition;
        gap = dist - STOP_DIST;
        desiredSpeed = this._trail.followSpeed(this.position, dist, gap);
        this.state = 'follow';
      } else {
        this.state = 'idle';
        this._lookAt = playerPosition;
      }
      if (!this._alarm) this._sniffAndAlert(dt, pickups, npcs);
      this._watchForPolice(dt, patrols, wanted);
    } else {
      // Sin dueño: merodea cerca de su lugar, olfatea y mira a quien se acerca.
      const near = playerPosition && playerPosition.distanceTo(this.position) < 4;
      if (near) {
        this._lookAt = playerPosition;
        this._wanderTarget = null;
        this.state = 'idle';
      } else if (this._wanderTarget) {
        goal = this._wanderTarget;
        desiredSpeed = 1.1;
        this.state = 'wander';
        if (Math.hypot(this.position.x - goal.x, this.position.z - goal.z) < .5) {
          this._wanderTarget = null;
          this._wanderPause = 3 + Math.random() * 6;
        }
      } else if ((this._wanderPause -= dt) <= 0) {
        this._wanderTarget = this._pickWanderTarget();
      } else {
        this.state = 'idle';
      }
    }

    if (this._pet && this._lookAt !== playerPosition) this._pet = this._pet.release();
    if (this._pet && this._pet.gap > .005) {
      goal = this._pet.goal;
      gap = this._pet.gap;
      desiredSpeed = Math.min(1.95, .55 + 3 * gap);
      this.state = 'follow';
    } else if (atHome && porch.steer(this, dt, playerPosition, npcs)) {
      goal = porch.goal;
      gap = Infinity;
      desiredSpeed = goal ? Math.min(3.15, .4 + 1.65 * this.position.distanceTo(goal)) : 0;
      this.state = goal ? (this.guarding ? 'guard' : 'follow') : 'idle';
    }
    if (this._alarm) this._alarm.walk(this, dt, playerPosition, npcs, patrols, carjack);
    else this.speed = this._trail.advance(this, dt, goal, desiredSpeed, gap, patrols);
    if (this._trail.waitFor && !this._lookAt) this._lookAt = this._trail.waitFor;
    if (this._sniffLeft > 0 && !this._pet) {
      if (this._lookAt && this._lookAt !== playerPosition && this._lookAt !== this._bench?.park && this._lookAt !== porch?.park) this._sniffLeft = 0;
      else this._lookAt = this._scent;
    }
    this._still = !goal && !this._pet && !this._alarm && (!this._bench || this._bench.settled) && (!porch?.waiting || porch.settled) &&
      this.speed < .2 && this._hop <= 0 ? this._still + dt : 0;
    this._groundAndPlace();
    this._animate(dt);
    this._pet?.pose(this);
  }

  /** Con el jugador fichado o perseguido, le ladra a la patrulla que se arrima y se queda mirándola. */
  _watchForPolice(dt, patrols, wanted) {
    const listo = this.time - this._lastPoliceBark >= POLICE_BARK_COOLDOWN;
    for (const vehicle of patrols) {
      const p = vehicle?.police ? vehicle.car?.position : null;
      if (!p) continue;
      const dist = Math.hypot(p.x - this.position.x, p.z - this.position.z);
      const amenaza = wanted > 0 || vehicle.state === 'chase';
      if (!amenaza || dist > DOG_POLICE_ALERT + POLICE_FORGET) { this._heardPatrols.delete(vehicle); continue; }
      if (dist > DOG_POLICE_ALERT || !listo || this._heardPatrols.has(vehicle)) continue;
      this._heardPatrols.add(vehicle);
      this._policeAt = p;
      this._policeLook = POLICE_LOOK;
      this._lastPoliceBark = this.time;
      this._lastBarkTime = -Infinity; // este aviso pasa por encima de los demás ladridos
      this.bark('¡Le ladra a una patrulla que viene!');
      window.dispatchEvent(new CustomEvent('dog-alert', { detail: { kind: 'policia', x: p.x, z: p.z } }));
      break;
    }
    // Mientras ladra mira hacia la patrulla, por ahí viene; no se echa ni se sienta, y si el jugador anda lo sigue igual.
    if (this._policeLook > 0) {
      this._policeLook -= dt;
      this._lookAt = this._policeAt;
      this._posture.alert = Math.max(this._posture.alert, .6);
      this._still = 0;
    }
  }

  _sniffAndAlert(dt, pickups, npcs) {
    this._barkTimer += dt;
    if (this._barkTimer > 10) {
      this._barkTimer = 0;
      let found = null, best = 8.5 ** 2;
      for (const pickup of pickups) {
        if (pickup.used || !pickup.position) continue;
        const dist = pickup.position.distanceToSquared(this.position);
        if (dist < best) { best = dist; found = pickup; }
      }
      if (found && this.bark('¡Olfatea algo valioso en la basura cercana!')) {
        this._scent = found.position;
        this._sniffLeft = 1.6;
        // Puede avisar de una bolsa desde el suelo. Solo las amenazas lo
        // obligan a levantarse si ya se acomodó junto a la banca o en casa.
        if (!this._bench?.settled && !this._shelter?.settled) this._still = 0;
      }
    }
    for (const npc of npcs) {
      if (npc?.position && npc.alerta > .6 && npc.position.distanceTo(this.position) < 4) {
        this._lookAt = npc.position;
        if (this.bark('¡Le ladra a un sospechoso que me está mirando!')) this._still = 0;
        break;
      }
    }
  }

  _pickWanderTarget() {
    const angle = Math.random() * Math.PI * 2, radius = 1.5 + Math.random() * (HOME_RADIUS - 1.5);
    const target = this.home.clone().add(new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius));
    const nav = this.navigation;
    if (!nav) return target;
    const index = nav.nearest(target);
    return index >= 0 ? nav.point(index) : null;
  }

  _groundAndPlace() {
    const { x, y, z } = this.position;
    this.position.y = dogGround(this.navigation?.district, x, z, y);
    this.group.position.copy(this.position);
  }

  // ---------- animación por huesos ----------

  _resetPose() {
    for (const { bone, rest, position } of this._rig.values()) {
      bone.quaternion.copy(rest);
      bone.position.copy(position);
    }
  }

  /** Gira un hueso sobre los ejes del perro (x: lateral, y: vertical, z: hacia delante). */
  _turn(name, x = 0, y = 0, z = 0) {
    const joint = this._rig.get(name);
    if (!joint) return;
    if (x) joint.bone.quaternion.multiply(_q.setFromAxisAngle(joint.axes[0], x));
    if (y) joint.bone.quaternion.multiply(_q.setFromAxisAngle(joint.axes[1], y));
    if (z) joint.bone.quaternion.multiply(_q.setFromAxisAngle(joint.axes[2], z));
  }

  _animate(dt) {
    const p = this._posture;
    const watch = this._alarm?.watch ?? 0, flinch = this._alarm?.flinch ?? 0;
    const backstep = this._alarm?.moving ?? false;
    const beside = this._bench?.settled;
    const shade = this._shelter?.settled;
    const resting = !this.riding && (this.sleeping || (beside || shade ? this._still % 22 > 9 : this._still > 14));
    const sitting = !resting && (this.riding || this._still > (beside || shade ? 1.15 : 2.5));
    p.lie = smooth(p.lie, resting ? 1 : 0, 3, dt);
    p.sit = smooth(p.sit, sitting ? 1 : 0, 4, dt);
    const scent = (this._sniffLeft > 0 && !this._pet) || (this.state === 'wander' && Math.sin(this.time * .7) > .6);
    const sniff = scent && !this.sleeping && !this._trail.waitFor && this._policeLook <= 0;
    const soft = !this._alarm && !sniff && !this.sleeping && !this._trail.waitFor && p.alert < .2;
    p.sniff = smooth(p.sniff, sniff ? 1 : 0, 6, dt);
    p.tilt = smooth(p.tilt, soft && this._greeting > 0 ? 1 : 0, 7, dt);
    p.ears = smooth(p.ears, this.sleeping ? 0 : Math.max(p.alert, this._trail.waitFor ? .88 : 0, .77 * watch), 12, dt);
    p.alert = Math.max(0, p.alert - dt * .5);
    // Si mira hacia otro lado, gira el cuerpo quieto en el sitio.
    if (this._pet && this.state === 'idle' && p.lie < .5) {
      this._pet.turn(this, dt);
    } else if (beside && (this._lookAt === this._bench.park || this._lookAt === this._bench.player || sniff)) {
      this._bench.face(this, dt);
    } else if (shade || (this._shelter?.leaving && !this._shelter.goal)) {
      const diff = wrapAngle(this._shelter.heading - this.group.rotation.y);
      this.group.rotation.y += THREE.MathUtils.clamp(diff * -Math.expm1(-8 * dt), -5 * dt, 5 * dt);
    } else if (this._lookAt && this.state === 'idle' && p.lie < .5) {
      const heading = Math.atan2(this._lookAt.x - this.position.x, this._lookAt.z - this.position.z);
      const diff = wrapAngle(heading - this.group.rotation.y);
      if (Math.abs(diff) > .9) this.group.rotation.y += diff * Math.min(1, 3 * dt);
    }
    if (!this._rig) return;
    this._resetPose();
    const blinkTime = (this.time + .45 * Math.sin(this.time * .91)) % 3.7;
    this._blink.value = this.sleeping ? 1 : 1 - THREE.MathUtils.smoothstep(Math.abs(blinkTime - 2.8), .01, .095);
    const touch = this._pet?.touch ?? 0, stroke = this._pet?.stroke ?? 0, duck = this._pet?.duck ?? 0;
    this._blink.value = Math.max(this._blink.value, .75 * touch + .23 * stroke, .88 * flinch * flinch);
    this._wary.value = Math.max(watch, flinch);

    // Marcha: frecuencia según la velocidad para que las patas apoyadas no deslicen.
    const speed = this.speed;
    const blend = gaitAt(speed);
    const stride = LEG * blend.swing * this.look.tamano;
    const omega = speed / stride;
    this._phase = (this._phase + (backstep ? -omega : omega) * dt / (Math.PI * 2)) % 1;
    if (this._phase < 0) this._phase++;
    const { sit, lie } = p;
    const move = THREE.MathUtils.clamp(speed / .4, 0, 1) * (1 - lie) * (1 - sit);
    if (!this.riding) this._stride.supportBody(this, sit, lie, move);
    const turn = this._trail.bend * move;
    // En la transición las patas se pliegan antes de que termine de bajar el tronco.
    const sitFold = sit * (1 - sit), lieFold = lie * (1 - lie);
    const breath = Math.sin(this.time * (this.sleeping ? 1.6 : 3.2)) * .006;
    // Los hombros compensan el aliento del pecho sin despegar los dedos.
    const forelegReach = (1.35 + 1.5 * breath) * lie + .67 * lieFold;
    const elbowFold = .051 * lie + .54 * lieFold;
    const hockFold = 2.1 * sit + 1.13 * sitFold + 2.075 * lie + .72 * lieFold;
    DOG_LEGS.forEach(([upper, lower, foot], i) => {
      const t = (this._phase + blend.offsets[i]) * Math.PI * 2;
      const swing = Math.sin(t) * blend.swing * move;
      const lift = Math.max(0, -Math.cos(t)) * move;
      if (i < 2) {
        // Al echarse abre los codos para dejar el hocico entre las patas.
        if (lie) this._turn(upper, 0, (i ? -.115 : .115) * lie);
        this._turn(upper, swing + sit * .59 - forelegReach);
        this._turn(lower, lift * .9 - sit * .12 - elbowFold);
        this._turn(foot, lift * .5 + sit * .02 + lie * 1.12);
      } else {
        this._turn(upper, swing - sit * .66 - lie * 1.1);
        this._turn(lower, -lift * .7 + hockFold);
        this._turn(foot, lift * .6 - sit * 1.22 - lie * 1.1);
      }
    });

    // Tronco: rebote del trote, flexión del galope, sentarse y echarse.
    const gallop = THREE.MathUtils.smoothstep(speed, 4.4, 6);
    // Al trotar el cuerpo cede sobre la diagonal de apoyo y sube en la suspensión.
    const bounce = (.016 * Math.abs(Math.sin(this._phase * Math.PI * 2)) - .013) * move;
    const raiz = this._rig.get('raiz');
    const hop = Math.sin(this._hop * Math.PI) * (this.state === 'board' || this.state === 'jump' ? .36 : .16);
    raiz.bone.position.y += bounce - sit * .277 - lie * .263 + .2 * lieFold * (1 - lie) + hop;
    raiz.bone.position.z -= sit * .04;
    this._turn('pelvis', -sit * .67 + Math.sin(this._phase * Math.PI * 2) * .09 * gallop, 0, 0);
    this._turn('pecho', breath * (4 - 3 * lie) - Math.sin(this._phase * Math.PI * 2) * .08 * gallop,
      .07 * turn, -.08 * turn);
    // Una flexión del pecho deja recorrido a las manos al pisar, con la grupa a su altura de marcha.
    this._rig.get('pecho').bone.position.addScaledVector(this._rig.get('pelvis').axes[1], -.032 * move - .014 * lie);
    if (this.riding) return this._ride.pose(dt);

    // En el primer sobresalto recoge el cuerpo sobre las cuatro patas.
    // Al abrir espacio vuelve a levantar la cabeza para no perderlos de vista.
    const brace = (1 - lie) * (1 - sit) * (.38 * watch + .62 * flinch);
    if (brace) {
      raiz.bone.position.y -= .033 * brace;
      this._rig.get('pecho').bone.position.addScaledVector(this._rig.get('pelvis').axes[1], -.024 * brace);
    }

    // Cabeza: mira a su objetivo, olfatea el suelo, apoya la cabeza al dormir.
    let yaw = .35 * turn, pitch = 0;
    if (this._lookAt) {
      const dx = this._lookAt.x - this.position.x, dz = this._lookAt.z - this.position.z;
      const heading = Math.atan2(dx, dz);
      yaw = THREE.MathUtils.clamp(wrapAngle(heading - this.group.rotation.y), -.8, .8);
      pitch = this._trail.waitFor === this._lookAt ? -.05 : -Math.min(.4, Math.atan2(.4, Math.hypot(dx, dz)));
    } else if (this.guarding && this.state === 'idle') {
      yaw = .43 * Math.sin(this.time * .88);
    } else if (this.state === 'follow' && this._trail.tracking) {
      const player = this._trail.lastPlayer;
      const heading = Math.atan2(player.x - this.position.x, player.z - this.position.z);
      const glance = Math.max(0, Math.cos(this.time * 1.39)) ** 6;
      yaw += glance * THREE.MathUtils.clamp(wrapAngle(heading - this.group.rotation.y), -.55, .55);
      pitch = -.22 * glance;
    }
    if (this._pet) {
      yaw *= .22;
      pitch += .31 * THREE.MathUtils.smoothstep(this._pet.weight, 0, .55);
    }
    this._headYaw = smooth(this._headYaw ?? 0, yaw, 5 + 5 * watch, dt);
    this._headPitch = smooth(this._headPitch ?? 0, pitch, 5 + 5 * watch, dt);
    const nod = Math.sin(this._phase * Math.PI * 4) * .05 * move;
    const nose = p.sniff * (1 - lie) * (1 - sit) * (1 - .75 * gallop);
    const greet = p.tilt * (1 - lie) * (1 - .8 * move) * (1 - (this._pet?.weight ?? 0));
    const tilt = -greet * (.29 + .06 * Math.sin(this.time * 6)) - (this._pet?.side ?? 0) * .1 * stroke;
    this._turn('cuello', p.sit * .62 + nose * 1.04 + p.lie * (this.sleeping ? .91 : .2) + nod + this._headPitch * .5 - .12 * greet + duck + .49 * brace,
      this._headYaw * .6);
    this._turn('cabeza', nose * (.46 + .095 * Math.sin(this.time * 16)) - (this.sleeping ? .115 : 0) * lie +
      this._headPitch * .5 - .2 * p.ears - .11 * greet - .82 * duck - .20 * brace,
      this._headYaw * .4 + nose * .19 * Math.sin(this.time * 6), tilt + Math.sin(this.time * 1.3) * .06 * (1 - move) * (1 - lie));

    // La izquierda es la oreja caída. Sigue más el trote, mientras que la
    // derecha se orienta hacia el ruido y se sacude de vez en cuando.
    const flop = Math.sin(this._phase * Math.PI * 4 + .8) * .25 * move;
    const flick = Math.max(0, Math.sin(this.time * 1.54)) ** 24 * Math.sin(this.time * 32) * (1 - lie);
    const fold = THREE.MathUtils.smoothstep(this._pet?.weight ?? 0, .14, .62);
    this._turn('oreja_L', flop - p.ears * .5, -.2 * greet + .3 * fold + .62 * brace, p.ears * .4 - flop * .3 - .22 * greet - .77 * flinch);
    this._turn('oreja_R', flop * .44 - p.ears * .4, this._headYaw * .3 - .6 * fold - .74 * brace,
      .23 * flick - .31 * p.ears + .16 * greet + .99 * fold + 1.13 * flinch);

    // La fase continúa al cambiar de ánimo, incluso después de horas de partida.
    const joy = Math.max(this._happy, greet, touch);
    const mood = (this.isFriend ? .31 + .13 * Math.sin(this.time * 1.45) + joy * .57 : .2 + joy * .48)
      * (1 - .7 * p.ears) * (1 - lie) * (1 - .9 * watch);
    const rate = (this.isFriend ? 8 : 4) + joy * 10;
    this._tailPhase = (this._tailPhase + dt * rate) % (Math.PI * 2);
    // Al echarse recoge la punta blanca por fuera del muslo y la deja en el suelo.
    const tuck = watch * (1 - lie) * (1 - sit);
    this._turn('cola_1', -.25 - .84 * lie - .68 * tuck, Math.sin(this._tailPhase) * mood * .6 + .44 * lie - turn * .22, -.33 * lie);
    this._turn('cola_2', -.90 * lie - 1.03 * tuck, Math.sin(this._tailPhase - .6) * mood * .7 + .52 * lie, .19 * lie);
    this._turn('cola_3', -.85 * lie - .59 * tuck, Math.sin(this._tailPhase - 1.2) * mood * .8 + 1.72 * lie, -.95 * lie);
    this._stride.apply(this._phase, blend.offsets, stride, move, this.navigation?.district, this.state !== 'idle', brace, backstep);
  }

  destroy() {
    this._leaveBench();
    this._alarm = null;
    if (this._pet) this._pet = this._pet.release();
    this._destroyed = true;
    this._ride.reset(true);
    this.scene.remove(this.group);
    const geometries = new Set(), materials = new Set();
    this.group.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
    });
    // La geometría del modelo pertenece al banco cargado y se comparte entre partidas.
    this.model?.traverse(object => { if (object.isSkinnedMesh) geometries.delete(object.geometry); });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }

  resetNear(position, exact = false) {
    this._syncShelter();
    this._shelter?.cancel();
    this._leaveBench();
    this._alarm = null;
    if (this._pet) this._pet = this._pet.release();
    const wasTraveling = !!this._ride.car;
    this._ride.reset();
    const height = position.y;
    const nearest = exact ? -1 : this.navigation?.nearest?.(position) ?? -1;
    this.position.copy(nearest >= 0 ? this.navigation.point(nearest) : position);
    this.position.y = dogGround(this.navigation?.district, this.position.x, this.position.z, height);
    this.group.position.copy(this.position);
    this._trail.reset();
    this._separated = false;
    this._sniffLeft = 0;
    this._lookAt = null;
    this._still = 0;
    this.speed = 0;
    this._stride?.reset();
    if (wasTraveling) {
      this.state = 'idle';
      this._animate(0);
    }
  }

  restAt(position) {
    // Cuidando el cambuche se queda en su puesto, aunque el jugador duerma en otra parte.
    if (!this.isFriend || this.guarding) return;
    this._syncShelter();
    const porch = this._shelter, district = this.navigation?.district;
    const spot = porch && position.distanceToSquared(porch.center) < 3 ** 2 &&
      porch.choose(this, district?.trafficPedestrians ?? district?.npcs ?? [], null);
    if (spot) {
      // Durante el fundido no avanza la simulación. No redondear el
      // punto de descanso a una baldosa dentro de la cama o de la pared.
      this.resetNear(this.position.distanceToSquared(spot) < .03 ** 2 ? this.position : spot, true);
      this.group.rotation.y = porch.heading;
    } else this.resetNear(position.clone().add(new THREE.Vector3(1, 0, 0)));
    this.sleeping = true;
    this._hop = this._greeting = 0;
    this._headPitch = this._headYaw = 0;
    Object.assign(this._posture, { sit: 0, lie: 1, sniff: 0, alert: 0, tilt: 0, ears: 0 });
    this._animate(0);
  }

  wake() {
    this.sleeping = false;
    this._still = 0;
  }

  samplePawContacts(out) {
    if (!this.riding) this._stride?.samplePawContacts(out, this._posture.lie);
  }
}

const _q = new THREE.Quaternion();

function gaitAt(speed) {
  let i = 0;
  while (i < GAITS.length - 2 && speed > GAITS[i + 1].speed) i++;
  const a = GAITS[i], b = GAITS[i + 1];
  const t = THREE.MathUtils.smoothstep(speed, a.speed + (b.speed - a.speed) * .6, b.speed);
  return {
    offsets: a.offsets.map((o, k) => THREE.MathUtils.lerp(o, b.offsets[k], t)),
    swing: THREE.MathUtils.lerp(a.swing, b.swing, t)
  };
}

// Dónde van los accesorios en el perro en reposo (mira a +Z): el cuello sube inclinado hacia la cabeza.
const NECK = new THREE.Vector3(0, .548, .262), NECK_TILT = .722;
const CAP = new THREE.Vector3(0, .75, .4);
// Sombreado suave con filo donde dos caras se doblan más de 40 grados, igual que el modelo (ARISTA en generar_perro.py).
const CREASE = THREE.MathUtils.degToRad(40);
const _place = new THREE.Object3D(), _color = new THREE.Color();

/** Una pieza de accesorio ya colocada y pintada, lista para fundirse con las demás. */
function piece(geometry, color, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
  const part = geometry.index ? geometry.toNonIndexed() : geometry;
  if (part !== geometry) geometry.dispose();
  _place.position.set(...position); _place.rotation.set(...rotation); _place.scale.set(...scale);
  _place.updateMatrix();
  part.applyMatrix4(_place.matrix);
  part.deleteAttribute('uv');
  const colors = new Float32Array(part.attributes.position.count * 3);
  _color.set(color);
  for (let i = 0; i < colors.length; i += 3) _color.toArray(colors, i);
  part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return part;
}

/** El borde superior abraza la vuelta del cuello. La tela se afloja al
 * caer sobre la pechera, con pliegues y una guarda crema cosida al borde. */
function neckerchief(red, fold) {
  const columns = [-1, -.96, -.93, -.904, -.84, -.69, -.43, -.14, .12, .36, .61, .84, .904, .93, .96, 1];
  const rows = [0, .14, .32, .51, .76, .91, 1];
  const geometry = new THREE.PlaneGeometry(1, 1, columns.length - 1, rows.length - 1);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const u = columns[i % columns.length], v = rows[Math.floor(i / columns.length)];
    const wave = Math.sin(u * 12 + v * 3) * (1 - v);
    const x = Math.sin(1.22 * u) * .096 * (1 - .96 * v) + .007 * v;
    const y = -Math.sqrt(.107 ** 2 - x * x) - .068 * v;
    const z = .023 - .064 * v + .006 * wave - .013 * u * u * (1 - v);
    position.setXYZ(i, x, y, z);
    _color.set(Math.abs(u) === .93 ? 0xe5b480 : Math.abs(u) > .95 ? fold : red)
      .multiplyScalar(.88 + .12 * wave - .1 * v).toArray(colors, i * 3);
  }
  geometry.deleteAttribute('uv');
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const cloth = geometry.toNonIndexed();
  geometry.dispose();
  return cloth;
}

/**
 * Accesorios en el espacio del perro en reposo. Cada uno es una sola malla pintada por vértice, suave y con filo en pliegues y bordes.
 * Los del cuello se arman con el eje del cuello en Z y la nuca en +Y, y luego se inclinan como él.
 */
function createAccessory(kind) {
  let parts;
  if (kind === 'panuelo') {
    const red = 0xbf302d, fold = 0x851d20;
    parts = [
      piece(new THREE.TorusGeometry(.089, .018, 5, 16), red, [0, 0, 0], [.04, .055, .08], [.93, 1.06, 1.52]),
      neckerchief(red, fold),
      // Nudo en la nuca con sus dos puntas.
      piece(new THREE.BoxGeometry(.042, .03, .04), fold, [0, .106, -.004], [0, 0, .5]),
      piece(new THREE.ConeGeometry(.02, .07, 3), fold, [-.034, .104, -.04], [-1.9, 0, .5], [1, 1, .5]),
      piece(new THREE.ConeGeometry(.02, .06, 3), fold, [.03, .112, -.036], [-1.7, 0, -.6], [1, 1, .5])
    ];
  } else if (kind === 'collar') {
    parts = [
      piece(new THREE.TorusGeometry(.087, .011, 4, 12), 0x2a6fb5, [0, 0, 0], [0, 0, 0], [.93, 1.06, 2.2]),
      piece(new THREE.BoxGeometry(.034, .014, .036), 0xc4c6c8, [.05, .08, 0], [0, 0, -.55]),           // hebilla
      piece(new THREE.TorusGeometry(.011, .004, 3, 6), 0xc4c6c8, [0, -.103, .012], [0, Math.PI / 2, 0]), // argolla
      piece(new THREE.CylinderGeometry(.026, .026, .008, 6), 0xd9b44a, [0, -.134, .016], [Math.PI / 2, 0, 0]) // placa
    ];
  } else if (kind === 'gorra') {
    const crown = 0xe39b2a, dark = 0xb5701c;
    parts = [
      piece(new THREE.SphereGeometry(.06, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), crown, [0, 0, 0], [0, 0, 0], [1, .82, 1.08]),
      piece(new THREE.CylinderGeometry(.05, .05, .008, 6, 1, false, -Math.PI / 2, Math.PI), dark, [0, .004, .052], [.2, 0, 0], [1.05, 1, 1.25]),
      piece(new THREE.CylinderGeometry(.011, .011, .008, 5), dark, [0, .049, 0])                          // botón
    ];
  } else {
    return null;
  }
  const geometry = toCreasedNormals(mergeGeometries(parts), CREASE);
  for (const part of parts) part.dispose();
  if (kind === 'gorra') geometry.rotateX(.06).rotateZ(-.1).rotateY(.32).translate(CAP.x, CAP.y, CAP.z); // ladeada
  else geometry.rotateX(-NECK_TILT).translate(NECK.x, NECK.y, NECK.z);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .85, side: THREE.DoubleSide
  }));
  mesh.name = `accesorio-${kind}`;
  mesh.castShadow = true;
  return mesh;
}
