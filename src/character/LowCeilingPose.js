import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';

const { smoothstep, lerp } = MathUtils;
const forward = new Vector3(0, 0, 1);
const up = new Vector3(0, 1, 0);

function footprint(sample, x, z, e) {
  const heel = sample(x - .055 * e[8], z - .055 * e[10]);
  const ball = sample(x + .07 * e[8], z + .07 * e[10]);
  const toe = sample(x + .17 * e[8], z + .17 * e[10]);
  return Math.max(heel, ball, toe);
}

// Medir una vez por vestuario. El pelo importado tiene pesos de cabeza y el
// casco cuelga directamente del hueso. Ambos caben en el mismo marco local.
function crownPoints(head, frame) {
  const vertices = [], p = new Vector3(), toHead = new Matrix4();
  head.updateWorldMatrix(true, true);
  const inverse = head.matrixWorld.clone().invert();
  function add(mesh, index) {
    p.fromBufferAttribute(mesh.geometry.attributes.position, index).applyMatrix4(toHead);
    if (p.y >= -.015) vertices.push(p.x, p.y, p.z);
  }
  head.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh) return;
    toHead.multiplyMatrices(inverse, mesh.matrixWorld);
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) add(mesh, i);
  });
  frame.traverseVisible(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const k = mesh.skeleton.bones.indexOf(head);
    if (k === -1) return;
    toHead.multiplyMatrices(mesh.skeleton.boneInverses[k], mesh.bindMatrix);
    const { attributes: { position, skinIndex }, index } = mesh.geometry;
    // La boina y el gorro recortan por índice las mechas que cubren.
    const visible = index && new Uint8Array(position.count);
    if (visible) for (const id of index.array) visible[id] = 1;
    for (let i = 0; i < position.count; i++) if ((!visible || visible[i]) && skinIndex.getX(i) === k) add(mesh, i);
  });
  return new Float32Array(vertices);
}

// Resolver en los ejes del esqueleto para conservar la longitud de los
// huesos incluso cuando el creador cambió por separado talla y anchura.
class CrouchLeg {
  constructor(joints, side, source, sole) {
    const key = side > 0 ? 'left' : 'right';
    this.side = side;
    this.upper = joints[key + 'UpLeg'];
    this.lower = joints[key + 'Leg'];
    this.foot = joints[key + 'Foot'];
    const rest = source?.getObjectByName(this.foot.name);
    this.flat = rest?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
    this.ankle = (rest?.getWorldPosition(new Vector3()).y ?? 0) + sole;
    this.thigh = new Vector3();
    this.shin = new Vector3();
    this.target = new Vector3();
    this.aim = new Vector3();
    this.pole = new Vector3();
    this.thighQ = new Quaternion();
    this.shinQ = new Quaternion();
    this.footQ = new Quaternion();
    this.swing = new Quaternion();
    this.pin = new Vector3();
    this.release = new Vector3();
    this.planted = false;
  }

  save(hips, phase, stride, amount) {
    const { upper, lower, foot, thigh, shin, target, thighQ, shinQ, footQ } = this;
    thighQ.multiplyQuaternions(hips.quaternion, upper.quaternion);
    shinQ.multiplyQuaternions(thighQ, lower.quaternion);
    footQ.multiplyQuaternions(shinQ, foot.quaternion);
    thigh.copy(lower.position).applyQuaternion(thighQ);
    shin.copy(foot.position).applyQuaternion(shinQ);
    target.copy(upper.position).applyQuaternion(hips.quaternion).add(hips.position).add(thigh).add(shin);
    // Durante medio ciclo el pie se desplaza hacia atrás exactamente lo que
    // avanza el jugador. El pie libre recupera el paso sin saltos de velocidad.
    const t = (phase + (this.side > 0 ? 0 : .5)) % 1;
    const step = Math.max(0, 2 * t - 1);
    const reach = step ** 3 * (10 + step * (6 * step - 15));
    this.contact = step === 0;
    this.reach = reach;
    this.step = step;
    const travel = (.25 - t + reach) * stride;
    target.x = lerp(target.x, this.side * .124, amount);
    this.lift = Math.sin(step * Math.PI) ** 2 * .065;
    target.y = lerp(target.y, this.ankle + this.lift, amount);
    target.z = lerp(target.z, travel - .018, amount);
    footQ.slerp(this.flat, amount);
  }

