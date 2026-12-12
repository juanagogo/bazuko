import { Euler, Quaternion, Vector3 } from 'three';

const transfer = t => t ** 3 * (10 + t * (6 * t - 15));

// El clip de correr tiene una zancada larga. Para el trote se acerca la punta del zapato
// a su posición de reposo en Z. La altura y la orientación del zapato quedan intactas.
// La cadena se resuelve en el espacio del modelo, sin recorrer el árbol de la escena.
class StepLeg {
  constructor(upper, lower, foot, sign, source, soleRoll) {
    this.sign = sign;
    this.upper = upper; this.lower = lower; this.foot = foot;
    this.toe = foot?.children.find(b => /ToeBase$/.test(b.name));
    this.saved = [new Quaternion(), new Quaternion(), new Quaternion()];
    this.thigh = new Vector3(); this.shin = new Vector3();
    this.hip = new Vector3(); this.shoe = new Vector3();
    this.axis = new Vector3(); this.pole = new Vector3(); this.target = new Vector3();
    this.thighQ = new Quaternion(); this.shinQ = new Quaternion(); this.footQ = new Quaternion();
    this.swing = new Quaternion();
    const rest = foot && source?.getObjectByName(foot.name);
    this.neutral = rest?.getWorldQuaternion(new Quaternion());
    this.neutral?.premultiply(this.swing.setFromAxisAngle(this.axis.set(0, 1, 0), sign * .125));
    this.neutral?.premultiply(this.swing.setFromAxisAngle(this.axis.set(0, 0, 1), -sign * soleRoll));
    this.active = false;
  }

  restore() {
    if (!this.active) return;
    this.upper.quaternion.copy(this.saved[0]);
    this.lower.quaternion.copy(this.saved[1]);
    this.foot.quaternion.copy(this.saved[2]);
    this.active = false;
  }

  // Apoyo durante medio ciclo, después el pie libre adelanta el paso siguiente.
  // La pendiente del tramo de apoyo compensa exactamente la velocidad del cuerpo.
  plan(pose, cycle, rate, scale) {
    const { sign } = this;
    const t = (cycle + (sign > 0 ? 0 : .5)) % 1;
    const step = Math.max(0, 2 * t - 1);
    const reach = transfer(step);
    const travel = .25 - t + reach;
    this.lift = Math.sin(Math.PI * step) ** 2;
    const across = Math.max(-.76, Math.min(.76, pose.across / (rate * scale.x)));
    const ahead = Math.max(-1.65, Math.min(1.65, pose.along / (rate * scale.z)));
    // En el punto de recogida cada pie conserva medio ancho de zapato.
    const width = Math.max(.11, Math.abs(across) * .25 + .034 + pose.shuffle * .031);
    this.x = sign * width + travel * across;
    this.z = .095 + travel * ahead;
    this.floor = 0;
    this.contact = null;
    if (pose.ground) {
      const remaining = step > 0 ? 1 - reach : 0;
      const x = (this.x + across * remaining) * scale.x;
      const z = (this.z + ahead * remaining - .055) * scale.z;
      const edgeX = .095 * Math.sign(across), edgeZ = Math.min(1, Math.max(-1, ahead * 6)) * .14;
      const foot = pose.support(sign, x, z, edgeX, edgeZ, step);
      this.floor = foot.floor / scale.y;
      if (!foot.edge && !foot.startEdge && Math.abs(foot.rise) + Math.abs(foot.floor) < .003) {
        this.contact = foot;
        this.reach = reach;
        this.scale = scale;
      } else {
        foot.planted = false;
        foot.ox = foot.oz = 0;
      }
      // Levantar antes de avanzar al subir, despejar el borde antes de bajar. Si
      // la huella cae justo en el canto, acercarla al lado que tiene apoyo.
      if (foot.rise || foot.edge || foot.startEdge) {
        const delay = Math.min(.23, Math.abs(foot.rise) * 1.6);
        const shift = transfer(Math.max(0, Math.min(1, (step - (foot.rise > 0 ? delay : 0)) / (1 - delay))));
        const edge = (foot.startEdge + shift * (foot.edge - foot.startEdge)) * pose.groundWeight;
        this.x += across * (shift - reach) + edgeX * .78 * edge / scale.x;
        this.z += ahead * (shift - reach) + edgeZ * .55 * edge / scale.z;
      }
    }
    return this.floor;
  }

