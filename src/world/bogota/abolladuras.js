// La colisión sigue usando la caja del chasis. Solo el vehículo que choca deja de
// compartir estas mallas. No se crean materiales, bucles de simulación ni un historial de golpes.
import { MathUtils } from 'three';
import { LAMP } from './carModels.js';
import { withVisualRandom } from './VisualRandom.js';
import { quebrarVidrio } from './vidrioQuebrado.js';

const { smoothstep, clamp } = MathUtils;
const copia = base => withVisualRandom(() => base.clone());
const costuras = new WeakMap();
const faros = new WeakMap();

function pieza(malla, base = malla.geometry) {
  return { malla, base, propia: null };
}

// Una costura de textura o el eje de simetría duplican vértices. Si la normal
// original era la misma, el reflejo también debe continuar después del choque.
// La lista se calcula una vez por modelo. Las aristas vivas conservan sus caras.
function uniones(geo, cantidad) {
  if (costuras.has(geo)) return costuras.get(geo);
  const p = geo.attributes.position.array, n = geo.attributes.normal.array;
  const columnas = new Map(), grupos = [];
  for (let i = 0; i < cantidad * 3; i += 3) {
    let columna = columnas.get(p[i]);
    if (!columna) columnas.set(p[i], columna = []);
    let gemelos;
    for (const grupo of columna) {
      const j = grupo[0];
      if (p[i + 1] === p[j + 1] && p[i + 2] === p[j + 2] &&
          n[i] === n[j] && n[i + 1] === n[j + 1] && n[i + 2] === n[j + 2]) {
        gemelos = grupo;
        break;
      }
    }
    if (!gemelos) columna.push([i]);
    else {
      if (gemelos.length === 1) grupos.push(gemelos);
      gemelos.push(i);
    }
  }
  costuras.set(geo, grupos);
  return grupos;
}

