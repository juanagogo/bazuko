// src/world/bogota/carParts.js
// Piezas de los vehículos: lotes de vértices y parches proyectados sobre la rejilla de la carrocería.
// Todo se acumula por material compartido; así un carro completo se dibuja en pocas llamadas.
import * as THREE from 'three';
import { CELL, ROW, ROW_COUNT, curve, lerp } from './carLoft.js';
import { RECT, rectUv } from './carAtlas.js';

const WHITE = rectUv(RECT.white, .5, .5);
// Una pieza en espejo que nace a menos de esto del eje empata ahí con su copia: es el `off` del parche, que aleja del eje unos milímetros.
const ON_AXIS = .004;

/** Lote de vértices con normal, UV, color con máscara de metal en alfa y canal de lámpara. */
export class Batch {
  constructor({ color = true, uv = true, lamp = false, colorSize = 4 } = {}) {
    this.P = []; this.N = []; this.U = []; this.C = []; this.L = []; this.I = [];
    this.hasColor = color; this.hasUv = uv; this.hasLamp = lamp; this.colorSize = colorSize;
    this.count = 0;
  }

  v(x, y, z, nx, ny, nz, u = WHITE[0], v = WHITE[1], r = 1, g = 1, b = 1, a = 0, lamp = 0) {
    this.P.push(x, y, z); this.N.push(nx, ny, nz);
    if (this.hasUv) this.U.push(u, v);
    if (this.hasColor) { if (this.colorSize === 4) this.C.push(r, g, b, a); else this.C.push(r, g, b); }
    if (this.hasLamp) this.L.push(lamp);
    return this.count++;
  }

  tri(a, b, c) { this.I.push(a, b, c); }
  quad(a, b, c, d) { this.I.push(a, b, c, a, c, d); }
  get triangles() { return this.I.length / 3; }

  toGeometry(name) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.P), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.N), 3));
    if (this.hasUv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.U), 2));
    if (this.hasColor) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.C), this.colorSize));
    if (this.hasLamp) g.setAttribute('lamp', new THREE.BufferAttribute(new Float32Array(this.L), 1));
    g.setIndex(this.count > 65000 ? new THREE.BufferAttribute(new Uint32Array(this.I), 1) : new THREE.BufferAttribute(new Uint16Array(this.I), 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.name = name;
    return g;
  }
}

const srgb = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
export const COLOR = Object.freeze({
  trim: srgb('#17191b'), dark: srgb('#060708'), liner: srgb('#040405'), chrome: srgb('#dfe3e6'), rubber: srgb('#101112'),
  plastic: srgb('#26282a'), plasticLight: srgb('#3b3e41'), gray: srgb('#55585b'), silver: srgb('#a9adb1'), seat: srgb('#2a2b2d'),
  dash: srgb('#141516'), exhaust: srgb('#3a3c3e'), headliner: srgb('#5d5e5e'), pocket: srgb('#0c0d0e'),
});

// En el panorámico U recorre de +1 a +2, del centro al borde; en la luneta, de -1 a -2. Los costados llevan cero.
// V sube del caucho inferior al superior, así el tinte y los hilos siguen cada vidrio incluso en los modelos más cuadrados.
function glassUv(body, si, row, y, z) {
  const { spec } = body, x = body.X[si];
  if (row >= ROW.T2) {
    const front = x >= spec.windshield[0] && x <= spec.windshield[1];
    const limits = front ? spec.windshield : spec.backlight;
    if (limits) {
      const frit = front ? (spec.windshieldFrit ?? .03) : (spec.backlightFrit ?? .025);
      const t = THREE.MathUtils.clamp((x - limits[0] - frit) / Math.max(.001, limits[1] - limits[0] - 2 * frit), 0, 1);
      const width = Math.abs(z) / Math.max(.001, body.z(si, ROW.T2));
      return [(front ? 1 : -1) * (1 + width), front ? 1 - t : t];
    }
  }
  const base = body.y(si, ROW.GL), top = body.y(si, ROW.GH);
  return [0, THREE.MathUtils.clamp((y - base) / Math.max(.001, top - base), 0, 1)];
}

