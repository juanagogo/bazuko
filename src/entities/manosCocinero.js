import { MathUtils, Quaternion, Vector3 } from 'three';
import { PoseRig } from '../character/poseRig.js';

const ejeX = new Vector3(1, 0, 0), ejeY = new Vector3(0, 1, 0), ejeZ = new Vector3(0, 0, 1);
const diagonal = .72;
const q = new Quaternion(), local = new Quaternion(), girar = new Quaternion();
const eje = new Vector3(), direccion = new Vector3(), codo = new Vector3(), polo = new Vector3();
const tronco = new Vector3(), hombro = new Vector3(), destino = new Vector3();

// El mango cruza la palma en diagonal. En el plano perpendicular al mango,
// cada falange sigue la tangente a un cilindro del radio del asa más el
// espesor del dedo. Se calcula una vez, en la pose de enlace del cuerpo.
function prepararMano(rig, lado, escala) {
  const derecha = lado === 'right';
  const dedos = derecha ? ejeZ : new Vector3(0, -.42, 1).normalize();
  const palma = derecha ? ejeX : new Vector3(0, -1, -.42).normalize();
  const frente = derecha ? ejeZ.clone().applyAxisAngle(ejeX, -diagonal) : dedos;
  const asa = derecha ? ejeY.clone().applyAxisAngle(ejeX, -diagonal) : new Vector3(-1, 0, 0);
  rig.reset().hand(lado, dedos, palma);
  const mano = rig.joints[lado + 'Hand'];
  const medio = rig.fingers[lado].find(d => d.finger === 'Middle').chain;
  const radio = derecha ? .013 : .011;
  const centro = rig.where(medio[0]).addScaledVector(frente, -.009 / escala).addScaledVector(palma, (radio + .022) / escala);
  for (const { finger, chain } of rig.fingers[lado]) {
    if (finger === 'Thumb') {
      const puntos = derecha ? [[-.043, .002, .044], [-.030, .029, .041], [.005, .008, .038]]
        : [[-.027, .002, .044], [-.025, .032, .034], [-.004, .039, .014]];
      chain.forEach((hueso, i) => {
        const [f, p, a] = puntos[i];
        const v = centro.clone().addScaledVector(frente, f / escala).addScaledVector(palma, p / escala)
          .addScaledVector(asa, a / escala).sub(rig.where(hueso));
        rig.point(hueso, v.x, v.y, v.z);
      });
      continue;
    }
    for (const [i, hueso] of chain.entries()) {
      const delta = rig.where(hueso).sub(centro).multiplyScalar(escala);
      const x = delta.dot(frente), y = delta.dot(palma);
      const espesor = finger === 'Pinky' ? .011 : finger === 'Middle' ? .0175 : .015;
      // La yema es más fina que el nudillo. Recoge la punta al girar
      // el cucharón, mientras la mano de la bandeja descansa más abierta.
      const r = radio + espesor * (derecha ? [1, .91, .54][i] : 1);
      const a = Math.atan2(y, x) + Math.PI / 2 + Math.acos(Math.min(1, r / Math.hypot(x, y)));
      const v = frente.clone().multiplyScalar(Math.cos(a)).addScaledVector(palma, Math.sin(a));
      // Abanico de los nudillos a lo largo del mango inclinado.
      if (derecha) v.addScaledVector(asa, { Index: .24, Middle: .10, Ring: -.12, Pinky: -.27 }[finger]);
      rig.point(hueso, v.x, v.y, v.z);
    }
  }
  const alinear = new Quaternion();
  if (derecha) alinear.setFromAxisAngle(ejeZ, -Math.PI / 2).multiply(q.setFromAxisAngle(ejeX, diagonal));
  return {
    centro: mano.worldToLocal(centro.clone()),
    offset: centro.sub(rig.where(mano)).multiplyScalar(escala).applyQuaternion(alinear),
    orientacion: alinear.multiply(mano.getWorldQuaternion(new Quaternion())),
    dedos: rig.fingers[lado].flatMap(d => d.chain.map(h => [h.name, h.quaternion.clone()]))
  };
}

