import * as THREE from 'three';

// Una fila de ruido periódico a la vez. Al cerrar el plano de 14 m se interpola con
// la primera muestra, también al generar los mapas más pequeños de la pista de frenada.
function strata(size, count, random) {
  const grid = new Float32Array(count * count), row = new Float32Array(count + 1);
  for (let i = 0; i < grid.length; i++) grid[i] = random() - .5;
  const ix = new Uint16Array(size), blend = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const t = (i + .5) * count / size;
    ix[i] = Math.floor(t);
    const f = t - ix[i];
    blend[i] = f * f * (3 - 2 * f);
  }
  const values = new Float32Array(size);
  return y => {
    const a = ix[y] * count, b = (a + count) % grid.length;
    for (let i = 0; i < count; i++) row[i] = grid[a + i] + (grid[b + i] - grid[a + i]) * blend[y];
    row[count] = row[0];
    for (let x = 0; x < size; x++) values[x] = row[ix[x]] + (row[ix[x] + 1] - row[ix[x]]) * blend[x];
    return values;
  };
}

function repeatMap(bytes, size, format) {
  const texture = new THREE.DataTexture(bytes, size, size, format);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Aglomerado, poros y grava triturada. La grava se levanta un poco y, al quedar
// expuesta, se pule. El polvo cambia el color sin grabar cada mota en el relieve.
// RGBA para color, R para altura, RG para absorción y rugosidad, en el mismo texel.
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
  const map = repeatMap(color, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap: repeatMap(relief, size, THREE.RedFormat), roughnessMap: repeatMap(finish, size, THREE.RGFormat) };
}
