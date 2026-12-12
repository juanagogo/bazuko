// src/entities/Car.js
import * as THREE from 'three';
import { CAR_COOLDOWN, INTERACT_RANGE } from '../utils/constants.js';
import { criticalSpring, spring } from '../character/springs.js';
import { LightDriver } from '../character/LightDriver.js';
import { makeVehicle } from '../world/bogota/vehicles.js';
import { CAR_MODELS } from '../world/bogota/carModels.js';
import { steeringWheel } from '../world/bogota/cabinaCarro.js';
import { layCarLight } from '../world/bogota/carBeam.js';
import { getDriverGeometry, getTrafficDriverGeometry } from '../world/bogota/VehicleBody.js';
import { seatTrafficDriver, reactTrafficDriver } from '../world/bogota/trafficDriver.js';
import { ponerPasajeros } from '../world/bogota/pasajerosBuseta.js';
import { markerGeometry, markerMaterial } from '../world/bogota/carMarker.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { prepararPuerta } from './puertaCarro.js';
import { createImportedModel, disposeImportedInstance, IMPORTED_MODELS } from '../utils/ImportedModels.js';

const SHIRTS = ['#8a2b2b', '#2b4a8a', '#3a3a3a', '#c9b27a', '#2f6b45', '#e0e0e0'];
const SKINS = ['#e0b08a', '#c68a5e', '#9a6440', '#6e4529'];
// A esta distancia ya no se distinguen conductor, espejos ni plumillas: ahorran llamadas de dibujo.
const DETAIL_NEAR = 34, DETAIL_FAR = 40;
// Más lejos el carro se queda con la chapa, sus lámparas y su resplandor; molduras, vidrios, ruedas y plumillas se apagan.
const SIMPLE_NEAR = 52, SIMPLE_FAR = 60;
const TAIL_DAY = .14, TAIL_NIGHT = 1, TAIL_BRAKE = 2.4;

/** Conductor sentado: una sola malla compartida por combinación de ropa y piel; visible por las ventanas. */
function createSeatedDriver(height, material, look = null, cabin = null) {
  const group = new THREE.Group();
  group.name = 'Conductor';
  // El azar va después de crear el grupo, como siempre: así los conductores del tráfico salen con la misma ropa.
  const shirt = look?.shirt ?? SHIRTS[Math.floor(Math.random() * SHIRTS.length)], skin = look?.skin ?? SKINS[Math.floor(Math.random() * SKINS.length)];
  const body = new THREE.Mesh(cabin ? getTrafficDriverGeometry(shirt, skin) : getDriverGeometry(shirt, skin), material);
  body.name = 'Cuerpo del conductor';
  if (cabin) seatTrafficDriver(body, cabin);
  else body.position.y = height;
  group.add(body);
  // Frente hacia +X local; en Colombia se conduce desde el lado izquierdo (−Z).
  group.position.set(.05, 0, -.36);
  return group;
}

// Apariencia de reserva para modo ligero o mientras se carga la ropa elegida.
const PLAYER_LOOK = { shirt: '#2c2a27', skin: '#c68a5e' };

// INTERACT_RANGE (1,8 m) menos este recargo: desde un espejo el aviso se alcanza a un metro.
const MIRROR_REACH_PENALTY = .8;
// El contorno sale unos pasos antes que el aviso, para ver a cuál carro se está llegando, y se esconde algo más lejos de donde
// salió: quien se queda parado en el límite no lo ve entrar y salir.
const MARKER_SHOW = INTERACT_RANGE + 2.2, MARKER_HIDE = MARKER_SHOW + .6, MARKER_FADE = .3;

function carOutline(car, curbZ) {
  const build = () => markerGeometry(car.length, car.width, curbZ);
  return car.vehicle.model === 'todoterrenoPatrulla' ? withVisualRandom(build) : build();
}

