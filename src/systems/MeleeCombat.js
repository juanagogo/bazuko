import { hasClearCombatLine } from './CombatGeometry.js';
import { apuntarPuno } from '../character/contactoPuno.js';
import { enRecorrido, prepararPuno, resolverPuno } from './TrayectoriaPuno.js';
import { WEAPONS, DEFAULT_WEAPON, COMBO_WINDOW, CHAIN_AT, comboStep } from '../data/weapons.js';

export const MELEE_ATTACK = Object.freeze({
  windup: WEAPONS.punos.windup, impact: WEAPONS.punos.windup,
  duration: WEAPONS.punos.windup + WEAPONS.punos.active + WEAPONS.punos.recovery,
  cooldown: .78, range: WEAPONS.punos.range, maxHeightDifference: .85, minFacingDot: WEAPONS.punos.arc
});
export const ATTACK_ENERGY = 4; // coste de la acción básica con la mano vacía
// Al restar posiciones de la ciudad, 97.84 - 96.24 da 1.6000000000000085.
export const PUNCH_RANGE_EPSILON = 1e-9;
const WEAPON_ENERGY = 8;
let nextAttackId = 1;

const validPosition = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

/** Una sola máquina de estados controla energía, combos y contacto. Player acredita el resultado. */
export class MeleeCombat {
  constructor() {
    this.attack = null;
    this.elapsed = 0;
    this.duration = MELEE_ATTACK.duration;
    this.cooldownRemaining = 0;
    this.comboStep = 0;
    this.comboTimer = 0;
    this.queued = false;
    this._attacker = null;
    this._comboWeapon = null;
    this._pausa = null;
    this._redondeoPausa = 0;
  }

  get active() { return !!this.attack; }
  get enPaso() {
    const a = this.attack;
    return a?.weapon === 'punos' && (a.phase === 'windup' ? !!a.enlazado : !!a.conecto && this.queued);
  }
  get enPausaDeImpacto() { return !!this._pausa; }
  get progress() { return Math.min(1, this.elapsed / this.duration); }
  get phase() { return this.attack?.phase ?? 'idle'; }
  get pausaImpacto() { return this._pausa?.restante ?? 0; }

  _canAttack(attacker) {
    return validPosition(attacker?.position) && Number.isFinite(attacker?.root?.rotation?.y)
      && !attacker.isStunned && !attacker.isSwimming && attacker.isGrounded !== false
      && !attacker.ridingBike && !attacker.atWheel && !attacker.game?.carjack?.transition
      && !attacker.hasCart && !attacker.sorting && !(attacker.stats?.salud <= 0)
      && !attacker.game?._arrestPending && !attacker.game?._deathPending;
  }

  _spendEnergy(attacker, weapon) {
    if (typeof attacker.stats?.energia !== 'number') return true;
    const cost = weapon === DEFAULT_WEAPON ? ATTACK_ENERGY : WEAPON_ENERGY;
    if (attacker.stats.energia < cost) {
      if (typeof window !== 'undefined' && window.dispatchEvent) window.dispatchEvent(new CustomEvent('toast', {
        detail: { text: 'No doy más para pelear. Tengo que descansar.', type: 'warn' }
      }));
      return false;
    }
    attacker.stats.energia -= cost;
    return true;
  }

  start(attacker) {
    const weapon = WEAPONS[attacker?.equippedWeapon] ?? WEAPONS[DEFAULT_WEAPON];
    const continuation = this._attacker === attacker && this.comboTimer > 0 && this.comboStep > 0 && this._comboWeapon === weapon.id;
    if (this.active || !this._canAttack(attacker) || (!continuation && this.cooldownRemaining > 1e-8)) return false;
    if (!this._spendEnergy(attacker, weapon.id)) return false;
    if (!continuation) this._redondeoPausa = 0;
    this._begin(attacker, weapon, continuation ? this.comboStep : 0);
    return true;
  }

  queue(attacker) {
    const a = this.attack;
    if (!a || attacker !== this._attacker || !this._canAttack(attacker) || this.queued
      || a.step + 1 >= WEAPONS[a.weapon].combo) return false;
    if (!this._spendEnergy(attacker, a.weapon)) return false;
    this.queued = true;
    return true;
  }

  _begin(attacker, weapon, step) {
    const timing = comboStep(weapon, step);
    const enlazado = step > 0 && !!this.attack?.conecto;
    this.attack = { id: nextAttackId++, weapon: weapon.id, step, phase: 'windup', t: 0, progress: 0, timing, enlazado };
    this.elapsed = 0;
    this.duration = timing.windup + timing.active + timing.recovery;
    this.cooldownRemaining = Math.max(MELEE_ATTACK.cooldown, this.duration);
    this._attacker = attacker;
    this._comboWeapon = weapon.id;
    this.comboTimer = 0;
    this.queued = false;
    attacker.audio?.playWhoosh?.();
  }