  // Mientras carga el peso, conservar la huella en el mundo aunque gire o
  // cambie el avance efectivo. Recuperar la diferencia durante el balanceo.
  plant(world, inverse, walking) {
    if (!walking) {
      this.planted = false;
      this.release.set(0, 0, 0);
      return;
    }
    const { target, pin, release } = this;
    if (this.contact) {
      if (!this.planted) pin.copy(target).applyMatrix4(world);
      release.copy(pin).applyMatrix4(inverse).sub(target).setY(0);
      // Un cambio de lugar o un giro instantáneo no debe arrastrar la pierna.
      if (release.lengthSq() > .13 ** 2) {
        pin.copy(target).applyMatrix4(world);
        release.set(0, 0, 0);
      }
    }
    this.planted = this.contact;
    target.addScaledVector(release, 1 - this.reach);
  }

  // El borde de una lámina puede quedar entre la punta y el talón.
  // Las tres muestras reciben coordenadas y devuelven metros del mundo.
  floorOffset(sample, world, baseY, stride) {
    if (!sample) return 0;
    let { x, z } = this.aim.copy(this.target).applyMatrix4(world);
    const e = world.elements;
    let arch = -Infinity;
    if (stride && !this.contact) {
      // Al subir al colchón se recoge la bota antes de avanzar. Al bajar
      // mantiene la altura hasta haber sacado el talón del borde.
      const from = -stride * this.reach, to = from + stride;
      const start = footprint(sample, x + from * e[8], z + from * e[10], e);
      const end = footprint(sample, x + to * e[8], z + to * e[10], e);
      const rise = smoothstep(Math.abs(end - start), .02, .22);
      if (rise > 0) {
        const goingUp = end > start;
        const progress = goingUp ? smoothstep(this.step, .27, 1) : smoothstep(this.step, 0, .73);
        const extra = rise * stride * (progress - this.reach);
        this.target.z += extra;
        this.target.y -= .7 * rise * this.lift;
        this.lift *= 1 - .7 * rise;
        x += extra * e[8];
        z += extra * e[10];
        arch = lerp(start, end, goingUp ? smoothstep(this.step, 0, .44) : smoothstep(this.step, .56, 1));
      }
    }
    const offset = Math.max(footprint(sample, x, z, e), arch) - baseY;
    return Math.abs(offset) <= .40 ? offset : 0;
  }

  dropForReach(hips) {
    const v = this.aim.copy(this.upper.position).applyQuaternion(hips.quaternion).add(hips.position).sub(this.target);
    const length = this.thigh.length() + this.shin.length() - .001;
    return Math.min(.28, v.y - Math.sqrt(Math.max(0, length * length - v.x * v.x - v.z * v.z)));
  }

  bend(hips, amount) {
    const { upper, lower, foot, thigh, shin, target, aim, pole, thighQ, shinQ, footQ, swing } = this;
    target.sub(hips.position).sub(aim.copy(upper.position).applyQuaternion(hips.quaternion));
    const distance = Math.max(.001, Math.min(target.length(), thigh.length() + shin.length() - .0002));
    aim.copy(target).normalize();
    const along = (thigh.lengthSq() - shin.lengthSq() + distance * distance) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, thigh.lengthSq() - along * along));
    // En desniveles altos la rodilla sube y se abre. La referencia sagital
    // sigue continua incluso al quedar el tobillo a la altura de la cadera.
    const high = smoothstep(this.floor, .04, .23);
    pole.set(this.side * (.19 * amount + high * .62), high * aim.z * .7, lerp(1, -aim.y, high));
    pole.addScaledVector(aim, -pole.dot(aim)).setLength(bend).addScaledVector(aim, along);
    target.copy(aim).multiplyScalar(distance).sub(pole);
    thighQ.premultiply(swing.setFromUnitVectors(thigh.normalize(), pole.normalize()));
    shinQ.premultiply(swing.setFromUnitVectors(shin.normalize(), target.normalize()));
    upper.quaternion.copy(hips.quaternion).invert().multiply(thighQ);
    lower.quaternion.copy(thighQ).invert().multiply(shinQ);
    foot.quaternion.copy(shinQ).invert().multiply(footQ);
  }
}

