import { JUMP, jumpGravity, stepVertical, timeToGround } from '../character/jumpMotion.js';

/** Metros del mundo: position.y representa los pies de un personaje de 1,8 m. */
export const WATER_MOVEMENT = Object.freeze({
  bodyHeight: 1.8, floatDepth: 1.05, swimEnterDepth: 1.25, swimExitDepth: 1.10,
  swimContactDepth: .85, walkContactDepth: .015, swimSpeed: 1.65, fastSwimSpeed: 2.6,
  sprintEnergyPerSecond: .9, sprintEnergyReserve: 8,
  buoyancyFrequency: 5.5, maxEntryFallSpeed: 3, maxRiseSpeed: 2.5
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;

/**
 * Movimiento vertical del agua, independiente de THREE, DOM y necesidades.
 * Integración: después de resolver XZ y consultar el suelo, ANTES de gravedad.
 * Si handlesVertical es true, aplicar feetY/verticalVelocity/grounded y omitir
 * la gravedad normal. En otro caso, conservar salto y apoyo habituales.
 * El objeto frame se reutiliza; entered/exited son eventos de un solo update.
 */
export class WaterMovement {
  constructor() {
    this.frame = {};
    this._air = { y: 0, vy: 0 };
    this.reset();
  }

  reset() {
    this.state = 'dry';
    this.depth = 0;
    this.swimBlend = 0;
    Object.assign(this.frame, {
      state: 'dry', inWater: false, swimming: false, wading: false,
      entered: false, exited: false, startedSwimming: false, stoppedSwimming: false,
      entryIntensity: 0, intensity: 0, immersion: 0, swimBlend: 0, depth: 0,
      surfaceY: null, bottomY: null, handlesVertical: false, feetY: 0,
      verticalVelocity: 0, grounded: true, energyDrain: 0, acceleration: null
    });
    return this.frame;
  }

  get swimming() { return this.state === 'swimming'; }
  get inWater() { return this.state !== 'dry'; }

  getSpeed({ walkSpeed = 3, runSpeed = 6, moving = true, running = false, energy = 100 } = {}) {
    if (!moving) return 0;
    if (this.swimming) {
      // La fatiga quita el sprint, nunca la posibilidad de alcanzar la orilla.
      return running && energy > WATER_MOVEMENT.sprintEnergyReserve
        ? WATER_MOVEMENT.fastSwimSpeed : WATER_MOVEMENT.swimSpeed;
    }
    const speed = running ? runSpeed : walkSpeed;
    if (!this.inWater) return speed;
    return Math.max(Math.min(speed, 1.4), speed * (1 - .45 * clamp(this.depth / WATER_MOVEMENT.swimEnterDepth, 0, 1)));
  }

  update(dt, {
    water = null, feetY = 0, verticalVelocity = 0, grounded = false,
    groundY = feetY, surfaceLayer = 'ground', moving = false, running = false,
    energy = 100, speed = 0, floaty = false, airborneSeconds = dt
  } = {}) {
    dt = clamp(finite(dt, 0), 0, .1);
    feetY = finite(feetY, 0);
    verticalVelocity = finite(verticalVelocity, 0);
    const previous = this.state;
    const validWater = water != null && Number.isFinite(water.surfaceY) && Number.isFinite(water.bottomY) &&
      Number.isFinite(water.depth) && water.depth > WATER_MOVEMENT.walkContactDepth && water.bottomY < water.surfaceY;
    const surfaceY = validWater ? water.surfaceY : null;
    const depth = validWater ? Math.min(water.depth, water.surfaceY - water.bottomY) : 0;
    const bottomY = validWater ? water.bottomY : null;
    const supportedAbove = validWater && surfaceLayer !== 'ground' &&
      groundY > surfaceY + .1 && feetY >= groundY - .2;
    const flying = validWater && !supportedAbove && !grounded && previous !== 'swimming' && dt > 0;
    const flightTime = clamp(airborneSeconds, 0, dt);
    // El chapuzón y la flotación comienzan a distintas profundidades del mismo arco de caída.
    let endY = grounded ? groundY : feetY;
    let highY = feetY, highTime = 0, highSpeed = verticalVelocity;
    if (flying) {
      endY = stepVertical(this._air, feetY, verticalVelocity, flightTime, floaty).y;
      // En un solo cuadro lento el pie puede salir del agua, pasar el ápice y volver a entrar.
      if (verticalVelocity > 0 && this._air.vy <= 0) {
        const band = Math.min(verticalVelocity, JUMP.apexBand);
        highTime = (verticalVelocity - band) / JUMP.riseGravity + band / jumpGravity(band, floaty);
        highY = stepVertical(this._air, feetY, verticalVelocity, highTime, floaty).y;
        highSpeed = 0;
      }
    }
    const entryY = surfaceY - WATER_MOVEMENT.walkContactDepth;
    const contact = validWater && !supportedAbove && endY <= entryY;
    const enoughDepth = depth >= (previous === 'swimming' ? WATER_MOVEMENT.swimExitDepth : WATER_MOVEMENT.swimEnterDepth);
    const contactY = surfaceY - WATER_MOVEMENT.swimContactDepth;
    const swimming = contact && enoughDepth && (previous === 'swimming' || endY <= contactY);
    const reentry = previous === 'wading' && contact && highTime > 0 && highY > entryY;
    const entered = contact && (previous === 'dry' || reentry);
    let entryVelocity = verticalVelocity;
    if (entered && flying && highY > entryY) {
      const atSurface = timeToGround(highY - entryY, highSpeed, floaty);
      entryVelocity = stepVertical(this._air, highY, highSpeed, atSurface, floaty).vy;
    }
    this.state = swimming ? 'swimming' : contact ? 'wading' : 'dry';
    this.depth = this.inWater ? depth : 0;
    let resultY = feetY, resultVelocity = verticalVelocity;

    if (swimming) {
      let waterTime = dt;
      if (flying && highY > contactY) {
        const untilContact = timeToGround(highY - contactY, highSpeed, floaty);
        resultY = contactY;
        resultVelocity = stepVertical(this._air, highY, highSpeed, untilContact, floaty).vy;
        waterTime = Math.max(0, flightTime - highTime - untilContact);
      }
      resultVelocity = clamp(resultVelocity, -WATER_MOVEMENT.maxEntryFallSpeed, WATER_MOVEMENT.maxRiseSpeed);
      const target = Math.max(bottomY, surfaceY - WATER_MOVEMENT.floatDepth);
      const omega = WATER_MOVEMENT.buoyancyFrequency;
      // Solución analítica del resorte críticamente amortiguado: estable para
      // cualquier dt admitido y sin oscilaciones que sumerjan la cabeza al parar.
      const offset = resultY - target;
      const c = resultVelocity + omega * offset;
      const decay = Math.exp(-omega * waterTime);
      const nextY = target + (offset + c * waterTime) * decay;
      resultY += clamp(nextY - resultY, -WATER_MOVEMENT.maxEntryFallSpeed * waterTime, WATER_MOVEMENT.maxRiseSpeed * waterTime);
      resultVelocity = clamp((resultVelocity - omega * c * waterTime) * decay,
        -WATER_MOVEMENT.maxEntryFallSpeed, WATER_MOVEMENT.maxRiseSpeed);
      if (resultY < bottomY) { resultY = bottomY; resultVelocity = Math.max(0, resultVelocity); }
    }

    const inWater = this.inWater;
    const fast = swimming && moving && running && energy > WATER_MOVEMENT.sprintEnergyReserve;
    this.swimBlend += ((swimming ? 1 : 0) - this.swimBlend) * (1 - Math.exp(-8 * dt));
    Object.assign(this.frame, {
      state: this.state, inWater, swimming, wading: this.state === 'wading',
      entered, exited: reentry || (previous !== 'dry' && !inWater),
      startedSwimming: swimming && previous !== 'swimming', stoppedSwimming: !swimming && previous === 'swimming',
      entryIntensity: entered ? clamp(Math.abs(entryVelocity) / 9 + .15, .15, 1) : 0,
      intensity: inWater ? clamp(Math.abs(finite(speed, 0)) / WATER_MOVEMENT.fastSwimSpeed, 0, 1) : 0,
      immersion: inWater ? clamp((surfaceY - (swimming ? resultY : Math.max(bottomY, endY))) / WATER_MOVEMENT.bodyHeight, 0, 1) : 0,
      swimBlend: this.swimBlend, depth: this.depth, surfaceY: inWater ? surfaceY : null, bottomY: inWater ? bottomY : null,
      handlesVertical: swimming, feetY: resultY, verticalVelocity: resultVelocity,
      grounded: swimming ? false : grounded,
      energyDrain: fast ? Math.min(WATER_MOVEMENT.sprintEnergyPerSecond * dt, energy - WATER_MOVEMENT.sprintEnergyReserve) : 0,
      acceleration: swimming ? (moving ? 5 : 4) : null
    });
    return this.frame;
  }
}
