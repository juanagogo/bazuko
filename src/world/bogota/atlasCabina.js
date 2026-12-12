// Textura para la vista desde el asiento. Las molduras de la calle conservan su atlas pequeño.
import * as THREE from 'three';
import { rng } from './textures.js';
import { DIAL_KMH, dialAngle } from './carUpholstery.js';

const W = 1536, H = 1024;
export const CELDA = {
  cuadro: [0, 0, 640, 288], bocina: [640, 0, 448, 184], aro: [640, 184, 560, 104],
  blanco: [1088, 0, 48, 48], flecha: [1136, 0, 64, 48], tiquete: [1088, 48, 112, 136],
  puerta: [0, 288, 768, 426], silla: [768, 288, 432, 426], consola: [1212, 0, 324, 514],
  rejilla: [1212, 520, 324, 152], bajas: [1212, 676, 52, 34], tapa: [0, 714, 1024, 310],
  guantera: [1024, 714, 512, 146], junquillo: [1024, 860, 512, 100],
};

// El origen del dibujo está arriba a la izquierda. Retraer los extremos evita
// contaminar las costuras con el texel de otra pieza al mirar de lado.
export function enCelda([x, y, w, h], u, v) {
  return [(x + 1 + u * (w - 2)) / W, 1 - (y + 1 + v * (h - 2)) / H];
}

export const GLIFOS = ['0','1','2','3','4','5','6','7','8','9',':',',','FM','AM','BOG',''];
export function glifo(uv, i, n) {
  const x = 1024 + n * 32;
  for (let k = 0; k < 4; k++) uv.setXY(i + k, (x + (k % 2 ? 31 : 1)) / W, k < 2 ? 61 / H : 3 / H);
}

