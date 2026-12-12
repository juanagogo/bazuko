import * as THREE from 'three';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { Piezas } from './puestoPiezas.js';

const SURFACE = 1.02;
export const BASKET_SHELF = Object.freeze({ y: .86, z: 1.23 });
const POT_X = -.72, POT_Z = .34;
const STEEL = '#b5b8b3', SHADOW_STEEL = '#757a78', EDGE_STEEL = '#c6c8c0';
const BROTH = '#b57f34';

// Las piezas móviles tienen sus pivotes en el fondo del cucharón y de la
// bandeja. Las dos asas se construyen en el mismo marco que usan las manos.
export const CUCHARON = Object.freeze({
  x: POT_X + .08, y: SURFACE + .298, z: POT_Z - .12, giro: .75,
  radio: .071, alto: .055, agarre: .252, altura: .151
});
export const BANDEJA = Object.freeze({
  x: .35, y: SURFACE, z: .26, avance: .192,
  asaX: -.14, asaY: .076, asaZ: -.205,
  tazaX: -.174, tazaY: .009, tazaZ: .016
});

function spun(pieces, points, at, color, segments = 24) {
  const profile = points.map(([radius, y]) => new THREE.Vector2(radius, y));
  pieces.pieza(new THREE.LatheGeometry(profile, segments), color, at);
}

function rod(pieces, from, to, radius, color, segments = 8) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), direction = b.clone().sub(a);
  const axis = new THREE.Vector3(0, 1, 0);
  const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), segments, 1, true);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(axis, direction.normalize()));
  pieces.pieza(geometry, color, a.add(b).multiplyScalar(.5).toArray());
}

// Sombra de contacto incorporada al mismo lote del soporte. Se apaga en
// el borde exterior para integrarse también en el nivel sin sombras.
function apoyo(p, base, x, y, z, radio, aspecto = 1) {
  p.pieza(new THREE.RingGeometry(.67, 1, 24), base, [x, y, z], [-Math.PI / 2, 0, 0], [radio, radio * aspecto, 1]);
  const { position, color } = p.partes.at(-1).attributes;
  const tinta = new THREE.Color(base).multiplyScalar(.35);
  for (let i = 0; i < position.count; i++) {
    if (Math.hypot(position.getX(i) - x, (position.getZ(i) - z) / aspecto) < radio * .85) {
      color.setXYZ(i, tinta.r, tinta.g, tinta.b);
    }
  }
}

function cabinet(pieces) {
  pieces.caja(2.53, .13, .61, '#242e2b', [0, .215, .28]);
  pieces.caja(2.58, .71, .67, '#3d5a51', [0, .596, .30]);
  for (const x of [-.85, 0, .85]) {
    pieces.caja(.805, .602, .024, '#496558', [x, .590, .64]);
    pieces.caja(.805, .015, .029, '#597164', [x, .896, .644]);
    pieces.caja(.805, .019, .021, '#304940', [x, .283, .644]);
  }
  for (const x of [-1.286, 1.286]) pieces.caja(.018, .702, .66, '#52655d', [x, .596, .30]);
}

function countertop(pieces) {
  pieces.caja(2.70, .062, .756, STEEL, [0, SURFACE - .031, .30]);
  apoyo(pieces, STEEL, POT_X, SURFACE + .0006, POT_Z, .336);
  // Repisa de recibo al frente. La canasta se apoya aquí sin tapar la olla ni la bandeja servida.
  pieces.caja(.74, .042, .80, STEEL, [0, BASKET_SHELF.y - .021, BASKET_SHELF.z - .19]);
  for (const x of [-.24, .24]) rod(pieces, [x, .55, .64], [x, BASKET_SHELF.y - .043, 1.32], .017, SHADOW_STEEL);
  // Una pestaña doblada y una vuelta redonda reparten los reflejos en el canto de entrega.
  pieces.caja(2.69, .031, .021, SHADOW_STEEL, [0, SURFACE - .060, .676]);
  rod(pieces, [-1.34, SURFACE - .017, .678], [1.34, SURFACE - .017, .678], .017, EDGE_STEEL);
  pieces.caja(2.68, .075, .022, STEEL, [0, SURFACE + .033, -.068]);
  pieces.caja(2.66, .010, .024, EDGE_STEEL, [0, SURFACE + .072, -.068]);
}

