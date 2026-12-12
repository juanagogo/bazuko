import { MathUtils, Quaternion, Vector3 } from 'three';
import { BENCH_EXIT, benchPush } from './stances.js';
import { criticalSpring, snapSpring, spring } from './springs.js';

const { clamp, lerp, smoothstep } = MathUtils;
const abajo = new Vector3(0, -1, 0);
const tibia = new Quaternion(), punta = new Quaternion();
const arriba = new Vector3(0, 1, 0);
// Banca de parque. La última tabla, 6 mm más baja, termina a 24,4 cm del centro.
const frente = .238, tabla = .469 - .006; // comienza el bisel del canto
const alturaCintura = .069; // desde la tabla hasta la base del tronco, en ejes del modelo

/** La raíz física ya viajó con benchPush. Todo el apoyo se resuelve en ejes del modelo. */
export class BancaProcedural {
  constructor(rig, ropa) {
    this.rig = rig;
    this.ropa = ropa;
    this.cinturon = ropa.hipBand.position.clone();
    // Alargar solo hacia abajo, sin subir el borde superior sobre la camiseta.
    const alto = ropa.hipBand.geometry.parameters.height;
    this.holgura = alturaCintura + this.cinturon.y - alto / 2;
    this.estirar = this.holgura / alto;
    this.giro = spring();
    this.cabeceo = spring();
    this.cintura = rig.action.joints.spine.position.y;
    this.apoyos = rig.legs.map((leg, i) => ({
      leg, muslo: ropa.legs[i].upper, tela: ropa.legs[i].lower, tobillo: leg.foot.position.y,
      rodilla: rig.action.joints[leg.lowLeg].position.y
    }));
    this.active = false;
  }

  // El rig restaura las rotaciones y la pelvis antes de evaluar la nueva acción.
  restore(continua = false) {
    if (!this.active) return;
    if (!continua) {
      snapSpring(this.giro);
      snapSpring(this.cabeceo);
    }
    this.active = false;
    const j = this.rig.action.joints;
    j.spine.position.y = this.cintura;
    const { hipBand } = this.ropa;
    hipBand.position.copy(this.cinturon);
    hipBand.quaternion.identity();
    hipBand.scale.setScalar(1);
    for (const { leg, tela, muslo, tobillo, rodilla } of this.apoyos) {
      j[leg.lowLeg].position.y = rodilla;
      leg.foot.position.y = tobillo;
      tela.scale.y = muslo.scale.y = 1;
    }
  }

