import { Quaternion, Vector3 } from 'three';
import { PoseRig } from '../character/poseRig.js';

const q = new Quaternion(), aims = new Quaternion(), parent = new Quaternion();
const from = new Vector3(), toward = new Vector3(), direction = new Vector3(), pole = new Vector3();
const shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3();

// La mano se orienta en el espacio del mostrador. Los dedos y la separación entre
// la muñeca y el objeto se calculan una sola vez a partir de la mano de este cuerpo.
function postura(rig, lado, dedos, palma, curva, pulgar, escala) {
  rig.reset().hand(lado, new Vector3(...dedos), new Vector3(...palma)).curl(lado, curva, pulgar);
  const mano = rig.joints[lado + 'Hand'];
  const pinza = rig.fingers[lado].map(dedo => dedo.chain);
  // En reposo los dedos vecinos descansan juntos. Al anotar se deja libre la pinza del índice y pulgar.
  const eje = cadena => rig.where(cadena[1]).sub(rig.where(cadena[0])).normalize();
  const medio = eje(pinza[1]);
  for (const i of [0, 2, 3]) {
    if (i === 0 && curva > .4) continue;
    const v = eje(pinza[i]).lerp(medio, .63);
    rig.point(pinza[i][0], v.x, v.y, v.z);
  }
  const ancla = curva > .4
    ? rig.where(pinza[0][2]).lerp(rig.where(pinza[4][2]), .5)
    : rig.where(pinza[1][0]).lerp(rig.where(pinza[1][1]), .34);
  return {
    offset: ancla.sub(rig.where(mano)).multiplyScalar(escala),
    palma: mano.getWorldQuaternion(new Quaternion()),
    dedos: pinza.flat().map(hueso => hueso.quaternion.clone())
  };
}

function orientar(hueso, destino) {
  hueso.quaternion.copy(hueso.parent.getWorldQuaternion(parent).invert().multiply(destino));
}

function apuntar(hueso, hijo, destino) {
  hueso.getWorldQuaternion(q);
  from.copy(hijo.position).normalize().applyQuaternion(q);
  aims.setFromUnitVectors(from, toward.copy(destino).normalize()).multiply(q);
  orientar(hueso, aims);
}

/** Dos tramos de longitud fija. El codo cae junto al cuerpo para librar el marco de la vitrina. */
function alcanzar(brazo, destino) {
  const { arriba, abajo, mano, a, b, signo } = brazo;
  arriba.getWorldPosition(shoulder);
  const distancia = direction.subVectors(destino, shoulder).length();
  direction.normalize();
  const r = Math.max(Math.abs(a - b) + .001, Math.min(distancia, a + b - .001));
  const eje = (a * a - b * b + r * r) / (2 * r);
  pole.set(signo * .19, -1, -.19);
  pole.addScaledVector(direction, -pole.dot(direction)).normalize();
  elbow.copy(direction).multiplyScalar(eje).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - eje * eje)));
  apuntar(arriba, abajo, elbow);
  apuntar(abajo, mano, direction.multiplyScalar(r).sub(elbow));
}

export class ManosTendera {
  constructor(grupo) {
    const rig = new PoseRig(grupo);
    const escala = grupo.scale.y;
    const hueso = ref => grupo.getObjectByName(ref.name);
    this.espalda = hueso(rig.joints.spine);
    this.brazos = ['left', 'right'].map((lado, i) => {
      const arriba = hueso(rig.joints[lado + 'Arm']), abajo = hueso(rig.joints[lado + 'ForeArm']);
      const mano = hueso(rig.joints[lado + 'Hand']), signo = i ? -1 : 1;
      const dedos = rig.fingers[lado].flatMap(dedo => dedo.chain.map(hueso));
      const descanso = postura(rig, lado, [-signo * .32, -.28, 1], [-signo * .44, -1, 0], .19, .12, escala);
      const gesto = i
        ? postura(rig, lado, [.66, -.25, 1], [.93, -.66, -.2], .59, .47, escala)
        : postura(rig, lado, [-.49, .3, 1], [-.74, .7, -.18], .17, .09, escala);
      const bolsa = postura(rig, lado, [-signo * .32, .05, 1], [-signo, .09, -.16], .13, .18, escala);
      return { arriba, abajo, mano, dedos, signo, descanso, gesto, bolsa, a: rig.length.arm * escala, b: rig.length.forearm * escala };
    });
    this.base = [this.espalda, ...this.brazos.flatMap(b => [b.arriba, b.abajo, b.mano, ...b.dedos])]
      .map(hueso => ({ hueso, anterior: hueso.quaternion.clone() }));
  }

  restaurar() {
    for (const { hueso, anterior } of this.base) hueso.quaternion.copy(anterior);
  }

  aplicar(contacto, saludar, escribir, tomar) {
    for (const { hueso, anterior } of this.base) anterior.copy(hueso.quaternion);
    q.setFromAxisAngle(from.set(1, 0, 0), contacto.lean).multiply(this.espalda.getWorldQuaternion(parent));
    orientar(this.espalda, q);
    // El apoyo de los pies y la altura de hombros cambian con el cuerpo disponible.
    // El paquete llega hasta donde alcancen ambas manos, incluso al cambiar el peso de pierna.
    let falta = 0;
    if (tomar === 1) {
      for (const { signo, arriba, bolsa, a, b } of this.brazos) {
        arriba.getWorldPosition(shoulder);
        wrist.copy(signo === 1 ? contacto.left : contacto.right).sub(bolsa.offset).sub(shoulder);
        const alcance = Math.sqrt(Math.max(0, (a + b - .002) ** 2 - wrist.x ** 2 - wrist.y ** 2));
        falta = Math.max(falta, wrist.z - alcance);
      }
      contacto.left.z -= falta;
      contacto.right.z -= falta;
    }
    for (const brazo of this.brazos) {
      const { descanso, gesto, bolsa, mano, dedos, signo } = brazo;
      const fase = signo === 1 ? saludar : escribir;
      const meta = signo === 1 ? contacto.left : contacto.right;
      wrist.copy(descanso.offset).lerp(gesto.offset, fase).lerp(bolsa.offset, tomar).negate().add(meta);
      alcanzar(brazo, wrist);
      q.copy(descanso.palma).slerp(gesto.palma, fase).slerp(bolsa.palma, tomar);
      orientar(mano, q);
      for (let i = 0; i < dedos.length; i++) {
        dedos[i].quaternion.copy(descanso.dedos[i]).slerp(gesto.dedos[i], fase).slerp(bolsa.dedos[i], tomar);
      }
    }
    return falta;
  }
}