function stockpot(pieces) {
  const at = [POT_X, SURFACE, POT_Z];
  // Asa, pared y borde redoblado. El regreso del perfil forma la cara interior de la olla.
  spun(pieces, [[0, 0], [.257, 0], [.288, .020], [.301, .071], [.310, .392], [.322, .403],
    [.323, .414], [.315, .422], [.302, .418], [.294, .396], [.286, .075], [.255, .032], [0, .032]], at, STEEL, 32);
  spun(pieces, [[.287, .041], [.300, .062], [.298, .082]], at, SHADOW_STEEL, 32);
  // Dos nervaduras de la lámina prensada, una debajo de las asas y otra
  // sobre el fondo encapsulado. El canto más claro recibe la luz del toldo.
  for (const [y, r] of [[.095, .302], [.264, .307]]) {
    spun(pieces, [[r - .001, y], [r + .002, y + .003], [r + .002, y + .007]], at, '#969c99', 32);
    spun(pieces, [[r + .002, y + .007], [r - .001, y + .01]], at, EDGE_STEEL, 32);
  }
  for (const side of [-1, 1]) {
    const atGrip = (span, z) => [POT_X + side * span, SURFACE + .309, POT_Z + z];
    const curva = [[.302, -.083], [.372, -.083], [.395, -.076], [.402, -.056],
      [.402, .056], [.395, .076], [.372, .083], [.302, .083]];
    const eje = new THREE.CatmullRomCurve3(curva.map(([r, z]) => new THREE.Vector3(...atGrip(r, z))));
    pieces.pieza(new THREE.TubeGeometry(eje, 16, .012, 8), SHADOW_STEEL);
    pieces.tubo(.016, .016, .113, 10, '#444a46', atGrip(.402, 0), [Math.PI / 2, 0, 0]);
    for (const z of [-.083, .083]) {
      pieces.tubo(.022, .022, .018, 12, EDGE_STEEL, atGrip(.303, z), [0, 0, Math.PI / 2]);
      pieces.tubo(.017, .017, .005, 10, '#858a85', atGrip(.402, z * .64), [Math.PI / 2, 0, 0]);
    }
  }
}

function alimento(p, color, at, escala, giro = 0, detalle = 0) {
  p.pieza(new THREE.IcosahedronGeometry(1, detalle), color, at, [0, giro, 0], escala);
}

// La misma sopa en la olla y en la taza. Trozos de papa, carne y plátano,
// una rueda de mazorca, cilantro y pequeñas gotas de grasa en la superficie.
export function caldoSancocho(p, servido = false) {
  const radio = servido ? .089 : .289;
  p.tubo(radio, radio - .001, .003, servido ? 24 : 32, BROTH, [0, -.0015, 0]);
  const presas = servido ? [
    [-.035, .022, .023, '#f5d781'], [.004, -.043, .023, '#edb247'], [-.046, -.024, .018, '#9f5634']
  ] : [
    [-.155, .06, .046, '#e0a344'], [.2, -.112, .037, '#d9a447'], [.172, .113, .052, '#e8bd6f'],
    [-.10, -.16, .043, '#a96038'], [.066, .18, .045, '#f1c564'], [.03, .031, .038, '#965334']
  ];
  for (const [x, z, r, color] of presas) {
    alimento(p, color, [x, r * .12, z], [r * 1.2, r * .56, r * .8], x * 21, 1);
  }
  const escala = servido ? 1 : 1.75;
  const eje = servido ? [.038, 0, .016] : [-.19, 0, -.062];
  p.en(eje, [0, -.57, 0], () => {
    const r = .015 * escala;
    p.tubo(r, r, 2.4 * r, 12, '#e3b04b', [0, -.002, 0], [Math.PI / 2, 0, 0]);
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
      const angulo = i * .62;
      alimento(p, i === j ? '#f9d265' : '#efb42c', [r * Math.sin(angulo), r * Math.cos(angulo) - .002, j * r * .77],
        [r * .34, r * .32, r * .4]);
    }
  });
  const cantidad = servido ? 34 : 60;
  for (let i = 0; i < cantidad; i++) {
    const a = i * 2.39996, r = radio * (.17 + .76 * Math.sqrt(i / cantidad));
    const x = r * Math.cos(a), z = r * Math.sin(a);
    if (!servido && Math.hypot(x - .08, z + .12) < .086) continue;
    if (i % 3 === 0) {
      p.disco(.007 * escala, 6, '#567043', [x, .0012, z], [1.08, .47], a + .27);
      p.disco(.005 * escala, 5, '#82a137', [x + .004, .0017, z], [1, .54], a - 1.05);
    } else {
      p.disco((.002 + (i % 4) * .0006) * escala, 7, i % 2 ? '#d79c3d' : '#edb458', [x, .0006, z]);
    }
  }
}