// Pronación al levantar el cucharón y giro del antebrazo al volcarlo.
// La dirección del mango se da en el plano horizontal del mostrador.
function sostenerCucharon(giro, pose) {
  const rumbo = Math.atan2(-pose.grip.z, pose.grip.x);
  const levantar = MathUtils.smoothstep(pose.right.y, 1.49, 1.62);
  const traslado = MathUtils.smoothstep(rumbo, 1.52, 2.46);
  const vuelta = -1.05 - .41 * levantar - .17 * (pose.push ?? 0) - 1.93 * traslado + .38 * (pose.pour ?? 0);
  giro.multiply(q.setFromAxisAngle(ejeY, rumbo)).multiply(q.setFromAxisAngle(ejeX, vuelta));
}

// Los dos niveles de detalle del mismo cuerpo comparten proporciones y huesos.
export function medidasCocinero(grupo) {
  const rig = new PoseRig(grupo);
  return {
    nombres: Object.fromEntries(Object.entries(rig.joints).map(([k, h]) => [k, h.name])),
    right: prepararMano(rig, 'right', grupo.scale.y),
    left: prepararMano(rig, 'left', grupo.scale.y)
  };
}

function orientar(hueso, meta) {
  hueso.quaternion.copy(hueso.parent.getWorldQuaternion(local).invert().multiply(meta));
}

function rotar(hueso, eje, angulo) {
  q.setFromAxisAngle(eje, angulo).multiply(hueso.getWorldQuaternion(local));
  orientar(hueso, q);
}

function apuntar(origen, hijo, vector) {
  origen.getWorldQuaternion(q);
  eje.copy(hijo.position).normalize().applyQuaternion(q);
  girar.setFromUnitVectors(eje, vector.normalize()).multiply(q);
  orientar(origen, girar);
}

// Ángulo mínimo para que la muñeca quede dentro del alcance, sin alargar
// huesos ni deslizar los pies. El hombro describe un arco sobre la columna.
function inclinacion(brazo, inversa) {
  brazo.arriba.getWorldPosition(hombro).sub(tronco).applyQuaternion(inversa);
  destino.copy(brazo.meta).sub(tronco).applyQuaternion(inversa);
  const a = Math.hypot(hombro.y, hombro.z), b = Math.hypot(destino.y, destino.z);
  const largo = brazo.a + brazo.b - .006;
  const cos = (a*a + b*b + (destino.x - hombro.x) ** 2 - largo*largo) / (2 * a * b);
  const arco = Math.atan2(destino.z, destino.y) - Math.atan2(hombro.z, hombro.y);
  return arco - Math.acos(MathUtils.clamp(cos, -1, 1));
}

function alcanzar(brazo, frente) {
  const { arriba, abajo, mano, a, b, signo, meta } = brazo;
  arriba.getWorldPosition(hombro);
  const r = MathUtils.clamp(direccion.subVectors(meta, hombro).length(), Math.abs(a - b) + .001, a + b - .001);
  direccion.normalize();
  const h = (a*a - b*b + r*r) / (2*r);
  polo.set(signo * .51, -1, -.38).applyQuaternion(frente);
  polo.addScaledVector(direccion, -polo.dot(direccion)).normalize();
  codo.copy(direccion).multiplyScalar(h).addScaledVector(polo, Math.sqrt(Math.max(0, a*a - h*h)));
  destino.copy(direccion).multiplyScalar(r).sub(codo);
  apuntar(arriba, abajo, codo);
  apuntar(abajo, mano, destino);
  if (!brazo.dedos.length) return orientar(mano, brazo.giro);
  // El antebrazo acompaña parte de la rotación axial al volcar el cucharón.
  q.copy(brazo.giro).multiply(mano.getWorldQuaternion(local).invert());
  const giro = destino.x * q.x + destino.y * q.y + destino.z * q.z;
  q.set(destino.x * giro, destino.y * giro, destino.z * giro, q.w).normalize();
  girar.identity().slerp(q, .53).multiply(abajo.getWorldQuaternion(local));
  orientar(abajo, girar);
  orientar(mano, brazo.giro);
  for (const [hueso, rotacion] of brazo.dedos) hueso.quaternion.copy(rotacion);
}

