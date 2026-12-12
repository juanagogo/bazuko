// Encuentros breves en el andén. No reservan sitio ni cortan la ruta, y ceden de inmediato ante
// una conversación, el tráfico o un susto. Las decisiones se toman en el turno de pensar.
import { LOW_STANCES } from '../../character/archetypes.js';
import { canFace, conversationPath, onSidewalk } from './conversationSpace.js';
import { CROSS } from './crossing.js';
import { MEMORY } from './memory.js';
import { sightClear } from './room.js';
import { AVOID } from './steering.js';

const HELLO = ['Buenas, veci.', '¿Qué más, vecino?', '¿Cómo me le va?', 'Quiubo, ¿bien o qué?'];
const AGAIN = ['¿Otra vez por aquí, veci?', '¡Nos volvimos a encontrar!', '¿Cómo siguió, vecino?'];
const WET = ['Se nos vino el agua, veci.', '¡Pilas, que está resbaloso!'];
const SPLASH = ['¡Uy, quedé sopa!', '¡Qué baño, sumercé!', '¡Juepucha, me mojé!'];
const BENCH = ['Descanse un ratico, veci.', 'Qué bueno sentarse un rato, ¿cierto?', 'Aquí sí se descansa, sumercé.'];
const BENCH_AGAIN = ['Volvió por su puesto, veci.', '¿Cómo siguió, sumercé?', 'Qué bueno volver a verlo por acá.'];
const BENCH_WET = ['A ver si escampa, veci.', 'Nos cogió la lluvia, sumercé.'];
const HELLO_GAP = 4.5, RETURN_GAP = 16, FAMILIAR = 150;
const CHANGE = ['Es poquito, pero ahí le va.', 'Tome, vecino. Que le rinda.'];
const BILL = ['Guárdelo bien, veci.', 'Que le alcance para el almuerzo.'];
const FOOD = ['¿Le sirve esto, veci?', 'Tome, que le aproveche.'];
const NEAR = 4.5;
const BUSY = new Set(['celular', 'telefono', 'fumar-quieto', 'mirar-surtido', 'atender', 'hablar']);

function free(mind, warning = false, allowCrossing = false) {
  const n = mind.npc;
  return !n._disposed && !n.isDead && !n.talk && !n.witnessing && !n.koState && !n.action && !n._counter && !n._standingUp && !n._riseLeft &&
    !(n.panicTimer > 0 || n.fleeTimer > 0 || n._noseTimer > 0) &&
    (!LOW_STANCES.has(n.stance) || n.stance === 'banca' || n.stance === 'sentado') &&
    !mind.busy(allowCrossing) && !mind.carAlert && !mind.asideLeft && !mind.crossing.approach &&
    mind.aware.level < (warning ? 3 : 1) && mind.system.time >= mind.aware.gazeUntil;
}

function facing(npc, dx, dz, distance) {
  const yaw = npc.root?.rotation.y ?? 0;
  return dx * Math.sin(yaw) + dz * Math.cos(yaw) > .28 * distance;
}

// La misma geometría para el puesto que ofrece la E y para el jugador ya sentado.
export function isBenchNeighbor(n, p) {
  const at = n.position;
  if (!p || !at || n.stance !== 'banca' || n.fijo?.stance !== 'banca' || n.fijo.out || n.fijo.techo || n._bench?.portal) return false;
  const dx = p.x - at.x, dz = p.z - at.z, d2 = dx * dx + dz * dz, yaw = n.fijo.facing;
  return d2 >= .5 ** 2 && d2 <= 1.25 ** 2 && Math.abs(p.y - at.y) <= .22 &&
    Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) <= .28;
}

function sharingBench(m, player) {
  const n = m.npc, sys = m.system;
  if (!isBenchNeighbor(n, player?.position) || !sys.player || m.seenFrame !== sys.frame || sys.driven.car ||
      n.moving || n.target || n.poseParams?.look != null || n.staggerTimer > 0 || m.startledUntil > sys.time ||
      !free(m) || m.encounter.room(sys.time) || m.aware.memory.grudge(sys.time) >= MEMORY.recognize) return false;
  if ((player.game?.bench && !player.game.bench.resting) || player.atWheel || player.attack || player.action ||
      player.isStunned || player.isSwimming || player.stats?.salud <= 0 ||
      (player.stats?.higiene ?? sys.district?.playerHygiene ?? 100) < 30) return false;
  return true;
}