function sancocho(pieces) {
  pieces.en([POT_X, SURFACE + .344, POT_Z], [0, 0, 0], () => caldoSancocho(pieces));
}

function ladle(pieces) {
  const { radio, alto, agarre, altura } = CUCHARON;
  spun(pieces, [[0, 0], [.026, .005], [.05, .022], [.067, .047], [radio, alto],
    [.064, alto], [.048, .036], [.032, .022], [.016, .014], [0, .011]], [0, 0, 0], STEEL);
  // El cuello se levanta antes del borde de la olla. El puño queda detrás
  // del vapor y gira sobre el eje largo del mango, paralelo a X local.
  rod(pieces, [.057, .039, 0], [.124, altura, 0], .009, STEEL);
  rod(pieces, [.119, altura - .003, 0], [agarre - .053, altura, 0], .009, EDGE_STEEL);
  pieces.tubo(.013, .013, .153, 12, '#80432e', [agarre, altura, 0], [0, 0, Math.PI / 2]);
  for (const d of [-.073, .073]) pieces.tubo(.014, .014, .009, 12, EDGE_STEEL, [agarre + d, altura, 0], [0, 0, Math.PI / 2]);
}

function trayPoints(width, depth, y) {
  const r = .026, x = width / 2 - r, z = depth / 2 - r;
  const corners = [[x, z], [-x, z], [-x, -z], [x, -z]];
  return corners.flatMap(([cx, cz], i) => [0, 1, 2].map(j => {
    const a = (i * 2 + j) * Math.PI / 4;
    return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  }));
}

