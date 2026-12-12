import { pedestrianContact } from '../systems/pedestrianContact.js';
import { smoothstep } from './jumpMotion.js';
import { criticalSpring, snapSpring, spring } from './springs.js';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** En tierra, el peso y el piso mojado afectan tanto el impulso como el freno. */
export function groundStride(v, delta, x, z, dt, moving, wet = 0, load = 0) {
  const grip = 1 - .16 * clamp(wet, 0, 1) - .11 * clamp(load, 0, 1);
  return advanceStride(v, delta, x, z, dt, (moving ? 17 : 21) * grip, (moving ? 37 : 46) * grip);
}

/**
 * Un impulso limitado al despegar el pie y una cola exponencial para llegar sin golpe al ritmo del
 * paso. Integra el desplazamiento y la velocidad por separado, incluso si el cambio de tramo cae
 * dentro del cuadro. Usar v(final) · dt adelantaba el arranque y recortaba la frenada a pocos FPS.
 */
export function advanceStride(v, delta, x, z, dt, rate, acceleration) {
  const dx = x - v.x, dz = z - v.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 1e-8) {
    v.set(x, 0, z);
    return delta.copy(v).multiplyScalar(dt);
  }
  const push = clamp(distance / acceleration - 1 / rate, 0, dt);
  const dv = acceleration * push;
  const fraction = -Math.expm1(-rate * (dt - push));
  const tail = (distance - dv) * fraction;
  const progress = (dv + tail) / distance;
  const lag = (push * (distance - .5 * dv) + tail / rate) / distance;
  v.set(v.x + dx * progress, 0, v.z + dz * progress);
  delta.set(x * dt - dx * lag, 0, z * dt - dz * lag);
  if (!x && !z && v.lengthSq() < .0005) {
    // El resto de la cola cabe en un milímetro. Cerrarla ahora da la misma parada a cualquier FPS.
    delta.addScaledVector(v, 1 / rate);
    v.set(0, 0, 0);
  }
  return delta;
}

/**
 * El barrido de la cápsula ya deslizó los pies sobre el obstáculo. La parte que se perdió señala
 * la normal: quitar solo esa velocidad evita acumular inercia contra una pared y conserva el roce.
 * Se devuelve la rapidez perdida al llegar, no el impulso que sigue pidiendo la tecla contra el muro.
 */
export function stopAtContact(v, delta, before, after, vx, vz, contact) {
  const x = delta.x - (after.x - before.x), z = delta.z - (after.z - before.z);
  const lengthSq = x * x + z * z;
  if (lengthSq < 1e-12 || x * delta.x + z * delta.z < 1e-12) return 0;
  const lost = Math.max(0, x * v.x + z * v.z) / lengthSq;
  v.x -= x * lost;
  v.z -= z * lost;
  const length = Math.sqrt(lengthSq);
  contact.x = x / length;
  contact.z = z / length;
  return Math.max(0, contact.x * vx + contact.z * vz);
}

/** Respuesta aditiva exclusiva del jugador. La leen ambos cuerpos en ActionPose. */
export class OnFootMotion {
  constructor() {
    this._step = spring();
    this._turn = spring();
    this.contact = { x: 0, z: 0, nx: 0, nz: 0, person: false, resident: null };
    this._near = [];
    this._probe = {};
    this.reset();
  }

  reset(keepEffort = false) {
    this.drive = this.brake = this.bank = this.slope = this.step = 0;
    this.bump = this.brace = this.side = this.shoulder = 0;
    this.splash = null;
    this._person = false;
    this.contact.resident = null;
    this.contact.person = false;
    if (!keepEffort) this.exertion = this.breath = this._phase = 0;
    this._bumpTime = Infinity;
    this._near.length = 0;
    this.wallX = this.wallZ = this.wallPlane = 0;
    snapSpring(this._turn);
    snapSpring(this._step);
  }

  // Los brazos de la carrera alcanzan la fachada antes que el círculo de los pies. Se mira
  // solo la franja al frente de las manos y solo los sólidos altos del índice local.
  _approach(player) {
    const { position: p, velocity: v, radius, _lastCollisions: space } = player;
    if (!(player.speed > 2.2) || !space?.queryStatic) return 0;
    const dx = v.x * .11, dz = v.z * .11, r = radius + .67;
    const nearby = space.queryStatic(p.x - r, p.z - r, p.x + r, p.z + r, this._near);
    const hit = this._probe;
    let time = 1;
    for (const entry of nearby) {
      if (!entry.box || entry.box.max.y < p.y + .85 || entry.box.min.y > p.y + 1.6) continue;
      if (!pedestrianContact(p, dx, dz, radius, entry, hit) || hit.time >= time) continue;
      if (hit.nx * v.x + hit.nz * v.z > -2.1) continue;
      time = hit.time;
      this.wallX = -hit.nx;
      this.wallZ = -hit.nz;
      this.wallPlane = this.wallX * (p.x + dx * time) + this.wallZ * (p.z + dz * time) + radius;
      this.side = this.wallX * dz - this.wallZ * dx < -.01 ? -1 : 1;
    }
    // La pose expuesta en movement no debe retener los objetos del distrito.
    this._near.length = 0;
    return .58 * (1 - smoothstep(0, 1, time)) * smoothstep(2.1, 5, player.speed);
  }

