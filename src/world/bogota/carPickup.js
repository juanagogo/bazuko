// Piezas estampadas y caja de carga de la doble cabina. Todo se vierte en los lotes que comparte el tráfico.
import { lerp, ROW } from './carLoft.js';
import { RECT } from './carAtlas.js';
import { addGrid, bar, box, COLOR, tube } from './carParts.js';

export function pickupDetail(ctx, { sx, sy, tx, ty, body, stroke }) {
  // La junta de montaje queda fuera de la puerta posterior. La sombra se pierde en el fondo de la separación.
  ctx.beginPath(); ctx.moveTo(sx(-.848), sy(1.276)); ctx.lineTo(sx(-.848), sy(.46));
  stroke('rgba(17,18,18,.55)', 2.9);
  // El borde moldeado de la defensa se encuentra con la punta de la óptica en cada guardabarros.
  ctx.beginPath(); ctx.moveTo(sx(2.143), sy(.830));
  ctx.quadraticCurveTo(sx(2.22), sy(.943), sx(2.374), sy(.980)); stroke('rgba(24,28,29,.32)', 1.05);
  // Canal del techo a cada lado de la luneta y el panorámico.
  ctx.beginPath(); ctx.moveTo(tx(-.648), ty(body.edgeZ(-.648) * .87));
  ctx.quadraticCurveTo(tx(.05), ty(.623), tx(.66), ty(.619)); stroke('rgba(30,34,35,.4)', 2.4);
}

function hoodScoop({ body, b }) {
  // La toma que alimenta el intercooler nace en el propio capó. Boca rectangular arqueada con visera y tabiques.
  const sections = [[1.43, .220, -.003], [1.61, .253, .025], [1.82, .270, .052], [1.947, .264, .061], [1.974, .256, .054]];
  const across = [[0, 1], [.72, .98], [.87, .86], [.95, .50], [1, -.055]];
  const surface = (i, j) => {
    const [baseX, width, height] = sections[i], [fraction, crown] = across[j];
    const z = width * fraction, x = baseX - .042 * fraction ** 3;
    return [x, body.topY(x, z) + height * crown, z];
  };
  const paint = [1, 1, 1];
  addGrid(b.paint, sections.length - 1, across.length - 1, surface, {
    color: paint, out: [0, 1, 0], uv: (u, v) => {
      const [x, , z] = surface(Math.round(u * (sections.length - 1)), Math.round(v * (across.length - 1)));
      return body.topUv(x, z);
    },
  });
  addGrid(b.trim, 4, 1, (i, j) => {
    const [x, top, z] = surface(4, i);
    return [x - (j ? .002 : .021), j ? top - .003 : body.topY(x, z) + .002, z];
  }, { color: (u, v) => v ? COLOR.dark : COLOR.plasticLight, out: [1, .1, 0] });
  for (const z of [.065, .18]) {
    const x = 1.967 - .042 * (z / .256) ** 3, y = body.topY(x, z);
    addGrid(b.trim, 1, 1, (i, j) => [x - (1 - j) * .013, y + .003 + .046 * j, z + (i - .5) * .008],
      { color: COLOR.gray, out: [1, 0, 0] });
  }
}

function fenders({ body, b, spec }) {
  // Un hombro ancho junto al arco, que vuelve casi al ras al tocar el panel. La aleta y sus reflejos siguen el esmalte.
  for (const axle of [spec.axleF, spec.axleR]) {
    const segments = 12;
    const point = (i, j) => {
      const angle = Math.PI * (1 - i / segments), rise = Math.sin(angle);
      const radius = spec.archR + [0, .022, .086, .123][j] * (.77 + .23 * rise);
      const x = axle + Math.cos(angle) * radius;
      const y = Math.max(body.bottom0(x) + .003, spec.archY + rise * radius);
      const z = body.sideZ(x, y) + [.009, .027, .021, .002][j];
      return [x, y, z];
    };
    addGrid(b.paint, segments, 3, point, {
      out: [0, .25, 1], color: (u, v) => v === 0 ? [.68, .68, .68] : [1, 1, 1],
      uv: (u, v) => {
        const [x, y] = point(Math.round(u * segments), Math.round(v * 3));
        return body.sideUv(x, y);
      },
    });
  }
}

