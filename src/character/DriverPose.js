import { Quaternion, Vector3 } from 'three';
import { criticalSpring, spring } from './springs.js';

const limit = (x, k = 1) => Math.max(-k, Math.min(k, x));
const up = new Vector3(0, 1, 0), side = new Vector3(1, 0, 0), front = new Vector3(0, 0, 1);

/**
 * La misma instancia que caminaba ocupa el soporte del conductor. No se mueve el grupo
 * del jugador ni se crea otro esqueleto. Se aprovechan los puños y el IK de la bicicleta.
 * En la carrocería +X apunta al frente y -Z al lado del conductor.
 */
export class DriverPose {
  constructor(inst, seat, model, scale) {
    this.inst = inst;
    this.seat = seat;
    this.rig = inst.bicyclePose;
    // El pulgar se opone al resto del puño y los dedos de los extremos rodean el aro sin cruzarse.
    const fists = this.rig.action.fists;
    const closed = new Map([...(fists?.L ?? []), ...(fists?.R ?? [])].map(({ name, rotation }) => [name, rotation]));
    this.bind = this.rig.slots.map(({ bone, bind, finger }) => {
      const pose = closed.get(bone.name);
      if (!pose) return finger ?? bind;
      const amount = /Thumb/.test(bone.name) ? .32 : /Index1$|Pinky1$/.test(bone.name) ? .58 : .81;
      return bind.clone().slerp(pose, amount);
    });
    this.cabin = model.interior;
    this.pitch = spring();
    this.bank = spring();
    this.look = spring();
    this.time = 0;
    this.speed = null;
    this.axis = new Quaternion();
    this.rim = new Quaternion();
    const { root } = inst;
    this.home = root.parent;
    this.position = root.position.clone();
    this.rotation = root.quaternion.clone();
    this.scale = root.scale.clone();
    this.hidden = [];
    this.rig.restore();
    for (const item of [inst.carrySack?.mesh, ...this.rig.handProps.map(p => p.mesh),
      inst.weapon?.object, inst.cigarette?.object, inst.basucoProps?.pipe?.object, inst.basucoProps?.lighter?.object]) {
      if (!item?.visible) continue;
      this.hidden.push(item);
      item.visible = false;
    }
    seat.add(root);
    root.quaternion.setFromAxisAngle(up, Math.PI / 2);
    root.position.set(0, 0, 0);
    const { floor, seat: x, dash } = this.cabin;
    const { wheel } = model;
    // El panorámico del SUV comienza junto a la frente. Se baja la posición de conducción
    // para dejar margen al pelo y al gesto de frenada. En los sedanes se adelanta la silla.
    const sloped = model.id === 'suv';
    const seatX = Math.max(x - .055, dash - (sloped ? .708 : .65));
    this.hips = new Vector3(seatX - seat.position.x, floor + (sloped ? .225 : .25), Math.max(0, wheel.z - seat.position.z));
    this.wheel = new Vector3(wheel.x - seat.position.x, wheel.y, wheel.z - seat.position.z);
    this.wheelTilt = wheel.tilt;
    this.radius = wheel.radius;
    // En el modelo importado el pelo y la cabeza se expresan en los ejes del cuerpo en reposo.
    // Se miden una sola vez para sentarlo bajo el forro del techo, también en el sedán bajo.
    let crown = 0;
    this.layers = [];
    root.traverse(mesh => {
      if (!mesh.isMesh || !mesh.visible) return;
      if (mesh.material.transparent) {
        // Barba, pestañas y mechones se componen dentro de la cabina antes del tintado del cristal.
        this.layers.push({ mesh, order: mesh.renderOrder });
        mesh.renderOrder = -1;
      }
      if (!mesh.isSkinnedMesh) return;
      const geo = mesh.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      crown = Math.max(crown, geo.boundingBox.max.y);
    });
    const hip = inst.bodySource.getObjectByName(this.rig.action.joints.hips.name);
    const pelvis = hip.getWorldPosition(this.rig.goal).y;
    const height = Math.max(.67, crown - pelvis);
    const clearance = sloped ? .084 : model.id === 'citadino' ? .05 : .022;
    const fit = Math.min(scale.y, (model.driver.h - this.hips.y - clearance) / height);
    root.scale.setScalar(fit);
    this.hands = this.rig.legs.map(leg => {
      // El eje de los nudillos acompaña la curvatura y el pulgar reposa dentro del aro de 32 mm.
      const grip = new Quaternion().setFromAxisAngle(up, -.23 * leg.side).multiply(this.rig.grips[leg.name]);
      const offset = this.rig.grips.centers[leg.name].clone().multiply(leg.hand.getWorldScale(this.rig.scale)).applyQuaternion(grip);
      offset.y += .007;
      offset.z -= .007;
      return { leg, grip, offset, orientation: new Quaternion(), reach: leg.elbow.position.length() + leg.hand.position.length() };
    });
  }

  leave() {
    this.rig.restore();
    const root = this.inst.root;
    this.home.add(root);
    root.position.copy(this.position);
    root.quaternion.copy(this.rotation);
    root.scale.copy(this.scale);
    for (const item of this.hidden) item.visible = true;
    for (const { mesh, order } of this.layers) mesh.renderOrder = order;
    this.seat.children[0].visible = true;
  }