export class Car {
  constructor(scene, position, rotation = 0, { traffic = false, kind = null, variant = null, model = null } = {}) {
    this.scene = scene;
    this.used = false;
    this.cooldown = 0;
    this.traffic = traffic;
    this.pursuit = false;
    this.driverInside = true;
    this._visualTime = 0;
    this._roadPhase = 0;
    this._roadBob = 0;
    this._settleY = 0; this._settleV = 0; // muelles: alguien sube o baja y la carrocería se hunde y rebota
    this._emergencia = 0;
    this._wiperPhase = 0;
    this._steering = 0;
    this._motionWeight = 0;
    this._previousSpeed = null;

    this.group = new THREE.Group();
    this.group.position.copy(position);
    this.group.rotation.y = rotation;
    scene.add(this.group);

    // Carro realista (portado de rebusque): particular, taxi o policía; frente hacia +X local
    const resolvedKind = kind ?? (Math.random() < 0.3 ? 'taxi' : 'carro');
    this.kind = resolvedKind;
    this.modelKind = resolvedKind === 'taxi' ? 'car2' : 'car1';
    // Hasta que alguien lo conduce, un parqueado no necesita haz ni ruedas y plumillas separadas.
    const v = makeVehicle(resolvedKind, Number.isFinite(variant) ? Math.trunc(variant) : Math.floor(Math.random() * 10000), { beams: traffic, model, parked: !traffic });
    this.vehicle = v;
    this.length = v.length;
    this.width = v.width;
    // El constructor visual decide qué proyecta sombra: nunca los haces ni los vidrios.
    if (!v.visualManaged) v.group.traverse((o) => {
      if (o.isMesh && !o.material?.transparent) { o.castShadow = true; o.receiveShadow = true; }
    });
    this.group.add(v.group);
    this._bodyRestY = v.bodyVisual?.position.y ?? 0;
    this._wetMaterials = (v.wetMaterials ?? []);
    this._details = v.details ?? [];
    this._simple = false;
    if (v.model === 'buseta') ponerPasajeros(v, variant);

    // Retrovisores (lo que se roba): dos soportes y una sola malla con ambos, que siempre se roban y vuelven juntos.
    this.mirrors = [];
    this.cleanCooldown = 0;
    this._wipeAnim = 0;
    const anchors = v.mirrorAnchors ?? [-1, 1].map(side => new THREE.Vector3(.82, 1.02, side * (v.width / 2 + .1)));
    for (const anchor of anchors) {
      const holder = new THREE.Group();
      holder.name = 'Retrovisor';
      holder.position.copy(anchor);
      (v.bodyVisual ?? this.group).add(holder);
      this.mirrors.push(holder);
    }
    this._mirrorMesh = new THREE.Mesh(v.mirrorGeometry, v.trimMaterial);
    this._mirrorMesh.name = 'Carcasas y lunas de los retrovisores';
    this._mirrorMesh.position.copy(anchors[0]).negate();
    this.mirrors[0].add(this._mirrorMesh);

    // Contorno en el piso: solo en un parqueado y con el jugador cerca (`_updateMarker`).
    this.marker = new THREE.Mesh(carOutline(this), markerMaterial(1));
    this.marker.name = 'Contorno del carro';
    this.marker.visible = false;
    this._markerNear = false;
    this._markerFade = 0;
    this.group.add(this.marker);

    // Solo los carros en circulación llevan conductor; los estacionados activan la alarma.
    const cabin = traffic && this.kind !== 'police' ? this.driverCabin : null;
    this.driver = traffic ? createSeatedDriver(v.driverHeight ?? (this.modelKind === 'car2' ? 1.45 : 1.62), v.trimMaterial, null, cabin) : null;
    this._civilDriver = cabin ? this.driver.children[0] : null;
    if (this.driver) {
      if (v.driverAnchor) this.driver.position.copy(v.driverAnchor);
      (v.bodyVisual ?? this.group).add(this.driver);
    }
    this._detailNear = true;
    // Un parqueado no lo mueve el tráfico; su detalle se ajusta al renderizar. Al de circulación lo lleva el tráfico.
    if (v.bodyVisual && !traffic) v.bodyVisual.onBeforeRender = (renderer, scene, camera) => {
      if (!camera.userData?.sideMirror) this.updateLod(this._distance2FromCamera(camera));
    };
  }

  /** Distancia horizontal al cuadrado desde la cámara; el detalle no mira la altura. */
  _distance2FromCamera(camera) {
    const e = camera.matrixWorld.elements, p = this.group.position;
    const dx = e[12] - p.x, dz = e[14] - p.z;
    return dx * dx + dz * dz;
  }