/** Vuelca a los lotes las celdas de la carrocería, a ambos lados; los vértices comparten posición y normal. */
export function emitBody(body, kinds, batches, ao) {
  const { ns } = body, NR = ROW_COUNT, P = body.P, N = body.N, UV = body.UV;
  const areaMin = 1e-7;
  for (const side of [1, -1]) {
    const maps = new Map();
    const index = (kind, si, r) => {
      let map = maps.get(kind);
      if (!map) maps.set(kind, map = new Int32Array(ns * NR).fill(-1));
      const id = si * NR + r;
      if (map[id] >= 0) return map[id];
      const i = id * 3, k = id * 2, x = P[i], y = P[i + 1], z = body.closes(si) ? 0 : P[i + 2] * side;
      const nx = N[i], ny = N[i + 1], nz = N[i + 2] * side;
      let vertex;
      if (kind === CELL.PAINT) {
        const a = ao(x, y, r);
        vertex = batches.paint.v(x, y, z, nx, ny, nz, UV[k], UV[k + 1], a[0], a[1], a[2]);
      } else if (kind === CELL.GLASS) {
        const [u, v] = glassUv(body, si, r, y, z);
        vertex = batches.glass.v(x, y, z, nx, ny, nz, u, v);
      } else {
        const c = kind === CELL.CHROME ? COLOR.chrome : kind === CELL.DARK ? COLOR.dark : COLOR.trim;
        vertex = batches.trim.v(x, y, z, nx, ny, nz, WHITE[0], WHITE[1], c[0], c[1], c[2], kind === CELL.CHROME ? 1 : 0);
      }
      map[id] = vertex;
      return vertex;
    };
    for (let si = 0; si < ns - 1; si++) for (let r = 0; r < NR - 1; r++) {
      const kind = kinds[si * NR + r];
      if (kind === CELL.SKIP) continue;
      const a = (si * NR + r) * 3, b = ((si + 1) * NR + r) * 3, c = ((si + 1) * NR + r + 1) * 3, d = (si * NR + r + 1) * 3;
      const ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2];
      const wx = P[d] - P[b], wy = P[d + 1] - P[b + 1], wz = P[d + 2] - P[b + 2];
      const area = (uy * wz - uz * wy) ** 2 + (uz * wx - ux * wz) ** 2 + (ux * wy - uy * wx) ** 2;
      if (area < areaMin * areaMin) continue;
      const batch = kind === CELL.PAINT ? batches.paint : kind === CELL.GLASS ? batches.glass : batches.trim;
      const A = index(kind, si, r), B = index(kind, si + 1, r), C = index(kind, si + 1, r + 1), D = index(kind, si, r + 1);
      if (side > 0) batch.quad(A, B, C, D); else batch.quad(A, D, C, B);
    }
  }
}

/**
 * Rejilla libre: fn(i, j) da [x, y, z]. Calcula normales por diferencias y orienta las caras hacia `out`
 * (por defecto, desde el centro del carro). Con mirror añade la copia en −Z, con la orientación corregida.
 */
export function addGrid(batch, cols, rows, fn, { uv = null, color = COLOR.trim, metal = 0, lamp = 0, mirror = true, out = null } = {}) {
  const W = cols + 1, H = rows + 1, pts = new Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) pts[j * W + i] = fn(i, j);
  const normalAt = (i, j) => {
    const a = pts[j * W + Math.max(0, i - 1)], b = pts[j * W + Math.min(cols, i + 1)];
    const c = pts[Math.max(0, j - 1) * W + i], d = pts[Math.min(rows, j + 1) * W + i];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
    // La diferencia del borde es de un solo lado y deja z en la normal: sin esto, las dos mitades de una parrilla no empatan en el eje.
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = mirror && Math.abs(pts[j * W + i][2]) < ON_AXIS ? 0 : ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  };
  const center = pts[Math.floor(H / 2) * W + Math.floor(W / 2)];
  const dir = out ?? [center[0], center[1] - .7, center[2]];
  const n0 = normalAt(Math.floor(W / 2), Math.floor(H / 2));
  const flip = n0[0] * dir[0] + n0[1] * dir[1] + n0[2] * dir[2] < 0;
  for (const side of mirror ? [1, -1] : [1]) {
    const base = batch.count;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const p = pts[j * W + i], n = normalAt(i, j), s = flip ? -1 : 1, t = uv ? uv(i / cols, j / rows, side) : WHITE;
      const c = typeof color === 'function' ? color(i / cols, j / rows) : color;
      batch.v(p[0], p[1], p[2] * side, n[0] * s, n[1] * s, n[2] * s * side, t[0], t[1], c[0], c[1], c[2], metal, typeof lamp === 'function' ? lamp(side) : lamp);
    }
    const reversed = flip !== (side < 0);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = base + j * W + i, b = a + 1, c = a + W + 1, d = a + W;
      if (reversed) batch.quad(a, d, c, b); else batch.quad(a, b, c, d);
    }
  }
}

const asCurve = v => typeof v === 'function' ? v : Array.isArray(v) ? curve(v) : () => v;

// Suma al alfa de metal: el sombreador acerca la profundidad de lo marcado para que la chapa no lo atraviese.
export const PATCH_FLAG = 2;