  // Al comenzar o terminar de apartarse cambia la amplitud de la zancada. Conserva
  // el punto de apoyo en la calle hasta recoger el pie. Cede si gira o se aleja.
  _hold(pose, x, z) {
    const { contact, scale, reach, sign, target } = this;
    const { origin, sin, cos } = pose;
    if (!reach && contact.planted) {
      const dx = contact.wx - origin.x, dz = contact.wz - origin.z;
      contact.ox = Math.max(-.074, Math.min(.074, (dx * cos - dz * sin) / scale.x - x));
      contact.oz = Math.max(-.047, Math.min(.047, (dx * sin + dz * cos) / scale.z - z));
    } else if (!reach) {
      contact.ox = contact.oz = 0;
    }
    const fade = (1 - reach) * Math.min(1, pose.groundWeight * 4);
    const ox = sign * Math.max(.034 - x * sign, sign * (contact.ox || 0)) * fade;
    const oz = (contact.oz || 0) * fade;
    target.x += ox;
    target.z += oz;
    contact.planted = !reach;
    if (!reach) {
      const a = (x + ox) * scale.x, b = (z + oz) * scale.z;
      contact.wx = origin.x + a * cos + b * sin;
      contact.wz = origin.z - a * sin + b * cos;
    }
  }

  _step(pose, sink) {
    const { hip, target, shoe, footQ } = this;
    const side = pose.side, flat = side * pose.shuffle;
    const x = hip.x + target.x + shoe.x;
    const y = hip.y + target.y + shoe.y + sink;
    const z = hip.z + target.z + shoe.z;
    if (flat && this.neutral) {
      // Cada modelo tiene los tobillos orientados de forma distinta. Su postura
      // de reposo apoya también el borde interno al recoger el pie de lado.
      footQ.slerp(this.neutral, flat);
      shoe.copy(this.toe.position).applyQuaternion(footQ);
    }
    const height = .04 + this.lift * .088;
    const aimX = x + (this.x - x) * side, aimZ = z + (this.z - z) * side;
    target.x = aimX - hip.x - shoe.x;
    target.z = aimZ - hip.z - shoe.z;
    if (this.contact) this._hold(pose, aimX, aimZ);
    target.y = this.floor + y + (height - y) * (y < height ? side : flat) - hip.y - shoe.y;
  }

  apply(pose, sideStep, sink) {
    if (!this.toe) return;
    const { upper, lower, foot, thighQ, shinQ, footQ, swing, thigh, shin, axis, pole, target } = this;
    const hips = upper.parent;
    this.saved[0].copy(upper.quaternion);
    this.saved[1].copy(lower.quaternion);
    this.saved[2].copy(foot.quaternion);
    this.active = true;
    thighQ.multiplyQuaternions(hips.quaternion, upper.quaternion);
    shinQ.multiplyQuaternions(thighQ, lower.quaternion);
    footQ.multiplyQuaternions(shinQ, foot.quaternion);
    thigh.copy(lower.position).applyQuaternion(thighQ);
    shin.copy(foot.position).applyQuaternion(shinQ);
    const hip = this.hip.copy(upper.position).applyQuaternion(hips.quaternion).add(hips.position);
    const shoe = this.shoe.copy(this.toe.position).applyQuaternion(footQ);
    target.addVectors(thigh, shin);
    // La rodilla conserva su plano de flexión, incluso en el pie que va en el aire.
    axis.copy(target).normalize();
    pole.copy(thigh).addScaledVector(axis, -axis.dot(thigh));
    if (pole.z < .012) pole.z = .012;
    target.z -= (hip.z + target.z + shoe.z - .12) * pose.shorten;
    if (sideStep) this._step(pose, sink);
    const distance = target.length();
    axis.copy(target).divideScalar(distance);
    const along = (thigh.lengthSq() - shin.lengthSq() + distance * distance) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, thigh.lengthSq() - along * along));
    pole.addScaledVector(axis, -axis.dot(pole)).setLength(bend).addScaledVector(axis, along);
    target.sub(pole);
    thighQ.premultiply(swing.setFromUnitVectors(thigh.normalize(), pole.normalize()));
    shinQ.premultiply(swing.setFromUnitVectors(shin.normalize(), target.normalize()));
    upper.quaternion.copy(hips.quaternion).invert().multiply(thighQ);
    lower.quaternion.copy(thighQ).invert().multiply(shinQ);
    foot.quaternion.copy(shinQ).invert().multiply(footQ);
  }
}

