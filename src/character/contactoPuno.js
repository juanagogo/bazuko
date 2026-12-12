// Un contacto en coordenadas del mundo, sin guardar al rival ni alterar la posición de juego.
// La preparación solo anticipa. Al conectar, MeleeCombat valida de nuevo distancia, arco y paredes.
import { MathUtils, Quaternion, Vector3 } from 'three';
import { rotateInFrame, SALIDA_PUNO, pesoSalida } from './melee.js';
import { CHAIN_AT } from '../data/weapons.js';

const eye = new Vector3(), otra = new Vector3(), antebrazo = new Vector3();

// Arrinconados o al cerrarse la distancia durante el aviso, la mano adelantada
// puede quedar a la espalda del rival. En ese caso el contacto baja por el antebrazo.
function recogerContacto(point, from, target, ancla) {
  const dx = target.x - from.x, dz = target.z - from.z, d = Math.hypot(dx, dz);
  if (d < .001 || d > .82) return;
  const x = dx / d, z = dz / d;
  const minimo = Math.max(.115, Math.min(.19, .63 * d));
  let fondo = (point.x - from.x) * x + (point.z - from.z) * z;
  if (fondo >= minimo) return;
  if (ancla) {
    const mano = ancla.name?.endsWith('Middle1') ? ancla.parent : ancla;
    if (mano?.parent?.getWorldPosition) {
      mano.parent.getWorldPosition(antebrazo);
      const tramo = (antebrazo.x - point.x) * x + (antebrazo.z - point.z) * z;
      if (tramo > .001) {
        const k = Math.min(1, (minimo - fondo) / tramo);
        point.lerp(antebrazo, k);
        fondo += tramo * k;
      }
    }
  }
  point.x += x * (minimo - fondo);
  point.z += z * (minimo - fondo);
}

export function apuntarPuno(attack, from, target) {
  if (attack?.weapon !== 'punos') return;
  if (!target?.character?.pecho || target.root?.matrixWorldAutoUpdate === false) {
    attack.contact = null;
    return;
  }
  const point = attack.contact ?? new Vector3();
  // Si el rival ya cubre ese lado, el puño se detiene en el antebrazo
  // que queda enfrente. La misma comprobación decide el bloqueo al tocar.
  if (target.guardia?.cubre?.(target, from)) {
    const izq = target.character.anclaGolpe?.('L', 'punos'), der = target.character.anclaGolpe?.('R', 'punos');
    if (izq && der) {
      izq.getWorldPosition(point);
      der.getWorldPosition(otra);
      // El brazo adelantado cambia con la pose, la talla y el perfil del personaje.
      const dx = from.x - target.position.x, dz = from.z - target.position.z;
      const derecha = (otra.x - point.x) * dx + (otra.z - point.z) * dz > 0;
      if (derecha) point.copy(otra);
      point.y -= .065;
      const h = .042 / Math.hypot(dx, dz);
      point.x += h * dx;
      point.z += h * dz;
      recogerContacto(point, from, target.position, derecha ? der : izq);
      attack.contact = point;
      return;
    }
  }
  if (!target.character.pecho(point)) { attack.contact = null; return; }
  const step = attack.step;
  if (target.character.eyePosition?.(eye)) {
    point.lerp(eye, step === 0 ? .17 : step === 1 ? .76 : .36);
  }
  const dx = point.x - from.x, dz = point.z - from.z;
  const reach = Math.hypot(dx, dz);
  // La referencia del pecho está dentro del cuerpo. El nudillo termina en la cara exterior de la ropa.
  const trim = Math.min(.4, (step === 1 ? .055 : .145) / Math.max(.001, reach));
  point.x -= dx * trim;
  point.z -= dz * trim;
  recogerContacto(point, from, target.position);
  attack.contact = point;
}

const toward = new Vector3(), wrist = new Vector3(), finger = new Vector3(), aim = new Vector3();
const shoulder = new Vector3(), elbow = new Vector3();
const hip = new Vector3(), knee = new Vector3();
const rotation = new Quaternion(), local = new Quaternion();
const smooth = MathUtils.smoothstep;