  /** Ajusta el detalle a la distancia: cerca todo, lejos solo la silueta. Lo llama el tráfico cada cuadro. */
  updateLod(distanceSq) {
    if (this._disposed) return;
    const simple = this._simple ? distanceSq > SIMPLE_NEAR * SIMPLE_NEAR : distanceSq > SIMPLE_FAR * SIMPLE_FAR;
    if (simple !== this._simple) this._setSimple(simple);
    const near = this._detailNear ? distanceSq < DETAIL_FAR * DETAIL_FAR : distanceSq < DETAIL_NEAR * DETAIL_NEAR;
    if (near === this._detailNear) return;
    this._detailNear = near;
    this._applyDetail();
  }

  _setSimple(simple) {
    this._simple = simple;
    for (const detail of this._details) detail.visible = !simple;
    // Lejos la sombra del carro es un borrón que apenas se ve y cuesta un pase extra.
    if (this.vehicle.bodyVisual) this.vehicle.bodyVisual.castShadow = !simple;
    this._applyDetail();
  }

  _applyDetail() {
    const near = this._detailNear && !this._simple;
    this._mirrorMesh.visible = near;
    // El haz solo vuelve a encenderse si es de noche o llueve: el nivel de detalle no lo enciende de día.
    if (this.vehicle.beam) this.vehicle.beam.visible = this._lightsOn === true && !this._simple;
    if (this.driver) {
      // La figura sentada sigue dentro aunque no se dibuje de lejos: `visible` dice quién va al volante.
      this.driver.visible = this.driverInside && !this.driverHidden && !this._playerDriver?.visible;
      this.driver.children[0].visible = near;
      if (this._balanceo && this._civilDriver && (!near || !this.driver.visible)) reactTrafficDriver(this._civilDriver, null);
    }
    for (const wiper of this.vehicle.wipers ?? []) wiper.visible = near;
  }

  /** Muestra u oculta el carro entero; el tráfico lo apaga más allá de la niebla. */
  setDrawn(drawn) {
    if (this._disposed || this.group.visible === drawn) return;
    this.group.visible = drawn;
    // Apagado, el render no gasta el recorrido de matrices de su rama; al encenderlo la recalcula.
    this.group.matrixWorldAutoUpdate = drawn;
    if (drawn) this.group.matrixWorldNeedsUpdate = true;
  }

  /** Muestra u oculta al conductor sentado (se baja del carro o vuelve a subir). */
  setDriverInside(inside) {
    this.driverInside = inside;
    this._applyDetail();
  }

  /** Punto junto a la puerta del conductor, en metros del mundo. Cada modelo la tiene a la altura de su asiento; `side` la pasa al otro lado. */
  driverDoor(target = new THREE.Vector3(), side = this.vehicle.driverDoor?.side ?? -1) {
    this.group.updateMatrixWorld();
    const door = this.vehicle.driverDoor;
    return target.set(door?.x ?? .05, 0, side * (this.width / 2 + .55)).applyMatrix4(this.group.matrixWorld).setY(this.group.position.y);
  }

  /** Centro de la manija dibujada, incluida la inclinación del sardinel y la suspensión. */
  driverDoorHandle(target = new THREE.Vector3(), side = this.vehicle.driverDoor?.side ?? -1) {
    const { driverHandle, bodyVisual, trimMesh, handleVertex } = this.vehicle;
    if (!driverHandle) return null;
    if ((this.danos || this.vehicle.reparando) && handleVertex) {
      const malla = handleVertex.paint ? bodyVisual : trimMesh;
      const i = side === this.vehicle.driverDoor.side ? handleVertex.index : handleVertex.opposite;
      target.fromBufferAttribute(malla.geometry.attributes.position, i);
    } else target.copy(driverHandle).setZ(side * Math.abs(driverHandle.z));
    if (this.puerta?.lado === side) return this.puerta.manija(target);
    return bodyVisual.localToWorld(target);
  }

  abrirPuerta(lado, bloquea) {
    if (this._disposed) return null;
    this.cerrarPuerta();
    return this.puerta = prepararPuerta(this, lado, bloquea);
  }

  cerrarPuerta() {
    this.puerta?.cerrar();
    this.puerta = null;
  }

  get position() { return this.group.position; }
  get driverAvailable() { return this.driverInside !== false && !this.driverDead; }

  /** Si `steal` daría algo: a una patrulla no se le roban los espejos y los ya robados tardan en volver. */
  get stealable() { return this.kind !== 'police' && !this.used && this.cooldown <= 0; }

  /** Si se le puede limpiar el parabrisas: carros particulares y taxis que no se hayan limpiado recientemente y no estén en alarma. */
  get cleanable() { return this.driverAvailable && this.kind !== 'police' && !this.used && (this.cleanCooldown ?? 0) <= 0; }