// Inclinación y giro repartidos entre la cintura y el pecho. La nuca compensa para que
// la mirada siga apuntando a su objetivo. Ambas mallas usan los mismos ejes locales.
export class PedestrianPose {
  constructor(joints, source, shoes) {
    const { lowerSpine, spine, neck } = joints;
    this.slots = [
      { bone: lowerSpine, weight: .36 },
      { bone: spine, weight: .64 },
      { bone: neck, weight: -.72 }
    ].filter(slot => slot.bone);
    for (const slot of this.slots) slot.base = new Quaternion();
    this.euler = new Euler();
    this.offset = new Quaternion();
    this.joints = joints;
    this.source = source;
    // Al abrir la pierna el borde exterior se eleva por los pesos de la pantorrilla
    // en la malla del calzado. Las botas y el pie desnudo ya apoyan planos.
    this.soleRoll = shoes === 'zapatos' ? .29 : shoes === 'tenis' || shoes === 'tenis-rotos' ? .24 : 0;
    this.legs = null;
    this.support = null;
    this.sleeves = null;
    this.shade = null;
    this.sink = this.aside = this.shift = 0;
    this.active = false;
  }

  restore() {
    if (this.sleeves) {
      for (const slot of this.sleeves) {
        if (slot.active) slot.bone.quaternion.copy(slot.base);
        slot.active = false;
      }
    }
    if (!this.active) return;
    if (this.shade?.active) {
      this.joints.rightArm.quaternion.copy(this.shade.arm);
      this.joints.rightHand.quaternion.copy(this.shade.hand);
      this.shade.active = false;
    }
    for (const { bone, base } of this.slots) bone.quaternion.copy(base);
    if (this.legs) for (const leg of this.legs) leg.restore();
    this.support = null;
    if (this.sink) { this.joints.hips.position.y += this.sink; this.sink = 0; }
    if (this.shift) { this.joints.hips.position.x -= this.shift; this.shift = 0; }
    this.aside = 0;
    this.active = false;
  }

  _turn(bone, rotation) {
    const parent = this.parent ??= new Quaternion();
    const inverse = this.inverse ??= new Quaternion();
    parent.identity();
    for (let p = bone.parent; p && p !== this.joints.hips.parent; p = p.parent) parent.premultiply(p.quaternion);
    bone.quaternion.premultiply(rotation.premultiply(inverse.copy(parent).invert()).multiply(parent));
  }

  // Primero aparta el puño hacia un lado. La muñeca compensa ese giro y
  // ladea un poco la copa, sin separar el mango del puño.
  _tiltUmbrella(tilt) {
    const { rightArm, rightHand } = this.joints;
    const shade = this.shade ??= { arm: new Quaternion(), hand: new Quaternion() };
    shade.arm.copy(rightArm.quaternion);
    shade.hand.copy(rightHand.quaternion);
    shade.active = true;
    this._turn(rightArm, this.offset.setFromEuler(this.euler.set(0, -.47 * tilt, 0)));
    this._turn(rightHand, this.offset.setFromEuler(this.euler.set(0, .47 * tilt, .4 * tilt, 'ZYX')));
    this.euler.order = 'XYZ';
  }