/** Base cóncava y canto de una bandeja moldeada. El exterior toca la mesa o la banda inferior. */
function tray(pieces, width, depth, color, at, yaw = 0) {
  const rings = [trayPoints(width - .065, depth - .065, .008), trayPoints(width - .026, depth - .026, .031),
    trayPoints(width, depth, .031), trayPoints(width - .012, depth - .012, 0)];
  const positions = [], count = rings[0].length;
  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    positions.push(0, .008, 0, ...rings[0][next], ...rings[0][i]);
    for (let r = 0; r < rings.length - 1; r++) {
      const a = rings[r][i], b = rings[r][next], c = rings[r + 1][next], d = rings[r + 1][i];
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  pieces.pieza(geometry, color, at, [0, yaw, 0]);
}

function bowl(pieces, radius, height, color, at) {
  spun(pieces, [[0, 0], [radius * .59, 0], [radius * .68, height * .11], [radius * .96, height * .80],
    [radius, height], [radius * .91, height], [radius * .58, height * .20], [0, height * .20]], at, color, 20);
}

function cuchara(p, x, y, z, giro) {
  p.en([x, y, z], [0, giro, 0], () => {
    p.pieza(new THREE.CylinderGeometry(.004, .008, .14, 8), STEEL, [-.022, .007, 0],
      [0, 0, -Math.PI / 2 + .036], [.38, 1, 1]);
    alimento(p, STEEL, [-.091, .0045, 0], [.011, .003, .008]);
    const perfil = [[0, 0], [.01, .002], [.017, .008], [.0175, .01], [.016, .01], [.009, .0036], [0, .0016]];
    const puntos = perfil.map(([r, h]) => new THREE.Vector2(r, h));
    p.pieza(new THREE.LatheGeometry(puntos, 12), EDGE_STEEL, [.07, .0006, 0], [0, 0, 0], [1.58, 1, 1]);
  });
}

function seco(p, y) {
  const at = [.05, y, .013];
  bowl(p, .111, .026, '#eee2bb', at);
  spun(p, [[.106, .02], [.112, .026], [.106, .027], [.104, .026]], at, '#387d74', 20);
  // Arroz moldeado con los granos sueltos sobre el domo.
  const arroz = new THREE.SphereGeometry(1, 16, 6, 0, 2 * Math.PI, 0, Math.acos(-.235));
  p.pieza(arroz, '#e6dbb9', [.012, y + .013, .017], [0, .21, 0], [.05, .033, .042]);
  for (let i = 0; i < 32; i++) {
    const a = i * 2.4, r = Math.sqrt((i + .5) / 32);
    alimento(p, i % 3 ? '#fff5d7' : '#d5c49f',
      [.012 + .047 * r * Math.cos(a), y + .013 + .033 * Math.sqrt(1 - r * r), .017 + .039 * r * Math.sin(a)],
      [.0058, .0026, .0026], 1.42 * a);
  }
  // Dos tajadas de maduro con los bordes tostados y una presa guisada.
  for (let i = 0; i < 2; i++) {
    const dx = .069 + i * .017, dz = -.037 + i * .024, h = y + .019 + i * .006;
    p.en([dx, h, dz], [0, -.39, .065], () => {
      alimento(p, '#a75921', [0, 0, 0], [.045, .009, .017], 0, 1);
      alimento(p, '#f0a82a', [0, .004, 0], [.043, .007, .015], 0, 1);
      for (const x of [-.024, -.002, .02]) p.disco(.004, 6, '#b36a21', [x, .011, 0], [1.4, .6], .39);
    });
  }
  alimento(p, '#8b452a', [.089, y + .023, .046], [.034, .017, .025], -.24, 1);
  for (const [x, z, color] of [[.067, .04, '#b95726'], [.084, .056, '#ba4625'], [.1, .034, '#e57f32']]) {
    alimento(p, color, [x, y + .034, z], [.012, .006, .008], x * 37);
  }
  p.disco(.012, 7, '#5c872c', [.086, y + .041, .042], [1, .49], -.5);
}

function bebida(p, y) {
  const vaso = [.184, y, -.101];
  bowl(p, .044, .110, '#508b72', vaso);
  spun(p, [[.042, .099], [.045, .104], [.045, .11], [.04, .111]], vaso, '#7fb898', 20);
  p.tubo(.039, .039, .004, 20, '#965329', [.184, y + .096, -.101]);
  // Media rodaja de limón sobre el borde de la aguapanela.
  p.en([.205, y + .106, -.068], [0, -.32, -.24], () => {
    for (const [radio, ancho, color] of [[.032, .009, '#609124'], [.028, .01, '#f6eeac'], [.025, .011, '#c9d757']]) {
      const g = new THREE.CylinderGeometry(radio, radio, ancho, 12, 1, false, -Math.PI / 2, Math.PI);
      p.pieza(g, color, [0, 0, 0], [-Math.PI / 2, 0, 0]);
    }
    for (let j = 1; j < 5; j++) {
      const a = Math.PI * j / 5;
      rod(p, [0, 0, .0056], [.026 * Math.cos(a), .026 * Math.sin(a), .0056], .001, '#feefb6', 6);
    }
  });
}

function lunch(pieces) {
  const { asaX, asaY, asaZ, tazaX, tazaY: y, tazaZ } = BANDEJA;
  const verde = '#526d58';
  tray(pieces, .61, .40, verde, [0, 0, 0]);
  apoyo(pieces, verde, tazaX, .0084, tazaZ, .087);
  apoyo(pieces, verde, .05, .0084, .013, .095);
  apoyo(pieces, verde, .184, .0084, -.101, .038);
  for (const x of [asaX - .079, asaX + .079]) {
    rod(pieces, [x, .018, -.193], [x, asaY, asaZ], .008, '#475748');
  }
  pieces.tubo(.011, .011, .173, 10, '#475748', [asaX, asaY, asaZ], [0, 0, Math.PI / 2]);
  // La sopa y las presas se agregan al servir. En reposo se ve el esmalte
  // vidriado del interior y el filete claro del borde de la taza de barro.
  const taza = [tazaX, y, tazaZ];
  bowl(pieces, .105, .078, '#a44f32', taza);
  spun(pieces, [[.1, .056], [.102, .059], [.102, .063]], taza, '#e3ab64', 20);
  spun(pieces, [[.104, .072], [.106, .078], [.105, .08], [.095, .08],
    [.094, .077], [.06, .017], [0, .017]], taza, '#f0ce92', 20);
  seco(pieces, y);
  bebida(pieces, y);
  cuchara(pieces, .015, .0082, .14, -.075);
}

function trayStack(pieces) {
  const colors = ['#64705d', '#a68b55', '#5c7863', '#a45e4b'];
  for (let i = 0; i < colors.length; i++) tray(pieces, .456, .276, colors[i], [.97 - .007 * i, SURFACE + .015 * i, .14], .028 * i);
}

function cutlery(pieces) {
  tray(pieces, .308, .171, SHADOW_STEEL, [.959, SURFACE, .449], -.06);
  for (const z of [.411, .449, .487]) cuchara(pieces, .959, SURFACE + .0082, z, -.06);
}

function pantry(pieces) {
  pieces.caja(2.56, 1.68, .057, '#a6a69d', [0, 1.00, -.843]);
  const tiles = ['#d2cfc1', '#d8d4c6', '#c9c6ba'];
  for (let row = 0; row < 7; row++) for (let col = 0; col < 10; col++) {
    pieces.caja(.248, .223, .018, tiles[(col * 11 + row * 17) % tiles.length],
      [-1.143 + col * .254, .278 + row * .226, -.811]);
  }
  for (const y of [.605, 1.15]) {
    pieces.caja(2.52, .039, .16, STEEL, [0, y, -.722]);
    pieces.caja(2.52, .028, .012, SHADOW_STEEL, [0, y - .030, -.638]);
  }
  for (const x of [-1.262, 1.262]) pieces.caja(.035, 1.68, .162, '#606a64', [x, 1.00, -.722]);
}

const SUPPLIES = ['#b29a72', '#b3936a', '#8f9580', '#a98e63', '#aeb09d', '#ae8358', '#6d8068', '#b6a281', '#966650', '#788371'];

function supplies(pieces, index) {
  const x = -.98 + index % 5 * .49, y = index < 5 ? .625 : 1.17;
  const color = SUPPLIES[index];
  if (index === 6 || index === 9) {
    for (let i = 0; i < 4; i++) bowl(pieces, .072, .051, i % 2 ? '#a78850' : color, [x, y + i * .027, -.721]);
    return;
  }
  const tall = .20 + (index % 3) * .029, turn = (index % 3 - 1) * .11;
  pieces.en([x, y, -.721], [0, turn, 0], () => {
    pieces.caja(.248, tall - .022, .12, color, [0, (tall - .022) / 2, 0]);
    pieces.caja(.211, .027, .11, color, [0, tall - .020, -.006], [0, 0, .04]);
    pieces.caja(.108, .051, .003, '#d5c2a2', [-.014, tall * .47, .061]);
    pieces.caja(.069, .008, .002, '#88836b', [-.026, tall * .48, .063]);
  });
}

export function addComedorCounter(group) {
  const mount = (name, draw, { steel = false, shadow = true } = {}) => {
    const pieces = withVisualRandom(() => {
      const model = new Piezas();
      draw(model);
      return model;
    });
    // Se conserva una geometría, un material y una malla por cada pieza previa del puesto.
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: steel ? .36 : .79, metalness: steel ? .38 : 0 });
    const mesh = pieces.malla(material, { sombra: shadow });
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  mount('Frente del mostrador', cabinet);
  mount('Mesón de acero', countertop, { steel: true });
  mount('Olla de aluminio', stockpot, { steel: true });
  mount('Sancocho', sancocho, { shadow: false });
  const scoop = mount('Cucharón', ladle, { steel: true, shadow: false });
  scoop.position.set(CUCHARON.x, CUCHARON.y, CUCHARON.z);
  scoop.rotation.set(0, CUCHARON.giro, 0, 'YXZ');
  const food = mount('Bandeja de almuerzo', lunch, { shadow: false });
  food.position.set(BANDEJA.x, BANDEJA.y, BANDEJA.z);
  mount('Bandejas limpias', trayStack, { shadow: false });
  mount('Bandeja de cubiertos', cutlery, { steel: true, shadow: false });
  mount('Azulejo y estantes', pantry);
  SUPPLIES.forEach((_, i) => mount('Víveres y menaje', pieces => supplies(pieces, i), { shadow: false }));
}
