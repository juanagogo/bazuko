import { readFile } from 'node:fs/promises';
import { DoubleSide, MeshBasicMaterial } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Se carga la geometría de la partida con el lector real, sin descodificar imágenes en Node.
export async function modeloDelCambuche() {
  const bytes = await readFile(new URL('../../public/models/cambuche.opt.glb', import.meta.url));
  const loader = new GLTFLoader().register(() => ({
    name: 'materialPlano',
    loadMaterial: async () => new MeshBasicMaterial({ side: DoubleSide })
  }));
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}