  update(dt, player, previousSpeed, impact, stepHeight) {
    const { movement, speed, velocity, stats, load } = player;
    const tired = clamp(1 - (stats?.energia ?? 100) / 50, 0, 1);
    const pace = smoothstep(2.6, 5.8, speed);
    // El aliento sigue unos segundos cuando para. La mochila y el cansancio se notan antes.
    const effort = clamp(pace + .23 * load * smoothstep(.8, 3, speed) + .48 * tired, 0, 1);
    this.exertion += (effort - this.exertion) * -Math.expm1(-(effort > this.exertion ? .65 : .36) * dt);
    this._phase = (this._phase + dt * (2.4 + 2.6 * this.exertion)) % (2 * Math.PI);
    this.breath = this.exertion * Math.sin(this._phase);

    const change = (Math.hypot(velocity.x, velocity.z) - previousSpeed) / Math.max(dt, 1e-6);
    this.drive += (clamp(change / 30, 0, 1) - this.drive) * -Math.expm1(-15 * dt);
    this.brake += (clamp(-change / 33, 0, 1) - this.brake) * -Math.expm1(-16 * dt);
    this.slope += (clamp(movement.groundSlope, -.45, .45) - this.slope) * -Math.expm1(-10 * dt);
    const turn = clamp(movement.turnRate / 10, -1, 1) * smoothstep(.2, 4, Math.max(speed, previousSpeed));
    this.bank = criticalSpring(this._turn, turn, 26, dt);

    // El apoyo físico cambia de inmediato. Las rodillas reciben la diferencia y se estiran después.
    if (stepHeight) this._step.x = clamp(this._step.x - stepHeight, -.18, .18);
    this.step = criticalSpring(this._step, 0, 32, dt);
    if (Math.abs(this.step) < .0005) this.step = snapSpring(this._step);

    // Contra una persona se recoge el hombro. Una fachada firme sí permite
    // adelantar los brazos y apoyarse. Cuenta la velocidad normal perdida.
    const person = this.contact.person;
    if (impact > (person ? 1 : 2.1) && this._bumpTime > .34) {
      this._bumpTime = 0;
      this._person = person;
      this._prepared = this.brace;
      this._strength = person ? .13 + .87 * smoothstep(1, 5.6, impact) : smoothstep(2.1, 5.8, impact);
      // El plano de contacto queda fijo en el mundo mientras recupera el equilibrio.
      this.wallX = this.contact.x;
      this.wallZ = this.contact.z;
      this.wallPlane = this.wallX * player.position.x + this.wallZ * player.position.z + player.radius;
      const yaw = player.root.rotation.y, flank = this.wallX * Math.cos(yaw) - this.wallZ * Math.sin(yaw);
      this.side = flank < -.05 ? -1 : 1;
    }
    this._bumpTime += dt;
    const t = this._bumpTime;
    const release = 1 - smoothstep(.14, .46, t);
    this.bump = t >= .46 ? 0 : this._strength * smoothstep(0, .085, t) * release;
    this.shoulder = this._person ? this.bump : 0;
    // Continúa el gesto desde donde lo dejó la anticipación, aunque el choque corte la velocidad.
    const hands = t >= .46 ? this._approach(player)
      : (this._prepared + (this._strength - this._prepared) * smoothstep(0, .14, t)) * release;
    this.brace = this._person && t < .46 ? 0 : Math.max(hands, this.brace - 6 * dt);
    if (this.splash) {
      this.splash.time += dt;
      if (this.splash.time >= 1 - 1e-8 || this.bump || this.brace) this.splash = null;
    }
    return this;
  }
}

/**
 * En una grada, la cadera empieza a bajar antes de cruzar el borde y termina de subir una vez
 * pasado. Buscar la arista de la huella de piedra más cercana sirve también al caminar de lado,
 * al volverse y al parar con los dos pies en alturas distintas. Solo se consulta en las escaleras.
 */
export function stepAdjustment(sample, x, z, height, direction) {
  const reach = direction > 0 ? .12 : .46;
  let bend = 0;
  for (let i = 0; i < 4; i++) {
    const dx = i === 0 ? 1 : i === 1 ? -1 : 0, dz = i === 2 ? 1 : i === 3 ? -1 : 0;
    const gap = direction * (sample(x + dx * reach, z + dz * reach) - height);
    if (!(gap > .04)) continue;
    let a = 0, b = reach;
    for (let j = 0; j < 7; j++) {
      const mid = (a + b) * .5;
      if (direction * (sample(x + dx * mid, z + dz * mid) - height) > .04) b = mid;
      else a = mid;
    }
    bend = Math.max(bend, Math.min(.18, gap) * (1 - smoothstep(0, reach, a)));
  }
  return bend;
}
