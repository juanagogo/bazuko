// src/systems/CarjackSystem.js
// Robo de carros: forzar la puerta de uno estacionado, manejarlo por la ciudad y bajarse para dejarlo estacionado.
import * as THREE from 'three';
import { modoEntrada } from '../core/modoEntrada.js';
import { EmpujeParqueados, guardarPuesto, restitucionParqueado } from './EmpujeParqueados.js';
import { proyectarHazJugador } from '../world/bogota/carBeam.js';
import { distanceToCarBody, pathToDriverDoor } from './boardingPath.js';
import { apoyarCarroAlBajar, apoyarModelo, huellaRuedas, poseDeApoyo } from './apoyoCarro.js';
import { LlantasEnCharcos } from './LlantasEnCharcos.js';
import { OrientedBox, horizontalBoxDepth } from '../utils/OrientedBox.js';
import { circleBoxContact } from './pedestrianContact.js';
import { MandosCarro } from './MandosCarro.js';
import { RodaduraCarro } from './RodaduraCarro.js';
import { PasoPeatones } from './PasoPeatones.js';
import { TraficoCercano } from './TraficoCercano.js';
import { actualizarCompresion, contactoCarro, impulsoNormal, MIN_ABOLLADURA, registrarImpacto, UMBRAL_FRENADA } from './impactoCarro.js';
import { TallerCarro } from './TallerCarro.js';
import { crearTablero, actualizarTablero } from '../ui/TableroCarro.js';

export const CARJACK = {
  key: 'KeyY',
  reach: 1.3,            // metros desde la carrocería para alcanzar la puerta
  exitSpeed: 2,          // velocidad máxima para bajarse
  maxSpeed: 15,          // ≈ 54 km/h
  reverseSpeed: 5,
  acceleration: 6.5,
  braking: 13,
  handbrake: 18,
  drag: 1.4,
  wetGrip: .66,          // fracción del agarre en seco sobre pavimento empapado
  alarmChance: 0.55,
  cameraDistance: 8.5,
  cooldown: 1.2,
  xp: 25,
  maxWade: .3,           // m de agua bajo el frente del carro: más hondo no se mete (lago)
  homeAway: .05,         // m desde su puesto: más corrido, el carro dejado vuelve a él cuando nadie lo ve
  homeTurn: .035,        // rad (2°) de giro respecto a su puesto: más girado, también vuelve
  homeCheck: 1           // s entre una mirada y otra a los carros dejados lejos de su puesto
};

/** Tiempos (s) de subir y bajar: caminar hasta la puerta, forzarla, meterse; y al revés. */
export const BOARDING = {
  walkSpeed: 2.2,      // m/s hasta la puerta
  maxStep: .6,         // desnivel máximo de un paso junto a la puerta
  maxWalk: .7,         // s como máximo; si queda lejos se acorta el paso
  force: .45,          // forzar la puerta de un estacionado
  slip: .3,            // agacharse y entrar al asiento
  swing: .373,         // dar paso a la hoja al abrirla
  pull: .41,           // fracción del giro mientras aún se aferra a la manija
  close: .235,         // jalar la puerta desde el asiento
  cameraReturn: .9,    // s en que la cámara vuelve a su distancia a pie al bajarse
  stepOut: .45,        // bajarse y alejarse un paso
  crossSeat: .48,      // pasar a la silla del acompañante si el otro lado está cerrado
  duck: .22            // m que baja el cuerpo al meterse
};

const smooth = t => t * t * (3 - 2 * t);
const PASO_HABITUAL = 1 / 120;
const DURACION_GOLPE = 1 / 30; // s para que las dos caras próximas de una esquina detengan el carro
const UMBRAL_GOLPE = 6; // m/s

/** ¿Está mirando alrededor con las flechas? Mientras tanto la cámara no se devuelve detrás del carro. */
const lookingAround = input => ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].some(code => input.isDown?.(code));

const NO_INPUT = { axis: { x: 0, z: 0 }, isDown: () => false, consumePress: () => false };
const body = new OrientedBox(), bounds = new THREE.Box3();
const previousBody = new OrientedBox(), previousBounds = new THREE.Box3();
const axisNormal = new THREE.Vector3(), contactNormal = new THREE.Vector3();
const postContact = {};
const pedestrian = new OrientedBox(), pedestrianBounds = new THREE.Box3();
pedestrian.halfSize.set(.4, .7, .4);

const cargarChasis = () => import('./CarroFisico.js').then(modulo => modulo.prepararCarroFisico());

export { distanceToCarBody };

/** El bajo de la carrocería libra el sardinel y el techo queda a 1,5 m sobre el apoyo. */
function setCarBody(shape, broad, car, x, y, z, heading) {
  shape.center.set(x, y + .9, z);
  shape.halfSize.set(car.length / 2, .6, car.width / 2);
  shape.setYaw(heading);
  shape.getBounds(broad);
}

/** Separa la carrocería del tramo cilíndrico del tronco o poste que alcanza su altura. */
function carPostDepth(shape, broad, { box, contactRadius }, normal) {
  const { min, max } = box;
  if (broad.max.y <= min.y || broad.min.y >= max.y || !broad.intersectsBox(box)) return 0;
  const x = (min.x + max.x) / 2 - shape.center.x, z = (min.z + max.z) / 2 - shape.center.z;
  const forward = shape.axes[0], side = shape.axes[2];
  if (!circleBoxContact(x * forward.x + z * forward.z, x * side.x + z * side.z, 0, 0,
    shape.halfSize.x, shape.halfSize.z, contactRadius, postContact) || postContact.depth <= 1e-7) return 0;
  // El fuste está fijo. El carro se aparta en el sentido contrario a la normal del círculo.
  if (normal) normal.copy(forward).multiplyScalar(-postContact.nx).addScaledVector(side, -postContact.nz);
  return postContact.depth;
}

export class CarjackSystem {
  constructor(game, { fisica = false, cargarFisica = cargarChasis, tablero = true } = {}) {
    this.game = game;
    this.fisica = fisica;
    this._cargarFisica = cargarFisica;
    this.fisicaLista = null;
    this.chasis = null;
    this.car = null;       // carro que maneja el jugador
    this.stolen = null;    // último carro robado
    this.speed = 0;        // m/s a lo largo del frente (+X local); negativo en reversa
    this.velocidadLateral = 0;  // +Z local, el neumático recupera el agarre después de un choque
    this.giroChoque = 0;        // rad/s de guiñada que dejó el impacto
    this.pasoPeatones = new PasoPeatones();
    this.traficoCercano = new TraficoCercano();
    this.empujeParqueados = new EmpujeParqueados(this);
    this._instanteTrafico = 0;
    this.avisoPito = 0;
    this.cooldown = 0;
    this.prompt = null;
    this.target = null;
    this._savedCameraDistance = null;
    this._cameraReturn = null; // { from, to, t }: la cámara se acerca de a poco al bajarse
    this._audioEntry = { car: null, speed: 0, personBlocked: false };
    this.taller = new TallerCarro();
    this.transition = null; // subir o bajar en curso: { kind, phase, t, ... }
    // Carros que ya robó: volver a subirse a uno no es otro robo (sin alarma, fichado ni experiencia).
    this._owned = new WeakSet();
    this._waterToast = 0;
    this._restoHabitual = 0;
    this._poseHabitual = null;
    this._golpePendiente = null;
    this.impulsoVista = null;
    // Carros que dejó lejos de su puesto: vuelven a él cuando el jugador se aleja y no los ve.
    this._away = [];
    this._homeTimer = 0;
    this._sueloCarro = (x, z, y) => this._ground(x, z, y);
    this._poseApoyo = { rotacion: new THREE.Quaternion() };
    this._llantasEnCharcos = new LlantasEnCharcos(this, CARJACK.maxSpeed);
    this._dom = tablero ? crearTablero() : null;
  }

  get driving() { return !!this.car; }
  get posicionVisual() { return this._poseHabitual?.posicion ?? null; }
  get rumboVisual() { return this._poseHabitual?.rumbo ?? null; }
  get alturaVisualModelo() { return this._poseHabitual?.alturaModelo ?? null; }

