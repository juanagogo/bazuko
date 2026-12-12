// src/entities/Player.js
import * as THREE from 'three';
import {
  PLAYER_RADIUS,
  PLAYER_SPEED_WALK,
  PLAYER_SPEED_RUN,
  CHARACTER_SCALE
} from '../utils/constants.js';
import { createCharacter } from '../character/character.js';
import { alResguardo, humedadAlPisar } from '../systems/ExposicionLluvia.js';
import { EntradaCambuche } from './cambuche/entrada.js';
import { advanceStride, groundStride, OnFootMotion, stopAtContact } from '../character/OnFootMotion.js';
import { HitLean } from '../character/HitLean.js';
import { StreetResponse } from '../character/StreetResponse.js';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';
import { Guardia } from '../systems/Guardia.js';
import { CollisionSystem } from '../systems/CollisionSystem.js';
import { BasketHandling } from '../character/BasketHandling.js';
import { createRealisticCharacter, REALISTIC_SCALE } from '../character/RealisticCharacter.js';
import { PlayerRagdoll } from '../systems/PlayerRagdoll.js';
import { MeleeCombat } from '../systems/MeleeCombat.js';
import { WATER_MOVEMENT, WaterMovement } from '../systems/WaterMovement.js';
import { WEAPONS, DEFAULT_WEAPON } from '../data/weapons.js';
import { SMOKE_DURATION, PUFF_INTERVAL, FIRST_PUFF, PUFF, PUFF_LENGTH, isExhaling, smokable, SmokePuffs } from '../character/smoking.js';
import { BASUCO, BASUCO_LENGTH, BASUCO_TOTAL, isBasucoExhaling } from '../character/pipe.js';
import { HARD_LANDING, JUMP, hardBrake, hardLanding, hardSlide, landingDuration, landingImpact, smoothstep, stepVertical, timeToCeiling, timeToGround } from '../character/jumpMotion.js';

const shortestTurn = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
// El protagonista vive en la calle: anda cansado aunque tenga energía.
export const PLAYER_GAIT = 'trote';
const GESTURE_DELAY = 6; // segundos quieto antes del primer gesto
// Con un arma en la mano no se cruza de brazos ni se rasca: solo mira y cambia de peso.
const ARMED_GESTURES = new Set(['mirar-izquierda', 'mirar-derecha', 'cambiar-peso']);

/** Gesto de espera. El frío y el hambre pesan más que la costumbre. */
export function pickGesture({ cold = false, hungry = false, tired = false, raining = false, armed = false } = {}, random = Math.random) {
  if (armed) return [...ARMED_GESTURES][Math.floor(random() * ARMED_GESTURES.size)];
  const table = [['mirar-izquierda', 2], ['mirar-derecha', 2], ['cambiar-peso', 3], ['rascarse', 1.5], ['bolsillos', 2], ['brazos-cruzados', 1.5]];
  if (cold) table.push(['frotarse', 9]);
  if (raining) table.push(['frotarse', 3], ['bolsillos', 2]);
  if (hungry) table.push(['barriga', 8]);
  if (tired) table.push(['cambiar-peso', 3]);
  let roll = random() * table.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [name, weight] of table) if ((roll -= weight) <= 0) return name;
  return table[0][0];
}
const emit = (type, detail) => {
  if (typeof window !== 'undefined' && window.dispatchEvent) window.dispatchEvent(new CustomEvent(type, { detail }));
};

const HIT_RECOVERY = .18;

export class Player {
  constructor(scene, input, stats=null, audio=null, { animaciones = 'default', clothingMoisture = null } = {}) {
    this.audio = audio;
    this.realisticAnimationProfile = animaciones;
    this.jumpVelocity = 0;
    this.isGrounded = true;
    this.groundSurface = null;
    this.waterMovement = new WaterMovement();
    this.melee = new MeleeCombat();
    this.guardia = new Guardia();
    this._entrada = new EntradaCambuche();
    this.isSwimming = false;
    this.inWater = false;
    this.waterDepth = 0;
    this.waterFrame = null;
    this.airTime = 0;
    this.landing = 0;
    // Salto: margen tras salir del borde, salto pedido en el aire, corte al soltar y cómo se aterrizó.
    this._coyote = 0;
    this._jumpBuffer = 0;
    this._jumpCut = false;
    this._launchSpeed = 0;
    this._airPeak = 0;
    this._recovery = .22;
    this._vertical = { y: 0, vy: 0 };
    this.landingTime = Infinity;
    this.landingImpact = 0;
    this.landingSpeed = 0;
    // Velocidad horizontal con que tocó el suelo: el frenazo de un golpe fuerte sale de ella (`hardBrake`).
    this._landingVelocity = 0;
    // Rampa: el piso del cuadro anterior y lo que sube el de debajo por segundo y por metro de avance.
    this._groundAt = { x: 0, z: 0, y: 0, slope: 0, known: false };
    this._groundRate = this._groundSlope = 0;
    this.movement = { grounded: true, verticalVelocity: 0, airTime: 0, landing: 0, swimming: false, waterDepth: 0,
      launchSpeed: 0, groundGap: 0, timeToGround: 0, groundRate: 0, groundSlope: 0, fallHeight: 0, overWater: false, landingTime: Infinity, landingImpact: 0, landingSpeed: 0, stunned: false };
    this.input = input;
    this.scene = scene;
    this.stats = stats;
    this.position = new THREE.Vector3(16, 0, 16); // zona reservada spawn
    this.radius = PLAYER_RADIUS;
    this.speedWalk = PLAYER_SPEED_WALK;
    this.speedRun = PLAYER_SPEED_RUN;
    this.speedMult = 1; // debuff por salud mental baja
    this.velocity = new THREE.Vector3();
    this.hasInertia = true;
    this._onFoot = new OnFootMotion();
    this._nextSplash = 0;
    this._direction = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._delta = new THREE.Vector3();
    this._before = new THREE.Vector3();
    this._impactVelocity = new THREE.Vector3();
    this._impactTime = 0;
    this._impactHeavy = false; // respaldo de la caída por atropello
    this.hitLean = new HitLean();
    this._punchBuffered = false;
    this.tiradoPor = null;

    // Contenedor raíz (posición + rumbo); el personaje va escalado adentro
    this.root = new THREE.Group();
    // El cabeceo y el balanceo se aplican en el rumbo del cuerpo, no en los ejes del mapa.
    this.root.rotation.order = 'YXZ';
    this.root.position.copy(this.position);
    scene.add(this.root);

    this.clothingMoisture = clothingMoisture;
    this.character = createCharacter(undefined, clothingMoisture);
    this.character.group.scale.setScalar(CHARACTER_SCALE);
    this.character.group.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    this.root.add(this.character.group);
    this.procedural = this.character;
    this.modelScale = CHARACTER_SCALE;
    this.modelKind = 'procedural';
    this.pendingModel = null; // { kind, ready } mientras se cambia el cuerpo que sigue en escena.
    this.ragdoll = new PlayerRagdoll(this);

    this.time = 0;
    this.speed = 0;
    this.state = 'idle';
    this.load = 0;            // 0..1: llenado del costal (tamaño del saco)
    this.action = null;       // 'pedir' | 'buscar' | 'comer' | 'dormir' | 'saludo' | 'calentarse'
    this.actionTimer = 0;
    this.actionDuration = 0;
    this.actionProgress = 0;
    this.sorting = false;
    this.hasCart = false;     // seleccionando basura (mantener Q)

    // Combate cuerpo a cuerpo: `attack` = { weapon, step, phase: windup|active|recovery, t, progress, timing }
    this.equippedWeapon = DEFAULT_WEAPON;

    // Cigarrillo o porro: `smoking` = { kind, left, nextPuff, puff } (segundos; `puff` corre durante la calada)
    this.smoking = null;
    this._smoke = null;       // humo en la escena, se crea al primer cigarrillo
    this._wispTimer = 0;
    this._puffTimer = 0;
    this._smokeAt = new THREE.Vector3();
    this._smokeVelocity = new THREE.Vector3();

    // Basuco: `basuco` = { t, inhaled, stowed } mientras dura la pipa y la bocanada
    this.basuco = null;
    // Forma de llevar el cuerpo y gesto de espera; los decide _updateBodyLanguage
    this.bodyStyle = { stoop: 0, headDown: 0, swing: 1 };
    this.gesture = null;
    this._gestureLeft = 0;
    this._stillTime = 0;
    this._gestureDelay = GESTURE_DELAY;
    // Paranoia (0 a 1) y la alucinación más cercana; las pone PsychosisSystem
    this.paranoia = 0;
    this.paranoiaFocus = null;
    this._glance = 0;          // giro de la cabeza (rad, + a su izquierda)
    this._glanceTarget = 0;
    this._glanceTimer = 0;
    this._glanceSide = 1;
    this.ridingBike = null;
    this._response = new StreetResponse();
    this.audio?.voces?.registrarJugador?.(this);
  }

  /** Humo en la escena (cigarrillo, porro y basuco); se crea la primera vez que hace falta */
  _puffs() { return this._smoke ??= new SmokePuffs(this.scene); }

