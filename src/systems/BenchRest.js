// El punto de apoyo de la persona y las dos mitades útiles siguen el giro de
// la banca. Solo el movimiento de sentarse puede pasar el canto del asiento.
import { MathUtils, Vector3 } from 'three';
import { BENCH_EXIT, benchPush } from '../character/stances.js';
import { greetFromBench } from '../entities/npc/encounter.js';
import { PLAYER_RADIUS } from '../utils/constants.js';
import { pedestrianContact } from './pedestrianContact.js';

const FRONT = .10, SIDE = .385, READY = .74;
const TURN = .34, STEP = .24, DOWN = .86, UP = .72;
const { smoothstep, lerp } = MathUtils;
const arc = a => Math.atan2(Math.sin(a), Math.cos(a));
function blocks(p, a, dx, dz, lengthSq) {
  const x = p.x - a.x, z = p.z - a.z;
  if (Math.abs(x) > 3 || Math.abs(z) > 3 || Math.abs(p.y - a.y) > 1.15) return false;
  const t = lengthSq ? MathUtils.clamp((dx * x + dz * z) / lengthSq, 0, 1) : 0;
  return (x - t * dx) ** 2 + (z - t * dz) ** 2 < .67 ** 2;
}

const chair = (spot, side) => {
  const yaw = spot.rot, fx = Math.sin(yaw), fz = Math.cos(yaw);
  const x = spot.x + fx * FRONT + fz * side * SIDE;
  const z = spot.z + fz * FRONT - fx * side * SIDE;
  const y = spot.y;
  return { x, y, z, fx, fz, yaw, side, spot,
    foot: new Vector3(x + fx * (READY - FRONT), y, z + fz * (READY - FRONT)) };
};

export class BenchRest {
  constructor(game) {
    this.game = game;
    this.pose = { player: true, rise: 1, yaw: 0, advance: 0, portal: false };
    this.eye = new Vector3();
    this.from = new Vector3();
    this.near = [];
    this.hit = {};
    this.reset();
  }

  get active() { return !!this.seat; }
  get resting() { return this.active && this.phase === 'rest'; }
  // El sitio al que volverá el jugador al levantarse también es el espacio
  // de sus rodillas. El andén se libera al salir o interrumpir la maniobra.
  get feet() {
    return this.active && (this.phase !== 'approach' || this.time >= this.walk) ? this.seat.foot : null;
  }
  get prompt() {
    if (!this.active) return '[E] Sentarme en la banca';
    if (this.phase === 'leave') return '';
    if (!this.resting) return '[E] Cancelar';
    const { stats } = this.game;
    if (stats.isFreezing) return '[E] Levantarme · Hace mucho frío para descansar';
    return stats.energia < 30 ? '[E] Levantarme · Recuperando energía hasta 30' : '[E] Levantarme';
  }

  reset() {
    this.seat = this.offered = this.neighbor = null;
    this.phase = null;
    this.pose.eye = null;
    this.pose.nod = this.pose.look = 0;
    this.pose.rise = 1;
    this.time = 0;
  }

  // También se comprueba el espacio de las rodillas y los zapatos. El vecino
  // que se levantó a mirar algo ha de poder volver al mismo lado.
  _clear(a, b, seat) {
    const { collisions, world } = this.game;
    const dx = b.x - a.x, dz = b.z - a.z;
    const r = PLAYER_RADIUS, lengthSq = dx * dx + dz * dz;
    const near = collisions.queryFallRoom(Math.min(a.x, b.x) - r, Math.min(a.z, b.z) - r,
      Math.max(a.x, b.x) + r, Math.max(a.z, b.z) + r, this.near);
    for (const e of near) {
      if (e.bench === seat.spot || e.box.max.y < a.y + .16 || e.box.min.y > a.y + 1.8) continue;
      if (!pedestrianContact(a, dx, dz, r, e, this.hit)) continue;
      if (this.hit.depth > .002 || dx * this.hit.nx + dz * this.hit.nz < -1e-7) return false;
    }
    for (const n of world.active.npcs ?? []) {
      if (!n?.position || n._disposed) continue;
      if (blocks(n.position, a, dx, dz, lengthSq)) return false;
      if (n.fijo?.stance === 'banca' && n.fijo.out && n.home && blocks(n.home, a, dx, dz, lengthSq)) return false;
    }
    return true;
  }

