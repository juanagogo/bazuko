import { strata, mineralMaps } from './MineralMaps.js';

// Aglomerado, poros y grava triturada. La grava se levanta un poco y, al quedar
// expuesta, se pule. El polvo cambia el color sin grabar cada mota en el relieve.
export function asphaltMaps(size, random) {
  const tone = strata(size, 13, random), dust = strata(size, 57, random);
  const gravel = strata(size, Math.round(size * .41), random);
  const pixels = size * size, color = new Uint8Array(pixels * 4);
  const relief = new Uint8Array(pixels), finish = new Uint8Array(pixels * 2);
  for (let y = 0; y < size; y++) {
    const large = tone(y), small = dust(y), rock = gravel(y);
    for (let x = 0; x < size; x++) {
      const i = y * size + x, grit = random() - .5;
      const aggregate = rock[x] * .62 + grit * .38;
      const exposed = Math.max(0, aggregate - .17), pore = Math.max(0, -aggregate - .14);
      const mineral = 71 + large[x] * 9 + small[x] * 9 + rock[x] * 14 + grit * 23 + exposed * 33 - pore * 19;
      const warm = large[x] * 3 + small[x] * 3 + exposed * 10;
      color[i * 4] = mineral - 4 + warm;
      color[i * 4 + 1] = mineral;
      color[i * 4 + 2] = mineral + 4 - warm;
      color[i * 4 + 3] = 255;
      relief[i] = 128 + aggregate * 32 + small[x] * 7 - pore * 24;
      finish[i * 2] = 126 + large[x] * 125 + small[x] * 87 - aggregate * 30;
      finish[i * 2 + 1] = 211 + large[x] * 19 + small[x] * 24 - aggregate * 38;
    }
  }
  return mineralMaps(size, color, relief, finish);
}
