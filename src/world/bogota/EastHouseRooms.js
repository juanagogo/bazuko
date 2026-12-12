// Huecos y salas de las casas del oriente. Todo queda en el lote opaco de la pared
// que lo sostiene, incluido el fondo nocturno, y se atenúa con ella en isométrica.
import * as THREE from 'three';
import { Batch, FACES, NO_BACK, SKIN } from './ZoneGeometry.js';
import { detailRect } from './ZoneTextures.js';

const crop = (name, left, bottom, right, top) => {
  const [a, b, c, d] = detailRect(name);
  return [a + (c - a) * left, b + (d - b) * bottom, a + (c - a) * right, b + (d - b) * top];
};

// Solo una sala por vivienda. Las cuatro piezas comparten las UV del muro anterior
// para no reiniciar el pañete o las hiladas del ladrillo a cada lado del vano.
export function aroundWindow({ u, y, w, h }, left, right, bottom, top, paint) {
  const a = u - w / 2, b = u + w / 2;
  paint(left, a, bottom, top);
  paint(b, right, bottom, top);
  paint(a, b, bottom, y);
  paint(a, b, y + h, top);
}

export function openColonialWindow(mesh, face, width, opening) {
  const geometry = mesh.geometry, { position: p, uv } = geometry.attributes;
  const bottom = p.getY(2), top = p.getY(0);
  const batch = new Batch(), f = batch.frame(face);
  const n = Math.abs(face < 2 ? p.getX(0) : p.getZ(0));
  const U = x => THREE.MathUtils.lerp(uv.getX(0), uv.getX(1), x / width + .5);
  const V = y => THREE.MathUtils.lerp(uv.getY(2), uv.getY(0), (y - bottom) / (top - bottom));
  aroundWindow(opening, -width / 2, width / 2, bottom, top, (l, r, b, t) =>
    f.panel(mesh.material, (l + r) / 2, b, n, r - l, t - b, [U(l), V(b), U(r), V(t)]));
  const data = batch.groups.get(mesh.material);
  for (const attr of ['position', 'normal', 'uv']) {
    geometry.setAttribute(attr, new THREE.Float32BufferAttribute(data[attr], attr === 'uv' ? 2 : 3));
  }
  geometry.setIndex(data.index);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

function pendant(f, mat, u, top, n, width) {
  const cable = width * .97, radius = width / 2, y = top - cable;
  f.box(mat, u, y, n, .016, cable, .016, 'iron', SKIN);
  const edge = (k, r, dy) => [u + Math.cos(k * Math.PI / 3) * r, y + dy, n + Math.sin(k * Math.PI / 3) * r];
  for (let k = 0; k < 6; k++) {
    f.quad(mat, edge(k, radius, -radius), edge(k, radius * .41, 0),
      edge(k + 1, radius * .41, 0), edge(k + 1, radius, -radius), 'lampGlass');
  }
  f.box(mat, u, y - radius - .04, n, width * .32, .047, width * .32, 'lampGlass', SKIN | FACES.bottom);
}

function curtain(f, mat, edge, y, h, n, side, span) {
  // Tres paños recogidos sobre el alfeizar dejan ver el fondo al caminar de lado.
  const linen = crop('glassCurtain', .02, 0, .32, 1);
  for (let i = 0; i < 3; i++) {
    const point = (k, t) => [edge - side * k * span / 3 * (t === .38 ? .49 : 1), y + t * h, n + (k % 2) * .04];
    for (const [a, b] of [[0, .38], [.38, 1]]) {
      const l = side < 0 ? i : i + 1, r = side < 0 ? i + 1 : i;
      f.quad(mat, point(l, a), point(r, a), point(r, b), point(l, b), linen);
    }
  }
}

function ceramic(f, mat, u, n, y, scale) {
  const profile = [[0, .076], [.13, .124], [.219, .065], [.252, .079]];
  const point = (i, j) => [u + Math.cos(i * Math.PI / 4) * profile[j][1] * scale,
    y + profile[j][0] * scale, n + Math.sin(i * Math.PI / 4) * profile[j][1] * scale];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
    f.quad(mat, point(i, j), point(i, j + 1), point(i + 1, j + 1), point(i + 1, j), j === 1 ? 'plasterCream' : 'terracotta');
  }
}

