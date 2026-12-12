import { Group, InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import { createRealisticCharacter } from '../../character/RealisticCharacter.js';
import { createPhone } from '../../character/props.js';
import { rideFrame, transitPath } from '../../core/TransitPath.js';
import { MeshKit } from './MeshKit.js';
import { METRO } from './MetroBogota.js';
import { BANCA, ESTACIONES, mobiliarioAnden, PISO } from './mobiliarioAnden.js';
import { TRANSIT_ANCHORS } from './streetLifePlaces.js';
import { withVisualRandom } from './VisualRandom.js';

// Distancia al eje de la vía y posición en la Caracas, en metros. Entre
// viajeros queda un paso libre frente a cada acceso (Z 115 y 193).
const reparto = [
  { x: 5.54, z: 90.67, sexo: 'mujer', edad: 'joven', arriba: '#b46633', abajo: '#30435c',
    giro: -.22, postura: 'brazos-cruzados', mira: true, prenda: 'morral' },
  { x: 5.42, z: 94.49, sexo: 'hombre', edad: 'mayor', arriba: '#385d55', abajo: '#6e5b49',
    giro: .42, postura: 'manos-atras', mira: true, gorro: true },
  { x: BANCA - .1, z: ESTACIONES[0].banca, sexo: 'mujer', edad: 'adulto', arriba: '#744b77', abajo: '#3b3632',
    postura: 'banca', mira: true },
  { x: 5.49, z: 103.35, sexo: 'hombre', edad: 'adulto', arriba: '#8ca2b1', abajo: '#323844',
    paso: 1.34, prenda: 'maletin' },
  { x: 5.36, z: 106.42, sexo: 'mujer', edad: 'joven', arriba: '#c9ab70', abajo: '#59433d',
    giro: -.62, postura: 'celular' },
  { x: 5.56, z: 110.28, sexo: 'hombre', edad: 'joven', arriba: '#884545', abajo: '#344559',
    giro: 1.13, postura: 'hablar', pareja: 1, patron: 'franela' },
  { x: 5.47, z: 111.5, sexo: 'mujer', edad: 'adulto', arriba: '#4c7c88', abajo: '#34393d',
    giro: -1.12, postura: 'brazos-cruzados', pareja: -1, prenda: 'bolso' },

  { x: 5.53, z: 189.74, sexo: 'hombre', edad: 'adulto', arriba: '#ab674a', abajo: '#353638',
    giro: .28, postura: 'bolsillos', mira: true },
  { x: 5.45, z: 196.31, sexo: 'mujer', edad: 'adulto', arriba: '#47705c', abajo: '#46443b',
    giro: -.35, postura: 'telefono', prenda: 'bolso' },
  { x: 5.56, z: 197.61, sexo: 'hombre', edad: 'joven', arriba: '#6b6a8b', abajo: '#373b46',
    giro: .29, postura: 'cambiar-peso', mira: true, prenda: 'morral' },
  { x: 5.53, z: 201.08, sexo: 'mujer', edad: 'adulto', arriba: '#aa4552', abajo: '#484353',
    paso: 1.14, prenda: 'bolsa' },
  { x: BANCA - .1, z: ESTACIONES[1].banca + .66, sexo: 'mujer', edad: 'mayor', arriba: '#45628a', abajo: '#534538',
    postura: 'banca', mira: true, patron: 'rayas' },
  { x: 5.34, z: 208.03, sexo: 'hombre', edad: 'adulto', arriba: '#93633a', abajo: '#343c49',
    giro: .16, postura: 'brazos-cruzados', mira: true },
  { x: 5.62, z: 209.62, sexo: 'mujer', edad: 'joven', arriba: '#839678', abajo: '#474257',
    giro: -.52, postura: 'celular', gorro: true }
];

const accesorios = { morral: '#263646', maletin: '#442e22', bolsa: '#dfbb79', bolso: '#743c2a' };

// Partes y andar ya cargados por la partida. Al montar otra instancia los
// huesos, la ropa teñida y las animaciones quedan separados de los peatones.
function vestir(vecinos, ficha, i, sentido) {
  const mismoSexo = vecinos.filter(v => v.look.real.sexo === ficha.sexo);
  const mismaEdad = mismoSexo.filter(v => v.look.real.edad === ficha.edad);
  const lista = mismaEdad.length ? mismaEdad : mismoSexo.length ? mismoSexo : vecinos;
  const { look: modelo, andar } = lista[(i + (sentido < 0 ? 3 : 0)) % lista.length];
  const { sexo, edad, barba, cabeza } = modelo.real;
  const { patron, prenda, postura } = ficha;
  const { arriba, abajo } = sentido > 0 ? ficha : reparto[(i + 5) % reparto.length];
  const armario = lista.map(v => v.look.real).filter(r => r.edad === edad && r.sexo === sexo);
  const pieza = (k, orden) => orden.find(id => armario.some(r => r[k] === id)) ?? modelo.real[k];
  const oficina = prenda === 'maletin';
  const ropa = oficina ? pieza('ropa', ['camisa', 'chaqueta', 'saco']) : modelo.real.ropa;
  const calzado = oficina ? pieza('calzado', ['zapatos', 'tenis', 'botas']) : modelo.real.calzado;
  const pelo = ficha.pareja && sexo === 'mujer' ? pieza('pelo', ['cola', 'corto']) : modelo.real.pelo;
  const look = {
    piel: modelo.piel, peloColor: modelo.peloColor, ojos: modelo.ojos, acabadoCivil: true, desgaste: 0,
    real: {
      sexo, edad, pelo, barba, ropa, calzado, cabeza: ficha.gorro ? cabeza : 'sin-sombrero',
      talla: postura === 'banca' ? undefined : modelo.real.talla,
      tonos: { arriba, abajo, patron, patronColor: '#e3bc8c' },
      accesorios: prenda ? [{ id: prenda, color: accesorios[prenda] }] : []
    }
  };
  return createRealisticCharacter(look, { lod: ficha.x > 5.54, andar, buildVisual: withVisualRandom });
}

function colocar(body, ficha, i, sentido) {
  const { postura, paso, pareja, giro, x, z } = ficha;
  const grupo = body.group;
  grupo.name = 'Viajero del Metro ' + (i + 1);
  grupo.visible = false;
  grupo.position.set(METRO.x + sentido * x, PISO, z);
  grupo.rotation.y = paso ? (sentido > 0 ? Math.PI : 0) : sentido * ((giro ?? 0) - Math.PI / 2);
  if (postura === 'celular' || postura === 'telefono') body.hold(createPhone(), 'telefono');
  grupo.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = false;
    if (!o.material.userData.shared) o.material.forceSinglePass = true;
  });
  const pose = { stance: postura, speed: paso ? paso / grupo.scale.z : 0 };
  if (pareja) {
    const otro = reparto[i + pareja];
    pose.conversationEye = new Vector3(METRO.x + sentido * otro.x, PISO + 1.65, otro.z);
    pose.speaking = postura === 'hablar';
  }
  if (postura === 'banca') pose.bench = { portal: true, yaw: grupo.rotation.y, advance: 0 };
  if (paso) pose.style = { carry: 'izquierda', sway: .31 };
  return { body, ficha, pose, fase: .67 + (i * .317) % 2 };
}

