import * as THREE from 'three';
import { Batch, addGeo, addGrid, box } from './carParts.js';
import { getCarGeometry } from './VehicleBody.js';
import { CELDA, enCelda } from './atlasCabina.js';

const { lerp } = THREE.MathUtils;
const cerca = [-1, 0, 0], arriba = [0, 1, 0], dentro = [0, 0, -1];
const blanco = [1, 1, 1], plastico = [.06, .066, .072], oscuro = [.013, .016, .02];
const sinMapa = () => enCelda(CELDA.blanco, .5, .5);
const dibujo = celda => (u, v) => enCelda(celda, u, v);
const frente = { mirror: false, out: cerca, color: blanco };
const ancho = .203, altura = .285, quiebre = .13;

// Mantiene la escala y la distancia de 2 mm entre la cara del velocímetro y la aguja.
// La copia luminosa parte de los cuatro vértices de la aguja mecánica, incluso al reparar.
function relojes(b, wheel, base) {
  const { x, y, z, dx, dy, dz } = wheel.dial;
  const punto = (u, v, offset) => [x + dx * (31 - v) + offset, y + dy * (31 - v), z + dz * (u - 64)];
  addGrid(b, 1, 1, (i, j) => punto(i * 128, j * 64, .001),
    { ...frente, uv: dibujo(CELDA.cuadro), lamp: 2 });
  addGrid(b, 1, 1, (i, j) => punto(11 + i * 10, 7.5 + j * 7, .00035),
    { ...frente, uv: dibujo(CELDA.bajas), lamp: 10 });
  for (const lado of [-1, 1]) {
    addGrid(b, 1, 1, (i, j) => punto(64 + lado * (36 - i * 9), 8 + j * 6, .00035),
      { ...frente, uv: dibujo(CELDA.flecha), lamp: lado < 0 ? 4 : 5 });
    // Cierra el canto visible de la visera al mirar hacia la ventanilla.
    addGrid(b, 1, 1, (i, j) => punto(64 + lado * (64 - 6 * i), 64 * j + (1 - j) * i * 19,
      .001 + i * .079), { out: [0, 0, lado], mirror: false, color: plastico, uv: sinMapa });
  }
  const primera = b.count;
  const { position, normal } = base.attributes;
  for (let i = wheel.end; i < wheel.end + 4; i++) {
    b.v(position.getX(i) - .00045, position.getY(i), position.getZ(i),
      normal.getX(i), normal.getY(i), normal.getZ(i), ...sinMapa(), 1, .155, .023, 0, 6);
  }
  b.quad(primera, primera + 2, primera + 3, primera + 1);
  return { primera, origen: wheel.end };
}

function consola(b, { dash, belt, wheelZ = .37 }) {
  const z = -wheelZ * .16, perfil = [0, quiebre, altura];
  // El radio sigue el mismo quiebre del tablero. Se monta en un bisel adelantado un centímetro.
  const punto = (u, abajo, corte = 0) => [dash - .119 + (abajo < quiebre ?
    -.032 * abajo / quiebre : -.032 + .129 * (abajo - quiebre) / .228) + corte,
    belt + .018 - abajo, z + (u - .5) * ancho];
  addGrid(b, 1, 2, (i, j) => punto(i, perfil[j]),
    { ...frente, lamp: 7, uv: (u, v) => enCelda(CELDA.consola, u, perfil[v * 2] / altura) });
  for (const i of [0, 1]) {
    addGrid(b, 1, 2, (k, j) => punto(i, perfil[j], k * .015),
      { mirror: false, out: [0, 0, i * 2 - 1], color: plastico, uv: sinMapa });
  }
  addGrid(b, 1, 1, (i, j) => punto(i, 0, j * .015),
    { mirror: false, out: arriba, color: plastico, uv: sinMapa });
  const pantalla = b.count;
  for (let c = 0; c < 6; c++) {
    addGrid(b, 1, 1, (i, j) => punto((88 + 33.5 * (c + i)) / 324, (113 + j * 52) * altura / 514, -.0007),
      { ...frente, lamp: 3, uv: sinMapa });
  }
  return pantalla;
}

