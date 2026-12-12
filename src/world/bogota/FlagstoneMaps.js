import { strata, mineralMaps } from './MineralMaps.js';

const clamp01 = value => Math.max(0, Math.min(1, value));

// Medidas sobre una hoja de 1024 texeles que cubre seis metros. Las hiladas
// cierran exactamente en ambos ejes, incluida la losa que envuelve el borde.
function cuts(count, spread, random) {
  const weights = Array.from({ length: count }, () => 1 + (random() * 2 - 1) * spread);
  const unit = 1024 / weights.reduce((total, weight) => total + weight, 0);
  let sum = 0;
  return weights.map((weight, i) => i === count - 1 ? 1024 : (sum += weight * unit));
}

function course(random) {
  const ends = cuts(5 + Math.floor(random() * 3), .22, random);
  return {
    offset: random() * ends[0],
    slabs: ends.map(end => ({
      end, tone: (random() - .5) * 23, tint: (random() - .5) * 12,
      joint: .82 + random() * .87, chip: 2 + random() ** 3 * 11,
      rise: 47 + random() * 23, polish: 163 + random() * 40,
    })),
  };
}

/** Piedra de la plaza de La Candelaria. El mortero y los cantos gastados
 * absorben el agua. Las zonas más lisas y hundidas la retienen sobre la cara. */
export function plazaFlagstoneMaps(size, random) {
  const scale = 1024 / size;
  const heights = cuts(9, .09, random), rows = heights.map(() => course(random));
  const stain = strata(size, 10, random), vein = strata(size, 39, random), grain = strata(size, 142, random);
  const pixels = size * size, color = new Uint8Array(pixels * 4);
  const relief = new Uint8Array(pixels), finish = new Uint8Array(pixels * 2);
  let row = 0;
  for (let y = 0; y < size; y++) {
    const v = (y + .5) * scale;
    if (v >= heights[row]) row++;
    const dy = Math.min(v - (heights[row - 1] ?? 0), heights[row] - v);
    const { offset, slabs } = rows[row];
    const patina = stain(y), mineral = vein(y), chips = grain(y);
    let slab = slabs[0], index = 0, left = 0, right = slab.end;
    for (let x = 0; x < size; x++) {
      const u = (x + .5) * scale + offset;
      if (u >= right) {
        left = right;
        index = (index + 1) % slabs.length;
        slab = slabs[index];
        right = slab.end + (index === 0 ? 1024 : 0);
      }
      const dx = Math.min(u - left, right - u), grit = random() - .5;
      // La junta se ensancha en la veta débil y pierde más piedra en las esquinas.
      const wear = chips[x] * 1.8 + mineral[x] * 1.4 + grit * .85;
      const edge = Math.min(dx, dy, (dx + dy - slab.chip) * .707) - slab.joint - wear;
      const face = clamp01(.5 + edge / (1.32 * scale)), bevel = clamp01(edge / 4);
      const rim = clamp01(1 - edge / (9 + wear * 3 + mineral[x] * 7));
      const pits = Math.max(0, -grit - chips[x] * .52 - .42);
      const stone = slab.tone + patina[x] * 19 + mineral[x] * 15 + chips[x] * 16 + grit * 21 - pits * 84;
      const value = 107 + (48 + stone - rim * 9) * face + wear * 5;
      const warmth = slab.tint * face + patina[x] * 6;
      const i = y * size + x;
      color[4 * i] = value + 8 + warmth;
      color[4 * i + 1] = value;
      color[4 * i + 2] = value - 17 - warmth;
      color[4 * i + 3] = 255;
      const low = patina[x] * .66 + mineral[x] * .34;
      relief[i] = 96 + bevel * (slab.rise - low * 23) + chips[x] * 12 + grit * 8 - pits * 39;
      const absorption = Math.max(0, 85 + low * 147 + chips[x] * 26);
      finish[2 * i] = absorption + (242 - absorption) * rim;
      const roughness = slab.polish - low * 48 + chips[x] * 18 + pits * 40;
      finish[2 * i + 1] = roughness + (240 - roughness) * (1 - bevel);
    }
  }
  return mineralMaps(size, color, relief, finish);
}
