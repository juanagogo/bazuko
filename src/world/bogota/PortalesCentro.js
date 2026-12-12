import { acabado, recorte } from './AcabadoFachada.js';

// Cerrajería pintada, piedra de los cercos y baldosa esmaltada del zócalo.
const CASAS = [
  [0x365954, 0xe2cca2, 0x6d9184],
  [0x5e3529, 0xd8b488, 0xad684c],
  [0x264053, 0xd6d4bb, 0x588493],
  [0x403b39, 0xc8bbaa, 0x736659],
  [0x6e3434, 0xf2dfb0, 0x984840]
];

/** Perfil de tres caras largas, sin testas ni trasera embebidas en la pared. */
export function perfil(lote, mat, u, y, ancho, alto, fondo, frente) {
  const a = u - ancho / 2, b = u + ancho / 2;
  lote.panel(mat, u, y + alto / 2, frente, ancho, alto);
  if (alto > ancho) {
    lote.side(mat, a, fondo, a, frente, y, y + alto);
    lote.side(mat, b, frente, b, fondo, y, y + alto);
  } else {
    lote.slope(mat, u, y + alto, fondo, y + alto, frente, ancho);
    lote.slope(mat, u, y, frente, y, fondo, ancho);
  }
}

/** Maceta cónica y hojas dobladas. Las hojas individuales comparten el paño de las materas del andén. */
function jardinera(lote, uv, u, y, v, semilla) {
  lote.cylinder(uv.matera, u, y, v, .095, .148, .208, 7, true);
  lote.cylinder(uv.matera, u, y + .195, v, .161, .162, .047, 7);
  lote.cylinder(uv.wood, u, y + .24, v, .16, .003, .008, 7);
  const giro = (semilla & 7) * .7;
  const hoja = acabado(uv.concrete, 0x799d42), sombra = acabado(uv.concrete, 0x476c36);
  for (let i = 0; i < 9; i++) {
    const angle = giro + i * 2.4, x = Math.cos(angle), z = Math.sin(angle);
    const alto = .09 + ((semilla >>> (i * 3)) & 7) * .032;
    const brazo = .23 - alto * .28;
    const punto = (r, h, w) => [u + x * r - z * w, y + .23 + h, v + z * r + x * w];
    const a = punto(brazo * .7, alto, -.048), b = punto(brazo * .7, alto, .048);
    lote.cara(sombra, punto(.025, 0, -.018), a, b, punto(.025, 0, .018));
    lote.cara(i % 2 ? hoja : sombra, a, punto(brazo, alto * .72, -.007), punto(brazo, alto * .72, .007), b);
  }
}

function marquesina(lote, uv, centro, ancho, techo, hierros, remate, semilla) {
  // Repisa de concreto o una marquesina de varilla con cubierta de teja ondulada.
  const vuelo = techo ? .61 : .32, borde = techo ? 2.59 : 2.68;
  if (techo) {
    const paños = Math.ceil(ancho / .82);
    for (let i = 0; i < paños; i++) {
      const u = centro + ancho * ((i + .5) / paños - .5);
      lote.slope(semilla & 1 ? uv.zinc : uv.lata, u, 2.91, -.084, borde, vuelo, ancho / paños);
    }
    for (const signo of [-1, 1]) {
      const u = centro + signo * (ancho / 2 - .145);
      lote.slope(hierros, u, 2.89, -.06, borde - .02, vuelo, .049);
      lote.slope(hierros, u, 2.31, .09, borde, vuelo - .035, .035);
    }
  } else {
    lote.slope(remate, centro, 2.825, -.08, borde + .1, vuelo, ancho);
    lote.slope(remate, centro, borde, vuelo, borde, -.08, ancho);
  }
  perfil(lote, techo ? hierros : remate, centro, borde - .027, ancho, techo ? .066 : .128, vuelo - .06, vuelo + .015);
  lote.box(hierros, centro, 2.571, .169, .382, .075, .085);
  lote.panel(acabado(uv.plain, 0xfbe0b0, .73), centro, 2.604, .216, .296, .043);
}