function tablero(b, { dash, belt, hw, wheelZ = .37 }, pared, tono, tiquete) {
  const borde = hw * .93, asiento = -wheelZ;
  const perfil = [[pared, .02], [dash + .016, .024], [dash - .095, .023], [dash - .105, .02]];
  addGrid(b, 2, 3, (i, j) => [perfil[j][0], belt + perfil[j][1] + (i === 1 ? .002 : 0), borde * (i - 1)],
    { mirror: false, out: arriba, color: tono, uv: (u, v) => enCelda(CELDA.tapa, u, [0, .47, .94, 1][v * 3]) });
  const cara = (caida, z, relieve) => [dash - .105 - caida * .032 / quiebre - relieve, belt + .018 - caida, z];
  // La sección central del tablero no puede tapar los relojes, que sobresalen 3 mm.
  const lip = [0, .005, .015, .108, quiebre];
  for (const [a, c] of [[-1, -.35], [-.35, .25], [.25, 1]]) {
    addGrid(b, 1, 4, (i, j) => {
      const caida = lip[j], z = (i ? c : a) * hw * (.93 - .045 * caida / quiebre);
      return j ? cara(caida, z, .0018) : [dash - .105, belt + .02, z];
    }, { ...frente, color: tono, uv: (u, v) => enCelda(CELDA.junquillo, u, lip[v * 4] / quiebre) });
  }
  const max = hw * .882;
  for (const [z0, z1] of [[-max, asiento - .155], [max - .124, max]]) {
    const delta = Math.min(.135, z1 - z0);
    addGrid(b, 1, 1, (i, j) => cara(.015 + j * .078, z0 + i * delta, .005),
      { ...frente, uv: dibujo(CELDA.rejilla) });
  }
  // Guantera inferior, tirante de aluminio y papel metido bajo su reborde.
  const guantera = (u, v, off) => [dash - .137 + .129 * v - off, belt - .112 - .228 * v, .085 + u * (max - .12)];
  addGrid(b, 1, 1, (i, j) => guantera(i, j, .003), { ...frente, uv: dibujo(CELDA.guantera), color: tono });
  if (tiquete) {
    const ancho = .079 / (max - .12);
    addGrid(b, 1, 2, (i, j) => guantera(.085 + i * ancho + .004 * j, .03 + j * .19 - i * .015, .0045 + j * j * .003),
      { ...frente, uv: dibujo(CELDA.tiquete), color: [1.32, 1.29, 1.2] });
  }
}

// El forro original une cuatro puntos del costado, no toda su curvatura.
// Se conserva su diagonal, con la misma pendiente a ambos lados de cada triángulo.
function puertas(b, body, it, tono) {
  const atras = it.seat - .45, frente = it.dash + .04, piso = it.floor - .08;
  const arriba = x => body.belt(x) + .005;
  const z0 = body.sideZ(atras, piso) - .035, z1 = body.sideZ(frente, piso) - .035;
  const z2 = body.sideZ(frente, arriba(frente)) - .035, z3 = body.sideZ(atras, arriba(atras)) - .035;
  const d = frente - atras;
  const z = (u, v) => z0 + Math.min(u, v) * (z2 - z0) + (u > v ? (u - v) * (z1 - z0) : (v - u) * (z3 - z0));
  addGrid(b, 1, 1, (i, j) => {
    const x = i ? frente : atras;
    return [x, j ? arriba(x) : piso, z(i, j)];
  }, { out: dentro, color: tono, uv: (u, v) => enCelda(CELDA.puerta, u, 1 - v) });
  const puerta = body.spec.gaps.doors?.[0];
  if (!puerta) return;
  const largo = puerta[1] - puerta[0], x = puerta[0] + largo * .45, y = body.belt(x) - .181;
  const interior = (p, q) => z((p - atras) / d, (q - piso) / (arriba(p) - piso));
  const manija = x + .12, f = interior(manija, y + .09);
  // El hueco oscuro recibe un tirador curvo con el canto pulido y un seguro rojo.
  box(b, [.151, .055, .022], [manija, y + .09, f - .006], { mirror: true, color: oscuro, uv: sinMapa });
  box(b, [.017, .015, .008], [manija - .056, y + .093, f - .018], { mirror: true, color: [.62, .037, .015], uv: sinMapa });
  addGrid(b, 4, 4, (i, j) => {
    const borde = i === 0 || i === 4;
    return [manija - .034 + .024 * i, y + .104 - j * .005 + (i - 2) * .001,
      f - (borde ? .016 : .034) + .0025 * (j - 2) ** 2];
  }, { out: dentro, color: [.38, .4, .415], uv: sinMapa, lamp: 1 });
  // Descansabrazos con labio cosido, cubeta y teclas del elevalunas.
  const L = Math.min(.62 * largo, (frente - x) * 1.95);
  const perfil = [[.035, -.002], [.036, .051], [.031, .063], [.019, .068], [-.025, .065], [-.032, .006]];
  addGrid(b, 4, perfil.length - 1, (i, j) => {
    const p = x + (i - 2) * L / 4, q = y + perfil[j][0];
    return [p, q, interior(p, q) - perfil[j][1] * (i === 0 || i === 4 ? .78 : 1)];
  }, { out: dentro, color: tono, uv: (u, v) => enCelda(CELDA.junquillo, u, .65 * v) });
  for (const s of [-1, 1]) {
    const p = x + s * L * .5;
    addGrid(b, 1, 5, (i, j) => {
      const q = y + perfil[j][0];
      return [p, q, interior(p, q) - (i ? perfil[j][1] * .78 : -.003)];
    }, { out: [s, 0, 0], color: plastico, uv: sinMapa });
  }
  box(b, [.17, .006, .041], [x, y + .035, interior(x, y) - .03],
    { mirror: true, color: oscuro, uv: sinMapa });
  for (const p of [x + .132, x + .165]) {
    box(b, [.029, .012, .034], [p, y + .037, interior(p, y) - .031],
      { mirror: true, rotation: [0, 0, -.11], color: [.036, .04, .047], uv: sinMapa });
    box(b, [.004, .002, .019], [p + .007, y + .043, interior(p, y) - .031],
      { mirror: true, color: [.52, .54, .56], uv: sinMapa });
  }
}