/** Lo solicita el descanso, una sola vez cuando ambos están sentados. La respuesta del jugador la lleva la banca. */
export function greetFromBench(npc, player) {
  const m = npc?.mind, e = m?.encounter, sys = m?.system;
  if (!e || !sys || typeof npc.say !== 'function' || npc._bubbleEl || npc._bubbleTimer > 0 || e.greeted ||
      sys.time < sys.greetAfter || sys.time - e.lastHello <= RETURN_GAP ||
      (e.other && e.kind !== 'vistazo' && sys.time < e.until) || !sharingBench(m, player)) return false;
  const p = player.position, at = npc.position;
  if (!sightClear(npc.collisions, at.y - .2, at.x, at.z, p.x, p.z)) return false;
  const phrases = sys.time - e.lastHello < FAMILIAR ? BENCH_AGAIN : npc._raining ? BENCH_WET : BENCH;
  // Npc usa character.eyePosition para la malla activa. Sin huesos, estima el tronco sobre el asiento.
  const character = { eyePosition(out) {
    return player.character?.eyePosition?.(out) ??
      out.set(p.x, p.y + .45 + .78 * (player.look?.real?.talla?.alto ?? 1), p.z);
  } };
  e._look({ isPlayer: true, position: p, character, player }, 'banca', sys.time, 2.1, .16);
  e.arrived = e.greeted = e.spoken = true;
  e.lastHello = sys.time;
  sys.greetAfter = sys.time + HELLO_GAP;
  e.speak(phrases[Math.floor(e.random() * phrases.length)], 2.5);
  return true;
}

// InteractionSystem ya resolvió la petición. Solo se representa la respuesta de un vecino que
// pueda atenderlo en ese mismo andén, sin volver a sortear el resultado ni dar nada dos veces.
export function answerRequest(sys, result) {
  const p = sys.player;
  if (!p || sys.driven.car || !(result?.success || result?.reason === 'ignored')) return;
  const grid = sys.grid, out = sys.neighbors, count = grid.query(p.x, p.z, NEAR, out);
  let nearest = null, best = NEAR ** 2;
  sys.greetAfter = sys.time + HELLO_GAP;
  for (let i = 0; i < count; i++) {
    const n = grid.agents[out[i]], m = n?.mind, e = m?.encounter;
    if (!e || e.room(sys.time) || BUSY.has(n.stance) || !free(m) || (e.other && !e.other.isPlayer)) continue;
    if (n._bubbleEl && n._bubbleEl.textContent !== e.line) continue;
    const at = n.position, dx = p.x - at.x, dz = p.z - at.z, d2 = dx * dx + dz * dz;
    if (d2 >= NEAR ** 2 || Math.abs(at.y - p.y) >= 1 || !onSidewalk(n) || !conversationPath(n, p) ||
        !sightClear(n.collisions, at.y, at.x, at.z, p.x, p.z)) continue;
    // Si lo ignoraron, nadie se pone a saludarlo acto seguido.
    e.interrupt();
    e.arrived = e.greeted = true;
    if (!result.success || d2 >= best || m.refusesAlms()) continue;
    if ((n.target || n.fijo || n.walkVisit || LOW_STANCES.has(n.stance) || d2 > 12) && !facing(n, dx, dz, Math.sqrt(d2))) continue;
    nearest = e; best = d2;
  }
  if (!nearest) return;
  const phrases = result.item ? FOOD : result.rare ? BILL : CHANGE;
  nearest.lastHello = sys.time;
  nearest._look(sys._playerAgent, 'ayuda', sys.time + .08, 2.4, .55);
  nearest.offer = phrases[Math.floor(nearest.random() * phrases.length)];
}

export class Encounter {
  constructor(mind, random) {
    this.mind = mind;
    this.random = random;
    this.lastHello = this.lastBump = this.lastSplash = -Infinity;
    this.space = 0;
    this.reset();
  }

  reset() {
    this.interrupt();
    this.until = this.since = this.nextPair = 0;
    this.nodAt = Infinity;
    this.kind = null;
    this.arrived = false;
    this.greeted = false;
    this.spoken = false;
    this.offer = null;
  }

  interrupt() {
    // Solo calla su propio saludo o aviso, nunca una frase urgente que ya lo reemplazó.
    if (this.line) this.mind.npc.callar?.(this.line);
    if (this.kind === 'salpicadura' && this.mind.startledUntil === this.since + .52) this.mind.startledUntil = 0;
    this.line = null;
    this.other = null;
    if (this.mind.system?.addressingPlayer === this) this.mind.system.addressingPlayer = null;
  }

