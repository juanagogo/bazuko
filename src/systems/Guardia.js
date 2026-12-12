// La guardia de puños solo cuenta si se pidió. La pose del combo entre dos golpes no da protección.
const MIN_ENERGY = 6;
const RAISE = .055, PERFECT = .235, REARM = .32;
const ABSORB = .055, RELEASE = .21;

function libre(p) {
  return p.equippedWeapon === 'punos' && !p.action && !p.attack && !p.isStunned &&
    p.isGrounded && !p.isSwimming && !p.atWheel && !p.ridingBike && !p.hasCart && !p.sorting &&
    !p.game?.carjack?.transition && !p.game?._arrestPending && !p.game?._deathPending &&
    !p.smoking && (!p.basuco || p.basuco.stowed) && p.stats?.salud > 0 && p.stats.energia >= MIN_ENERGY;
}

export class Guardia {
  constructor() { this.reset(); }

  // Si otro gesto toma el cuerpo, su primer paso ya no debe ir hacia atrás.
  // Bajar los brazos no renueva la ventana de bloqueo de una U sostenida.
  bajar(movement) {
    this.active = false;
    this.raised = 0;
    this.impact = null;
    if (movement) {
      movement.guardBacking = false;
      movement.guardWeight = movement.guardSide = 0;
      movement.guardImpact = movement.guardHitSide = 0;
    }
  }

  reset(movement) {
    this.bajar(movement);
    this.held = this.rearm = 0;
  }

  update(dt, player) {
    const down = !!player.input?.isDown?.('KeyU');
    this.rearm = Math.max(0, this.rearm - dt);
    this.held = down ? this.held + dt : 0;
    this.active = down && libre(player);
    this.raised = this.active ? this.raised + dt : 0;
  }

  // La pisada depende del tramo recorrido. Empujar contra una pared no mueve los pies.
  apoyos(dt, player, before) {
    const m = player.movement, yaw = player.root.rotation.y;
    const w = m.guardWeight || 0;
    // El agua y el apoyo se resuelven después de leer el teclado.
    if ((this.active || w) && !libre(player)) return this.bajar(m);
    m.guardWeight = this.active ? Math.min(1, w + dt * 9) : Math.max(0, w - dt * 7);
    m.guardBacking = false;
    // La base cede después de que toque el puño. La curva usa tiempo de juego, incluida la pausa.
    const hit = this.impact;
    if (hit && m.guardWeight && (hit.t += dt) < RELEASE) {
      const k = hit.t < ABSORB ? hit.t / ABSORB : (RELEASE - hit.t) / (RELEASE - ABSORB);
      m.guardImpact = hit.weight * k * k * (3 - 2 * k);
      m.guardHitSide = hit.side;
    } else {
      this.impact = null;
      m.guardImpact = m.guardHitSide = 0;
    }
    if (!m.guardWeight) { m.guardSide = 0; return; }
    const x = player.position.x - before.x, z = player.position.z - before.z;
    const avance = x * Math.sin(yaw) + z * Math.cos(yaw), viaje = Math.hypot(x, z);
    const andando = this.active && viaje > .15 * dt && viaje > 0;
    m.guardBacking = andando && avance < -.18 * viaje;
    const lado = andando ? (x * Math.cos(yaw) - z * Math.sin(yaw)) / viaje : 0;
    const anterior = m.guardSide || 0;
    m.guardSide = anterior + ((m.guardBacking ? -lado : lado) - anterior) * -Math.expm1(-20 * dt);
  }

  cubre(player, from) {
    if (!this.active || this.raised < RAISE || !player.input?.isDown?.('KeyU') || !libre(player)) return false;
    const dx = from.x - player.position.x, dz = from.z - player.position.z;
    const length = Math.hypot(dx, dz), yaw = player.root.rotation.y;
    return length > .001 && dx * Math.sin(yaw) + dz * Math.cos(yaw) >= .5 * length;
  }

  /** Ya se verificó el contacto. Solo cambia la respuesta a un puño de frente. */
  intercept(player, from, damage) {
    if (!(damage > 0) || !this.cubre(player, from)) return null;
    const dx = from.x - player.position.x, dz = from.z - player.position.z;
    const perfect = this.held <= PERFECT && this.rearm <= 0;
    player.stats.energia -= perfect ? 4 : MIN_ENERGY;
    if (player.stats.energia < MIN_ENERGY) this.bajar(player.movement);
    else {
      const yaw = player.root.rotation.y;
      this.impact = { t: 0, weight: perfect ? .45 : 1, side: (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.hypot(dx, dz) };
    }
    this.rearm = REARM;
    if (perfect) player.melee.cooldownRemaining = 0;
    // El tronco acusa el contacto sin activar la caída.
    player.hitLean.kick({ x: -dx, z: -dz }, player.root.rotation.y, perfect ? .23 : .48);
    return { perfect, damage: perfect ? 0 : Math.ceil(.3 * damage) };
  }
}
