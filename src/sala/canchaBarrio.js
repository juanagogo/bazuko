// Placa polideportiva. Coordenadas locales con origen en el centro del círculo de practicaGuardia.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshKit, rgb, shade } from '../world/bogota/MeshKit.js';
import { brick, BRICK_TILE, concrete, rng, pick } from '../world/bogota/textures.js';
import { atlasDeVentanas, celdaVentana } from '../world/bogota/WindowAtlas.js';
import { createUrbanTree } from '../world/bogota/UrbanTrees.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';

const LADOS = [-1, 1], VUELTA = Math.PI * 2;
const CENTRO = .51, FONDO = 13.93, BANDA = 10.15;
const hierro = rgb('#294644'), hueso = rgb('#ede3cb'), ocre = rgb('#e2a43c'), teja = rgb('#b84d35');
const uv = ([u, v, u1, v1] = [0, 0, 1, 1]) => [[u, v], [u1, v], [u1, v1], [u, v1]];

function lienzo(ancho, alto, pintar) {
  const c = globalThis.document?.createElement?.('canvas'), ctx = c?.getContext?.('2d');
  if (!ctx) return null;
  c.width = ancho; c.height = alto;
  pintar(ctx);
  const mapa = new THREE.CanvasTexture(c);
  mapa.colorSpace = THREE.SRGBColorSpace;
  mapa.anisotropy = 8;
  return mapa;
}

// El disco de la práctica queda cuatro milímetros por encima y conserva sus propias marcas.
function placa(hormigon) {
  return lienzo(1728, 1152, c => {
    const azar = rng(520);
    c.translate(864, 576); c.scale(48, 48);
    c.fillStyle = '#3c6b6d'; c.fillRect(-18, -12, 36, 24);
    c.fillStyle = '#838783'; c.fillRect(-14, -8, 28, 16);
    c.strokeStyle = '#eee5c9'; c.lineWidth = .075;
    c.strokeRect(-14, -8, 28, 16);
    c.beginPath(); c.moveTo(0, -8); c.lineTo(0, 8); c.stroke();
    for (const s of LADOS) {
      c.save(); c.scale(s, 1);
      c.fillStyle = '#aa6048'; c.fillRect(8.2, -2.45, 5.8, 4.9);
      c.strokeRect(8.2, -2.45, 5.8, 4.9);
      c.beginPath(); c.arc(8.2, 0, 1.8, 0, VUELTA); c.stroke();
      c.beginPath(); c.moveTo(14, 6.65); c.arc(12.65, 0, 6.65, Math.PI / 2, Math.PI * 1.5);
      c.lineTo(14, -6.65); c.stroke();
      c.strokeStyle = '#efb950'; c.lineWidth = .06;
      c.beginPath(); c.arc(14, 0, 4.7, Math.PI / 2, Math.PI * 1.5); c.stroke();
      c.restore();
    }
    c.globalAlpha = .35;
    for (let x = -18; x < 18; x += 6) for (let z = -12; z < 12; z += 6) {
      c.drawImage(hormigon.image, x, z, 6, 6);
    }
    c.globalAlpha = 1;
    for (let i = 0; i < 19000; i++) {
      c.fillStyle = i % 2 ? 'rgba(47,38,30,.12)' : 'rgba(239,227,190,.09)';
      c.fillRect(36 * azar() - 18, 24 * azar() - 12, .11 * azar(), .04 * azar());
    }
  });
}

