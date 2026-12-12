import * as THREE from 'three';
import { Batch } from './ZoneGeometry.js';
import { acabado, recorte } from './AcabadoFachada.js';
import { panelsAround } from './Panaderia.js';
import { perfil } from './PortalesCentro.js';

// El piso de la sección isométrica queda a 65 cm. La vitrina arranca encima, sin perforar la base.
export const MOSTRADOR = .662;

/** Cortar los dos paños altos existentes, manteniendo los UV del ladrillo y del revoque. */
export function abrirVitrinas(wall, face, plane, length, huecos) {
  if (!huecos.length) return;
  const batch = new Batch(), f = batch.frame(face, plane);
  for (const malla of wall.children.slice(0, 2)) {
    if (!malla.isMesh || malla.position.y !== 0) continue;
    const g = malla.geometry, { position: p, uv, normal } = g.attributes;
    if (p.count !== 4) continue;
    const fondo = p.getX(0) * normal.getX(0) + p.getZ(0) * normal.getZ(0) - plane;
    const base = Math.min(p.getY(0), p.getY(2)), alto = Math.max(p.getY(0), p.getY(2));
    const r = [uv.getX(2), uv.getY(2), uv.getX(1), uv.getY(1)];
    let piezas = [[-length / 2, base, length / 2, alto, r]];
    for (const hueco of huecos) piezas = piezas.flatMap(([a, b, c, d, rect]) => panelsAround([a, b, c, d], hueco, rect));
    for (const [a, b, c, d, rect] of piezas) f.panel(malla, (a + c) / 2, b, fondo, c - a, d - b, rect);
    const data = batch.groups.get(malla);
    for (const key of ['position', 'normal', 'uv']) g.setAttribute(key, new THREE.Float32BufferAttribute(data[key], key === 'uv' ? 2 : 3));
    g.setIndex(data.index);
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
}

/** Pintura de fábrica de la reja y filetes esmaltados del aviso. */
function hierro(uv, local) {
  return acabado(uv.concrete, {
    persianaVerde: 0x36574e, persianaRoja: 0x76382a, persianaGris: 0x434b4e,
    persianaAzul: 0x304764, persianaOcre: 0x755033
  }[local.persiana], -.51);
}

export function cajonAviso(lote, uv, local, ancho, u, y, balcon, toldo) {
  const marco = hierro(uv, local), borde = acabado(uv.concrete, 0xd9cfb6, -.52);
  const bajo = y - ancho / 8, alto = y + ancho / 8;
  // La cara impresa queda a 158 mm de la línea de propiedad, delante del bastidor.
  lote.box(marco, u, bajo - .032, .027, ancho + .076, ancho / 4 + .064, .238);
  lote.slope(marco, u, bajo - .032, .146, bajo - .032, -.09, ancho + .076);
  perfil(lote, borde, u, alto, ancho + .114, .034, .081, .181);
  if (balcon || toldo || ancho < 2) return;
  const luz = acabado(uv.plain, 0xffedc2, .91);
  for (const lado of [-1, 1]) {
    const x = u + lado * ancho * .31;
    lote.box(marco, x, alto + .035, .176, .027, .03, .308);
    lote.box(marco, x, alto - .022, .327, .296, .09, .131);
    lote.slope(luz, x, alto - .022, .381, alto - .022, .257, .262);
    lote.panel(luz, x, alto - .021, .394, .26, .012);
  }
}

export function marcoVitrina(lote, uv, local, u, w, alto) {
  const guia = hierro(uv, local);
  const metal = acabado(uv.concrete, 0xadb1a7, -.76);
  for (const signo of [-1, 1]) {
    const eje = u + signo * (w / 2 + .036);
    perfil(lote, guia, eje, .06, .103, alto - .04, -.084, .118);
    perfil(lote, metal, eje - signo * .039, .07, .016, alto - .07, .107, .134);
  }
  perfil(lote, guia, u, alto, w + .216, .112, -.084, .169);
  perfil(lote, metal, u, alto + .091, w + .228, .022, .15, .187);
}

/** Los pliegues de la lámina recogen reflejos. El borde reforzado deja una rendija junto al andén. */
export function persiana(lote, uv, local, u, ancho, y, altura, cerrada) {
  const frente = cerrada ? .041 : .087;
  const pliegues = Math.ceil(altura / .156), tiras = pliegues * 2;
  for (let i = 0; i < tiras; i++) {
    const t0 = i / tiras, t1 = (i + 1) / tiras;
    const trozo = recorte(uv[local.persiana], 0, t0 * altura / 2.3, 1, t1 * altura / 2.3);
    lote.slope(acabado(trozo, 0xffffff, -.53), u,
      y + altura * t1, frente + (i % 2 ? 0 : .017), y + altura * t0, frente + (i % 2 ? .017 : 0), ancho);
  }
  perfil(lote, hierro(uv, local), u, y, ancho, .057, .018, frente + .035);
  const laton = acabado(uv.concrete, 0xcc9d54, -.79);
  lote.box(laton, u, y + .046, frente + .046, .134, .059, .029);
  if (cerrada) {
    lote.box(laton, u, y + .023, frente + .076, .059, .061, .037);
    lote.panel(uv.tire, u, y + .052, frente + .097, .014, .023);
  }
}

// Icosaedro de normales suaves. Un solo molde de doce vértices por fruta.
function moldeFruta() {
  const t = (1 + Math.sqrt(5)) / 2;
  const normal = [-1,t,0, 1,t,0, -1,-t,0, 1,-t,0, 0,-1,t, 0,1,t, 0,-1,-t, 0,1,-t, t,0,-1, t,0,1, -t,0,-1, -t,0,1]
    .map(v => v / Math.hypot(1, t));
  const uv = normal.filter((_, i) => i % 3 !== 2).map(v => .5 + .42 * v);
  const index = [0,11,5, 0,5,1, 0,1,7, 0,7,10, 0,10,11, 1,5,9, 5,11,4, 11,10,2, 10,7,6, 7,1,8,
    3,9,4, 3,4,2, 3,2,6, 3,6,8, 3,8,9, 4,9,5, 2,4,11, 6,2,10, 8,6,7, 9,8,1];
  return { position: normal, normal, uv, index };
}
const FRUTA = moldeFruta();

function fruver(lote, uv, u, w) {
  const madera = acabado(uv.wood, 0xffcf90, .22);
  const n = Math.max(2, Math.round(w / .56)), ancho = w / n;
  const fruta = [0xee9030, 0x9db834, 0xb53523, 0xf1c43f, 0x73883e, 0xb83339];
  for (let piso = 0; piso < 3; piso++) {
    const y = .815 + piso * .352, v = -.016 - piso * .244;
    for (let i = 0; i < n; i++) {
      const x = u + (i - n / 2 + .5) * ancho;
      const variedad = (piso * 2 + i) % fruta.length, tono = fruta[variedad];
      const [desde, hasta] = [[.03, .35], [.65, .97], [.385, .613]][variedad % 3];
      const surtido = acabado(recorte(uv.frutas, desde, .22, hasta, .82), 0xffedc7, .32);
      lote.slope(surtido, x, y + .325, v - .378, y + .086, v - .038, ancho);
      lote.panel(uv.guacal, x, y + .016, v, ancho - .016, .184);
      lote.side(madera, x - ancho / 2, v - .38, x - ancho / 2, v, y - .052, y + .142);
      // La primera hilera sobresale por encima del canto del guacal.
      const piel = acabado(uv.concrete, tono, .36);
      for (let j = 0; j < 4; j++) {
        const a = x + (j - 1.5) * ancho * .235;
        const nivel = y + .138 + ((i + j) % 2) * .022;
        lote.estampa(FRUTA, piel, a, nivel, v - .069, Math.min(.077, ancho * .126) * (.91 + (i + piso + j) % 3 * .065));
      }
      if ((piso + i) % 3 === 0) {
        const pos = (i % 2) * .5;
        lote.panel(recorte(uv.reja, pos + .027, .018, pos + .474, .185), x, y + .024, v + .007, .229, .107);
      }
    }
    perfil(lote, madera, u, y - .099, w, .036, v - .27, v + .015);
  }
}

function comedor(lote, uv, u, w) {
  const tubo = acabado(uv.concrete, 0xbdb6ab, -.64);
  const vinilo = acabado(uv.concrete, 0xb83729, .25);
  const mantel = acabado(uv.concrete, 0xf5dfc4, .38);
  const mesas = w > 2.35 ? 2 : 1;
  for (let i = 0; i < mesas; i++) {
    const x = u + w * ((i + .5) / mesas - .5), v = i === 1 ? -.71 : -.465;
    const largo = Math.min(.74, w * .64), silla = Math.min(.43, w * .295);
    lote.box(mantel, x, .812, v, largo, .067, .545);
    lote.panel(vinilo, x, .769, v + .273, largo, .091);
    for (const s of [-1, 1]) {
      lote.box(vinilo, x + s * silla, MOSTRADOR, v + .024, .093, .325, .35);
      lote.box(tubo, x + s * silla, .986, v + .024, .082, .026, .333);
    }
    lote.cylinder(vinilo, x + .05, .878, v, .036, .033, .147, 6);
    lote.cylinder(mantel, x + .05, 1.025, v, .029, .011, .046, 6);
    lote.box(mantel, x - .102, .878, v, .142, .112, .08);
  }
  lote.panel(uv.almuerzo, u - w * .292, 1.512, -.86, .431, .541);
  lote.box(tubo, u - w * .292, 1.783, -.89, .484, .026, .083);
}

function surtido(lote, uv, u, w, tipo, acento) {
  const tablero = acabado(uv.concrete, 0xc8b794, .38);
  if (tipo === 'mesas') return comedor(lote, uv, u, w);
  if (tipo === 'fruta') return fruver(lote, uv, u, w);
  if (tipo === 'barberia') {
    const vinilo = acabado(uv.concrete, 0x85352d, .27);
    const cromo = acabado(uv.concrete, 0xbab8bb, -.86);
    for (const i of w < 1.74 ? [0] : [-1, 1]) {
      const x = u + i * w * .227;
      lote.box(vinilo, x, MOSTRADOR, -.35, .445, .439, .12);
      lote.box(cromo, x, .975, -.277, .444, .041, .044);
      lote.box(vinilo, x, 1.111, -.34, .224, .115, .111);
      for (const s of [-1, 1]) lote.box(cromo, x + s * .244, .724, -.488, .054, .063, .368);
    }
    return;
  }
  if (tipo === 'cabinas' || tipo === 'ropa' || tipo === 'taller' || tipo === 'chatarra' || tipo === 'billar') {
    const n = tipo === 'cabinas' ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const x = u + (i + .5 - n / 2) * w / n;
      lote.box(tablero, x, .809, -.57, w / n * .84, .072, .512);
      if (n === 1) lote.box(acento, x + w * .179, .88, -.54, w * .271, .224, .205);
      else {
        lote.box(acento, x, .886, -.63, .414, .253, .096);
        lote.panel(acabado(uv.plain, 0x87acbb, .66), x, 1.02, -.579, .357, .188);
        if (i) lote.box(uv.wood, x - w / (2 * n), MOSTRADOR, -.624, .037, 1.116, .827);
      }
    }
    return;
  }
  const vitrina = ['pan', 'pollos', 'carne'].includes(tipo);
  const n = vitrina ? 2 : 3, alto = vitrina ? .252 : .311;
  const r = uv[tipo], h = tipo === 'pan' ? .161 : .197;
  // Las tablas y el contenido se dibujan en planos separados para que haya paralaje al caminar.
  for (let i = 0; i < n; i++) {
    const y = .89 + i * alto, v = -.19 - i * .127;
    const banda = recorte(r, .031, .333 + h * i, .96, .333 + h * (i + 1));
    lote.panel(acabado(banda, 0xffeedb, .29), u, y + alto * .495, v, w - .19, alto - .031);
    perfil(lote, tablero, u, y - .039, w - .134, .052, v - .24, v + .074);
  }
  for (const s of [-1, 1]) perfil(lote, acento, u + s * w * .353, .738, .033, .224 + n * alto, -.167, -.067);
}

