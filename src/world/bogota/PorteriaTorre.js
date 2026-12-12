import * as THREE from 'three';
import { MeshKit, rgb, shade } from './MeshKit.js';
import { withVisualRandom } from './VisualRandom.js';
import { rng } from './textures.js';
import { matera } from './MaterasTorre.js';
import { patchSunFieldShader } from './SunFieldShader.js';

// Una lámina para las veinte torres. La máscara de luz solo da brillo al interior,
// las letras y las luminarias. Los herrajes y la piedra de la calle quedan a oscuras.
const NOMBRES = ['LAS ACACIAS', 'SAN DIEGO', 'LA ALAMEDA', 'LA VIRREINA',
  'SAN MARTÍN', 'LOS CEDROS', 'EL RETIRO', 'LA SABANA', 'EL CAMPÍN', 'LA LINDA',
  'LAS NIEVES', 'LA MERCED', 'EL VERGEL', 'LOS ANDES', 'ALBORADA', 'LAS AGUAS'];
const materiales = new WeakMap();
const UV = (x, y, w, h) => [(x + 2) / 1024, 1 - (y + h - 2) / 512, (x + w - 2) / 1024, 1 - (y + 2) / 512];
const MURO = UV(0, 0, 512, 384), PIEDRA = UV(512, 0, 256, 256), MADERA = UV(768, 0, 256, 256);
const CASILLEROS = UV(512, 256, 256, 128), CITOFONO = UV(768, 256, 128, 128);
const MATE = UV(910, 280, 34, 40), BOMBILLO = UV(976, 280, 34, 40);