/**
 * Parche envolvente: nariz o cola, a metros desde el eje central y alturas por curvas top/bot.
 * Las columnas caen sobre los vértices de la propia chapa: una cuerda nunca corta la curva de la esquina,
 * y por eso la carrocería no atraviesa faros, parrillas ni stops.
 */
export function patchAround(batch, body, end, { a0, a1, top, bot, rows = 2, off = .005, bulge = 0, rect = null, flipU = false, maxStep = .3, metal = 0, ...rest }) {
  const T = asCurve(top), B = asCurve(bot), ymid = (T((a0 + a1) / 2) + B((a0 + a1) / 2)) / 2;
  const marks = [a0, a1];
  // Una sección casi sobre el eje no aporta columna: dejaría una tira de menos de 3 mm con otra normal en el centro de la pieza.
  for (const { a, z } of body.planCurve(end, ymid)) if (a === 0 || z >= .003) for (const signed of [a, -a]) if (signed > a0 + .006 && signed < a1 - .006) marks.push(signed);
  marks.sort((p, q) => p - q);
  const columns = [marks[0]];
  for (let i = 1; i < marks.length; i++) {
    const gap = marks[i] - columns[columns.length - 1];
    if (gap < .004) continue;
    const n = Math.ceil(gap / maxStep);
    for (let k = 1; k <= n; k++) columns.push(columns[columns.length - 1] + (marks[i] - columns[columns.length - 1]) / (n - k + 1));
  }
  const count = columns.length - 1, span = a1 - a0;
  const fn = (i, j) => {
    const a = columns[i], u = (a - a0) / span, v = j / rows, y = lerp(B(a), T(a), v);
    const o = off + bulge * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
    const p = body.around(end, Math.abs(a), y, o);
    if (a < 0) p[2] = -p[2];
    return p;
  };
  const crossing = a0 < 0 && a1 > 0;
  const uvAt = (u, v) => { const a = columns[Math.round(u * count)], t = (a - a0) / span; return rectUv(rect, flipU ? 1 - t : t, 1 - v); };
  addGrid(batch, count, rows, fn, { uv: rect ? uvAt : null, mirror: !crossing, out: [end === 'nose' ? 1 : -1, .15, 0], metal: metal + PATCH_FLAG, ...rest });
}

/** Vuelve las aristas de un contorno (a, y) en el intervalo de alturas que cubre cada columna. */
function outlineSpan(outline, a) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < outline.length; i++) {
    const [a0, y0] = outline[i], [a1, y1] = outline[(i + 1) % outline.length];
    if (a < Math.min(a0, a1) - 1e-6 || a > Math.max(a0, a1) + 1e-6) continue;
    if (Math.abs(a1 - a0) < 1e-6) { lo = Math.min(lo, y0, y1); hi = Math.max(hi, y0, y1); continue; }
    const y = lerp(y0, y1, (a - a0) / (a1 - a0));
    lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  return [lo, hi];
}

/**
 * Parche con contorno libre en (a, y), a ≥ 0 y en espejo. La UV es plana sobre `box`: el dibujo del atlas no se tuerce
 * con la forma, y el mismo contorno sirve de recorte para el dibujo y para la malla.
 */
export function patchOutline(batch, body, end, { outline, box = null, rect = null, rows = 2, off = .005, bulge = 0, maxStep = .16, metal = 0, ...rest }) {
  const as = outline.map(p => p[0]), ys = outline.map(p => p[1]);
  const aMin = Math.min(...as), aMax = Math.max(...as), ymid = (Math.min(...ys) + Math.max(...ys)) / 2;
  const marks = [...as];
  for (const { a } of body.planCurve(end, ymid)) if (a > aMin + .006 && a < aMax - .006) marks.push(a);
  marks.sort((p, q) => p - q);
  const columns = [marks[0]];
  for (let i = 1; i < marks.length; i++) {
    const last = columns[columns.length - 1], gap = marks[i] - last;
    if (gap < .012) continue;
    const n = Math.ceil(gap / maxStep);
    for (let k = 1; k <= n; k++) columns.push(last + gap * k / n);
  }
  if (columns[columns.length - 1] < aMax - 1e-4) columns.push(aMax);
  // Una punta exacta dejaría una columna sin altura y su normal en cero, y esa esquina se vería negra.
  const spans = columns.map(a => { const [lo, hi] = outlineSpan(outline, a), mid = (lo + hi) / 2; return hi - lo < .003 ? [mid - .0015, mid + .0015] : [lo, hi]; }), count = columns.length - 1;
  const yOf = (i, j) => lerp(spans[i][0], spans[i][1], j / rows);
  const fn = (i, j) => {
    const a = columns[i], u = (a - aMin) / (aMax - aMin);
    return body.around(end, a, yOf(i, j), off + bulge * Math.sin(Math.PI * u) * Math.sin(Math.PI * j / rows));
  };
  const b = box ?? [aMin, aMax, Math.min(...ys), Math.max(...ys)];
  const uv = rect ? (u, v) => {
    const i = Math.round(u * count), j = Math.round(v * rows);
    return rectUv(rect, (columns[i] - b[0]) / (b[1] - b[0]), (b[3] - yOf(i, j)) / (b[3] - b[2]));
  } : null;
  addGrid(batch, count, rows, fn, { uv, out: [end === 'nose' ? 1 : -1, .15, .35], metal: metal + PATCH_FLAG, ...rest });
}