/** Postura temporal sobre los clips de marcha, sin cambiar la raíz o su escala. */
export class LowCeilingPose {
  constructor(action, group, source, shoes, contact) {
    this.action = action;
    this.group = group;
    this.contact = contact;
    this.heights = [0, 0];
    this.light = action.procedural;
    const { head } = action.joints;
    this.crown = crownPoints(head, action.frame);
    const rest = source?.getObjectByName(head.name);
    const y = rest?.getWorldPosition(new Vector3()).y ?? 1.24;
    this.standing = y;
    for (let i = 1; i < this.crown.length; i += 3) this.standing = Math.max(this.standing, y + this.crown[i]);
    const sole = this.light ? (shoes === 'botas' ? .053 : shoes === 'chanclas' ? .043 : .05)
      : shoes === 'descalzo' ? .005 : shoes === 'botas' ? .032 : .023;
    this.legs = [1, -1].map(side => new CrouchLeg(action.joints, side, source, sole));
    this.bones = [...action.slots.values()].map(({ bone }) => ({ bone, rotation: new Quaternion() }));
    this.position = new Vector3();
    this.origin = new Vector3();
    this.torso = new Vector3();
    this.ahead = new Vector3();
    this.hip = new Vector3();
    this.normal = new Vector3();
    this.flat = new Quaternion();
    this.inverse = new Matrix4();
    this.last = new Vector3();
    this.active = false;
    this.walk = 0;
    this.stride = 0;
  }

  restore() {
    if (!this.active) return;
    this.action.joints.hips.position.copy(this.position);
    for (const { bone, rotation } of this.bones) bone.quaternion.copy(rotation);
    this.active = false;
  }

  plan(space, speed, dt) {
    this.space = space;
    this.amount = smoothstep(this.standing * this.group.scale.y - space, .015, .32);
    this.walk += ((speed > .15 ? 1 : 0) - this.walk) * -Math.expm1(-dt * 15);
    return this;
  }

  shorter(stride) {
    this.stride = lerp(stride, this.light ? .58 : .78, this.amount);
    return this.stride;
  }

  height(sack) {
    const { head } = this.action.joints;
    head.updateWorldMatrix(true, false);
    const e = head.matrixWorld.elements, v = this.crown;
    let top = 0;
    for (let i = 0; i < v.length; i += 3) top = Math.max(top, e[1] * v[i] + e[5] * v[i + 1] + e[9] * v[i + 2]);
    top += e[13];
    if (sack?.visible) {
      // Con la espalda casi horizontal, un costal lleno puede ser más alto
      // que la cabeza. Respetar el volumen que lleva en este instante.
      sack.updateWorldMatrix(true, false);
      for (let i = 0; i < sack.geometry.attributes.position.count; i++) {
        const p = sack.getVertexPosition(i, this.torso).applyMatrix4(sack.matrixWorld);
        top = Math.max(top, p.y);
      }
    }
    return top - this.origin.y;
  }