  /**
   * Distancia para el aviso de robar: al centro o, con un recargo, a un espejo. En un carro largo el espejo queda a varios metros
   * del centro y, sin esto, el aviso no sale parado junto a él. El recargo acorta el alcance desde el espejo a un metro, para que
   * en un carro normal el aviso no salga mucho más lejos ni le quite el turno a una tienda o a la basura que estén más cerca.
   * Sin espejos que robar solo cuenta el centro.
   */
  interactDistance(point) {
    const p = this.group.position, center = p.distanceTo(point);
    if (!this.stealable) return center;
    const cos = Math.cos(this.group.rotation.y), sin = Math.sin(this.group.rotation.y), dy = p.y - point.y;
    let mirror = Infinity;
    for (const { position: a } of this.mirrors) {
      const dx = p.x + a.x * cos + a.z * sin - point.x, dz = p.z - a.x * sin + a.z * cos - point.z;
      mirror = Math.min(mirror, dx * dx + dy * dy + dz * dz);
    }
    return Math.min(center, Math.sqrt(mirror) + MIRROR_REACH_PENALTY);
  }

  preloadModel() {
    // La carrocería administrada conserva ruedas, cristales y piezas móviles al terminar la carga.
    if (this.vehicle.visualManaged || this.kind === 'police') return this._modelPromise ??= Promise.resolve();
    return this._modelPromise ??= createImportedModel(this.modelKind).then(model => {
      if (this._disposed) { disposeImportedInstance(model); return; }
      for (const mirror of this.mirrors) this.group.add(mirror);
      if (this.driver) this.group.add(this.driver);
      this.group.remove(this.vehicle.group);
      this.vehicle.dispose();
      this.importedModel = model;
      this.group.add(model);
      // Las ruedas del GLB están integradas en una sola malla texturizada.
      this.vehicle = { group: model, height: IMPORTED_MODELS[this.modelKind].size[1], wheels: [], tailMat: null,
        dispose() { disposeImportedInstance(model); } };
      // Sus ventanas son opacas: el conductor sentado no se vería y solo añadiría llamadas de dibujo.
      this.driverHidden = true;
      if (this.driver) this.driver.visible = false;
    });
  }

  /**
   * Robar retrovisores.
   * @param {number} caughtMult - mult de probabilidad de atrapar (talentos)
   * @returns { items, caught }
   */
  steal(caughtMult = 1) {
    if (!this.stealable) return null;

    const items = [];
    const mirrorCount = Math.random() < 0.5 ? 2 : 1;
    for (let i = 0; i < mirrorCount; i++) items.push('retrovisor');
    if (!this.traffic && Math.random() < 0.2) items.push('radio');

    const caughtChance = 0.25 * caughtMult;
    const caught = this.driverAvailable && Math.random() < caughtChance;

    this.used = true;
    this.cooldown = CAR_COOLDOWN;
    this.mirrors.forEach((m) => (m.visible = false));
    this._markerFade = 0;
    this.marker.visible = false;

    return { items, caught };
  }

  /**
   * Limpiar el parabrisas del carro.
   * @returns { { success: boolean, generous: boolean } | null }
   */
  cleanWindshield() {
    if (!this.cleanable) return null;
    this.cleanCooldown = 35;
    for (const wiper of this.vehicle.wipers ?? []) wiper.visible = true;
    this._wipeAnim = 2.0;
    return {
      success: true,
      generous: Math.random() < 0.15
    };
  }

  /** Coordenadas locales a vehicle.bodyVisual. Se calculan solo al ocupar la cabina. */
  get driverCabin() {
    const model = CAR_MODELS[this.vehicle.model];
    if (!model?.interior) return null;
    const { id, interior, driver } = model;
    return this._driverCabin ??= { id, interior, driver, wheel: steeringWheel(interior) };
  }

  /** Ángulo en radianes de las manos y los radios de la bocina, positivo hacia la izquierda. */
  get steeringWheelTurn() { return this._driverTurn?.x ?? 0; }

  /** Punto de vista del ocupante en coordenadas de carrocería, sin la pose visual interpolada. */
  localDriverEyes(target) {
    if (this._playerDriver?.children[0]?.visible || !this._seatedCharacter?.eyePosition?.(target)) return null;
    return this.vehicle.bodyVisual.worldToLocal(target);
  }