function pintar(ctx) {
  const azar = rng(0xcabe3a);
  // El mismo grano fino se aplica sobre el vinilo, el cuero y la tela, a distinta intensidad.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 96;
  const t = tile.getContext('2d'), image = t.createImageData(96, 96);
  for (let i = 0; i < image.data.length; i += 4) {
    const b = azar() > .67 ? 231 : 7;
    image.data.set([b, b, b, Math.floor(azar() * 30)], i);
  }
  t.putImageData(image, 0, 0);
  const trama = ctx.createPattern(tile, 'repeat');
  const grano = (w, h, alpha = 1) => {
    ctx.fillStyle = trama;
    ctx.globalAlpha = alpha;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  };
  const celda = ([x, y, w, h], fn) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    fn(w, h);
    ctx.restore();
  };
  const degradado = (a, b, colores, horizontal = false) => {
    const g = horizontal ? ctx.createLinearGradient(a, 0, b, 0) : ctx.createLinearGradient(0, a, 0, b);
    colores.forEach((c, i) => g.addColorStop(i / (colores.length - 1), c));
    return g;
  };
  function caja(x, y, w, h, r, color) {
    ctx.fillStyle = Array.isArray(color) ? degradado(y, y + h, color) : color;
    if (r === 0) return ctx.fillRect(x, y, w, h);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }
  function disco(x, y, r, color) {
    ctx.fillStyle = Array.isArray(color) ? degradado(y - r, y + r, color) : color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function trazo(color, espesor, ...puntos) {
    ctx.lineWidth = espesor;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(puntos[0], puntos[1]);
    for (let i = 2; i < puntos.length; i += 2) ctx.lineTo(puntos[i], puntos[i + 1]);
    ctx.stroke();
  }
  function letras(s, x, y, h, color, w = 500) {
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + h + 'px Arial, sans-serif';
    ctx.fillText(s, x, y, w);
  }
  function hilo(...puntos) {
    trazo('#08090b88', 3.2, ...puntos);
    ctx.setLineDash([5.2, 3.2]);
    trazo('#aea89abf', 1.4, ...puntos);
    ctx.setLineDash([]);
  }
  const acero = ['#ebeff0','#82878b','#4a4e51','#959a9f'];
  const grafito = ['#555b62','#373d43','#23282e'];
  const marfil = '#f8f7eb', rojo = '#ff6035', sombra = '#0d1116';
  celda(CELDA.blanco, (w, h) => caja(0, 0, w, h, 0, '#fff'));
  celda(CELDA.flecha, (w, h) => {
    caja(0, 0, w, h, 0, sombra);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(4, 24); ctx.lineTo(28, 4); ctx.lineTo(28, 44); ctx.fill();
    caja(26, 16, 33, 16, 0, '#fff');
  });
  celda(CELDA.bajas, (w, h) => {
    caja(0, 0, w, h, 0, sombra);
    trazo('#fff', 3.8, 26, 6, 34, 5, 41, 6, 46, 11, 47, 18, 44, 23, 38, 26, 27, 26, 25, 20, 26, 4);
    for (const y of [5, 14, 23]) trazo('#fff', 3.8, 4, y + 6, 19, y);
  });
  celda(CELDA.cuadro, (w, h) => {
    ctx.scale(w / 128, h / 64);
    caja(0, 0, 128, 64, 0, grafito);
    caja(.5, .8, 127, 62, 8, ['#08090c','#5c6164']);
    caja(1.5, 2, 125, 60, 8, ['#090c10','#16191d','#101317']);
    for (const x of [24, 64, 104]) {
      const grande = x === 64, r = grande ? 24 : 14, y = grande ? 31 : 34;
      disco(x, y + .5, r + 1.5, '#000');
      disco(x, y, r + .9, acero);
      disco(x, y, r - .1, ['#080b0f','#22272e','#080b0f']);
      const max = grande ? DIAL_KMH : 40;
      for (let i = 0; i <= max; i += 5) {
        const a = dialAngle(i / max * DIAL_KMH), c = Math.cos(a), s = Math.sin(a);
        const mayor = i % 20 === 0, largo = r - (mayor ? 5.5 : 3.6);
        const color = (x === 24 ? i === 0 : i >= max - 5) ? rojo : marfil;
        trazo(color, mayor ? 1.15 : .59, x + largo * c, y + largo * s, x + (r - 1.6) * c, y + (r - 1.6) * s);
        if (grande && mayor) letras(i, x + 14.6 * c, y + 14.6 * s, 4.15, marfil);
      }
      if (grande) {
        letras('km/h', x, y + 6.7, 3.4, '#dae2e3');
        caja(x - 9, y + 10, 18, 4.8, .5, '#8ca49b');
        letras('1 6 7 3 4 2', x, y + 12.6, 3.7, '#0d1e1c', 16.2);
      } else {
        trazo('#000', 1.9, x + .4, y + .5, x + (x === 24 ? 5 : -3), y - 9);
        trazo(rojo, 1.1, x, y, x + (x === 24 ? 5 : -3), y - 9.8);
        letras(x === 24 ? 'E' : 'C', x - 6.3, y + 4.2, 3.6, marfil);
        letras(x === 24 ? 'F' : 'H', x + 6.3, y + 4.2, 3.6, marfil);
        letras(x === 24 ? 'L' : '°C', x, y + 8, 3.4, '#bdcdd2');
      }
      disco(x, y, grande ? 2.6 : 1.9, acero);
      disco(x, y, grande ? 1.9 : 1.3, grafito);
    }
  });
  function ventilacion(x, y, w, h) {
    caja(x, y, w, h, 8, ['#191b1e','#93989c']);
    caja(x + 2, y + 2, w - 4, h - 4, 7, '#090b0c');
    for (let i = 0; i < 4; i++) {
      caja(x + 5, y + h * (.1 + i * .214), w - 10, h * .135, 2, ['#898e8f','#464b50','#171a1c']);
    }
    caja(x + .38 * w, y + .39 * h, w * .24, .18 * h, 3, '#101418');
    caja(x + .39 * w, y + .39 * h, w * .22, .13 * h, 2, acero);
  }
  celda(CELDA.rejilla, (w, h) => {
    caja(0, 0, w, h, 0, grafito);
    ventilacion(7, 6, w - 14, h - 12);
  });
  celda(CELDA.consola, (w, h) => {
    caja(0, 0, w, h, 0, degradado(0, w, ['#111215','#50575f','#3b4046','#50575f','#111215'], true));
    for (const x of [4, 315]) caja(x, 5, 5, h - 10, 2, acero);
    for (const x of [17, 183]) ventilacion(x, 9, 124, 80);
    caja(143, 10, 38, 78, 6, '#111417');
    caja(145, 12, 34, 73, 5, grafito);
    trazo('#ff4932', 4, 150, 58, 162, 36, 174, 58, 148, 58);
    caja(13, 95, 298, 144, 4, '#06070b');
    caja(16, 98, 292, 138, 4, ['#484f55','#121519','#24282c']);
    caja(76, 105, 226, 69, 5, '#080a0e');
    caja(81, 110, 216, 59, 3, '#0c191b');
    disco(45, 140, 28, '#06080c');
    disco(45, 139, 25, acero);
    disco(45, 139, 20, grafito);
    trazo(marfil, 3, 34, 124, 39, 131);
    letras('VOL', 45, 145, 11, marfil);
    for (let i = 0; i < 6; i++) {
      const x = 21 + 47 * i;
      caja(x, 180, 45, 31, 4, '#050608');
      caja(x + 1, 181, 43, 28, 3, grafito);
      letras(i + 1, x + 22, 196, 17, marfil);
    }
    caja(75, 219, 174, 6, 3, '#050608');
    caja(19, 250, 286, 136, 12, ['#13171b','#353c42']);
    for (const x of [70, 162, 254]) {
      for (let i = 0; i <= 12; i++) {
        const a = dialAngle(i * 10), c = Math.cos(a), s = Math.sin(a);
        const color = x !== 70 ? '#bdc0c2' : i < 6 ? '#3798d7' : '#db4628';
        trazo(color, 5, x + c * 36, 311 + s * 36, x + c * 42, 311 + s * 42);
      }
      disco(x, 313, 33, '#080c11');
      disco(x, 310, 31, acero);
      disco(x, 310, 27, grafito);
      trazo(marfil, 4, x, 284, x, 294);
      letras(x === 70 ? '°C' : x === 162 ? 'A/C' : 'MAX', x, 315, 14, marfil);
    }
    caja(25, 400, 274, 95, 8, ['#13171a','#6d7377']);
    caja(30, 403, 264, 86, 7, ['#070b0f','#24282d']);
    grano(w, h, .21);
  });
  // La pantalla está dividida en seis cuadriláteros. Solo cambia su dirección
  // en el atlas al cruzar el minuto o al sintonizar otra emisora.
  GLIFOS.forEach((s, i) => celda([1024 + i * 32, 960, 32, 64], (w, h) => {
    caja(0, 0, w, h, 0, '#0c191b');
    letras(s, w / 2, i >= 12 ? 33 : 34, i >= 12 ? 23 : 46, '#e8ffff', i >= 12 ? 29 : 26);
  }));
  celda(CELDA.aro, (w, h) => {
    caja(0, 0, w, h, 0, ['#292d32','#44484c','#282c2f','#21252a','#292d32']);
    grano(w, h);
    for (const y of [10, 96]) hilo(0, y, w, y);
    for (let j = 0; j < 6; j++) for (let x = 8; x < w; x += 10) {
      disco(x + 5 * (j % 2), 29 + j * 8, 1.9, '#12171bd4');
    }
    trazo('#13161a', 3, 16, 0, 16, h);
    trazo('#747879', 1.3, 18, 0, 18, h);
  });
  celda(CELDA.bocina, (w, h) => {
    caja(0, 0, w, h, 0, grafito);
    caja(2, 4, w - 4, h - 8, 38, acero);
    caja(6, 8, w - 12, h - 16, 35, '#111417');
    caja(9, 11, w - 18, h - 22, 34, grafito);
    grano(w, h, .83);
    // Relieve de una bocina, sin marcas.
    for (const d of [2, 0]) {
      const color = d ? '#84888a' : '#16191c';
      trazo(color, 4, 194, 80 + d, 207, 80 + d, 223, 72 + d, 223, 98 + d, 207, 90 + d, 194, 90 + d, 194, 78 + d);
      for (const x of [232, 243]) trazo(color, 4, x, 76 + d, x + 6, 85 + d, x, 94 + d);
    }
    letras('S R S', 224, 138, 13, '#73777a');
    for (let i = 0; i < 2; i++) {
      const x = 46 + 356 * i;
      caja(x - 31, 45, 62, 93, 9, '#06070a');
      caja(x - 29, 47, 58, 43, 7, grafito);
      caja(x - 29, 93, 58, 43, 7, grafito);
      letras(i ? '»' : '+', x, 68, 30, marfil);
      letras(i ? '«' : '−', x, 114, 30, marfil);
    }
  });
  celda(CELDA.tapa, (w, h) => {
    caja(0, 0, w, h, 0, ['#212427','#44484f','#505458','#494c50']);
    grano(w, h, .85);
    for (const x of [105, 561]) {
      caja(x, 64, 358, 39, 10, ['#111417','#666b72']);
      caja(x + 2, 65, 354, 34, 10, '#111417');
      for (let y = 72; y < 95; y += 9) caja(x + 5, y, 348, 4, 1, '#43484d');
      for (let i = 1; i < 7; i++) caja(x + i * 50, 66, 3, 33, 0, '#383c41');
    }
    for (const x of [56, w - 56]) {
      disco(x, 119, 42, '#1b1f22');
      disco(x, 119, 40, '#44494e');
      for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) {
        if (i * i + j * j < 72) disco(x + i * 4.5, 119 + j * 4.5, 1.65, '#161819');
      }
    }
    hilo(0, h - 25, w, h - 25);
    hilo(0, h - 17, w, h - 17);
  });
  celda(CELDA.junquillo, (w, h) => {
    caja(0, 0, w, h, 0, ['#54585c','#34393f','#24282e','#272c30']);
    grano(w, h, .89);
    hilo(0, 61, w, 61);
    caja(0, 68, w, 29, 0, '#08090d');
    caja(0, 71, w, 20, 0, ['#aeb2b7', '#666d73', '#4c5053', '#8b9093']);
    for (let i = 0; i < 22; i++) {
      caja(0, 71 + azar() * 18, w, .8, 0, azar() > .5 ? '#ffffff24' : '#00000026');
    }
  });
  celda(CELDA.guantera, (w, h) => {
    caja(0, 0, w, h, 0, grafito);
    caja(8, 2, w - 16, h - 7, 14, '#13161a');
    caja(11, 6, w - 22, h - 14, 11, ['#4d535a','#262b31']);
    grano(w, h, .71);
    caja(213, 9, 86, 39, 8, ['#1c2127','#090d12']);
    caja(218, 10, 76, 19, 4, acero);
    disco(256, 19, 6, '#3b3e41');
    trazo('#090a0c', 2, 256, 15, 256, 23);
  });
  celda(CELDA.tiquete, (w, h) => {
    caja(0, 0, w, h, 0, ['#9d9284','#e9dcc0','#fbf2d8']);
    const tinta = '#3a4148';
    caja(0, 18, w, 23, 0, tinta);
    letras('BOGOTÁ D.C.', w / 2, 30, 15, '#f2ecd6');
    letras('PARQUEADERO', w / 2, 55, 12, tinta);
    letras('No. 0473', w / 2, 80, 23, tinta);
    for (let x = 10; x < 100; x += 3 + azar() * 3) caja(x, 100, 1 + azar() * 2, 21, 0, tinta);
    grano(w, h, .46);
  });
  celda(CELDA.puerta, (w, h) => {
    caja(0, 0, w, h, 0, ['#45494e','#30363d','#1c2229']);
    caja(0, 0, w, 68, 0, ['#12181e','#50575f','#363b40']);
    hilo(0, 53, w, 53);
    caja(0, 65, w, 4, 0, '#14171a');
    caja(0, 70, w, 9, 0, acero);
    caja(52, 91, 676, 124, 32, ['#191e20','#515961']);
    caja(55, 94, 670, 115, 31, ['#383d43','#4c5157','#363b3e']);
    for (let y = 104; y < 204; y += 5) {
      for (let x = 77; x < 685; x += 14) {
        trazo('#979da338', 1.7, x, y, x + 7, y - 4, x + 14, y);
      }
    }
    caja(104, 253, 432, 126, 24, ['#101519','#505760']);
    caja(108, 255, 424, 117, 24, ['#090c0f','#242b30']);
    caja(99, 307, 451, 74, 14, ['#4c5055','#22282e']);
    hilo(101, 316, 547, 316);
    disco(638, 315, 72, '#11161b');
    disco(638, 315, 69, '#34393e');
    for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
      if (i * i + j * j < 161) disco(638 + i * 5, 315 + j * 5, 1.8, '#15191d');
    }
    grano(w, h, .61);
  });
  celda(CELDA.silla, (w, h) => {
    caja(0, 0, w, h, 0, degradado(0, w,
      ['#1a1f23','#626970','#363d44','#5c646e','#525962','#5c646e','#363d44','#626970','#1a1f23'], true));
    for (let x = 96; x < w - 95; x += 8) for (let y = 0; y < h; y += 12) {
      trazo('#92979b80', 2, x, y, x + 3, y + 6, x, y + 12);
      trazo('#181c2080', 2, x + 4, y, x + 7, y + 6, x + 4, y + 12);
    }
    for (const x of [84, w - 84]) {
      hilo(x, 0, x, h);
      hilo(x + 6, 0, x + 6, h);
    }
    for (const y of [122, 295]) caja(96, y, w - 192, 15, 4, ['#070c1300','#0a0e1377','#e7e2db35']);
    grano(w, h);
  });
}

export function atlasCabina() {
  if (typeof document === 'undefined') return new THREE.Texture();
  const tela = document.createElement('canvas');
  tela.width = W; tela.height = H;
  pintar(tela.getContext('2d'));
  const mapa = new THREE.CanvasTexture(tela);
  mapa.name = 'Interior desde el asiento';
  mapa.colorSpace = THREE.SRGBColorSpace;
  mapa.anisotropy = 4;
  return mapa;
}