// Mural de la culata sur. Un colibrí de alas abiertas sobre las lomas, sin letreros a espaldas del rival.
function mural() {
  return lienzo(1024, 384, c => {
    const tinta = '#183d4b', verde = '#15968c', crema = '#fff1ba', azar = rng(165);
    function trazo(color, ...p) {
      c.fillStyle = color; c.beginPath(); c.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.fill();
    }
    function disco(x, y, radio, color) {
      c.fillStyle = color; c.beginPath(); c.arc(x, y, radio, 0, VUELTA); c.fill();
    }
    c.fillStyle = '#de8950'; c.fillRect(0, 0, 1024, 384);
    disco(562, 164, 149, crema);
    trazo('#c45e3b', 0, 130, 254, 247, 340, 175, 645, 295, 930, 95, 1024, 140, 1024, 384, 0, 384);
    trazo('#277575', 0, 330, 164, 214, 464, 370, 820, 202, 915, 254, 1024, 171, 1024, 384, 0, 384);
    trazo(tinta, 0, 284, 262, 380, 397, 313, 654, 382, 891, 257, 1024, 310, 1024, 384, 0, 384);
    trazo(tinta, 391, 232, 205, 268, 365, 265, 260, 339, 452, 264, 572, 177, 594, 123, 496, 118);
    trazo(verde, 392, 219, 418, 155, 566, 134, 429, 231);
    trazo(tinta, 518, 214, 324, 140, 133, 21, 401, 57, 493, 127);
    trazo('#56b9ab', 468, 166, 207, 44, 396, 77);
    trazo(verde, 487, 175, 279, 105, 381, 168);
    disco(548, 138, 54, tinta);
    trazo(tinta, 572, 110, 796, 170, 574, 147);
    trazo('#e44639', 504, 183, 591, 152, 554, 207, 440, 263);
    trazo(crema, 465, 249, 547, 199, 582, 171, 521, 251, 386, 285);
    disco(563, 127, 12, crema); disco(566, 126, 7, tinta);
    for (let i = 0; i < 7; i++) {
      c.save(); c.translate(835, 171); c.rotate(i * VUELTA / 7);
      trazo('#f4c448', 0, 0, 22, -16, 76, 0, 31, 16);
      c.restore();
    }
    disco(835, 171, 21, '#a6382d');
    for (let i = 0; i < 5200; i++) {
      c.fillStyle = i % 2 ? 'rgba(241,227,198,.17)' : 'rgba(53,40,31,.13)';
      c.fillRect(1024 * azar(), 384 * azar(), 11 * azar(), 4 * azar());
    }
  });
}

// Porterías de micro con tablero, aro y red. Ambos caben en el mismo lote de metal.
function porterias({ metal, red }) {
  for (const s of LADOS) {
    const punto = (x, y, z) => [s * x, y, z];
    metal.tube([punto(14, 0, -1.53), punto(14, 2.05, -1.53), punto(14, 2.05, 1.53), punto(14, 0, 1.53)], .066, 8, hueso);
    for (const d of LADOS) {
      const z = d * 1.53;
      metal.tube([punto(14, 0, z), punto(15.15, .06, z), punto(14.72, 2.05, z), punto(14, 2.05, z)], .036, 6, hierro);
      for (let y = .15; y < 1.9; y += .4) metal.tube([punto(14, y, z), punto(14, y + .2, z)], .069, 8, teja);
      red.quad(punto(14, 0, z), punto(15.15, 0, z), punto(14.72, 2, z), punto(14, 2, z), hueso, { uv: uv([0, 0, 5, 9]) });
      metal.tube([punto(14, 2.05, z), punto(14, 2.61, d * .46), punto(13, 3.16, d * .45)], .048, 6, hierro);
    }
    red.quad(punto(15.15, 0, -1.53), punto(15.15, 0, 1.53), punto(14.72, 2, 1.53), punto(14.72, 2, -1.53),
      hueso, { uv: uv([0, 0, 14, 9]) });
    metal.box(s * 14.14, 2.04, 0, .14, .15, 2.92, hierro);
    metal.box(s * 13, 3.45, 0, .15, 1.25, 1.98, hierro);
    metal.box(s * 12.913, 3.45, 0, .03, 1.12, 1.84, hueso);
    for (const d of LADOS) {
      metal.box(s * 12.89, 3.26, d * .34, .024, .52, .052, teja);
      metal.box(s * 12.89, 3.26 + d * .25, 0, .024, .054, .7, teja);
    }
    metal.box(s * 12.78, 3.04, 0, .25, .07, .16, teja);
    const aro = (a, r, y) => punto(12.48 + r * Math.sin(a), y, r * Math.cos(a));
    metal.tube(Array.from({ length: 21 }, (_, i) => aro(i * VUELTA / 20, .233, 3.05)), .022, 6, teja);
    for (let i = 0; i < 12; i++) {
      const a = i * VUELTA / 12;
      metal.tube([aro(a, .23, 3.05), aro(a + .26, .16, 2.81), aro(a, .13, 2.62)], .009, 4, hueso, { caps: false });
    }
  }
}

