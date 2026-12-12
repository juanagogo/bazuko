import * as THREE from 'three';

// Una fila de ruido periódico a la vez. Al cerrar cada plano se interpola con la primera muestra.
export function strata(size, count, random) {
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

// RGBA para color, R para altura y RG para absorción y rugosidad, en el mismo texel.
export function mineralMaps(size, color, relief, finish) {
  const map = repeatMap(color, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap: repeatMap(relief, size, THREE.RedFormat), roughnessMap: repeatMap(finish, size, THREE.RGFormat) };
}