function cargoBed({ body, b, spec }) {
  const [rearStation, frontStation] = spec.bed, floor = .861, half = .766;
  // La chapa retira la parte alta de la compuerta. El borde del forro toma la posición real de su pliegue.
  const lips = Array.from({ length: 5 }, (_, i) => body.pos(body.st(lerp(rearStation, frontStation, i / 4)), ROW.T1));
  const rear = lips[0][0], front = lips[4][0];
  // Fondo corrugado prensado, con los lomos que se acaban antes de alcanzar la compuerta y el mamparo.
  const xs = [rear, rear + .052, front - .052, front], crest = [0, .013, .013, 0];
  addGrid(b.trim, 3, 28, (i, j) => [xs[i], floor + (j % 4 === 1 || j % 4 === 2 ? crest[i] : 0), (2 * j / 28 - 1) * half],
    { mirror: false, out: [0, 1, 0], color: (u, v) => Math.round(v * 28) % 4 === 1 ? COLOR.gray : COLOR.plasticLight });
  addGrid(b.trim, 4, 2, (i, j) => {
    const [x, y, z] = lips[i];
    return [x, [floor, floor + .080, y - .002][j], [half, z - .016, z][j]];
  }, { color: (u, v) => v === 1 ? COLOR.gray : COLOR.plasticLight, out: [0, .1, -1] });
  for (const [index, direction] of [[0, 1], [4, -1]]) {
    const [x, y, z] = lips[index];
    addGrid(b.trim, 1, 1, (i, j) => [x, j ? y - .002 : floor, (2 * i - 1) * (j ? z : half)],
      { color: COLOR.plasticLight, mirror: false, out: [direction, 0, 0] });
  }
  // Dentro del cajón, el alojamiento de cada rueda roba espacio a la carga y deja un pasillo central plano.
  const axle = spec.axleR;
  const sections = [[-.48, .002], [-.41, .073], [-.28, .153], [-.115, .189], [.12, .189], [.29, .148], [.41, .073], [.48, .002]];
  addGrid(b.trim, sections.length - 1, 3, (i, j) => {
    const [offset, h] = sections[i], x = axle + offset;
    const z = lerp(half, .504 + .12 * (Math.abs(offset) / .48) ** 2, [0, .66, .92, 1][j]);
    return [x, floor + .002 + h * [1, .98, .78, 0][j], z];
  }, { color: COLOR.plasticLight, out: [0, 1, -.4] });
}

function stepBoard({ body, b }) {
  const base = body.hw(0) - .04, xs = [-.86, -.81, 1.09, 1.17];
  const profile = [[-.030, .432], [.094, .432], [.134, .421], [.134, .390], [.115, .377], [-.030, .379]];
  addGrid(b.trim, 3, profile.length - 1, (i, j) => {
    const [z, y] = profile[j], end = i === 0 || i === 3;
    return [xs[i], y - (end ? .003 : 0), base + z * (end ? .85 : 1)];
  }, {
    out: [0, .5, 1], color: (u, v) => u === 0 || u === 1 || v === 0 ? COLOR.trim : COLOR.silver, metal: .53,
  });
  for (const side of [-1, 1]) {
    for (const x of [-.53, .84]) {
      bar(b.trim, [x, .436, side * (base - .11)], [x, .392, side * (base + .084)], .049, .032, { color: COLOR.plastic });
    }
  }
}

export function pickupParts(k) {
  const { b, body, spec } = k;
  hoodScoop(k); fenders(k); cargoBed(k); stepBoard(k);
  k.optic('pickupHead', { rows: 2, off: .012 });
  k.optic('pickupGrille', { off: .012 });
  k.chrome('nose', [[0, 1.091], [.34, 1.091], [.402, 1.083], [.563, 1.083]], .031, .022);
  k.chrome('nose', [[.563, 1.09], [.540, 1.018], [.510, .925], [.484, .887], [.437, .873], [0, .873]], .022, .021);
  k.optic('pickupIntake'); k.optic('pickupFog', { off: .009 });
  k.plateFront(.704, .155, .34, .022);
  k.optic('pickupTail', { off: .011 });
  k.seam('tail', [[.675, 1.254], [.687, 1.193], [.688, .815], [.675, .797], [0, .797]], .008);
  k.tail({ a0: -.111, a1: .111, top: 1.106, bot: 1.069, off: .007, color: COLOR.pocket, rows: 1 });
  k.tail({ a0: -.090, a1: .090, top: 1.107, bot: 1.089, off: .013, color: COLOR.silver, metal: .55, rows: 1 });
  k.stop({ a0: -.165, a1: .165, top: 1.219, bot: 1.191, rect: RECT.tailRojo, rows: 1, off: .005 });
  // Defensa escalonada: el caucho de la huella pasa sobre las mejillas cromadas y la matrícula queda en su hendidura.
  const recess = a => Math.min(Math.max((Math.abs(a) - .21) / .085, 0), 1);
  k.tail({ a0: -.93, a1: .93, top: .755, bot: a => .574 + .059 * recess(a), off: .019, bulge: .013,
    color: (u, v) => v ? COLOR.silver : COLOR.gray, metal: .75, rows: 2 });
  k.tail({ a0: -.94, a1: .94, top: .785, bot: .754, off: .022, color: COLOR.plastic, rows: 1 });
  k.plateRear(.604, .147, .33, .041);
  k.handle(.301, 1.106, 'chrome', .165); k.handle(-.568, 1.122, 'chrome', .15);
  // Largueros, diferencial y faldillas de caucho bajo el platón.
  tube(b.trim, [spec.axleR, .392, -.65], [spec.axleR, .392, .65], .046, 6, { color: COLOR.dark });
  box(b.trim, [.24, .18, .20], [spec.axleR, .387, 0], { color: COLOR.plastic });
  for (const side of [-1, 1]) {
    box(b.trim, [3.91, .096, .078], [-.23, .422, side * .416], { color: COLOR.dark });
    for (const axle of [spec.axleR, spec.axleF]) {
      const x = axle - spec.archR - .035, top = body.bottom0(x) + .015, bottom = .235;
      box(b.trim, [.014, top - bottom, .223], [x - .011, (top + bottom) / 2, side * .775],
        { color: COLOR.rubber, rotation: [0, 0, -.091] });
    }
  }
  k.exhaust(-1.91, .441, -.65); k.antenna(-.44, body.topY(-.44, 0), 0, .176);
}
