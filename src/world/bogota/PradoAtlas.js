import * as THREE from 'three';
import { rng } from './textures.js';

// Ocho recortes de unos 40 × 18 cm y cuatro de las jardineras del andén.
// Las celdas comparten el mismo verde de fondo en los mipmaps.
export function pradoAtlas() {
  const w = 128, h = 64, width = 4 * w, height = 3 * h;
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 75; pixels[i + 1] = 95; pixels[i + 2] = 48;
  }
  const greens = [[81, 123, 63], [102, 129, 59], [74, 105, 54], [115, 140, 76], [66, 110, 72]];
  const straw = [168, 148, 89], stem = [100, 121, 53];
  for (let cell = 0; cell < 12; cell++) {
    const r = rng(1986 + cell), ox = (cell % 4) * w, oy = (cell >> 2) * h;
    const put = (x, y, c, light, alpha) => {
      // El margen vacío evita que entren los tallos de la siguiente fila al alejarse.
      if (x < 5 || x >= w - 5 || y < 3 || y >= h - 4 || alpha <= 0) return;
      const i = ((y + oy) * width + x + ox) * 4;
      if (alpha < .6 && pixels[i + 3] > 140) return;
      pixels[i] = Math.min(255, c[0] * light);
      pixels[i + 1] = Math.min(255, c[1] * light);
      pixels[i + 2] = Math.min(255, c[2] * light);
      pixels[i + 3] = 255 * Math.min(1, alpha);
    };
    const blade = (base, tip, top, bend, thick, c) => {
      for (let y = 0; y < top; y++) {
        const t = y / top, cx = base + (tip - base) * t + bend * t * (1 - t);
        const half = thick * (1 - t * t);
        for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
          const light = (.41 + .58 * t) * (x > cx ? 1 : .85);
          put(x, y, c, light, half + .5 - Math.abs(x - cx));
        }
      }
    };
    const disc = (cx, cy, radius, c) => {
      for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
        for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
          put(x, y, c, y > cy ? 1 : .82, radius + .5 - Math.hypot(x - cx, y - cy));
        }
      }
    };
    if (cell >= 8) {
      // Geranios, salvias y follaje de las jardineras. Los brotes de cada tallo
      // van por parejas y las hojas llevan una nervadura más clara.
      const red = [[198, 53, 47], [234, 87, 82], [176, 32, 46]];
      const pink = [[194, 68, 99], [244, 158, 158], [231, 112, 123]];
      const violet = [[140, 109, 177], [184, 142, 200], [117, 89, 168]];
      const foliage = [[74, 111, 61], [108, 137, 62], [60, 95, 61], [92, 134, 78]];
      for (let k = 0; k < 9; k++) {
        const x0 = 51 + r() * 26, top = 24 + r() * 31;
        const x = 19 + k * 11 + (r() - .5) * 9;
        blade(x0, x, top, 0, 1.4, stem);
        for (let j = 0; j < 6; j++) {
          const hand = j % 2 ? 1 : -1, t = .1 + .13 * j;
          const bx = x0 + (x - x0) * t, by = top * t;
          const length = 8 + 15 * r(), tint = foliage[Math.floor(r() * foliage.length)];
          for (let i = 0; i <= length; i++) {
            const u = i / length, rise = 6 * u - 3 * u ** 3, wide = Math.sin(u * Math.PI) * 4.5;
            for (let v = -4; v <= 4; v++) {
              put(Math.round(bx + i * hand), Math.round(by + rise) + v, tint, (.68 + t * .46) * (v === 0 ? 1.2 : v < 0 ? .82 : 1), wide - Math.abs(v) + .5);
            }
          }
        }
        if (cell === 8 || k % 2 === 0) continue;
        const palette = cell === 9 ? red : cell === 10 ? pink : violet;
        for (let n = 0; n < 14; n++) {
          const u = n / 14, a = n * 2.39996, spike = cell === 11;
          disc(x + Math.cos(a) * (spike ? 7 - u * 5 : u * 10),
            top + (spike ? 5 - u * 14 : Math.sin(a) * u * 5), spike ? 2.2 : 2.9, palette[n % 3]);
        }
      }
      continue;
    }

    // Kikuyo, con algunos tallos pajizos y briznas que se acuestan hacia los lados.
    for (let k = 0; k < 9; k++) {
      const base = 16 + r() * 96, height = (22 + r() * 34) * (cell === 3 ? .65 : 1);
      for (let b = 0; b < 8; b++) {
        const lean = (r() - .5) * 34 + (base - 64) * .12;
        const dry = r() < (cell === 4 ? .27 : .035);
        blade(base + (r() - .5) * 14, base + lean, height * (.55 + r() * .5),
          -lean * (.6 + r() * .65), .87 + r() * 1.08, dry ? straw : greens[Math.floor(r() * greens.length)]);
      }
    }
    // Trébol rastrero y, solo en las dos últimas celdas, flores de centro amarillo.
    if (cell >= 5) {
      for (let k = 0; k < 7; k++) {
        const x = 14 + r() * 100, y = 10 + r() * 19;
        blade(x - 6, x, y, -4, .95, stem);
        for (let l = 0; l < 3; l++) {
          const a = l * 2.094 + .55;
          disc(x + Math.cos(a) * 4, y + Math.sin(a) * 3, 3 + r(), greens[(k + l) % 3]);
        }
      }
    }
    if (cell >= 6) {
      for (let n = 0; n < 3; n++) {
        const x = 24 + n * 38 + (r() - .5) * 15, y = 33 + r() * 20;
        blade(x + (r() - .5) * 22, x, y, -5, 1.4, stem);
        for (let i = 0; i < 7; i++) {
          const a = i * Math.PI * 2 / 7;
          disc(x + Math.cos(a) * 4.1, y + Math.sin(a) * 3, 2.2, cell === 6 ? [249, 238, 205] : [245, 190, 56]);
        }
        disc(x, y, 2.4, [209, 128, 32]);
      }
    }
  }
  const atlas = new THREE.DataTexture(pixels, width, height);
  atlas.name = 'Prado · kikuyo, trébol y flores';
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.needsUpdate = true;
  return atlas;
}