  /** Soporte del jugador en la carrocería. La figura sencilla cubre el modo ligero y la carga del modelo. */
  setPlayerDriver(on) {
    if (!on) this._releasePlayerDriver();
    if (this._disposed) return;
    const v = this.vehicle;
    if (on && !this._playerDriver) {
      const seat = withVisualRandom(() => createSeatedDriver(
        v.driverHeight ?? (this.modelKind === 'car2' ? 1.45 : 1.62), v.trimMaterial, PLAYER_LOOK));
      seat.name = 'Jugador al volante';
      if (v.driverAnchor) seat.position.copy(v.driverAnchor);
      (v.bodyVisual ?? this.group).add(seat);
      this._playerDriver = seat;
    }
    if (this._playerDriver) this._playerDriver.visible = !!on && !this.driverHidden;
    if (on) this._driverTurn ??= spring();
    else {
      this._driverTurn = null;
      v.girarVolante?.(0);
    }
    // Las molduras se separan de las ruedas al quedar sentado con la puerta cerrada.
    if (!this.puerta) withVisualRandom(() => v.separarRuedas?.(on));
    this._applyDetail();
    if (!on) {
      this._previousSpeed = null;
      this._steering = this._motionWeight = 0;
      // Al estacionarse las plumillas vuelven a la moldura en reposo. El próximo
      // arranque parte de ahí, aunque se hubiera bajado a mitad del barrido.
      this._wiperPhase = 0;
      this.usarSuspensionFisica(false);
    }
  }

  _releasePlayerDriver() {
    this._lightDriver?.dispose();
    this._lightDriver = null;
    this._seatedCharacter?.leaveDriver(this._playerDriver);
    this._seatedCharacter = null;
  }

  updatePlayerDriver(character, dt, speed, impact, gaugeSpeed = 0) {
    const seat = this._playerDriver;
    if (this._disposed || !seat?.visible) return;
    // Un solo resorte sigue el giro de las ruedas. El aro sigue girando aunque se cambie de ropa o de modelo.
    const steering = THREE.MathUtils.clamp(this._steering || 0, -.54, .54);
    const turn = criticalSpring(this._driverTurn, steering * 1.32, 34, Math.min(dt, .1));
    this.vehicle.girarVolante?.(turn, gaugeSpeed);
    const occupant = character?.drivePose ? character : null;
    if (this._seatedCharacter !== occupant) {
      this._releasePlayerDriver();
      this._seatedCharacter = occupant;
    }
    seat.children[0].visible = !this._seatedCharacter?.drivePose(seat, this, dt, speed, impact);
    if (seat.children[0].visible && this.driverCabin) {
      this._lightDriver ??= new LightDriver(seat.children[0], this.driverCabin);
      this._lightDriver.update(turn, character?.look, dt, this, speed, impact);
    }
  }

  /**
   * Alguien sube o baja: la carrocería baja unos centímetros sobre los muelles y rebota amortiguada.
   * Solo se mueve el carro, nunca la cámara.
   */
  settle(strength = 1) {
    if (!Number.isFinite(strength)) return;
    this._settleV -= .32 * Math.max(0, Math.min(1.5, strength));
  }

  recibirChoque(punto, fuerza) {
    if (this._disposed || !(fuerza > 0)) return;
    this.cerrarPuerta();
    this.danos = this.vehicle.abollar?.(punto, fuerza);
    this._ajustarHaz();
    if (fuerza >= .48) this._emergencia = 4.8;
    if (this._suspensionFisica) return; // Rapier ya inclina el chasis sobre sus cuatro muelles.
    this.settle(fuerza * 1.5);
    this._balanceo = { t: 0, cabeceo: punto.a * fuerza * .088, ladeo: -punto.b * fuerza * .12 };
  }

  reparar(panelesActivos) {
    if (this._disposed || !this.danos?.ultimo) return false;
    this.cerrarPuerta();
    if (!this.vehicle.reparar?.(panelesActivos)) return false;
    this.danos = null;
    this._quitarBalanceo();
    this._balanceo = null;
    if (this._civilDriver) reactTrafficDriver(this._civilDriver, null);
    this._emergencia = 0;
    const luces = this.vehicle.signalMaterials;
    if (luces) luces.left.emissiveIntensity = luces.right.emissiveIntensity = .12;
    this._ajustarHaz();
    return true;
  }

