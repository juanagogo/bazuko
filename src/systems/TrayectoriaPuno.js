import { Vector3 } from 'three';
import { apuntarPuno } from '../character/contactoPuno.js';
import { hasClearCombatLine } from './CombatGeometry.js';
import { tramoSinVecinos } from './DefensaPeaton.js';

// Si se cierra el paso, el brazo recoge el gesto en la cara próxima del obstáculo.
// Se usa el mismo segmento que valida el contacto, incluidos los objetos orientados.
const prueba = new Vector3();
function frenarPuno(attack, actor, collisions, recogido) {
  if (!collisions && !actor.mind?.system?.grid) return null;
  // La mano suele quedar por delante del pecho, por eso se conserva además el
  // segmento entre los dos apoyos. En una rampa esa diferencia cambia la altura del cruce.
  const from = actor.position, yaw = actor.root.rotation.y, rumbo = recogido ? attack.contact : attack.apoyoPrevisto;
  const dx = rumbo ? rumbo.x - from.x : Math.sin(yaw);
  const dy = recogido ? 0 : rumbo ? rumbo.y - from.y : attack.pendiente ?? 0;
  const dz = rumbo ? rumbo.z - from.z : Math.cos(yaw);
  const d = Math.hypot(dx, dz);
  const libre = k => hasClearCombatLine({ from, to: prueba.set(from.x + dx * k, from.y + dy * k, from.z + dz * k),
    collisions, physicalContact: true });
  if (d < .01) return null;
  prueba.set(from.x + dx, from.y + dy, from.z + dz);
  const limite = tramoSinVecinos(actor, actor._counter?.attacker, from, prueba);
  const pared = !libre(limite);
  if (limite === 1 && !pared) return null;
  let cerca = limite;
  if (pared) {
    let lejos = limite;
    cerca = 0;
    for (let i = 0; i < 6; i++) {
      const mitad = (cerca + lejos) * .5;
      if (libre(mitad)) cerca = mitad;
      else lejos = mitad;
    }
  }
  const k = Math.max(0, cerca - .07 / d);
  const altura = rumbo || dy ? from.y + 1.05 + k * dy : from.y + 1.18;
  attack.contact = (attack.tope ??= new Vector3()).set(from.x + k * dx, altura, from.z + k * dz);
  return pared ? 'pared' : 'interrumpido';
}

// Al salir la mano, otra persona solo puede interceptarla si se cruza en su recorrido.
// Se fija una dirección del mundo. Salir de ella en el último momento permite esquivar.
export function enRecorrido(attack, dx, dz) {
  const eje = attack?.eje;
  return !eje || (dx * eje.x + dz * eje.z > 0 && Math.abs(dx * eje.z - dz * eje.x) <= .31);
}

// Una mano que ya salió no vuelve de golpe a la pose de reposo al perder al rival.
export function prepararPuno(attack, actor, target, collisions, progreso = attack.progress) {
  attack.contact = attack.previsto ?? null;
  if (target) {
    (attack.apoyoPrevisto ??= new Vector3()).copy(target.position);
    if (!attack.eje && progreso >= .55) {
      const dx = target.position.x - actor.position.x, dz = target.position.z - actor.position.z;
      const d = Math.hypot(dx, dz);
      if (d > .01) attack.eje = { x: dx / d, z: dz / d };
    }
    apuntarPuno(attack, actor.position, target);
    if (attack.contact) attack.previsto = attack.contact;
    return;
  }
  // Con el rival ya fuera, el paso del atacante puede rebasar el punto que
  // había previsto. Recoge la mano en el mismo lado, sin volver a perseguirlo.
  let recogido = false;
  if (attack.previsto) {
    const yaw = actor.root.rotation.y, x = Math.sin(yaw), z = Math.cos(yaw);
    const dx = attack.previsto.x - actor.position.x, dz = attack.previsto.z - actor.position.z;
    const fondo = dx * x + dz * z;
    if (fondo < .19) {
      const lado = Math.max(-.24, Math.min(.24, dx * z - dz * x));
      attack.contact = (attack.tope ??= new Vector3()).set(actor.position.x + .19 * x + lado * z,
        attack.previsto.y, actor.position.z + .19 * z - lado * x);
      recogido = true;
    }
  }
  return frenarPuno(attack, actor, collisions, recogido);
}

export function resolverPuno(attack, actor, target, resultado, collisions) {
  if (resultado === 'fuera') {
    const tope = prepararPuno(attack, actor, null, collisions);
    attack.resultado = tope ?? (attack.previsto ? 'esquiva' : 'aire');
    attack.desvio = attack.step === 1 ? -1 : 1;
    return;
  }
  const dx = target.position.x - actor.position.x, dz = target.position.z - actor.position.z;
  const distancia = Math.hypot(dx, dz), yaw = actor.root.rotation.y;
  const lado = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(.001, distancia);
  attack.desvio = Math.abs(lado) > .12 ? Math.sign(lado) : attack.step === 1 ? -1 : 1;
  attack.resultado = resultado === 'golpe' && (distancia > 1.48 || Math.abs(lado) > .58) ? 'roce' : resultado;
  if (attack.resultado === 'roce' && target.hitLean?.active && !target.isDead && target.root) {
    // En un roce el hombro gira un poco hacia la salida. El empujón y el daño siguen siendo los del combo.
    target.hitLean.kick({ x: dz * attack.desvio, z: -dx * attack.desvio }, target.root.rotation.y, .29);
  }
}