  terminarPausaImpacto() {
    this._redondeoPausa = 0;
    if (!this._pausa) return;
    this._pausa.restante = 0;
    this._pausa.detenida = false;
    this._pausa = null;
  }

  descontarPausa(dt, atacante) {
    const pausa = this._pausa;
    if (!pausa?.restante || !(dt > 0)) return dt;
    if (atacante !== this._attacker || !this._canAttack(atacante)) { this.cancel(); return dt; }
    if (dt >= this.duration) { this.terminarPausaImpacto(); return dt; }
    pausa.detenida = true;
    pausa.restante -= dt;
    if (pausa.restante <= 1e-10) {
      this._redondeoPausa = Math.max(0, -pausa.restante);
      pausa.restante = 0;
    }
    return 0;
  }

  pasoDelCuerpo(dt, atacante) {
    if (!this._pausa || !(dt > 0)) return dt;
    if (this.pausaImpacto > 0) return this.descontarPausa(dt, atacante);
    this._pausa.detenida = false;
    this._pausa = null;
    return dt;
  }

  cancel() {
    this.terminarPausaImpacto();
    this.attack = null;
    this.queued = false;
    this.comboStep = this.comboTimer = 0;
    this._attacker = null;
    // Cambiar arma, caer o nadar no elimina la recuperación pendiente.
  }

  _clearLine(attacker, target) {
    return hasClearCombatLine({ from: attacker.position, to: target.position,
      collisions: attacker._lastCollisions ?? target.collisions, physicalContact: true });
  }

  _targets(attacker, npcs, attack, anticipacion = 0) {
    const weapon = WEAPONS[attack.weapon];
    const forwardX = Math.sin(attacker.root.rotation.y), forwardZ = Math.cos(attacker.root.rotation.y);
    // Solo para preparar el gesto entre puños se cuenta el avance que le queda al paso.
    // Al conectar se vuelven a comprobar el alcance real, la dirección y los obstáculos.
    const v = attacker.velocity;
    const avance = anticipacion && v ? Math.max(0, v.x * forwardX + v.z * forwardZ) * anticipacion : 0;
    const range = attack.timing.range + (attack.weapon === 'punos' ? PUNCH_RANGE_EPSILON + avance : 0);
    let closest = null, closestDistance = Infinity;
    let borde = null;
    const targets = [], seen = weapon.hitAll ? new Set() : null;
    for (const npc of npcs ?? []) {
      if (!npc || seen?.has(npc) || npc._disposed || npc.isDead || npc.canReceiveMeleeHit === false
        || npc.isKnockedOut || npc.isSwimming || !validPosition(npc.position)
        || (typeof npc.takeHit !== 'function' && typeof npc.takePunch !== 'function')) continue;
      seen?.add(npc);
      if (Math.abs(npc.position.y - attacker.position.y) > MELEE_ATTACK.maxHeightDifference) continue;
      const dx = npc.position.x - attacker.position.x, dz = npc.position.z - attacker.position.z;
      if (Math.abs(dx) > range || Math.abs(dz) > range) continue;
      const distance = Math.hypot(dx, dz);
      if (distance > range) continue;
      if (attack.weapon === 'punos' && !enRecorrido(attack, dx, dz)) continue;
      const facing = distance > 1e-6 ? (dx * forwardX + dz * forwardZ) / distance : 1;
      if (facing < weapon.arc) continue;
      if (!this._clearLine(attacker, npc)) {
        // Si el borde ya lo tapaba al iniciar el gesto, solo interesa la pendiente
        // justo enfrente. No se elige a ese peatón ni se apunta hacia él.
        if (attack.weapon === 'punos' && facing >= .97 && Math.abs(dx * forwardZ - dz * forwardX) < .17 &&
          (!borde || distance < borde.distance)) {
          const pendiente = (npc.position.y - attacker.position.y) / Math.max(.4, distance);
          borde = { distance, pendiente: Math.max(-.7, Math.min(.7, pendiente)), collisions: npc.collisions };
        }
        continue;
      }
      if (weapon.hitAll) targets.push(npc);
      else if (distance < closestDistance) { closest = npc; closestDistance = distance; }
    }
    if (closest) targets.push(closest);
    if (attack.weapon === 'punos') attack.pendiente = closest ? 0 : borde?.pendiente ?? 0;
    return { targets, collisions: attacker._lastCollisions ?? borde?.collisions };
  }