  /**
   * Fuma basuco en pipa: se agacha, prende con el encendedor, aspira y bota el humo. Se queda
   * quieto mientras tiene la pipa. false si está ocupado.
   */
  startBasuco() {
    if (this.basuco || this.action || this.attack || this.isStunned || this.isSwimming || !this.isGrounded) return false;
    this.basuco = { t: 0, inhaled: false, stowed: false };
    this.playAction('basuco', BASUCO_LENGTH);
    // necesita las dos manos: el cigarrillo se guarda mientras tanto
    if (this.smoking) { this.procedural.setSmoking?.(false); this._realistic?.setSmoking?.(false); }
    this.procedural.setBasuco?.(true);
    this._realistic?.setBasuco?.(true);
    return true;
  }

  /** Guarda la pipa y el encendedor (y devuelve el cigarrillo a la mano si lo tenía) */
  _stowBasuco() {
    if (!this.basuco || this.basuco.stowed) return;
    this.basuco.stowed = true;
    if (this.action === 'basuco') { this.action = null; this.actionTimer = 0; }
    this.procedural.setBasuco?.(false);
    this._realistic?.setBasuco?.(false);
    if (this.smoking) {
      this.procedural.setSmoking?.(true, this.smoking.kind);
      this._realistic?.setSmoking?.(true, this.smoking.kind);
    }
  }

  stopBasuco() {
    this._stowBasuco();
    this.basuco = null;
  }

  _updateBasuco(dt) {
    const b = this.basuco;
    if (!b) return;
    if (this.action === 'dormir' || this.isStunned || this.isSwimming || !this.isGrounded) { this.stopBasuco(); return; }
    b.t += dt;
    // el efecto llega al terminar de aspirar
    if (!b.inhaled && b.t >= BASUCO.bend + BASUCO.light) {
      b.inhaled = true;
      emit('substance-consumed', { id: 'basuco' });
    }
    if (b.t >= BASUCO_LENGTH) this._stowBasuco();
    const puffs = this._puffs();
    // humo de la cazoleta mientras arde
    if (!b.stowed && b.t > BASUCO.bend && b.t < BASUCO.bend + BASUCO.light
      && (this._wispTimer -= dt) <= 0 && this.character.pipeBowl?.(this._smokeAt)) {
      this._wispTimer = 0.08;
      puffs.emit(this._smokeAt, { size: 0.03, grow: 0.2, life: 1.8, alpha: 0.3, color: '#e4e2dc' });
    }
    // una bocanada espesa al bajar las manos
    if (isBasucoExhaling(b.t) && (this._puffTimer -= dt) <= 0 && this.character.mouth?.(this._smokeAt)) {
      this._puffTimer = 0.04;
      const yaw = this.root.rotation.y;
      const fade = 1 - (b.t - BASUCO.bend - BASUCO.light) / BASUCO.exhale;
      this._smokeVelocity.set(Math.sin(yaw), -0.05, Math.cos(yaw)).multiplyScalar(0.7 * Math.max(0.2, fade));
      puffs.emit(this._smokeAt, { velocity: this._smokeVelocity, size: 0.07, grow: 0.7, life: 3.2, alpha: 0.5 * Math.max(0.3, fade), color: '#e9e7e2' });
    }
    if (b.t >= BASUCO_TOTAL) this.basuco = null;
  }

  /** Con paranoia, la cabeza voltea de golpe a un lado y al otro, o hacia lo que le pareció ver */
  _updateGlance(dt) {
    const p = this.paranoia ?? 0;
    if (p < 0.05) {
      this._glanceTarget = 0;
    } else if ((this._glanceTimer -= dt) <= 0) {
      this._glanceTimer = 0.45 + Math.random() * (1.6 - p);
      const focus = this.paranoiaFocus;
      if (focus && Math.random() < 0.5) {
        // ángulo de la sombra respecto al frente del personaje (+ a su izquierda)
        const yaw = Math.atan2(focus.x - this.position.x, focus.z - this.position.z) - this.root.rotation.y;
        this._glanceTarget = THREE.MathUtils.clamp(Math.atan2(Math.sin(yaw), Math.cos(yaw)), -1.2, 1.2);
      } else if (Math.random() < 0.2) {
        this._glanceTarget = 0;
      } else {
        this._glanceSide = -this._glanceSide;
        this._glanceTarget = this._glanceSide * (0.55 + Math.random() * 0.55) * Math.min(1, 0.4 + p);
      }
    }
    // giros bruscos, no suaves
    this._glance += (this._glanceTarget - this._glance) * Math.min(1, dt * 14);
  }

  /**
   * Prende un cigarrillo (o un porro con kind = 'hierba'): dura 10 minutos y cada 30 s se da una
   * calada. false si ya está fumando.
   */
  startSmoking(kind = 'cigarrillo') {
    if (this.smoking || this.isSwimming || !this.isGrounded || this.isStunned) return false;
    this.guardia.bajar(this.movement);
    this.smoking = { kind, left: SMOKE_DURATION, nextPuff: FIRST_PUFF, puff: null };
    this.procedural.setSmoking?.(true, kind);
    this._realistic?.setSmoking?.(true, kind);
    return true;
  }

  stopSmoking() {
    if (!this.smoking) return;
    this.smoking = null;
    this.procedural.setSmoking?.(false);
    this._realistic?.setSmoking?.(false);
  }

  /** Lo que tiene en la mano izquierda: el cigarrillo se guarda mientras usa la pipa */
  get _holdingCigarette() { return !!this.smoking && !(this.basuco && !this.basuco.stowed); }

  _updateSmoking(dt) {
    const smoke = this.smoking;
    if (smoke) {
      if (this.action === 'dormir' || this.isSwimming || !this.isGrounded || this.isStunned) { this.stopSmoking(); return; }
      smoke.left -= dt;
      if (smoke.left <= 0) {
        this.stopSmoking();
        const { name } = smokable(smoke.kind);
        emit('toast', { text: `Se acabó el ${name}.`, type: 'info' });
        return;
      }
      // el reloj de la próxima calada corre también durante la actual: una cada 30 s exactos
      smoke.nextPuff -= dt;
      if (this.attack) smoke.puff = null;
      if (smoke.puff != null) {
        smoke.puff += dt;
        if (smoke.puff >= PUFF_LENGTH + PUFF.exhale) smoke.puff = null;
      } else if (smoke.nextPuff <= 0 && !this.attack && !this.isStunned && !this.action) {
        smoke.puff = 0;
        smoke.inhaled = false;
        smoke.nextPuff += PUFF_INTERVAL;
      }
      // el porro pega en cada calada (y la siguiente renueva el efecto)
      const { effect } = smokable(smoke.kind);
      if (effect && isExhaling(smoke.puff) && !smoke.inhaled) {
        smoke.inhaled = true;
        emit('substance-consumed', { id: effect });
      }
    }
    if (smoke && this._holdingCigarette) {
      const color = smokable(smoke.kind).smoke;
      this._puffs();
      // hilo de humo que sale de la brasa
      if ((this._wispTimer -= dt) <= 0 && this.character.cigaretteTip?.(this._smokeAt)) {
        this._wispTimer = 0.12;
        this._smoke.emit(this._smokeAt, { size: 0.025, grow: 0.18, life: 2.2, alpha: 0.22, color });
      }
      // la bocanada sale de la boca hacia el frente al bajar la mano
      if (isExhaling(smoke.puff) && (this._puffTimer -= dt) <= 0 && this.character.mouth?.(this._smokeAt)) {
        this._puffTimer = 0.05;
        const yaw = this.root.rotation.y;
        const fade = 1 - (smoke.puff - PUFF_LENGTH + PUFF.lower) / PUFF.exhale;
        this._smokeVelocity.set(Math.sin(yaw), -0.1, Math.cos(yaw)).multiplyScalar(0.55 * Math.max(0.2, fade));
        this._smoke.emit(this._smokeAt, { velocity: this._smokeVelocity, size: 0.05, grow: 0.45, life: 2.6, alpha: 0.38 * Math.max(0.3, fade), color });
      }
    }
  }

  get weapon() { return WEAPONS[this.equippedWeapon] ?? WEAPONS[DEFAULT_WEAPON]; }

  /** Equipa un arma de la tabla (o puños); false si no existe. */
  equipWeapon(id = DEFAULT_WEAPON) {
    if (!WEAPONS[id]) return false;
    if (id !== DEFAULT_WEAPON) this.guardia.bajar(this.movement);
    this._punchBuffered = false;
    this.equippedWeapon = id;
    this.melee.cancel();
    if (this.action === 'golpear') { this.action = null; this.actionTimer = 0; }
    const held = id === DEFAULT_WEAPON ? null : id;
    this.character?.setWeapon?.(held);
    this._realistic?.setWeapon?.(held);
    return true;
  }

  /** Equipa el arma o, si ya la tiene en la mano, vuelve a puños. Devuelve si quedó equipada. */
  toggleWeapon(id) {
    if (!WEAPONS[id] || id === DEFAULT_WEAPON) return false;
    if (this.equippedWeapon === id) { this.equipWeapon(DEFAULT_WEAPON); return false; }
    return this.equipWeapon(id);
  }

  /** Vuelve a puños si el arma equipada ya no está en el inventario. */
  syncWeapon(inventory) {
    if (this.equippedWeapon !== DEFAULT_WEAPON && inventory.count(this.equippedWeapon) <= 0) {
      this.equipWeapon(DEFAULT_WEAPON);
    }
  }

