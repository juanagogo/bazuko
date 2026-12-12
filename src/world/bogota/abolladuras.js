// La colisión sigue usando la caja del chasis. Solo el vehículo que choca deja de
// compartir estas mallas. El rebote usa el reloj del carro y se descarta al asentarse.
import { MathUtils } from 'three';
import { LAMP } from './carModels.js';
import { withVisualRandom } from './VisualRandom.js';
import { quebrarVidrio } from './vidrioQuebrado.js';
import { rocesDe } from './rocesCarro.js';
import { turnWheel } from './cabinaCarro.js';

const { smoothstep, clamp, lerp } = MathUtils;
const copia = base => withVisualRandom(() => base.clone());
const costuras = new WeakMap();
const faros = new WeakMap();
const pigmentos = new WeakMap();
const recortes = new WeakMap();
const TIEMPO_ARREGLO = .42;

// Una puerta abierta reparte la superficie del carro entre dos vistas.
// Mantenerlas al día hasta volver a montar la pieza entera al cerrar.
export function vincularRecorte(original, actualizar) {
  recortes.set(original, actualizar);
  return () => recortes.delete(original);
}

function pieza(malla, base = malla.geometry) {
  return { malla, base, propia: null };
}

// Un giro pendiente solo sube el tramo del aro. Un choque o un pulso de las molduras lo amplía
// a todo el atributo para que el orden de los dos movimientos dentro del cuadro sea indiferente.
function tramoCompleto(atributo) {
  if (atributo.updateRanges[0]?.count === atributo.array.length) return;
  atributo.clearUpdateRanges();
  atributo.addUpdateRange(0, atributo.array.length);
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

// El rebote puede llevar una esquina de la placa fuera de la caja de reposo.
// Cubrir el recorrido una sola vez, también al separar las ruedas en pleno pulso.
function limites(geo, pulso) {
  geo.computeBoundingBox();
  if (!pulso) { geo.computeBoundingSphere(); return; }
  const { min, max } = geo.boundingBox;
  for (let i = 0; i < pulso.length; i += 7) {
    const x = pulso[i + 1], y = pulso[i + 2], z = pulso[i + 3];
    const a = pulso[i + 4], b = pulso[i + 5], c = pulso[i + 6];
    min.x = Math.min(min.x, x - a, x + .1 * a); max.x = Math.max(max.x, x - a, x + .1 * a);
    min.y = Math.min(min.y, y - b, y + .2 * b); max.y = Math.max(max.y, y - b, y + .2 * b);
    min.z = Math.min(min.z, z - c, z + .16 * c); max.z = Math.max(max.z, z - c, z + .16 * c);
  }
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  geo.boundingBox.getBoundingSphere(geo.boundingSphere);
}

function publicar(geo, original, cantidad, pulso) {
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
  limites(geo, pulso);
}

// Igual que las posiciones, las dos muestras del acabado usan siete valores
// por vértice tocado. Se descartan al llegar al pliegue, antes del rebote.
function muestra(parte, i, origen = parte.propia) {
  const { normal, color, roce } = origen.attributes;
  if (!normal || !color) return;
  (parte.acabado ??= []).push(normal.getX(i), normal.getY(i), normal.getZ(i),
    color.getX(i), color.getY(i), color.getZ(i), roce?.getW(i) ?? 0);
}

function plegarAcabado(parte, pendiente) {
  const { acabado: tonos, pulso } = parte;
  const { normal, color, roce } = parte.propia.attributes;
  for (let j = 0; j < pulso.length; j += 7) {
    const i = pulso[j] / 3, k = j + pulso.length;
    const x = lerp(tonos[k], tonos[j], pendiente), y = lerp(tonos[k + 1], tonos[j + 1], pendiente);
    const z = lerp(tonos[k + 2], tonos[j + 2], pendiente);
    const l = x * x + y * y + z * z;
    if (l < 1e-8) normal.setXYZ(i, tonos[k], tonos[k + 1], tonos[k + 2]);
    else {
      const escala = pendiente > 0 && pendiente < 1 ? 1 / Math.sqrt(l) : 1;
      normal.setXYZ(i, x * escala, y * escala, z * escala);
    }
    color.setXYZ(i, lerp(tonos[k + 3], tonos[j + 3], pendiente), lerp(tonos[k + 4], tonos[j + 4], pendiente),
      lerp(tonos[k + 5], tonos[j + 5], pendiente));
    if (roce) roce.setW(i, lerp(tonos[k + 6], tonos[j + 6], pendiente));
  }
  normal.needsUpdate = color.needsUpdate = true;
  if (roce) roce.needsUpdate = true;
  if (parte.aro) tramoCompleto(normal);
  if (!pendiente) parte.acabado = null;
}

// El taller parte de la suma de todos los golpes, con el mismo trazado de
// vértices que la compresión. El destino es la pieza de fábrica. El volante
// y el velocímetro siguen en manos del conductor durante todo el recorrido.
function desdoblar(parte, cantidad) {
  const { propia, base, aro } = parte;
  if (!propia) return;
  const { position, roce, lamp, corner } = propia.attributes;
  const origen = base.attributes.position.array, actual = position.array;
  // El faro y su haz vuelven a funcionar juntos en el instante del pago.
  if (lamp) { lamp.array.set(base.attributes.lamp.array); lamp.needsUpdate = true; }
  if (corner) { corner.array.set(base.attributes.corner.array); corner.needsUpdate = true; }
  const datos = [];
  const fin = cantidad ?? position.count;
  for (let i = 0; i < fin; i++) {
    if (aro && i >= aro.start && i < aro.end + 4) continue;
    const j = i * 3, dx = origen[j] - actual[j], dy = origen[j + 1] - actual[j + 1], dz = origen[j + 2] - actual[j + 2];
    if (!dx && !dy && !dz && !roce?.getW(i)) continue;
    datos.push(j, origen[j], origen[j + 1], origen[j + 2], dx, dy, dz);
    muestra(parte, i);
  }
  if (!datos.length) return;
  parte.pulso = new Float32Array(datos);
  if (parte.acabado) {
    for (let j = 0; j < datos.length; j += 7) muestra(parte, datos[j] / 3, base);
    parte.acabado = new Float32Array(parte.acabado);
  }
  limites(propia, parte.pulso);
}

// El contacto cubre todo el tramo que tocó la pared. Si fue un poste,
// empieza a ceder desde el centro y se agota antes del otro faro.
function doblar(parte, carroceria, golpe, fuerza, limite, pintura, cabina) {
  const { spec } = carroceria, { base, malla } = parte;
  const { position: origen, color: esmalte } = base.attributes;
  const { u, v, a, b, ancho = 0 } = golpe;
  const frontal = Math.abs(a), costado = Math.abs(b);
  const energia = fuerza * (.32 + .68 * fuerza);
  const tramo = Math.max(0, ancho / 2), radio = tramo + .35 + .36 * fuerza;
  const fondo = .5 + .4 * fuerza + .26 * frontal;
  // Solo se arquea una tapa horizontal entre la junta y el vidrio. Una
  // buseta de frente plano y un portón vertical ceden por debajo del marco.
  const largo = a < 0 && spec.gaps?.hood ? spec.L / 2 - spec.windshield[1]
    : a > 0 && spec.gaps?.trunk ? spec.L / 2 + spec.backlight[0] : 0;
  const cresta = Math.min(.59, largo * (.37 + .10 * fuerza));
  const alzada = Math.min(.25, largo * .23);
  const porton = carroceria.belt(-Math.sign(a) * spec.L / 2);
  const cantidad = limite ?? origen.count;
  const { aro, pasos, pedalera, pisoPedalera, forro } = parte;
  // En la buseta el piso viaja en el lote de las ópticas por su luz interior.
  const iluminacion = spec.id === 'buseta' && base.attributes.lamp;
  const centroLibre = spec.W / 2 - spec.wheel.width;
  // La pestaña de chapa bajo la defensa une el guardabarros al piso.
  // Su arista interior necesita la misma holgura que la cara que se ve.
  const topeEje = eje => Math.min(centroLibre, carroceria.hw(eje) - spec.wheel.width - .085);
  const delante = topeEje(spec.axleF), detras = topeEje(spec.axleR);
  let marcaMaxima = 0, cambio = false;
  parte.recorrido = 0;
  for (let i = 0; i < cantidad; i++) {
    if (pasos && i >= pasos.start && i < pasos.end) continue;
    // En los frontales cortos el apoyo de los pies se mantiene en el
    // bastidor. Los bordes junto a la chapa sí se pliegan con el costado.
    const panel = pedalera && i >= pedalera.start && i < pedalera.end;
    if (panel && Math.abs(origen.getZ(i)) <= pedalera.inner + 1e-6) continue;
    if (pisoPedalera && i >= pisoPedalera.start && i < pisoPedalera.end && Math.abs(origen.getZ(i)) <= pisoPedalera.inner + 1e-6) continue;
    if (aro && i >= aro.start && i < aro.end + 4) continue;
    if (iluminacion && iluminacion.getX(i) === LAMP.SIGN) continue;
    const x = origen.getX(i), y = origen.getY(i), z = origen.getZ(i);
    if (y < .12 || y > spec.r * 2 + .69) continue;
    const portonInterior = forro && i >= forro.start && i < forro.end;
    const tapaInterior = a > .5 && portonInterior;
    // En la esquina posterior se encuentran dos forros. Sus cantos se
    // recogen juntos, por detrás del stop y del labio del guardabarros.
    const esquinaInterior = !tapaInterior && costado > .5 && forro && (portonInterior ||
      (i >= forro.sideStart && i < forro.sideEnd && x === origen.getX(forro.start)));
    const dx = x - u, dz = z - v;
    const lateral = dx * b - dz * a, adentro = dx * a + dz * b;
    if (adentro >= fondo || (!tapaInterior && Math.abs(lateral) >= radio + .2)) continue;
    const perfil = 1 - smoothstep(adentro, -.035, fondo);
    const desdeBorde = spec.L / 2 + Math.sign(a) * x;
    const tapa = largo ? frontal * (1 - smoothstep(desdeBorde, largo * .59, largo * .9)) : 0;
    const cintura = Math.min(carroceria.belt(x), spec.r * 2 + .58);
    let altura = 1 - (1 - tapa) * smoothstep(y, cintura - .2, cintura + .01);
    // La placa y su soporte plano reparten la presión entre los dos
    // anclajes. La defensa no puede asomar entre los tornillos.
    const soporte = frontal > .9 && desdeBorde < .22 && Math.abs(z) < .37
      ? (1 - smoothstep(Math.abs(z), .20, .37)) * (1 - smoothstep(desdeBorde, .1, .22)) : 0;
    let borde = 1 - smoothstep(Math.abs(lateral), tramo, radio);
    if (tapaInterior) {
      // El forro plano recibe también el empuje del centro del portón. Si se
      // frena en los dos arcos, queda atravesando la defensa tras un alcance.
      borde = Math.max(borde, 1 - smoothstep(Math.abs(lateral + z * a), tramo, radio));
      altura = Math.max(.34, altura);
    }
    if (soporte) {
      const centroPlaca = lateral + z * a;
      const izq = 1 - smoothstep(Math.abs(centroPlaca + .2 * a), tramo, radio);
      const der = 1 - smoothstep(Math.abs(centroPlaca - .2 * a), tramo, radio);
      borde = lerp(borde, lerp(izq, der, clamp(.5 + z / .4, 0, 1)), soporte);
    }
    // Las costuras del alojamiento de la placa y el portón que la sostiene
    // comparten una misma inclinación hasta doblar hacia los guardabarros.
    if (!largo && !tapaInterior) {
      const paño = a > 0 && spec.gaps?.hatch
        ? frontal * (1 - smoothstep(desdeBorde, .14, .43)) * (1 - smoothstep(Math.abs(z), .35, spec.W * .52)) : 0;
      altura = lerp(altura, clamp((porton - y) / Math.max(.5, porton - .36), 0, 1), Math.max(paño, soporte));
    }
    if (esquinaInterior) altura = Math.max(.5, altura);
    const marca = energia * borde * altura;
    if (!marca) continue;

    // El límite de la lámina depende de la distancia al neumático. También
    // restringe golpes sucesivos para que no acaben tapando el arco.
    const df = Math.abs(x - spec.axleF), dr = Math.abs(x - spec.axleR);
    const eje = Math.min(df, dr);
    // Bajo el eje la cuerda de la pestaña es recta. Reservar dos centímetros
    // más para su punto medio y para el rebote de la carrocería sobre la rueda.
    const margen = .02 + .024 * (1 - smoothstep(y - spec.r, .20, .32));
    const hueco = Math.hypot(eje, Math.max(0, y - spec.r)) - spec.r - margen;
    const porEje = df < dr ? delante : detras;
    const cerca = 1 - smoothstep(hueco, .22, .44);
    const centro = 1 - smoothstep(Math.abs(z), lerp(centroLibre - .2, porEje - .13, cerca), lerp(centroLibre, porEje, cerca));
    const libre = tapaInterior ? 1 : Math.max(centro, clamp(hueco / .56, 0, 1));
    const paso = esquinaInterior ? 1 : Math.max(centro, clamp(hueco / .29, 0, 1));
    const chapa = smoothstep(y, cintura - .2, cintura - .025);
    // En un furgón el espacio hasta el parabrisas es mucho más corto que
    // en un sedán. La defensa puede hundirse más que el borde del capó.
    const flexion = a > 0 ? .76 + .18 * soporte : .76;
    const tope = largo ? clamp((largo - desdeBorde) * flexion / .56, 0, 1) : 1;
    const avance = Math.min(libre, 1 - chapa * (1 - tope));
    const arruga = (1 - soporte) * (Math.sin(20 * adentro + 5 * y + 2 * lateral) * .018 + Math.sin(lateral * 14 + y * 8) * .012);
    const altoGolpe = .31 + spec.r + lateral * .16;
    const surco = 1 - smoothstep(Math.abs(y - altoGolpe), 0, .26);
    const peso = marca * perfil;
    const hundir = peso * (esquinaInterior ? .25 : .23 + .25 * frontal - costado * .073 * (1 - surco) + arruga);
    let levantar = 0;
    if (tapa && chapa) {
      // Dos nervios oblicuos se encuentran sobre el larguero. El lomo
      // pierde altura hacia las aletas, donde la chapa sigue sujeta.
      const t = desdeBorde / cresta;
      const pico = .95 + .45 * lateral - .11 * Math.sin(lateral * 6 - .45);
      const lomo = 1 - smoothstep(Math.abs(t - pico), 0, .68);
      const secundario = 1 - smoothstep(Math.abs(t - .64 + .57 * lateral), 0, .38);
      const ala = 1 - .69 * smoothstep(Math.abs(z), spec.W * .13, spec.W * .48);
      const relieve = alzada * ala * ((.68 + .16 * Math.sin(4 * lateral)) * lomo + .26 * secundario - .13 * perfil);
      levantar = marca * tapa * chapa * (relieve * fuerza + arruga * perfil);
    }
    const bajar = peso * (1 - chapa) * (.044 + (1 - soporte) * .022 * Math.sin(11 * lateral + 2));
    const empujeY = tapaInterior ? peso * .06 : levantar - bajar * libre;
    if (!(a * avance) && !(b * paso) && !empujeY) continue;

    // Un golpe en una puerta no necesita copiar el vidrio ni los faros intactos.
    const { position, color } = (parte.propia ??= copia(base)).attributes;
    cambio = true;
    const ox = position.getX(i) - x, oy = position.getY(i) - y, oz = position.getZ(i) - z;
    let fx = clamp(ox + a * hundir * Math.max(0, avance - Math.abs(ox) / .56), -.56, .56);
    let fz = clamp(oz + b * hundir * Math.max(0, paso - Math.abs(oz) / .27), -.27 * paso, .27 * paso);
    const fy = clamp(oy + empujeY * (1 - Math.abs(oy) / .3), -.12 * libre, largo ? alzada + .03 : .28);
    // El morro corto se comprime hasta el plano inclinado del cortafuegos.
    // Sus bordes de plástico sí acompañan la arruga exterior.
    if (panel && pedalera.bordeEje) fx = Math.max(fx, pedalera.bordeEje - x);
    if (cabina && x >= spec.interior.seat && !panel) {
      // El anclaje de la placa ya reparte el esfuerzo en el parachoques.
      if (x >= spec.interior.dash - .21 && !(pedalera && soporte)) {
        const fondoCabina = cabina.x + (y + fy - cabina.y) * cabina.pendiente;
        fx = Math.max(fx, Math.min(0, fondoCabina - x));
      }
      if (Math.abs(z) >= cabina.z - .12) {
        const holgura = Math.max(0, Math.abs(z) - cabina.z);
        fz = z < 0 ? Math.min(fz, holgura) : Math.max(fz, -holgura);
      }
    }
    if (tapaInterior && y < spec.r * 2) {
      // La parte baja se pliega entre los guardabarros al acercarse al eje.
      const huecoInicial = Math.max(.08, dr - spec.r - .03);
      const plegado = smoothstep(fx, Math.max(0, huecoInicial - .20), huecoInicial);
      const anchoLibre = lerp(Math.abs(z), detras - .10, plegado);
      fz = clamp(z + fz, -anchoLibre, anchoLibre) - z;
    }
    position.setXYZ(i, x + fx, y + fy, z + fz);
    // Solo vibra el incremento de este impacto. Conservar el reposo exacto
    // evita que el rebote se sume a una abolladura posterior.
    const ax = position.getX(i) - (x + ox), ay = position.getY(i) - (y + oy), az = position.getZ(i) - (z + oz);
    if (golpe.compresion ? ax || ay || az : .10 * Math.abs(ax) + .2 * Math.abs(ay) + .16 * Math.abs(az) > .001) {
      (parte.pulso ??= []).push(i * 3, position.getX(i), position.getY(i), position.getZ(i), ax, ay, az);
      if (golpe.compresion) muestra(parte, i);
    }
    if (tapaInterior || esquinaInterior) continue;
    parte.recorrido = Math.max(parte.recorrido, ax * a + az * b);
    if (marca > .001) marcaMaxima = Math.max(marcaMaxima, fx * a + fz * b);
    if (color) {
      const magnitud = Math.sqrt(fx * fx + fy * fy + fz * fz);
      const sombra = 1 - smoothstep(magnitud, .02, .53) * .54;
      color.setXYZ(i, esmalte.getX(i) * sombra, esmalte.getY(i) * sombra, esmalte.getZ(i) * sombra);
      // La pintura se intercambia en la superficie que tocó al otro
      // vehículo. Una arruga lejos del contacto conserva el esmalte.
      const roce = fuerza * borde * altura * (1 - smoothstep(adentro, .045, .48))
        * (1 - smoothstep(Math.abs(y - altoGolpe), .085, .42));
      if (pintura && roce > .025) {
        const marcas = rocesDe(parte.propia);
        if (roce > marcas.getW(i)) marcas.setXYZW(i, pintura.r, pintura.g, pintura.b, roce);
      }
    }
  }
  if (cambio) {
    if (parte.aro) {
      parte.marcada = true;
      tramoCompleto(parte.propia.attributes.position);
      tramoCompleto(parte.propia.attributes.normal);
    }
    malla.geometry = parte.propia;
    if (parte.propia.attributes.roce) parte.propia.attributes.roce.needsUpdate = true;
    publicar(parte.propia, base, cantidad, parte.pulso);
    if (parte.acabado) {
      for (let j = 0; j < parte.pulso.length; j += 7) muestra(parte, parte.pulso[j] / 3);
      parte.acabado = new Float32Array(parte.acabado);
    }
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
    let suma = 0, minimo = Infinity, maximo = 0;
    for (const j of grupo) {
      const i = 3 * j;
      const d = Math.hypot(q[i] - p[i], q[i + 1] - p[i + 1], q[i + 2] - p[i + 2]);
      suma += d;
      minimo = Math.min(minimo, d);
      maximo = Math.max(maximo, d);
    }
    // Un stop vertical puede partirse por abajo aunque su anclaje junto
    // a la luneta siga en su sitio y el movimiento medio sea pequeño.
    if (suma <= .17 * grupo.length && maximo - minimo <= .15) continue;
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
    this.carroceria = geo.body;
    this.cantidad = geo.trim.attributes.position.count;
    this.vidrios = vidrios;
    this.fisuras = new Map();
    this.danos = { frente: 0, atras: 0, izquierda: 0, derecha: 0, ultimo: null, revision: 0 };
    this.molduras = pieza(molduras, baseMolduras);
    this.molduras.pasos = geo.batches.trim.wheelWells;
    this.molduras.pedalera = geo.batches.trim.pedalera;
    this.molduras.pisoPedalera = geo.batches.trim.pisoPedalera;
    this.molduras.forro = geo.batches.trim.hatchLiner;
    this.molduras.aro = geo.batches.trim.wheel;
    this.giro = 0;
    this.kmh = 0;
    this.huboImpacto = false;
    this.chapa = pieza(chapa);
    this.opticas = pieza(opticas);
    this.halo = pieza(halo);
    this.cristal = pieza(vidrios);
    this.piezas = [this.chapa, this.opticas, this.halo, this.cristal, this.molduras];
    this.vibrando = false;
    this.compresion = null;
  }

  recibir(punto, fuerza) {
    this.huboImpacto = true;
    if (this.vibrando) this._vibrar(0);
    // El contacto opuesto ya está en ejes del vecino. No conservar
    // referencias entre los dos carros una vez repartido el choque.
    if (punto.opuesto) pigmentos.set(punto.opuesto, this.chapa.malla.material.color);
    const pintura = punto.otro?.vehicle?.bodyVisual?.material?.color ?? pigmentos.get(punto) ?? { r: .39, g: .36, b: .30 };
    let marca = 0;
    for (const pieza of this.piezas) {
      const exterior = pieza === this.chapa || pieza === this.molduras;
      const fondo = doblar(pieza, this.carroceria, punto, fuerza, pieza === this.molduras ? this.cantidad : undefined,
        exterior ? pintura : null, this.molduras.pedalera?.limite);
      // La puerta plegable de la buseta y algunos parachoques van en
      // las molduras. También cuentan si el poste no alcanza el esmalte.
      if (exterior) marca = Math.max(marca, fondo);
    }
    this.tiempo = 0;
    this.frecuencia = 47 + 8 * Math.abs(punto.b) - fuerza * 9;
    this.vibrando = this.piezas.some(pieza => pieza.pulso);
    if (this.giro || this.kmh) this.girarVolante(this.giro, this.kmh, true);
    revisarLuces(this.opticas, this.halo);
    const frente = -Math.sign(punto.a);
    if (fuerza >= .74 && Math.abs(punto.a) > .52 && !this.fisuras.has(frente)) {
      const fisura = quebrarVidrio(this.vidrios, frente, punto.v / (this.carroceria.spec.W / 2), fuerza);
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
    // El estado mecánico y las ópticas ya son definitivos. Solo los vértices
    // del último golpe vuelven al contacto para recorrer la compresión.
    if (this.vibrando && punto.compresion) {
      this.compresion = punto.compresion;
      this.compresion.recorrido += Math.max(this.chapa.recorrido, this.molduras.recorrido);
      this.compresion.activas.add(this);
      this._vibrar(0, 1);
    }
    return this.danos;
  }

  // El jugador y los golpes comparten la única copia local de la moldura. Al soltar un carro
  // intacto se devuelve la geometría común, incluso si antes estuvo estacionado.
  girarVolante(angulo, kmh, forzar = false) {
    const pieza = this.molduras;
    // El resorte de la dirección converge asintóticamente. Cero exacto indica que el conductor se bajó.
    if (!pieza.aro) return;
    const soloAguja = !forzar && (angulo === this.giro || (angulo !== 0 && Math.abs(angulo - this.giro) < .0001));
    if (soloAguja && kmh === this.kmh) return;
    if (!soloAguja) this.giro = angulo;
    this.kmh = kmh;
    if (!angulo && !kmh && !pieza.marcada) {
      pieza.malla.geometry = pieza.base;
      pieza.propia?.dispose();
      pieza.propia = null;
      return;
    }
    pieza.malla.geometry = pieza.propia ??= copia(pieza.base);
    turnWheel(pieza.aro, pieza.base, pieza.propia, this.giro, kmh, soloAguja);
  }

  restituir(activas, alTerminar) {
    // Si lo tocan mientras paga, partir de lo que se ve en ese instante,
    // sin adelantar el último golpe ni cambiar el reloj del vecino.
    this.compresion?.activas.delete(this);
    for (const pieza of this.piezas) {
      pieza.pulso = pieza.acabado = null;
      desdoblar(pieza, pieza === this.molduras ? this.cantidad : undefined);
    }
    this.tiempo = 0;
    this.vibrando = true;
    this.compresion = { activas, alTerminar };
    activas.add(this);
  }

  animar(dt, desdeChoque = false) {
    // El contacto común usa un único reloj, aunque ambos carros se actualicen
    // antes o después que el sistema. Las abolladuras directas usan el del carro.
    if (!this.vibrando || !(dt > 0) || desdeChoque !== !!this.compresion) return;
    this.tiempo += dt;
    const t = this.tiempo;
    if (this.compresion) {
      const { duracion, rebote, alTerminar } = this.compresion;
      if (alTerminar) {
        const fin = t >= TIEMPO_ARREGLO - 1e-9;
        this._vibrar(0, fin ? 0 : 1 - smoothstep(t, 0, TIEMPO_ARREGLO));
        if (fin) alTerminar();
        else for (const fisura of this.fisuras.values()) fisura.opacidad(1 - smoothstep(t, .08, TIEMPO_ARREGLO));
        return;
      }
      if (t < duracion) {
        const u = t / duracion;
        this._vibrar(rebote * u * u * (3 - 2 * u), (1 - u) * (1 - u));
      } else {
        const resto = t - duracion;
        this._vibrar(t < .6 ? rebote * Math.cos(this.frecuencia * resto) * Math.exp(-10 * resto) : 0);
      }
      return;
    }
    this._vibrar(t < .6 ? Math.sin(this.frecuencia * t) * Math.exp(-9 * t) : 0);
  }

  _vibrar(factor, pendiente = 0) {
    const fx = .1 * factor - pendiente, fy = .2 * factor - pendiente, fz = .16 * factor - pendiente;
    const fin = !factor && !pendiente;
    for (const pieza of this.piezas) {
      const datos = pieza.pulso;
      if (!datos) continue;
      const pos = pieza.propia.attributes.position;
      for (let j = 0; j < datos.length; j += 7) {
        const i = datos[j];
        pos.array[i] = datos[j + 1] + datos[j + 4] * fx;
        pos.array[i + 1] = datos[j + 2] + datos[j + 5] * fy;
        pos.array[i + 2] = datos[j + 3] + datos[j + 6] * fz;
      }
      pos.needsUpdate = true;
      if (pieza.aro) tramoCompleto(pos);
      if (pieza.acabado) plegarAcabado(pieza, pendiente);
      recortes.get(pieza.propia)?.();
      if (fin) pieza.pulso = null;
    }
    if (fin) {
      this.vibrando = false;
      this.compresion?.activas.delete(this);
      this.compresion = null;
    }
  }

  // Las ruedas y las plumillas se anexan al final al estacionar. Trasladar solo
  // el prefijo común mantiene la marca al volver a subir y deja las llantas redondas.
  cambiarMoldura(base) {
    const { malla, propia } = this.molduras;
    const siguiente = this.molduras;
    siguiente.base = base;
    if (!propia) { malla.geometry = base; return; }
    malla.geometry = siguiente.propia = copia(base);
    for (const nombre of ['position', 'normal', 'color']) {
      const atributo = propia.attributes[nombre];
      siguiente.propia.attributes[nombre].array.set(atributo.array.subarray(0, this.cantidad * atributo.itemSize));
    }
    if (propia.attributes.roce) rocesDe(siguiente.propia).array.set(propia.attributes.roce.array.subarray(0, 4 * this.cantidad));
    limites(siguiente.propia, siguiente.pulso);
    propia.dispose();
  }

  dispose() {
    this.compresion?.activas.delete(this);
    this.compresion = null;
    for (const fisura of this.fisuras.values()) fisura.dispose();
    for (const { malla, base, propia } of this.piezas) {
      if (!propia) continue;
      const recorte = recortes.get(propia);
      if (recorte) recorte(base);
      else malla.geometry = base;
      propia.dispose();
    }
  }
}