/** Acometida con caja de paso, tubo y codo al extremo, apoyada sobre la pared. */
export function acometida(lote, uv, u, y, cantidad, lado, largo) {
  const hierro = acabado(uv.concrete, 0x707473, -.51);
  const caida = 2.316;
  const extremo = lado * (largo / 2 - .087);
  const tramo = Math.abs(extremo - u);
  for (let i = 0; i < cantidad; i++) {
    const x = u - lado * i * .409;
    lote.box(hierro, x, y - .025, .037, .37, .489, .145);
    lote.panel(acabado(uv.meter, 0xf6f3ee, -.5), x, y + .215, .114, .325, .433);
    perfil(lote, hierro, x, y + .445, .036, caida - y - .445, .027, .069);
    lote.panel(acabado(uv.plain, 0xffd777), x + .088, y + .061, .119, .081, .021);
  }
  const interior = u - lado * (cantidad - 1) * .409;
  if (tramo > .003) {
    perfil(lote, hierro, (interior + extremo) / 2, caida, Math.abs(extremo - interior) + .036, .041, .023, .072);
    lote.box(hierro, extremo, caida - .042, .047, .13, .14, .119);
  }
}

/** Primer piso residencial, con una hoja de puerta de tamaño real encajada en la portada. */
export function portal(lote, uv, { length, seed, balcon, puerta }) {
  const [metal, piedra, baldosa] = CASAS[(seed >>> 8) % CASAS.length];
  const hierro = acabado(uv.concrete, metal, -.43), cerco = acabado(uv.concrete, piedra);
  const losa = acabado(uv.concrete, 0x999184), baldosaLisa = acabado(uv.concrete, baldosa, -.45);
  const ancho = Math.min(1.38, length * .59), mitad = length / 2;
  const lateral = ancho / 2 + .078;
  // Subir del andén al umbral sin crear otro obstáculo a los pies del jugador.
  lote.box(losa, 0, 0, .135, ancho + .39, .108, .31);
  lote.box(cerco, 0, .108, .075, ancho + .28, .049, .205);
  for (const lado of [-1, 1]) {
    perfil(lote, cerco, lado * lateral, .12, .16, 2.54, -.09, .142);
    perfil(lote, hierro, lado * (lateral - .082), .15, .047, 2.39, .015, .09);
    lote.box(losa, lado * lateral, 0, .085, .186, .38, .173);
    const w = mitad - lateral - .16;
    if (w > .1) {
      // La cerámica pintada mantiene su junta. El canto superior recoge el brillo del cielo.
      perfil(lote, baldosaLisa, lado * (mitad - w / 2 - .058), .817, w, .07, -.082, .035);
      perfil(lote, losa, lado * (mitad - w / 2 - .058), .02, w, .1, -.004, .05);
    }
  }
  const puertas = [uv.door, uv.door2, uv.door3, uv.door4];
  lote.panel(acabado(puertas[puerta], 0xffffff, puerta === 2 ? -.35 : -.69), 0, 1.33, .022, ancho, 2.39);
  const pomo = acabado(uv.concrete, puerta === 2 ? 0xd5b371 : 0xc0c6bb, -.76);
  const vidrio = acabado(uv.concrete, 0x637a82, -.98);
  if (puerta === 1) {
    const u = -.103 * ancho, w = .679 * ancho;
    lote.panel(vidrio, u, 1.158, .026, w, 1.905);
    for (let i = 0; i <= 6; i++) perfil(lote, hierro, u + w * (i / 6 - .5), .204, .027, 1.9, .028, .059);
    for (const y of [.731, 1.52, 2.036]) perfil(lote, hierro, u, y, w + .054, .039, .035, .067);
    lote.box(pomo, u + w * .42, .923, .076, .037, .239, .073);
    lote.box(pomo, ancho * .355, 1.005, .055, .195, .525, .085);
    for (let i = 0; i < 4; i++) lote.panel(hierro, ancho * .355, 1.09 + i * .113, .101, .123, .053);
  } else {
    perfil(lote, hierro, 0, .157, .039, 1.98, .01, .065);
    for (const signo of [-1, 1]) {
      lote.box(pomo, signo * .078, .929, .066, .036, .24, .095);
      if (puerta === 0) {
        lote.panel(vidrio, signo * ancho * .23, 1.126, .03, ancho * .391, 1.326);
        perfil(lote, pomo, signo * ancho * .234, .975, ancho * .384, .043, .039, .086);
      }
    }
  }
  perfil(lote, cerco, 0, 2.52, ancho + .32, .173, -.087, .148);
  if (!balcon) marquesina(lote, uv, 0, Math.min(length - .045, ancho + .66), !!(seed & 32), hierro, cerco, seed);
  if (length < 3.5) return;
  const anchoVentana = Math.min(1.55, length * .23), jardineria = (seed & 8) || length >= 8;
  for (const lado of [-1, 1]) {
    const u = lado * length * .34, w = anchoVentana + .065;
    for (const s of [-1, 1]) perfil(lote, cerco, u + s * (w / 2 + .048), .922, .1, 1.265, -.09, .064);
    perfil(lote, cerco, u, 2.087, w + .23, .126, -.088, .112);
    const repisa = jardineria && lado === (seed & 1 ? 1 : -1);
    lote.box(cerco, u, .898, repisa ? .113 : .04, w + .28, .105, repisa ? .421 : .25);
    const n = Math.floor(w / .185);
    for (const y of [1.069, 1.865, 2.035]) perfil(lote, hierro, u, y, w + .075, .037, .05, .114);
    for (let i = 0; i < n; i++) perfil(lote, hierro, u + w * ((i + .5) / n - .5), 1, .022, 1.09, .038, .087);
    if (repisa) jardinera(lote, uv, u - lado * w * .25, 1.003, .209, seed);
  }
  if (length >= 5.9) {
    const signo = seed & 1 ? 1 : -1;
    acometida(lote, uv, signo * (length <= 6 ? 1.071 : 1.148), 1.22, 1, signo, length);
  }
}