  apply(phase, busy, steps, sample, sack) {
    const { action, group, light, legs } = this;
    const { hips, head } = action.joints;
    group.getWorldPosition(this.origin);
    const deficit = Math.max(0, this.height() - this.space + .005);
    if (!deficit && !sample) return;
    const depth = Math.min(1, deficit / (light ? .8 : .72));
    const shorten = steps ? 0 : this.amount * this.walk;
    const basis = hips.parent.matrixWorld, e = basis.elements;
    if (e[5] < .25) return; // todavía acostado durante la transición al levantarse
    const walking = shorten > .95 && this.last.distanceToSquared(this.origin) > 1e-8;
    this.last.copy(this.origin);
    if (walking) this.inverse.copy(basis).invert();
    if (!steps) {
      this.normal.set(e[1], e[5], e[9]).normalize();
      this.flat.setFromUnitVectors(up, this.normal);
    }
    for (const leg of legs) {
      leg.save(hips, phase, this.stride, shorten);
      leg.plant(basis, this.inverse, walking);
      leg.floor = steps ? 0 : leg.floorOffset(sample, basis, this.origin.y, walking ? this.stride : 0);
      if (!steps) {
        leg.footQ.premultiply(this.flat);
        if (light) {
          const goal = leg.target;
          goal.y = Math.max(goal.y, leg.ankle + .002) - (e[1] * goal.x + e[9] * goal.z) / e[5];
        }
        leg.target.y += leg.floor / e[5];
      }
    }
    if (!deficit && Math.abs(legs[0].floor) < .002 && Math.abs(legs[1].floor) < .002) return;
    this.active = true;
    this.position.copy(hips.position);
    for (const { bone, rotation } of this.bones) rotation.copy(bone.quaternion);
    action.frame.getWorldQuaternion(action._frameQ);
    const ahead = this.ahead.copy(forward).applyQuaternion(action._frameQ);
    const torso = this.torso.setFromMatrixPosition(head.matrixWorld);
    torso.sub(this.hip.setFromMatrixPosition(hips.matrixWorld));
    // El paso, el cansancio y la carga ya inclinan el cuerpo. Conservar el
    // vaivén del clip y completar solo la flexión que todavía hace falta.
    const blend = smoothstep(deficit, 0, .23);
    const lean = Math.atan2(torso.dot(ahead), torso.y);
    // Sobre una cobija alta adelanta algo más el pecho para liberar
    // espacio entre bota y cadera sin levantar la cabeza contra la lona.
    const elevation = Math.max(legs[0].floor, legs[1].floor);
    const stepLean = (light ? .20 : .25) * blend * smoothstep(elevation, .08, .35);
    const tilt = (light ? 1.18 * depth * (1 + .73 * (1 - depth)) : 1.04 * depth ** .78) + stepLean;
    const pitch = Math.max(0, tilt - lean * blend * (light ? .84 : .48));
    const face = torso.setFromMatrixColumn(head.matrixWorld, 2).normalize();
    const gaze = Math.asin(-face.y);
    const counter = pitch + (gaze - (.10 + .125 * depth)) * blend;
    // La pelvis retrasa el centro de apoyo mientras se pliega el tronco.
    // La nuca compensa parte de la inclinación para mirar por debajo del borde.
    if (!light) {
      action._rotate('hips', .26 * pitch, 0, 0);
      action._rotate('lowerSpine', .37 * pitch, 0, 0);
      action._rotate('midSpine', .19 * pitch, 0, 0);
      action._rotate('neck', -.39 * counter, 0, 0);
    }
    action._rotate('spine', (light ? 1 : .18) * pitch, 0, 0);
    action._rotate('head', (light ? -1 : -.61) * counter, 0, 0);
    if (!busy) for (const leg of action._legs) {
      // Dejar una mano algo más adelantada para equilibrarse entre los
      // apoyos. Los codos salen del espacio que necesitan las rodillas.
      const swing = leg.side * lerp(.12, -.23 * Math.cos(phase * 2 * Math.PI), this.walk);
      action._rotate(leg.arm, -pitch, 0, leg.side * .15 * depth);
      action._aim(leg.arm, leg.side * .34, -1, -.16 + swing, blend * .72);
      action._aim(leg.foreArm, -leg.side * .11, (light ? -.20 : -.53) + swing, .85, blend * (light ? 1 : .83));
    }
    const back = (light ? .17 : .218) * depth;
    hips.position.z -= back;
    const bob = .012 * shorten * Math.cos(phase * 2 * Math.PI) ** 2;
    hips.position.y -= Math.max(0, this.height(sack) - this.space + .005 + bob) / e[5];
    if (sample) for (const leg of legs) {
      if (leg.floor < -.002 || elevation > .08) hips.position.y -= Math.max(0, leg.dropForReach(hips));
    }
    for (const leg of legs) leg.bend(hips, depth);
    // Al flexionar la pierna cambia la parte más baja de unas botas. Subir
    // el pie necesario, nunca todo el cuerpo contra el techo.
    if (this.contact?.minimum && !steps) {
      this.contact.minimum(null, this.heights, basis);
      for (let i = 0; i < legs.length; i++) {
        const leg = legs[i], y = this.heights[i];
        const adjust = (leg.floor + .005 - y) / e[5];
        const correction = lerp(Math.max(0, adjust), adjust + leg.lift, shorten);
        if (Number.isFinite(correction) && Math.abs(correction) > .0005) {
          leg.save(hips, 0, 0, 0);
          leg.target.y += correction;
          leg.bend(hips, depth);
        }
      }
    }
  }
}