function graderias({ piedra, metal, red, arte }) {
  // La cámara se abre hasta 9 m. Incluso la primera fila y los bancos quedan fuera de ese radio.
  for (const s of LADOS) {
    const x = s * 17;
    piedra.box(x, .23, 0, .25, .46, 24, hueso);
    red.quad([x, .46, -12], [x, .46, 12], [x, 4.8, 12], [x, 4.8, -12], hierro, { uv: uv([0, 0, 164, 30]) });
    for (let z = -12; z <= 12; z += 4) metal.tube([[x, .43, z], [x, 4.83, z]], .054, 6, hierro);
    metal.box(x, 4.8, 0, .085, .085, 24, hierro);
    // Cerco bajo en la misma cara que las cajas del jugador. En la boca del arco lo sustituye la red.
    const fx = s * (FONDO + .045), fz = s * (BANDA + .045);
    for (const d of LADOS) {
      const a = d * 1.56, b = d * (BANDA + .045);
      metal.box(fx, .92, (a + b) / 2, .09, .09, Math.abs(b - a), hierro);
      for (let i = 1; i <= 4; i++) metal.box(fx, .45, a + (b - a) * i / 4, .09, .9, .09, hierro);
      red.quad([fx, .04, a], [fx, .04, b], [fx, .89, b], [fx, .89, a], hierro, { uv: uv([0, 0, 55, 6]) });
    }
    metal.box(0, .85, fz, 28, .09, .09, hierro);
    for (let i = -5; i <= 5; i++) metal.box(i * 2.33, .41, fz, .09, .82, .09, hierro);
    red.quad([-14, .04, fz], [14, .04, fz], [14, .82, fz], [-14, .82, fz], hierro, { uv: uv([0, 0, 180, 5]) });
    const z = s * 11.94;
    piedra.box(0, .34, z, 34, .68, .24, hueso);
    for (let i = 0; i < 4; i++) {
      const alto = .38 * (i + 1), fondo = s * (10.51 + i * .67);
      piedra.box(9 * s, alto / 2, fondo, 13, alto, .67, hueso);
      metal.box(9 * s, alto, fondo - s * .26, 12.98, .055, .14, i % 2 ? hierro : ocre);
    }
    for (const d of [2.55, 15.45]) {
      metal.tube([[s * d, .35, s * 10.4], [s * d, 1.26, s * 10.4], [s * d, 2.4, s * 12.6], [s * d, 1.53, s * 12.6]], .035, 6, hierro);
    }
    for (const xBanco of [-s * 1.2, -s * 5]) {
      for (const d of LADOS) piedra.box(xBanco + d * 1.06, .2, s * 10.98, .19, .4, .49, hueso);
      for (let i = -1; i <= 1; i++) metal.box(xBanco, .44, s * (10.98 + i * .19), 2.94, .09, .17, rgb('#98603a'));
    }
  }
  piedra.box(-11, 2.04, 12, 11.6, 4.08, .32, hueso);
  arte.quad([-5.32, .14, 11.81], [-16.68, .14, 11.81], [-16.68, 4, 11.81], [-5.32, 4, 11.81],
    [shade(hueso, .64), shade(hueso, .64), hueso, hueso], { uv: uv() });
  metal.box(-11, 4.08, 12, 11.85, .11, .51, hierro);
}