  speak(phrase, seconds) {
    this.line = phrase;
    this.mind.npc.say(phrase, seconds);
  }

  age(seconds) {
    if (!(seconds > 0)) return;
    this.lastHello -= seconds;
    this.lastBump -= seconds;
    this.lastSplash -= seconds;
  }

  _look(other, kind, now, seconds, nodDelay = Infinity) {
    // Un contacto directo tiene prioridad sobre las miradas de quienes pasan.
    if (other?.isPlayer && kind !== 'vistazo' && kind !== 'banca') this.mind.system.addressingPlayer = this;
    else if (this.mind.system.addressingPlayer === this) this.mind.system.addressingPlayer = null;
    this.other = other;
    this.kind = kind;
    this.since = now;
    this.until = now + seconds;
    this.nodAt = now + nodDelay;
    this.spoken = false;
  }

  // Recuerda el encontrón sin convertir un roce en un delito ni en un chisme del barrio.
  bumped() {
    const sys = this.mind.system, now = sys.time;
    this.interrupt();
    this.space = now - this.lastBump < 18 ? 2.1 : 1.35;
    this.lastBump = now;
    this.greeted = true;
    this._look(sys._playerAgent, 'reclamo', now, 1.65);
    this.mind.startledUntil = now + .52;
  }

  room(now) {
    return now - this.lastBump < 18 ? this.space : 0;
  }

  // El agua llegó a las piernas. Un carro que se le viene encima, el cruce o una
  // conversación tienen prioridad. La prueba de alcance y altura la hace la rueda.
  canReactToSplash() {
    const m = this.mind, n = m.npc, sys = m.system, now = sys.time;
    return n.mind === m && m.seenFrame === sys.frame && now >= sys.splashAfter && now - this.lastSplash >= RETURN_GAP &&
      !!n.moving && !n.fijo && !n.isVendor && !n.poseParams && !n._bubbleEl && !(n._bubbleTimer > 0 || n.staggerTimer > 0) &&
      !BUSY.has(n.stance) && !LOW_STANCES.has(n.stance) && (!this.other || now >= this.until) &&
      !(sys.driven.car && sys.driven.warning) && m.startledUntil <= now && free(m) && onSidewalk(n);
  }

