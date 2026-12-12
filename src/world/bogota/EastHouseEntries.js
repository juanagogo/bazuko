// Las placas son esmaltadas y se forman con dígitos de una misma celda del atlas.
// La primera cifra sigue la vía transversal y las dos últimas, la distancia hasta ella.
import { CITY_CALLES, CITY_CARRERAS } from './CityLayout.js';
import { CALLE_5, CALLE_6, CALLE_8A, CARRERA_3, CARRERA_4, CARRERA_5 } from './EastZones.js';
import { FACES, SKIN, NO_BACK } from './ZoneGeometry.js';
import { detailRect } from './ZoneTextures.js';

const streets = [...CITY_CALLES, CALLE_8A, CALLE_6, CALLE_5].sort((a, b) => a[0] - b[0]);
const avenues = [...CITY_CARRERAS, CARRERA_4, CARRERA_3];

function houseNumber(lot, u) {
  const alongX = lot.face >= 4;
  // La calle 8A empieza al oriente de la Carrera 5.
  const road = alongX ? avenues : lot.x0 > CARRERA_5[1] ? streets : CITY_CALLES;
  const along = (alongX ? lot.x0 + lot.x1 : lot.z0 + lot.z1) + (lot.face === 1 || lot.face === 4 ? u : -u);
  const [a, b, name] = road.find(([a, b]) => a + b > along) ?? road.at(-1);
  const parity = lot.face === 1 || lot.face === 5 ? 1 : 0;
  const metres = Math.round(Math.abs(a + b - along) * .5) * 2 + parity;
  return [name.split(' ')[1], String(metres).padStart(2, '0')];
}

export function enamelPlate(f, m, lot, door, u, y, n, width) {
  const [s, t, e, v] = detailRect('enamel');
  const pixel = (e - s) / 122; // Celda de 128 px con 3 px de margen en cada extremo.
  const [street, number] = houseNumber(lot, door);
  const digits = street + '-' + number, step = (width - .035) / digits.length;
  f.box(m.detail, u, y, n, width, .147, .024, 'whiteTrim', NO_BACK);
  f.panel(m.detail, u, y + .008, n + .015, width - .014, .131, [e - 3 * pixel, t, e, v]);
  for (let i = 0; i < digits.length; i++) {
    const x = u + (i - (digits.length - 1) / 2) * step;
    if (digits[i] === '-') f.panel(m.detail, x, y + .07, n + .018, step * .7, .011, 'whiteTrim');
    else {
      const glyph = digits[i] === 'A' ? 10 : Number(digits[i]);
      const center = s + (glyph * 11 + 2.5) * pixel;
      f.panel(m.detail, x, y + .018, n + .018, step, .111, [center - 5 * pixel, t, center + 5 * pixel, v]);
    }
  }
}

export function doorFittings(f, mat, u, width, n, knocker) {
  const lock = u + width * .069;
  f.box(mat, lock, 1.11, n + .012, .061, .232, .025, 'woodLight', NO_BACK);
  f.box(mat, lock, 1.175, n + .048, .054, .044, .062, 'iron', SKIN | FACES.top);
  f.box(mat, lock + .048, 1.164, n + .087, .137, .045, .035, 'stoneLight', NO_BACK);
  const center = u - width * .257;
  if (!knocker) {
    f.box(mat, center, .906, n + .025, .29, .099, .048, 'woodLight', NO_BACK);
    f.panel(mat, center, .934, n + .051, .255, .037, 'iron');
    return;
  }
  // Aldaba con anillo separado de la hoja para que arroje su propia sombra.
  f.box(mat, center, 1.58, n + .036, .071, .073, .074, 'woodLight', NO_BACK);
  const ring = (i, radius) => {
    const angle = i * Math.PI / 4;
    return [center + radius * Math.cos(angle), 1.542 + radius * Math.sin(angle), n + .065 - Math.sin(angle) * .017];
  };
  for (let i = 0; i < 8; i++) f.quad(mat, ring(i, .087), ring(i + 1, .087), ring(i + 1, .061), ring(i, .061), 'stoneLight');
}

export function porch(f, m, u, lit) {
  // Tejadillo sobre pies derechos con basas de piedra, capiteles y tornapuntas.
  for (const sign of [-1, 1]) {
    const x = u + sign * .78;
    f.box(m.detail, x, .12, .84, .12, 2.56, .12, 'whiteTrim', NO_BACK);
    f.box(m.detail, x, .12, .84, .21, .37, .21, 'stoneGray', NO_BACK);
    f.box(m.detail, x, .49, .84, .228, .066, .22, 'stoneLight', NO_BACK);
    f.box(m.detail, x, 2.565, .84, .183, .094, .18, 'whiteTrim', NO_BACK);
    f.quad(m.detail, [x, 2.235, .895], [x - sign * .425, 2.665, .895],
      [x - sign * .31, 2.665, .895], [x, 2.35, .895], 'whiteTrim');
  }
  f.box(m.detail, u, 2.48, .048, 1.11, .103, .086, 'whiteTrim', NO_BACK);
  f.box(m.detail, u, 2.557, .47, .083, .111, .082, 'iron', SKIN);
  f.box(m.detail, u, 2.34, .47, .181, .22, .181, lit ? 'lampGlass' : 'plasterCream', SKIN | FACES.bottom);
  f.box(m.detail, u, 2.52, .47, .232, .056, .232, 'iron', NO_BACK);
  f.box(m.detail, u, 2.324, .47, .199, .035, .199, 'iron', NO_BACK);
}

export function courtyardGate(f, m, u, lot) {
  // Si el portón llega a una esquina, el buzón se fija al pilar que sí tiene muro.
  const narrow = lot.spanTiles - Math.abs(u) < 1.08;
  const handleSide = narrow ? Math.sign(u) : (lot.seed & 1) ? 1 : -1;
  // Un paño completo de forja cierra el límite físico de la casa.
  for (let i = -3; i <= 3; i++) f.box(m.detail, u + i * .16, .178, -.077, .024, 1.377, .024, 'iron', SKIN);
  for (const side of [-1, 1]) f.box(m.detail, u + side * .648, .155, -.075, .061, 1.414, .065, 'iron', NO_BACK);
  for (const height of [.158, .79, 1.503]) f.box(m.detail, u, height, -.075, 1.342, .063, .066, 'iron', NO_BACK);
  const handle = u + handleSide * .565;
  f.box(m.detail, handle, .84, -.09, .136, .293, .104, 'iron', NO_BACK);
  f.box(m.detail, handle - handleSide * .043, 1.001, -.01, .16, .042, .083, 'stoneLight', NO_BACK);
  const mailbox = u - handleSide * .858;
  enamelPlate(f, m, lot, u, mailbox, 1.391, .098, .321);
  f.box(m.detail, mailbox, .92, .087, .308, .262, .111, 'iron', NO_BACK);
  f.panel(m.detail, mailbox, .94, .145, .279, .184, 'woodRed');
  f.box(m.detail, mailbox, 1.125, .139, .32, .036, .069, 'stoneLight', NO_BACK);
}
