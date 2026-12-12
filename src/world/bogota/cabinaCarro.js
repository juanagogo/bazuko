import * as THREE from 'three';
import { RECT, rectUv } from './carAtlas.js';
import { dialAngle } from './carUpholstery.js';
import { COLOR, addGeo, addGrid, bar, box, tube } from './carParts.js';
import { ROW } from './carLoft.js';

/** Referencia local compartida por el aro, la columna y las manos del conductor. */
export function steeringWheel({ dash, belt, wheelZ = .37 }) {
  return { x: dash - .24, y: belt - .02, z: -wheelZ, radius: .15, tilt: .42 };
}

// El cielo raso solo sigue la chapa opaca. Los parales dejan libre la vista por el panorámico y la luneta.
export function cabinRoof(batch, body, back) {
  const { windshield, backlight, windows } = body.spec;
  const x0 = backlight?.[1] ?? back, x1 = windshield[0];
  const roof = (x, z) => [x, Math.max(body.belt(x), body.topY(x, z) - .032), z];
  // En la buseta el paño trasero es casi plano. Se conserva el quiebre
  // delantero y se reutilizan cuatro triángulos en el cortafuegos.
  const bus = body.spec.id === 'buseta';
  addGrid(batch, bus ? 2 : 3, 2, (i, j) => {
    const x = THREE.MathUtils.lerp(x0, x1, (bus && i ? i + 1 : i) / 3);
    return roof(x, (j - 1) * (body.edgeZ(x) - .013));
  }, { color: COLOR.headliner, mirror: false, out: [0, -1, 0] });
  const pillar = (top, foot, side) => addGrid(batch, 1, 1, (i, j) => {
    const x = j ? top : foot;
    return roof(x, body.edgeZ(x) - (i ? .013 : .092));
  }, { color: COLOR.plasticLight, out: [side, -1, -1] });
  if (bus) {
    // La esquina delantera de la buseta es ancha y vertical. Detrás de ella nacen los brazos del espejo.
    addGrid(batch, 1, 1, (i, j) => {
      const x = i ? body.spec.mirror.x - .025 : j ? x1 : body.spec.interior.front;
      const y = j ? body.topY(x, body.edgeZ(x)) - .032 : body.spec.interior.belt - .035;
      return [x, y, i ? body.sideZ(x, y) - .025 : body.edgeZ(x) - .024];
    }, { color: COLOR.plasticLight, out: [-1, 0, -1] });
  } else pillar(x1, windshield[1], -1);
  if (backlight) pillar(x0, backlight[0], 1);
  if (windows.length > 1) addGrid(batch, 1, 1, (i, j) => {
    const x = i ? windows.at(-1)[0] : windows.at(-2)[1];
    if (j) return roof(x, body.edgeZ(x) - .013);
    const y = body.belt(x) - .012;
    return [x, y, body.sideZ(x, y) - .03];
  }, { color: COLOR.plasticLight, out: [0, 0, -1] });
}

// El piso central pasa entre las caras interiores de los guardabarros. Los costados terminan antes de los arcos.
export function cabinFloor(batch, body, back, front, y) {
  const { axleF, axleR, archR } = body.spec;
  const inner = Math.max(.25, Math.min(body.hw(axleF), body.hw(axleR)) - .34);
  const start = batch.count;
  addGrid(batch, 1, 1, (i, j) => [i ? front : back, y, j ? inner : -inner],
    { color: COLOR.plastic, mirror: false, out: [0, 1, 0] });
  const x0 = Math.max(back, axleR + archR + .02), x1 = Math.min(front, axleF - archR - .02);
  if (x0 < x1) addGrid(batch, 1, 1, (i, j) => [i ? x1 : x0, y, j ? body.sideZ(i ? x1 : x0, y) - .018 : inner],
    { color: COLOR.plastic, out: [0, 1, 0] });
  if (body.spec.id === 'furgon') batch.pisoPedalera = { start, end: batch.count, inner };
}