  splashed(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !this.canReactToSplash()) return false;
    const m = this.mind, n = m.npc, sys = m.system, now = sys.time;
    // Mira hacia donde saltó el agua, sin señalar a un conductor ni desviar los pies.
    const source = this._splash ??= { position: {} };
    source.position.x = x; source.position.y = n.position.y; source.position.z = z;
    this._look(source, 'salpicadura', now, 1.05);
    m.startledUntil = now + .52;
    this.lastSplash = now;
    sys.splashAfter = now + HELLO_GAP;
    // La misma persona tiene su expresión. No consume el azar del barrio, la marcha ni los saludos.
    if (now >= sys.greetAfter) {
      this.speak(SPLASH[((n.mindSeed ?? m.id) >>> 0) % SPLASH.length], 1.7);
      this.spoken = true;
    }
    return true;
  }

  get warning() { return this.kind === 'aviso' || this.kind === 'escucha'; }

  canWarn() {
    const m = this.mind, n = m.npc;
    return (!this.other || this.until <= m.system.time) && free(m, true) && !(n._bubbleTimer > 0) &&
      !BUSY.has(n.stance) && !LOW_STANCES.has(n.stance) && onSidewalk(n);
  }

  // El aviso no detiene a nadie. El otro tarda un instante en atender y luego asiente.
  warn(other, now) {
    this._look(other, 'aviso', now, 1.65);
    other.mind.encounter._look(this.mind.npc, 'escucha', now + .22, 1.48, .65);
  }

  // Lo vio venir, esperó en el borde y el conductor se detuvo antes de la cebra. Asiente
  // al arrancar, una sola persona del grupo. La decisión de cruzar ya está tomada.
  thankDriver() {
    const m = this.mind, c = m.crossing, sys = m.system, v = sys.driven, n = m.npc, p = n.position;
    if (!v.car || v.speed || v.warning || c.threat || c.waited < .35 || c.waited >= c.maxWait || sys.time < sys.greetAfter ||
        n._bubbleTimer > 0 || this.room(sys.time) || m.refusesAlms() || !free(m, false, true)) return;
    const dx = v.x - p.x, dz = v.z - p.z, cross = v.hx * c.uz - v.hz * c.ux;
    if (Math.abs(cross) < .6 || dx * dx + dz * dz > 144 || Math.abs(v.y - p.y) > 1.2) return;
    const gap = (dz * c.ux - dx * c.uz) / cross - v.halfLength;
    if (gap < CROSS.band || gap > 7 || !facing(n, dx, dz, Math.sqrt(dx * dx + dz * dz)) ||
        !sightClear(n.collisions, p.y, p.x, p.z, v.x, v.z)) return;
    this._look(v.car, 'gracias', sys.time, .92, .16);
    sys.greetAfter = sys.time + HELLO_GAP;
  }

  observe() {
    const m = this.mind, n = m.npc, sys = m.system, now = sys.time, p = sys.player;
    const at = n.position;
    if (this.line && this.line !== n._bubbleEl?.textContent) this.line = null;
    const d2 = p ? (p.x - at.x) ** 2 + (p.z - at.z) ** 2 : Infinity;
    if (d2 > 36) this.arrived = this.greeted = false;
    if (this.other && now >= this.until) this.other = null;
    if (this.other && this.kind === 'gracias') return; // al cruzar se comprueba cada cuadro
    if (this.other && (this.kind === 'banca' || this.kind === 'salpicadura')) {
      if (!this.target()) this.interrupt();
      return;
    }
    const warning = this.other && this.warning;
    if ((!warning && d2 > 18 ** 2) || !free(m, warning) || !onSidewalk(n, at)) { this.other = null; return; }
    if (warning || this.other && this.kind === 'vecino') {
      if (this.other.mind?.encounter?.other !== n || !canFace(n, this.other, false)) this.other = null;
      if (warning) return;
    }
    const visible = d2 < NEAR ** 2 && !sys.driven.car && Math.abs(p.y - at.y) < 1 &&
      sightClear(n.collisions, at.y, at.x, at.z, p.x, p.z);
    if (this.other?.isPlayer && !visible) this.other = null;
    if (this.other && this.kind === 'reclamo') return;
    if (BUSY.has(n.stance)) { this.other = null; return; }
    if (visible && facing(n, p.x - at.x, p.z - at.z, Math.sqrt(d2))) {
      if (!this.arrived) {
        this.arrived = true;
        const delay = .04 + this.random() * .24;
        this._look(sys._playerAgent, 'vistazo', now + delay, (m.temper.glance ? .52 : .92) + this.random() * .4);
      }
      // Si el jugador aún se acerca, quien lo espera deja que frene antes de levantar la mano.
      const standing = !n.target && !n.moving && (n.fijo || n.wait > 1.4);
      if (!this.greeted && d2 > .9 ** 2 && d2 < 2.8 ** 2 && !(n._bubbleTimer > 0) &&
          sys.playerSpeed < (standing ? 1 : AVOID.playerWalk)) {
        // Primero mira al que llega. Si le ofrecen el puesto de al lado, el grupo deja el
        // saludo para cuando se siente. Si sigue de largo aún puede recibir el saludo de pie.
        if (sys.benchNeighbor || (n.stance === 'banca' && !n.fijo?.techo && this.kind === 'vistazo' && now < this.since + .35)) return;
        // Solo uno del grupo toma la iniciativa. Los demás tampoco lo saludan por turnos si se queda.
        this.greeted = true;
        if (now - this.lastHello <= RETURN_GAP || now - this.lastBump <= 18 || now < sys.greetAfter) return;
        const again = now - this.lastHello < FAMILIAR;
        this.lastHello = now;
        sys.greetAfter = now + HELLO_GAP;
        const kind = again ? 'reencuentro' : standing ? 'saludo' : 'paso';
        this._look(sys._playerAgent, kind, now, standing ? 2.35 : 1.2, .16 + this.random() * .18);
      }
    }
    if (this.other || now < this.nextPair || this.room(now) || !n.target) return;
    this._passer(now);
  }

  // Dos que se ven venir se hacen un gesto sin pararse a charlar. Quien responde lo hace después.
  _passer(now) {
    const m = this.mind, n = m.npc, sys = m.system, grid = sys.grid, out = sys.neighbors, p = n.position;
    const count = grid.query(p.x, p.z, 4, out);
    for (let i = 0; i < count; i++) {
      const other = grid.agents[out[i]], om = other?.mind, peer = om?.encounter;
      if (!peer || other === n || peer.other || now < peer.nextPair || peer.room(now) || BUSY.has(other.stance)) continue;
      const dx = other.position.x - p.x, dz = other.position.z - p.z, d2 = dx * dx + dz * dz;
      if (d2 > 16 || d2 < 2.25 || !free(om)) continue;
      const d = Math.sqrt(d2);
      if (!facing(n, dx, dz, d) || !facing(other, -dx, -dz, d) || !canFace(n, other, false)) continue;
      const nod = !m.temper.glance || !om.temper.glance;
      this._look(other, 'vecino', now, 1.15, nod ? .12 : Infinity);
      peer._look(n, 'vecino', now + .12, 1.16, nod ? .36 : Infinity);
      this.nextPair = now + 5 + this.random() * 4;
      peer.nextPair = now + 5 + peer.random() * 4;
      break;
    }
  }

  // La persona puede haber huido, haber salido de la calle o haber quedado atrás entre dos turnos.
  target() {
    const m = this.mind, other = this.other, now = m.system.time;
    if (!other || now < this.since || now >= this.until) return null;
    if (this.kind === 'salpicadura') {
      const n = m.npc;
      return free(m) && !BUSY.has(n.stance) && (!n._bubbleEl || n._bubbleEl.textContent === this.line) ? other : null;
    }
    if (this.kind === 'banca') {
      if (m.npc._bubbleEl && m.npc._bubbleEl.textContent !== this.line) return null;
      return sharingBench(m, other.player) ? other : null;
    }
    if (this.kind === 'gracias') {
      const v = m.system.driven, c = m.crossing;
      return c.state === 2 && !c.threat && !c.hurry && v.car === other && !v.speed && !v.warning &&
        Math.abs(v.y - m.npc.position.y) < 1.2 && free(m, false, true)
        ? other : null;
    }
    if (!free(m, this.warning)) return null;
    if (other.isPlayer) {
      if (!m.system.player || m.system.driven.car) return null;
    } else if (other.mind?.seenFrame !== m.system.frame || other.mind.encounter.other !== m.npc ||
        !free(other.mind, this.warning)) return null;
    const p = m.npc.position, q = other.position;
    const dx = q.x - p.x, dz = q.z - p.z, d2 = dx * dx + dz * dz;
    if (d2 > 25 || Math.abs(p.y - q.y) >= 1) return null;
    const yaw = m.npc.root?.rotation.y ?? 0;
    return dx * Math.sin(yaw) + dz * Math.cos(yaw) > -.18 * Math.sqrt(d2) ? other : null;
  }

  nod(now) {
    const phase = (now - this.nodAt) / .44;
    return phase > 0 && phase < 1 ? .25 * Math.sin(phase * Math.PI) ** 2 : 0;
  }

  turn(dt) {
    const m = this.mind, now = m.system.time, n = m.npc;
    if (this.kind === 'vistazo' || this.kind === 'paso' || this.kind === 'vecino' || LOW_STANCES.has(n.stance) ||
        now < this.since + .18 || now >= this.until || !free(m, this.warning)) return;
    if (this.other.isPlayer ? !m.system.player || m.system.driven.car : this.other.mind?.encounter?.other !== n) return;
    const p = this.other.position, dx = p.x - n.position.x, dz = p.z - n.position.z;
    if (dx * dx + dz * dz > 12) return;
    const angle = Math.atan2(dx, dz) - n.root.rotation.y;
    n.root.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-dt * 4));
  }

  wave() {
    const n = this.mind.npc, elapsed = this.mind.system.time - this.since;
    return this.other?.isPlayer && (this.kind === 'saludo' || this.kind === 'reencuentro') && !n.moving && !n.target &&
      !n._raining && !n.style?.carry && !LOW_STANCES.has(n.stance) && elapsed >= .38 && elapsed < 1.35;
  }

  greet() {
    if (!this.other?.isPlayer || this.spoken || this.mind.system.time < this.since + .32 || !this.target()) return;
    this.spoken = true;
    const n = this.mind.npc;
    if (this.kind === 'ayuda') return this.speak(this.offer, 2.5);
    if (this.kind !== 'saludo' && this.kind !== 'reencuentro' && (this.kind !== 'paso' || this.random() > .4)) return;
    const list = this.kind === 'reencuentro' ? AGAIN : n._raining ? WET : this.random() < .5 ? n.person.frases : HELLO;
    this.speak(list[Math.floor(this.random() * list.length)], 2.5);
  }
}
