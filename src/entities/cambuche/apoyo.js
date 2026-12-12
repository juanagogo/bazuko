import { Matrix4, Vector3 } from 'three';

// Perfil local en metros. La rejilla cubre la base de cartón y el interior,
// con margen para apoyar el talón fuera de la pieza.
const CELDA = .04, MITAD = 54, LADO = MITAD * 2 + 1;
const perfiles = new WeakMap();

function proyectar(piso, a, b, c) {
  if (Math.min(a.y, b.y, c.y) > .5 || Math.max(a.y, b.y, c.y) <= 0) return;
  const bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
  const area = bx * cz - bz * cx;
  if (Math.abs(area) < 1e-9) return;
  // No usar los costados de la estiba ni los paños verticales del escaneo.
  const by = b.y - a.y, cy = c.y - a.y;
  if ((by * cz - cy * bz) ** 2 + (by * cx - cy * bx) ** 2 > 2 * area * area) return;
  const x0 = Math.max(-MITAD, Math.ceil(Math.min(a.x, b.x, c.x) / CELDA));
  const x1 = Math.min(MITAD, Math.floor(Math.max(a.x, b.x, c.x) / CELDA));
  const z0 = Math.max(-MITAD, Math.ceil(Math.min(a.z, b.z, c.z) / CELDA));
  const z1 = Math.min(MITAD, Math.floor(Math.max(a.z, b.z, c.z) / CELDA));
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const dx = x * CELDA - a.x, dz = z * CELDA - a.z;
    const u = (dx * cz - dz * cx) / area, v = (bx * dz - bz * dx) / area;
    if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
    const y = a.y + u * by + v * cy, i = (z + MITAD) * LADO + x + MITAD;
    if (y <= .5 && y > piso[i]) piso[i] = y;
  }
}

// La pelvis reparte el apoyo a lo largo de 32 cm. Las botas siguen
// consultando el perfil sin suavizar en cada extremo de la zancada.
function repartir(origen, destino, paso) {
  for (let z = 4; z < LADO - 4; z++) for (let x = 4; x < LADO - 4; x++) {
    const i = z * LADO + x;
    let y = origen[i] * 5;
    for (let d = 1; d <= 4; d++) y += (origen[i - d * paso] + origen[i + d * paso]) * (5 - d);
    destino[i] = y / 25;
  }
}

function altura(mapa, x, z) {
  const u = x / CELDA + MITAD, v = z / CELDA + MITAD;
  if (u < 0 || u >= LADO - 1 || v < 0 || v >= LADO - 1) return 0;
  const i = Math.floor(u), j = Math.floor(v), k = j * LADO + i;
  const a = mapa[k] + (mapa[k + 1] - mapa[k]) * (u - i);
  const b = mapa[k + LADO] + (mapa[k + LADO + 1] - mapa[k + LADO]) * (u - i);
  return a + (b - a) * (v - j);
}

function crearPerfil(casa, base, cama, encima) {
  const pies = new Float32Array(LADO * LADO), cuerpo = new Float32Array(pies.length);
  const aux = new Float32Array(pies.length);
  casa.group.updateWorldMatrix(true, false);
  const local = casa.group.matrixWorld.clone().invert(), matriz = new Matrix4();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  function leer(obj, destino, forro = false) {
    if (!obj.isMesh) return;
    const { index, attributes, userData } = obj.geometry;
    const marca = forro ? userData.apoyoCambuche : true;
    if (!marca) return;
    const rangos = marca === true ? [[0, index?.count ?? attributes.position.count]] : marca;
    obj.updateWorldMatrix(true, false);
    matriz.multiplyMatrices(local, obj.matrixWorld);
    const punto = (p, i) => p.fromBufferAttribute(attributes.position, index ? index.getX(i) : i).applyMatrix4(matriz);
    for (const [inicio, fin] of rangos) for (let i = inicio; i < fin; i += 3) {
      proyectar(destino, punto(a, i), punto(b, i + 1), punto(c, i + 2));
    }
  }
  base.traverseVisible(obj => leer(obj, pies));
  cama?.traverseVisible(obj => leer(obj, pies));
  if (encima) {
    // El forro sustituye las arrugas del colchón escaneado. Una repisa o
    // una tela colgante de la misma malla quedan fuera de los rangos.
    encima.traverseVisible(obj => leer(obj, aux, true));
    for (let i = 0; i < pies.length; i++) if (aux[i]) pies[i] = aux[i];
    aux.fill(0);
  }
  repartir(pies, aux, 1);
  repartir(aux, cuerpo, LADO);
  const perfil = { base, cama, piezas: encima?.children.length, cuerpo, suelo: 0, cos: 1, sen: 0 };
  perfil.pisar = (x, z) => {
    const dx = x - casa.position.x, dz = z - casa.position.z;
    const y = altura(pies, dx * perfil.cos - dz * perfil.sen, dx * perfil.sen + dz * perfil.cos);
    return y > 0 ? Math.max(perfil.suelo, casa.position.y + y) : perfil.suelo;
  };
  return perfil;
}

/** Solo para el jugador a pie. Se conservan la capa y los límites que
 * resolvió el distrito. La función de cada bota da la cota mundial. */
export function apoyoCambuche(casa, x, z, superficie) {
  if (!casa?.position || casa._disposed || (superficie?.layer && superficie.layer !== 'ground')) return superficie;
  const dx = x - casa.position.x, dz = z - casa.position.z;
  if (dx * dx + dz * dz > 3 ** 2) return superficie;
  const completo = casa.model?.visible;
  const base = completo ? casa.model : casa.pieces?.base;
  if (!base?.visible) return superficie;
  const cama = !completo && casa.pieces.cama.visible ? casa.pieces.cama : null;
  const encima = completo ? casa.encima : null;
  let perfil = perfiles.get(casa);
  if (perfil?.base !== base || perfil.cama !== cama || perfil.piezas !== encima?.children.length) {
    perfil = crearPerfil(casa, base, cama, encima);
    perfiles.set(casa, perfil);
  }
  const cos = perfil.cos = Math.cos(casa.group.rotation.y), sen = perfil.sen = Math.sin(casa.group.rotation.y);
  const u = dx * cos - dz * sen, v = dx * sen + dz * cos;
  if (Math.abs(u) > 2.35 || Math.abs(v) > 2) return superficie;
  const terreno = typeof superficie === 'number' ? { height: superficie, layer: 'ground' } : superficie;
  perfil.suelo = terreno.height;
  const y = altura(perfil.cuerpo, u, v);
  const height = y > 0 ? Math.max(terreno.height, casa.position.y + y) : terreno.height;
  return { ...terreno, height, apoyoCambuche: perfil.pisar };
}