export function livingRoom(f, m, opening, { seed, depth, shop = null, bay = false }) {
  const { u, y, w, h } = opening, mat = m.detail;
  const left = u - w / 2, right = u + w / 2, top = y + h;
  const lit = Boolean(shop) || seed % 5 !== 0;
  const front = bay ? .017 : .026, reveal = bay ? -.055 : -.14, back = -depth;
  const wall = lit ? 'roomWall' : 'stoneLight', frame = bay ? 'whiteTrim' : 'woodLight';
  const side = seed & 1 ? 1 : -1;
  // Vano profundo, con el yeso de las jambas y el corte horizontal del antepecho.
  for (const sign of [-1, 1]) {
    const x = u + sign * w / 2;
    const jamb = (a, b, finish) => {
      const start = sign < 0 ? a : b, end = sign < 0 ? b : a;
      f.quad(mat, [x, y, start], [x, y, end], [x, top, end], [x, top, start], finish);
    };
    jamb(front, reveal, frame);
    jamb(reveal, back, crop(wall, 0, 0, .23, 1));
  }
  f.quad(mat, [left, y, front], [right, y, front], [right, y, back], [left, y, back], 'woodLight');
  f.quad(mat, [left, top, back], [right, top, back], [right, top, front], [left, top, front], crop(wall, .05, .77, .85, .98));
  f.panel(mat, u, y, back, w, h, wall);

  const shelfW = Math.min(shop ? .82 : .68, w * (shop ? .52 : .45));
  const shelf = u + side * (w * .5 - shelfW * .6);
  if (shop === 'signArtes') {
    for (const base of [.45, .92]) {
      f.box(mat, u, y + base, back + .15, w * .93, .055, .3, 'woodDark', NO_BACK);
      for (let i = -1; i <= 1; i++) ceramic(f, mat, u + i * .405, back + .16, y + base + .055, 1.2 - Math.abs(i) * .4);
    }
  } else if (shop || (seed >>> 3) % 3 !== 0) {
    if (shop === 'signLibros') {
      // El librero de la pared lateral asoma al mirar el local de paso.
      for (const edge of [left + .012, right - .012]) {
        f.quad(mat, [edge, y, reveal - .07], [edge, y, back + .189],
          [edge, y + 1.09, back + .189], [edge, y + 1.09, reveal - .07], 'bookcase');
      }
    }
    f.box(mat, shelf, y, back + .083, shelfW, h * .81, .163, 'woodRed', FACES.top | FACES.left | FACES.right);
    f.panel(mat, shelf, y, back + .165, shelfW, h * .81, 'bookcase');
  } else {
    const picture = u + side * w * .19;
    f.box(mat, picture, y + h * .32, back + .03, w * .35, h * .4, .06, 'woodDark', NO_BACK);
    f.panel(mat, picture, y + h * .35, back + .063, w * .3, h * .34, 'plasterCream');
    f.panel(mat, picture, y + h * .38, back + .066, w * .26, h * .28, 'glassSky');
  }
  if (lit) pendant(f, mat, u - side * w * .165, top, back * .55, Math.min(.34, .24 * w));
  if (!shop) {
    for (const sign of [-1, 1]) {
      const span = w * (sign === side ? .15 : .25);
      curtain(f, mat, u + sign * (w * .5 - .01), y, h, reveal - .05, sign, span);
    }
  }
  if (bay || shop) {
    // Mueble bajo con dos libros apilados junto al vidrio.
    const cabinet = u - side * w * .17, span = w * .48;
    f.box(mat, cabinet, y, -.28, span, .24, .36, 'woodRed', SKIN);
    f.box(mat, cabinet, y + .24, -.28, span + .04, .043, .4, 'woodLight', SKIN | FACES.top);
    if (shop === 'signArtes') ceramic(f, mat, cabinet, -.266, y + .283, 1.34);
    else for (let i = 0; i < 2; i++) {
      const center = cabinet + side * (span * .12 + i * .02), bookY = y + .283 + .059 * i;
      f.box(mat, center, bookY, -.21, .22 - .035 * i, .059, .17, i ? 'brick' : 'mesh', SKIN | FACES.top);
      f.panel(mat, center, bookY + .01, -.123, .198 - .035 * i, .036, 'plasterCream');
    }
  }
}

export function windowAwning(f, m, { u, w }, sign, direction) {
  const left = u - w / 2 - .12, right = u + w / 2 + .12;
  const canvas = sign === 'signArtes' ? 'blueStripe' : 'redStripe';
  const surface = [[left, 2.46, .94], [right, 2.46, .94], [right, 2.76, .01], [left, 2.76, .01]];
  f.quad(m.detail, ...surface, canvas);
  const corners = surface.map(p => new THREE.Vector3(...f.P(...p)));
  f.panel(m.detail, u, 2.32, .94, right - left, .14, canvas);
  for (const x of [left, right]) {
    f.box(m.detail, x, 2.405, .47, .027, .037, .92, 'iron', SKIN | FACES.bottom);
    f.quad(m.detail, [x, 2.17, 0], [x, 2.405, .63], [x, 2.439, .63], [x, 2.205, 0], 'iron');
  }
  if (!sign) return corners;
  const x = u + direction * (w / 2 + .24);
  // El aviso se lee en ambos sentidos al caminar bajo el alero, nunca por el revés de la tela.
  const center = 1.375;
  f.box(m.detail, x, 2.765, .91, .044, .05, 1.84, 'iron', NO_BACK);
  f.quad(m.detail, [x, 2.44, 0], [x, 2.765, .607], [x, 2.765, .704], [x, 2.39, 0], 'iron');
  for (const offset of [-.31, .31]) f.box(m.detail, x, 2.64, center + offset, .019, .127, .019, 'iron', SKIN);
  f.box(m.detail, x, 2.205, center, .079, .457, .84, 'woodLight');
  for (const side of [-1, 1]) {
    const edge = x + side * .041, a = center + side * .395, b = center - side * .395;
    f.quad(m.detail, [edge, 2.234, a], [edge, 2.234, b], [edge, 2.64, b], [edge, 2.64, a], sign);
  }
  return corners;
}