/** Línea fina sobre nariz o cola: costuras de tapas y parachoques, y cromos delgados. */
export function seamLine(batch, body, end, pts, { width = .007, off = .0045, color = COLOR.dark, metal = 0, maxStep = .14, ...rest } = {}) {
  const line = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a0, y0] = pts[i], [a1, y1] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, y1 - y0) / maxStep));
    for (let k = 0; k < n; k++) line.push([lerp(a0, a1, k / n), lerp(y0, y1, k / n)]);
  }
  line.push(pts[pts.length - 1]);
  const count = line.length - 1;
  const fn = (i, j) => {
    const p = line[Math.max(0, i - 1)], q = line[Math.min(count, i + 1)], da = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(da, dy) || 1, s = (j - .5) * width;
    return body.around(end, Math.max(0, line[i][0] - dy / l * s), line[i][1] + da / l * s, off);
  };
  addGrid(batch, count, 1, fn, { color, out: [end === 'nose' ? 1 : -1, .15, .35], metal: metal + PATCH_FLAG, ...rest });
}

/** Parche lateral: x y altura; la profundidad sale de la chapa. */
export function patchSide(batch, body, { x0, x1, top, bot, cols = 4, rows = 1, off = .004, bulge = 0, rect = null, flipU = false, metal = 0, ...rest }) {
  const T = asCurve(top), B = asCurve(bot);
  const fn = (i, j) => {
    const u = i / cols, v = j / rows, x = lerp(x0, x1, u), y = lerp(B(x), T(x), v);
    const o = off + bulge * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
    return [x, y, body.sideZ(x, y) + o];
  };
  addGrid(batch, cols, rows, fn, { uv: rect ? (u, v, side) => rectUv(rect, side > 0 === flipU ? 1 - u : u, 1 - v) : null, out: [0, 0, 1], metal: metal + PATCH_FLAG, ...rest });
}

/** Parche sobre techo, capó o baúl, proyectado desde arriba. */
export function patchTop(batch, body, { x0, x1, z0, z1, cols = 3, rows = 2, off = .006, rect = null, mirror = false, uvFn = null, ...rest }) {
  const fn = (i, j) => {
    const x = lerp(x0, x1, i / cols), z = lerp(z0, z1, j / rows);
    return [x, body.topY(x, z) + off, z];
  };
  addGrid(batch, cols, rows, fn, { uv: uvFn ?? (rect ? (u, v) => rectUv(rect, u, v) : null), mirror, out: [0, 1, 0], ...rest });
}

/** Geometría de Three (caja, cilindro…) volcada al lote, ya transformada. */
export function addGeo(batch, geometry, { color = COLOR.trim, metal = 0, lamp = 0, uv = null, matrix = null, position = null, rotation = null, scale = null, mirror = false } = {}) {
  if (rotation) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
  if (scale) geometry.scale(...scale);
  if (position) geometry.translate(...position);
  if (matrix) geometry.applyMatrix4(matrix);
  const p = geometry.attributes.position, n = geometry.attributes.normal, tuv = geometry.attributes.uv, idx = geometry.index;
  for (const side of mirror ? [1, -1] : [1]) {
    const base = batch.count;
    for (let i = 0; i < p.count; i++) {
      const t = uv ? uv(tuv ? tuv.getX(i) : 0, tuv ? tuv.getY(i) : 0) : WHITE;
      const c = typeof color === 'function' ? color(p.getX(i), p.getY(i), p.getZ(i)) : color;
      batch.v(p.getX(i), p.getY(i), p.getZ(i) * side, n.getX(i), n.getY(i), n.getZ(i) * side, t[0], t[1], c[0], c[1], c[2], metal, lamp);
    }
    const count = idx ? idx.count : p.count;
    for (let i = 0; i < count; i += 3) {
      const a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2;
      if (side > 0) batch.tri(base + a, base + b, base + c); else batch.tri(base + a, base + c, base + b);
    }
  }
  geometry.dispose();
}

