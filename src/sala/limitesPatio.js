import { Vector3 } from 'three';
import { CollisionSystem } from '../systems/CollisionSystem.js';

// El borde visible corresponde a la cara interior de cada pared.
export function limitesPatio({ minX, maxX, minZ, maxZ }, altura, espesor = .5) {
  const muros = new CollisionSystem();
  for (const lado of [-1, 1]) {
    const x = (lado < 0 ? minX : maxX) + lado * espesor / 2;
    const z = (lado < 0 ? minZ : maxZ) + lado * espesor / 2;
    muros.add({ position: new Vector3(x, 0, (minZ + maxZ) / 2) }, new Vector3(espesor, altura, maxZ - minZ));
    muros.add({ position: new Vector3((minX + maxX) / 2, 0, z) }, new Vector3(maxX - minX + 2 * espesor, altura, espesor));
  }
  return muros;
}
