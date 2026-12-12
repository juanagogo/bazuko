import { Matrix4, Vector3 } from 'three';
import { TABLA } from './patio.js';

// Las gotas chocan con la cara superior. Desde abajo interesa la primera
// lámina sobre la persona, incluso en las arrugas de la lona del modelo.
const CELDA = .04, MITAD = 60, LADO = 2 * MITAD;
const RADIO = .24, MARGEN = .09, MINIMO = 1.20;

function proyectar(piso, a, b, c) {
  if (Math.max(a.y, b.y, c.y) < 1.1) return;
  const bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
  const area = bx * cz - bz * cx;
  if (Math.abs(area) < 1e-8) return;
  const x0 = Math.ceil(Math.min(a.x, b.x, c.x) / CELDA);
  const x1 = Math.floor(Math.max(a.x, b.x, c.x) / CELDA);
  const z0 = Math.ceil(Math.min(a.z, b.z, c.z) / CELDA);
  const z1 = Math.floor(Math.max(a.z, b.z, c.z) / CELDA);
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const dx = x * CELDA - a.x, dz = z * CELDA - a.z;
    const u = (dx * cz - dz * cx) / area, v = (bx * dz - bz * dx) / area;
    if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
    const altura = a.y + u * (b.y - a.y) + v * (c.y - a.y);
    const i = (z + MITAD) * LADO + x + MITAD;
    if (altura >= 1.1 && altura < piso[i]) piso[i] = altura;
  }
}

/** Perfil local del techo que está puesto. Se genera una vez cerca del cambuche.
 * Tanto la escala de las piezas como la del escaneo están en sus matrices. */
export function crearGalibo(grupo, techo, encima) {
  const alturas = new Float32Array(LADO * LADO).fill(Infinity);
  grupo.updateWorldMatrix(true, false);
  const local = grupo.matrixWorld.clone().invert(), transform = new Matrix4();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const leer = (obj, accesorio) => {
    if (!obj.isMesh) return;
    const { index, attributes, userData } = obj.geometry;
    // De lo que se añade al escaneo solo interesan la chapa y el alero.
    // La cobija que se corre en la puerta queda libre para pasar.
    const rangos = accesorio ? userData.rainRanges : [[0, index?.count ?? attributes.position.count]];
    if (!rangos) return;
    obj.updateWorldMatrix(true, false);
    transform.multiplyMatrices(local, obj.matrixWorld);
    const punto = (p, i) => p.fromBufferAttribute(attributes.position, index ? index.getX(i) : i).applyMatrix4(transform);
    for (const [inicio, fin] of rangos) for (let i = inicio; i < fin; i += 3) {
      punto(a, i); punto(b, i + 1); punto(c, i + 2);
      // En el provisional importan también los tres travesaños de madera.
      // Las estacas y los tensores llegan hasta el suelo.
      if (!encima && Math.min(a.y, b.y, c.y) < 1.1) continue;
      proyectar(alturas, a, b, c);
    }
  };
  techo.traverse(obj => leer(obj, false));
  encima?.traverse(obj => leer(obj, true));
  return alturas;
}

/** Las coordenadas son locales, en metros desde el suelo del cambuche.
 * La coronilla se adelanta al encorvarse. El margen vertical deja sitio
 * para gorra, travesaños y la oscilación de la marcha. */
export function espacioBajoTecho(alturas, x, y, z, terminado) {
  const x0 = Math.max(-MITAD, Math.ceil((x - RADIO) / CELDA));
  const x1 = Math.min(MITAD - 1, Math.floor((x + RADIO) / CELDA));
  const z0 = Math.max(-MITAD, Math.ceil((z - RADIO) / CELDA));
  const z1 = Math.min(MITAD - 1, Math.floor((z + RADIO) / CELDA));
  let altura = Infinity;
  for (let j = z0; j <= z1; j++) {
    const dz = j * CELDA - z, base = (j + MITAD) * LADO + MITAD;
    for (let i = x0; i <= x1; i++) {
      const dx = i * CELDA - x;
      if (dx * dx + dz * dz <= RADIO * RADIO && alturas[base + i] < altura) altura = alturas[base + i];
    }
  }
  if (altura === Infinity || altura <= y) return Infinity;
  if (terminado) {
    // La tabla del nombre cuelga del alero izquierdo, fuera de la puerta.
    const dx = Math.max(0, Math.abs(x - TABLA.en[0]) - TABLA.ancho * .5), dz = z - TABLA.en[2];
    if (dx * dx + dz * dz < RADIO * RADIO) altura = Math.min(altura, TABLA.en[1] - TABLA.alto * .5);
  }
  return Math.max(MINIMO, altura - y - MARGEN);
}