export const box = (batch, size, position, opts = {}) => addGeo(batch, new THREE.BoxGeometry(...size), { position, ...opts });

/** Barra de sección rectangular entre dos puntos. */
export function bar(batch, a, b, w, d, opts = {}) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), dir = end.clone().sub(start), len = dir.length();
  const g = new THREE.BoxGeometry(w, len, d);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(...start.add(end).multiplyScalar(.5).toArray());
  addGeo(batch, g, opts);
}

/** Tubo de pocos lados entre dos puntos (escape, antena, barras). */
export function tube(batch, a, b, r, segments = 6, opts = {}) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), dir = end.clone().sub(start), len = dir.length();
  const g = new THREE.CylinderGeometry(r, r, len, segments, 1, opts.open ?? false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(...start.add(end).multiplyScalar(.5).toArray());
  const { open, ...rest } = opts;
  addGeo(batch, g, rest);
}

/** Forro negro del paso de rueda: el hueco se ve hondo y oscuro, no se ve a través del carro. */
export function addWheelWells(batch, body) {
  const { axleF, axleR, archR, archY } = body.spec, N = 7;
  const start = batch.count;
  // Cada cara del forro pasa detrás del arco, incluso a mitad de la cuerda entre sus dos vértices.
  // Las estaciones de la chapa y las del forro pueden caer en ángulos diferentes.
  const R = (archR + .004) / Math.cos(Math.PI / (2 * N));
  for (const ax of [axleF, axleR]) {
    const hw = body.hw(ax), inner = Math.max(hw - .34, .25);
    addGrid(batch, N, 1, (i, j) => {
      const a = Math.PI * i / N;
      const x = ax + R * Math.cos(a);
      return [x, archY + R * Math.sin(a), j ? body.hw(x) * .965 + body.flare(x) : inner];
    }, { color: COLOR.liner, out: [0, -1, 0] });
    // Pared interior: se ve por encima y detrás de la llanta.
    addGrid(batch, N, 1, (i, j) => {
      const a = Math.PI * i / N;
      return j ? [ax + R * Math.cos(a), archY + R * Math.sin(a), inner] : [ax + R * Math.cos(a), archY - .12, inner];
    }, { color: COLOR.liner, out: [0, 0, 1] });
  }
  // Solo el forro del arco queda fijo al chocar. La cara interior del
  // portón, que también va en este lote, debe acompañar la chapa.
  batch.wheelWells = { start, end: batch.count };
}

// ===== Ruedas =====

const TURN = Math.PI * 2;
const WHEEL = {
  alloy: srgb('#bdc2bf'), cast: srgb('#747e7c'), cover: srgb('#bdc2be'), coverEdge: srgb('#878e8c'),
  barrel: srgb('#505754'), flange: srgb('#c1c5bf'), cavity: srgb('#111513'), wall: srgb('#35393a'),
};

function faceUv(rect, x, y) {
  return rectUv(rect, .5 + .49 * x, .5 - .49 * y);
}

// Las UV radiales pertenecen a la pieza que las lleva. El disco de freno no lleva otro dibujo de los radios.
function wheelDisc(batch, radius, z, sides, rect, metal, lift = 0) {
  // En el fondo del rin el polvo de la calle no blanquea el hueco que queda alrededor del disco de freno.
  const mask = rect === RECT.brake ? -4 - metal : metal;
  const center = batch.v(0, 0, z + lift, 0, 0, 1, ...faceUv(rect, 0, 0), 1, 1, 1, mask);
  const norm = Math.hypot(radius, lift);
  for (let i = 0; i <= sides; i++) {
    const angle = i * TURN / sides, c = Math.cos(angle), s = Math.sin(angle);
    const rim = batch.v(radius * c, radius * s, z, lift * c / norm, lift * s / norm, radius / norm, ...faceUv(rect, c, s), 1, 1, 1, mask);
    if (i) batch.tri(center, rim - 1, rim);
  }
}