  setLook(look) {
    this.look = look;
    this.procedural.setLook(look);
    this.procedural.group.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    return this._realistic?.setLook(look);
  }

  /** Cambia entre el personaje realista (MakeHuman, por defecto) y el procedural (liviano) */
  setModel(kind) {
    if (this.pendingModel?.kind === kind) return this.pendingModel.ready;
    const change = this.pendingModel = { kind };
    change.ready = this._applyModel(change).finally(() => {
      if (this.pendingModel === change) this.pendingModel = null;
    });
    return change.ready;
  }

  async _applyModel(change) {
    const { kind } = change;
    if (kind === this.modelKind) return;
    this.clearVehicleImpact();
    if (kind === 'realista') {
      const loading = this._realisticPromise ??= createRealisticCharacter(this.look ?? {}, {
        animaciones: this.realisticAnimationProfile, andar: PLAYER_GAIT, acabadoCivil: true, costalJugador: true, poseBicicleta: true,
        clothingMoisture: this.clothingMoisture
      });
      try {
        this._realistic = await loading;
      } catch (error) {
        if (this._realisticPromise === loading) this._realisticPromise = null;
        throw error;
      }
      if (this.pendingModel !== change) return;
      if (this.look && this._realistic.look !== this.look) {
        await this._realistic.setLook(this.look);
        if (this.pendingModel !== change) return;
      }
      this.hitLean.remove(this.character.group); // la inclinación no se queda en el cuerpo que sale
      this.root.remove(this.character.group);
      this.character = this._realistic;
      this.modelScale = REALISTIC_SCALE;
      this._realistic.setWeapon?.(this.equippedWeapon === DEFAULT_WEAPON ? null : this.equippedWeapon);
      this._realistic.setSmoking?.(this._holdingCigarette, this.smoking?.kind);
      this._realistic.setBasuco?.(!!this.basuco && !this.basuco.stowed);
      this._realistic.clearSleepPose?.();
    } else {
      this.hitLean.remove(this.character.group); // la inclinación no se queda en el cuerpo que sale
      this.character.leaveDriver?.();
      this.root.remove(this.character.group);
      this.character = this.procedural;
      this.modelScale = CHARACTER_SCALE;
      this.procedural.setWeapon?.(this.equippedWeapon === DEFAULT_WEAPON ? null : this.equippedWeapon);
      this.procedural.setSmoking?.(this._holdingCigarette, this.smoking?.kind);
      this.procedural.setBasuco?.(!!this.basuco && !this.basuco.stowed);
    }
    this.root.add(this.character.group);
    this.modelKind = kind;
  }

  /**
   * Cómo lleva el cuerpo: más encorvado con poca energía y encogido bajo la lluvia. Tras varios
   * segundos quieto hace un gesto de espera según su estado y el clima. Es solo visual: `busy` lo
   * corta en el mismo cuadro y ningún control espera a que termine.
   */
  _updateBodyLanguage(dt, busy) {
    const energy = this.stats?.energia ?? 100, hunger = this.stats?.hambre ?? 100;
    // Bajo techo no le cae agua encima: no se encoge aunque esté lloviendo afuera.
    const raining = !!this.game?.weather?.isRaining && !alResguardo(this);
    const armed = this.equippedWeapon !== DEFAULT_WEAPON;
    const tired = Math.max(0, 1 - energy / 45);
    this.bodyStyle.stoop = tired * .75 + (raining ? .25 : 0) + (hunger < 20 ? .12 : 0);
    this.bodyStyle.headDown = tired * .4 + (raining ? .2 : 0);
    this.bodyStyle.swing = 1 - tired * .4;
    if (busy) {
      this.gesture = null;
      this._gestureLeft = 0;
      this._stillTime = 0;
    } else {
      this._stillTime += dt;
      if (this.gesture && armed && !ARMED_GESTURES.has(this.gesture)) this.gesture = null; // sacó el arma a mitad del gesto
      if (this.gesture) {
        if ((this._gestureLeft -= dt) <= 0) {
          this.gesture = null;
          this._stillTime = 0;
          this._gestureDelay = GESTURE_DELAY * (.6 + Math.random() * .8);
        }
      } else if (this._stillTime >= this._gestureDelay) {
        this.gesture = pickGesture({ cold: !!this.stats?.isFreezing, hungry: hunger < 35, tired: tired > 0, raining, armed });
        this._gestureLeft = 2.5 + Math.random() * 3;
      }
    }
    // Bajo la lluvia se encoge si va despacio; al trote bastan la espalda y la cabeza.
    return this.gesture ?? (raining && !armed && this.speed < 2 && !this.action ? 'encogido' : null);
  }

  /** Voltea en el sitio hacia un punto; echar a andar le devuelve el control. */
  faceTowards(point) {
    this._faceYaw = Math.atan2(point.x - this.position.x, point.z - this.position.z);
  }

  canPetDog(walkingAway = false) {
    const axis = this.input?.axis;
    return this.canRestOnFoot() && !this.game?.bench?.active && !this.movement.reply &&
      (walkingAway || (!axis?.x && !axis?.z && this.speed < .16));
  }

  canRestOnFoot() {
    return this.isGrounded && !this.inWater && !this.isSwimming && !this.landing && !this.isStunned && !this.action &&
      !(this.stats?.salud <= 0) && this.paranoia < .05 && Math.abs(this._glance) < .05 &&
      !this.ridingBike && !this.atWheel && !this.hasCart && !(this.game?.cart?.gripWeight > .002) && !this.sorting &&
      !this.attack && !this.comboTimer && !this.guardia.active && this.equippedWeapon === DEFAULT_WEAPON &&
      !this.smoking && !this.basuco && !this._basket?.carrying &&
      !this._basket?.gesture && !this._basket?.release && !(this.character.sleepWeight > .01);
  }

  _canReactToSplash() {
    const { game, movement } = this;
    return this.hasInertia && this.canRestOnFoot() && !movement.reply && !movement.stunned &&
      !movement.guardWeight && !movement.benchWeight && !game?.bench?.active && !game?.dog?._pet &&
      !game?.carjack?.transition && !game?.transitRide?.active && !game?._traveling &&
      !game?._arrestPending && !game?._deathPending;
  }

  /** El lado mojado se decide al llegar el agua, aunque luego cambie el rumbo. */
  reactToSplash(x, z, strength) {
    const stride = this._onFoot;
    if (!(strength > 0) || !Number.isFinite(strength) || !Number.isFinite(x) || !Number.isFinite(z) ||
        this.atWheel || this.inWater) return false;
    const yaw = this.root.rotation.y;
    const flank = (x - this.position.x) * Math.cos(yaw) - (z - this.position.z) * Math.sin(yaw);
    const side = flank < 0 ? -1 : 1;
    // El segundo eje también moja el pantalón, aunque no repita la sacudida.
    this.clothingMoisture?.splash(side, strength);
    if (stride.splash || stride.bump || stride.brace || this.time < this._nextSplash || !this._canReactToSplash()) return false;
    const calm = this.game?.cameraRig?.reducedMotion ?? prefiereMovimientoReducido();
    stride.splash = { time: 0, side, weight: Math.sqrt(Math.min(1, strength)), calm };
    this._nextSplash = this.time + 1.35; // Las dos ruedas del carro provocan un solo sobresalto.
    return true;
  }

  setBasketCarry(carrying) {
    if (carrying || this._basket) (this._basket ??= new BasketHandling(this)).setCarry(carrying);
  }

  playBasketContact(kind, anchor, onContact, yaw) {
    return (this._basket ??= new BasketHandling(this)).start(kind, anchor, onContact, yaw);
  }

  stowBasket() { this._basket?.interrupt(); }

  /**
   * Pose que dirige otro sistema (subir o bajar de un carro): sin control, físicas ni colisiones.
   * `speed` en m/s mueve las piernas; `action` y `actionProgress` dan el gesto; `yaw` orienta el cuerpo.
   */
  animateScripted(dt, { speed = 0, action = null, actionProgress = 0, yaw = null, bench = null } = {}) {
    this.movement.reply = null;
    if (!(dt > 0)) return;
    this._resetStride();
    this.time += dt;
    this.guardia?.reset(this.movement);
    this._punchBuffered = false;
    this.melee?.cancel();
    const previousYaw = this.root.rotation.y;
    if (Number.isFinite(yaw)) {
      const diff = Math.atan2(Math.sin(yaw - previousYaw), Math.cos(yaw - previousYaw));
      this.root.rotation.y = previousYaw + diff * (1 - Math.exp(-14 * dt));
      this._faceYaw = null;
    }
    this.root.rotation.z = THREE.MathUtils.lerp(this.root.rotation.z, 0, 1 - Math.exp(-12 * dt));
    this.root.rotation.x *= Math.exp(-10 * dt);
    this.speed = Math.max(0, speed);
    this.state = this.speed < .25 ? 'idle' : 'walk';
    this.movement.benchWeight = bench ? 1 - THREE.MathUtils.smoothstep(bench.rise, .07, .81) : 0;
    Object.assign(this.movement, { grounded: true, verticalVelocity: 0, airTime: 0, landing: 0, swimming: false,
      waterDepth: 0, footSupport: undefined, turnRate: (this.root.rotation.y - previousYaw) / dt });
    const stance = this._updateBodyLanguage(dt, true);
    this.character.update(dt, {
      stance: bench ? 'banca' : stance, bench, style: this.bodyStyle, speed: this.speed / this.modelScale, running: false,
      action, actionProgress, actionDuration: 1, movement: this.movement, attack: null, smoke: null, basuco: null,
      look: bench?.look ?? 0, conversationEye: bench?.eye, conversationNod: bench?.nod, t: this.time, load: this.load,
      dirt: this.stats ? Math.max(0, (40 - this.stats.higiene) / 40) : 0
    });
  }