// La base del panorámico se adelanta varios centímetros en el centro. El cortafuegos
// comparte toda esa curva con el vidrio para que no asome la calle bajo el limpiabrisas.
export function cabinFirewall(batch, body, front, floor) {
  const { interior, axleF, archR, windshield, windshieldFrit = .03 } = body.spec;
  let upperEdge;
  let foot = Math.max(interior.seat + .31, Math.min(interior.dash - .04, axleF - archR - .04));
  if (body.spec.id === 'buseta') {
    // En la buseta el eje queda detrás de los pedales. El frente del puesto
    // se cierra junto al extremo de la tarima, detrás del cristal.
    foot = interior.dash - .126;
    const width = body.sideZ(foot, floor) - .073;
    const top = interior.belt + .104, half = body.sideZ(front, Math.min(body.belt(front), top)) - .015;
    const inner = body.hw(axleF) - .425;
    batch.pedalera = { start: batch.count, end: batch.count + 4, inner, bordeEje: axleF + archR,
      limite: { x: foot + .028, y: floor, pendiente: .45, z: width + .02 } };
    addGrid(batch, 3, 1, (i, j) => [j ? front : foot, j ? top : floor,
      (i < 2 ? -1 : 1) * (i === 1 || i === 2 ? inner : j ? half : width)],
      { color: COLOR.dash, mirror: false, out: [-1, 0, 0] });
    return;
  }
  if (body.spec.id === 'furgon') {
    // El furgón lleva el eje bajo el tablero. Dejar el hueco para las dos
    // punteras solo en el centro, con un resalto sobre cada paso de rueda.
    const inner = body.hw(axleF) - .34, back = axleF - archR - .025;
    const base = interior.dash - .01, top = body.spec.archY + archR + .07;
    const start = batch.count;
    foot = interior.dash + .078;
    const x = j => j ? foot : base, y = j => j ? top : floor;
    // El hueco se abre junto a las pantorrillas y se estrecha sobre el eje.
    const z = (i, j) => j ? inner + (i ? .066 : .158) : inner;
    const outer = (x, y) => body.sideZ(x, y) - .065;
    addGrid(batch, 1, 1, (i, j) => [x(j), y(j), i ? z(1, j) : -z(1, j)],
      { color: COLOR.dash, mirror: false, out: [-1, 0, 0] });
    upperEdge = batch.count - 2;
    addGrid(batch, 1, 1, (i, j) => [back, y(j), i ? outer(back, y(j)) : z(0, j)],
      { color: COLOR.dash, out: [-1, 0, 0] });
    addGrid(batch, 1, 1, (i, j) => [i ? x(j) : back, y(j), z(i, j)],
      { color: COLOR.plastic, out: [0, 0, -1] });
    addGrid(batch, 1, 1, (i, j) => [i ? foot : back, top, j ? outer(i ? foot : back, top) : z(i, 1)],
      { color: COLOR.plastic, out: [0, 1, 0] });
    batch.pedalera = { start, end: batch.count, inner: z(0, 1),
      limite: { x: foot + .035, y: top, pendiente: .4, z: inner + .26 } };
    floor = top;
  }
  const width = body.sideZ(foot, floor) - (upperEdge === undefined ? .015 : .065);
  // Un abanico por lado comparte las dos esquinas del piso y el punto central del parabrisas.
  const place = (x, y, z) => batch.v(x, y, z, -1, 0, 0, undefined, undefined, ...COLOR.dash);
  const base = body.st(windshield[1] - windshieldFrit);
  const left = place(foot, floor, -width), right = place(foot, floor, width);
  if (upperEdge !== undefined) batch.pedalera.end = batch.count;
  const middle = place(...body.pos(base, ROW.TC));
  if (upperEdge !== undefined) {
    // El centro permanece fijo al abollarse los costados. Compartir sus dos
    // vértices con el abanico evita una rendija a lo largo del resalto.
    batch.tri(left, upperEdge, middle);
    batch.tri(upperEdge, upperEdge + 1, middle);
    batch.tri(upperEdge + 1, right, middle);
  } else batch.tri(left, right, middle);
  for (const side of [-1, 1]) {
    let prev = middle;
    for (let r = ROW.TC - 1; r >= ROW.T1; r--) {
      const [x, y, z] = body.pos(base, r);
      const next = place(x, y, side * z);
      if (side > 0) batch.tri(right, next, prev);
      else batch.tri(left, prev, next);
      prev = next;
    }
  }
}

// La caja trae vértices distintos por cara. Omitir las caras de unión y las ocultas bajo
// los cojines deja sitio para el aro redondo en el presupuesto de la malla agrupada.
function omitFaces(box, hidden) {
  const n = box.attributes.normal;
  const keep = [];
  for (let i = 0; i < n.count; i++) {
    if (!hidden(n.getX(i), n.getY(i), n.getZ(i))) keep.push(i);
  }
  // addGeo recorre todos los atributos. Compactarlos evita enviar vértices sin triángulos a cada copia.
  for (const [key, source] of Object.entries(box.attributes)) {
    const attr = new THREE.Float32BufferAttribute(keep.length * source.itemSize, source.itemSize);
    for (let i = 0; i < keep.length; i++) attr.copyAt(i, source, keep[i]);
    box.setAttribute(key, attr);
  }
  box.setIndex(Array.from(box.index.array, i => keep.indexOf(i)).filter(i => i >= 0));
}