function sombras() {
  const k = new MeshKit({ alpha: true });
  k.disc([0, 0, 0], [0, 1, 0], 1, 14, [0, 0, 0, .46], { edge: [0, 0, 0, 0] });
  const m = new InstancedMesh(k.geometry(),
    new MeshBasicMaterial({ transparent: true, depthWrite: false, vertexColors: true }), 3 * reparto.length);
  m.frustumCulled = false;
  m.count = 0;
  const matriz = new Matrix4(), escala = new Vector3();
  const suelas = [{ center: new Vector3() }, { center: new Vector3() }];
  function apoyo(body, sentada, sentido) {
    const p = body.group.position, radio = sentada ? .32 : .43;
    matriz.makeScale(radio, 1, radio).setPosition(p.x - (sentada ? .44 * sentido : 0), PISO + .007, p.z);
    m.setMatrixAt(m.count++, matriz);
    // La carga de la zancada se reparte entre talón y puntera. La sombra se
    // encoge hasta desaparecer al despegar la suela de la baldosa.
    for (const pie of suelas) pie.valid = false;
    body.sampleSoleContacts(suelas);
    for (const { center, valid, yaw, width, length } of suelas) {
      if (!valid) continue;
      const f = Math.min(1, 1 - (center.y - PISO - .035) * 10);
      if (f <= .03) continue;
      matriz.makeRotationY(yaw).scale(escala.set(width * 1.2 * f, 1, length * 1.3 * f))
        .setPosition(center.x, PISO + .009, center.z);
      m.setMatrixAt(m.count++, matriz);
    }
  }
  return { sombra: m, apoyo };
}