  _resetStride() {
    if (!this._onFoot) return;
    this._onFoot.reset();
    this.movement.stride = null;
  }

  /** Al volante no corre `update`: el aturdimiento se descuenta desde el carro. */
  tickWheelStun(dt) { this._impactTime = Math.max(0, this._impactTime - dt); }

  /** Anima una acción breve (segundos) */
  playAction(action, duration = 1) {
    this.guardia?.bajar(this.movement);
    if (action !== 'golpear') { this._punchBuffered = false; this.melee?.cancel(); }
    this.action = action;
    this.actionTimer = duration;
    this.actionDuration = duration;
    this.actionProgress = 0;
  }

  /** Dormir congela `update`: la inercia, el empujón de un golpe y el aterrizaje de ese instante volverían al despertar, resbalando y de pie de golpe. */
  settleForSleep(anchor = null) {
    this._resetStride();
    this.guardia?.reset(this.movement);
    this._basket?.interrupt();
    this._punchBuffered = false;
    this.velocity?.set(0, 0, 0);
    this._impactVelocity.set(0, 0, 0);
    this._impactTime = 0;
    this._impactHeavy = false;
    this.hitLean.remove(this.character.group);
    this.hitLean.clear();
    this.landing = 0;
    this.landingTime = Infinity;
    this._jumpBuffer = this._coyote = 0;
    this._shelterRest = anchor && { ...anchor, yawBefore: this.root.rotation.y, hipPosition: new THREE.Vector3(),
      headPosition: new THREE.Vector3() };
  }

  /** Regresa al punto de interacción bajo el cartel de dormir. La posición física nunca se movió. */
  finishShelterRest() {
    const rest = this._shelterRest;
    if (!rest) return;
    this._shelterRest = null;
    this.movement.restSurface = undefined;
    this.root.position.copy(this.position);
    this.root.rotation.y = rest.yawBefore;
  }

  /** Dormir congela la simulación, no el cuerpo: se acuesta y sigue así hasta que Game lo despierta. */
  updateSleepPose(dt) {
    if (this.action !== 'dormir' || !(dt > 0)) return;
    this.time += dt;
    this.actionTimer = Math.max(0, this.actionTimer - dt);
    this.actionProgress = Math.min(1, 1 - this.actionTimer / (this.actionDuration || 1));
    // Se endereza como al quedarse quieto: acostado con la inclinación de correr, el cuerpo liviano cruzaría el piso.
    this.root.rotation.z = THREE.MathUtils.lerp(this.root.rotation.z, 0, 1 - Math.exp(-12 * dt));
    this.root.rotation.x = THREE.MathUtils.lerp(this.root.rotation.x, 0, 1 - Math.exp(-10 * dt));
    const rest = this._shelterRest;
    Object.assign(this.movement, { landing: 0, turnRate: 0, stride: null, reply: null });
    if (rest) Object.assign(this.movement, {
      grounded: true, swimming: false, airborne: false, footSupport: undefined, restSurface: rest.surface
    });
    this.character.update(dt, {
      speed: 0,
      running: false,
      action: 'dormir',
      actionProgress: this.actionProgress,
      movement: this.movement,
      attack: null,
      smoke: null,
      basuco: null,
      look: 0,
      t: this.time,
      load: this.load,
      dirt: this.stats ? Math.max(0, (40 - this.stats.higiene) / 40) : 0
    });
    if (!rest) return;
    if (rest.character !== this.character) {
      rest.character = this.character;
      rest.hip = this.character.ragdollRig?.hips ?? this.character.group.getObjectByName('mixamorigHips');
      rest.head = this.character.ragdollRig?.head ?? this.character.group.getObjectByName('mixamorigHead');
    }
    // Dentro del refugio primero se encoge, para que la cabeza no atraviese la cubierta.
    const weight = this.character.sleepWeight;
    const crouched = weight > (rest.covered ? .76 : .43) || this.actionProgress > .43;
    if (!crouched || !rest.hip || !rest.head) return;
    const hip = rest.hip.getWorldPosition(rest.hipPosition);
    const axis = rest.head.getWorldPosition(rest.headPosition).sub(hip);
    if (Math.hypot(axis.x, axis.z) < .10) return;
    this.root.rotation.y += shortestTurn(rest.headYaw - Math.atan2(axis.x, axis.z));
    rest.hip.getWorldPosition(hip);
    const liviano = this.character === this.procedural;
    const almohada = liviano && rest.surface === 'colchonCorto';
    // La cabeza del liviano es más grande. En el colchón corto descansa más adentro de la almohada.
    const margen = almohada ? .075 : 0;
    this.root.position.x += rest.position.x - hip.x - margen * Math.sin(rest.headYaw);
    this.root.position.z += rest.position.z - hip.z - margen * Math.cos(rest.headYaw);
    this.root.position.y = rest.position.y + (almohada ? .006 : liviano ? -.022 : 0);
  }


  /** El controlador es la única fuente de fases, contactos y cola del combo. */
  get attack() { return this.melee.attack; }
  get comboStep() { return this.melee.comboStep; }
  get comboTimer() { return this.melee.comboTimer; }
  get _attackQueued() { return this.melee.queued; }

  punch() {
    if (this.ridingBike || this.isSwimming || this.isStunned || !this.isGrounded || this.hasCart || this.sorting
      || (this.basuco && !this.basuco.stowed) || (this.action && this.action !== 'golpear')) return false;
    const started = this.melee.active ? this.melee.queue(this) : this.melee.start(this);
    if (started && !this.melee.enPausaDeImpacto) this.playAction('golpear', this.melee.duration);
    return started;
  }

  _leerGolpe() {
    const anterior = this.attack;
    const pressed = this.input?.consumePress?.('KeyG') || this.input?.consumePress?.('Mouse0');
    if (this.isKnockedDown || this.ridingBike || this.atWheel || this.isSwimming || !this.isGrounded || this.stats?.salud <= 0) {
      this._punchBuffered = false;
    } else if (pressed && this._impactTime > 0) {
      this._punchBuffered = true;
    } else if (this._punchBuffered && !this.isStunned && this.melee.cooldownRemaining <= 1e-8) {
      this._punchBuffered = false;
      this.punch();
    } else if (pressed) this.punch();
    return !anterior && !!this.attack;
  }

  playBeg() {
    this.playAction('pedir', 1.2);
  }

  receiveVehicleImpact(direction, speed, { collisions = this._lastCollisions } = {}) {
    this._resetStride();
    this.guardia?.reset(this.movement);
    this._basket?.interrupt();
    this._punchBuffered = false;
    if (this.ridingBike) {
      this.ridingBike.dismount();
    }
    this.melee.cancel();
    this.tiradoPor = 'carro';
    this.hitLean.remove(this.character.group);
    this.hitLean.clear();
    if (this.ragdoll.start(direction, speed, collisions)) return;
    this._impactVelocity.copy(direction).setY(0).normalize().multiplyScalar(Math.min(9, speed * .7));
    this._impactTime = 1;
    this._impactHeavy = true;
    this.root.rotation.z = .85;
  }

  /** La pelea interrumpe el ataque y ladea el tronco; la dirección elegida sigue respondiendo. */
  receiveHit(direction, strength = 2, { salud = this.stats?.salud } = {}) {
    this.guardia?.reset(this.movement);
    this._basket?.interrupt();
    if (this.ragdoll?.active) return;
    this.melee.cancel();
    if (salud <= 0) this._punchBuffered = false;
    if (salud > 0 && strength > 0) this.audio?.voces?.quejaJugador?.(this);
    // Al volante (CarjackSystem) no lo tumban ni lo empujan: queda aturdido un momento y el carro sigue solo.
    if (this.atWheel) { this._impactTime = Math.max(this._impactTime, .3); return; }
    this._impactVelocity.copy(direction).setY(0);
    if (this._impactVelocity.lengthSq() < 1e-4) this._impactVelocity.set(0, 0, 1);
    this._impactVelocity.normalize().multiplyScalar(strength);
    if (!this._impactHeavy) this.hitLean.kick(this._impactVelocity, this.root.rotation.y, strength / 1.6);
    this._impactTime = Math.max(this._impactTime, HIT_RECOVERY);
  }

  /** Cuánto va la cadera visible por debajo de la raíz (el empuje del salto): la sombra de contacto sigue al cuerpo. */
  get bodyDrop() { return this.character?.jumpHipDrop ?? 0; }

  get isStunned() { return !!this.ragdoll?.active || this._impactTime > 0; }
  get isKnockedDown() { return !!this.ragdoll?.active || (this._impactHeavy && this._impactTime > 0); }
  get isRagdollActive() { return !!this.ragdoll?.active; }