/** Profundidad útil de 1,14 m, incluso en solares de un tile. Las dos jambas cierran la vista lateral. */
export function vitrina(lote, uv, local, u, ancho, alto, reja) {
  const a = u - ancho / 2, b = u + ancho / 2, fondo = -1.14;
  const frio = ['farmacia', 'barberia', 'papeleria', 'cabinas'].includes(local.interior);
  const pared = acabado(uv.concrete, frio ? 0x9bafae : 0x987b61, .23);
  const lampara = acabado(uv.plain, frio ? 0xe1f0fb : 0xffdfa5, 1);
  const tablero = acabado(uv.concrete, 0xd7c4a4, .24);
  const rejaMetal = hierro(uv, local);
  const frente = acabado(uv.concrete, parseInt(local.fondo.slice(1), 16), -.21);
  lote.side(pared, a, 0, a, fondo, MOSTRADOR, alto);
  lote.side(pared, b, fondo, b, 0, MOSTRADOR, alto);
  lote.slope(pared, u, alto, .022, alto, fondo, ancho);
  lote.slope(pared, u, MOSTRADOR, fondo, MOSTRADOR, .023, ancho);
  lote.panel(acabado(uv[local.interior], 0xfff9ed, .34), u, (MOSTRADOR + alto) / 2, fondo, ancho, alto - MOSTRADOR);
  lote.panel(frente, u, .37, .025, ancho, .613);
  perfil(lote, tablero, u, .618, ancho, .07, -.117, .094);
  perfil(lote, rejaMetal, u, .119, ancho, .052, .015, .051);
  for (let i = 1; i < 5; i++) lote.panel(rejaMetal, a + ancho * i / 5, .397, .031, .016, .446);
  if (ancho > 1.17) surtido(lote, uv, u, ancho - .048, local.interior, frente);
  const largos = ['pan', 'fruta', 'mesas', 'pollos', 'billar'].includes(local.interior);
  if (largos) {
    for (const lado of ancho >= 2.2 ? [-1, 1] : [0]) {
      const x = u + ancho * lado * .249;
      lote.cylinder(rejaMetal, x, alto - .37, -.361, .013, .013, .37, 5);
      lote.cylinder(frente, x, alto - .488, -.361, .194, .052, .129, 8);
      lote.cylinder(lampara, x, alto - .521, -.361, .081, .158, .035, 8);
      lote.cylinder(lampara, x, alto - .538, -.361, .003, .081, .017, 8);
    }
  } else {
    const largo = Math.min(ancho * .78, 1.63);
    lote.box(rejaMetal, u, alto - .344, -.366, largo + .076, .056, .143);
    lote.box(lampara, u, alto - .382, -.365, largo, .038, .13);
    lote.slope(lampara, u, alto - .383, -.306, alto - .383, -.422, largo);
  }
  if (reja) {
    const n = Math.round(ancho / .202);
    for (let i = 1; i < n; i++) perfil(lote, rejaMetal, a + ancho * i / n, .671, .021, alto - .69, -.022, .014);
    for (const y of [.735, 1.584]) perfil(lote, rejaMetal, u, y, ancho, .031, .006, .019);
  }
}
