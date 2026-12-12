// Las dos puertas salen de las mismas superficies de chapa, moldura y vidrio que se dibujan al circular.
// Las vistas comparten los atributos del modelo. Solo sus índices cambian al abrir un lado o ambos.
import * as THREE from 'three';
import { sinGastarAzar } from '../world/bogota/carUso.js';
import { molduraSinPlegar } from '../world/bogota/antenaCarro.js';
import { vincularRecorte } from '../world/bogota/abolladuras.js';
import { agregarMarcos, bajoPuerta } from './marcoPuerta.js';

const cache = new WeakMap();

function separar(geometria, body, burlete, { molde = geometria, admite, espejo = false, cabina } = {}) {
  const [x0, x1] = body.spec.gaps.doors[0];
  const campos = Object.entries(geometria.attributes).map(([nombre, attr]) =>
    ({ nombre, n: attr.itemSize, datos: Array.from(attr.array), tipo: attr.array.constructor, normalizado: attr.normalized }));
  // Cortar por las juntas originales, incluso si la puerta ya está hundida. La interpolación
  // de las esquinas sí se hace sobre la posición abollada, incluido el color de los roces.
  const xyz = molde.attributes.position.array;
  const puntos = campos.find(c => c.nombre === 'position').datos;
  const fijos = [], izquierda = [], derecha = [];
  const cruces = geometria === molde ? null : [];
  const nuevaEsquina = (a, b, t) => {
    const indice = puntos.length / 3;
    cruces?.push(a, b, t);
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
    // La parte baja delantera recorta el paso de rueda en el furgón y en los capós cortos.
    const bajo = admite ? bajoPuerta(body, x) : body.bottom0(x) + .035 + burlete;
    return [x - x0 - junta - (body.pillarSweep?.(x0) ?? 0) * altura, x1 - junta - x,
      y - bajo, body.edge(x) - .008 - .625 * burlete - y, lado * z - body.sideZ(x, y) + .045 + burlete];
  };
  const indices = geometria.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    if (admite && !admite(i)) { fijos.push(...tri); continue; }
    const lado = xyz[3 * tri[0] + 2] + xyz[3 * tri[1] + 2] + xyz[3 * tri[2] + 2] < 0 ? -1 : 1;
    if (espejo) { (lado < 0 ? izquierda : derecha).push(...tri); continue; }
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
  const marco = cabina && agregarMarcos(cabina, campos);
  const atributos = campos.map(({ nombre, n, datos, tipo, normalizado }) =>
    [nombre, new THREE.BufferAttribute(new tipo(datos), n, normalizado)]);
  const vista = indices => {
    const g = new THREE.BufferGeometry();
    for (const [nombre, attr] of atributos) g.setAttribute(nombre, attr);
    g.setIndex(indices);
    // El recorte solo añade vértices al final. El rango de la antena no cambia.
    if (geometria.userData.antena) g.userData.antena = geometria.userData.antena;
    g.boundingSphere = geometria.boundingSphere?.clone() ?? null;
    return g;
  };
  const [izq, der] = marco?.indices ?? [[], []];
  const fija = sinGastarAzar(() => [geometria, vista([...fijos, ...derecha, ...izq]), vista([...fijos, ...izquierda, ...der]), vista(fijos)]);
  if (marco && cruces) ajustarMarco(fija[1], marco.puntos);
  return { fija, hoja: { [-1]: vista(izquierda), [1]: vista(derecha) }, cruces, puntos: marco?.puntos };
}

function ajustarMarco(fija, puntos) {
  const p = fija.attributes.position.array;
  for (let i = 0; i < puntos.length; i += 2) {
    const a = puntos[i], b = puntos[i + 1];
    p[a] = p[b]; p[a + 1] = p[b + 1]; p[a + 2] = p[b + 2];
  }
}

// Al bajar justo después del choque o del pago, el panel sigue moviéndose.
// La hoja y el resto comparten atributos. El prefijo conserva sus índices y
// cada cruce se reconstruye en el mismo orden del corte, sin volver a recortar.
function seguirSuperficie(original, fija, { cruces, puntos }) {
  const campos = [];
  for (const nombre of ['position', 'normal', 'color', 'roce']) {
    const origen = original.attributes[nombre];
    if (origen) campos.push({ origen, destino: fija.attributes[nombre], version: origen.version });
  }
  let completa = original;
  const soltar = vincularRecorte(original, base => {
    if (base) { completa = base; return; }
    for (const campo of campos) {
      const { origen, destino } = campo;
      if (campo.version === origen.version) continue;
      campo.version = origen.version;
      const datos = destino.array, n = origen.itemSize;
      datos.set(origen.array);
      let k = origen.array.length;
      for (let i = 0; i < cruces.length; i += 3) {
        const a = cruces[i] * n, b = cruces[i + 1] * n, t = cruces[i + 2];
        for (let j = 0; j < n; j++) datos[k++] = datos[a + j] + (datos[b + j] - datos[a + j]) * t;
      }
      if (puntos && destino === fija.attributes.position) ajustarMarco(fija, puntos);
      destino.needsUpdate = true;
    }
  });
  return () => { soltar(); return completa; };
}

export function hojasDePatrulla(malla, body, burlete) {
  const original = malla.geometry;
  if (!cache.has(original)) cache.set(original, new Map());
  const acabados = cache.get(original);
  if (!acabados.has(burlete)) acabados.set(burlete, separar(original, body, burlete));
  return { malla, ...acabados.get(burlete) };
}

// En los estacionados las ruedas y las plumillas están al final de la moldura. La base
// compartida se separa una vez por modelo. Un carro golpeado libera su copia al cerrar.
const civiles = new WeakMap();
export function hojasDeCarro(malla, geo, molde, lado, burlete) {
  const original = molduraSinPlegar(malla.geometry);
  let hojas = civiles.get(original);
  const propia = original !== molde;
  if (!hojas) {
    const t = geo.batches.trim;
    const cabina = molde === geo.trim || molde === geo.parkedTrim;
    const admite = cabina
      ? i => i < t.habitaculo[0] || (i >= t.habitaculo[1] && i < t.I.length) || (i >= t.forro[0] && i < t.forro[1])
      : () => true;
    hojas = separar(original, geo.body, burlete, { molde, admite, espejo: molde === geo.mirror, cabina: cabina && geo });
    if (!propia) civiles.set(original, hojas);
  }
  const fija = hojas.fija[lado < 0 ? 1 : 2];
  const soltar = propia && seguirSuperficie(original, fija, hojas);
  malla.geometry = fija;
  return {
    geometria: hojas.hoja[lado],
    restaurar() {
      const completa = propia ? soltar() : original;
      if (molduraSinPlegar(malla.geometry) === fija) malla.geometry = completa;
      if (propia) {
        for (const g of hojas.fija.slice(1)) g.dispose();
        for (const g of Object.values(hojas.hoja)) g.dispose();
      }
    },
  };
}
