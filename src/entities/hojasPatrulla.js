// Las dos puertas salen de las mismas superficies de chapa, moldura y vidrio que se dibujan al circular.
// Las vistas comparten los atributos del modelo. Solo sus índices cambian al abrir un lado o ambos.
import * as THREE from 'three';
import { sinGastarAzar } from '../world/bogota/carUso.js';

const cache = new WeakMap();

function separar(geometria, body, burlete) {
  const [x0, x1] = body.spec.gaps.doors[0];
  const campos = Object.entries(geometria.attributes).map(([nombre, attr]) =>
    ({ nombre, n: attr.itemSize, datos: Array.from(attr.array), tipo: attr.array.constructor, normalizado: attr.normalized }));
  const xyz = campos.find(c => c.nombre === 'position').datos;
  const fijos = [], izquierda = [], derecha = [];
  const nuevaEsquina = (a, b, t) => {
    const indice = xyz.length / 3;
    for (const { n, datos } of campos) for (let j = 0; j < n; j++) {
      const va = datos[a * n + j];
      datos.push(va + (datos[b * n + j] - va) * t);
    }
    return indice;
  };
  const abanico = (destino, poligono) => {
    for (let j = 1; j + 1 < poligono.length; j++) destino.push(poligono[0], poligono[j], poligono[j + 1]);
  };
  const distancias = (i, lado) => {
    const x = xyz[3 * i], y = xyz[3 * i + 1], z = xyz[3 * i + 2];
    // El borde B se inclina al subir del cinturón hacia el techo. El estribo y el larguero superior son fijos.
    const altura = THREE.MathUtils.clamp((y - body.belt(x)) / Math.max(.05, body.edge(x) - body.belt(x)), 0, 1);
    const junta = burlete / 4;
    return [x - x0 - junta - (body.pillarSweep?.(x0) ?? 0) * altura, x1 - junta - x,
      y - body.bottom0(x) - .035 - burlete, body.edge(x) - .008 - .625 * burlete - y, lado * z - body.sideZ(x, y) + .045 + burlete];
  };
  const indices = geometria.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    const lado = xyz[3 * tri[0] + 2] + xyz[3 * tri[1] + 2] + xyz[3 * tri[2] + 2] < 0 ? -1 : 1;
    if (tri.every(v => xyz[3 * v] < x0 - .13) || tri.every(v => xyz[3 * v] > x1)
      || tri.every(v => lado * xyz[3 * v + 2] < .52)) { fijos.push(...tri); continue; }
    let dentro = tri.map(v => ({ v, d: distancias(v, lado) }));
    if (dentro[0].d.some((_, j) => dentro.every(p => p.d[j] <= 0))) { fijos.push(...tri); continue; }
    // Una cara del forro puede cruzar toda la jamba. Cortar también UV y normales deja un canto recto al abrirla.
    for (let j = 0; j < 5 && dentro.length; j++) {
      if (dentro.every(p => p.d[j] >= 0)) continue;
      const exterior = [], interior = [];
      for (let h = 0; h < dentro.length; h++) {
        const a = dentro[h], b = dentro[(h + 1) % dentro.length];
        (a.d[j] >= 0 ? interior : exterior).push(a);
        if ((a.d[j] >= 0) === (b.d[j] >= 0)) continue;
        const t = a.d[j] / (a.d[j] - b.d[j]);
        const cruce = { v: nuevaEsquina(a.v, b.v, t), d: a.d.map((da, k) => da + t * (b.d[k] - da)) };
        interior.push(cruce); exterior.push(cruce);
      }
      abanico(fijos, exterior.map(p => p.v));
      dentro = interior;
    }
    abanico(lado < 0 ? izquierda : derecha, dentro.map(p => p.v));
  }
  const atributos = campos.map(({ nombre, n, datos, tipo, normalizado }) =>
    [nombre, new THREE.BufferAttribute(new tipo(datos), n, normalizado)]);
  const vista = indices => {
    const g = new THREE.BufferGeometry();
    for (const [nombre, attr] of atributos) g.setAttribute(nombre, attr);
    g.setIndex(indices);
    g.boundingSphere = geometria.boundingSphere?.clone() ?? null;
    return g;
  };
  const fija = sinGastarAzar(() => [geometria, vista([...fijos, ...derecha]), vista([...fijos, ...izquierda]), vista(fijos)]);
  return { fija, hoja: { [-1]: vista(izquierda), [1]: vista(derecha) } };
}

export function hojasDePatrulla(malla, body, burlete) {
  const original = malla.geometry;
  if (!cache.has(original)) cache.set(original, new Map());
  const acabados = cache.get(original);
  if (!acabados.has(burlete)) acabados.set(burlete, separar(original, body, burlete));
  return { malla, ...acabados.get(burlete) };
}