// La copa y el canal exterior de la chapa se encuentran en las ocho pestañas entre ventanas.
// En la buseta y otros rines la chapa lleva su propio estampado continuo.
function pressedWheelFace(batch, radius, floor, depth, compact, bus) {
  const rect = bus ? RECT.rimBuseta : RECT.rimAcero, metal = bus ? .38 : .34;
  const center = batch.v(0, 0, floor + depth * .84, 0, 0, 1, ...faceUv(rect, 0, 0), 1, 1, 1, metal);
  const point = (f, angle, h, slope) => {
    const c = Math.cos(angle), s = Math.sin(angle), norm = Math.hypot(1, slope);
    return batch.v(radius * f * c, radius * f * s, floor + depth * h, slope * c / norm, slope * s / norm, 1 / norm,
      ...faceUv(rect, f * c, f * s), 1, 1, 1, metal);
  };
  let previous;
  for (let i = 0; i <= 16; i++) {
    const angle = i * TURN / 16;
    if (compact) {
      const vent = Math.floor(i / 2) * TURN / 8, sign = i % 2 ? 1 : -1;
      const inner = point(.55, vent + sign * .19 * TURN / 8, .42, .24);
      const outer = point(.83, vent + sign * .26 * TURN / 8, -.06, -.13);
      const lip = point(.99, vent + sign * .25 * TURN / 8, .04, -.22);
      if (previous) {
        batch.tri(center, previous[0], inner);
        batch.quad(previous[1], previous[2], lip, outer);
        if (i % 2 === 0) batch.quad(previous[0], previous[1], outer, inner);
      }
      previous = [inner, outer, lip];
    } else {
      const dish = point(.42, angle, .18, .40), lip = point(.99, angle, .04, -.16);
      if (previous) { batch.tri(center, previous[0], dish); batch.quad(previous[0], previous[1], lip, dish); }
      previous = [dish, lip];
    }
  }
  if (compact) wheelDisc(batch, radius * .94, floor - depth * .56, 12, RECT.brake, .33);
}

// Caras de fundición o de plástico con sus normales geométricas; siguen al girar aunque el sol permanezca quieto.
function wheelFacet(batch, points, color, metal) {
  const [a, b, c] = points;
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz);
  const start = batch.count;
  for (const p of points) batch.v(...p, nx / len, ny / len, nz / len, ...WHITE, ...color, metal);
  if (points.length === 4) batch.quad(start, start + 1, start + 2, start + 3); else batch.tri(start, start + 1, start + 2);
}

function spokeWheelFace(batch, radius, floor, depth, spokes, cover) {
  wheelDisc(batch, radius * .996, floor - .55 * depth, 12, RECT.brake, .34);
  for (let k = 0; k < spokes; k++) {
    const a = Math.PI / 2 + TURN * k / spokes, c = Math.cos(a), s = Math.sin(a);
    const at = (r, t, z) => [radius * (c * r - s * t), radius * (s * r + c * t), floor + depth * z];
    if (cover) {
      // Un brazo moldeado se abre en dos puntas. El freno se ve tanto entre brazos como dentro de la horquilla.
      const l = at(.23, -.14, .75), r = at(.23, .14, .75), fork = at(.68, 0, .80);
      const ol = at(.93, -.240, .50), il = at(.949, -.095, .55);
      const ir = at(.949, .095, .55), or = at(.93, .240, .50);
      const face = points => {
        const start = batch.count;
        for (const p of points) {
          // El tronco abombado comparte las normales entre las dos ramas antes de la bifurcación.
          const t = (-p[0] * s + p[1] * c) / radius, nr = .15, nt = t * 1.25;
          const norm = Math.hypot(nr, nt, 1);
          batch.v(...p, (nr * c - nt * s) / norm, (nr * s + nt * c) / norm, 1 / norm, ...WHITE, ...WHEEL.cover, .18);
        }
        if (points.length === 4) batch.quad(start, start + 1, start + 2, start + 3); else batch.tri(start, start + 1, start + 2);
      };
      face([l, ol, il, fork]); face([l, fork, r]); face([r, fork, ir, or]);
      const back = p => [p[0], p[1], p[2] - .008];
      for (const [p, q] of [[l, ol], [or, r]]) {
        wheelFacet(batch, [q, p, back(p), back(q)], WHEEL.coverEdge, .14);
      }
      wheelFacet(batch, [fork, il, back(il)], WHEEL.coverEdge, .14);
      wheelFacet(batch, [ir, fork, back(ir)], WHEEL.coverEdge, .14);
    } else {
      // El radio fundido se ensancha junto al cubo y presenta dos biseles al foco.
      const root = spokes > 5 ? .163 : .19, tip = spokes > 5 ? .124 : .14;
      const inner = [at(.19, -root, .12), at(.20, -root * .60, .72), at(.20, root * .60, .81), at(.19, root, .15)];
      const outer = [at(.96, -tip + .055, .03), at(.98, -.62 * tip + .055, .48), at(.98, .60 * tip + .055, .61), at(.96, tip + .055, .06)];
      for (let i = 0; i < 3; i++) wheelFacet(batch, [inner[i], outer[i], outer[i + 1], inner[i + 1]], i === 1 ? WHEEL.alloy : WHEEL.cast, i === 1 ? .66 : .46);
    }
  }
  const hub = cover ? RECT.hubFour : spokes === 6 ? RECT.hubSix : RECT.hubFive;
  wheelDisc(batch, radius * (cover ? .36 : .31), floor + depth * .79, 12, hub, cover ? .17 : .49, depth * .15);
}

