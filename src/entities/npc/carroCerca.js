// La caja del carro se proyecta sobre su velocidad real. La trompa no siempre apunta hacia donde
// va el carro (reversa, rebote o derrape). Una sola proyección por cuadro para toda la calle.
import { sightClear } from './room.js';
import { hypot } from './hypot.js';
import { AVOID } from './steering.js';
import { circleBoxContact } from '../../systems/pedestrianContact.js';
import { LOW_STANCES } from '../../character/archetypes.js';
import { pivot } from './streetMotion.js';

export function proyectarCarro(out, driver) {
  out.car = null;
  const car = driver?.car;
  if (!car?.position || driver.transition) return out;
  const forward = driver.speed ?? 0, side = driver.velocidadLateral ?? 0;
  const speed = Math.sqrt(forward * forward + side * side);
  if (!Number.isFinite(speed)) return out;
  const yaw = car.group?.rotation.y ?? 0, c = Math.cos(yaw), s = Math.sin(yaw);
  // Al detenerse queda la caja en su orientación real. Solo le importa a quien ya se había apartado.
  const f = speed < .5 ? 1 : forward / speed, t = speed < .5 ? 0 : side / speed;
  out.car = car;
  out.warning = driver.avisoPito > 0;
  out.x = car.position.x; out.y = car.position.y; out.z = car.position.z;
  out.speed = speed < .5 ? 0 : speed; out.hx = c * f + s * t; out.hz = -s * f + c * t;
  const l = (car.length ?? 4.4) / 2, w = (car.width ?? 1.9) / 2;
  out.halfLength = Math.abs(f) * l + Math.abs(t) * w;
  out.halfWidth = Math.abs(t) * l + Math.abs(f) * w;
  return out;
}

const gritos = ['¡Pilas con el carro!', '¡Ey, cuidado!', '¡Oiga, frene!'];
const contacto = {};

