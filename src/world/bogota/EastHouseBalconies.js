// Detalles que sobresalen del frente y necesitan silueta incluso a contraluz.
import { FACES, SKIN, NO_BACK } from './ZoneGeometry.js';
import { detailRect } from './ZoneTextures.js';
import { rng } from './textures.js';

// Cada geranio abre hacia el andén con una inclinación diferente. Cinco pétalos
// redondeados alrededor de un centro claro, a unos seis centímetros de diámetro.
function bloom(f, mat, x, y, n, radius, color, spin) {
  const tilt = .48 * Math.sin(2 * spin);
  const point = (a, r, rise) => {
    const u = radius * r * Math.cos(a), v = radius * r * Math.sin(a);
    return [x + u, y + v * .91, n - .42 * v + u * tilt + radius * rise];
  };
  for (let k = 0; k < 5; k++) {
    const t = k * Math.PI * .4 + spin;
    f.quad(mat, point(t - .65, .15, 0), point(t - .62, .76, .12),
      point(t, 1, .28), point(t + .62, .76, .16), color);
  }
  f.quad(mat, point(0, .23, .09), point(1.57, .21, .09), point(3.14, .23, .09), point(4.71, .22, .09), 'plasterCream');
}

function leaves(f, mat, x, y, n, random, high) {
  const [s, t, u, v] = detailRect('leaf'), mid = (s + u) * .5;
  for (let j = high ? 2 : 0; j < 6; j++) {
    const sign = j % 2 ? 1 : -1;
    const dx = sign * (.06 + random() * .083), dy = j < 4 ? .05 + random() * .11 : -.03 - random() * .07;
    const dz = j < 2 ? -.065 : j < 4 ? .055 : .123;
    const span = .026 + random() * .033;
    // Dos mitades curvadas alrededor de la nervadura, con la punta caída fuera del barro.
    const pt = (k, side, lift) => [x + k * dx - side * dy * span * 7, y + k * dy + lift + side * dx * span * 7, n + k * dz];
    const base = pt(0, 0, 0), tip = pt(1, 0, 0);
    f.quadUV(mat, base, pt(.33, -1, .03), pt(.78, -.86, .018), tip, [mid, t, s, t, s, v, mid, v]);
    f.quadUV(mat, base, tip, pt(.78, .86, .018), pt(.33, 1, .03), [mid, t, mid, v, u, v, u, t]);
  }
}

export function flowerBox(f, m, u, y, n, width) {
  const mat = m.detail;
  const random = rng(Math.round(u * 421 + y * 814 + width * 290) >>> 0);
  // En un balcón alto se lee la silueta. Las florecillas y hojas de atrás se
  // reservan para las jardineras a la altura de los ojos.
  const high = y > 3, count = Math.max(3, Math.floor(width / (high ? .25 : .21)));
  f.box(mat, u, y - .045, n, width, .168, .174, 'terracotta', NO_BACK);
  f.box(mat, u, y + .104, n, width + .044, .045, .21, 'brick', SKIN | FACES.top);
  f.box(mat, u, y + .148, n, width - .021, .003, .151, 'woodDark', FACES.top);
  f.panel(mat, u, y + .042, n + .089, width, .022, 'plasterCream');
  const tone = random() < .36 ? 'coral' : 'geranium';
  for (let i = 0; i < count; i++) {
    const x = u + width * ((i + .5) / count - .5), z = n + .023 + random() * .032;
    const height = y + .264 + random() * .087;
    leaves(f, mat, x, y + .15, z, random, high);
    const head = x + (random() - .5) * .112;
    f.quad(mat, [x - .006, y + .144, z], [x + .006, y + .144, z], [head + .005, height, z], [head - .005, height, z], 'leaf');
    const spin = random() * Math.PI;
    if (high) {
      bloom(f, mat, head, height, z, .048, tone, spin);
      continue;
    }
    for (let j = 0; j < 3; j++) {
      const angle = spin + j * 2.094;
      bloom(f, mat, head + Math.cos(angle) * .029, height + Math.sin(angle) * .028,
        z + .015 * j, .027 + random() * .013, j === 1 && tone === 'geranium' ? 'coral' : tone, angle);
    }
  }
}

// Una ruana doblada sobre la baranda, con caída desigual y la trama siguiendo el pliegue.
export function foldedWeave(f, m, u, y, depth, dark) {
  const [a, b, c, d] = detailRect(dark ? 'blueStripe' : 'redStripe');
  const p = (i, row) => {
    const fold = Math.sin(i * 2.4 + .5);
    const x = u - .48 + .12 * i;
    if (row === 0) return [x, y + .715, depth - .11];
    if (row === 1) return [x, y + 1.031, depth - .11];
    if (row === 2) return [x, y + 1.031, depth + .036];
    return [x, y + .30 + .054 * Math.sin(i * .63), depth + .071 + fold * .044];
  };
  for (let i = 0; i < 8; i++) {
    for (let r = 0; r < 3; r++) {
      const s = b + (d - b) * i / 8, t = b + (d - b) * (i + 1) / 8;
      f.quadUV(m.detail, p(i, r), p(i + 1, r), p(i + 1, r + 1), p(i, r + 1), [a, s, a, t, c, t, c, s]);
    }
    const [x, low, n] = p(i, 3);
    f.quad(m.detail, [x, low, n], [x + .043, low, n], [x + .028, low - .085, n], [x + .008, low - .084, n], 'plasterCream');
  }
}
