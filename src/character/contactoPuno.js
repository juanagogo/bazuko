// Un contacto en coordenadas del mundo, sin guardar al rival ni alterar la posición de juego.
// La preparación solo anticipa. Al conectar, MeleeCombat valida de nuevo distancia, arco y paredes.
import { MathUtils, Quaternion, Vector3 } from 'three';
import { rotateInFrame } from './melee.js';
import { CHAIN_AT } from '../data/weapons.js';

const eye = new Vector3(), otra = new Vector3();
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
      if ((otra.x - point.x) * dx + (otra.z - point.z) * dz > 0) point.copy(otra);
      point.y -= .065;
      const h = .042 / Math.hypot(dx, dz);
      point.x += h * dx;
      point.z += h * dz;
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
  attack.contact = point;
}

const toward = new Vector3(), wrist = new Vector3(), finger = new Vector3(), aim = new Vector3();
const shoulder = new Vector3(), elbow = new Vector3();
const rotation = new Quaternion(), local = new Quaternion();
const smooth = MathUtils.smoothstep;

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
  const amount = MathUtils.clamp(Math.max(impulso, falta), .025, .44);
  const load = amount * base, drop = (.035 + amount * amount * .73) * base;
  const stand = 1 - smooth(speed, .25, 2);
  for (const foot of pose._legs) foot.foot?.getWorldPosition(foot.clip);
  pose._shiftHips(toward.x * load, -drop, toward.z * load);
  for (const foot of pose._legs) {
    if (!foot.foot) continue;
    const plant = foot.side === 1 ? stand * (.11 + amount * .48) : 0;
    foot.clip.addScaledVector(toward, plant * base);
    foot.clip.y += Math.sin(Math.PI * base) * plant * .18;
    pose._legTo(foot, foot.clip.y, 1, 0, foot.clip, .55 + .45 * stand, smooth(base, 0, .4));
  }
  const lean = (.045 + amount * .41) * base;
  const turn = MathUtils.clamp(yaw, -.83, .83) * base;
  if (j.lowerSpine || j.spine) rotateInFrame(pose.frame, j.lowerSpine ?? j.spine, lean, turn, 0);
  if (j.neck) rotateInFrame(pose.frame, j.neck, -lean * .74, yaw * .12 * base, 0);
  return hit;
}

// Después de corregir la altura de los zapatos, así el ajuste al piso no cambia el punto del golpe.
export function ajustarNudillos(pose, attack, hit, hands) {
  const goal = attack.contact, leg = pose._legs[attack.step === 1 ? 1 : 0];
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