  // Se ofrecen los dos lados desde el frente. Al llegar por detrás ni se
  // atraviesa el espaldar ni se oculta una acción disponible en el sendero.
  distance(origin) {
    this.offered = null;
    const { world, player, interaction, dog, steal, rebusque } = this.game;
    const spots = world.active?.benchSpots;
    if (!spots?.length || interaction.boostActive || dog?._pet || steal?.minigameActive ||
        rebusque?.activo || !player.canRestOnFoot()) return Infinity;
    if (this.spots !== spots) {
      this.spots = spots;
      this.seats = spots.flatMap(s => [chair(s, -1), chair(s, 1)]);
    }
    let best = 1.65 ** 2;
    for (const seat of this.seats) {
      const dx = origin.x - seat.x, dz = origin.z - seat.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= best || Math.abs(origin.y - seat.y) > .22 || dx * seat.fx + dz * seat.fz < .45) continue;
      if (!this._clear(origin, seat.foot, seat) || !this._clear(seat.foot, seat, seat)) continue;
      this.offered = seat;
      best = d2;
    }
    if (!this.offered) return Infinity;
    const d = Math.sqrt(best);
    // Una banca a la espalda no tapa el aviso de la persona que tenemos
    // delante. Al volvernos hacia la madera la E vuelve a ser para sentarse.
    const yaw = player.root.rotation.y;
    const ahead = (this.offered.x - origin.x) * Math.sin(yaw) + (this.offered.z - origin.z) * Math.cos(yaw);
    if (ahead < -.35 * d && steal?.facingPersonWithin?.(d)) {
      this.offered = null;
      return Infinity;
    }
    return d;
  }

  sit() {
    if (!this.offered || this.active) return;
    const { player, input } = this.game, seat = this.seat = this.offered;
    this.from.copy(player.position);
    this.walk = this.from.distanceTo(seat.foot) / 1.72;
    this.startAngle = player.root.rotation.y;
    this.stepAngle = this.walk > .15 ? Math.atan2(seat.foot.x - this.from.x, seat.foot.z - this.from.z) : this.startAngle;
    this.pose.yaw = seat.yaw;
    this.phase = 'approach';
    this.time = 0;
    this.back = 0;
    const axis = input.axis;
    this.waitForRelease = !!(axis.x || axis.z);
    player.velocity.set(0, 0, 0);
  }

  _greet(t) {
    if (t < 1.3 || t > 3.1) return;
    const { player, world } = this.game;
    if (!this.tried) {
      this.tried = true;
      this.neighbor = world.active.npcs?.find(n => n.stance === 'banca' &&
        n.position.distanceToSquared(player.position) < 1.25 ** 2 && greetFromBench(n, player));
    }
    const npc = this.neighbor, e = npc?.mind?.encounter;
    if (!npc || t < 1.6 || e?.kind !== 'banca' || !e.target()) return;
    if (!npc.character?.eyePosition?.(this.eye)) this.eye.copy(npc.position).y += 1.23;
    this.pose.eye = this.eye;
    this.pose.nod = t > 1.85 && t < 2.35 ? .19 * Math.sin((t - 1.85) * Math.PI / .5) ** 2 : 0;
    if (player.modelKind === 'procedural') this.pose.look = -.87 * this.seat.side;
  }

  update(dt) {
    if (!this.seat) return false;
    const { player, input, world, stats } = this.game, seat = this.seat;
    if (this.spots !== world.active?.benchSpots || !player.canRestOnFoot()) {
      this.reset();
      return false;
    }
    if (!(dt > 0)) return true;
    const axis = input.axis;
    if (!axis.x && !axis.z) this.waitForRelease = false;
    const move = (axis.x || axis.z) && (!this.waitForRelease || this.resting);
    const cancel = input.consumePress('KeyE') || input.consumePress('Space') ||
      input.consumePress('KeyG') || input.consumePress('KeyY') || input.consumePress('Mouse0') || move;
    const pose = this.pose;
    pose.eye = null;
    pose.nod = pose.look = 0;
    if (cancel && this.phase !== 'leave') {
      if (this.phase === 'approach' && this.time <= this.walk + TURN) {
        this.reset();
        return true;
      }
      this.phase = 'leave';
      this.time = UP * pose.rise + STEP * (1 - this.back);
    }
    this.time += dt;
    const t = this.time, p = player.position;
    let speed = 0, yaw = seat.yaw, onBench = false, done = false;
    if (this.phase === 'approach') {
      if (!this._clear(p, seat.foot, seat) || !this._clear(seat.foot, seat, seat)) {
        this.reset();
        return true;
      }
      const turn = smoothstep(t, this.walk, this.walk + TURN);
      const angle = this.startAngle + arc(this.stepAngle - this.startAngle) * smoothstep(t, 0, .19);
      yaw = angle + arc(seat.yaw - angle) * turn;
      const ratio = this.walk ? Math.min(1, t / this.walk) : 1;
      p.lerpVectors(this.from, seat.foot, ratio);
      if (ratio < 1) speed = 1.72;
      this.back = smoothstep(t - this.walk - TURN, 0, STEP);
      if (this.back === 1) {
        this.phase = 'sit';
        this.time -= this.walk + TURN + STEP;
      }
    }
    if (this.phase === 'sit') {
      onBench = true;
      pose.rise = Math.max(0, 1 - this.time / DOWN);
      if (!pose.rise) {
        this.phase = 'rest';
        this.tried = false;
        this.time = 0;
      }
    } else if (this.resting) {
      onBench = true;
      this._greet(t);
      if (!stats.isFreezing && stats.energia < 30) stats.energia = Math.min(30, stats.energia + dt * .42);
    } else if (this.phase === 'leave') {
      onBench = t <= UP;
      pose.rise = Math.min(1, t / UP);
      this.back = 1 - smoothstep(t - UP, 0, STEP);
      done = this.back === 0;
    }
    if (onBench || this.back > 0 || done) {
      const forward = lerp(READY - FRONT, BENCH_EXIT * benchPush(pose.rise), this.back);
      const x = seat.x + seat.fx * forward, z = seat.z + seat.fz * forward;
      if (!onBench) speed = Math.hypot(x - p.x, z - p.z) / Math.max(dt, 1e-6);
      p.set(x, seat.y, z);
    }
    player.root.position.copy(p);
    player.root.rotation.y = yaw;
    player.animateScripted(dt, { speed, yaw, bench: onBench ? pose : null });
    if (done) this.reset();
    return true;
  }
}