function textura(luz) {
  if (typeof globalThis.document?.createElement !== 'function') return null;
  const canvas = document.createElement('canvas');
  const escala = luz ? .5 : 1;
  canvas.width = 1024 * escala;
  canvas.height = 512 * escala;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;
  ctx.scale(escala, escala);
  const rect = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  rect(luz ? '#000' : '#fff', 0, 0, 1024, 512);
  // La luz indirecta cae desde la garganta de la placa y se pierde hacia el piso.
  const tono = ctx.createLinearGradient(0, 0, 0, 384);
  tono.addColorStop(0, luz ? '#d6904c' : '#caa17c');
  tono.addColorStop(.12, luz ? '#c48c51' : '#ffeed1');
  tono.addColorStop(1, luz ? '#392819' : '#7e7363');
  rect(tono, 0, 0, 512, 384);
  if (luz) rect('#fff4d5', 960, 256, 64, 128);
  else {
    for (let x = 0; x < 512; x += 64) rect('#36261644', x, 0, 2, 384);
    rect('#d7d2ca', 512, 0, 256, 256);
    for (let y = 0; y < 256; y += 48) {
      rect('#494236', 512, y, 256, 2);
      rect('#faf3e0', 512, y + 2, 256, 1);
    }
    const r = rng(42532);
    for (let x = 768; x < 1024; x += 16) {
      rect(r() < .5 ? '#a15935' : '#874129', x, 0, 16, 256);
      rect('#472c21', x, 0, 3, 256);
      rect('#cd8e58', x + 3, 0, 1, 256);
    }
    for (let i = 0; i < 5200; i++) {
      const x = 512 + r() * 512, y = r() * 256;
      rect(r() < .5 ? '#12082220' : '#ffe6c626', x, y, 1.5, Math.min(256 - y, x < 768 ? 1.5 : r() * 56));
    }
    for (let x = 512; x < 768; x += 64) for (let y = 256; y < 384; y += 32) {
      rect('#37291f', x, y, 64, 32);
      rect('#ae8e60', x + 1, y + 2, 61, 28);
      rect('#3d332c', x + 8, y + 6, 45, 4);
      rect('#ede7d2', x + 8, y + 17, 24, 8);
      rect('#473d34', x + 48, y + 16, 6, 6);
    }
    rect('#2b3435', 768, 256, 128, 128);
    for (let y = 265; y < 296; y += 6) rect('#899291', 780, y, 104, 2);
    for (let x = 784; x < 874; x += 32) for (let y = 304; y < 380; y += 19) rect('#c6c9bf', x, y, 24, 12);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 20px Georgia, serif';
  NOMBRES.forEach((nombre, i) => {
    const x = i % 4 * 256, y = 384 + Math.floor(i / 4) * 32;
    rect(luz ? '#000' : '#20302f', x, y, 256, 32);
    ctx.fillStyle = luz ? '#ffba72' : '#ffe0a6';
    ctx.fillText(nombre, x + 128, y + 17);
  });
  const mapa = new THREE.CanvasTexture(canvas);
  mapa.colorSpace = THREE.SRGBColorSpace;
  mapa.anisotropy = 4;
  mapa.name = luz ? 'Luz de porterías' : 'Piedra, madera y avisos de porterías';
  return mapa;
}

// El reflejo del paño llega también a lo que se ve detrás, en una sola pasada opaca.
// La normal del vidrio en el mundo se guarda aparte de las normales de los muebles
// para que al caminar no se rompa el reflejo en el borde del mostrador.
class VidrioPorteria extends THREE.MeshStandardMaterial {
  onBeforeCompile(shader) {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 vidrio; varying vec2 vVidrio;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVidrio = vidrio;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vVidrio;')
      .replace('#include <opaque_fragment>', `
        #ifdef USE_ENVMAP
          if (dot(vVidrio, vVidrio) > .5) {
            vec3 nCristal = mat3(viewMatrix) * vec3(vVidrio.x, 0., vVidrio.y);
            float incidencia = saturate(abs(dot(geometryViewDir, nCristal)));
            float fresnel = .065 + .64 * pow4(1. - incidencia);
            vec3 reflejo = getIBLRadiance(geometryViewDir, nCristal, .13);
            outgoingLight = mix(outgoingLight * vec3(.89, .95, .97), reflejo, fresnel);
          }
        #endif
        #include <opaque_fragment>`);
    patchSunFieldShader(shader);
  }
}

function materialPorteria(paleta) {
  if (!materiales.has(paleta)) {
    const m = new VidrioPorteria({ map: textura(false), roughness: .73, vertexColors: true,
      emissiveMap: textura(true), emissiveIntensity: 0, emissive: '#ffffff' });
    m.name = 'Porterías del centro';
    m.userData.windowGlow = m.emissiveMap ? 1.15 : 0;
    m.userData.batchAttributes = ['color', 'vidrio'];
    materiales.set(paleta, m);
  }
  return materiales.get(paleta);
}

const GIRO = { 0: Math.PI / 2, 1: -Math.PI / 2, 4: 0, 5: Math.PI };
const METAL = rgb('#32403e'), ORO = rgb('#cfaa6e'), CLARO = rgb('#efead6'), BLANCO = [1, 1, 1];
const PERFIL = { skip: 'nzpyny', bottom: .58 };

// La cara baja del cascarón permanece entera para el corte isométrico. Se recorta
// la pared alta hasta el dintel sin estirar las ventanas ni tocar el plano físico.
function abrirFrente(geometry, alto) {
  const { position, uv } = geometry.attributes;
  const bajo = position.getY(2), cima = position.getY(0);
  const fraccion = (alto - bajo) / (cima - bajo);
  for (const i of [2, 3]) {
    position.setY(i, alto);
    uv.setY(i, THREE.MathUtils.lerp(uv.getY(i), uv.getY(i - 2), fraccion));
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

/** Portería acristalada. El mostrador, los casilleros y el ascensor se ven en planos
 * distintos al andar. Los laterales en chaflán impiden que dos porterías se crucen. */
export function armarPorteria(wall, face, plan, alto, paleta) {
  const ancho = face < 2 ? plan.depth : plan.width;
  const plano = (face < 2 ? plan.width : plan.depth) / 2;
  abrirFrente(wall.children[0].geometry, 2.92);
  const lote = new MeshKit();
  lote.matrix = new THREE.Matrix4().makeRotationY(GIRO[face]).multiply(new THREE.Matrix4().makeTranslation(0, 0, plano));
  const panel = (x, y, z, w, h, c, [l, b, r, t] = MATE) => {
    const a = x - w / 2, d = x + w / 2;
    lote.quad([a, y, z], [d, y, z], [d, y + h, z], [a, y + h, z], c, { uv: [[l, b], [r, b], [r, t], [l, t]] });
  };
  const caja = lote.box.bind(lote);
  lote.uvOf = () => [MATE[0], MATE[1]];
  const fin = ancho / 2, fondo = ancho > 10 ? 2 : 1.4, interior = fin - fondo - .3;
  const lado = plan.seed & 2 ? -1 : 1, i = (plan.seed >>> 9) % NOMBRES.length;
  const residencial = plan.design === 'ladrillo-balcones' || plan.design === 'concreto-bandas';
  const piedra = residencial ? rgb('#d2c1a0') : rgb('#acaea9');
  const marco = residencial ? rgb('#503729') : METAL;
  panel(0, .65, -fondo, interior * 2, 2.32, BLANCO, MURO);
  const esquina = fin - .25;
  for (const s of [-1, 1]) {
    const a = [s * esquina, .65, 0], b = [s * interior, .65, -fondo];
    const [l, bajo, d, t] = s === lado ? MADERA : MURO;
    lote.quad(a, b, [b[0], 2.97, b[2]], [a[0], 2.97, a[2]], [shade(piedra,.42), CLARO, BLANCO, piedra],
      { facing: [-s, 0, 0], uv: [[l, bajo], [d, bajo], [d, t], [l, t]] });
  }
  for (const y of [.66, 2.93]) {
    lote.quad([-esquina, y, 0], [esquina, y, 0], [interior, y, -fondo], [-interior, y, -fondo],
      y < 1 ? rgb('#746c61') : CLARO, { facing: [0, y < 1 ? 1 : -1, 0] });
  }
  // Ascensor de dos hojas, casilleros de latón, recepción con pantalla y luz de trabajo.
  const asc = -lado * interior * .47, mesa = lado * interior * .45;
  caja(asc, 1.68, -fondo + .05, 1.55, 2.04, .12, METAL, { skip: 'nzny' });
  for (const s of [-1, 1]) {
    panel(asc + s * .35, .66, -fondo + .12, .68, 1.96, [METAL, METAL, CLARO, CLARO]);
    caja(s * interior * .48, 2.89, -fondo * .48, 1.28, .055, .34, CLARO, { skip: 'py' });
    panel(s * interior * .48, 2.863, -fondo * .48 + .174, 1.23, .045, BLANCO, BOMBILLO);
  }
  panel(asc, 2.71, -fondo + .02, .24, .095, BLANCO, BOMBILLO);
  panel(asc, .66, -fondo + .14, 1.41, .055, ORO);
  panel(asc + lado * .92, 1.45, -fondo + .021, .12, .28, METAL);
  panel(asc + lado * .92, 1.59, -fondo + .025, .06, .05, BLANCO, BOMBILLO);
  panel(mesa, 1.65, -fondo + .01, 1.72, .86, BLANCO, CASILLEROS);
  caja(mesa, .925, -.76, 1.94, .53, .57, marco, PERFIL);
  panel(mesa, .66, -.47, 1.94, .53, BLANCO, MADERA);
  caja(mesa, 1.205, -.76, 2.04, .07, .64, CLARO, { skip: 'ny', bottom: .55 });
  caja(mesa, 1.35, -.83, .08, .22, .08, METAL, PERFIL);
  caja(mesa, 1.54, -.83, .61, .34, .05, METAL, { bottom: .42 });
  // Una matera en la sala de espera, apartada del ascensor y del paso de la puerta.
  const sitio = -lado * (fin - 1.53);
  matera(lote, sitio, .662, -.63, .49, 1.53, rng(plan.seed ^ face));
  if (ancho > 10) {
    const banca = -lado * 3.31;
    caja(banca, .92, -1.34, 1.26, .49, .51, marco, { skip: 'nzny', bottom: .53 });
    caja(banca, 1.32, -1.55, 1.28, .41, .13, piedra, { skip: 'nzny', bottom: .44 });
    caja(banca, 1.14, -1.31, 1.28, .11, .51, piedra, { skip: 'nzny', bottom: .67 });
  }
  const interiorHasta = lote.vertexCount;
  // Umbral, postes, puertas de dos hojas con tiradores y bandas de seguridad sobre el vidrio.
  const placa = UV(i % 4 * 256, 384 + Math.floor(i / 4) * 32, 256, 32);
  caja(0, 2.735, -.02, ancho, .43, .18, marco, { skip: 'nzpy' });
  panel(0, 2.54, .082, 2.95, .37, BLANCO, placa);
  for (const s of [-1, 1]) {
    const centro = s * (fin + 2.1) / 2, largo = fin - 2.1;
    caja(s * (fin - .13), alto / 2, -.04, .26, alto, .19, piedra, PERFIL);
    caja(s * 1.75, 1.29, -.043, .72, 2.58, .24, piedra, PERFIL);
    panel(s * 1.75, .06, .081, .72, 2.48, piedra, residencial ? MADERA : PIEDRA);
    panel(centro, .06, .051, largo, .59, piedra, PIEDRA);
    caja(centro, .654, -.018, largo, .076, .21, marco, { skip: 'nzpxnx' });
    for (const u of [-.18, .18]) caja(centro + u * largo, 1.59, 0, .061, 1.88, .089, marco, PERFIL);
    caja(s * 1.38, 1.31, -.028, .09, 2.5, .16, marco, PERFIL);
    caja(s * .12, 1.26, .068, .036, .56, .04, ORO, { bottom: .6 });
    for (const y of [1.03, 1.49]) caja(s * .12, y, 0, .04, .04, .116, ORO, { skip: 'pznz' });
  }
  panel(-1.75, 1.28, .089, .29, .35, BLANCO, CITOFONO);
  caja(0, 1.29, .001, .055, 2.54, .068, marco, PERFIL);
  caja(0, .648, .015, 2.77, .08, .068, marco, { skip: 'nzpxnx' });
  for (const y of [1.25, 1.33]) panel(0, y, -.018, ancho - .44, .032, CLARO);
  const mesh = withVisualRandom(() => new THREE.Mesh(lote.geometry(), materialPorteria(paleta)));
  const vidrio = new Int8Array(lote.vertexCount * 2);
  const giro = lote.matrix.elements;
  for (let v = 0; v < interiorHasta; v++) {
    vidrio[v * 2] = Math.round(giro[8]);
    vidrio[v * 2 + 1] = Math.round(giro[10]);
  }
  mesh.geometry.setAttribute('vidrio', new THREE.BufferAttribute(vidrio, 2));
  mesh.castShadow = mesh.receiveShadow = mesh.userData.visualOnly = true;
  mesh.name = 'Portería de ' + NOMBRES[i];
  wall.add(mesh);
}
