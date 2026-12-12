import * as THREE from 'three';
import { ITEMS } from '../../data/items.js';
import { cop } from '../../utils/money.js';
import { azarPropio, lienzo } from './concretoViaducto.js';

const W = 1024, H = 512;
const BLANCO = '#fff4d7', AMARILLO = '#ffbd2b', AZUL = '#073746', ROJO = '#ae3027';
const COLORES = {
  acero: '#98a2a4', aluminio: '#d7d8ca', hierro: '#394047', caucho: '#202427',
  esmalte: '#b73c2d', vino: '#732920', petroleo: '#145160', azul: '#29689b',
  amarillo: '#e6a735', hueso: '#d7cdb7', borde: '#766548', concreto: '#88877c',
  luz: '#fffee1', marfil: '#eee9d7', naranja: '#df6a2e', sombra: '#10191c'
};
const ZONAS = {
  letrero: [0, 0, 512, 96], pago: [512, 0, 512, 96],
  ingreso: [0, 96, 512, 96], aviso: [512, 96, 256, 96], placa: [768, 96, 256, 96],
  tablero: [0, 192, 512, 320], gavetas: [512, 192, 256, 192], muro: [768, 192, 256, 192],
  rodillo: [640, 384, 64, 128], lija: [704, 384, 64, 64], base: [704, 448, 64, 64],
  lata: [768, 384, 128, 128], libreta: [896, 384, 128, 128]
};
Object.keys(COLORES).forEach((nombre, i) => {
  ZONAS[nombre] = [512 + (i % 4) * 32, 384 + Math.floor(i / 4) * 32, 32, 32];
});
export const UV_TALLER = Object.fromEntries(Object.entries(ZONAS).map(([nombre, [x, y, w, h]]) =>
  [nombre, [(x + 3) / W, 1 - (y + h - 3) / H, (w - 6) / W, (h - 6) / H]]));

function texto(c, s, x, y, size, color, width) {
  c.fillStyle = color;
  c.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(s, x, y, width);
}

function circulo(c, x, y, r, color) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.fill();
}

function llave(c, x, y, angulo, largo, ancho, tinta, fondo) {
  c.save();
  c.translate(x, y);
  c.rotate(angulo);
  c.fillStyle = tinta;
  c.fillRect(-ancho * .38, 0, ancho * .76, largo);
  circulo(c, 0, 0, ancho, tinta);
  c.fillStyle = fondo;
  c.fillRect(-ancho * .59, -ancho - 1, ancho * 1.18, ancho * 1.3);
  circulo(c, 0, largo, ancho * .88, tinta);
  circulo(c, 0, largo, ancho * .46, fondo);
  c.restore();
}

function rotulos(c) {
  c.fillStyle = AZUL; c.fillRect(0, 0, W, 192);
  c.fillStyle = AMARILLO; c.fillRect(0, 96, 512, 96);
  circulo(c, 54, 48, 38, AMARILLO);
  llave(c, 70, 32, Math.PI / 4, 45, 12, AZUL, AMARILLO);
  texto(c, 'TALLER', 300, 52, 88, BLANCO, 368);
  c.fillStyle = AMARILLO; c.fillRect(530, 11, 476, 4);
  texto(c, '1 CHATARRA  O  ' + cop(ITEMS.chatarra.value), 768, 41, 43, BLANCO, 475);
  texto(c, 'SIN BAJARSE DEL CARRO', 768, 76, 23, AMARILLO, 464);
  texto(c, 'TALLER', 224, 148, 82, AZUL, 392);
  c.fillStyle = AZUL; c.fillRect(448, 113, 16, 40);
  c.beginPath(); c.moveTo(421, 143); c.lineTo(491, 143); c.lineTo(456, 178); c.fill();
  c.fillStyle = BLANCO; c.fillRect(512, 96, 256, 96);
  texto(c, 'LATONERÍA', 640, 129, 36, AZUL, 233);
  texto(c, 'Y PINTURA', 640, 168, 35, ROJO, 233);
  c.fillStyle = AMARILLO; c.fillRect(768, 96, 256, 96);
  texto(c, 'CL. 9  # 8 - 46', 896, 137, 37, '#242322', 233);
  texto(c, 'BOGOTÁ  D. C.', 896, 171, 17, '#242322', 220);
}