function publicar(geo, original, cantidad) {
  const { position, color, normal } = geo.attributes;
  position.needsUpdate = true;
  if (color) color.needsUpdate = true;
  if (normal) {
    geo.computeVertexNormals();
    const p = original.attributes.position.array, q = position.array, n = original.attributes.normal.array;
    const m = normal.array;
    for (const grupo of uniones(original, cantidad)) {
      let x = 0, y = 0, z = 0;
      for (const i of grupo) { x += m[i]; y += m[i + 1]; z += m[i + 2]; }
      const l = Math.hypot(x, y, z) || 1;
      for (const i of grupo) { m[i] = x / l; m[i + 1] = y / l; m[i + 2] = z / l; }
    }
    // Restaurar el modelo donde no se movió y en las caras que se aplanaron del todo.
    for (let i = 0; i < q.length; i += 3) {
      if (i < cantidad * 3 && (m[i] || m[i + 1] || m[i + 2]) &&
        (q[i] !== p[i] || q[i + 1] !== p[i + 1] || q[i + 2] !== p[i + 2])) continue;
      m[i] = n[i]; m[i + 1] = n[i + 1]; m[i + 2] = n[i + 2];
    }
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

function doblar(parte, spec, golpe, fuerza, limite) {
  const { base, malla } = parte;
  const { position: origen, color: esmalte } = base.attributes;
  const { u, v, a, b, ancho } = golpe;
  const frontal = Math.abs(a), costado = Math.abs(b);
  const energia = fuerza * (.32 + .68 * fuerza);
  const radio = .44 + .45 * fuerza + Math.min(.85, ancho * .55);
  const fondo = .53 + .44 * fuerza + .22 * frontal;
  const alto = spec.r * 2 + .27;
  const cantidad = limite ?? origen.count;
  let marcaMaxima = 0, cambio = false;
  for (let i = 0; i < cantidad; i++) {
    const x = origen.getX(i), y = origen.getY(i), z = origen.getZ(i);
    if (y < .12 || y > alto + .44) continue; // sombra de contacto, techo y accesorios
    const dx = x - u, dz = z - v;
    const lateral = dx * b - dz * a, adentro = dx * a + dz * b;
    if (adentro > fondo || Math.abs(lateral) > radio) continue;
    const borde = 1 - smoothstep(Math.abs(lateral), radio * .12, radio);
    const altura = 1 - smoothstep(y, alto, alto + .44);
    const perfil = 1 - smoothstep(adentro, -.035, fondo);
    // Conservar el hueco de la rueda y los bajos incluso con el morro muy aplastado.
    const eje = Math.min(Math.abs(x - spec.axleF), Math.abs(x - spec.axleR));
    const paso = smoothstep(eje, spec.archR - .01, spec.archR + .37);
    const libre = Math.max(paso, smoothstep(y, spec.r * 1.9, spec.r * 2.65), 1 - smoothstep(Math.abs(z), .32, .67));
    const marca = energia * borde * altura;
    if (!marca) continue;
    const pliegue = adentro + .075 * Math.sin(lateral * 5.1 + .45) + .045 * lateral;
    // El larguero cede hacia dentro, la lámina de encima se levanta entre el
    // parachoques y el vidrio. En una puerta el pliegue corre a media altura.
    const lomo = Math.max(0, 1 - Math.abs(pliegue - .47) / .32);
    const chapa = smoothstep(y, alto - .17, alto + .015);
    const arruga = Math.sin(20 * pliegue + 4 * y) * .029 + Math.sin(lateral * 14 + y * 8) * .018;
    const panel = 1 - .32 * costado * smoothstep(Math.abs(y - .66 - lateral * .16), 0, .23);
    const peso = marca * perfil * (.24 + .76 * libre);
    const hundir = peso * ((.24 + .24 * frontal) * panel + arruga);
    const levantar = marca * frontal * chapa * (.26 * lomo - .052 * perfil + arruga * perfil);
    const bajar = peso * (1 - chapa) * (.055 + .032 * Math.sin(11 * lateral + 2));
    if (!hundir && !levantar && !bajar) continue;
    // Un golpe en una puerta no necesita copiar el vidrio ni los faros intactos.
    const { position, color } = (parte.propia ??= copia(base)).attributes;
    cambio = true;
    const ox = position.getX(i) - x, oy = position.getY(i) - y, oz = position.getZ(i) - z;
    const fx = clamp(ox + a * hundir * (1 - Math.abs(ox) / .56), -.56, .56);
    const fz = clamp(oz + b * hundir * (1 - Math.abs(oz) / .27), -.27, .27);
    const fy = clamp(oy + (levantar - bajar) * (1 - Math.abs(oy) / .3), -.14, .3);
    position.setXYZ(i, x + fx, y + fy, z + fz);
    const magnitud = Math.sqrt(fx * fx + fy * fy + fz * fz);
    // El tablero mide el hundimiento normal a la cara golpeada. La arruga de
    // un capó ya hundido no agrava un toque nuevo en la puerta de al lado.
    if (marca > .001) marcaMaxima = Math.max(marcaMaxima, fx * a + fz * b);
    if (color) {
      const sombra = 1 - smoothstep(magnitud, .02, .53) * .54;
      color.setXYZ(i, esmalte.getX(i) * sombra, esmalte.getY(i) * sombra, esmalte.getZ(i) * sombra);
    }
  }
  if (cambio) {
    malla.geometry = parte.propia;
    publicar(parte.propia, base, cantidad);
  }
  return marcaMaxima;
}

// El faro, su resplandor y su haz se apagan juntos. Los dos segmentos rojos
// de un mismo stop comparten bombillo, el tercer stop central va por separado.
function opticasDe(base) {
  if (faros.has(base)) return faros.get(base);
  const { position, lamp } = base.attributes;
  const grupos = [[], [], [], [], []];
  for (let i = 0; i < lamp.count; i++) {
    const canal = lamp.getX(i), z = position.getZ(i);
    if (canal === LAMP.HEAD) grupos[z < 0 ? 0 : 1].push(i);
    if (canal === LAMP.TAIL) grupos[Math.abs(z) < .2 ? 4 : z < 0 ? 2 : 3].push(i);
    if (canal === LAMP.LEFT || canal === LAMP.RIGHT) {
      // La direccional del frente, la de atrás y el repetidor lateral son parches distintos.
      if (i === 0 || lamp.getX(i - 1) !== canal) grupos.push([]);
      grupos.at(-1).push(i);
    }
  }
  faros.set(base, grupos);
  return grupos;
}

function revisarLuces(opticas, halo) {
  if (!opticas.propia) return;
  const p = opticas.base.attributes.position.array;
  const { position, lamp } = opticas.propia.attributes, q = position.array;
  const grupos = opticasDe(opticas.base);
  for (let k = 0; k < grupos.length; k++) {
    const grupo = grupos[k];
    if (!grupo.length || lamp.getX(grupo[0]) === LAMP.OFF) continue;
    let suma = 0;
    for (const j of grupo) {
      const i = 3 * j;
      suma += Math.hypot(q[i] - p[i], q[i + 1] - p[i + 1], q[i + 2] - p[i + 2]);
    }
    if (suma <= .17 * grupo.length) continue;
    for (const j of grupo) lamp.setX(j, LAMP.OFF);
    lamp.needsUpdate = true;
    if (k >= 4) continue;
    const { position: origen, facing } = halo.base.attributes;
    halo.malla.geometry = halo.propia ??= copia(halo.base);
    const { corner } = halo.propia.attributes;
    for (let j = 0; j < corner.count; j++) {
      const indice = (facing.getX(j) > 0 ? 0 : 2) + (origen.getZ(j) < 0 ? 0 : 1);
      if (k === indice) corner.setXY(j, 0, 0);
    }
    corner.needsUpdate = true;
  }
}

export class Abolladuras {
  constructor(geo, chapa, molduras, baseMolduras, opticas, vidrios, halo) {
    this.spec = geo.spec;
    this.cantidad = geo.trim.attributes.position.count;
    this.vidrios = vidrios;
    this.fisuras = new Map();
    this.danos = { frente: 0, atras: 0, izquierda: 0, derecha: 0, ultimo: null, revision: 0 };
    this.molduras = pieza(molduras, baseMolduras);
    this.chapa = pieza(chapa);
    this.opticas = pieza(opticas);
    this.halo = pieza(halo);
    this.cristal = pieza(vidrios);
  }

  recibir(punto, fuerza) {
    const marca = doblar(this.chapa, this.spec, punto, fuerza);
    doblar(this.opticas, this.spec, punto, fuerza);
    doblar(this.halo, this.spec, punto, fuerza);
    doblar(this.cristal, this.spec, punto, fuerza);
    doblar(this.molduras, this.spec, punto, fuerza, this.cantidad);
    revisarLuces(this.opticas, this.halo);
    const frente = -Math.sign(punto.a);
    if (fuerza >= .74 && Math.abs(punto.a) > .52 && !this.fisuras.has(frente)) {
      const fisura = quebrarVidrio(this.vidrios, frente, punto.v / (this.spec.W / 2), fuerza);
      if (fisura) this.fisuras.set(frente, fisura);
    }
    for (const fisura of this.fisuras.values()) fisura.ajustar();
    if (marca > .001) {
      const zona = Math.abs(punto.a) >= Math.abs(punto.b) ? (punto.a < 0 ? 'frente' : 'atras')
        : (punto.b < 0 ? 'derecha' : 'izquierda');
      this.danos[zona] = Math.max(this.danos[zona], marca);
      this.danos.ultimo = zona;
      this.danos.revision++;
    }
    return this.danos;
  }

  // Las ruedas y las plumillas se anexan al final al estacionar. Trasladar solo
  // el prefijo común mantiene la marca al volver a subir y deja las llantas redondas.
  cambiarMoldura(base) {
    const { malla, propia } = this.molduras;
    const siguiente = this.molduras = pieza(malla, base);
    if (!propia) { malla.geometry = base; return; }
    malla.geometry = siguiente.propia = copia(base);
    for (const nombre of ['position', 'normal', 'color']) {
      const atributo = propia.attributes[nombre];
      siguiente.propia.attributes[nombre].array.set(atributo.array.subarray(0, this.cantidad * atributo.itemSize));
    }
    siguiente.propia.computeBoundingBox();
    siguiente.propia.computeBoundingSphere();
    propia.dispose();
  }

  dispose() {
    for (const fisura of this.fisuras.values()) fisura.dispose();
    for (const { malla, base, propia } of [this.chapa, this.opticas, this.halo, this.cristal, this.molduras]) {
      if (!propia) continue;
      malla.geometry = base;
      propia.dispose();
    }
  }
}