function casas({ ladrillo, metal, ventanas, azar }) {
  const ropa = ['#b0bcad', '#48637b', '#b97459', '#d8c5aa', '#a9b6bd'];
  function casa(x, z, giro, pisos, w, id) {
    // Cada fachada mira a +Z en su sistema local. Los balcones y las ropas salen hacia la placa.
    const frente = new THREE.Matrix4().makeRotationY(giro).setPosition(x, 0, z);
    metal.matrix = ladrillo.matrix = ventanas.matrix = frente;
    const h = pisos * 2.64, d = 5 + azar() * 3, pared = rgb(pick(azar, ['#efd5bf', '#c4a191', '#e4c1a4', '#d4ccc1']));
    ladrillo.box(0, h / 2, -d / 2, w, h, d, pared, { bottom: .53, skip: 'ny' });
    metal.box(0, h, -d / 2, w + .18, .16, d + .65, rgb('#928d84'));
    metal.box(0, .4, .035, w, .8, .08, rgb('#686463'));
    const tono = rgb(pick(azar, ['#748a82', '#7e685d', '#70838a', '#a99678', '#d8b295']));
    metal.box(-w / 4, 1.15, .09, w * .34, 2.3, .16, tono, { bottom: .42 });
    for (let planta = 0; planta < pisos; planta++) {
      const y = planta * 2.64;
      if (planta && id % 3 === 0) metal.box(0, y + 1.32, .03, w, 2.63, .08, tono);
      if (planta) metal.box(0, y, .08, w + .04, .14, .36, rgb('#b6b0a7'));
      for (const s of LADOS) {
        if (!planta && s === -1) continue;
        const u = w * .235 * s, r = w * (.145 + azar() * .052);
        metal.box(u, y + .72, .15, 2 * r + .13, .1, .29, hueso);
        const fila = azar() < .22 ? 3 : Math.floor(azar() * 3);
        ventanas.quad([u - r, y + .76, .14], [u + r, y + .76, .14], [u + r, y + 2.16, .14],
          [u - r, y + 2.16, .14], [1, 1, 1], { uv: uv(celdaVentana(planta ? 3 + (id % 2) * 4 : id % 3, fila)) });
      }
    }
    if (id % 2) {
      metal.box(-w * .18, h + .49, -1.5, w * .42, .98, 2, rgb('#b49981'));
      metal.tube([[w * .22, h, -1.4], [w * .22, h + 1.13, -1.4]], .67, 12, rgb('#2a4249'));
      metal.tube([[w * .22, h + 1.12, -1.4], [w * .22, h + 1.25, -1.4]], .58, 12, hierro);
    } else {
      for (const d of LADOS) metal.box(d * w * .42, h + .92, -.64, .052, 1.84, .052, hierro);
      metal.box(0, h + 1.67, -.64, w * .84, .025, .025, hierro);
      for (let i = -2; i <= 2; i++) {
        const alto = .43 + azar() * .49;
        metal.box(w * .153 * i, h + 1.68 - alto / 2, -.62, w * .127, alto, .043, rgb(pick(azar, ropa)),
          { rotation: [azar() * .24, 0, .04 * i], bottom: .69 });
      }
    }
    metal.matrix = ladrillo.matrix = ventanas.matrix = null;
  }
  // Calles abiertas en las esquinas y, al oriente, el hueco entre filas enmarca los cerros.
  for (const s of LADOS) for (let i = 0; i < 6; i++) {
    casa((i - 2.5) * 6.48, s * (20.5 + azar() * 1.4), s > 0 ? Math.PI : 0,
      1 + Math.floor(azar() * 3), 6.43, 6 + i + s * 6);
  }
  for (let i = 0; i < 5; i++) {
    casa(25 + azar(), (i - 2) * 6.5, -Math.PI / 2, 2 + i % 3, 6.45, i);
    if (i < 3) casa(-26 - azar(), -3.8 - i * 6.5, Math.PI / 2, [2, 3, 2][i], 6.44, i + 1);
  }
}