function banco(c) {
  c.save(); c.translate(0, 192);
  const fondo = '#27444a';
  c.fillStyle = fondo; c.fillRect(0, 0, 512, 320);
  for (let x = 8; x < 512; x += 13) for (let y = 8; y < 320; y += 13) {
    circulo(c, x, y + 1, 2, '#627877');
    circulo(c, x, y, 2, '#101b1e');
  }
  c.shadowOffsetY = 4; c.shadowBlur = 3; c.shadowColor = '#10161a';
  for (let i = 0; i < 7; i++) {
    const x = 34 + 39 * i, largo = 170 - i * 15;
    llave(c, x, 49, .03, largo, 15 - i * .96, '#ced3c9', fondo);
    texto(c, String(21 - 2 * i), x, 18, 13, BLANCO, 31);
  }
  for (let i = 0; i < 5; i++) {
    const x = 325 + i * 36;
    c.fillStyle = '#cfcec0'; c.fillRect(x - 3, 55, 6, 85 + 5 * i);
    c.fillStyle = i % 2 ? '#db502e' : '#d9a13d'; c.fillRect(x - 9, 32, 18, 58);
    c.fillStyle = '#342f29'; c.fillRect(x - 9, 55, 18, 7);
  }
  c.fillStyle = '#96a6ab'; c.fillRect(299, 90, 200, 10);
  for (let i = 0; i < 10; i++) {
    const x = 22 + i * 26;
    c.fillStyle = '#bcc8c7'; c.fillRect(x, 262 - i * 3, 22, 33 + i * 3);
    c.fillStyle = '#73878e'; c.fillRect(x, 275, 22, 6);
  }
  c.fillStyle = '#a9572b'; c.fillRect(292, 234, 181, 14);
  c.fillStyle = '#ccd5cd'; c.fillRect(435, 199, 29, 84);
  c.fillStyle = '#748488'; c.fillRect(426, 193, 47, 16);
  c.restore();
}

function acabados(c) {
  for (const [nombre, tono] of Object.entries(COLORES)) {
    c.fillStyle = tono; c.fillRect(...ZONAS[nombre]);
  }
  c.fillStyle = '#141f22'; c.fillRect(...ZONAS.gavetas);
  for (let i = 0; i < 4; i++) {
    c.fillStyle = '#a83322'; c.fillRect(517, 197 + i * 46, 246, 42);
    c.fillStyle = '#521e13'; c.fillRect(531, 215 + i * 46, 213, 6);
    c.fillStyle = '#c7c6b7'; c.fillRect(532, 211 + i * 46, 212, 5);
  }
  c.fillStyle = '#878370'; c.fillRect(...ZONAS.muro);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) {
    c.fillStyle = j < 3 ? '#d9cfad' : j === 3 ? '#ce9639' : '#43676b';
    c.fillRect(769 + i * 32, 193 + j * 32, 31, 31);
  }
  for (let i = 0; i < 8; i++) {
    c.fillStyle = '#3d484a'; c.fillRect(640, 384 + i * 16, 64, 16);
    c.fillStyle = '#829194'; c.fillRect(640, 384 + i * 16, 64, 11);
    c.fillStyle = '#bcc0b9'; c.fillRect(640, 384 + i * 16, 64, 3);
  }
  c.fillStyle = AMARILLO; c.fillRect(...ZONAS.lija);
  c.fillStyle = ROJO; c.fillRect(704, 394, 64, 23);
  texto(c, 'LIJA', 736, 406, 17, BLANCO, 46);
  texto(c, 'P 400', 736, 431, 12, AZUL, 44);
  c.fillStyle = AZUL; c.fillRect(...ZONAS.base);
  c.fillStyle = BLANCO; c.fillRect(704, 461, 64, 23);
  texto(c, 'BASE', 736, 473, 18, AZUL, 52);
  texto(c, 'GRIS', 736, 496, 12, AMARILLO, 48);
  c.fillStyle = BLANCO; c.fillRect(...ZONAS.lata);
  c.fillStyle = ROJO; c.fillRect(768, 384, 128, 32);
  c.fillStyle = AZUL; c.fillRect(768, 468, 128, 44);
  texto(c, 'ESMALTE', 832, 443, 24, AZUL, 114);
  texto(c, 'AUTOMOTOR', 832, 488, 14, BLANCO, 106);
  c.fillStyle = '#fff4cd'; c.fillRect(...ZONAS.libreta);
  texto(c, 'ORDEN DE TRABAJO', 960, 402, 10, AZUL, 111);
  for (let i = 0; i < 8; i++) {
    c.fillStyle = '#8aa5a4'; c.fillRect(904, 416 + i * 11, 111, 1);
  }
}

/** Un mismo atlas ilumina los letreros y conserva el tono de los objetos bajo techo. */
export function atlasTaller() {
  const hoja = lienzo(W, H);
  if (!hoja) return null;
  const { canvas, ctx } = hoja, azar = azarPropio(0x2591ca);
  rotulos(ctx);
  banco(ctx);
  acabados(ctx);
  for (let i = 0; i < 6200; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(38,25,12,.12)' : 'rgba(245,222,172,.1)';
    ctx.fillRect(azar() * W, azar() * H, 1 + 3 * azar(), 1.3);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'Taller de la Calle 9';
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