  // Después de un golpe puede seguir deslizándose de lado con poca velocidad sobre el frente.
  _rapidez() {
    return Math.hypot(this.speed, this.velocidadLateral);
  }

  /** Entrada para el audio de motores: el carro robado sigue sonando al manejarlo. */
  get audioEntry() {
    if (!this.car || this.transition) return null;
    this._audioEntry.car = this.car;
    this._audioEntry.speed = Math.abs(this.speed);
    return this._audioEntry;
  }

  _actualizarTablero() {
    if (this._dom) actualizarTablero(this._dom, Math.round(this._rapidez() * 3.6), this.car?.danos, this.taller);
  }

  /** ¿Es un carro que ya robó en esta sesión? */
  _isOwn(car) {
    return !!car && (car === this.stolen || this._owned.has(car));
  }

  _findTarget() {
    const player = this.game.player;
    if (!player?.position || player.isStunned || player.hasCart || player.isRagdollActive) return null;
    let best = null, bestDistance = CARJACK.reach;
    // Solo los estacionados.
    for (const car of this.game.cars ?? []) {
      if (Math.abs(car.position.y - player.position.y) > 1.5) continue;
      const d = distanceToCarBody(player.position, car);
      if (d < bestDistance) { bestDistance = d; best = { car }; }
    }
    return best;
  }