  clearVehicleImpact() {
    this._resetStride();
    this._punchBuffered = false;
    this.melee?.cancel();
    this.velocity?.set(0, 0, 0);
    this.ragdoll.clear();
    this._impactVelocity.set(0, 0, 0);
    this._impactTime = 0;
    this._impactHeavy = false;
    this.hitLean.remove(this.character.group);
    this.hitLean.clear();
    this.root.rotation.x = this.root.rotation.z = 0;
  }

  resetGrounding() {
    this._entrada.reset();
    this.movement.espacioLibre = Infinity;
    this.movement.apoyoCambuche = null;
    this._resetStride();
    this.guardia?.reset(this.movement);
    this._basket?.interrupt();
    this._punchBuffered = false;
    this.jumpVelocity = 0;
    this.isGrounded = true;
    this.groundSurface = null;
    this.movement.footSupport = undefined;
    this.waterMovement.reset();
    this.isSwimming = this.inWater = false;
    this.waterDepth = this.airTime = this.landing = 0;
    this._coyote = this._jumpBuffer = this._launchSpeed = this._airPeak = 0;
    this._jumpCut = false;
    this.landingTime = Infinity;
    this.landingImpact = this.landingSpeed = 0;
    this._groundAt.known = false;
    this.waterFrame = null;
    this.melee.cancel();
  }

  /** ¿Sigue oprimido el salto? Sin teclado que lo diga (pruebas, visor) cuenta como sostenido. */
  _jumpHeld() {
    const input = this.input;
    if (typeof input?.isDown !== 'function') return true;
    return input.isDown('Space') || input.isDown('KeySpace');
  }

  _stepOffBicycle(yaw, collisions, groundHeight, waterInfo) {
    if (!this.isGrounded || this.isSwimming || typeof groundHeight !== 'function' || !collisions) return;
    const district = this.game?.world?.active;
    const start = this._before.copy(this.position);
    const step = this._right.set(-Math.cos(yaw) * .57, 0, Math.sin(yaw) * .57);
    // La cicla queda ladeada hacia su izquierda. Primero se busca apoyo por la derecha.
    for (let side = 0; side < 2; side++, step.negate()) {
      const x = start.x + step.x, z = start.z + step.z;
      if (district?.isWalkableAt?.(x, z) === false) continue;
      const surface = groundHeight(x, z, { from: start, grounded: true, surface: this.groundSurface });
      const y = typeof surface === 'number' ? surface : surface?.height;
      if (!Number.isFinite(y) || Math.abs(y - start.y) > .23) continue;
      if (surface?.layer && this.groundSurface?.layer && surface.layer !== this.groundSurface.layer) continue;
      if ((waterInfo?.(x, z)?.surfaceY ?? -Infinity) > y + .08) continue;
      const clear = collisions.resolveMove(start, step, this.radius, this._forward);
      if (Math.hypot(clear.x - x, clear.z - z) > .025) continue;
      // Se comprueba también el espacio a la cota del andén si el paso cambia de altura.
      if (Math.abs(y - start.y) > .025) {
        const raised = this._delta.copy(start).setY(y);
        const raisedClear = collisions.resolveMove(raised, step, this.radius, this._forward);
        if (Math.hypot(raisedClear.x - x, raisedClear.z - z) > .025) continue;
      }
      this.position.set(x, y, z);
      return;
    }
  }