/** Encuentros de cubierta, marcos y barandas vistos desde la acera. */
export function pisosAltos(lote, uv, { length, facadeHeight, floorHeight, centers, windowWidth, windowHeight, rows, seed, ruin, balcon }) {
  const [metal, piedra, baldosa] = CASAS[(seed >>> 8) % CASAS.length];
  const hierro = acabado(uv.concrete, metal, -.48), piedraClara = acabado(uv.concrete, piedra);
  const acento = acabado(uv.concrete, baldosa, -.17);
  const mitad = length / 2, bajante = (seed & 1 ? -1 : 1) * (mitad - .16);
  const tubo = acabado(uv.concrete, seed & 4 ? 0xb2afa2 : 0x585245, -.47);
  if (facadeHeight > 3.8) {
    lote.cylinder(tubo, bajante, .08, .096, .047, .047, facadeHeight - .47, 7, true);
    for (let y = .405; y < facadeHeight - .5; y += floorHeight) {
      perfil(lote, hierro, bajante, y, .117, .066, -.012, .158);
    }
    // Separar el coronamiento de cada solar, incluso con dos techos de la misma altura.
    const remate = ruin ? uv.rust : seed & 16 ? piedraClara : acento;
    perfil(lote, remate, 0, facadeHeight - .375, length - .043, .093, .343, .387);
    if (seed & 32) perfil(lote, hierro, 0, facadeHeight - .471, length - .063, .033, .359, .381);
  }
  const marco = ruin ? uv.wood : (seed & 64) ? piedraClara : acento;
  const ancho = Math.min(length / Math.max(1, centers.length) - .18, windowWidth + (seed & 16 ? .48 : .35));
  for (let piso = 1; piso <= rows; piso++) {
    const y = (piso + .54) * floorHeight, bajo = y - windowHeight / 2;
    for (const u of centers) {
      // Remate del vano en el plano del muro. Tapa el borde de la ventana pintada bajo la de vidrio.
      lote.panel(marco, u, y - .022, -.082, ancho, windowHeight + .336);
      if (ruin || piso > 2 || (seed & 128)) continue;
      for (const lado of [-1, 1]) {
        perfil(lote, marco, u + lado * (windowWidth / 2 + .106), bajo - .105, .069, windowHeight + .23, -.088, .054);
      }
    }
  }
  if (ruin || balcon || length < 3.9 || rows < 1 || !centers.length || ((seed >>> 5) % 5 > 1 && length < 8)) return;
  // Una sola ventana con antepecho corrido y ropa tendida o matera. No cruza la placa del vecino.
  const u = centers[(seed >>> 19) % centers.length], base = floorHeight * 1.54 - windowHeight / 2 - .104;
  const w = windowWidth + .28;
  lote.box(piedraClara, u, base - .058, .176, w, .076, .417);
  for (const y of [base + .16, base + .668]) perfil(lote, hierro, u, y, w, .041, .304, .36);
  for (let i = 0; i <= 9; i++) perfil(lote, hierro, u + (i / 9 - .5) * (w - .056), base, .023, .68, .319, .34);
  for (const s of [-1, 1]) lote.box(hierro, u + s * (w / 2 - .029), base + .668, .16, .043, .041, .366);
  if (seed & 512) {
    const tela = [uv.cloth, uv.cloth2, uv.cloth3][seed % 3];
    for (let i = 0; i < 5; i++) {
      const x = u - .36 + i * .124;
      lote.side(recorte(tela, i / 5, 0, (i + 1) / 5, 1), x, .364 + (i % 2) * .029,
        x + .124, .364 + ((i + 1) % 2) * .029, base + .123, base + .717);
    }
  } else jardinera(lote, uv, u + .23, base + .018, .19, seed);
}