/** Escenografía efímera. Se ancla al mundo y solo vive en la toma lateral. */
export function crearAndenMetro(game, direction) {
  const group = withVisualRandom(() => new Group());
  group.name = 'Pasajeros y andén del Metro';
  const muebles = withVisualRandom(() => mobiliarioAnden(direction));
  const { sombra, apoyo } = withVisualRandom(sombras);
  group.add(muebles.group, sombra);
  const norte = TRANSIT_ANCHORS.find(a => a.id === 'metro72');
  const sur = TRANSIT_ANCHORS.find(a => a.id === 'metro26');
  const recorrido = direction > 0 ? transitPath(norte, sur) : transitPath(sur, norte);
  const marco = {}, ventana = new Vector3(), viajeros = [];
  const vecinos = (game.world.active?.npcs ?? []).filter(n => n.fullChar?.animationProfile && n.lodChar && n.look?.real &&
    !['descalzo', 'tenis-rotos'].includes(n.look.real.calzado) && !['short', 'rota'].includes(n.look.real.ropa));
  let fin = false, anterior = -1;
  const ready = Promise.all(!vecinos.length ? [] : reparto.map(async (ficha, i) => {
    const body = await vestir(vecinos, ficha, i, direction);
    if (fin) { body.dispose(); return; }
    const viajero = withVisualRandom(() => colocar(body, ficha, i, direction));
    viajeros.push(viajero);
    group.add(body.group);
  }));

  function update(t, speed, daylight, wetness) {
    if (fin) return;
    rideFrame(recorrido, t, marco);
    muebles.update(daylight, wetness);
    ventana.set(marco.x, marco.y, marco.z);
    const dt = t - anterior;
    anterior = t;
    sombra.count = 0;
    sombra.material.opacity = .74 + .26 * daylight - .08 * wetness;
    for (const { body, ficha, pose, fase } of viajeros) {
      const { group: modelo } = body;
      const p = modelo.position;
      if (ficha.paso) {
        const sale = (ficha.z < 150) === (direction > 0);
        const tiempo = Math.max(-1.36, Math.min(1.36, t - (sale ? 1.32 : 4.02)));
        p.z = ficha.z - direction * tiempo * ficha.paso;
      }
      // Ventanilla de 58° verticales, con su marco y los 0,08 rad del
      // asiento oblicuo. El margen cubre brazos, bolsos y zancadas.
      const dx = Math.abs(p.x - marco.x), dz = (p.z - marco.z) * direction;
      const visible = Math.abs(dz - .08 * dx) < .82 * (dx + .08 * dz) + .83;
      const entra = !modelo.visible || dt < 0 || dt > .3;
      modelo.visible = visible;
      if (!visible) continue;
      if (ficha.mira) pose.conversationEye = ventana;
      if (ficha.pareja) pose.conversationNod = .045 * Math.sin(t * 7 + fase);
      if (entra) body.snapPose();
      if (entra || dt > 0) body.update(entra ? fase : dt, pose);
      apoyo(body, ficha.postura === 'banca', direction);
    }
    sombra.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    if (fin) return;
    fin = true;
    group.removeFromParent();
    for (const { body } of viajeros) body.dispose();
    viajeros.length = 0;
    muebles.dispose();
    sombra.dispose();
    sombra.geometry.dispose();
    sombra.material.dispose();
    group.clear();
  }
  return { group, ready, update, dispose };
}