  _quitarBalanceo() {
    const body = this.vehicle.bodyVisual;
    if (!body || !this._giroAplicado) return;
    body.rotation.x -= this._giroAplicado.x;
    body.rotation.z -= this._giroAplicado.z;
    this._giroAplicado = null;
  }

  _actualizarBalanceo(dt) {
    this._quitarBalanceo();
    const body = this.vehicle.bodyVisual, golpe = this._balanceo;
    if (!golpe || !body) return;
    golpe.t += dt;
    if (this._civilDriver?.visible && this.driver.visible) reactTrafficDriver(this._civilDriver, golpe);
    if (golpe.t > .85) { this._balanceo = null; return; }
    const k = Math.sin(16 * golpe.t) * Math.exp(-6 * golpe.t);
    golpe.x = golpe.ladeo * k;
    golpe.z = golpe.cabeceo * k;
    body.rotation.x += golpe.x;
    body.rotation.z += golpe.z;
    this._giroAplicado = golpe;
  }

  /** Muelle amortiguado (≈ 2 Hz, casi sin oscilar más de dos veces) que se suma a la carrocería. */
  _updateSettle(dt) {
    if (this._settleY === 0 && this._settleV === 0) return;
    const step = Math.min(dt, 1 / 20), k = 160, c = 15;
    this._settleV += (-k * this._settleY - c * this._settleV) * step;
    this._settleY = Math.max(-.06, Math.min(.03, this._settleY + this._settleV * step));
    if (Math.abs(this._settleY) < 1e-4 && Math.abs(this._settleV) < 1e-3) this._settleY = this._settleV = 0;
    const body = this.vehicle.bodyVisual;
    if (body) body.position.y = this._bodyRestY + this._roadBob + this._settleY;
  }