function tapiceria(b, { seat, floor, wheelZ = .37, height = .5 }, color) {
  const tela = { color, uv: dibujo(CELDA.silla) };
  const acolchado = i => (i === 1 || i === 5) ? .015 : .003;
  // El eje del asiento y las bases del perro y del conductor permanecen en su sitio.
  addGrid(b, 6, 2, (i, j) => [seat - .18 + .195 * j, floor + .16 + acolchado(i), wheelZ + .46 * (i / 6 - .5)],
    { ...tela, out: arriba });
  addGrid(b, 6, 2, (i, j) => [seat - .275 + .0525 * j + acolchado(i),
    floor + height + .14 - (height + .02) * j * .5, wheelZ + (.35 + .045 * j) * (i / 6 - .5)],
    { ...tela, out: [1, 0, 0] });
}

function volante(b, { x, y, z, radius, tilt }, uso) {
  const posicion = [x, y, z], sin = Math.sin(tilt), cos = Math.cos(tilt);
  for (let q = 0; q < 4; q++) {
    const tramo = new THREE.TorusGeometry(radius, .0178, 8, 12, Math.PI / 2);
    tramo.rotateZ(q * Math.PI / 2).rotateY(Math.PI / 2).rotateZ(tilt);
    addGeo(b, tramo, { position: posicion, lamp: 8, uv: dibujo(CELDA.aro),
      // Una zona algo más pulida y clara cerca de cada mano.
      color: (_x, _y, p) => {
        const roce = uso * Math.max(0, Math.abs(p - z) / radius - .73);
        return [1.15 + roce * 3, 1.17 + roce * 2, 1.2 + roce];
      } });
  }
  const local = (d, h, p) => [x + d * cos - h * sin, y + d * sin + h * cos, z + p];
  const puntos = [-.1455, -.065, -.053, 0, .053, .065, .1455];
  const uv = (p, v) => enCelda(CELDA.bocina, .5 + p / .291, v);
  const apoyo = (p, v) => {
    const ala = Math.abs(p) > .065;
    const relieve = Math.abs(p) < .065 ? .009 - .016 * (v - .5) ** 2 : .003;
    return [ala ? -.01444 : -.027 - .045 * v - relieve,
      ala ? .02554 - .03908 * v : .0485 - .105 * v];
  };
  addGrid(b, 4, 4, (i, j) => local(...apoyo(puntos[i + 1], j / 4), puntos[i + 1]),
    { ...frente, lamp: 9, uv: (u, v) => uv(puntos[1 + u * 4], v) });
  // Las dos alas están alabeadas. Conservar la diagonal desde abajo a la
  // izquierda hasta arriba a la derecha evita que asome el botón anterior.
  for (const k of [0, 5]) {
    addGrid(b, 1, 1, (i, j) => local(...apoyo(puntos[k + i], 1 - j), puntos[k + i]),
      { ...frente, lamp: 9, uv: (u, v) => uv(puntos[k + u], 1 - v) });
  }
  addGrid(b, 6, 3, (i, j) => {
    const p = puntos[i], [d, h] = apoyo(p, 0);
    return local(lerp(d, .0115, j / 3), h + (j === 1 || j === 2 ? .0015 : 0), p);
  }, { ...frente, out: arriba, lamp: 9, uv: (u, v) => enCelda(CELDA.junquillo, .5 + puntos[u * 6] / .291, .63 * v) });
}

export function formasCabina({ id, interior, wheel }, uso, kind) {
  const { spec, body, batches, trim } = getCarGeometry(id);
  const b = new Batch({ colorSize: 3, lamp: true });
  const clasico = id === 'cajaSetentera';
  const tono = clasico ? [1.65, 1.24, .84] : [1 + uso * .63, 1.06 + uso * .37, 1.12 + uso * .19];
  const tela = clasico ? [2.52, 1.76, 1.12] : id === 'sedanDeportivo' ? [1.05, .81, .84] : tono;
  puertas(b, body, interior, tono);
  tapiceria(b, interior, tela);
  tablero(b, interior, interior.front ?? spec.windshield[1] - .03, tono, kind !== 'police' && id !== 'buseta');
  const pantalla = consola(b, interior);
  const aguja = relojes(b, batches.trim.wheel, trim);
  volante(b, wheel, uso);
  return { geometria: b.toGeometry('Acabados de cabina'), pantalla, aguja };
}
