import { MathUtils, Quaternion, Vector3 } from 'three';
import { criticalSpring, spring } from './springs.js';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';

const limit = (x, k = 1) => Math.max(-k, Math.min(k, x));
const { smoothstep } = MathUtils;
const up = new Vector3(0, 1, 0), side = new Vector3(1, 0, 0), front = new Vector3(0, 0, 1);
const seatHeight = model => model.interior.floor + (model.id === 'suv' ? .225 : .25);
// Distancia longitudinal del tobillo al tablero en las cabinas de fondo corto.
const pedalSetback = { buseta: .29, cajaSetentera: .236, pickup: .218, furgon: .201 };

// La cabeza grande del modelo ligero necesita sitio para la visera y el pelo.
// En la SUV el techo baja sobre los costados justo encima de la silla.
export const lightScale = model => (model.driver.h - seatHeight(model) - (model.id === 'suv' ? .226 : .115)) / 1.1;

/** Centro de la pelvis en la carrocería. El mismo punto guía el paso desde la calle y al volante. */
export function seatPosition(model, target, short = false) {
  const { seat, dash } = model.interior;
  const sloped = model.id === 'suv';
  const y = seatHeight(model);
  let lift = 0;
  if (short) {
    // En el cuerpo ligero los ojos están a .72 del apoyo. Regular el asiento
    // para ver por encima del aro, reservando espacio para el ala del sombrero.
    const { wheel } = model;
    const rim = wheel.y + wheel.radius * Math.cos(wheel.tilt);
    lift = Math.max(0, Math.min(sloped ? .154 : .135, rim + .065 - y - .72 * lightScale(model)));
  }
  return target.set(Math.max(seat - .055, dash - (sloped ? .708 : .65)),
    y + lift, Math.max(model.driver.z, model.wheel.z));
}

// Soltar el tirador mientras se cierra la puerta deja tiempo para girar la muñeca.
export function handleWeight(door) {
  return door ? Math.min(1, Math.abs(door.pivote.rotation.y) / Math.min(.94, door.giro)) : 0;
}

/** Medidas locales del pasajero y de los agarres. Se preparan al comenzar cada
 * transición para compartir el ajuste exacto con el conductor ya sentado. */
export class CabinFit {
  constructor(inst, rig, model, scale) {
    this.rig = rig;
    const { wheel } = model;
    this.wheel = new Vector3(wheel.x, wheel.y, wheel.z);
    this.radius = wheel.radius;
    this.wheelTilt = wheel.tilt;
    // El piso de las sillas está 8 cm sobre el del habitáculo, salvo en la
    // buseta. El tablero clásico y el de la pick-up dejan menos fondo.
    const van = model.id === 'furgon', bus = model.id === 'buseta';
    this.pedalX = model.interior.dash - (pedalSetback[model.id] ?? .193);
    this.pedalY = model.interior.floor - (bus ? 0 : .08);
    this.pedalPitch = -.82;
    // En el furgón los pies se desplazan hacia el centro, entre los dos
    // pasos de rueda. Las rodillas pasan a cada lado del aro bajo.
    this.pedalHalfWidth = van ? .086 : .11;
    this.pedalShift = van ? .116 : 0;
    this.knee = van ? .12 : .095;
    this.kneeShift = van ? .17 : 0;
    this.axis = new Quaternion();
    this.rim = new Quaternion();
    this.layers = [];
    if (!inst) {
      this.height = Math.min(scale.y, lightScale(model));
      this.pedalY += .1 * this.height;
      return;
    }
    const seat = seatPosition(model, new Vector3());
    const { root } = inst;
    // En el modelo importado el pelo y la cabeza se expresan en los ejes del cuerpo en reposo.
    // Se miden una sola vez para sentarlo bajo el forro del techo, también en el sedán bajo.
    let crown = 0;
    root.traverse(mesh => {
      if (!mesh.isMesh || !mesh.visible) return;
      if (mesh.material.transparent) {
        // Barba, pestañas y mechones se componen dentro de la cabina antes del tintado del cristal.
        this.layers.push({ mesh, order: mesh.renderOrder });
      }
      if (!mesh.isSkinnedMesh) return;
      const geo = mesh.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      crown = Math.max(crown, geo.boundingBox.max.y);
    });
    const hip = inst.bodySource.getObjectByName(this.rig.action.joints.hips.name);
    const pelvis = hip.getWorldPosition(this.rig.goal).y;
    const height = Math.max(.67, crown - pelvis);
    const clearance = model.id === 'suv' ? .084 : model.id === 'citadino' ? .05 : .022;
    this.height = Math.min(scale.y, (model.driver.h - seat.y - clearance) / height);
    const shoe = inst.real?.calzado;
    const heel = shoe === 'botas' ? .105 : shoe === 'descalzo' ? .083 : inst.real?.sexo === 'mujer' ? .08 : .098;
    this.pedalY += heel * this.height;
    // El pulgar se opone al resto del puño y los dedos de los extremos rodean el aro sin cruzarse.
    const fists = this.rig.action.fists;
    const closed = new Map([...(fists?.L ?? []), ...(fists?.R ?? [])].map(({ name, rotation }) => [name, rotation]));
    this.bind = this.rig.slots.map(({ bone, bind, finger }) => {
      const pose = closed.get(bone.name);
      if (!pose) return finger ?? bind;
      const amount = /Thumb/.test(bone.name) ? .32 : /Index1$|Pinky1$/.test(bone.name) ? .58 : .81;
      return bind.clone().slerp(pose, amount);
    });
    this.hands = this.rig.legs.map(leg => {
      // El eje de los nudillos acompaña la curvatura y el pulgar reposa dentro del aro de 32 mm.
      const grip = new Quaternion().setFromAxisAngle(up, -.23 * leg.side).multiply(this.rig.grips[leg.name]);
      const offset = this.rig.grips.centers[leg.name].clone().multiplyScalar(this.height).applyQuaternion(grip);
      offset.y += .007;
      offset.z -= .007;
      return { leg, grip, offset, orientation: new Quaternion(), reach: leg.elbow.position.length() + leg.hand.position.length() };
    });
  }