// Antes de responder carga una pierna. Al cubrirse, la cintura amortigua el lado
// que recibió el contacto sin arrastrar el pie de apoyo ni mover la raíz física.
export function apoyarDefensa(pose, movement) {
  const aviso = movement.avisoPuno || 0;
  const impacto = (movement.guardImpact || 0) * (movement.guardWeight || 0);
  if (!(aviso || impacto) || !pose.joints.hips || !pose.active) return;
  const lado = (aviso ? movement.guardSide : movement.guardHitSide) || 0;
  const balance = aviso * (lado || -.55) - impacto * lado;
  const peso = aviso + impacto;
  const forward = pose._forward.set(0, 0, 1).applyQuaternion(pose._frameQ);
  const side = pose._side.set(1, 0, 0).applyQuaternion(pose._frameQ);
  for (const leg of pose._legs) leg.foot?.getWorldPosition(leg.clip);
  const back = .036 * aviso + .08 * impacto;
  pose._shiftHips(.065 * side.x * balance - forward.x * back, -.049 * peso,
    .065 * side.z * balance - forward.z * back);
  pose._rotate('hips', .034 * aviso, .105 * balance, -.035 * balance);
  for (const leg of pose._legs) {
    if (!leg.foot) continue;
    // La zancada de costado se abre sobre el eje del paso, con ambos pies mirando al rival.
    if (aviso && lado && pose.frame) {
      leg.clip.subVectors(leg.clip, pose.frame.getWorldPosition(toward));
      const paso = leg.clip.dot(forward), ancho = leg.clip.dot(side) * leg.side;
      const apertura = leg.side * paso * (movement.guardBacking ? -lado : lado);
      leg.clip.add(toward).addScaledVector(forward, paso * (Math.sqrt(Math.max(0, 1 - lado * lado)) - 1) * aviso)
        .addScaledVector(side, leg.side * (Math.max(.085, ancho + apertura) - ancho) * aviso);
    }
    pose._legTo(leg, leg.clip.y, 1, 0, leg.clip, 1, smooth(peso, 0, .32));
  }
}

/** Se aplica sobre el clip o el golpe procedural antes de apoyar las suelas. ActionPose ya guardó
 * esta pose, de modo que ni un golpe cancelado ni una transición de modelo acumulan desplazamientos. */
