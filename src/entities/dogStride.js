import * as THREE from 'three';

export const DOG_LEGS = [
  ['brazo_L', 'antebrazo_L', 'mano_L'],
  ['brazo_R', 'antebrazo_R', 'mano_R'],
  ['muslo_L', 'pierna_L', 'pie_L'],
  ['muslo_R', 'pierna_R', 'pie_R'],
];

const TURN = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const { clamp, smoothstep } = THREE.MathUtils;
const SUPPORT_REACH = .11;
// La planta lleva un bisel en los extremos. Los cuatro puntos interiores
// comprimen un milímetro al recibir el peso, igual en las dos tallas límite.
const PAD_COMPRESSION = .001;

// Debajo de un viaducto el suelo de las patas y el del cuerpo deben seguir
// al mismo nivel. Consultar la cota superior haría saltar al perro al tablero.
export function dogGround(district, x, z, y) {
  return district?.getMovementGroundHeight?.(x, z, y) ?? district?.getGroundHeight?.(x, z) ?? y;
}

/** Apoyo de las patas del esqueleto existente, con el arco de avance a partir de su fase de marcha. */
export class DogStride {
  constructor(group, rig) {
    this.group = group;
    const inverseRotation = group.getWorldQuaternion(new THREE.Quaternion()).invert();
    this.legs = DOG_LEGS.map(([upperName, lowerName, pawName], i) => {
      const upper = rig.get(upperName).bone, lower = rig.get(lowerName).bone, paw = rig.get(pawName).bone;
      return {
        upper, lower, paw, bendDirection: i < 2 ? -1 : 1,
        a: lower.position.length(), b: paw.position.length(),
        rest: group.worldToLocal(paw.getWorldPosition(new THREE.Vector3())),
        sole: paw.worldToLocal(group.localToWorld(new THREE.Vector3(i % 2 ? -.081 : .081, .003, i < 2 ? .206 : -.238))),
        soleRotation: paw.getWorldQuaternion(new THREE.Quaternion()).premultiply(inverseRotation),
        toe: i < 2 ? .086 : .102, heel: i < 2 ? -.039 : -.054,
        anchor: new THREE.Vector3(), planted: false, releasing: false, contactYaw: 0,
      };
    });
    this.rest = new THREE.Vector3();
    this.goal = new THREE.Vector3();
    this.ankle = new THREE.Vector3();
    this.hip = new THREE.Vector3();
    this.knee = new THREE.Vector3();
    this.axis = new THREE.Vector3();
    this.pole = new THREE.Vector3();
    this.bend = new THREE.Vector3();
    this.joint = new THREE.Vector3();
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.parentRotation = new THREE.Quaternion();
    this.delta = new THREE.Quaternion();
  }

  reset() {
    for (const leg of this.legs) leg.planted = leg.releasing = false;
  }

