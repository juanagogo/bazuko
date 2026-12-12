import { MathUtils } from 'three';

const { clamp, smoothstep } = MathUtils;

/** La capa de contacto se quita antes del siguiente clip, igual que al agarrar una manija. */
export function fitDogPet(rig, { side, target, weight, stroke, phase }) {
  if (!rig || rig.active || weight <= 0 || rig.handProps.some(prop => prop.mesh.visible)) return;
  const { action, short, legs, bodyQ, worldQ, parentQ, barQ, offset, scale, goal } = rig;
  const joints = action.joints;
  const arm = legs[side > 0 ? 0 : 1], free = legs[side > 0 ? 1 : 0];
  if (!arm.hand || !arm.elbow || !arm.shoulder || !joints.hips) return;
  rig.beginStanding();
  for (const leg of legs) leg.foot.getWorldPosition(leg.planted);
  const wrist = arm.wristTarget.copy(target);
  arm.hand.getWorldScale(scale);
  if (short) {
    // En el liviano la mano es una esfera en el extremo del antebrazo.
    wrist.y += .065 * scale.y - .004 * Math.abs(stroke);
  } else {
    // Mismo marco de la palma usado por el manubrio, ahora con la mano
    // abierta y los dedos ligeramente curvados sobre el otro lado de la cabeza.
    barQ.setFromEuler(rig.euler.set(-.26 - .025 * stroke, side * .24, 0, 'YXZ'))
      .premultiply(bodyQ).multiply(rig.grips[arm.name]);
    const middle = arm.hand.children.find(b => /HandMiddle1$/.test(b.name));
    wrist.sub(offset.copy(middle.position).multiply(scale).applyQuaternion(barQ));
    wrist.y += .27 * offset.length();
  }
  const shoulder = arm.shoulder.getWorldPosition(rig.shoulder);
  arm.elbow.getWorldPosition(rig.elbow);
  const length = shoulder.distanceTo(rig.elbow) + rig.elbow.distanceTo(arm.hand.getWorldPosition(rig.offset));
  const height = shoulder.y - wrist.y;
  const lean = clamp((short ? .29 : .5) + (height - .35) * .85, .26, 1.05);
  const spine = joints.lowerSpine ?? joints.spine;
  rig.lean.setFromAxisAngle(action._side, lean * weight);
  rig.orient(spine, spine.getWorldQuaternion(worldQ).premultiply(rig.lean));
  // La cadera cede solo lo que falte para llegar con el codo aún doblado.
  // Se conserva la posición de los dos tobillos, también sobre un escalón.
  if (!short) {
    const back = -clamp((height - .32) * .37, .015, .145) * weight;
    action._shiftHips(action._forward.x * back, 0, action._forward.z * back);
  }
  arm.shoulder.getWorldPosition(shoulder);
  const dx = shoulder.x - wrist.x, dz = shoulder.z - wrist.z;
  const vertical = Math.sqrt(Math.max(0, (.93 * length) ** 2 - weight * (dx * dx + dz * dz)));
  const drop = clamp(shoulder.y - wrist.y - vertical, short ? 0 : .055, short ? .22 : .48) * weight;
  action._shiftHips(0, -drop, 0);
  for (const leg of legs) action._legTo(leg, leg.planted.y, 1, 0, leg.planted);
  // La mirada se queda en el perro. El brazo libre se apoya junto al muslo.
  const look = clamp(.86 - lean, -.12, .52);
  rig.lean.setFromEuler(rig.euler.set(look * weight, side * .32 * weight, -side * .08 * weight));
  joints.head.quaternion.multiply(rig.lean);
  free.foot.getWorldPosition(goal).addScaledVector(action._forward, .13).addScaledVector(action._side, -side * .13);
  goal.y += short ? .39 : .56;
  action._armTo(free, goal, weight);
  // Llegada y retirada en arco por encima del hocico.
  const lift = smoothstep(phase, 0, .4);
  const reach = smoothstep(phase, .25, .58);
  const bend = smoothstep(phase, 0, .14);
  goal.copy(wrist).addScaledVector(action._side, side * (short ? .215 : .18)).addScaledVector(action._forward, short ? -.29 : -.24);
  goal.y += short ? .098 : .155;
  wrist.lerp(offset.lerp(goal, lift), 1 - reach);
  if (short) {
    // La manga del liviano es casi tan ancha como su palma. Cuando el
    // perro es alto, el codo se abre por encima de la oreja y la visera.
    offset.copy(action._forward);
    action._forward.addScaledVector(action._side, -side * 1.4);
    action._forward.y -= 2.4 * smoothstep(target.y - shoulder.y, -.28, .09);
    action._armTo(arm, wrist, bend);
    action._forward.copy(offset);
  } else action._armTo(arm, wrist, bend, 0, .78);
  if (short) return;
  arm.hand.quaternion.slerp(arm.hand.parent.getWorldQuaternion(parentQ).invert().multiply(barQ), lift);
  for (const { bone, finger, bind } of rig.slots) {
    if (finger && bone.name.startsWith(arm.hand.name)) {
      bone.quaternion.slerp(worldQ.copy(bind).slerp(finger, .08), lift);
      if (bone.name.endsWith('Thumb1')) {
        rig.lean.setFromAxisAngle(action._forward, -side * .52 * lift);
        rig.orient(bone, bone.getWorldQuaternion(worldQ).premultiply(rig.lean));
      }
    }
  }
}