function molded(batch, lower, upper, opts, hidden) {
  const shape = new THREE.BoxGeometry(1, 1, 1);
  omitFaces(shape, hidden);
  const p = shape.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [back, front, y, width] = p.getY(i) > 0 ? upper : lower;
    p.setXYZ(i, p.getX(i) > 0 ? front : back, y, p.getZ(i) * width);
  }
  shape.computeVertexNormals();
  addGeo(batch, shape, opts);
}

function dashboard(batch, dash, belt, hw, wheelZ, wall, lift) {
  // La tapa queda adelantada respecto del aro para que los nudillos pasen por su borde inferior.
  const position = [dash, belt, 0];
  molded(batch, [-.137, wall, -.112, hw * 1.77], [-.105, wall, .018, hw * 1.86],
    { position, color: (_, y) => y > belt ? COLOR.gray : COLOR.plasticLight }, (x, y) => x > 0 || y < 0);
  molded(batch, [-.008, wall, -.34, hw * 1.74], [-.137, wall, -.112, hw * 1.77],
    { position, color: COLOR.plastic }, x => x >= 0);
  // Los relojes se alinean con el eje del volante. La consola sigue el quiebre del tablero.
  const fascia = (rect, z, width, rows) => addGrid(batch, 1, rows.length - 1, (i, j) => {
    const [x, y] = rows[j];
    return [dash + x - .003, belt + y, z + (i - .5) * width];
  }, { mirror: false, out: [-1, 0, 0], color: [1.35, 1.35, 1.35], uv: (u, v) => rectUv(rect, u, 1 - v) });
  const upper = [[-.137, -.112], [-.105, .018]];
  // El cuadro se eleva sobre la consola, protegido por una visera que vuelve a unirse al tablero.
  const offset = .032 * lift / .13;
  const bottom = [-.129 + offset, -.079 + lift], top = [-.097 + offset, .051 + lift], width = .294;
  fascia(RECT.gauges, -wheelZ, width, [bottom, top]);
  addGrid(batch, 1, 1, (i, j) => [dash + top[0] - .003 + j * .07,
    belt + (j ? .017 : top[1]), -wheelZ + (i - .5) * (width - .026 * j)],
  { mirror: false, out: [0, 1, 0], color: COLOR.plasticLight });
  // La radio queda al alcance de la derecha, junto al cuadro y descentrada hacia el conductor.
  fascia(RECT.console, -wheelZ * .16, .162, [[-.051, -.264], ...upper]);
  // El reloj central está en (64, 31) del dibujo de 128 × 64. La aguja va a 2 mm de la escala.
  const dx = (top[0] - bottom[0]) / 64, dy = (top[1] - bottom[1]) / 64;
  return { x: dash + top[0] - .005 - dx * 31, y: belt + top[1] - dy * 31, z: -wheelZ, dx, dy, dz: width / 128 };
}

function pointNeedle({ x, y, z, dx, dy, dz }, array, at, kmh) {
  const angle = dialAngle(kmh), c = Math.cos(angle), s = Math.sin(angle);
  for (let k = 0; k < 4; k++) {
    const along = k < 2 ? -1.6 : 19.5, side = (k & 1 ? -1 : 1) * (k < 2 ? 1.28 : .48);
    const up = -along * s - side * c;
    array[at++] = x + up * dx;
    array[at++] = y + up * dy;
    array[at++] = z + (along * c - side * s) * dz;
  }
}