  /** @param {THREE.Vector3} [playerPosition] sin ella el contorno de un parqueado se apaga */
  update(dt, playerPosition = null) {
    if (!(dt > 0) || this._disposed) return;
    if (this.danos) this.vehicle.animarAbolladuras?.(dt);
    this._updateSettle(dt);
    if (this._balanceo) this._actualizarBalanceo(dt);
    if (this._emergencia > 0) {
      this._emergencia = Math.max(0, this._emergencia - dt);
      const luces = this.vehicle.signalMaterials;
      if (luces) {
        const encendidas = this._emergencia > 0 && (4.8 - this._emergencia) % .8 < .4;
        luces.left.emissiveIntensity = luces.right.emissiveIntensity = encendidas ? 2.5 : .12;
      }
    }
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      if (this.cooldown <= 0) {
        this.used = false;
        this.mirrors.forEach((m) => (m.visible = true));
      }
    }
    if (this.cleanCooldown > 0) {
      this.cleanCooldown = Math.max(0, this.cleanCooldown - dt);
    }
    if (this._wipeAnim > 0) {
      this._wipeAnim = Math.max(0, this._wipeAnim - dt);
      const angle = Math.sin(this._wipeAnim * 12) * 0.45;
      for (const wiper of this.vehicle.wipers ?? []) {
        wiper.rotation.z = angle;
      }
    }
    if (!this.traffic) this._updateMarker(dt, playerPosition);
    // El tráfico avanza sus visuales en cada subpaso. Un estacionado está vacío: no hay quien mueva las plumillas con la lluvia.
  }

  /** Funde el contorno de un parqueado según lo cerca que esté el jugador, medido igual que el aviso de robar. */
  _updateMarker(dt, player) {
    if (this.puerta) {
      this.marker.visible = this._markerNear = false;
      this._markerFade = 0;
      return;
    }
    const reach = this._markerNear ? MARKER_HIDE : MARKER_SHOW;
    this._markerNear = !!player && this.stealable && this.interactDistance(player) < reach;
    const fade = Math.max(0, Math.min(1, this._markerFade + (this._markerNear ? dt : -dt) / MARKER_FADE));
    this.marker.visible = fade > 0;
    if (fade === this._markerFade) return;
    this._markerFade = fade;
    if (fade > 0) this.marker.material = markerMaterial(fade);
  }

  /** Dobla el contorno sobre el sardinel, que queda a `distance` metros del centro hacia `side` en la Z local. */
  setCurb(side, distance) {
    this.marker.geometry = carOutline(this, distance);
    this.marker.rotation.y = side > 0 ? 0 : Math.PI;
  }

  /** Distancia firmada en metros; dirección en radianes (+ izquierda), todo con tiempo de simulación. */
  animateDrive(distance, braking = false, {
    dt = 0, speed, acceleration, steering = 0, turnSignal = null, cambioRumbo = 0, bloqueoTrasero = 0
  } = {}) {
    if (this._disposed) return;
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const travel = Number.isFinite(distance) ? distance : 0;
    const v = this.vehicle;
    // El eje exterior recorre un arco más largo. Usar el cambio de rumbo que
    // resolvió el chasis mantiene la diferencia incluso en un derrape.
    const viraje = Number.isFinite(cambioRumbo) ? cambioRumbo : 0;
    const libre = Number.isFinite(bloqueoTrasero) ? 1 - THREE.MathUtils.clamp(bloqueoTrasero, 0, 1) : 1;
    for (const wheel of v.wheels ?? []) {
      const radius = wheel.userData.radius ?? v.wheelRadius ?? .33;
      const recorrido = travel + (wheel.parent?.position.z ?? 0) * viraje;
      if (radius > 0) wheel.rotation.z -= recorrido * (wheel.userData.front ? 1 : libre) / radius;
    }
    if (this.vehicle.tailMat && braking !== this._braking) {
      this._braking = braking;
      this._applyTail();
    }
    // Una llamada legacy sin dt sigue girando ruedas/freno, pero no inventa tiempo para los efectos.
    if (step <= 0) return;
    this._visualTime += step;
    this._roadPhase = (this._roadPhase + Math.abs(travel) * 2.8) % (Math.PI * 2);
    const velocity = Number.isFinite(speed) ? speed : travel / step;
    const accel = Number.isFinite(acceleration) ? acceleration
      : this._previousSpeed === null ? 0 : (velocity - this._previousSpeed) / step;
    this._previousSpeed = velocity;
    const damp = -Math.expm1(-9 * step);
    const giro = Number.isFinite(steering) ? steering : 0;
    // Al volante, la simulación ya entrega el ángulo que alcanzaron las ruedas este cuadro.
    if (this.driven || this._suspensionFisica) this._steering = giro;
    else this._steering += (THREE.MathUtils.clamp(giro, -.34, .34) - this._steering) * damp;
    for (const pivot of v.frontWheelPivots ?? []) pivot.rotation.y = this._steering;
    this._motionWeight += (Math.min(Math.abs(velocity) / 5, 1) - this._motionWeight) * damp;
    if (v.bodyVisual && !this._suspensionFisica) {
      this._quitarBalanceo();
      const body = v.bodyVisual;
      const pitch = THREE.MathUtils.clamp(accel * .007, -.035, .028);
      const lateral = velocity * velocity * Math.tan(this._steering) / (v.wheelbase ?? this.length * .58);
      const roll = THREE.MathUtils.clamp(lateral * .008, -.035, .035);
      body.rotation.z += (pitch - body.rotation.z) * damp;
      body.rotation.x += (roll - body.rotation.x) * damp;
      this._roadBob = Math.sin(this._roadPhase) * .006 * this._motionWeight;
      body.position.y = this._bodyRestY + this._roadBob + this._settleY;
    }
    if (turnSignal !== this._turnSignal) {
      this._turnSignal = turnSignal;
      this._signalTime = 0;
    }
    this._signalTime = (this._signalTime ?? 0) + step;
    const blink = (this._signalTime ?? 0) % .8 < .4;
    const signals = v.signalMaterials;
    if (signals && !this._emergencia) {
      signals.left.emissiveIntensity = blink && (turnSignal === 'left' || turnSignal === 'hazard') ? 2.5 : .12;
      signals.right.emissiveIntensity = blink && (turnSignal === 'right' || turnSignal === 'hazard') ? 2.5 : .12;
    }
    if (this._isRaining || this._wiperPhase > 0) {
      // Termina el barrido al dejar de llover y aparca en el ángulo de reposo.
      const phase = this._wiperPhase + step / 1.15;
      this._wiperPhase = this._isRaining ? phase % 1 : phase >= 1 ? 0 : phase;
    }
    for (const wiper of v.wipers ?? []) {
      wiper.rotation.z = (wiper.userData.restAngle ?? 0) +
        (wiper.userData.sweepAngle ?? 1.25) * (.5 - .5 * Math.cos(this._wiperPhase * Math.PI * 2));
    }
    const lights = v.policeLights;
    if (lights) {
      const on = Math.floor(this._visualTime / (this.pursuit ? .09 : .16)) % 2 === 0;
      // Con más brillo el tono de pantalla lavaba el rojo a durazno y el azul a lila.
      lights.blue.color.set(on ? '#1a6cff' : '#061028').multiplyScalar(on ? 1.8 : 0.35);
      lights.red.color.set(on ? '#061028' : '#ff1a2a').multiplyScalar(on ? 0.35 : 1.8);
    }
  }

  usarSuspensionFisica(activa) {
    this._balanceo = this._giroAplicado = null;
    if (this._civilDriver) reactTrafficDriver(this._civilDriver, null);
    this._suspensionFisica = activa;
    this._roadBob = this._settleY = this._settleV = 0;
    const cuerpo = this.vehicle.bodyVisual;
    if (cuerpo) {
      cuerpo.position.y = this._bodyRestY;
      cuerpo.rotation.x = cuerpo.rotation.z = 0;
    }
  }

  _applyTail() {
    const level = this._braking ? TAIL_BRAKE : this._lightsOn ? TAIL_NIGHT : TAIL_DAY;
    this.vehicle.tailMat?.color?.set('#ff120a').multiplyScalar(level);
  }

  _ajustarHaz() {
    const luces = this.vehicle.beam?.material.userData.lucesActivas;
    const halos = this.vehicle.flares?.[0]?.geometry.attributes;
    if (!luces || !halos) return;
    for (let i = 0; i < halos.position.count; i += 4) {
      const indice = (halos.facing.getX(i) > 0 ? 0 : 2) + (halos.position.getZ(i) < 0 ? 0 : 1);
      luces.setComponent(indice, halos.corner.getX(i) || halos.corner.getY(i) ? 1 : 0);
    }
  }

  setNight(isNight, isRaining = false, isFoggy = false) {
    if (this._disposed) return;
    this.setWeather({ isRaining });
    // De día los faros van apagados: se encienden con la noche, la lluvia o la neblina. Solo si hay conductor; un parqueado sigue apagado.
    const on = this.traffic && (isNight || isRaining || isFoggy);
    this._lightsOn = on;
    if (!this.traffic) this._braking = false;
    if (this.vehicle.headlightMaterial) this.vehicle.headlightMaterial.emissiveIntensity = !on ? .02 : isNight ? 1.35 : .8;
    this._applyTail();
    const beam = this.vehicle.beam ?? (on && this.driven ? withVisualRandom(() => this.vehicle.prepararHaz?.()) : null);
    if (beam) {
      // La primera vez el haz se viste con el charco de los faros y el rojo de los stops sobre el piso.
      if (on && !beam.userData.pavementLight) {
        const preparar = () => layCarLight(beam, this.vehicle.length);
        if (this.driven) withVisualRandom(preparar);
        else preparar();
        beam.userData.pavementLight = true;
        this._ajustarHaz();
      }
      beam.visible = on && !this._simple;
      // El piso mojado devuelve más luz: con lluvia el charco y el rojo de atrás se marcan más.
      beam.material.opacity = isNight ? (isRaining ? .62 : .5) : isRaining ? .34 : .28;
    }
    if (this.vehicle?.flares) {
      for (const f of this.vehicle.flares) {
        f.visible = on;
        // De noche el halo de faros y stops pesa más contra la calle oscura.
        if (f.material?.uniforms?.uStrength) f.material.uniforms.uStrength.value = isNight ? .85 : .62;
      }
    }
  }

  setWeather({ isRaining = false } = {}) {
    if (this._isRaining === !!isRaining) return;
    this._isRaining = !!isRaining;
    // El esmalte y el vidrio se comparten: la rugosidad de seco quedó guardada en el material, no por carro.
    for (const material of this._wetMaterials) {
      material.roughness = material.userData.dryRoughness * (this._isRaining ? .75 : 1);
    }
  }

  dispose() {
    if (this._disposed) return;
    this.cerrarPuerta();
    this._releasePlayerDriver();
    this._disposed = true;
    this.scene.remove(this.group);
    if (this.vehicle.bodyVisual) this.vehicle.bodyVisual.onBeforeRender = () => {};
    this.group.remove(this.vehicle.group);
    // Conductor, espejos y contorno usan recursos compartidos con el resto de la flota.
    this.vehicle.dispose();
  }
}
