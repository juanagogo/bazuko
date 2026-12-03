import { ROW, curve, lerp } from './carLoft.js';
import { COLOR, addGrid } from './carParts.js';

// Cada columna da la fracción de ancho, la altura del borde inferior y la del borde superior.
// El cristal fijo se angosta hacia el portón. Las lunas de puerta se recogen al llegar al marco.
const openings = [
  [[0, .29, .62], [.10, .145, .80], [.32, .055, .927], [.66, .031, .968], [.90, .034, .962], [1, .116, .858]],
  [[0, .04, .66], [.095, .012, .923], [.20, .012, .979], [.92, .012, .978], [1, .040, .942]],
  [[0, .035, .942], [.08, .012, .983], [.54, .012, .975], [.77, .018, .943], [.94, .09, .82], [1, .24, .60]],
];

/** La chapa, la goma y el vidrio ocupan partes contiguas de la misma abertura en la carrocería. */
export function addSuvWindows({ body, b, spec }) {
  for (const [index, [x0, x1]] of spec.windows.entries()) {
    const length = x1 - x0, seal = index === 0 ? .023 : .014, endSeal = seal / length;
    const contour = openings[index], lower = curve(contour.map(([u, lo]) => [u, lo])), upper = curve(contour.map(([u, , hi]) => [u, hi]));
    const stations = body.X.slice(body.st(x0), body.st(x1) + 1);
    const fractions = [0, endSeal, 1 - endSeal, 1, ...contour.map(p => p[0]), ...stations.map(x => (x - x0) / length)];
    const columns = [...new Set(fractions.map(u => Math.max(0, Math.min(1, Math.round(u * 10000) / 10000))))].sort((a, b) => a - b);
    const heights = [], points = [];
    for (const u of columns) {
      const x = lerp(x0, x1, u);
      let end = 1;
      while (end < stations.length - 1 && x > stations[end]) end++;
      const left = body.st(stations[end - 1]), t = (x - stations[end - 1]) / (stations[end] - stations[end - 1]);
      const edge = row => {
        const a = body.pos(left, row), z = body.pos(left + 1, row);
        return a.map((value, axis) => lerp(value, z[axis], t));
      };
      const low = edge(ROW.GL), high = edge(ROW.GH), lo = lower(u), hi = upper(u);
      const rubber = Math.min((hi - lo) / 3, seal / Math.max(.001, high[1] - low[1]));
      const levels = [0, lo, lo + rubber, hi - rubber, hi, 1];
      heights.push(levels);
      points.push(levels.map(v => low.map((value, axis) => lerp(value, high[axis], v))));
    }

    const strip = (batch, from, to, band) => {
      const at = (i, j) => points[from + i][band + j];
      addGrid(batch, to - from, 1, at, {
        out: [0, 0, 1], color: batch === b.trim ? COLOR.rubber : [1, 1, 1],
        uv: batch === b.trim ? null : (u, v) => {
          const i = Math.round(u * (to - from));
          if (batch === b.glass) return [0, heights[from + i][band + v]];
          const [x, y] = at(i, v);
          return body.sideUv(x, y);
        },
      });
    };
    const last = columns.length - 1;
    const startGlass = columns.findIndex(u => u >= endSeal - .00005), endGlass = columns.findIndex(u => u >= 1 - endSeal - .00005);
    strip(b.paint, 0, last, 0); strip(b.trim, 0, last, 1);
    strip(b.trim, 0, startGlass, 2); strip(b.glass, startGlass, endGlass, 2); strip(b.trim, endGlass, last, 2);
    strip(b.trim, 0, last, 3); strip(b.paint, 0, last, 4);
  }
}
