import { MathUtils, Quaternion, Vector3 } from 'three';
import { CabinFit, handleWeight, seatPosition } from './DriverPose.js';

const { lerp, smoothstep } = MathUtils;
const forward = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);

// El grupo del jugador mantiene su talla y su trayectoria físicas. Solo cambia
// la escala del marco visual, hasta coincidir con la que usará el conductor.
function fitFrame(rig, tr, q, inst) {
  const { action } = rig, { frame } = action, { car } = tr;
  if (tr.boarding?.frame !== frame) {
    const fit = new CabinFit(inst, rig, car.driverCabin, frame.parent.scale);
    const target = new Vector3().setScalar(fit.height).divide(frame.parent.scale);
    tr.boarding = { frame, fit, target, scale: frame.scale.clone(), rotation: new Quaternion() };
  }
  const state = rig.boarding = tr.boarding;
  frame.scale.lerpVectors(state.scale, state.target, smoothstep(q, .12, .64));
  state.fit.setLayers(true);
  const facing = car.vehicle.bodyVisual.getWorldQuaternion(state.rotation).multiply(forward);
  rig.bodyQ.slerp(facing, smoothstep(q, .55, .94));
  action._forward.set(0, 0, 1).applyQuaternion(rig.bodyQ);
  action._side.set(1, 0, 0).applyQuaternion(rig.bodyQ);
  action._frameQ.copy(rig.bodyQ);
  return state.fit;
}

/**
 * Recorrido del cuerpo en el marco del carro. La pierna que da hacia la silla
 * pasa primero. La exterior sigue sosteniendo el peso hasta bajar la cadera.
 * El mismo recorrido, en sentido inverso, sirve al bajar del vehículo.
 */