  update(dt, car, speed, impact) {
    const rig = this.rig, action = rig.action, j = action.joints;
    const h = Math.max(0, Math.min(.1, dt));
    const acceleration = h && this.speed !== null ? (speed - this.speed) / h : 0;
    this.speed = speed;
    this.time += h;
    const steer = limit(car._steering || 0, .54);
    const gaze = criticalSpring(this.look, limit(steer * 1.4, .47) + (speed < -.5 ? -.28 : 0), 17, h);
    const lateral = limit(speed * speed * Math.tan(steer) / (car.vehicle.wheelbase * 8));
    let pitch = criticalSpring(this.pitch, -limit(acceleration / 8) * .092, 15, h);
    let bank = criticalSpring(this.bank, lateral * .095, 16, h);
    // La normal del choque viene del mundo. El tronco sigue el impulso y vuelve al respaldo.
    let jolt = 0;
    if (impact && impact.t < .6) {
      jolt = Math.sqrt(impact.fuerza) * Math.sin(24 * impact.t) * Math.exp(-7 * impact.t);
      const yaw = car.group.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
      pitch -= .39 * jolt * (impact.nx * c - impact.nz * s);
      bank -= .32 * jolt * (impact.nx * s + impact.nz * c);
    }
    rig.beginStanding();
    for (let i = 0; i < rig.slots.length; i++) rig.slots[i].bone.quaternion.copy(this.bind[i]);
    this.seat.localToWorld(rig.goal.copy(this.hips));
    j.hips.position.copy(j.hips.parent.worldToLocal(rig.goal));
    rig.tilt(j.hips, -.11);
    pitch = Math.max(-.1, pitch); // el respaldo frena el retroceso
    bank = limit(bank, .145);
    // Se calcula el alcance antes de la frenada para que esta no quede anulada en los brazos cortos.
    this.torso(Math.min(pitch, 0), gaze, bank);
    this.rim.copy(rig.bodyQ).multiply(this.axis.setFromAxisAngle(side, -this.wheelTilt));
    let gap = 0;
    for (const hand of this.hands) {
      this.aimHand(hand, car.steeringWheelTurn);
      const { shoulder, wristTarget } = hand.leg;
      const distance = shoulder.getWorldPosition(rig.shoulder).distanceTo(wristTarget);
      gap = Math.max(gap, distance - hand.reach * this.inst.root.scale.y * .97);
    }
    // Con brazos cortos el hombro acompaña el giro antes de que el codo quede extendido.
    if (gap > 0 || pitch > 0) this.torso(Math.min(.34, pitch + Math.min(.23, gap * 4)), gaze, bank);
    rig.tilt(j.neck, .04 + pitch, gaze * .55);
    rig.tilt(j.head, .04 + pitch * .72 + .14 * Math.abs(jolt), gaze);
    action._rotate('head', 0, 0, -.4 * bank);
    for (const { leg, orientation } of this.hands) {
      action._armTo(leg, leg.wristTarget, 1, 0, .35);
      rig.orient(leg.hand, orientation);
      // Rodillas bajo el tablero y pie derecho encima del pedal, dentro del piso del carro.
      rig.goal.set(this.wheel.x + .235, this.cabin.floor + .035, this.hips.z - leg.side * .11);
      this.seat.localToWorld(rig.goal);
      action._legTo(leg, rig.goal.y, 1, 0, rig.goal);
      // Al pisar el freno hasta el fondo la punta se queda a ras del piso.
      rig.tilt(leg.foot, -.24 + (leg.side < 0 ? Math.min(.24, pitch) : 0), leg.side * .065);
    }
    this.inst.face?.update(h, null, gaze * 1.8, false, 0, Math.abs(jolt) > .27);
  }

  torso(pitch, gaze, bank) {
    const rig = this.rig, j = rig.action.joints;
    rig.tilt(j.lowerSpine, -.14 + pitch * .65);
    rig.tilt(j.midSpine, -.1 + pitch * .82, gaze * .07);
    rig.tilt(j.spine, -.045 + pitch + .013 * Math.sin(this.time * 2.1), gaze * .14);
    rig.action._rotate('lowerSpine', 0, 0, bank);
  }

  aimHand({ leg, orientation, grip, offset }, turn) {
    const { rig, radius, wheelTilt } = this, k = leg.side;
    // Las dos manos recorren el mismo aro inclinado. El centro del agarre está entre los dedos.
    const angle = k * .28 - turn;
    const rise = radius * Math.sin(angle) * k;
    rig.goal.set(-Math.sin(wheelTilt) * rise, Math.cos(wheelTilt) * rise, -k * radius * Math.cos(angle));
    this.seat.localToWorld(leg.wristTarget.copy(this.wheel).add(rig.goal));
    rig.barQ.copy(this.rim).multiply(this.axis.setFromAxisAngle(front, angle - k * Math.PI / 2));
    // La mano de arriba rueda más sobre el aro. Las dos muñecas se alinean con el antebrazo
    // sin perder el punto de contacto, también al virar a tope en el puesto más corto.
    const high = k * turn < 0;
    rig.barQ.multiply(this.axis.setFromAxisAngle(side, -Math.abs(turn) * (high ? .57 : .20)));
    rig.barQ.multiply(this.axis.setFromAxisAngle(up, turn * (high ? .36 : .54)));
    orientation.copy(rig.barQ).multiply(grip);
    rig.offset.copy(offset).applyQuaternion(rig.barQ);
    leg.wristTarget.sub(rig.offset);
  }
}

export function seatDriver(inst, seat, car, scale) {
  const model = car.driverCabin;
  if (!inst?.bicyclePose?.grips || !model?.interior || !seat?.visible) return null;
  return new DriverPose(inst, seat, model, scale);
}