  update(dt, camera, collisions, groundHeight = null, npcs = [], waterInfo = null) {
    this.movement.benchWeight = 0;
    if (this.melee.pasoDelCuerpo(dt, this) === 0 && this.melee.enPausaDeImpacto) {
      this._leerGolpe();
      return;
    }
    this.time += dt;
    this.hitLean.remove(this.character.group);
    this._lastCollisions = collisions;
    if (this.ragdoll?.active) {
      // Tumbado no se puede saltar ni sigue el aterrizaje: no queda guardado nada que salga al levantarse.
      this._resetStride();
      this._jumpBuffer = this._coyote = 0;
      this.landing = this.landingImpact = this.landingSpeed = 0;
      this.landingTime = Infinity;
      this.melee.cancel();
      this.stopSmoking(); // el cigarrillo se cae al salir volando
      this.stopBasuco();
      this._smoke?.update(dt);
      this.velocity?.set(0, 0, 0);
      this.ragdoll.update(dt, collisions);
      this.speed = 0; this.state = 'ragdoll';
      return;
    }
    if (this.actionTimer > 0) {
      this.actionTimer -= dt;
      this.actionProgress = Math.min(1, 1 - Math.max(0, this.actionTimer) / (this.actionDuration || 1));
      if (this.actionTimer <= 0) this.action = null;
    }
    // El aterrizaje dura según el golpe: un saltito se recupera en 0,18 s y una caída fuerte en 0,45 s,
    // contados desde el instante del contacto (`landingTime`), no desde el final de aquel cuadro.
    this.landingTime += dt;
    this.landing = this.landing > 0 ? Math.max(0, 1 - this.landingTime / this._recovery) : 0;

    const wasGrounded = this.isGrounded ?? true;
    // Salto y combate cuerpo a cuerpo estilo GTA
    const pressedJump = typeof this.input?.consumePress === 'function' && (this.input.consumePress('Space') || this.input.consumePress('KeySpace'));
    // Recién salido de un borde todavía se puede saltar (coyote); un salto pedido justo antes de tocar el
    // suelo se recuerda y sale al apoyar (búfer). Un salto ya dado no deja coyote, y mientras algo impide
    // saltar (nadar, pegar, aturdido, la zorra, pedalear, buscar) no se guarda nada que salga después.
    const techoBajo = this._entrada.preparar(this);
    const jumpBlocked = techoBajo || this.isSwimming || this.melee.active || this.isStunned || this.hasCart || this.sorting || !!this.ridingBike;
    this._coyote = jumpBlocked ? 0 : wasGrounded ? JUMP.coyoteTime : Math.max(0, this._coyote - dt);
    this._jumpBuffer = jumpBlocked ? 0 : Math.max(0, this._jumpBuffer - dt);
    const onFoot = this.isGrounded || this._coyote > 0;
    if (pressedJump && !onFoot && !jumpBlocked) this._jumpBuffer = JUMP.bufferTime;
    const wantsJump = pressedJump || (this.isGrounded && this._jumpBuffer > 0);
    if (wantsJump && onFoot && !jumpBlocked) {
      // El impulso es inmediato: la pose muestra el empuje sin retrasar el mando.
      this.jumpVelocity = this._launchSpeed = JUMP.launchSpeed;
      this.isGrounded = false;
      this._coyote = this._jumpBuffer = 0;
      this._jumpCut = false;
      this.airTime = 0; // un salto desde el coyote cuenta su propio tiempo de vuelo
      this.landing = 0;
      this.landingTime = Infinity;
      this.playAction('saltar', 0.65);
      this.audio?.playJump?.();
    }

    const beganAttackThisFrame = this._leerGolpe();
    this.guardia.update(dt, this);

    // Desmontar de la bicicleta con E
    if (this.ridingBike && typeof this.input?.consumePress === 'function' && this.input.consumePress('KeyE')) {
      this.ridingBike.dismount();
      this._stepOffBicycle(this.root.rotation.y, collisions, groundHeight, waterInfo);
    }

    // con la pipa en la boca se queda quieto
    const { x = 0, z = 0 } = this.basuco && !this.basuco.stowed ? {} : (this.input?.axis ?? {});
    const stunned = this._impactTime > 0;
    const moving = !this._impactHeavy && (x !== 0 || z !== 0);
    let running = Boolean(!this.guardia.active && this.input?.isRunning && moving);
    let speed = running ? this.speedRun : this.speedWalk;
    if (this.ridingBike) {
      speed = running ? 13.5 : 8.5;
      if (running && moving && this.stats && this.stats.energia > 0) {
        this.stats.energia = Math.max(0, this.stats.energia - dt * 2.0);
      }
    } else if (this.stats?.getSpeedMultiplier) {
      speed *= this.stats.getSpeedMultiplier();
    }
    if (this.hasCart) {
      speed *= 0.82;
    }
    speed = this.waterMovement.getSpeed({ walkSpeed: speed, runSpeed: speed, moving, running, energy: this.stats?.energia ?? 100 });
    if (this.guardia.active) speed *= .56;
    // Movimiento
    const dir = this._direction.set(x, 0, z);
    if (camera?.userData?.cameraMode === 'third-person' || this.input?.palancaManda) {
      const forward = camera.getWorldDirection(this._forward);
      forward.y = 0;
      forward.normalize();
      const right = this._right.set(-forward.z, 0, forward.x);
      dir.copy(right).multiplyScalar(x).addScaledVector(forward, -z);
    }
    // El teclado diagonal se limita a 1; un stick parcial conserva su intensidad.
    const inputStrength = Math.min(1, Math.hypot(x, z));
    if (moving) dir.normalize().multiplyScalar(inputStrength);
    if (this._entrada.techo) {
      speed = this._entrada.velocidad(this, dir, speed);
      if (speed <= this.speedWalk) running = false;
    }
    if (this.melee.active) {
      // Solo al insistir hacia delante entre dos puños que se enlazan se recupera
      // la marcha normal. La misma colisión del paso a pie conserva la separación.
      const yaw = this.root.rotation.y;
      const seguir = this.melee.enPaso && !running && moving &&
        dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw) > .68 * inputStrength;
      if (!seguir) speed *= .55;
    }
    // Las maniobras de la bicicleta, la zorra, el agua y los contactos dirigidos conservan sus controles.
    const free = !this.ridingBike && !this.hasCart && !this.atWheel && !this.inWater && !stunned
      && !this.melee.active && !this.guardia.active && !this._basket?.gesture && !this._basket?.release;
    const vx = this.velocity?.x ?? 0, vz = this.velocity?.z ?? 0;
    let delta;
    if (this.hasInertia && dt > 0) {
      this.velocity ??= new THREE.Vector3();
      // Tras un aterrizaje medio-fuerte el cuerpo tarda en volver a la velocidad de antes (0,6 al tocar).
      // Un golpe fuerte lleva una sola curva (`hardBrake`): patina ~14 cm, se queda quieto en el fondo y
      // recupera la marcha mientras se levanta.
      const hard = this.landing > 0 ? hardLanding(this.landingSpeed) : 0;
      const heavy = smoothstep(.35, .8, this.landingImpact) * this.landing * (1 - hard);
      const brake = hard ? 1 - hard * (1 - hardBrake(this.landingTime)) : 1;
      const targetSpeed = moving ? speed * (1 - JUMP.landingSlow * heavy) * brake : 0;
      const targetVelX = moving ? dir.x * targetSpeed : 0;
      const targetVelZ = moving ? dir.z * targetSpeed : 0;
      if (free && !hard) {
        // Sigue habiendo corrección de trayectoria en el salto. Soltar la tecla en el aire
        // conserva el impulso de salida: solo se puede clavar el pie al recuperar el suelo.
        delta = this.isGrounded
          ? groundStride(this.velocity, this._delta, targetVelX, targetVelZ, dt, moving, humedadAlPisar(this), this.load)
          : advanceStride(this.velocity, this._delta, targetVelX, targetVelZ, dt, moving ? 17 * JUMP.airControl : 1.6, 37 * JUMP.airControl);
      } else {
        const air = !this.isGrounded && !this.waterMovement.swimming ? JUMP.airControl : 1;
        const rate = (this.waterMovement.swimming ? (moving ? 5 : 4) : (moving ? 22 : 18)) * air;
        this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVelX, 1 - Math.exp(-rate * dt));
        this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVelZ, 1 - Math.exp(-rate * dt));
      }
      // Mientras frena, la curva manda: cada cuadro avanza lo que la curva avanza en ese tramo (`hardSlide`),
      // así que el patinazo es el mismo a cualquier FPS.
      if (hard && this.landingTime < HARD_LANDING.fall + HARD_LANDING.hold) {
        const t = this.landingTime, span = Math.min(dt, t);
        const average = span > 0 ? (hardSlide(t) - hardSlide(t - span)) / span : hardBrake(t);
        const cap = this._landingVelocity * (1 - hard * (1 - average)), now = Math.hypot(this.velocity.x, this.velocity.z);
        if (now > cap) this.velocity.multiplyScalar(cap / now);
      }
      if (!moving && this.velocity.lengthSq() < 0.0005) {
        this.velocity.set(0, 0, 0);
      }
      delta ??= this._delta.copy(this.velocity).multiplyScalar(dt);
    } else {
      delta = this._delta.copy(dir).multiplyScalar(moving ? speed * dt : 0);
    }
    if (stunned) {
      delta.addScaledVector(this._impactVelocity, (1 - Math.exp(-4 * dt)) / 4);
      this._impactVelocity.multiplyScalar(Math.exp(-4 * dt));
      this._impactTime = Math.max(0, this._impactTime - dt);
      if (this._impactTime === 0) this._impactHeavy = false;
    }
    this._basket?.approach(dt, delta, moving);
    // Al fallar la caída articulada de un atropello se conserva el ladeo del cuerpo.
    if (this._impactHeavy) this.root.rotation.z = .85 * this._impactTime;

    const before = this._before.copy(this.position);
    const people = npcs?.length && !this.ridingBike && !this.atWheel && !this.isSwimming && !stunned && (delta.x || delta.z) ? npcs : null;
    const contact = this._onFoot.contact;
    contact.resident = null;
    contact.person = false;
    if (collisions || people) {
      const space = collisions ?? (this._openStreet ??= new CollisionSystem());
      this.position.copy(
        space.resolveMove(this.position, delta, this.radius, this.position, people, people ? contact : null)
      );
    } else {
      this.position.add(delta);
    }
    this._entrada.limitarPaso(this, before);
    const cart = this.hasCart && wasGrounded && !this.isSwimming && !stunned ? this.game?.cart : null;
    let vehicleYaw = null;
    if (cart?.isAttached || this.ridingBike?.limitPlayerMove) {
      const yaw = this.root.rotation.y;
      const target = moving ? Math.atan2(dir.x, dir.z) : this._faceYaw ?? yaw;
      const upright = moving ? 1 - (this.character.sleepWeight ?? 0) : 1;
      const nextYaw = yaw + shortestTurn(target - yaw) * Math.min(1, (moving ? 14 : 9) * dt) * upright;
      const bike = this.ridingBike;
      vehicleYaw = bike?.limitPlayerMove?.(before, this.position, yaw, nextYaw, collisions, dt) ?? nextYaw;
      if (cart?.isAttached) {
        const bikeClear = bike?.checkCartPath?.(before, this.position, yaw, collisions, dt);
        vehicleYaw = cart.limitPlayerMove(before, this.position, yaw, vehicleYaw, bikeClear);
      }
    }
    this.isGrounded ??= true;
    this.jumpVelocity ??= 0;
    // De la planta a la coronilla con pelo, en las unidades de cada modelo antes de su escala de escena.
    const headHeight = (this.modelKind === 'realista' ? 1.70 : 1.605) * (this.character.group?.scale.y ?? 1);
    const resolved = typeof groundHeight === 'function'
      ? groundHeight(this.position.x, this.position.z, {
        from: before, grounded: wasGrounded, surface: this.groundSurface, headHeight
      }) : 0;
    const surface = typeof resolved === 'number' ? { height: resolved, layer: 'ground' } : resolved;
    if (surface?.allowedX !== undefined) {
      this.position.x = surface.allowedX;
      this.position.z = surface.allowedZ;
    }
    let blockedSpeed = free && this.hasInertia && dt > 0
      ? stopAtContact(this.velocity, delta, before, this.position, vx, vz, contact) : 0;
    if (contact.resident) {
      // Tras frenar, la velocidad que ve la multitud ya puede ser cero. Dar
      // al vecino la que se perdió de frente, sin contar el roce tangencial.
      const vecino = contact.resident;
      contact.resident = null;
      if (free && wasGrounded && this.isGrounded && !cart && !this.inWater) {
        contact.person = true;
        contact.x = contact.nx;
        contact.z = contact.nz;
        blockedSpeed = Math.max(0, contact.x * vx + contact.z * vz);
        vecino.mind?.playerContact?.(blockedSpeed);
      }
    }
    this.speed = dt > 0 ? before.distanceTo(this.position) / dt : 0;
    const groundY = Number.isFinite(surface?.height) ? surface.height : 0;
    // En una rampa el piso de debajo sube (o baja) mientras avanza: el tiempo hasta el suelo y el golpe lo cuentan.
    // Un bordillo, un escalón o un borde no son rampa: cambian más que `JUMP.rampSlope` por metro de avance, o la
    // pendiente no es la del cuadro anterior (`JUMP.rampBend`), y cuentan como piso plano.
    // Un cuadro sin tiempo no mide nada: la rampa sigue siendo la del cuadro anterior.
    const ramp = this._groundAt, run = Math.hypot(this.position.x - ramp.x, this.position.z - ramp.z);
    if (dt > 0 || !ramp.known) {
      const slope = ramp.known && dt > 0 && run > 1e-4 ? (groundY - ramp.y) / run : 0;
      const sloped = slope !== 0 && Math.abs(slope) <= JUMP.rampSlope && Math.abs(slope - ramp.slope) <= JUMP.rampBend;
      this._groundRate = sloped ? slope * run / dt : 0;
      this._groundSlope = sloped ? slope : 0;
      ramp.x = this.position.x; ramp.z = this.position.z; ramp.y = groundY; ramp.slope = slope; ramp.known = true;
    }
    // Al despegar se conserva la capa de apoyo, no la altura cambiante del cuerpo.
    // Así un salto bajo un puente no se convierte en una entrada al tablero.
    if (wasGrounded && !this.isGrounded) this.groundSurface = surface;
    if (this.isGrounded && typeof groundHeight === 'function' && before.y - groundY > .6) {
      this.isGrounded = false;
      this.jumpVelocity = 0;
      this._launchSpeed = 0;
      this._airPeak = before.y;
    }
    const v = this._vertical;
    let y = this.position.y, vy = this.jumpVelocity, left = dt;
    // Soltar antes del ápice recorta la subida, pero nunca antes de una subida mínima. El corte entra en
    // su instante dentro del cuadro (`minHold` después de despegar): el toque sube lo mismo a cualquier FPS.
    if (!this.isGrounded && !this._jumpCut && this._launchSpeed > 0 && vy > 0 && !this._jumpHeld()) {
      const until = Math.max(0, JUMP.minHold - this.airTime);
      if (until <= left) {
        stepVertical(v, y, vy, until, true);
        y = v.y; vy = v.vy; left -= until;
        if (vy > 0) {
          vy *= JUMP.cutFactor;
          // El impulso de referencia se recorta igual: la pose (vy / impulso) sigue sin saltar.
          this._launchSpeed *= JUMP.cutFactor;
        }
        this._jumpCut = true;
      }
    }
    const water = typeof waterInfo === 'function' ? waterInfo(this.position.x, this.position.z) : null;
    this.waterFrame = this.waterMovement.update(dt, {
      water, feetY: y, verticalVelocity: vy, airborneSeconds: left, grounded: this.isGrounded, floaty: this._launchSpeed > 0,
      groundY, surfaceLayer: surface?.layer, moving, running, energy: this.stats?.energia ?? 100, speed: this.speed
    });
    this.isSwimming = this.waterFrame.swimming;
    this.inWater = this.waterFrame.inWater;
    this.waterDepth = this.waterFrame.depth ?? water?.depth ?? 0;
    if (this.stats && this.waterFrame.energyDrain > 0) this.stats.energia = Math.max(0, (this.stats.energia ?? 100) - this.waterFrame.energyDrain);
    if (this.isSwimming && this.melee.active) {
      this.melee.cancel();
      this.action = null;
      this.actionTimer = 0;
    }
    if (this.waterFrame.handlesVertical) {
      this.position.y = this.waterFrame.feetY;
      this.jumpVelocity = this.waterFrame.verticalVelocity;
      this.isGrounded = this.waterFrame.grounded;
      this.groundSurface = { height: groundY, layer: 'ground' };
      // En el agua el salto con que se entró ya terminó: al salir no es un despegue ni una caída desde su cima.
      this._launchSpeed = 0;
      this._jumpCut = false;
      this._airPeak = this.position.y;
    } else if (!this.isGrounded) {
      if (wasGrounded) this._airPeak = this.position.y;
      let floaty = this._launchSpeed > 0;
      stepVertical(v, y, vy, left, floaty);
      if (dt > 0 && Number.isFinite(surface?.ceilingY)) {
        const limit = surface.ceilingY - headHeight, rate = (surface.ceilingRise ?? 0) / dt;
        let hit = timeToCeiling(limit - rate * left - y, vy, floaty, rate);
        // Un toque corto puede haber alcanzado el techo antes del recorte de impulso dentro de este cuadro.
        if (left < dt) {
          const beforeCut = timeToCeiling(limit - rate * dt - this.position.y, this.jumpVelocity, true, rate);
          if (beforeCut <= dt - left) hit = beforeCut - (dt - left);
        }
        if (hit <= left) {
          left -= hit;
          y = Math.max(groundY, limit - rate * left);
          vy = Math.min(0, rate);
          this._airPeak = Math.max(this._airPeak, y);
          this._launchSpeed = 0;
          this._jumpCut = true;
          floaty = false;
          stepVertical(v, y, vy, left, floaty);
        }
      }
      this.position.y = v.y;
      this.jumpVelocity = v.vy;
      this._airPeak = Math.max(this._airPeak, this.position.y);
      // La pendiente también puede alcanzar los pies al avanzar cuesta arriba,
      // incluso antes del ápice; la superficie ya respeta la capa de despegue.
      if (this.position.y <= groundY) {
        // El golpe es la velocidad en el instante del contacto, dentro del cuadro, y no la de después de
        // atravesar el piso: el mismo salto se dobla y frena igual a cualquier FPS.
        // En una rampa el piso venía subiendo (o bajando) con el avance de este cuadro, y el golpe es la velocidad
        // contra el piso (la normal): cuesta arriba el suelo sale al encuentro y cuesta abajo acompaña la caída.
        const rate = this._groundRate;
        const gap = y - (groundY - rate * left);
        const contact = gap > 0 ? Math.min(left, timeToGround(gap, vy, floaty, rate)) : 0;
        const contactVy = contact > 0 ? stepVertical(v, y, vy, contact, floaty).vy : vy;
        const contactSpeed = rate ? Math.max(0, (rate - contactVy) / Math.hypot(1, this._groundSlope)) : Math.abs(contactVy);
        const impact = landingImpact(contactSpeed), hard = hardLanding(contactSpeed);
        this.position.y = groundY;
        this.jumpVelocity = 0;
        this.isGrounded = true;
        this.groundSurface = surface;
        // El golpe decide cuánto se dobla y cuánto tarda en recuperarse; el aterrizaje empezó en el contacto.
        this._recovery = landingDuration(contactSpeed);
        // `landing` vale 1 en el cuadro del contacto (la señal de siempre) y luego baja con `landingTime`.
        this.landingTime = left - contact;
        this.landing = 1;
        this.landingImpact = impact;
        this.landingSpeed = contactSpeed;
        this._launchSpeed = 0;
        this.velocity?.multiplyScalar(1 - JUMP.landingSlow * smoothstep(.35, .8, impact) * (1 - hard));
        this._landingVelocity = this.velocity ? Math.hypot(this.velocity.x, this.velocity.z) : 0;
        if (hard > 0 && this._landingVelocity > 0) {
          // Este cuadro ya avanzó a toda marcha después de tocar: se descuenta lo que la curva no habría
          // avanzado (sin pasar de lo que de verdad se movió, por si un muro lo frenó).
          const extra = this._landingVelocity * hard * (this.landingTime - hardSlide(this.landingTime));
          const moved = Math.hypot(this.position.x - before.x, this.position.z - before.z);
          const back = Math.min(extra, moved) / this._landingVelocity;
          this.position.x -= this.velocity.x * back;
          this.position.z -= this.velocity.z * back;
          // En una rampa el piso de un poco más atrás está a otra altura: se apoya ahí, en la misma capa.
          if (back > 0 && typeof groundHeight === 'function') {
            const landed = (this._landedAt ??= new THREE.Vector3())
              .set(this.position.x + this.velocity.x * back, groundY, this.position.z + this.velocity.z * back);
            const again = groundHeight(this.position.x, this.position.z, { from: landed, grounded: true, surface });
            const height = typeof again === 'number' ? again : again?.height;
            if (Number.isFinite(height)) {
              this.position.y = height;
              this.groundSurface = typeof again === 'number' ? { height, layer: 'ground' } : again;
            }
          }
        }
        // La pose del aterrizaje sale de `landing`; la acción del salto no debe tapar un golpe ni la pipa.
        if (this.action === 'saltar') { this.action = null; this.actionTimer = 0; }
        this.audio?.playLanding?.(this);
      }
    } else if (typeof groundHeight === 'function') {
      // El apoyo sigue la pendiente directamente; interpolar hacia la calle
      // inferior puede perder la capa del viaducto antes de resolver el suelo.
      this.position.y = groundY;
      this.groundSurface = surface;
    }

    this.root.position.copy(this.position);
    this.airTime = !this.isGrounded && !this.isSwimming ? this.airTime + dt : 0;

    // La velocidad angular se comunica a la capa visual sin modificar la física.
    const previousYaw = this.root.rotation.y;
    // Rotación suave
    if (moving) {
      this._faceYaw = null;
      // En guardia se puede retroceder o salir de lado sin dar la espalda.
      const diff = this.guardia.active ? 0 : shortestTurn(Math.atan2(dir.x, dir.z) - this.root.rotation.y);
      // Al levantarse voltea solo lo que ya se enderezó: acostado barrería el piso como una aspa.
      const upright = 1 - (this.character.sleepWeight ?? 0);
      // Al cambiar de dirección corriendo aún queda impulso de lado o hacia atrás. El tronco
      // anticipa la curva, sin darle la espalda al pie que sigue apoyado. Desde parado gira al instante.
      let turnTime = 14 * dt;
      if (free && this.isGrounded && dt > 0 && inputStrength > 0) {
        const dx = this.position.x - before.x, dz = this.position.z - before.z;
        const across = (dx * dir.z - dz * dir.x) / (dt * inputStrength);
        const reverse = Math.min(0, dx * dir.x + dz * dir.z) / (dt * inputStrength);
        turnTime /= 1 + .05 * (across * across + reverse * reverse);
      }
      const turnWeight = -Math.expm1(-turnTime) * upright;
      this.root.rotation.y = vehicleYaw ?? previousYaw + diff * turnWeight;

      // Integrar el ángulo que falta en el balanceo da la misma curva aunque un giro
      // se dibuje en dos cuadros o en diez.
      const turn = vehicleYaw === null ? diff : shortestTurn(vehicleYaw - previousYaw) / Math.max(.001, turnWeight);
      const lean = !this.isGrounded ? .04 : this.isSwimming ? .06 : running ? .215 : .13;
      const bank = (this.root.rotation.z - turn * lean * turnTime * upright) * Math.exp(-turnTime);
      this.root.rotation.z = THREE.MathUtils.clamp(bank, -.155, .155);
      const pitch = running ? .068 : .02;
      const forward = this.isSwimming || this.speed < .05 ? 0 : pitch * upright * (this.isGrounded ? 1 : .72);
      this.root.rotation.x = THREE.MathUtils.lerp(this.root.rotation.x, forward, 1 - Math.exp(-10 * dt));
    } else {
      if (!this._impactHeavy) this.root.rotation.z *= Math.exp(-12 * dt);
      this.root.rotation.x = THREE.MathUtils.lerp(this.root.rotation.x, 0, 1 - Math.exp(-10 * dt));
      if (vehicleYaw !== null) this.root.rotation.y = vehicleYaw;
      if (this._faceYaw != null) {
        const diff = shortestTurn(this._faceYaw - previousYaw);
        if (vehicleYaw === null) this.root.rotation.y += diff * -Math.expm1(-9 * dt);
        if (Math.abs(diff) < .01) this._faceYaw = null;
      }
    }

    // Resolver primero agua, apoyo y orientación evita contactos desde la posición anterior.
    if (this.isSwimming || !this.isGrounded || this.isStunned) {
      this.melee.cancel();
      this.stopSmoking();
      this.stopBasuco();
      if (this.action === 'golpear') { this.action = null; this.actionTimer = 0; }
    }
    this._updateSmoking(dt);
    this._updateBasuco(dt);
    this._smoke?.update(dt);
    this._updateGlance(dt);
    // Una pulsación nueva muestra al menos un frame de anticipación, también a 10 FPS.
    const ataque = this.attack;
    const hit = this.melee.update(beganAttackThisFrame ? 0 : dt, this, npcs);
    if (hit) {
      if (hit.reward > 0 && typeof this.stats?.dinero === 'number') this.stats.dinero += hit.reward;
      const results = hit.hits ?? [hit];
      if (results.some(result => !result.wasAggressor) && typeof this.game?.steal?.buscado === 'number') {
        this.game.steal.buscado = Math.min(3, this.game.steal.buscado + 1);
      }
      emit('street-fight', { attacker: this, hits: results.map(result => result.target).filter(Boolean), results,
        weapon: ataque?.weapon ?? this.equippedWeapon });
      const pausa = ataque?.timing.pausaImpacto ?? WEAPONS.punos.pausaImpacto;
      emit('camera-shake', { amount: .24 + 2 * (pausa - WEAPONS.punos.pausaImpacto) });
    }
    if (this.melee.active) {
      this.action = 'golpear';
      this.actionProgress = this.melee.progress;
    } else if (this.action === 'golpear') this.action = null;
    this.state = this.isSwimming ? (moving ? 'swim' : 'tread') : !this.isGrounded ? 'jump' : (this.speed < 0.25) ? 'idle' : (running ? 'run' : 'walk');
    const airborne = !this.isGrounded && !this.isSwimming;
    const gap = airborne ? Math.max(0, this.position.y - groundY) : 0;
    // La pose del salto sale de aquí: impulso, distancia y tiempo hasta el suelo, y el aterrizaje. Se escribe
    // campo a campo para no crear un objeto por cuadro.
    const m = this.movement;
    m.grounded = this.isGrounded; m.verticalVelocity = this.jumpVelocity; m.airTime = this.airTime;
    m.landing = this.landing; m.swimming = this.isSwimming; m.waterDepth = this.waterDepth;
    m.surfaceY = this.waterFrame?.surfaceY;
    m.turnRate = dt > 0 ? (this.root.rotation.y - previousYaw) / dt : 0;
    const yaw = this.root.rotation.y;
    m.cartBacking = !!cart?.isAttached && (this.position.x - before.x) * Math.sin(yaw)
      + (this.position.z - before.z) * Math.cos(yaw) < -.0006;
    this.guardia.apoyos(dt, this, before);
    m.launchSpeed = airborne ? this._launchSpeed : 0; m.groundGap = gap;
    m.groundRate = this._groundRate; m.groundSlope = this._groundSlope;
    m.timeToGround = airborne ? timeToGround(gap, this.jumpVelocity, this._launchSpeed > 0, this._groundRate) : 0;
    m.fallHeight = airborne ? Math.max(0, this._airPeak - groundY) : 0;
    // Debajo hay agua en la que se entra nadando (el lago, no el tablero de un puente sobre él): la pose no
    // busca el suelo ni se prepara para un golpe.
    m.overWater = airborne && water?.surfaceY > groundY && water.depth >= WATER_MOVEMENT.swimEnterDepth;
    m.landingTime = this.landingTime; m.landingImpact = this.landingImpact; m.landingSpeed = this.landingSpeed;
    m.footSupport = surface?.footSupport;
    m.apoyoCambuche = surface?.apoyoCambuche;
    m.footSupportHeight = groundY;
    // Aturdido (un golpe, un carro) la pose suelta los pies clavados del aterrizaje.
    m.stunned = stunned;
    const walkPose = free && this.isGrounded && !this.inWater && !this.landing && !this.action && !this.sorting
      && !this._holdingCigarette && !this.basuco && !this.comboTimer && !this._basket?.carrying
      && this.equippedWeapon === DEFAULT_WEAPON && !(this.character.sleepWeight > .01);
    if (walkPose && dt > 0 && this.hasInertia) {
      const dy = groundY - before.y;
      const step = wasGrounded && !this._groundRate && this.speed > .05 && Math.abs(dy) > .04 && Math.abs(dy) < .22
        && !m.footSupport ? dy : 0;
      m.stride = this._onFoot.update(dt, this, Math.hypot(vx, vz), blockedSpeed, step);
    } else if (!walkPose || !this.hasInertia) {
      // El salto y su aterrizaje son dueños de las articulaciones, pero no quitan el cansancio.
      this._onFoot.reset(free && !this.inWater && (airborne || this.landing > 0));
      m.stride = null;
    }

    const riding = !!this.ridingBike;
    if (m.stride?.splash && !this._canReactToSplash()) m.stride.splash = null;
    const splashed = !!m.stride?.splash;
    m.reply = !splashed && walkPose && !(m.stride?.shoulder > .05) && !running && !riding && !stunned && !this.guardia.active && !this.hasCart && !this.smoking &&
      this.paranoia < .05 && Math.abs(this._glance) < .05
      ? this._response.update(this, this.game?.world?.active?.minds) : null;
    const reacting = stunned && !this._impactHeavy && this.hitLean.active && this.isGrounded && !this.isSwimming && !riding && !this.atWheel;
    const stance = this._updateBodyLanguage(dt, splashed || !!m.reply || !!this.game?.dog?._pet || riding || moving || this.speed >= .25 || stunned || !this.isGrounded || this.isSwimming
      || !!this.action || this.sorting || !!this.attack || this.guardia.active || !!this.smoking || !!this.basuco);
    // El impacto se dibuja incluso cuando un cuadro largo alcanza a entrar en la recuperación.
    const ataqueVisible = hit && ataque ? { ...ataque, phase: 'active', t: 0, progress: 0 } : this.attack;

    m.espacioLibre = this._entrada.postura(this, dt);
    // Animación del personaje (velocidad en metros del modelo, no del mundo)
    this.character.update(dt, {
      stance,
      style: this.bodyStyle,
      espacioLibre: m.espacioLibre,
      speed: (stunned && !moving) || riding ? 0 : this.speed / this.modelScale,
      running: running && !riding,
      action: reacting ? 'recibirGolpe' : stunned || riding || this.isSwimming ? null
        : !this.isGrounded ? 'saltar' : (this.sorting ? 'buscar' : this.action),
      actionProgress: reacting ? 1 - Math.min(1, this._impactTime / HIT_RECOVERY) : this.actionProgress,
      troncoDirigido: reacting,
      movement: this.movement,
      attack: riding ? null : ataqueVisible,
      combatGuard: !riding && !stunned && !this.isSwimming && this.isGrounded && !this.hasCart && !this.sorting
        && !this.action && (this.guardia.active || this.comboTimer > 0) && this.equippedWeapon === DEFAULT_WEAPON,
      smoke: !riding && this._holdingCigarette && !this.attack ? this.smoking : null,
      basuco: !riding && this.basuco && !this.basuco.stowed ? this.basuco.t : null,
      look: this._glance,
      conversationEye: m.reply?.eye,
      conversationNod: m.reply?.nod,
      t: this.time,
      load: this.load,
      dirt: this.stats ? Math.max(0, (40 - this.stats.higiene) / 40) : 0
    });
    // La inclinación del golpe va en el cuerpo, después de animarlo, y se quita al empezar el cuadro siguiente.
    this.hitLean.update(dt);
    if (!this._impactHeavy) this.hitLean.apply(this.character.group);
    this._basket?.update(dt);
  }

  /** Se llama con la biela y la dirección del cuadro que se va a dibujar. */
  updateBicyclePose() {
    if (this.ridingBike && !this.ragdoll.active) {
      this._basket?.interrupt();
      this.character.fitBicycle?.(this.ridingBike);
    }
  }

  updateCartPose(cart) {
    if (!(cart?.gripWeight > .002) || !this.isGrounded || this.ridingBike || this.ragdoll.active || this.isStunned || this.isSwimming) return;
    if (this.action || this.sorting || this._holdingCigarette || (this.basuco && !this.basuco.stowed)) return;
    this.character.fitCart?.(cart);
  }

  dispose() {
    this._basket?.interrupt();
    this._basket?.prop?.removeFromParent();
    this.melee.cancel();
    this.ragdoll.clear();
    this._smoke?.dispose();
    this._realistic?.dispose?.();
    this._realisticPromise?.then(character => character.dispose?.()).catch(() => {});
    if (this.procedural.dispose) this.procedural.dispose();
    else this.procedural.group.traverse((o) => {
      o.geometry?.dispose?.();
      o.material?.dispose?.();
    });
    this.scene.remove(this.root);
  }
}