  apply(bench, look, bulk, time, gaze, dt) {
    const q = Number.isFinite(bench.rise) ? clamp(bench.rise, 0, 1) : 0;
    const rig = this.rig, { action, offset, goal } = rig;
    const j = action.joints, { frame } = action;
    rig.beginStanding();
    this.active = true;
    const talla = frame.getWorldScale(rig.scale).y;
    const viaje = benchPush(q), extender = smoothstep(q, .31, .96);
    const impulso = smoothstep(q, 0, .37) * (1 - smoothstep(q, .46, .95));
    const soltar = smoothstep(q, .38, .82), recoger = smoothstep(q, .64, .97), fin = smoothstep(q, .88, 1);
    const respirar = Math.sin(time * 1.84), balance = Math.sin(time * .83);
    const radio = .085 * Math.sqrt(bulk) * (look.cuerpo === 'b' ? 1.04 : 1);
    const suela = look.zapatos === 'botas' ? .0525 : look.zapatos === 'chanclas' ? .0425 : .05;
    // El muslo toca el canto delantero con la cara inferior del pantalón.
    const asientoZ = .206;
    const flexion = clamp(1.05 + (talla - 1.08) * .38, .96, 1.14);
    const apoyo = tabla + (radio * talla + (frente - asientoZ) * Math.cos(flexion)) / Math.sin(flexion) - .003;
    const inclinacion = (.16 + .015 * respirar) * (1 - extender) + .34 * impulso;
    j.hips.position.set(0, lerp(apoyo / talla, .48 + suela, extender) + .012 * impulso,
      (asientoZ - .1) * (1 - viaje) / talla);
    j.hips.quaternion.identity();
    // Al descansar sobre el asiento la cintura queda entre los muslos y se libera
    // cuando las manos empiezan a empujar, antes de extender las rodillas.
    const sentado = 1 - smoothstep(q, .04, .39);
    j.spine.position.y = this.cintura - Math.max(0, (apoyo - .469) / talla - alturaCintura) * sentado;
    // Al saludar la cabeza gira hacia el vecino y asiente a la altura de sus ojos.
    // La mirada libre ya viene animada y no debe sufrir un segundo retardo.
    let vertical = 0;
    if (bench.eye) {
      const vecino = frame.worldToLocal(goal.copy(bench.eye));
      const altura = j.hips.position.y + j.spine.position.y + j.head.position.y * Math.cos(inclinacion);
      vertical = clamp(Math.atan2(altura - vecino.y, Math.abs(vecino.x)) - .08, -.17, .16);
    }
    const giro = criticalSpring(this.giro, bench.eye ? gaze : 0, 17, dt) + (bench.eye ? 0 : gaze);
    const cabeceo = criticalSpring(this.cabeceo, vertical + (bench.nod || 0), 34, dt);
    j.spine.rotation.set(inclinacion, .16 * giro + .017 * balance, .016 * Math.cos(time * .76));
    j.head.quaternion.setFromEuler(rig.euler.set(.045 - inclinacion * .75 + .024 * Math.sin(time * 1.21) + cabeceo,
      giro * .84 + .062 * Math.sin(time * .63), -.013 * balance, 'YXZ'));
    // El pantalón se asienta sobre la madera. Al girar los hombros o respirar,
    // compensa la rotación del torso para no despegar la tela del asiento.
    if (sentado) {
      const { hipBand } = this.ropa;
      const inversa = rig.worldQ.copy(j.spine.quaternion).invert();
      offset.set(0, this.cinturon.y - this.holgura / 2, -.04);
      hipBand.position.lerp(offset.applyQuaternion(inversa), sentado);
      hipBand.quaternion.slerp(inversa, sentado);
      hipBand.scale.y = 1 + this.estirar * sentado;
    }

    for (const { leg, tela, muslo, tobillo, rodilla } of this.apoyos) {
      const { side, foot } = leg, hip = j[leg.upLeg], knee = j[leg.lowLeg];
      const abrir = side * .135 * (1 - extender);
      const angulo = flexion * (1 - extender);
      // En el modelo cabezón la pierna entera de pie apenas alcanza la altura del
      // asiento. Se reparte la distancia extra entre ambos tramos del pantalón.
      const largoMuslo = lerp(clamp(.316 / talla, -rodilla, .333), -rodilla, extender);
      knee.position.y = -largoMuslo;
      muslo.scale.y = largoMuslo / -rodilla;
      hip.quaternion.setFromEuler(rig.euler.set(-angulo, abrir, 0, 'YXZ'));
      // Exactamente la misma huella en la ida y en la vuelta. Una punta queda
      // ligeramente adelantada hasta recoger los dos pies para caminar.
      const pieZ = (BENCH_EXIT * (1 - viaje) - side * .019 * (1 - recoger)) / talla;
      goal.set(side * (.10 + .036 * (1 - recoger)), suela, pieZ);
      offset.copy(knee.position).applyQuaternion(hip.quaternion).add(hip.position).add(j.hips.position);
      goal.sub(offset);
      const largo = goal.length();
      // El bajo del pantalón sigue al tobillo, sin escalar el zapato.
      foot.position.y = -largo;
      const bajo = look.zapatos === 'botas' ? .07 : look.zapatos === 'chanclas' ? .026 : .038;
      tela.scale.y = lerp(Math.max(1, (largo - bajo) / (.06 + 1.6 * radio * .94)), 1, fin);
      tibia.setFromUnitVectors(abajo, goal.normalize());
      knee.quaternion.copy(hip.quaternion).invert().multiply(tibia);
      punta.setFromAxisAngle(arriba, side * .14 * (1 - recoger));
      foot.quaternion.copy(tibia).invert().multiply(punta);
      if (soltar < 1) {
        // El centro de la mano es una esfera de 7 cm. Apoya sobre el muslo
        // y se abre hacia fuera al descargar el peso sobre los pies.
        const mano = leg.wristTarget.set(0, -largoMuslo * (.56 + .035 * side), radio + .068);
        mano.applyQuaternion(hip.quaternion).add(hip.position).add(j.hips.position);
        mano.x += side * .09 * Math.sin(Math.PI * soltar);
        action._armTo(leg, frame.localToWorld(mano), 1 - soltar);
      }
      if (fin) foot.position.y = lerp(foot.position.y, tobillo, fin);
    }
    if (fin) {
      j.hips.position.lerp(rig.hipsPosition, fin);
      for (const { bone, previous } of rig.slots) bone.quaternion.slerp(previous, fin);
    }
  }
}