  // El pantalón cargo es más ancho que la postura de reposo. Al caminar, el brazo
  // libre ya se abre. La muñeca que sostiene las asas compensa el giro del hombro.
  roomForBag(language, sideStep) {
    const { leftArm, leftHand, rightArm, rightForeArm, rightHand } = this.joints;
    this.sleeves ??= [
      { bone: rightArm, idle: -.18, walk: -.086 },
      { bone: rightForeArm, idle: 0, walk: 0 },
      { bone: rightHand, idle: -.13, walk: 0 },
      { bone: leftArm, idle: .155, walk: .345 },
      { bone: leftHand, idle: .155, walk: .345 }
    ].map(slot => ({ ...slot, base: new Quaternion() }));
    // El paraguas ocupa solo la derecha. La bolsa sigue necesitando sitio en la
    // izquierda, aun al abrir paso y al alargar la zancada.
    let rightWeight = language.carryWeight, leftWeight = language.carryWeight;
    for (const layer of language.layers) {
      for (const entry of layer.stance.entries) {
        if (entry.slot.bone === rightArm) rightWeight *= 1 - layer.weight;
        if (entry.slot.bone === leftArm) leftWeight *= 1 - layer.weight;
      }
    }
    for (const slot of this.sleeves) {
      const { bone, idle, walk } = slot;
      const left = bone === leftArm || bone === leftHand;
      const weight = left ? leftWeight : rightWeight;
      if (weight <= .001 || !bone || bone === rightForeArm && !sideStep) continue;
      slot.base.copy(bone.quaternion);
      slot.active = true;
      // Al abrir el paso se recoge el codo libre. La mano con bolsa necesita
      // un poco más de sitio para dejar pasar la rodilla.
      const angle = idle + (walk - idle) * language.gaitWeight + (left ? .08 * this.aside : 0);
      if (bone === rightForeArm) this.euler.set(-.43 * sideStep * weight, 0, .18 * sideStep * weight);
      else this.euler.set(left ? .16 * sideStep * weight : 0, 0, angle * weight);
      this.offset.setFromEuler(this.euler);
      if (bone === leftHand) this.offset.invert();
      this._turn(bone, this.offset);
    }
  }

  apply(pose, phase, rate, scale) {
    const { pitch, yaw, roll, shorten } = pose;
    this.aside = rate > 0 ? pose.side : 0;
    for (const { bone, base, weight } of this.slots) {
      base.copy(bone.quaternion);
      this.euler.set(pitch * weight, yaw * weight, roll * weight);
      bone.quaternion.multiply(this.offset.setFromEuler(this.euler));
    }
    if (pose.umbrellaTilt) this._tiltUmbrella(pose.umbrellaTilt);
    if (shorten > .002 || rate > 0) {
      const j = this.joints;
      this.legs ??= [
        new StepLeg(j.leftUpLeg, j.leftLeg, j.leftFoot, 1, this.source, this.soleRoll),
        new StepLeg(j.rightUpLeg, j.rightLeg, j.rightFoot, -1, this.source, this.soleRoll)
      ];
      if (rate > 0) {
        const cycle = pose.reverse ? (1.5 - phase) % 1 : phase;
        const left = this.legs[0].plan(pose, cycle, rate, scale);
        const right = this.legs[1].plan(pose, cycle, rate, scale);
        if (left || right) this.support = this.legs;
        // La cadera se carga sobre el pie plantado antes de resolver las
        // rodillas. El segundo pie se recoge sin arrastrar al de apoyo.
        this.shift = Math.sin(cycle * Math.PI * 2) * .043 * pose.shuffle * pose.side;
        j.hips.position.x += this.shift;
        this.sink = (.021 + pose.shuffle * .046) * pose.side - Math.min(left, right);
        j.hips.position.y -= this.sink;
      }
      for (const leg of this.legs) leg.apply(pose, rate > 0, this.sink);
    }
    this.active = true;
  }
}