  _impact(attacker, npcs, attack) {
    const hits = [];
    const { targets, collisions } = this._targets(attacker, npcs, attack);
    for (const target of targets) {
      const previousHealth = Number.isFinite(target.health) ? target.health : null;
      const wasAggressor = target.isAggressor === true;
      const position = { x: target.position.x, y: target.position.y, z: target.position.z };
      const dx = target.position.x - attacker.position.x, dz = target.position.z - attacker.position.z;
      const distance = Math.hypot(dx, dz);
      const dir = distance > 1e-6 ? { x: dx / distance, z: dz / distance }
        : { x: Math.sin(attacker.root.rotation.y), z: Math.cos(attacker.root.rotation.y) };
      const reward = typeof target.takeHit === 'function'
        ? target.takeHit({ attackId: attack.id, id: attack.id, attacker, weapon: attack.weapon,
          damage: attack.timing.damage, knockback: attack.timing.knockback, dir })
        : target.takePunch(attacker);
      if (reward === false || !Number.isFinite(reward) || reward < 0) continue;
      const health = Number.isFinite(target.health) ? target.health : null;
      hits.push({ attacker, target, reward, previousHealth, health, wasAggressor, position, attackId: attack.id, weapon: attack.weapon,
        damage: previousHealth === null || health === null ? attack.timing.damage : previousHealth - health });
    }
    if (attack.weapon === 'punos') {
      const target = hits[0]?.target;
      if (target) apuntarPuno(attack, attacker.position, target);
      resolverPuno(attack, attacker, target, target ? 'golpe' : 'fuera', collisions);
    }
    if (!hits.length) return null;
    attack.conecto = true;
    // El último cuadro detenido puede cubrir parte o toda la siguiente pausa del combo.
    const restante = attack.timing.pausaImpacto - this._redondeoPausa;
    this._redondeoPausa = Math.max(0, -restante);
    if (attack.timing.pausaImpacto > 0 || attack.weapon === 'punos') {
      // En este mismo cuadro la víctima aún no se ha actualizado. Al pausar un puño espera al nudillo
      // antes de iniciar el empujón, incluso si la pausa dura cero. El reloj se descuenta a partir del siguiente.
      this._pausa = { restante: restante > 1e-10 ? restante : 0, detenida: false, contacto: attack.weapon === 'punos' };
    }
    for (const hit of hits) {
      if (this._pausa) hit.target.pausarImpacto?.(this._pausa);
      attacker.polvoGolpes?.emitir(attacker, hit.target, hit);
    }
    attacker.audio?.playPunchHit?.(attack.weapon, attack.timing.finisher);
    return { target: hits[0].target, reward: hits.reduce((sum, hit) => sum + hit.reward, 0), hits };
  }

  /** Un resultado por golpe, incluso con varios objetivos; dt=0 pausa también las ventanas. */
  update(dt, attacker, npcs = []) {
    if (!Number.isFinite(dt) || dt <= 0 || (this._pausa && this.pasoDelCuerpo(dt, attacker) === 0)) return null;
    this.cooldownRemaining = Math.max(0, this.cooldownRemaining - dt);
    const a = this.attack;
    if (!a) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (!this.comboTimer) this.comboStep = 0;
      return null;
    }
    if (attacker !== this._attacker || !this._canAttack(attacker)) { this.cancel(); return null; }
    this.elapsed = Math.min(this.duration, this.elapsed + dt);
    a.t += dt;
    let contact = null;
    for (;;) {
      const timing = a.timing;
      if (a.phase === 'windup') {
        if (a.t + 1e-8 < timing.windup) {
          a.progress = a.t / timing.windup;
          if (a.weapon === 'punos' && a.progress >= .08) {
            const anticipacion = a.enlazado ? timing.windup - a.t : 0;
            const { targets, collisions } = this._targets(attacker, npcs, a, anticipacion);
            prepararPuno(a, attacker, targets[0], collisions);
          }
          break;
        }
        a.t = Math.max(0, a.t - timing.windup);
        a.phase = 'active';
        contact = this._impact(attacker, npcs, a);
      } else if (a.phase === 'active') {
        if (a.t + 1e-8 < timing.active) { a.progress = a.t / timing.active; break; }
        a.t = Math.max(0, a.t - timing.active);
        a.phase = 'recovery';
      } else {
        if (this.queued && a.t + 1e-8 >= timing.recovery * CHAIN_AT) {
          // La siguiente anticipación empieza visible en cero, sin impacto adicional en este cuadro.
          this._begin(attacker, WEAPONS[a.weapon], a.step + 1);
          break;
        }
        if (a.t + 1e-8 < timing.recovery) { a.progress = a.t / timing.recovery; break; }
        this.attack = null;
        this.elapsed = this.duration;
        this.comboStep = a.step + 1 < WEAPONS[a.weapon].combo ? a.step + 1 : 0;
        this.comboTimer = this.comboStep ? COMBO_WINDOW : 0;
        if (this._pausa) this.terminarPausaImpacto();
        break;
      }
    }
    return contact;
  }
}