  setLayers(inside) {
    for (const { mesh, order } of this.layers) mesh.renderOrder = inside ? -1 : order;
  }

  alignRim() {
    this.rim.copy(this.rig.bodyQ).multiply(this.axis.setFromAxisAngle(side, -this.wheelTilt));
  }

  aimHand({ leg, orientation, grip, offset }, turn, anchor) {
    const { rig, radius, wheelTilt } = this, k = leg.side;
    // Las dos manos recorren el mismo aro inclinado. El centro del agarre está entre los dedos.
    const angle = k * .28 - turn;
    const rise = radius * Math.sin(angle) * k;
    rig.goal.set(-Math.sin(wheelTilt) * rise, Math.cos(wheelTilt) * rise, -k * radius * Math.cos(angle));
    anchor.localToWorld(leg.wristTarget.copy(this.wheel).add(rig.goal));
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

/** En marcha la vista sigue la curva recorrida, con un adelanto de los ojos al
 * mover el volante. En reversa comprueba primero el espejo del lado de la maniobra. */
export class DriverGaze {
  constructor() {
    this.head = spring();
    this.lift = spring();
    this.heading = null;
    this.rate = this.mirror = this.checkTime = 0;
    this.hitTime = Infinity;
    this.strength = 0;
    this.active = false;
    this.yaw = this.pitch = this.eyeYaw = this.eyePitch = this.blink = this.brow = 0;
  }

  update(h, car, speed, impact) {
    const calm = prefiereMovimientoReducido();
    this.motion = calm ? .28 : 1;
    const heading = car.group.rotation.y;
    const delta = heading - (this.heading ?? heading);
    this.heading = heading;
    // El rumbo salta entre ±π en el chasis físico. Ignorar una reubicación
    // instantánea y no usar un giro de las ruedas en parado como si fuera curva.
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
    const moving = smoothstep(Math.abs(speed), .04, 1.2);
    const rate = h && Math.abs(angle) < .25 ? limit(angle / h, 1.5) : 0;
    this.rate += (rate - this.rate) * -Math.expm1(-14 * h);
    const steer = limit(car._steering || 0, .54);
    const bend = .84 * steer + .30 * this.rate * Math.sign(speed);
    if (speed < -.12) {
      const side = Math.abs(bend) > .105 ? Math.sign(bend) : this.mirror || -1;
      if (side !== this.mirror) this.checkTime = 0;
      this.mirror = side;
    } else if (speed > -.025) this.mirror = 0;
    if (this.mirror) this.checkTime += h;
    const check = this.mirror ? 1 - smoothstep(this.checkTime, .58, 1.28) : 0;
    const target = this.motion * limit(bend * moving * (1 - .55 * check) + .36 * this.mirror * check, .48);
    this.yaw = criticalSpring(this.head, target, 17, h);
    this.eyeYaw = limit(.27 * target + .78 * (target - this.yaw), .24);
    this.eyePitch = -.07 * check * this.motion;
    this.active = calm || Math.abs(this.eyeYaw) + Math.abs(this.eyePitch) > .002;

    // Un solo reflejo por golpe. Los párpados se abren con más calma de la que
    // tardan en cerrarse y la ceja se eleva al volver a enfocar la calle.
    if (impact && impact !== this.impact) {
      this.strength = smoothstep(Math.sqrt(impact.fuerza), .28, .86);
      this.hitTime = impact.t;
    } else this.hitTime = Math.max(this.hitTime + h, impact?.t ?? 0);
    this.impact = impact;
    const t = this.hitTime;
    const reflex = this.strength * smoothstep(t, 0, .05);
    this.blink = reflex * (1 - smoothstep(t, .115, .27)) * (calm ? .6 : 1);
    this.brow = this.motion * reflex * (-.88 * (1 - smoothstep(t, .105, .19))
      + .66 * smoothstep(t, .13, .26) * (1 - smoothstep(t, .26, .54)));
    this.pitch = criticalSpring(this.lift, -.032 * check * this.motion, 16, h)
      + this.motion * .13 * reflex * (1 - smoothstep(t, .075, .24));
  }
}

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
    this.pitch = spring();
    this.bank = spring();
    this.turn = spring();
    this.gaze = new DriverGaze();
    this.time = 0;
    this.speed = null;
    this.rig.restore();
    this.fit = new CabinFit(inst, this.rig, model, scale);
    if (inst.face) {
      const { lids, brows, jaw, smile, iris } = inst.face;
      this.expression = { lids, brows, jaw, smile, eyes: iris?.value?.clone() };
    }
    const { root } = inst;
    this.home = root.parent;
    this.position = root.position.clone();
    this.rotation = root.quaternion.clone();
    this.scale = root.scale.clone();
    this.hidden = [];
    for (const item of [inst.carrySack?.mesh, ...this.rig.handProps.map(p => p.mesh),
      inst.weapon?.object, inst.cigarette?.object, inst.basucoProps?.pipe?.object, inst.basucoProps?.lighter?.object]) {
      if (!item?.visible) continue;
      this.hidden.push(item);
      item.visible = false;
    }
    seat.add(root);
    root.quaternion.setFromAxisAngle(up, Math.PI / 2);
    root.position.set(0, 0, 0);
    this.hips = seatPosition(model, new Vector3()).sub(seat.position);
    this.wheel = this.fit.wheel.sub(seat.position);
    root.scale.setScalar(this.fit.height);
    this.fit.setLayers(true);
  }