export function fitBoarding(rig, tr, progress, inst) {
  const { car, puerta } = tr;
  const model = car.driverCabin;
  if (!rig || !model || !puerta || !rig.action.joints.hips) return;
  const { wheel } = model, { lado, borde } = puerta;
  const { action, goal, offset } = rig, j = action.joints;
  const body = car.vehicle.bodyVisual;
  const q = MathUtils.clamp(progress, 0, 1);
  const amount = smoothstep(q, 0, .23);
  if (amount <= 0) return;
  const outside = tr.pieExterior ??= new Vector3();
  body.worldToLocal(outside.copy(tr.retiro ?? tr.to));
  const seat = tr.silla ??= seatPosition(model, new Vector3(), rig.short);
  const across = tr.cruce ?? 1;
  const seatZ = lerp(seat.z, lado * Math.abs(seat.z), across);
  const stretch = Math.sin(across * Math.PI);
  const inward = smoothstep(q, .18, .92), seated = smoothstep(q, .68, 1);
  const sill = car.width * .5;
  const bend = Math.sin(q * Math.PI);

  // El primer cuadro conserva la pose que acababa de jalar el pestillo, incluidos
  // los dedos. El último al bajar empata con la zancada que va a continuación.
  const blend = amount < 1;
  if (blend) {
    if (tr.esqueleto !== rig) {
      tr.esqueleto = rig;
      tr.origen = rig.slots.map(({ bone }) => bone.quaternion.clone());
      tr.cadera = new Vector3();
    }
    tr.cadera.copy(j.hips.position);
    for (let i = 0; i < rig.slots.length; i++) tr.origen[i].copy(rig.slots[i].bone.quaternion);
  }
  rig.beginStanding();
  rig.handContact = true;
  const fit = fitFrame(rig, tr, q, inst);
  const driving = seated * (lado < 0 ? 1 : 1 - smoothstep(across, 0, .42));
  const pull = handleWeight(puerta) * smoothstep(across, .26, .95);
  if (fit.bind && seated) {
    for (let i = 0; i < rig.slots.length; i++) rig.slots[i].bone.quaternion.slerp(fit.bind[i], seated);
  }
  for (const prop of rig.handProps) {
    prop.visible = prop.mesh.visible;
    prop.mesh.visible = false;
  }
  // Primero se sienta de lado, agachando la cabeza bajo el borde del techo.
  goal.set(lerp(outside.x, borde + .235, smoothstep(q, .03, .48)),
    lerp(outside.y + (rig.short ? .825 : .92), seat.y, smoothstep(q, .055, .58)) - .064 * bend,
    lerp(outside.z, lado * (sill + .035), smoothstep(q, .12, .61)));
  goal.x = lerp(goal.x, seat.x, inward) - .04 * stretch;
  if (rig.short) goal.x -= (rig.wideBrim ? .13 : .065) * bend;
  goal.z = lerp(goal.z, seatZ, smoothstep(q, .49, .96));
  goal.y += .012 * stretch;
  j.hips.position.copy(j.hips.parent.worldToLocal(body.localToWorld(goal)));
  rig.tilt(j.hips, -.11 * inward);
  const pitch = (rig.short ? .30 : .67) * bend + .22 * stretch + (rig.short ? 0 : .11 * pull * seated);
  const twist = lado * (.21 * bend + .30 * stretch);
  rig.tilt(j.lowerSpine, pitch * .70 - .14 * seated, twist * .38);
  rig.tilt(j.midSpine, pitch * .85 - .10 * seated, twist * .62);
  rig.tilt(j.spine, pitch - .045 * seated, twist);
  rig.tilt(j.neck, .29 * bend + .04 + .21 * stretch, twist);
  rig.tilt(j.head, .23 * bend + .04 + .19 * stretch, twist * 1.3);

  fit.alignRim();
  const inwardSign = lado < 0 ? 1 : 1 - 2 * across;
  for (let i = 0; i < rig.legs.length; i++) {
    const leg = rig.legs[i];
    const outer = leg.side === -lado;
    // La punta salva el estribo antes de girar hacia el pedal. En el sardinel
    // la referencia de la calle no coincide necesariamente con el piso del carro.
    const step = outer ? smoothstep(q, .45, .995) : smoothstep(q, .02, .86);
    const raise = outer ? smoothstep(q, .54, .99) : step;
    const lift = Math.sin(raise * Math.PI);
    const ankle = rig.short ? .101 : .09;
    const support = lerp(outside.x, Math.max(outside.x, borde - .075), smoothstep(q, .02, .36));
    goal.set(lerp(support + (outer ? .02 : .09), fit.pedalX, step),
      lerp(outside.y + ankle, fit.pedalY, raise) + lift * (outer ? .34 : .255),
      lerp(outside.z + lado * (outer ? .02 : -.126), seatZ + fit.pedalShift * inwardSign - leg.side * fit.pedalHalfWidth, step));
    goal.y += .016 * stretch;
    goal.x = Math.min(goal.x, lerp(borde + .57, fit.pedalX, smoothstep(step, .38, 1)));
    body.localToWorld(goal);
    // Cuando el tobillo cruza a la altura de la cadera, usar solo el frente
    // como guía de la rodilla puede invertir el plano de flexión.
    // Mientras el cuerpo pivota hacia la calle, el pie que sigue adentro
    // conserva la rodilla orientada hacia el tablero.
    offset.copy(action._forward);
    const h = car.group.rotation.y;
    const orient = smoothstep(q, .04, outer ? .56 : .26);
    action._forward.set(lerp(offset.x, Math.cos(h), orient), .79 * smoothstep(step, 0, .46),
      lerp(offset.z, -Math.sin(h), orient)).lerp(offset, seated);
    const knee = fit.knee * leg.side * (1 + 3 * bend + .85 * stretch) - fit.kneeShift * inwardSign * seated;
    action._forward.addScaledVector(action._side, knee * step);
    action._legTo(leg, goal.y, 1, 0, goal);
    action._forward.copy(offset);
    if (leg.foot) rig.tilt(leg.foot, lerp(-.24, fit.pedalPitch, seated) * step + .215 * lift, leg.side * .065);
    if (!leg.hand) continue;

    // La mano interior busca el volante. La otra toma el apoyabrazos para jalar la puerta.
    const hand = fit.hands?.[i];
    if (hand && driving) fit.aimHand(hand, car.steeringWheelTurn ?? 0, body);
    // La mano se recoge frente al pecho al soltar la manija. Al terminar de
    // girar el cuerpo, el puño avanza sobre el lado correspondiente del aro.
    const reach = rig.short ? .125 : .22 + .075 * (1 - smoothstep(q, .35, .55));
    goal.set(wheel.x - reach - .10 * stretch, wheel.y + .03, seatZ - leg.side * wheel.radius);
    body.localToWorld(goal);
    if (hand) goal.lerp(leg.wristTarget, driving);
    if (outer) goal.lerp(puerta.tirador(offset), pull);
    else if (tr.kind === 'enter') goal.lerp(car.driverDoorHandle(offset, lado), 1 - smoothstep(q, .075, .48));
    // Dejar el volante antes de girarse para salir. Al hacerlo después, el brazo atravesaba el asiento.
    const hold = tr.kind === 'exit' ? smoothstep(q, outer ? .13 : .47, outer ? .38 : .76) : 1;
    action._armTo(leg, goal, hold, 0, .45 - .1 * seated);
    if (rig.grips) {
      rig.worldQ.copy(rig.bodyQ).multiply(rig.grips[leg.name]);
      if (hand) rig.worldQ.slerp(hand.orientation, outer ? driving * (1 - pull) : driving);
      rig.orient(leg.hand, leg.hand.getWorldQuaternion(rig.barQ).slerp(rig.worldQ, hold));
    }
  }
  for (const { bone, finger } of rig.slots) if (finger) bone.quaternion.slerp(finger, .74 * (1 - seated));
  if (blend) {
    j.hips.position.lerp(tr.cadera, 1 - amount);
    for (let i = 0; i < rig.slots.length; i++) rig.slots[i].bone.quaternion.slerp(tr.origen[i], 1 - amount);
  }
}