  /**
   * Avanza el sistema. Devuelve true mientras el jugador maneja, para que el
   * juego omita el movimiento a pie y las interacciones de ese cuadro.
   */
  update(dt, input) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.avisoPito = Math.max(0, this.avisoPito - dt);
    this.prompt = null;
    this._easeCamera(dt);
    actualizarCompresion(this, dt);
    this.empujeParqueados.actualizar(dt);
    this._returnAbandoned(dt);
    const player = this.game.player;
    // Un golpe al bajarse corta el paso: el cuerpo ya es del golpe.
    if (this.transition?.kind === 'exit' && player?.isStunned) {
      this.transition.car.cerrarPuerta?.();
      this.transition = null;
      return false;
    }
    if (this.transition) {
      // Mientras sube o baja nada lo interrumpe: ni el movimiento a pie ni el volante.
      this._animateTransition(dt);
      return true;
    }
    if (this.car) {
      // Aturdido por un golpe (la camioneta, el conductor bravo): el carro sigue rodando, sin manos en el volante.
      if (player?.isStunned) { player.tickWheelStun?.(dt); this._drive(dt, NO_INPUT); return true; }
      // Cada pulsación se consume una sola vez: no hace falta enfriamiento para bajarse.
      if (input.consumePress(CARJACK.key)) {
        if (this._rapidez() > CARJACK.exitSpeed) this._toast('Tengo que frenar antes de bajarme.', 'warn');
        else if (this.exit()) return false;
        else this._toast('No hay por dónde bajarme.', 'warn');
      }
      if (input.consumePress('KeyG') && this.avisoPito <= 0) {
        const { x, y, z } = this.car.position;
        this.avisoPito = .9;
        this._emit('car-honk', { x, y, z, driver: this.car });
      }
      this._drive(dt, input);
      return true;
    }
    // En pantalla táctil no hay botón para bajarse, así que tampoco se ofrece subirse; con la barra del cosquilleo
    // abierta la Y no le quita el turno.
    const blocked = this.cooldown > 0 || modoEntrada() === 'tactil' || this.game.steal?.minigameActive || this.game.bench?.active;
    this.target = blocked ? null : this._findTarget();
    if (!this.target) { this._access = null; return false; }
    const { car } = this.target;
    // El tráfico puede tapar una puerta durante unos instantes. Anticipar el
    // acceso cerca del carro y volver a comprobarlo al pulsar la tecla.
    if (car.driverDoorHandle && (this._access?.car !== car || (this._access.remaining -= dt) <= 0)) {
      const plan = this._planBoarding(car);
      this._access = { car, remaining: .20, blocked: plan === false, opposite: plan?.opposite };
    }
    const own = this._isOwn(car);
    if (this._access?.blocked) this.prompt = 'No hay paso hasta la puerta';
    else if (this._access?.opposite) this.prompt = own ? '[Y] Subirme por el lado del pasajero' : '[Y] Forzar la puerta del pasajero';
    else this.prompt = own ? '[Y] Subirme a mi carro' : '[Y] Forzar la puerta y robarme el carro';
    if (input.consumePress(CARJACK.key)) this.enter(this.target);
    return !!this.car;
  }

  enter({ car, alVolante = false }) {
    if (this.fisica && this.car) return;
    const game = this.game;
    this.transition?.car.cerrarPuerta?.();
    // En la pista se parte sentado en un vehículo propio.
    const boarding = alVolante ? null : this._planBoarding(car);
    this._access = null;
    if (alVolante) this._owned.add(car);
    if (boarding === false) {
      this._toast('No hay paso. Tengo que acercarme a una puerta libre.', 'warn');
      return false;
    }
    // Si da un rodeo, la alarma y el robo esperan hasta que alcance la puerta.
    this._terminarManejoHabitual();
    this.speed = 0;
    this.velocidadLateral = this.giroChoque = 0;
    if (!boarding?.detour) this._takeCar(car);
    this.car = car;
    this._remove(car);
    // Guarda su puesto para devolverlo si lo deja botado. Sigue apoyado mientras el jugador camina hasta la puerta.
    guardarPuesto(car);
    this._ruedasApoyo = huellaRuedas(car);
    this.mandos = new MandosCarro(this._ruedasApoyo[0].x - this._ruedasApoyo[2].x);
    this.rodadura = new RodaduraCarro(CARJACK);
    if (game.player) {
      game.player.atWheel = true;
      game.player.stowBasket?.();
    }
    // La patrulla lo ve por los vidrios: la caja del carro que maneja no tapa su línea de vista (CombatGeometry).
    car.driven = true;
    car.traffic = true; // luces encendidas mientras se maneja
    if (car.marker) car.marker.visible = false;
    this._actualizarLuces(car);
    game.player?.velocity?.set?.(0, 0, 0);
    this.transition = boarding;
    const rig = game.cameraRig;
    if (rig) {
      // Si se vuelve a subir mientras la cámara aún regresaba, la distancia a pie es la de destino.
      this._savedCameraDistance ??= this._cameraReturn?.to ?? rig.distance;
      this._cameraReturn = null;
      if (boarding?.contact && rig.mode === 'third-person') {
        // Se distingue la manija a la distancia de caminar. Apartarse al cerrar la puerta.
        boarding.cameraDistance = rig.distance;
      } else rig.distance = CARJACK.cameraDistance;
      // Sin subir animado (pruebas, sin cuerpo) la cámara salta detrás; si no, gira mientras se sube.
      if (rig.mode === 'third-person' && !this.transition) rig.yaw = car.group.rotation.y - Math.PI / 2;
    }
    this.cooldown = CARJACK.cooldown;
    if (!this.transition) this._finishBoarding();
  }

  _takeCar(car) {
    if (!this._isOwn(car)) {
      if (Math.random() < CARJACK.alarmChance) {
        this.game.audio?.playCarAlarm?.(car);
        this._toast('Forcé la puerta y saltó la alarma.', 'death');
      } else {
        this._toast('Forcé la puerta sin hacer ruido.', 'rare');
      }
      this._raiseWanted();
      this.game.stats?.addXP?.(CARJACK.xp, this.game.talents);
    }
    this.stolen = car;
    this._owned.add(car);
    car.robado = true;
  }

  /** Se baja por el primer lado libre (izquierda, derecha, delante, detrás). Sin ninguno libre no se baja: devuelve false. */
  exit() {
    const game = this.game, car = this.car;
    if (!car) return false;
    if (this.fisica && this._rapidez() > CARJACK.exitSpeed) return false;
    if (this.fisica && this.transition?.kind === 'enter') {
      const { from } = this.transition;
      game.player.position.copy(from);
      game.player.root.position.copy(from);
      this.reset();
      return true;
    }
    const h = car.group.rotation.y;
    const fx = Math.cos(h), fz = -Math.sin(h);
    const lx = -Math.sin(h), lz = -Math.cos(h); // izquierda del conductor
    const sideOffset = car.width / 2 + 0.7, endOffset = car.length / 2 + 0.7;
    const options = [[lx * sideOffset, lz * sideOffset], [-lx * sideOffset, -lz * sideOffset],
      [fx * endOffset, fz * endOffset], [-fx * endOffset, -fz * endOffset]];
    const from = new THREE.Vector3(), to = new THREE.Vector3();
    const spot = options.find(([dx, dz]) => {
      to.set(car.position.x + dx, car.position.y, car.position.z + dz);
      const ground = this._ground(to.x, to.z, car.position.y);
      if (Number.isFinite(ground)) to.y = ground;
      if (Math.abs(to.y - car.position.y) > BOARDING.maxStep) return false;
      const inward = Math.min(.45 / Math.hypot(dx, dz), .5);
      from.copy(to);
      from.x -= dx * inward;
      from.z -= dz * inward;
      return !this._pointBlocked(to.x, to.z, to.y, car, from);
    });
    if (!spot) return false;
    // Dejar libre el arco de cierre detrás de la manija, sin perder la salida
    // lateral cuando el último paso hacia atrás lo impide una pared.
    if (car.vehicle?.driverHandle && (spot === options[0] || spot === options[1])) {
      const retroceso = Math.max(0, .46 - car.vehicle.driverHandle.x);
      const x = to.x - fx * retroceso, z = to.z - fz * retroceso;
      const ground = this._ground(x, z, to.y);
      const y = Number.isFinite(ground) ? ground : to.y;
      if (Math.abs(y - car.position.y) <= BOARDING.maxStep && !this._pointBlocked(x, z, y, car, from)) to.set(x, y, z);
    }
    this.transition?.car.cerrarPuerta?.();
    this._estacionar();
    const player = game.player;
    player.velocity?.set?.(0, 0, 0);
    // Sale desde la puerta, agachado, y da un paso hasta el sitio libre.
    this.transition = { kind: 'exit', phase: 'stepOut', t: 0, from, to, car,
      yaw: Math.atan2(spot[0], spot[1]) };
    if (player.root) {
      player.root.position.copy(from);
      player.root.position.y -= BOARDING.duck;
      player.root.rotation.y = this.transition.yaw;
      player.root.visible = true;
    }
    player.position.copy(from);
    player.atWheel = false;
    this._leave(car);
    car.driven = false;
    car.setPlayerDriver?.(false);
    const lado = spot === options[0] ? -1 : spot === options[1] ? 1 : 0;
    if (lado) this._abrirPuerta(this.transition, lado);
    if (this.transition.puerta && player.root) {
      player.root.rotation.y = h + Math.PI / 2;
      player.character?.fitBoarding?.(this.transition, 1);
    }
    if (!this.fisica) car.settle?.(.8);
    car.traffic = false; // queda estacionado: se le pueden robar los espejos
    this._actualizarLuces(car);
    if (car.marker) car.marker.visible = !car.used && !this.transition.puerta;
    // La cámara no salta hacia el jugador: vuelve a su distancia mientras se baja.
    if (game.cameraRig && this._savedCameraDistance != null) {
      this._cameraReturn = { from: game.cameraRig.distance, to: this._savedCameraDistance, t: 0 };
    }
    this._savedCameraDistance = null;
    this.car = null;
    this.speed = this.velocidadLateral = this.giroChoque = 0;
    this.cooldown = CARJACK.cooldown;
    if (this._dom) this._dom.hud.hidden = true;
    return true;
  }

  /**
   * Sale del carro sin colocar al jugador (recuperación o arresto). Con `perdido` (lo cogió la Policía
   * manejándolo) el carro deja de ser suyo: volver a subirse es otro robo.
   */
  reset({ perdido = false } = {}) {
    const car = this.car;
    this.transition?.car.cerrarPuerta?.();
    this._estacionar();
    this.empujeParqueados.reset();
    actualizarCompresion(this, Infinity);
    if (car && perdido) {
      this._owned.delete(car);
      if (this.stolen === car) this.stolen = null;
    }
    if (car) {
      car.driven = false;
      car.traffic = false;
      car.setPlayerDriver?.(false);
      this._actualizarLuces(car);
      if (car.marker) car.marker.visible = !car.used;
      this._leave(car);
    }
    if (this.game.player) this.game.player.atWheel = false;
    this.game.player?.character?.clearHandContact?.();
    this.transition = null;
    if (this.game.player?.root) this.game.player.root.visible = true;
    const restore = this._savedCameraDistance ?? this._cameraReturn?.to;
    if (this.game.cameraRig && restore != null) this.game.cameraRig.distance = restore;
    this._savedCameraDistance = null;
    this._cameraReturn = null;
    this.car = null;
    this.speed = this.velocidadLateral = this.giroChoque = 0;
    this.prompt = null;
    this.target = null;
    this._access = null;
    if (this._dom) this._dom.hud.hidden = true;
  }

  dispose() {
    this._golpePendiente = null;
    this.reset();
    this._dom?.hud.remove?.();
    this._dom = null;
  }

  /**
   * Lo deja donde quedó; si no está en su puesto tal como estaba (corrido, girado o enderezado), entra en la lista de
   * los que vuelven a él.
   */
  _leave(car) {
    const home = car._puesto;
    if (!home || this._away.includes(car)) return;
    const body = car.vehicle?.group;
    const turn = Math.abs(Math.atan2(Math.sin(car.group.rotation.y - home.h), Math.cos(car.group.rotation.y - home.h)));
    const moved = Math.hypot(car.position.x - home.x, car.position.z - home.z) > CARJACK.homeAway || turn > CARJACK.homeTurn ||
      (body && (Math.abs(body.rotation.x - home.tilt) > 1e-4 || Math.abs(body.position.y - home.lift) > 1e-3 ||
        Math.abs(body.rotation.z) > 1e-4));
    if (moved) this._away.push(car);
  }

  _remove(car) {
    const i = this._away.indexOf(car);
    if (i >= 0) this._away.splice(i, 1);
  }

  /**
   * El carro dejado lejos de su puesto vuelve a él, con su ladeo del sardinel, cuando el jugador no ve ni el carro ni
   * el puesto (más allá de la niebla, como el tráfico atascado que se retira) y el puesto está libre. Si el jugador
   * sigue cerca, el carro se queda donde lo dejó.
   */
  _returnAbandoned(dt) {
    if (!this._away.length) return;
    this._homeTimer -= dt;
    if (this._homeTimer > 0) return;
    this._homeTimer = CARJACK.homeCheck;
    const player = this.game.player?.position;
    if (!player) return;
    const far = this.game.traffic?._resizeDistance?.() ?? 60, farSq = far * far;
    for (let i = this._away.length - 1; i >= 0; i--) {
      const car = this._away[i], home = car._puesto;
      if (car === this.car) { this._away.splice(i, 1); continue; }
      const dc = (car.position.x - player.x) ** 2 + (car.position.z - player.z) ** 2;
      const dh = (home.x - player.x) ** 2 + (home.z - player.z) ** 2;
      if (dc < farSq || dh < farSq || this._homeTaken(car, home)) continue;
      car.position.set(home.x, home.y, home.z);
      car.group.rotation.y = home.h;
      const body = car.vehicle?.group;
      if (body) {
        body.rotation.set(home.tilt, 0, 0);
        body.position.y = home.lift;
      }
      this.empujeParqueados.alVolver(car);
      this._away.splice(i, 1);
    }
  }

  /** ¿Hay alguien o algún otro vehículo encima del puesto? */
  _homeTaken(car, home) {
    setCarBody(body, bounds, car, home.x, home.y, home.z, home.h);
    for (const entry of this.game.collisions?.dynamicColliders ?? []) {
      if (entry.vehicle !== car && horizontalBoxDepth(body, bounds, entry) > 0) return true;
    }
    return this.empujeParqueados.ocupanPuesto(car, home);
  }

  /** Punto junto a la puerta del conductor; si el modelo no lo da, el costado izquierdo. */
  _doorPoint(car, lado) {
    if (typeof car.driverDoor === 'function') return car.driverDoor(new THREE.Vector3(), lado);
    const h = car.group.rotation.y, side = car.width / 2 + .55;
    return new THREE.Vector3(car.position.x - Math.sin(h) * side, car.position.y, car.position.z - Math.cos(h) * side);
  }

  _abrirPuerta(tr, lado) {
    const car = tr.car;
    const puerta = car.abrirPuerta?.(lado, (x, z, y) => this._pointBlocked(x, z, y, car));
    if (!puerta) return;
    tr.puerta = puerta;
    const ancla = car.vehicle.driverAnchor;
    tr.asiento = car.group.localToWorld(new THREE.Vector3(ancla.x, 0, lado * Math.abs(ancla.z)));
    if (tr.kind === 'exit' && lado !== car.vehicle.driverDoor.side) {
      tr.cruce = 0;
      tr.desdeSilla = car.group.localToWorld(new THREE.Vector3(ancla.x, 0, ancla.z));
      tr.hastaSilla = tr.asiento.clone();
      tr.asiento.copy(tr.desdeSilla);
    } else this.game.audio?.playCarDoor?.(car, 'open');
    if (tr.kind !== 'enter') return;
    // Al jalar la manija se retira hacia atrás. Junto a un poste el paso se acorta.
    const h = car.group.rotation.y, fraccion = Math.min(1, puerta.giro / .8);
    tr.retiro = tr.door.clone();
    for (let i = 1; i <= 4; i++) {
      const k = i * .25 * fraccion;
      const x = tr.door.x + k * (-.39 * Math.cos(h) + lado * .31 * Math.sin(h));
      const z = tr.door.z + k * (.39 * Math.sin(h) + lado * .31 * Math.cos(h));
      const y = tr.groundAt(x, z, tr.retiro.y);
      if (y === null) break;
      tr.retiro.set(x, y, z);
    }
  }

  _cerrarPuerta(tr) {
    if (!tr.puerta) return;
    if (tr.car.puerta === tr.puerta) {
      if (!tr.cerrada) this.game.audio?.playCarDoor?.(tr.car, 'close');
      tr.car.cerrarPuerta();
    }
    tr.puerta = null;
  }

  _planBoarding(car, opposite = false) {
    const player = this.game.player;
    if (!player?.position || !player.root) return null;
    const lado = (opposite ? -1 : 1) * (car.vehicle?.driverDoor?.side ?? -1);
    const door = this._doorPoint(car, lado);
    const handle = car.driverDoorHandle?.(new THREE.Vector3(), lado);
    const h = car.group.rotation.y, yaw = h + (lado > 0 ? Math.PI : 0);
    if (handle) {
      // Hombro derecho junto a la manija izquierda, e inversamente al otro lado.
      door.x = handle.x + .18 * Math.cos(h) + lado * .34 * Math.sin(h);
      door.z = handle.z - .18 * Math.sin(h) + lado * .34 * Math.cos(h);
    }
    const ground = this._ground(door.x, door.z, car.position.y);
    if (Number.isFinite(ground)) door.y = ground;
    const from = player.position.clone();
    const groundAt = (x, z, prev) => {
      const floor = this._ground(x, z, prev), y = Number.isFinite(floor) ? floor : prev;
      return Math.abs(y - prev) <= BOARDING.maxStep && !this._pointBlocked(x, z, y, car) ? y : null;
    };
    // Se prefiere rodear el capó o el baúl. Solo se cambia de asiento cuando
    // otro vehículo, una pared o un desnivel impide pararse junto a la manija.
    if (handle && !opposite && groundAt(door.x, door.z, car.position.y) === null && car.driverCabin) {
      return this._planBoarding(car, true);
    }
    const route = car.driverDoor || car.kind === 'taxi' ? pathToDriverDoor(car, from, door, groundAt, lado) : [door];
    if (!route) return false;
    let previous = from, distance = 0;
    const legs = route.map(to => {
      const length = Math.hypot(to.x - previous.x, to.z - previous.z);
      const leg = { from: previous, to, start: distance, length };
      distance += length; previous = to;
      return leg;
    });
    const detour = legs.length > 1;
    const walk = detour ? distance / (player.speedWalk || BOARDING.walkSpeed) : Math.min(BOARDING.maxWalk, distance / BOARDING.walkSpeed);
    return { kind: 'enter', phase: 'walk', t: 0, car, lado, opposite, from, door, legs, index: 0, distance, detour, groundAt,
      contact: handle ? { right: lado < 0 ? handle : null, left: lado > 0 ? handle : null, weight: 0, yaw, lean: .29, basket: false } : null,
      walk, speed: walk > 0 ? distance / walk : 0 };
  }

  /** La raíz a pie se oculta y el modelo visible pasa a la carrocería mientras ceden los muelles. */
  _finishBoarding() {
    if (this.transition?.kind === 'enter') this.game.audio?.playCarStart?.(this.car);
    const player = this.game.player;
    if (this.transition?.opposite) player?.character?.clearHandContact?.();
    if (player?.root) {
      player.root.visible = false;
      player.root.position.y = this.car?.position.y ?? player.root.position.y;
    }
    this.car?.settle?.(1);
    this.car?.setPlayerDriver?.(true);
    this._apoyarModelo();
    this.transition = null;
    this._syncPlayer();
    this.car?.updatePlayerDriver?.(player?.character, 0, this.speed, null);
    if (this._dom) {
      this._actualizarTablero();
      this._dom.hud.hidden = false;
    }
    if (this.fisica && !this._falloFisica) this._prepararFisica();
  }

  _prepararFisica() {
    const car = this.car;
    this._fabricaFisica ??= Promise.resolve().then(this._cargarFisica);
    const sesion = this._fabricaFisica.then(crear => {
      // Puede haberse bajado y vuelto a subir al mismo carro mientras cargaba el módulo.
      if (this.fisicaLista !== sesion) return null;
      try {
        car.usarSuspensionFisica?.(true);
        this.chasis = crear(this);
        this._terminarManejoHabitual();
        return this.chasis;
      } catch (error) {
        car.usarSuspensionFisica?.(false);
        throw error;
      }
    }).catch(error => {
      if (!this._falloFisica) console.warn('No se pudo activar la física del carro. Se conserva la conducción habitual.', error);
      this._falloFisica = true;
      return null;
    });
    this.fisicaLista = sesion;
  }

  _estacionar() {
    this.game.audio?.stopCarStart?.();
    this._terminarManejoHabitual();
    this.fisicaLista = null;
    if (this.chasis) this.chasis.liberar();
    else if (this.car && this.transition?.kind !== 'enter') {
      apoyarCarroAlBajar(this.car, this._sueloCarro);
    }
    this.chasis = null;
  }

  _animateTransition(dt) {
    const tr = this.transition, player = this.game.player;
    tr.t += dt;
    const car = tr.car, faceCar = tr.contact?.yaw ?? Math.atan2(car.position.x - player.position.x, car.position.z - player.position.z);
    if (tr.kind === 'enter') {
      const rig = this.game.cameraRig;
      if (rig?.mode === 'third-person' && !rig._drag) {
        // En el último paso se ve el costado. Al volante se recupera la vista trasera.
        const target = car.group.rotation.y - Math.PI / 2 + (tr.contact && tr.phase !== 'close' ? tr.lado * .86 : 0);
        rig.yaw += Math.atan2(Math.sin(target - rig.yaw), Math.cos(target - rig.yaw)) * (1 - Math.exp(-4 * dt));
      }
      if (tr.phase === 'walk') {
        const k = tr.walk > 0 ? Math.min(1, tr.t / tr.walk) : 1;
        const along = k * tr.distance;
        while (tr.index + 1 < tr.legs.length && tr.legs[tr.index + 1].start <= along) tr.index++;
        const leg = tr.legs[tr.index], target = this._boardingStep ??= new THREE.Vector3();
        target.lerpVectors(leg.from, leg.to, leg.length ? (along - leg.start) / leg.length : 1);
        if (tr.detour) {
          const ground = tr.groundAt(target.x, target.z, player.position.y);
          if (ground === null) {
            this.reset();
            this._toast('Se cerró el paso. Tengo que acercarme a una puerta libre.', 'warn');
            return;
          }
          target.y = ground;
        }
        player.position.copy(target);
        const dx = leg.to.x - leg.from.x, dz = leg.to.z - leg.from.z;
        const yaw = leg.length > .05 && (tr.index + 1 < tr.legs.length || (along - leg.start) < leg.length * .8)
          ? Math.atan2(dx, dz) : faceCar;
        player.animateScripted?.(dt, { speed: k < 1 ? tr.speed : 0, yaw });
        if (k >= 1) {
          if (tr.detour) this._takeCar(car);
          tr.phase = 'grab'; tr.t = 0;
        }
      } else if (tr.phase === 'grab') {
        const k = Math.min(1, tr.t / BOARDING.force);
        if (k >= .58 && !tr.apertura) {
          tr.apertura = true;
          this._abrirPuerta(tr, tr.lado);
        }
        if (tr.puerta) {
          const tirar = (k - .58) / .42;
          tr.puerta.mover(smooth(tirar * BOARDING.pull));
          player.position.lerpVectors(tr.door, tr.retiro, smooth(tirar));
        }
        // La IK consulta las coordenadas mundiales de los hombros de este mismo paso.
        if (player.root) player.root.position.copy(player.position);
        const girar = tr.puerta ? .89 * smooth((k - .58) / .42) : 0;
        player.animateScripted?.(dt, { action: 'agarrar', actionProgress: k, yaw: faceCar - tr.lado * girar });
        if (tr.contact) {
          car.driverDoorHandle(tr.contact.right ?? tr.contact.left, tr.lado);
          tr.contact.weight = smooth(Math.min(1, k / .58));
          player.character?.fitHandContact?.(tr.contact);
        }
        if (k >= 1) { tr.phase = 'slip'; tr.t = 0; car.settle?.(.5); }
      } else if (tr.phase === 'close') {
        const k = Math.min(1, tr.t / BOARDING.close);
        if (tr.cameraDistance != null && rig?.distance === (tr.lastDistance ?? tr.cameraDistance)) {
          rig.distance = tr.lastDistance = THREE.MathUtils.lerp(tr.cameraDistance, CARJACK.cameraDistance, smooth(k));
        }
        if (!tr.cerrada) tr.puerta.mover(1 - smooth(k));
        if (tr.opposite) {
          // Primero cierra con la mano exterior. Al cruzar la consola se
          // recoge de piernas y busca el volante con las dos manos.
          tr.cruce = 1 - smooth(THREE.MathUtils.clamp((tr.t - BOARDING.close) / BOARDING.crossSeat, 0, 1));
          player.position.lerpVectors(tr.desdeSilla, tr.asiento, tr.cruce);
          player.root.position.copy(player.position).setY(player.position.y - BOARDING.duck);
          player.animateScripted?.(dt, { yaw: car.group.rotation.y + Math.PI / 2 });
          player.character?.fitBoarding?.(tr, 1);
          if (!tr.cerrada && k >= 1) {
            this.game.audio?.playCarDoor?.(tr.car, 'close');
            tr.cerrada = true;
          }
          if (tr.cruce > 0) return;
          this._cerrarPuerta(tr);
        } else {
          car.updatePlayerDriver?.(player.character, dt, 0, null);
          if (k < 1) return;
          this._cerrarPuerta(tr);
        }
        this._finishBoarding();
        return;
      } else {
        const k = Math.min(1, tr.t / (BOARDING.slip + (tr.puerta ? BOARDING.swing : 0)));
        const e = smooth(k);
        // Se agacha y se mete hacia el asiento por la puerta.
        if (tr.puerta) {
          tr.puerta.mover(smooth(BOARDING.pull + (1 - BOARDING.pull) * Math.min(1, tr.t / BOARDING.swing)));
          player.position.lerpVectors(tr.retiro, tr.asiento, smooth(Math.max(0, (k - .2) / .8)) * .87);
        } else {
          player.position.lerpVectors(tr.door, car.position, .3 * e).setY(tr.door.y);
        }
        const encarar = tr.puerta ? .89 * (1 - e) : 0;
        const agarrando = tr.puerta && k < .23;
        player.animateScripted?.(dt, { action: agarrando ? 'agarrar' : tr.puerta ? null : 'buscar',
          actionProgress: agarrando ? 1 : e * .5, yaw: faceCar - tr.lado * (encarar + Math.PI / 2 * e) });
        if (player.root) player.root.position.copy(player.position).setY(player.position.y - BOARDING.duck * e);
        if (tr.contact && k < .5 && (!tr.puerta || agarrando)) {
          car.driverDoorHandle(tr.contact.right ?? tr.contact.left, tr.lado);
          tr.contact.weight = tr.puerta ? 1 : 1 - smooth(k * 2);
          player.character?.fitHandContact?.(tr.contact);
        }
        if (tr.puerta) player.character?.fitBoarding?.(tr, k);
        if (k >= 1) {
          if (!tr.puerta) {
            if (tr.cameraDistance != null && rig?.distance === tr.cameraDistance) rig.distance = CARJACK.cameraDistance;
            this._finishBoarding();
          }
          else {
            tr.phase = 'close'; tr.t = 0;
            if (tr.opposite) {
              const ancla = car.vehicle.driverAnchor;
              tr.desdeSilla = car.group.localToWorld(new THREE.Vector3(ancla.x, 0, ancla.z));
              tr.cruce = 1;
              return;
            }
            player.character?.clearHandContact?.();
            player.root.visible = false;
            this._syncPlayer();
            car.setPlayerDriver(true);
            car.updatePlayerDriver?.(player.character, 0, 0, null);
          }
        }
        return;
      }
      if (player.root) player.root.position.copy(player.position);
      return;
    }
    // Bajarse: se endereza y da un paso para separarse de la puerta.
    const duracion = BOARDING.stepOut + (tr.puerta ? BOARDING.swing + BOARDING.close * .5 : 0);
    const cruza = tr.cruce != null;
    if (cruza) {
      const anterior = tr.cruce;
      tr.cruce = smooth(Math.min(1, tr.t / BOARDING.crossSeat));
      tr.asiento.lerpVectors(tr.desdeSilla, tr.hastaSilla, tr.cruce);
      if (anterior < 1 && tr.cruce === 1) this.game.audio?.playCarDoor?.(car, 'open');
    }
    const tiempoDeSalida = cruza ? Math.max(0, tr.t - BOARDING.crossSeat) : tr.t;
    const k = Math.min(1, tiempoDeSalida / duracion), e = smooth(k);
    player.position.lerpVectors(tr.from, tr.to, e);
    if (tr.puerta) tr.puerta.mover(smooth(Math.min(1, k / .34, (1 - k) / .34)));
    const erguido = tr.puerta ? smooth(Math.min(1, Math.max(0, (k - .21) / .48))) : e;
    const asiento = tr.puerta ? 1 - Math.min(1, Math.max(0, (k - .08) / .66)) : 0;
    const yaw = tr.puerta ? car.group.rotation.y + Math.PI / 2 - tr.puerta.lado * Math.PI / 2 * smooth(1 - asiento) : tr.yaw;
    player.animateScripted?.(dt, { speed: k < 1 && asiento < .28 ? BOARDING.walkSpeed * .7 : 0, yaw });
    if (player.root) {
      const pos = player.root.position.copy(player.position);
      if (tr.puerta) pos.lerp(tr.asiento, (1 - smooth(Math.min(1, k / .46))) * .84);
      pos.y -= BOARDING.duck * (1 - erguido);
    }
    if (tr.puerta) player.character?.fitBoarding?.(tr, asiento);
    if (k >= 1) {
      this._cerrarPuerta(tr);
      player.position.copy(tr.to);
      if (player.root) player.root.position.copy(tr.to);
      this.transition = null;
    }
  }

  _easeCamera(dt) {
    const back = this._cameraReturn, rig = this.game.cameraRig;
    if (!back || !rig) return;
    // Si otro movió la distancia (la rueda del ratón), la cámara ya es suya.
    if (back.last !== undefined && Math.abs(rig.distance - back.last) > 1e-6) { this._cameraReturn = null; return; }
    back.t = Math.min(1, back.t + dt / BOARDING.cameraReturn);
    const e = back.t * back.t * (3 - 2 * back.t);
    rig.distance = back.from + (back.to - back.from) * e;
    back.last = rig.distance;
    if (back.t >= 1) this._cameraReturn = null;
  }

  _ground(x, z, y) {
    const district = this.game.world?.active;
    return district?.getMovementGroundHeight?.(x, z, y) ?? district?.getGroundHeight?.(x, z);
  }

  _actualizarLuces(carro) {
    const { clock, weather } = this.game;
    carro.setNight?.(clock?.lightsOn ?? clock?.isNight ?? false, weather?.isRaining ?? false, weather?.weather === 'niebla');
    if (carro.driven) proyectarHazJugador(carro, this._sueloCarro, carro.position.y);
  }

  _apoyarModelo() {
    const carro = this.car;
    if (!carro?.vehicle?.group) return;
    const giro = carro.vehicle.frontWheelPivots?.[0]?.rotation.y ?? 0;
    const pose = poseDeApoyo(carro, this._sueloCarro, carro.position.y, this._ruedasApoyo, this._poseApoyo, giro);
    apoyarModelo(carro, pose, this._ruedasApoyo);
  }

  _pointBlocked(x, z, y, ignoreCar = this.car, from) {
    const collisions = this.game.collisions;
    if (collisions?.postBlocksGroundPath?.(from?.x ?? x, from?.z ?? z, x, z, y)) return true;
    pedestrian.center.set(x, y + .9, z);
    pedestrian.getBounds(pedestrianBounds);
    const hits = entry => horizontalBoxDepth(pedestrian, pedestrianBounds, entry) > 0;
    const candidates = collisions?.queryStatic?.(x - .4, z - .4, x + .4, z + .4, []) ?? [];
    if (candidates.some(hits)) return true;
    // Los carros parqueados, el tráfico y el bus son cajas dinámicas: no se baja dentro de otro vehículo.
    for (const entry of collisions?.dynamicColliders ?? []) {
      if (entry.vehicle === ignoreCar) continue;
      if (hits(entry)) return true;
    }
    // Ni al agua honda del lago, si hay otra puerta en seco.
    return this._waterDepth(x, z, y) > CARJACK.maxWade;
  }

  /** Metros de agua sobre el suelo en (x, z); 0 en seco o sobre el tablero de un puente. */
  _waterDepth(x, z, y, ground = this._ground(x, z, y)) {
    const water = this.game.world?.active?.getWaterInfo?.(x, z);
    if (!water || !Number.isFinite(water.surfaceY)) return 0;
    const floor = Number.isFinite(ground) ? ground : y;
    return Math.max(0, water.surfaceY - floor);
  }

  /** ¿El paso lleva el frente del carro a más agua de la que aguanta, y más honda que donde ya está? */
  _intoWater(nx, nz, ny, h) {
    const car = this.car, reach = car.length / 2 * (Math.sign(this.speed) || 1);
    const fx = Math.cos(h) * reach, fz = -Math.sin(h) * reach;
    const ahead = this._waterDepth(nx + fx, nz + fz, ny);
    if (ahead <= CARJACK.maxWade) return false;
    const now = this._waterDepth(car.position.x + fx, car.position.z + fz, car.position.y);
    return ahead >= now;
  }

  /** Mayor penetración horizontal en un sólido. Al salir de un solape, cada obstáculo se evalúa por separado. */
  _bodyOverlap(x, z, y, h, allowEscape = false, normal) {
    const car = this.car, collisions = this.game.collisions;
    if (!collisions) return 0;
    setCarBody(body, bounds, car, x, y, z, h);
    if (allowEscape) setCarBody(previousBody, previousBounds, car, car.position.x, car.position.y, car.position.z, car.group.rotation.y);
    let deepest = 0;
    const check = (entry, measure = horizontalBoxDepth, anterior = entry) => {
      const depth = measure(body, bounds, entry, normal && axisNormal);
      if (depth <= deepest) return;
      if (allowEscape && depth < measure(previousBody, previousBounds, anterior) - 1e-7) return;
      deepest = depth;
      if (normal) {
        normal.copy(axisNormal);
        this._obstaculo = entry;
      }
    };
    const nearby = this._nearby ??= [];
    const statics = collisions.queryStatic?.(bounds.min.x, bounds.min.z, bounds.max.x, bounds.max.z, nearby);
    for (const entry of statics ?? []) check(entry);
    const posts = collisions.queryFallObstacles?.(bounds.min.x, bounds.min.z, bounds.max.x, bounds.max.z, nearby);
    for (const entry of posts ?? []) if (entry.contactRadius > 0) check(entry, carPostDepth);
    for (const entry of collisions.dynamicColliders ?? []) if (entry.vehicle !== car) {
      const v = allowEscape && this.traficoCercano.enPaso(entry, this._instanteTrafico, PASO_HABITUAL);
      if (v) check(v.ahora, horizontalBoxDepth, v.antes);
      else check(entry);
    }
    const district = this.game.world?.active;
    if (district?.getVehicleDeckDepth) check(district, (shape, box, city, axis) =>
      city.getVehicleDeckDepth(car, shape, box, shape === body ? y : car.position.y, axis));
    return deepest;
  }

  _golpe(rapidez, punto) {
    registrarImpacto(this, punto, rapidez);
    this.empujeParqueados.golpe(punto, rapidez);
    if (rapidez <= UMBRAL_GOLPE) return;
    this._toast('¡Me estrellé!', 'warn');
    const stats = this.game.stats;
    if (stats) stats.salud = Math.max(1, stats.salud - Math.round(rapidez * .4));
  }

  _cerrarGolpePendiente() {
    const pendiente = this._golpePendiente;
    if (!pendiente) return;
    this._golpePendiente = null;
    if (this.game._deathPending || this.game.stats?.salud <= 0) return;
    this._golpe(pendiente.golpe, pendiente.punto);
  }

  _terminarManejoHabitual() {
    this._cerrarGolpePendiente();
    this.pasoPeatones.reset();
    this.traficoCercano.reset();
    this.taller.reset();
    this.impulsoVista = null;
    this._obstaculo = null;
    this.avisoPito = 0;
    this._restoHabitual = 0;
    this._poseHabitual = null;
  }

  _drive(dt, input) {
    this.pasoPeatones.preparar(this, dt);
    this.traficoCercano.preparar(this);
    // W, A, S, D, stick del mando o palanca táctil: el eje ya reúne teclado y mando. Las flechas no manejan: mueven
    // solo la cámara (Camera.updateControls), igual que a pie.
    const axis = input.axis ?? { x: 0, z: 0 };
    const throttle = THREE.MathUtils.clamp(-axis.z, -1, 1);
    const steer = THREE.MathUtils.clamp(-axis.x, -1, 1);
    const handbrake = input.isDown('Space');

    if (this.chasis) {
      this._manejarChasis(dt, throttle, steer, handbrake);
    } else {
      this._manejarHabitual(dt, throttle, steer, handbrake);
    }
    // El reloj del juego se detiene también durante una foto o una pausa.
    if (this.impulsoVista && (this.impulsoVista.t += dt) >= .6) this.impulsoVista = null;
    this.taller.update(dt, this, input);
    this._seguirCarro(dt, input);
  }

  _manejarHabitual(dt, throttle, steer, handbrake) {
    if (!(dt > 0)) return;
    // El intervalo entre contactos y la rapidez al entrar deben ser los mismos en cualquier monitor.
    dt = Math.min(dt, .1);
    this._restoHabitual += dt;
    const pasos = Math.floor((this._restoHabitual + 1e-10) / PASO_HABITUAL);
    const car = this.car, modelo = car.vehicle?.group, { x, y, z } = car.position;
    const rumbo = car.group.rotation.y, giroAnterior = this.mandos.giro;
    const pose = this._poseHabitual ??= { anterior: car.position.clone(), rumboAnterior: rumbo,
      posicion: car.position.clone(), rumbo };
    if (pasos) {
      const transcurrido = pasos * PASO_HABITUAL;
      this._restoHabitual = Math.max(0, this._restoHabitual - transcurrido);
      if (modelo) {
        pose.alturaDesde = y + modelo.position.y;
        pose.pasosApoyo = pasos;
      }
      let recorrido = 0;
      for (let i = 0; i < pasos; i++) {
        if (i === pasos - 1) {
          pose.anterior.copy(car.position);
          pose.rumboAnterior = car.group.rotation.y;
        }
        this._instanteTrafico = dt - this._restoHabitual - transcurrido + i * PASO_HABITUAL;
        recorrido += this._pasoHabitual(PASO_HABITUAL, throttle, steer, handbrake);
      }
      const giro = this.mandos.giro;
      car.animateDrive?.(recorrido, !!this.mandos.freno || handbrake || this.pasoPeatones.frenando > 0, {
        dt: transcurrido, speed: this.speed, steering: giro, cambioRumbo: car.group.rotation.y - rumbo,
        bloqueoTrasero: this.rodadura.bloqueo
      });
      const seMovio = x !== car.position.x || y !== car.position.y || z !== car.position.z;
      if (seMovio || rumbo !== car.group.rotation.y || giro !== giroAnterior) this._apoyarModelo();
      this._llantasEnCharcos.actualizar(recorrido);
    }
    // La cámara y el dibujo avanzan también entre dos pasos, siempre entre poses que ya resolvieron las colisiones.
    const fraccion = this._restoHabitual / PASO_HABITUAL;
    pose.posicion.lerpVectors(pose.anterior, car.position, fraccion);
    pose.rumbo = THREE.MathUtils.lerp(pose.rumboAnterior, car.group.rotation.y, fraccion);
    if (pose.pasosApoyo && modelo && car.position.y !== pose.posicion.y) {
      // El centro puede caer del sardinel entre los ejes. La altura del modelo sigue el apoyo de las cuatro ruedas.
      const alturaActual = car.position.y + modelo.position.y;
      const altura = THREE.MathUtils.lerp(alturaActual, pose.alturaDesde, (1 - fraccion) / pose.pasosApoyo);
      pose.alturaModelo = altura - pose.posicion.y;
    } else {
      pose.alturaModelo = null;
    }
  }

  _pasoHabitual(dt, throttle, steer, handbrake) {
    const car = this.car;
    const pendiente = this._golpePendiente;
    const giroAnterior = this.mandos.giro;
    handbrake ||= this.pasoPeatones.frenando > 0;
    const { giro } = this.mandos.actualizar(dt, this.speed, throttle, steer, handbrake);
    const cambioRumbo = this.rodadura.avanzar(this, dt, (giroAnterior + giro) / 2, steer, handbrake);
    const step = this.speed * dt;
    const h = car.group.rotation.y + cambioRumbo;
    const rumboMedio = car.group.rotation.y + cambioRumbo / 2;
    const lateral = this.velocidadLateral * dt;
    const nx = car.position.x + Math.cos(rumboMedio) * step + Math.sin(rumboMedio) * lateral;
    const nz = car.position.z - Math.sin(rumboMedio) * step + Math.cos(rumboMedio) * lateral;
    const ground = this._ground(nx, nz, car.position.y);
    const ny = Number.isFinite(ground) ? ground : car.position.y;

    this._waterToast = Math.max(0, this._waterToast - dt);
    let recorrido = 0;
    if ((Math.abs(this.speed) + Math.abs(this.velocidadLateral)) > .01 && this._intoWater(nx, nz, ny, h)) {
      // La orilla del lago: el carro no se mete al agua, se queda en el borde.
      if (this._waterToast <= 0) { this._toast('No me puedo meter al lago con el carro.', 'warn'); this._waterToast = 4; }
      this.speed = this.velocidadLateral = this.giroChoque = 0;
    } else if (Math.abs(ny - car.position.y) > 1.2) {
      const sentido = Math.sign(this.speed);
      if (Math.abs(this.speed) >= MIN_ABOLLADURA) this._golpe(Math.abs(this.speed),
        contactoCarro(car, null, nx, car.position.y, nz, h, -sentido * Math.cos(h), sentido * Math.sin(h)));
      this.speed *= -.2;
      this.velocidadLateral = this.giroChoque = 0;
    } else {
      const profundidad = this._bodyOverlap(nx, nz, ny, h, true, contactNormal);
      recorrido = profundidad ? this._resolverContacto(nx, nz, ny, h, profundidad, dt)
        : this._moverHastaContacto(nx, nz, ny, h, step, dt);
    }
    if (pendiente && pendiente === this._golpePendiente) {
      pendiente.restante -= dt;
      if (pendiente.restante <= 1e-8) this._cerrarGolpePendiente();
    }
    return recorrido;
  }

  // Comprobar el tramo que de verdad recorre el carro, incluido el deslizamiento
  // por una pared. Una persona al otro lado del obstáculo no recorta el paso.
  _moverHastaContacto(x, z, y, rumbo, recorrido, dt) {
    const p = this.car.position, giro = this.car.group.rotation;
    if (this.pasoPeatones.cerca.length) {
      const parte = this.pasoPeatones.limite(p.x, p.z, Math.cos(giro.y), Math.sin(giro.y),
        x, z, Math.cos(rumbo), Math.sin(rumbo), dt);
      if (parte < 1) {
        this.speed = this.velocidadLateral = this.giroChoque = 0;
        giro.y += (rumbo - giro.y) * parte;
        p.set(p.x + (x - p.x) * parte, p.y + (y - p.y) * parte, p.z + (z - p.z) * parte);
        return recorrido * parte;
      }
    }
    giro.y = rumbo;
    p.set(x, y, z);
    return recorrido;
  }

  _resolverContacto(x, z, y, rumbo, profundidad, dt) {
    const car = this.car, origen = car.position;
    const c = Math.cos(rumbo), s = Math.sin(rumbo);
    let vx = c * this.speed + s * this.velocidadLateral, vz = -s * this.speed + c * this.velocidadLateral;
    const rapidezInicial = Math.hypot(vx, vz);
    const alcance = Math.hypot(x - origen.x, z - origen.z)
      + Math.abs(rumbo - car.group.rotation.y) * Math.hypot(car.length, car.width) / 2 + .001;
    const pendiente = this._golpePendiente;
    let golpe = 0, normalX = 0, normalZ = 0, unaCara = true, alcanzaSegundaCara = false, punto = null;
    // Dos caras pueden cerrar una esquina. Cada corrección se comprueba contra todos los sólidos.
    for (let i = 0; i < 3 && profundidad; i++) {
      const { x: nx, z: nz } = contactNormal;
      // Al alcanzar un carro que va a 10 m/s conduciendo a 11, la chapa
      // recibe el metro por segundo de diferencia. De frente se suman.
      const vecino = this.traficoCercano.porCarro.get(this._obstaculo?.vehicle);
      const avance = vecino ? vecino.x * nx + vecino.z * nz : 0;
      const entrada = Math.max(0, avance - vx * nx - vz * nz);
      if (entrada > 0) {
        if (pendiente && Math.abs(pendiente.nx * nx + pendiente.nz * nz) < .99) alcanzaSegundaCara = true;
        if (!golpe) { normalX = nx; normalZ = nz; }
        else if (Math.abs(normalX * nx + normalZ * nz) < .99) unaCara = false;
        // El gálibo bajo la losa lo alcanzan el techo y la antena, nunca el parachoques.
        if (entrada > golpe && entrada >= MIN_ABOLLADURA && this._obstaculo?.box) {
          punto = contactoCarro(car, this._obstaculo, x, y, z, rumbo, nx, nz);
          // Un impacto perpendicular también tiene palanca al alcanzar un
          // faro o un extremo del costado. El centro de la puerta no la tiene.
          const frontal = Math.max(0, 1 - Math.abs(punto.b) / .12);
          const lateral = Math.max(0, 1 - Math.abs(punto.a) / .12);
          this.giroChoque += (frontal * punto.v * punto.a - lateral * punto.u * punto.b)
            * entrada * .26 / this.mandos.batalla;
        }
        golpe = Math.max(golpe, entrada);
        // Una columna concentra la deformación en un punto y devuelve menos
        // velocidad que una pared. En un roce casi toda la velocidad es tangente.
        const relativa = vecino ? Math.hypot(vx - vecino.x, vz - vecino.z) : rapidezInicial;
        const restitucion = this._obstaculo?.contactRadius > 0 ? .12 :
          restitucionParqueado(this, this._obstaculo?.vehicle) ?? .2;
        const impulso = impulsoNormal(entrada, relativa, avance, restitucion);
        vx += impulso * nx;
        vz += impulso * nz;
        const frente = c * nx - s * nz, costado = s * nx + c * nz;
        // El golpe cerca del centro de un costado ejerce menos palanca que un golpe en la esquina.
        this.giroChoque += THREE.MathUtils.clamp(frente / .12, -1, 1) * costado * entrada / this.mandos.batalla;
      }
      // Un parqueado que ya estaba empotrado solo sale mediante un paso que reduzca el solape.
      // Un alcance por detrás puede mover un carro inicialmente quieto. La
      // corrección solo cubre lo que ambos avanzaron durante este subpaso.
      if (profundidad > alcance + Math.max(0, avance) * dt) break;
      x += nx * (profundidad + .0001);
      z += nz * (profundidad + .0001);
      const apoyo = this._ground(x, z, origen.y);
      y = Number.isFinite(apoyo) ? apoyo : origen.y;
      profundidad = this._bodyOverlap(x, z, y, rumbo, true, contactNormal);
    }
    if (golpe && unaCara) {
      const normal = vx * normalX + vz * normalZ;
      const tx = vx - normal * normalX, tz = vz - normal * normalZ;
      const tangente = Math.hypot(tx, tz);
      const perdida = tangente ? Math.min(1, .15 * golpe / tangente) : 0;
      vx -= tx * perdida;
      vz -= tz * perdida;
    } else if (golpe) {
      // Al quedar entre dos caras cuenta la rapidez que perdió contra ambas. No hay una tangente común.
      golpe = Math.max(golpe, rapidezInicial - Math.hypot(vx, vz));
    }
    // Desde el primer contacto se mide un único golpe si la otra cara lo frena enseguida.
    if (alcanzaSegundaCara) {
      if (punto && golpe > pendiente.golpe) pendiente.punto = punto;
      pendiente.golpe = Math.max(golpe, pendiente.golpe, pendiente.rapidez - Math.hypot(vx, vz));
    } else if (golpe > 0 && (punto || rapidezInicial > UMBRAL_GOLPE) && (!pendiente || golpe > UMBRAL_GOLPE)) {
      this._cerrarGolpePendiente();
      this._golpePendiente = { nx: normalX, nz: normalZ, rapidez: rapidezInicial, golpe, punto, restante: DURACION_GOLPE };
      // El tráfico necesita conocer la detención antes de avanzar su ruta.
      if (golpe >= UMBRAL_FRENADA && punto?.otro && this.traficoCercano.porCarro.has(punto.otro)) this._cerrarGolpePendiente();
    }
    this.speed = c * vx - s * vz;
    this.velocidadLateral = s * vx + c * vz;
    if (profundidad || Math.abs(y - origen.y) > 1.2 || this._intoWater(x, z, y, rumbo)) {
      // El carro quedó en su posición y rumbo anteriores. El motor podrá arrancar cuando haya espacio.
      this.speed = this.velocidadLateral = this.giroChoque = 0;
      return 0;
    }
    const recorrido = (x - origen.x) * c - (z - origen.z) * s;
    return this._moverHastaContacto(x, z, y, rumbo, recorrido, dt);
  }

  _manejarChasis(dt, acelerador, direccion, frenoMano) {
    const rumbo = this.car.group.rotation.y;
    const { velocidad, lateral, distancia, giro, golpe, agua, contacto } = this.chasis.avanzar(dt, { acelerador, direccion, frenoMano });
    this.speed = velocidad;
    this.velocidadLateral = lateral;
    this._waterToast = Math.max(0, this._waterToast - dt);
    if (agua && this._waterToast <= 0) {
      this._toast('No me puedo meter al lago con el carro.', 'warn');
      this._waterToast = 4;
    }
    this._golpe(golpe, contacto);
    const frenando = frenoMano || this.mandos.freno > 0 || this.pasoPeatones.frenando > 0;
    // Rapier devuelve un rumbo entre −π y π. El salto de signo no es una vuelta de rueda.
    const delta = this.car.group.rotation.y - rumbo;
    this.car.animateDrive?.(distancia, frenando, {
      dt, speed: velocidad, steering: giro, cambioRumbo: Math.atan2(Math.sin(delta), Math.cos(delta)),
      bloqueoTrasero: this.chasis.ruedas[2].bloqueada ? 1 : 0
    });
    this._llantasEnCharcos.actualizar(distancia);
  }

  _seguirCarro(dt, input) {
    const car = this.car;
    // El cuerpo acusa la aceleración longitudinal. La aguja incluye el deslizamiento lateral, igual que el HUD.
    const gaugeSpeed = this.game.cameraRig?.mode === 'driver' ? this._rapidez() : 0;
    car.updatePlayerDriver?.(this.game.player?.character, dt, this.speed, this.impulsoVista, gaugeSpeed);
    const posicion = this.posicionVisual ?? car.position;
    proyectarHazJugador(car, this._sueloCarro, this.chasis?.nivel ?? posicion.y, posicion, this.rumboVisual ?? car.group.rotation.y);
    this._syncPlayer();
    this._actualizarTablero();

    const rig = this.game.cameraRig;
    if (rig?.mode === 'third-person' && !rig._drag && !lookingAround(input)) {
      // La cámara vuelve suavemente detrás del carro cuando no se arrastra ni se mira con las flechas.
      const target = (this.rumboVisual ?? car.group.rotation.y) - Math.PI / 2;
      const diff = Math.atan2(Math.sin(target - rig.yaw), Math.cos(target - rig.yaw));
      rig.yaw += diff * (1 - Math.exp(-3 * dt));
    }
  }

  /**
   * Robar un carro sube «te tienen fichado» y una patrulla que lo vea persigue: lo mismo que un robo a pie
   * (StealSystem._alertPolice y TrafficSystem.alertForTheft).
   */
  _raiseWanted() {
    const steal = this.game.steal;
    if (!steal) return;
    steal.buscado = Math.min(3, (steal.buscado ?? 0) + 1);
    steal._calma = 0;
    if (steal._alertPolice) steal._alertPolice();
    else if (this.game.traffic) this.game.traffic.wantedLevel = steal.buscado;
  }

  /** El jugador va dentro del carro: su posición sigue a la carrocería. */
  _syncPlayer() {
    const player = this.game.player, car = this.car;
    if (!player || !car) return;
    player.position.copy(car.position);
    player.speed = Math.abs(this.speed);
    if (player.root) {
      player.root.position.copy(car.position);
      player.root.rotation.y = car.group.rotation.y + Math.PI / 2;
    }
  }

  _toast(text, type = 'info') {
    this._emit('toast', { text, type });
  }

  _emit(name, detail) {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }
}