// La comprobación de peligro corre incluso entre turnos de percepción. A 20 m/s en un
// solo turno el carro recorre más de cuatro metros. Sin riesgo solo se hacen productos escalares.
export function evitarCarro(mind, dt) {
  const { npc, system } = mind, p = npc.position;
  mind.carAlert = 0;
  let v = system.driven;
  // Si el conductor alcanzó a frenar sobre sus pies, terminar de correrse
  // aunque el velocímetro haya vuelto a cero.
  if (mind.despejar) {
    if (mind.despejar.hasta <= system.time || mind.despejar.car._disposed || v.speed >= 1.4 && v.car) mind.despejar = null;
    else v = mind.despejar;
  }
  mind.escapeSpeed = 0;
  const active = mind.escapeSide !== 0;
  if (!v.car || (!active && v.speed < 1.4) || Math.abs(p.y - v.y) > 1.5 || npc.isVendor ||
      (npc.fijo && !npc.fijo.out) || npc._cowering || npc._riseLeft > 0 || npc._standingUp || LOW_STANCES.has(npc.stance)) {
    mind.escapeSide = 0;
    return false;
  }
  const dx = p.x - v.x, dz = p.z - v.z;
  const ahead = dx * v.hx + dz * v.hz;
  const rx = -v.hz, rz = v.hx, cross = dx * rx + dz * rz;
  const limit = v.halfWidth + .52;
  const eta = v.speed ? (ahead - v.halfLength - .3) / v.speed : 0;
  // Al estar a salvo no vuelve a la trayectoria hasta que haya pasado el baúl.
  const warned = v.warning && ahead < 20;
  const dodgeAt = .84 + mind.temper.gain * .12 + (warned ? .52 : 0);
  const preview = !active && v.speed >= 3.5 ? .43 : 0;
  if (ahead < (active ? -v.halfLength - .6 : 0) || eta > dodgeAt + preview ||
      Math.abs(cross) > limit + (active ? .4 : 0)) {
    mind.escapeSide = 0;
    return false;
  }
  if (!v.speed) {
    // El frenazo no libera el paso si la puerta sigue en medio de su ruta. Si el carro se queda
    // ahí, busca otra ruta con la misma paciencia que ante un grupo que bloquea el andén.
    const tx = npc.target ? npc.target.x - p.x : 0, tz = npc.target ? npc.target.z - p.z : 0;
    if (!npc.target || !circleBoxContact(ahead, cross, tx * v.hx + tz * v.hz, tx * rx + tz * rz,
        v.halfLength, v.halfWidth, AVOID.body, contacto)) {
      mind.escapeSide = 0;
      return false;
    }
    mind.blockedFor += dt;
    if (mind.blockedFor >= AVOID.deadEnd) {
      mind.escapeSide = 0;
      mind.reroute = true; mind._rerouteFrom = v.car;
      return false;
    }
    npc.moving = false;
    return true;
  }
  if (!active && !sightClear(npc.collisions, p.y, p.x, p.z, v.x, v.z)) return false;
  // Lo ve venir. Primero la cabeza y los hombros, aún sin abandonar su recorrido.
  // Si viene por detrás, el pito sí puede llamar su atención antes del susto.
  if (eta > dodgeAt) {
    const yaw = npc.root.rotation.y;
    if (warned || dx * Math.sin(yaw) + dz * Math.cos(yaw) < .22 * ahead) {
      mind.carAlert = 1 - (eta - dodgeAt) / preview;
    }
    return false;
  }
  const alFrenar = v === mind.despejar && !v.revisado;
  if (!active || alFrenar) {
    // Ahora que frenó puede alcanzar el otro lado si la primera salida estaba tapada.
    if (alFrenar) v.revisado = true;
    // Si está en mitad de la trayectoria, prefiere seguir en el sentido en que iba caminando.
    const target = npc.target;
    const towards = target ? (target.x - p.x) * rx + (target.z - p.z) * rz : 0;
    let sign = Math.sign(Math.abs(cross) > .24 ? cross : towards || cross) || (mind.id % 2 ? -1 : 1);
    const near = sign * limit - cross, far = -sign * limit - cross;
    const remaining = v === mind.despejar ? v.hasta - system.time : eta;
    if (Math.abs(near) > .005 && Math.abs(far) < Math.max(.4, remaining) * 3.8 &&
        !mind._moveAside(rx * near, rz * near, true) && mind._moveAside(rx * far, rz * far, true)) sign = -sign;
    mind.escapeSide = sign;
  } else if (v.hx * mind.escapeHx + v.hz * mind.escapeHz < 0) {
    // En reversa cambia el signo de la perpendicular. Conserva el lado de la calle al que ya salió.
    mind.escapeSide *= -1;
  }
  mind.escapeHx = v.hx; mind.escapeHz = v.hz;
  mind.blockedFor = 0;
  if (!active) {
    mind.aware.restUntil = -Infinity;
    mind.asideLeft = 0;
    mind.leaveTalk();
    mind.startledUntil = system.time + .52;
    if (system.time >= mind.warnAfter) {
      mind.warnAfter = system.time + 5;
      if (mind.random() < .45 && !(npc._bubbleTimer > 0)) npc.say(gritos[Math.floor(mind.random() * gritos.length)]);
    }
  }
  mind.aware.lookAt(v.x, v.z, .75);
  const need = limit - cross * mind.escapeSide;
  npc.moving = false;
  if (need > .005 && dt > 0) {
    const step = Math.min(need, Math.min(3.8, Math.max(2.6, need / Math.max(.12, eta))) * dt);
    const x = rx * mind.escapeSide, z = rz * mind.escapeSide;
    const fromX = p.x, fromZ = p.z;
    if (mind._moveAside(x * step, z * step)) {
      const turn = Math.atan2(x, z) - npc.root.rotation.y;
      npc.root.rotation.y += pivot(Math.atan2(Math.sin(turn), Math.cos(turn)), dt);
      npc.moving = true;
      mind.escapeSpeed = hypot(p.x - fromX, p.z - fromZ) / dt;
    }
  }
  return true;
}