  leave() {
    this.rig.restore();
    if (this.expression) {
      const { lids, brows, jaw, smile, eyes } = this.expression;
      this.inst.face.pose(lids, brows, jaw, smile);
      if (eyes) this.inst.face.iris.value.copy(eyes);
    }
    const root = this.inst.root;
    this.home.add(root);
    root.position.copy(this.position);
    root.quaternion.copy(this.rotation);
    root.scale.copy(this.scale);
    for (const item of this.hidden) item.visible = true;
    this.fit.setLayers(false);
    this.seat.children[0].visible = true;
  }

  update(dt, car, speed, impact) {
    const rig = this.rig, action = rig.action, j = action.joints;
    const h = Math.max(0, Math.min(.1, dt));
    const acceleration = h && this.speed !== null ? (speed - this.speed) / h : 0;
    this.speed = speed;
    this.time += h;
    const steer = limit(car._steering || 0, .54);
    const gaze = this.gaze;
    gaze.update(h, car, speed, impact);
    // El apoyo de los hombros sigue al volante, independiente de los ojos.
    const turn = criticalSpring(this.turn, limit(steer * 1.4, .47) + (speed < -.5 ? -.28 : 0), 17, h);
    const lateral = limit(speed * speed * Math.tan(steer) / (car.vehicle.wheelbase * 8));
    let pitch = criticalSpring(this.pitch, -limit(acceleration / 8) * .092, 15, h);
    let bank = criticalSpring(this.bank, lateral * .095, 16, h);
    // La normal del choque viene del mundo. El tronco sigue el impulso y vuelve al respaldo.
    let jolt = 0;
    if (impact && impact.t < .6) {
      jolt = gaze.motion * Math.sqrt(impact.fuerza) * Math.sin(24 * impact.t) * Math.exp(-7 * impact.t);
      const yaw = car.group.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
      pitch -= .39 * jolt * (impact.nx * c - impact.nz * s);
      bank -= .32 * jolt * (impact.nx * s + impact.nz * c);
    }
    rig.beginStanding();
    for (let i = 0; i < rig.slots.length; i++) rig.slots[i].bone.quaternion.copy(this.fit.bind[i]);
    this.seat.localToWorld(rig.goal.copy(this.hips));
    j.hips.position.copy(j.hips.parent.worldToLocal(rig.goal));
    rig.tilt(j.hips, -.11);
    pitch = Math.max(-.1, pitch); // el respaldo frena el retroceso
    bank = limit(bank, .145);
    // Se calcula el alcance antes de la frenada para que esta no quede anulada en los brazos cortos.
    this.torso(Math.min(pitch, 0), turn, bank);
    this.fit.alignRim();
    const pull = handleWeight(car.puerta);
    let gap = 0;
    for (const hand of this.fit.hands) {
      this.fit.aimHand(hand, car.steeringWheelTurn, this.seat);
      const { shoulder, wristTarget } = hand.leg;
      const distance = shoulder.getWorldPosition(rig.shoulder).distanceTo(wristTarget);
      gap = Math.max(gap, distance - hand.reach * this.inst.root.scale.y * .97);
      if (pull && hand.leg.side === -car.puerta.lado) {
        wristTarget.lerp(car.puerta.tirador(rig.goal), pull);
        rig.worldQ.copy(rig.bodyQ).multiply(rig.grips[hand.leg.name]);
        hand.orientation.slerp(rig.worldQ, pull);
      }
    }
    // Con brazos cortos el hombro acompaña el giro antes de que el codo quede extendido.
    if (gap > 0 || pitch > 0 || pull) this.torso(Math.min(.34, pitch + Math.min(.23, gap * 4) + .11 * pull), turn, bank);
    rig.tilt(j.neck, .04 + pitch, gaze.yaw * .55);
    rig.tilt(j.head, .04 + pitch * .72 + .14 * Math.abs(jolt) + Math.min(0, gaze.pitch), gaze.yaw);
    action._rotate('head', 0, 0, -.4 * bank);
    for (const { leg, orientation } of this.fit.hands) {
      action._armTo(leg, leg.wristTarget, 1, 0, .35);
      rig.orient(leg.hand, orientation);
      // Rodillas bajo el tablero y pie derecho encima del pedal, dentro del piso del carro.
      const fit = this.fit, knee = fit.knee * leg.side - fit.kneeShift;
      rig.goal.set(fit.pedalX - this.seat.position.x, fit.pedalY, this.hips.z + fit.pedalShift - leg.side * fit.pedalHalfWidth);
      this.seat.localToWorld(rig.goal);
      action._forward.addScaledVector(action._side, knee);
      action._legTo(leg, rig.goal.y, 1, 0, rig.goal);
      action._forward.addScaledVector(action._side, -knee);
      // Con el talón apoyado basta una pequeña rotación para frenar.
      rig.tilt(leg.foot, fit.pedalPitch + (leg.side < 0 ? Math.min(.132, pitch * .55) : 0), leg.side * .065);
    }
    this.inst.face?.update(h, gaze);
  }

  torso(pitch, gaze, bank) {
    const rig = this.rig, j = rig.action.joints;
    rig.tilt(j.lowerSpine, -.14 + pitch * .65);
    rig.tilt(j.midSpine, -.1 + pitch * .82, gaze * .07);
    rig.tilt(j.spine, -.045 + pitch + .013 * Math.sin(this.time * 2.1), gaze * .14);
    rig.action._rotate('lowerSpine', 0, 0, bank);
  }
}

export function seatDriver(inst, seat, car, scale) {
  const model = car.driverCabin;
  if (!inst?.bicyclePose?.grips || !model?.interior || !seat?.visible) return null;
  return new DriverPose(inst, seat, model, scale);
}