/** Rin de chapa estampada. Las ocho ventanas dejan ver el disco metido en el barril; las cuatro tuercas salen de la copa central. */
function steelWheelFace(batch, radius, floor, depth) {
  const tau = Math.PI * 2, steel = srgb('#83898a'), hub = srgb('#4d5254'), lug = srgb('#a4a5a0');
  const put = (x, y, z, nx, ny, nz, color, metal) => batch.v(x, y, z, nx, ny, nz, WHITE[0], WHITE[1], ...color, metal);
  const vertex = (f, angle, solid) => {
    const c = Math.cos(angle), s = Math.sin(angle), span = f < .7 ? .3 : .29;
    const bend = f < .7 ? .5 : .12, t = (f - .7) / span;
    // El puente macizo tiene dos caras grandes. Su borde y el de la perforación comparten la misma recta en profundidad.
    const height = solid ? .38 * (.99 - f) / .59 : bend * t * t - .12;
    const rise = solid ? .38 / .59 : -2 * bend * t / span;
    const z = floor + depth * height, slope = depth * rise / radius, norm = Math.hypot(slope, 1);
    return put(f * radius * c, f * radius * s, z, slope * c / norm, slope * s / norm, 1 / norm, steel, .48);
  };
  // Cada par de columnas dibuja la chapa entre el cubo y la abertura, y entre la abertura y la pestaña.
  const cuts = [[-.30, 0], [-.19, 1], [.19, 1], [.30, 0]];
  let previous, previousOpening = 0;
  for (let i = 0; i <= 8 * cuts.length; i++) {
    const [position, opening] = cuts[i % cuts.length];
    const angle = (Math.floor(i / cuts.length) + position) * tau / 8;
    const column = [.4, .70 - .105 * opening, .70 + .108 * opening, .99].map(f => vertex(f, angle, !opening));
    if (previous) {
      if (opening || previousOpening) {
        batch.quad(previous[0], previous[1], column[1], column[0]);
        batch.quad(previous[2], previous[3], column[3], column[2]);
      } else batch.quad(previous[0], previous[3], column[3], column[0]);
    }
    previous = column; previousOpening = opening;
  }
  const cap = (cx, cy, r, base, height, sides, color, metal) => {
    const center = put(cx, cy, base + height, 0, 0, 1, color, metal);
    let previous;
    for (let k = 0; k <= sides; k++) {
      const a = k * tau / sides, c = Math.cos(a), s = Math.sin(a);
      const lower = put(cx + c * r, cy + s * r, base, c * .8, s * .8, .6, color, metal);
      const upper = put(cx + c * r * .86, cy + s * r * .86, base + height, c * .3, s * .3, .954, color, metal);
      if (previous) { batch.quad(previous[0], lower, upper, previous[1]); batch.tri(center, previous[1], upper); }
      previous = [lower, upper];
    }
  };
  const disk = (r, z, color, metal) => {
    const center = put(0, 0, z, 0, 0, 1, color, metal);
    for (let k = 0; k <= 16; k++) {
      const a = k * tau / 16;
      const p = put(r * Math.cos(a), r * Math.sin(a), z, 0, 0, 1, color, metal);
      if (k) batch.tri(center, p - 1, p);
    }
  };
  wheelDisc(batch, radius * .89, floor - .021, 16, RECT.brake, .33);
  const centerZ = floor + depth * .38;
  // El disco cubre un poco el borde poligonal del anillo para que la copa cierre en los ocho sectores.
  disk(radius * .412, centerZ - .0005, steel, .48);
  cap(0, 0, radius * .155, centerZ, .010, 10, hub, .3);
  for (let i = 0; i < 4; i++) {
    const a = (i + .5) * tau / 4;
    cap(radius * .29 * Math.cos(a), radius * .29 * Math.sin(a), radius * .064, centerZ, .010, 6, lug, .68);
  }
}