export function apoyarPuno(pose, attack, speed, hands) {
  const goal = attack.contact, p = attack.progress, j = pose.joints;
  if (!goal || !j.hips || !pose.active) return;
  const windup = attack.phase === 'windup', recovery = attack.phase === 'recovery';
  const base = windup ? smooth(p, .08, .98) : recovery ? 1 - smooth(p, 0, CHAIN_AT) : 1;
  const hit = windup ? smooth(p, .52, 1) : recovery ? 1 - smooth(p, 0, CHAIN_AT) : 1;
  if (!base) return;
  const leg = pose._legs[attack.step === 1 ? 1 : 0];
  if (!(leg.hand || hands?.[leg.name]) || !j[leg.arm] || !j[leg.foreArm]) return;
  const forward = pose._forward.set(0, 0, 1).applyQuaternion(pose._frameQ);
  const side = pose._side.set(1, 0, 0).applyQuaternion(pose._frameQ);
  j.hips.getWorldPosition(toward);
  toward.subVectors(goal, toward).setY(0);
  const d = toward.length();
  if (d < .08 || d > 2.1 || toward.dot(forward) <= 0) return;
  toward.multiplyScalar(1 / d);
  const yaw = Math.atan2(toward.dot(side), toward.dot(forward));
  // Un personaje bajo necesita cargar más peso sobre la pierna delantera.
  // La referencia es su propio brazo en el mundo, incluida la escala del modelo.
  j[leg.arm].getWorldPosition(shoulder);
  j[leg.foreArm].getWorldPosition(elbow);
  const hand = leg.hand ?? hands[leg.name];
  hand.getWorldPosition(wrist);
  const nudillo = pose.overlayBones.get(hand.name + 'Middle1');
  const largo = shoulder.distanceTo(elbow) + elbow.distanceTo(wrist) +
    (nudillo ? nudillo.getWorldPosition(finger).distanceTo(wrist) : 0);
  const falta = shoulder.distanceTo(goal) - largo;
  const impulso = (d - .72) * .72 + (attack.step === 2 ? .09 : attack.step === 0 ? .05 : 0);
  // A corta distancia recoge el peso sobre el apoyo trasero. Dar otro paso
  // por el mero hecho de extender la mano adelantaría la rodilla entre los dos.
  const corto = 1 - smooth(d, .22, .54);
  const amount = MathUtils.clamp(Math.max(impulso, falta), .025, .44) * (1 - .8 * corto);
  const salida = SALIDA_PUNO[attack.resultado];
  const cede = salida ? salida.carga * pesoSalida(attack) : 0;
  let load = (amount - .067 * corto) * base + .62 * cede;
  const drop = (.035 + amount * amount * .73 + .019 * corto) * base;
  const stand = 1 - smooth(speed, .25, 2), planted = Math.max(attack.pasoDado || 0, corto) * stand;
  for (const foot of pose._legs) {
    if (!foot.foot) continue;
    foot.foot.getWorldPosition(foot.clip);
    if (!planted || !j[foot.upLeg] || !j[foot.lowLeg]) continue;
    // Con las plantas quietas, la pierna más estirada limita el viaje de la cadera.
    // Mismo límite que el solucionador de rodilla, medido sobre el modelo con su escala.
    j[foot.upLeg].getWorldPosition(hip);
    j[foot.lowLeg].getWorldPosition(knee);
    const largo = .998 * (hip.distanceTo(knee) + knee.distanceTo(foot.clip));
    hip.sub(foot.clip);
    const lateral = hip.x * toward.z - hip.z * toward.x;
    const limite = Math.sqrt(Math.max(0, largo * largo - (hip.y - drop) ** 2 - lateral * lateral)) - hip.dot(toward);
    if (load > limite) load += (Math.max(0, limite) - load) * planted;
  }
  pose._shiftHips(toward.x * load, -drop, toward.z * load);
  for (const foot of pose._legs) {
    if (!foot.foot) continue;
    const plant = foot.side === 1 ? (stand - planted) * (.11 + amount * .48) : 0;
    foot.clip.addScaledVector(toward, plant * base);
    foot.clip.y += Math.sin(Math.PI * base) * plant * .18;
    const giro = planted + (1 - planted) * smooth(base, 0, .4);
    pose._legTo(foot, foot.clip.y, 1, 0, foot.clip, .55 + .45 * stand, giro);
  }
  const lean = (.045 + amount * .41 - .083 * corto) * base + (attack.step === 1 ? cede * .58 : 0);
  const turn = MathUtils.clamp(yaw, -.83, .83) * base;
  if (j.lowerSpine || j.spine) rotateInFrame(pose.frame, j.lowerSpine ?? j.spine, lean, turn, 0);
  if (j.neck) rotateInFrame(pose.frame, j.neck, -lean * .74, yaw * .12 * base, 0);
  return hit;
}

// Después de corregir la altura de los zapatos, así el ajuste al piso no cambia el punto del golpe.
export function ajustarNudillos(pose, attack, hit, hands) {
  const leg = pose._legs[attack.step === 1 ? 1 : 0];
  const goal = aim.copy(attack.contact), salida = SALIDA_PUNO[attack.resultado];
  if (salida) {
    const peso = pesoSalida(attack);
    toward.set(salida.lado * (attack.desvio || 1), -salida.baja, salida.avance).applyQuaternion(pose._frameQ);
    goal.addScaledVector(toward, peso);
  }
  const hand = leg.hand ?? hands[leg.name], j = pose.joints;
  // La última falange no se estira. La distancia muñeca–nudillo se suma al antebrazo al resolver el codo.
  const knuckle = pose.overlayBones.get(hand.name + 'Middle1');
  const extra = knuckle ? knuckle.getWorldPosition(finger).distanceTo(hand.getWorldPosition(wrist)) : 0;
  pose._armTo(leg, goal, hit, extra, attack.step === 2 ? 1.65 : .48, hand);
  if (extra < .001) return;
  hand.getWorldPosition(wrist);
  knuckle.getWorldPosition(finger).sub(wrist).normalize();
  j[leg.foreArm].getWorldPosition(aim).sub(wrist).normalize().negate();
  rotation.setFromUnitVectors(finger, aim);
  hand.getWorldQuaternion(local).premultiply(rotation);
  local.premultiply(hand.parent.getWorldQuaternion(rotation).invert());
  hand.quaternion.slerp(local, hit);
}