function cerros({ lejos, ventanas, azar }) {
  // Perfil en dos planos, con la loma más alta hacia -X y una pequeña torre sobre la cresta.
  for (const fondo of [false, true]) {
    const radio = fondo ? 145 : 83;
    const cima = a => (fondo ? .15 : .09) + (1 + Math.cos(a - .36)) * (fondo ? .075 : .029)
      + Math.cos(5 * a - 2) * .027 + Math.cos(13 * a + 1) * .012;
    const pie = rgb(fondo ? '#859eab' : '#909f90'), tono = rgb(fondo ? '#698792' : '#627c68');
    const relieve = Array.from({ length: 184 }, (_, i) => {
      const a = i * VUELTA / 184, x = -Math.cos(a), z = Math.sin(a);
      return [[(radio - 23) * x, -.5, (radio - 23) * z], [x * radio, radio * (cima(a) + azar() * .012), z * radio]];
    });
    for (let i = 0; i < relieve.length; i++) {
      const [a, b] = relieve[i], [d, c] = relieve[(i + 1) % relieve.length];
      lejos.quad(a, b, c, d, [pie, tono, tono, pie], { facing: [-a[0], 1, -a[2]] });
    }
    if (fondo) {
      const [x, y, z] = relieve[12][1];
      lejos.box(x, y + .86, z, 2.84, 2.2, 5.24, hueso);
      lejos.box(x, y + 2.1, z - 1.67, 1.52, 4.24, 1.42, hueso);
      lejos.frustum(x, z - 1.67, y + 4.22, y + 5.42, 1.7, 1.64, .25, .25, teja);
    }
  }
  // Viviendas escalonadas de la ladera. Las luces lejanas comparten el atlas de las ventanas cercanas.
  for (let i = 0; i < 78; i++) {
    const a = i * VUELTA / 78, x = -Math.cos(a), z = Math.sin(a);
    const m = new THREE.Matrix4().makeRotationY(a + Math.PI / 2).setPosition(66 * x, 0, 66 * z);
    lejos.matrix = ventanas.matrix = m;
    const alto = 4 + azar() * 5, w = 4.5 + azar() * 1.6;
    lejos.box(0, alto / 2, 0, w, alto, 6, rgb(pick(azar, ['#b18a76', '#978278', '#a29784', '#9b9185'])), { bottom: .55 });
    for (let y = alto - 2; y > 1; y -= 2.3) for (const s of LADOS) {
      const u = s * w / 4;
      ventanas.quad([u - .55, y, 3.04], [u + .55, y, 3.04], [u + .55, y + 1.03, 3.04],
        [u - .55, y + 1.03, 3.04], [.62, .69, .72], { uv: uv(celdaVentana(3, azar() < .31 ? 3 : 0)) });
    }
  }
  lejos.matrix = ventanas.matrix = null;
}

function arboles(grupo) {
  const ramas = new Map();
  for (const [x, z, escala, especie] of [
    [-9, 15, 1.39, 'urapan'], [-15, 16, 1.6, 'eucalipto'], [-20, -7, 1.44, 'arrayan'],
    [7, -16, 1.52, 'eucalipto'], [15, -15, 1.22, 'urapan'], [20, 8, 1.3, 'urapan'], [6, 16, 1.5, 'arrayan']
  ]) {
    const arbol = createUrbanTree(escala, { species: especie, seed: x * 14 + z });
    arbol.position.set(x, 0, z);
    arbol.updateMatrixWorld();
    arbol.traverse(m => {
      if (!m.isMesh) return;
      if (!ramas.has(m.material)) ramas.set(m.material, { base: m, piezas: [] });
      ramas.get(m.material).piezas.push(m.geometry.applyMatrix4(m.matrixWorld));
    });
  }
  // Los materiales y la máscara de profundidad pertenecen a UrbanTrees y se conservan entre salas.
  for (const [material, { base, piezas }] of ramas) {
    const m = new THREE.Mesh(mergeGeometries(piezas), material);
    m.name = base.name; m.customDepthMaterial = base.customDepthMaterial;
    m.castShadow = m.receiveShadow = true;
    grupo.add(m);
    for (const p of piezas) p.dispose();
  }
}

function alumbrado({ metal, lentes }, grupo) {
  const luces = [];
  for (const s of LADOS) {
    const x = s * 17.4, z = s * 6.6, tono = s < 0 ? '#b6dfff' : '#ffe1af';
    metal.tube([[x, 0, z], [x, 8.32, z]], .115, 8, rgb('#797d72'));
    metal.box(x, 8.16, z, .15, .12, 2.86, hierro);
    for (const d of [-1, 0, 1]) {
      metal.box(x - s * .13, 8.32, z + d * .96, .23, .61, .85, hierro);
      lentes.box(x - s * .25, 8.32, z + d * .96, .052, .48, .74, rgb(tono));
    }
    const foco = new THREE.SpotLight(tono, 0, 40, .82, .7);
    foco.position.set(x - s * .36, 8.32, z);
    foco.target.position.set(0, 0, 0);
    grupo.add(foco, foco.target);
    luces.push(foco);
  }
  return luces;
}