  samplePawContacts(out, lie = 0) {
    const size = this.group.scale.x;
    this.group.updateWorldMatrix(true, true);
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i], contact = out[i];
      contact.center.copy(leg.sole).applyMatrix4(leg.paw.matrixWorld);
      contact.yaw = leg.planted ? leg.contactYaw : this.group.rotation.y;
      // Al echarse, esta misma huella alcanza el codo y el pecho. En
      // un bordillo la sombra del tronco puede estar en el piso de abajo.
      const forearm = i < 2 ? .175 * size * lie : 0;
      if (forearm) {
        contact.center.x -= Math.sin(contact.yaw) * forearm;
        contact.center.z -= Math.cos(contact.yaw) * forearm;
      }
      contact.width = .114 * size + forearm * .53;
      contact.length = .146 * size + forearm;
      contact.valid = true;
    }
  }

  groundOffset(district, dx, dz, along, move) {
    const p = this.group.position, x = p.x + dx * along, z = p.z + dz * along;
    const height = Math.max(
      dogGround(district, x + dz * .08, z - dx * .08, p.y),
      dogGround(district, x - dz * .08, z + dx * .08, p.y)
    ) - p.y;
    // Al subir se dobla la pata que ya alcanzó el andén sin estirar la
    // otra más allá de su apoyo. La grupa sí baja hasta la pata retrasada.
    return Math.abs(height) <= .14 ? height * (height > 0 ? 1 - move : 1) / this.group.scale.x : 0;
  }

  // Al subir y bajar bordillos el andén y el pasto difieren hasta 12 cm.
  // Se consulta más adelante y atrás al andar para dar recorrido a la zancada.
  // Inclina solo el tramo cadera–pecho. Las cuatro patas y la cola conservan
  // su orientación respecto del suelo en cada extremo.
  supportBody(dog, sit, lie, move) {
    const district = dog.navigation?.district;
    if (!district || dog._hop > 0) return;
    const { rotation, scale } = this.group;
    const dx = Math.sin(rotation.y) * scale.x, dz = Math.cos(rotation.y) * scale.x;
    const front = this.groundOffset(district, dx, dz, .21 + .34 * lie - .06 * sit + .08 * move, move);
    const rear = this.groundOffset(district, dx, dz, -.23 - .09 * move, move);
    if (!front && !rear) return;
    // En reposo los centros de estos dos huesos distan 23 cm, con el
    // pecho 1 cm por debajo de la cadera antes de sentarse.
    const hip = .67 * sit, slope = hip - .043;
    const pitch = clamp((front - rear) / .23, -.29, .29);
    // El muslo gira 5 cm por debajo de la cadera. El pecho absorbe el
    // desnivel restante si ya estaba sentado o si el escalón es alto.
    const offsetHip = rear + .05 * (Math.cos(hip + pitch) - Math.cos(hip));
    const offsetChest = front - offsetHip - .23 * (Math.sin(slope + pitch) - Math.sin(slope));
    const axes = dog._rig.get('pelvis').axes;
    this.axis.copy(axes[1]).applyAxisAngle(axes[0], hip + pitch);
    dog._rig.get('raiz').bone.position.y += offsetHip;
    dog._rig.get('pecho').bone.position.addScaledVector(this.axis, offsetChest);
    dog._rig.get('cola_1').bone.position.addScaledVector(this.axis, (rear - offsetHip + .03 * pitch) * lie);
    if (lie) {
      // Conserva la proyección horizontal del pecho para que el vientre
      // no se recoja contra la pared del borde al quedar la grupa arriba.
      const inset = .23 * (Math.cos(slope) - Math.cos(slope + pitch));
      this.axis.copy(axes[2]).applyAxisAngle(axes[0], hip + pitch);
      dog._rig.get('pecho').bone.position.addScaledVector(this.axis, inset * lie);
    }
    dog._turn('pelvis', -pitch);
    dog._turn('pecho', pitch);
    dog._turn('muslo_L', pitch);
    dog._turn('muslo_R', pitch);
    dog._turn('cola_1', pitch);
  }

  apply(phase, offsets, stridePerRadian, weight, district, advance, brace = 0, backstep = false) {
    if (weight < .02) {
      this.reset();
      if (brace < .02) return;
      // Flexiona los codos sin hundir las patas ni iniciar otra zancada.
      advance = false;
    }
    const body = this.group;
    const yaw = body.rotation.y, size = body.scale.x;
    const reach = SUPPORT_REACH * size;
    const half = reach / stridePerRadian;
    const clearance = .048 + .038 * smoothstep(stridePerRadian / size, .06, .17);
    body.updateWorldMatrix(true, true);
    this.pole.set(Math.sin(yaw), 0, Math.cos(yaw));

    this.legs.forEach((leg, i) => {
      const rawPhase = (phase + offsets[i]) % 1;
      const angle = (rawPhase > .5 ? rawPhase - 1 : rawPhase) * TURN;
      const stance = advance && Math.abs(angle) <= half;
      const swing = ((angle < 0 ? angle + TURN : angle) - half) / (TURN - 2 * half);
      const travel = stance ? -angle * stridePerRadian : reach * (2 * smoothstep(swing, 0, 1) - 1);

      this.rest.copy(leg.rest).multiplyScalar(size).applyAxisAngle(UP, yaw).add(body.position);
      this.goal.copy(this.rest).addScaledVector(this.pole, travel);
      if (stance) {
        if (!leg.planted) {
          if (district) this.landOnStep(leg, size, district);
          leg.anchor.copy(this.goal);
          leg.contactYaw = yaw;
        }
        this.goal.copy(leg.anchor);
        leg.releasing = false;
      } else {
        if (leg.planted) leg.releasing = true;
      if (leg.releasing) this.goal.lerp(leg.anchor, 1 - smoothstep(backstep ? 1 - swing : swing, 0, .35));
      }
      leg.planted = stance;

      const footYaw = stance ? leg.contactYaw : yaw;
      this.ankle.setFromMatrixPosition(leg.paw.matrixWorld);
      this.goal.x = THREE.MathUtils.lerp(this.ankle.x, this.goal.x, weight);
      this.goal.z = THREE.MathUtils.lerp(this.ankle.z, this.goal.z, weight);
      const ground = this.floorAtPaw(leg, footYaw, size, district);
      const floor = ground + (leg.rest.y - PAD_COMPRESSION) * size;
      const lift = advance && !stance ? Math.sin(Math.PI * clamp(swing, 0, 1)) * clearance * size : 0;
      this.goal.y = Math.max(floor, THREE.MathUtils.lerp(this.ankle.y, floor + lift, weight));
      this.solve(leg, footYaw, size, district);
    });
  }

  // Si quedaría medio pie en el aire, al subir adelanta la punta. Al
  // bajar apoya en el lado que alcanzó la muñeca. Conserva luego el ancla.
  landOnStep(leg, size, district) {
    const { x, z } = this.goal, y = this.group.position.y;
    const dx = this.pole.x * size, dz = this.pole.z * size;
    const toe = dogGround(district, x + dx * leg.toe, z + dz * leg.toe, y);
    const heel = dogGround(district, x + dx * leg.heel, z + dz * leg.heel, y);
    const step = Math.abs(toe - heel);
    if (step <= .046 || step >= .14) return;
    const shift = toe > heel ? leg.toe - .02 : dogGround(district, x, z, y) < heel ? .062 : -.062;
    this.goal.addScaledVector(this.pole, shift * size);
  }

  floorAtPaw(leg, yaw, size, district) {
    if (!district) return this.group.position.y;
    const forwardX = Math.sin(yaw) * size, forwardZ = Math.cos(yaw) * size;
    const sideX = forwardZ * .036, sideZ = -forwardX * .036;
    // En bordillos se mide la planta por sus extremos para que el borde de la pata no entre en el escalón.
    const { x, z } = this.goal, y = this.group.position.y;
    return Math.max(
      dogGround(district, x + forwardX * leg.toe + sideX, z + forwardZ * leg.toe + sideZ, y),
      dogGround(district, x + forwardX * leg.toe - sideX, z + forwardZ * leg.toe - sideZ, y),
      dogGround(district, x + forwardX * leg.heel + sideX, z + forwardZ * leg.heel + sideZ, y),
      dogGround(district, x + forwardX * leg.heel - sideX, z + forwardZ * leg.heel - sideZ, y)
    );
  }

  /** Dobla codo o corvejón sin cambiar la longitud de los dos huesos. */
  solve(leg, yaw, size, district) {
    const { upper, lower, paw } = leg;
    this.hip.setFromMatrixPosition(upper.matrixWorld);
    const a = leg.a * size, b = leg.b * size, maxReach = a + b - .001;
    this.axis.copy(this.goal).sub(this.hip);
    this.axis.y = clamp(this.axis.y, -maxReach, maxReach);
    const horizontal = Math.hypot(this.axis.x, this.axis.z);
    const lateralReach = Math.sqrt(Math.max(0, maxReach * maxReach - this.axis.y * this.axis.y));
    if (horizontal > lateralReach) {
      this.axis.x *= lateralReach / horizontal;
      this.axis.z *= lateralReach / horizontal;
      // Al acortar el paso una pata puede quedar del otro lado de un bordillo.
      this.goal.copy(this.hip).add(this.axis);
      const floor = this.floorAtPaw(leg, yaw, size, district) + (leg.rest.y - PAD_COMPRESSION) * size;
      this.axis.y = clamp(Math.max(this.axis.y, floor - this.hip.y), -maxReach, maxReach);
      this.axis.clampLength(0, maxReach);
    }
    const distance = this.axis.length();
    if (distance < Math.abs(a - b) + .001) return;
    this.goal.copy(this.hip).add(this.axis);
    this.axis.divideScalar(distance);
    // Los codos se recogen hacia atrás y las rodillas hacia delante.
    this.bend.copy(this.pole).addScaledVector(this.axis, -this.pole.dot(this.axis)).normalize()
      .multiplyScalar(leg.bendDirection);
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    this.joint.copy(this.hip).addScaledVector(this.axis, along).addScaledVector(this.bend, Math.sqrt(Math.max(0, a * a - along * along)));

    this.knee.setFromMatrixPosition(lower.matrixWorld);
    this.aim(upper, this.hip, this.knee, this.joint);
    this.knee.setFromMatrixPosition(lower.matrixWorld);
    this.ankle.setFromMatrixPosition(paw.matrixWorld);
    this.aim(lower, this.knee, this.ankle, this.goal);

    const rotation = this.rotation.setFromAxisAngle(UP, yaw).multiply(leg.soleRotation);
    paw.quaternion.copy(lower.getWorldQuaternion(this.parentRotation).invert().multiply(rotation));
    paw.updateWorldMatrix(false, false);
  }

  aim(bone, pivot, child, goal) {
    this.from.copy(child).sub(pivot).normalize();
    this.to.copy(goal).sub(pivot).normalize();
    const turn = this.delta.setFromUnitVectors(this.from, this.to);
    const world = bone.getWorldQuaternion(this.rotation).premultiply(turn);
    bone.quaternion.copy(bone.parent.getWorldQuaternion(this.parentRotation).invert().multiply(world));
    bone.updateWorldMatrix(false, true);
  }
}