/** Rueda en +Z; el espejo del lado izquierdo conserva las normales y el frente de cada cara. */
export function makeWheelGeometry({ r, width, rim = 'rimTapa', depth = .022, spokes = 0, stamped = false, rimRatio = .66, tireColor = '#383b3b', outward = 1, segments = 22, rimSegments = 16 }) {
  const b = new Batch(), hw = width / 2, Rr = r * rimRatio, tire = srgb(tireColor);
  // Radio y posición axial del talón, flanco, hombro y las dos orillas de la huella. También los lee el apoyo físico.
  const profile = [
    [Rr + .004, hw - .012], [Rr + (r - Rr) * .5, hw + .002], [r - .012, hw - .022],
    [r, hw - .05], [r, -hw + .03],
  ];
  const across = [0, .18, .31, .44, 1];
  const normals = profile.map((_, i) => {
    const before = profile[Math.max(0, i - 1)], after = profile[Math.min(profile.length - 1, i + 1)];
    const dr = after[0] - before[0], dz = after[1] - before[1], length = Math.hypot(dr, dz);
    return [-dz / length, dr / length];
  });
  // Dos sectores por muestra, con vértices separados en cada costura UV. El
  // talón oculto bajo la pestaña del rin necesita solo una cara por par.
  // Los dos hombros y toda la huella conservan sus segmentos y su radio.
  const step = segments % 2 === 0 ? 2 : 1;
  for (let first = 0; first < segments; first += step) {
    const base = b.count;
    for (let j = 0; j <= step; j++) {
      const a = TURN * ((first + j) % segments) / segments, c = Math.cos(a), s = Math.sin(a);
      const intermedia = j === 1 && step === 2;
      const prev = b.count - profile.length;
      for (let i = intermedia ? 1 : 0; i < profile.length; i++) {
        const [radius, z] = profile[i], [nr, nz] = normals[i];
        const uv = rectUv(RECT.tire, (8 + 112 * j / step) / 128, (8 + 112 * across[i]) / 128);
        const end = b.v(radius * c, radius * s, z, nr * c, nr * s, nz, ...uv, ...(i < 2 ? WHEEL.wall : tire), -1 - (radius - Rr) / (r - Rr));
        if (j && i) {
          if (intermedia && i === 1) b.tri(base, base + 1, end);
          else b.quad(i === 1 ? base : prev + i - 1, prev + i, end, end - 1);
        }
      }
    }
  }
  // La cara interior se ve bajo las defensas. Debe compartir todo el
  // perímetro de la banda para que no asome la calle mientras rueda.
  const cap = b.count;
  for (let i = 0; i < segments; i++) {
    const a = TURN * i / segments;
    b.v(r * Math.cos(a), r * Math.sin(a), -hw + .03, 0, 0, -1, ...WHITE, ...WHEEL.cavity, 0);
  }
  for (let i = 1; i < segments - 1; i++) b.tri(cap, cap + i + 1, cap + i);
  // La pestaña del rin vuelve desde el barril hacia el talón. Una sola superficie, con la normal girada en el canto.
  const lipFront = hw - .012, floor = lipFront - depth, barrel = b.count, cover = rim === 'rimTapa';
  const innerLip = Rr * (cover ? .872 : .913);
  const lipColor = cover ? WHEEL.coverEdge : WHEEL.barrel, lipMetal = cover ? .18 : .57;
  for (let i = 0; i <= rimSegments; i++) {
    const a = TURN * i / rimSegments, c = Math.cos(a), s = Math.sin(a);
    const tilt = cover ? .24 : .73;
    b.v(innerLip * c, innerLip * s, floor + depth * (cover ? .72 : .24), -tilt * c, -tilt * s, Math.sqrt(1 - tilt * tilt), ...WHITE, ...lipColor, cover ? .18 : .34);
    b.v((Rr + .006) * c, (Rr + .006) * s, lipFront, -.12 * c, -.12 * s, .993, ...WHITE, ...WHEEL.flange, lipMetal);
    if (i) { const a = barrel + 2 * (i - 1); b.quad(a, a + 1, a + 3, a + 2); }
  }
  const pressed = rim === 'rimAcero' || rim === 'rimCompacto' || rim === 'rimBuseta';
  if (stamped) steelWheelFace(b, Rr, floor, depth);
  else if (pressed && !spokes) pressedWheelFace(b, Rr, floor, depth, rim === 'rimCompacto', rim === 'rimBuseta');
  else {
    const alloy = rim === 'rimAleacion' || rim === 'rimRadios' || pressed;
    spokeWheelFace(b, Rr, floor, depth, spokes || (rim === 'rimAleacion' ? 5 : 7), !alloy);
  }
  // El lado izquierdo usa una copia en espejo: la cara con diseño queda siempre hacia afuera.
  if (outward < 0) {
    for (let i = 2; i < b.P.length; i += 3) b.P[i] = -b.P[i];
    for (let i = 2; i < b.N.length; i += 3) b.N[i] = -b.N[i];
    for (let i = 0; i < b.I.length; i += 3) { const t = b.I[i + 1]; b.I[i + 1] = b.I[i + 2]; b.I[i + 2] = t; }
  }
  const geometria = b.toGeometry(`Rueda ${rim}`);
  // En un sardinel puede apoyar la banda o el hombro antes que el centro del neumático.
  geometria.userData.perfilApoyo = profile.map(([radius, z]) => ({ z, despeje: r - radius }));
  return geometria;
}