export function montarCancha(sala) {
  return withVisualRandom(() => {
    const grupo = new THREE.Group(), propios = new Set();
    grupo.name = 'Cancha del colibrí';
    grupo.position.z = CENTRO;
    const partes = { azar: rng(5691) };
    const materiales = new Map();
    function lote(id, nombre, opciones, sombra = false) {
      const material = opciones.isMaterial ? opciones : new THREE.MeshStandardMaterial({ vertexColors: true, ...opciones });
      materiales.set(id, { material, nombre, sombra });
      partes[id] = new MeshKit();
    }
    const hormigon = concrete(218), muros = brick(412), atlas = atlasDeVentanas();
    const suelo = placa(hormigon.map), dibujo = mural();
    const trama = lienzo(64, 64, c => {
      c.strokeStyle = '#fff'; c.lineWidth = 2.5;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(64, 64); c.moveTo(0, 64); c.lineTo(64, 0); c.stroke();
    });
    if (trama) trama.wrapS = trama.wrapT = THREE.RepeatWrapping;
    for (const mapa of [...Object.values(hormigon), ...Object.values(muros), suelo, dibujo, trama]) {
      if (mapa) propios.add(mapa);
    }
    lote('piso', 'Placa polideportiva', { map: suelo, roughness: .95 });
    lote('arte', 'Colibrí de la culata sur', { map: dibujo });
    lote('piedra', 'Gradas y muros', { ...hormigon, bumpScale: .022 }, true);
    lote('ladrillo', 'Casas del barrio', { ...muros, bumpScale: .024 }, true);
    lote('metal', 'Arcos, bancas y pasamanos', { roughness: .75 }, true);
    lote('ventanas', 'Ventanas del barrio', { map: atlas?.color ?? null, emissiveMap: atlas?.luz ?? null, emissive: '#ffffff' });
    lote('lejos', 'Lomas de oriente', { roughness: 1 });
    lote('lentes', 'Alumbrado de la cancha', new THREE.MeshBasicMaterial({ vertexColors: true }));
    lote('red', 'Malla de cerramiento', { map: trama, transparent: true, opacity: .68, side: THREE.DoubleSide,
      depthWrite: false, forceSinglePass: true });
    const plano = (w, h) => ([x, y, z], [nx, ny]) => [Math.abs(nx) > .5 ? z / w : x / w, Math.abs(ny) > .5 ? z / h : y / h];
    partes.piedra.uvOf = plano(3, 3);
    partes.ladrillo.uvOf = plano(BRICK_TILE.w, BRICK_TILE.h);
    partes.piso.quad([-18, 0, 12], [18, 0, 12], [18, 0, -12], [-18, 0, -12], [1, 1, 1], { uv: uv() });
    partes.piedra.quad([-110, -.018, 110], [110, -.018, 110], [110, -.018, -110], [-110, -.018, -110], rgb('#b1ada2'));
    porterias(partes);
    graderias(partes);
    casas(partes);
    cerros(partes);
    arboles(grupo);
    const luces = alumbrado(partes, grupo);
    for (const [id, { material, nombre, sombra }] of materiales) {
      const m = new THREE.Mesh(partes[id].geometry(), material);
      m.castShadow = sombra;
      m.receiveShadow = id !== 'lejos';
      m.name = nombre;
      grupo.add(m);
    }
    const ocultos = sala.scene.children.filter(m => m.visible && (m === sala.ground || m instanceof THREE.GridHelper));
    for (const m of ocultos) m.visible = false;
    sala.scene.add(grupo);
    function cambiarHora(hora) {
      const noche = hora < 6 || hora >= 19;
      materiales.get('ventanas').material.emissiveIntensity = noche && atlas ? .83 : 0;
      materiales.get('lentes').material.color.setScalar(noche ? 3.4 : .48);
      for (const foco of luces) {
        foco.visible = noche;
        foco.intensity = noche ? 1080 : 0;
      }
    }
    let cerrada = false;
    function dispose() {
      if (cerrada) return;
      cerrada = true;
      grupo.removeFromParent();
      for (const m of ocultos) m.visible = true;
      grupo.traverse(m => m.geometry?.dispose());
      for (const { material } of materiales.values()) material.dispose();
      for (const mapa of propios) mapa.dispose();
      for (const foco of luces) foco.dispose();
    }
    cambiarHora(sala.hour ?? 13);
    const limites = { minX: -FONDO, maxX: FONDO, minZ: CENTRO - BANDA, maxZ: CENTRO + BANDA };
    return { limites, cambiarHora, dispose };
  });
}