export class ManosCocinero {
  constructor(cuerpo, medidas) {
    const grupo = cuerpo.group;
    const hueso = k => medidas ? grupo.getObjectByName(medidas.nombres[k]) : cuerpo.rig[k];
    this.espalda = hueso('spine');
    this.cuello = hueso('neck');
    this.cabeza = hueso('head');
    this.frente = new Quaternion();
    this.inversa = new Quaternion();
    this.brazos = ['right', 'left'].map(lado => {
      const arriba = hueso(lado + 'Arm'), abajo = hueso(lado + 'ForeArm'), mano = hueso(lado + 'Hand');
      const centro = medidas?.[lado].centro ?? cuerpo.centroPalma[lado];
      const { orientacion, offset, dedos } = medidas?.[lado] ?? { orientacion: new Quaternion(), offset: centro, dedos: [] };
      arriba.getWorldPosition(hombro);
      abajo.getWorldPosition(codo);
      mano.getWorldPosition(destino);
      return { arriba, abajo, mano, lado, centro, signo: lado === 'right' ? -1 : 1,
        a: hombro.distanceTo(codo), b: codo.distanceTo(destino), orientacion, offset,
        dedos: dedos.map(([nombre, rotacion]) => [grupo.getObjectByName(nombre), rotacion]),
        giro: new Quaternion(), meta: new Vector3() };
    });
    this.base = [this.espalda, this.cuello, this.cabeza, ...this.brazos.flatMap(b => [b.arriba, b.abajo, b.mano, ...b.dedos.map(d => d[0])])]
      .filter(Boolean).map(h => [h, h.quaternion.clone()]);
  }

  restaurar() {
    for (const [h, rotacion] of this.base) h.quaternion.copy(rotacion);
  }

  aplicar(grupo, pose, minimo, mirar) {
    for (const [h, rotacion] of this.base) rotacion.copy(h.quaternion);
    grupo.getWorldQuaternion(this.frente);
    this.inversa.copy(this.frente).invert();
    this.espalda.getWorldPosition(tronco);
    // Adelanta el hombro que empuja la bandeja. Al mismo tiempo le deja
    // sitio al codo contrario para bajar el cucharón de vuelta a la olla.
    const avance = pose.push ?? 0;
    if (avance) {
      const giro = .38 * avance * (2 - avance);
      eje.copy(ejeY).applyQuaternion(this.frente);
      rotar(this.espalda, eje, -giro);
      if (this.cuello) rotar(this.cuello, eje, .42 * giro);
      rotar(this.cabeza, eje, (this.cuello ? .58 : 1) * giro);
    }
    let angulo = minimo;
    for (const brazo of this.brazos) {
      const rotacion = brazo.giro.copy(this.frente);
      if (brazo.lado === 'right') sostenerCucharon(rotacion, pose);
      brazo.meta.copy(pose[brazo.lado]).applyMatrix4(grupo.matrixWorld)
        .sub(destino.copy(brazo.offset).applyQuaternion(rotacion));
      rotacion.multiply(brazo.orientacion);
      angulo = Math.max(angulo, inclinacion(brazo, this.inversa));
    }
    this.inclinacion = Math.min(.81, angulo);
    eje.copy(ejeX).applyQuaternion(this.frente);
    rotar(this.espalda, eje, this.inclinacion);
    // Al entregar, conserva los ojos a nivel del cliente aunque tenga
    // que inclinar el torso para extender el brazo por encima de la mesa.
    const levantar = -(.77 + .28 * mirar) * this.inclinacion;
    if (this.cuello) rotar(this.cuello, eje, .42 * levantar);
    rotar(this.cabeza, eje, (this.cuello ? .58 : 1) * levantar);
    for (const brazo of this.brazos) alcanzar(brazo, this.frente);
  }
}