export function addCabin(batch, { dash, seat, rear = null, floor = .42, belt, hw, height = .5, wheelZ = .37, tapiceria = RECT.seat, gaugeLift = 0 }, front) {
  const cloth = { color: [1.32, 1.3, 1.25], uv: (u, v) => rectUv(tapiceria, u, 1 - v) };
  const dial = dashboard(batch, dash, belt, hw, wheelZ, front - dash + .003, gaugeLift);
  for (const z of [-wheelZ, wheelZ]) {
    const opts = { position: [seat, floor, z], ...cloth };
    // Banqueta a 16 cm del piso y espaldar recostado con hombros que se estrechan hacia el apoyacabezas.
    molded(batch, [-.25, .18, .04, .416], [-.25, .21, .16, .46], opts, (x, y) => x < 0 || y < 0);
    molded(batch, [-.27, -.17, .12, .44], [-.365, -.275, height + .14, .35], opts, (_, y) => y < 0);
    molded(batch, [-.362, -.278, height + .138, .244], [-.373, -.304, height + .31, .198], opts, (_, y) => y < 0);
  }
  if (rear !== null) {
    box(batch, [.46, .12, hw * 1.6], [rear, floor + .08, 0], cloth);
    bar(batch, [rear - .22, floor + .10, 0], [rear - .28, floor + height + .02, 0], .10, hw * 1.6, cloth);
  }
  // El pivote, el ángulo y el diámetro corresponden al agarre calculado por DriverPose.
  const { x, y, z, radius, tilt } = steeringWheel({ dash, belt, wheelZ });
  const center = [x, y, z];
  const start = batch.count;
  const wheel = new THREE.TorusGeometry(radius, .016, 3, 20);
  wheel.rotateY(Math.PI / 2); wheel.rotateZ(tilt);
  addGeo(batch, wheel, { position: center, color: COLOR.gray });
  // Radios delgados a la altura de las manos y una almohadilla de bocina más gruesa en el centro.
  const spokes = new THREE.BoxGeometry(.044, .103, .291, 1, 1, 3);
  omitFaces(spokes, (_x, _y, z) => z !== 0);
  const { position: p, normal, uv } = spokes.attributes;
  for (let i = 0; i < p.count; i++) {
    const central = Math.abs(p.getZ(i)) < .1;
    // La almohadilla da hacia los ojos. Su respaldo acompaña la inclinación de la columna.
    if (central) {
      const depth = p.getX(i) > 0 ? .01 : p.getY(i) > 0 ? -.027 : -.072;
      p.setXYZ(i, depth, p.getY(i) - .004, Math.sign(p.getZ(i)) * .065);
      uv.setX(i, uv.getX(i) < .5 ? .235 : .765);
    } else p.setXY(i, .52 * p.getX(i), .36 * p.getY(i) + .006);
    if (normal.getX(i) > -.5) uv.setXY(i, central ? .5 : .2, .75);
  }
  spokes.computeVertexNormals();
  const firstSpoke = batch.count;
  addGeo(batch, spokes, { position: center, rotation: [0, 0, tilt], color: [1.2, 1.2, 1.2], uv: (u, v) => rectUv(RECT.horn, u, 1 - v) });
  // Las alas satinadas y el pulsador de caucho usan el canal metálico que ya lleva la moldura.
  for (let i = firstSpoke; i < batch.count; i++) {
    if (Math.abs(batch.P[i * 3 + 2] - z) > .07) batch.C[i * 4 + 3] = .34;
  }
  addGrid(batch, 1, 1, (i, j) => {
    const h = j ? -.029 : -radius + .004;
    return [x - h * Math.sin(tilt), y + h * Math.cos(tilt), z + (i - .5) * (j ? .105 : .046)];
  }, { mirror: false, color: COLOR.gray, out: [-1, 0, 0] });
  const end = batch.count;
  batch.wheel = { start, end, x, y, z, cos: Math.cos(tilt), sin: Math.sin(tilt), dial };
  // Inmediatamente después del aro: una sola actualización parcial de las molduras cubre ambas piezas.
  const length = Math.hypot(dial.dx, dial.dy);
  for (let i = 0; i < 4; i++) batch.v(0, 0, 0, -dial.dy / length, dial.dx / length, 0, undefined, undefined, 2.2, .27, .033);
  pointNeedle(dial, batch.P, end * 3, 0);
  batch.quad(end, end + 2, end + 3, end + 1);
  tube(batch, center, [dash - .06, belt - .12, z], .028, 4, { open: true, color: COLOR.rubber });
}

// El aro y sus radios ocupan un tramo continuo de las molduras. La columna permanece fija.
// Rotar siempre desde la plantilla evita que el aro acumule error o se deforme con las manos.
export function turnWheel({ start, end, x, y, z, cos, sin, dial }, source, target, angle, kmh, needleOnly) {
  const { position } = target.attributes;
  pointNeedle(dial, position.array, end * 3, kmh);
  if (needleOnly) {
    if (!position.updateRanges.length) position.addUpdateRange(end * 3, 12);
    position.needsUpdate = true;
    return;
  }
  const c = Math.cos(angle), s = Math.sin(angle);
  for (const name of ['position', 'normal']) {
    const base = source.attributes[name].array, attr = target.attributes[name], out = attr.array;
    const dx = name === 'position' ? x : 0, dy = name === 'position' ? y : 0, dz = name === 'position' ? z : 0;
    for (let i = start * 3; i < end * 3; i += 3) {
      const up = cos * (base[i + 1] - dy) - sin * (base[i] - dx), side = base[i + 2] - dz;
      const delta = (c - 1) * up + s * side;
      out[i] = base[i] - sin * delta;
      out[i + 1] = base[i + 1] + cos * delta;
      out[i + 2] = base[i + 2] + (c - 1) * side - s * up;
    }
    // Durante un choque la chapa sigue vibrando fuera de este tramo. Se publica entera hasta asentarse.
    if (attr.updateRanges[0]?.start === end * 3) attr.clearUpdateRanges();
    if (!attr.updateRanges.length) attr.addUpdateRange(start * 3, (end + 4 - start) * 3);
    attr.needsUpdate = true;
  }
}
