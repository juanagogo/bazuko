// src/world/bogota/ZoneTextures.js
// Texturas de los barrios del oriente, generadas una sola vez y compartidas por todas las casas.
// El muro, el adoquín y los detalles viven en hojas únicas: una sola textura y un solo material
// por sector, en vez de una fachada por casa. Sin DOM quedan vacías las texturas que usan lienzo.
import * as THREE from 'three';
import { rng } from './textures.js';
import { paintHomeTextures } from './EastHouseTextures.js';
import { paintCobblestoneMaps } from './CobblestoneMaps.js';
import { plazaFlagstoneMaps } from './FlagstoneMaps.js';

const hasCanvas = () => typeof document !== 'undefined' && typeof document.createElement === 'function';
const cache = new Map();

function makeCanvas(w, h) {
  if (!hasCanvas()) return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext?.('2d');
  return ctx ? { c, ctx, w, h } : null;
}

function asTexture(canvas, { srgb = true } = {}) {
  const texture = canvas ? new THREE.CanvasTexture(canvas.c) : new THREE.Texture();
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

const once = (key, build) => {
  if (!cache.has(key)) cache.set(key, build());
  return cache.get(key);
};
/** Al cerrar el distrito sus mapas se liberan: una partida nueva debe volver a crearlos. */
export function forgetZoneTextures() { cache.clear(); }

const gray = value => `rgb(${value},${value},${value})`;
const lerp = (a, b, t) => a + (b - a) * t;
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round((n >> 16 & 255) * f)), g = Math.min(255, Math.round((n >> 8 & 255) * f)), b = Math.min(255, Math.round((n & 255) * f));
  return `rgb(${r},${g},${b})`;
}

// Mancha blanda que da la vuelta en U para que la franja repita sin costuras.
function blot(ctx, w, cx, cy, rx, ry, color, x0 = 0) {
  for (const dx of [-w, 0, w]) {
    const px = cx + dx;
    if (px + rx < x0 || px - rx > x0 + w) continue;
    ctx.save(); ctx.translate(px, cy); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * .1, 0, 0, rx);
    g.addColorStop(0, color); g.addColorStop(1, color.replace(/,[^,]+\)$/, ',0)'));
    ctx.fillStyle = g; ctx.fillRect(-rx, -rx, rx * 2, rx * 2); ctx.restore();
  }
}

/** Adoquín de piedra. La textura cubre 2,6 × 2,6 m y repite en las UV de la calzada. */
export function cobblestones() {
  return once('adoquin', () => {
    const size = 1024, surfaces = Array.from({ length: 3 }, () => makeCanvas(size, size));
    const pixels = surfaces.map(surface => surface?.ctx.createImageData?.(size, size));
    if (pixels.every(Boolean)) {
      paintCobblestoneMaps(size, ...pixels.map(image => image.data));
      surfaces.forEach(({ ctx }, index) => ctx.putImageData(pixels[index], 0, 0));
    }
    const [color, height, roughness] = surfaces;
    return { map: asTexture(color), bumpMap: asTexture(height, { srgb: false }), roughnessMap: asTexture(roughness, { srgb: false }), metersPerTile: 2.6 };
  });
}

/** Piedra transitada de la plaza, con absorción en el canal rojo del mapa de rugosidad. */
export function plazaFlagstones() {
  return once('losas:plaza', () => ({ ...plazaFlagstoneMaps(1024, rng(5581)), metersPerTile: 6 }));
}

/** Piedra de los andenes angostos y la sillería; cubre seis metros por lado. */
export function flagstones(seed = 3381, { tint = '#8f8878', slabW = 170, slabH = 108 } = {}) {
  return once(`losas:${seed}:${tint}`, () => {
    const s = 1024, a = makeCanvas(s, s), b = makeCanvas(s, s), c = makeCanvas(s, s);
    if (!a) return { map: asTexture(null), bumpMap: asTexture(null, { srgb: false }), roughnessMap: asTexture(null, { srgb: false }), metersPerTile: 6 };
    const r = rng(seed);
    a.ctx.fillStyle = shade(tint, .6); a.ctx.fillRect(0, 0, s, s);
    b.ctx.fillStyle = '#585858'; b.ctx.fillRect(0, 0, s, s);
    c.ctx.fillStyle = '#e8e8e8'; c.ctx.fillRect(0, 0, s, s);
    const rows = Math.round(s / slabH);
    const rowHeight = s / rows;
    for (let row = 0; row < rows; row++) {
      const count = Math.round(s / slabW), width = s / count, off = row % 2 ? width / 2 : 0;
      for (let i = -1; i <= count; i++) {
        const x = i * width + off, y = row * rowHeight;
        const f = .93 + r() * .15, warm = r();
        a.ctx.fillStyle = shade(tint, f);
        a.ctx.fillRect(x + 2.5, y + 2.5, width - 5, rowHeight - 5);
        if (warm < .25) { a.ctx.fillStyle = 'rgba(110,84,58,.08)'; a.ctx.fillRect(x + 2.5, y + 2.5, width - 5, rowHeight - 5); }
        b.ctx.fillStyle = gray(150 + Math.floor(r() * 26));
        b.ctx.fillRect(x + 2.5, y + 2.5, width - 5, rowHeight - 5);
        b.ctx.fillStyle = 'rgba(255,255,255,.14)'; b.ctx.fillRect(x + 3, y + 3, width - 6, 2);
        c.ctx.fillStyle = gray(165 + Math.floor(r() * 45));
        c.ctx.fillRect(x + 2.5, y + 2.5, width - 5, rowHeight - 5);
      }
    }
    for (let i = 0; i < 30000; i++) {
      const t = r();
      a.ctx.fillStyle = t < .5 ? 'rgba(35,32,26,.11)' : 'rgba(235,228,210,.08)';
      const d = .6 + r() * 1.4;
      a.ctx.fillRect(r() * s, r() * s, d, d);
    }
    for (let i = 0; i < 12; i++) blot(a.ctx, s, r() * s, r() * s, 60 + r() * 150, 40 + r() * 100, r() < .6 ? 'rgba(46,42,34,.2)' : 'rgba(150,140,118,.12)');
    return { map: asTexture(a), bumpMap: asTexture(b, { srgb: false }), roughnessMap: asTexture(c, { srgb: false }), metersPerTile: 6 };
  });
}

/** Medidas del muro colonial: ocho franjas de 7 m de alto y 28 m de largo cada una. */
export const WALL_SHEET = Object.freeze({ strips: 8, stripMeters: 7, uMeters: 28 });
const WALL_COLORS = Object.freeze([
  // [pared, zócalo]
  ['#e8e0cd', '#3f4a42'], // blanco manchado, zócalo verde botella
  ['#e2cfa2', '#5a3b2a'], // crema, zócalo café
  ['#d09a4f', '#3b342c'], // ocre
  ['#a84f38', '#2e2a26'], // almagre
  ['#4d6f99', '#2b2f36'], // añil
  ['#d9d5c6', '#7a3a2a'], // blanco con zócalo almagre
  ['#7f9671', '#39402f'], // verde viejo
  ['#c78d79', '#42332d']  // rosa viejo
]);
export const WALL_STRIP_COUNT = WALL_COLORS.length;

/** Muro encalado con franjas de color: zócalo pintado, humedad, chorreados y pañete caído. */
export function colonialWallSheet() {
  return once('muro-colonial', () => {
    const W = 1024, H = 2048, sh = H / WALL_SHEET.strips;
    const a = makeCanvas(W, H), b = makeCanvas(W, H);
    if (!a) return { map: asTexture(null), bumpMap: asTexture(null, { srgb: false }) };
    const r = rng(9101), pm = sh / WALL_SHEET.stripMeters;
    WALL_COLORS.forEach(([wall, plinth], strip) => {
      const y1 = H - strip * sh, y0 = y1 - sh;
      const X = a.ctx, B = b.ctx;
      X.save(); X.beginPath(); X.rect(0, y0, W, sh); X.clip();
      B.save(); B.beginPath(); B.rect(0, y0, W, sh); B.clip();
      X.fillStyle = wall; X.fillRect(0, y0, W, sh);
      B.fillStyle = '#868686'; B.fillRect(0, y0, W, sh);
      // Capas de cal: parches grandes de tono distinto, muy tenues.
      for (let i = 0; i < 34; i++) {
        const x = r() * W, y = y0 + r() * sh, rad = 30 + r() * 120;
        X.globalAlpha = 1;
        blot(X, W, x, y, rad, rad * (.35 + r() * .6), r() < .5 ? 'rgba(255,250,235,.1)' : 'rgba(74,62,44,.09)');
      }
      // Grano del pañete, en color y en relieve.
      for (let i = 0; i < 16000; i++) {
        const x = r() * W, y = y0 + r() * sh, d = .6 + r() * 1.5;
        X.fillStyle = r() < .5 ? 'rgba(50,42,30,.07)' : 'rgba(255,250,235,.07)'; X.fillRect(x, y, d, d);
        B.fillStyle = r() < .5 ? '#7a7a7a' : '#949494'; B.fillRect(x, y, d, d);
      }
      // La pintura escurre desde el alero en dos o tres hilos irregulares.
      const patina = rng(4723 + strip);
      // Chorreados bajo el alero y bajo la línea del entrepiso.
      for (const top of [3.25, 6.35]) {
        const yt = y1 - top * pm;
        const band = X.createLinearGradient(0, yt, 0, yt + .55 * pm);
        band.addColorStop(0, 'rgba(36,30,24,.42)'); band.addColorStop(1, 'rgba(36,30,24,0)');
        X.fillStyle = band; X.fillRect(0, yt, W, .55 * pm);
        for (let i = 0; i < 26; i++) {
          const x = r() * W, len = (.5 + r() * 1.6) * pm, width = 1.5 + r() * 3;
          for (let k = 0; k < 3; k++) {
            const px = x + (patina() - .5) * width * 3, run = (.28 + patina() * .72) * len;
            const g = X.createLinearGradient(0, yt, 0, yt + run);
            g.addColorStop(0, 'rgba(46,37,20,.2)'); g.addColorStop(1, 'rgba(46,37,20,0)');
            X.fillStyle = g;
            X.beginPath(); X.moveTo(px, yt); X.lineTo(px + width * .85, yt);
            X.lineTo(px + width * .4, yt + run); X.closePath(); X.fill();
          }
        }
      }
      // Pañete caído, casi siempre cerca del andén: desportillado, sin formas redondas ni borde parejo.
      for (let i = 0; i < 6; i++) {
        const low = r() < .8;
        const x = r() * W, y = low ? y1 - (.95 + r() * 1.1) * pm : y0 + r() * sh * .6;
        const w = (.1 + r() * .34) * pm, h = (.05 + r() * .16) * pm;
        const pr = rng(r() * 1e9 >>> 0), points = [];
        const sides = 16 + Math.floor(pr() * 8);
        for (let k = 0; k < sides; k++) {
          const t = k / sides * Math.PI * 2, jag = .28 + pr() * pr() * 1.05;
          points.push([x + Math.cos(t) * w * jag, y + Math.sin(t) * h * jag]);
        }
        const path = ctx => { ctx.beginPath(); points.forEach(([px, py], k) => k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.closePath(); };
        path(X); X.fillStyle = 'rgba(137,112,86,.62)'; X.fill();
        X.strokeStyle = 'rgba(46,38,28,.22)'; X.lineWidth = 1; X.stroke();
        path(B); B.fillStyle = '#747474'; B.fill();
      }
      // Fisuras finas que atraviesan la cal y dejan ver el tono de la capa inferior.
      for (let i = 0; i < 13; i++) {
        let x = 14 + patina() * (W - 28), y = y1 - (1.1 + patina() * 4.6) * pm;
        const slope = (patina() - .5) * 3.2;
        X.beginPath(); X.moveTo(x, y);
        for (let j = 0; j < 9; j++) {
          x += 4 * (patina() - .5) + slope; y += 1.2 + 2 * patina();
          X.lineTo(x, y);
          if (j === 4) { X.lineTo(x - 4, y + 3); X.lineTo(x - 5, y + 6); X.moveTo(x, y); }
        }
        X.strokeStyle = 'rgba(43,36,27,.33)'; X.lineWidth = .7; X.stroke();
      }
      // Humedad que sube del andén.
      const damp = X.createLinearGradient(0, y1 - 1.9 * pm, 0, y1 - .75 * pm);
      damp.addColorStop(0, 'rgba(52,44,30,0)'); damp.addColorStop(1, 'rgba(52,44,30,.34)');
      X.fillStyle = damp; X.fillRect(0, y1 - 1.9 * pm, W, 1.15 * pm);
      // Zócalo pintado con el borde desigual de la brocha, y hollín de los carros abajo.
      X.fillStyle = plinth;
      X.beginPath(); X.moveTo(0, y1);
      for (let x = 0; x <= W; x += 16) X.lineTo(x, y1 - (.86 + Math.sin(x * .02) * .012 + r() * .012) * pm);
      X.lineTo(W, y1); X.closePath(); X.fill();
      if (strip % 2 === 1) {
        X.fillStyle = shade(plinth, 1.13);
        X.fillRect(0, y1 - .96 * pm, W, 1.4);
      }
      // Manchas de humedad en el zócalo y pintura que se descascara junto al sardinel.
      for (let i = 0; i < 34; i++) {
        const x = patina() * W, y = y1 - (.23 + patina() * .39) * pm;
        blot(X, W, x, y, 6 + patina() * 33, 2 + patina() * 8, 'rgba(174,155,121,.2)');
        if (i % 3) continue;
        for (let j = 0; j < 14; j++) {
          X.fillStyle = patina() < .42 ? 'rgba(233,219,192,.34)' : 'rgba(37,28,17,.42)';
          X.fillRect(x + (patina() - .5) * 12, y + patina() * 4, .6 + patina() * 3, .6 + patina() * 1.45);
        }
      }
      for (let i = 0; i < 700; i++) {
        X.fillStyle = r() < .5 ? 'rgba(235,230,215,.08)' : 'rgba(10,10,10,.1)';
        X.fillRect(r() * W, y1 - r() * .86 * pm, 1 + r() * 3, 1 + r() * 2);
      }
      const soot = X.createLinearGradient(0, y1 - .5 * pm, 0, y1);
      soot.addColorStop(0, 'rgba(18,16,12,0)'); soot.addColorStop(1, 'rgba(18,16,12,.5)');
      X.fillStyle = soot; X.fillRect(0, y1 - .5 * pm, W, .5 * pm);
      B.fillStyle = '#9a9a9a'; B.fillRect(0, y1 - .86 * pm, W, .86 * pm);
      X.restore(); B.restore();
    });
    return { map: asTexture(a), bumpMap: asTexture(b, { srgb: false }) };
  });
}

/** Ladrillo rojo bogotano: 2,88 m por lado, misma medida del ladrillo de la ciudad. */
export const RED_BRICK_METERS = 2.88;

function brickPath(ctx, seed, x, y, width, height) {
  const r = rng(seed), l = x - width / 2, t = y - height / 2, right = l + width, bottom = t + height;
  const corners = [1.2 + r() * 1.2, 1 + r() * 1.9, 1.3 + r() * 1.5, 1 + r() * 1.7];
  ctx.beginPath();
  ctx.moveTo(l + corners[0], t);
  ctx.lineTo(x, t + r() * 1.1);
  ctx.lineTo(right - corners[1], t);
  ctx.lineTo(right, t + corners[1]);
  ctx.lineTo(right, bottom - corners[2]);
  ctx.lineTo(right - corners[2], bottom);
  ctx.lineTo(x, bottom - r() * 1.1);
  ctx.lineTo(l + corners[3], bottom);
  ctx.lineTo(l, bottom - corners[3]);
  ctx.lineTo(l, t + corners[0]);
  ctx.closePath();
}

export function redBrick() {
  return once('ladrillo-rojo', () => {
    const s = 512, a = makeCanvas(s, s), b = makeCanvas(s, s), c = makeCanvas(s, s);
    if (!a) return { map: asTexture(null), bumpMap: asTexture(null, { srgb: false }), roughnessMap: asTexture(null, { srgb: false }) };
    const r = rng(7123);
    const bw = s / 8, bh = s / 24, joint = 2;
    const A = a.ctx, B = b.ctx, C = c.ctx;
    A.fillStyle = '#8b7d6c'; A.fillRect(0, 0, s, s);
    B.fillStyle = '#585858'; B.fillRect(0, 0, s, s);
    C.fillStyle = '#efefef'; C.fillRect(0, 0, s, s);
    const colors = ['#a55940', '#9e5039', '#a75d45', '#a9654a', '#9d5942', '#8b4634', '#b66c50', '#a35a42'];
    for (let row = 0; row < 24; row++) {
      for (let col = 0; col < 8; col++) {
        const y = row * bh + bh / 2, x = (col + .5 + (row % 2) / 2) * bw;
        const color = colors[Math.floor(r() * colors.length)], edgeSeed = r() * 4294967296 >>> 0;
        const face = 154 + Math.round(r() * 23), dry = 181 + Math.round(r() * 36);
        for (const cx of x + bw / 2 > s ? [x, x - s] : [x]) {
          const grad = A.createLinearGradient(cx - bw / 2, y - bh / 2, cx + bw / 2, y + bh / 2);
          grad.addColorStop(0, shade(color, 1.13)); grad.addColorStop(.37, color); grad.addColorStop(1, shade(color, .82));
          brickPath(A, edgeSeed, cx, y, bw - joint, bh - joint);
          A.fillStyle = grad; A.fill();
          brickPath(B, edgeSeed, cx, y, bw - joint, bh - joint);
          B.fillStyle = gray(115); B.fill();
          brickPath(B, edgeSeed, cx, y, bw - joint - 3, bh - joint - 2.6);
          B.fillStyle = gray(face); B.fill();
          brickPath(C, edgeSeed, cx, y, bw - joint, bh - joint);
          C.fillStyle = gray(dry); C.fill();
        }
      }
    }
    for (let i = 0; i < 14000; i++) {
      const x = r() * s, y = r() * s, d = .45 + r() * 1.8, dark = r() < .58;
      A.fillStyle = dark ? 'rgba(35,17,10,.15)' : 'rgba(251,220,183,.13)'; A.fillRect(x, y, d, d);
      B.fillStyle = dark ? 'rgba(25,25,25,.12)' : 'rgba(234,234,234,.12)'; B.fillRect(x, y, d, d);
    }
    for (let i = 0; i < 18; i++) {
      blot(A, s, r() * s, r() * s, 19 + r() * 47, 14 + r() * 57,
        i % 4 ? 'rgba(43,24,17,.14)' : 'rgba(227,204,169,.15)');
    }
    return { map: asTexture(a), bumpMap: asTexture(b, { srgb: false }), roughnessMap: asTexture(c, { srgb: false }) };
  });
}

// Un canal y su cobija ocupan 25 cm. La sección se usa tanto en la cubierta como en su textura.
export const CLAY_ROOF = Object.freeze({ meters: 2, columns: 8, courses: 8 });
export const CLAY_PROFILE = Object.freeze([
  [0, .027], [.18, .012], [.5, .074], [.82, .012], [1, .027]
]);

/** Teja de barro con canales continuos y juntas de hilada en la dirección de la caída. */
export function clayTiles() {
  return once('teja-barro', () => {
    const s = 512, a = makeCanvas(s, s), b = makeCanvas(s, s);
    if (!a) return { map: asTexture(null), bumpMap: asTexture(null, { srgb: false }) };
    const r = rng(4411), tw = s / CLAY_ROOF.columns, th = s / CLAY_ROOF.courses;
    const A = a.ctx, B = b.ctx;
    const colors = ['#ad6347', '#a65b40', '#b26d50', '#9b543e', '#b77551', '#94513e', '#a26046'];
    for (let row = 0; row < CLAY_ROOF.courses; row++) {
      for (let col = 0; col < CLAY_ROOF.columns; col++) {
        const x = col * tw, y = row * th;
        const color = colors[Math.floor(r() * colors.length)];
        const g = A.createLinearGradient(x, 0, x + tw, 0), h = B.createLinearGradient(x, 0, x + tw, 0);
        for (const [u, raised] of CLAY_PROFILE) {
          g.addColorStop(u, shade(color, .73 + raised * 3.6));
          h.addColorStop(u, gray(Math.round(116 + raised * 590)));
        }
        A.fillStyle = g; A.fillRect(x, y, tw, th);
        B.fillStyle = h; B.fillRect(x, y, tw, th);
        const shadow = A.createLinearGradient(0, y, 0, y + 11);
        shadow.addColorStop(0, 'rgba(33,17,12,.48)'); shadow.addColorStop(1, 'rgba(33,17,12,0)');
        A.fillStyle = shadow; A.fillRect(x, y, tw, 11);
        A.fillStyle = 'rgba(250,181,136,.19)'; A.fillRect(x + tw * .25, y + th - 3, tw * .5, 1.4);
        // El canal retiene una banda más oscura de agua y musgo junto al traslapo.
        for (const along of [.19, .81]) {
          const px = x + tw * along, stain = A.createLinearGradient(px, y, px, y + th);
          stain.addColorStop(0, 'rgba(50,41,21,.38)'); stain.addColorStop(1, 'rgba(62,49,24,.07)');
          A.fillStyle = stain;
          A.beginPath(); A.moveTo(px - 7, y); A.lineTo(px + 5, y); A.lineTo(px + 2, y + th); A.lineTo(px - 3, y + th); A.closePath(); A.fill();
        }
        B.fillStyle = 'rgba(26,26,26,.43)'; B.fillRect(x, y, tw, 2.2);
      }
    }
    // Manchas de liquen y hollín siguiendo el agua de la cubierta.
    for (let i = 0; i < 22; i++) {
      blot(A, s, r() * s, r() * s, 9 + r() * 43, 21 + r() * 66,
        r() < .37 ? 'rgba(120,119,77,.3)' : 'rgba(39,25,20,.26)');
    }
    for (let i = 0; i < 10000; i++) {
      const x = r() * s, y = r() * s, d = .5 + r() * 2.2;
      A.fillStyle = r() < .48 ? 'rgba(221,185,137,.13)' : 'rgba(27,19,15,.16)'; A.fillRect(x, y, d, d * .7);
    }
    return { map: asTexture(a), bumpMap: asTexture(b, { srgb: false }) };
  });
}

/** Rectángulos de la hoja de detalles, en celdas de 128 px dentro de una hoja de 1024. */
const CELL = 128, SHEET = 1024;
const cell = (col, row, cols = 1, rows = 1) => Object.freeze({ col, row, cols, rows });
export const DETAIL_CELLS = Object.freeze({
  woodDark: cell(0, 0), woodRed: cell(1, 0), woodLight: cell(2, 0),
  doorGreen: cell(3, 0), doorBlue: cell(4, 0), doorRed: cell(5, 0), doorBrown: cell(6, 0), whiteTrim: cell(7, 0),
  iron: cell(0, 1), plasterCream: cell(1, 1), plasterWhite: cell(2, 1), stoneGray: cell(3, 1),
  stoneLight: cell(4, 1), concrete: cell(5, 1), terracotta: cell(6, 1), hedge: cell(7, 1),
  glassDark: cell(0, 2), glassSky: cell(1, 2), glassLit: cell(2, 2), glassCurtain: cell(3, 2),
  glassCold: cell(4, 2), shutterGreen: cell(5, 2), shutterBlue: cell(6, 2), shutterBrown: cell(7, 2),
  // El entramado inglés ya es geometría. La hoja propia del mercado sigue usando la celda entera.
  halfTimber: cell(0, 3), bookcase: cell(0, 3, .5, .75), roomWall: cell(.5, 3, .25, .75),
  geranium: cell(.75, 3, .25, .25), coral: cell(.75, 3.25, .25, .25), leaf: cell(.75, 3.5, .25, .25),
  enamel: cell(0, 3.75, 1, .25), redStripe: cell(1, 3), blueStripe: cell(2, 3), greenTarp: cell(3, 3),
  orangeTarp: cell(4, 3), blueTarp: cell(5, 3), burlap: cell(6, 3), shopDark: cell(7, 3),
  barrier: cell(0, 7), plywood: cell(1, 7), mesh: cell(2, 7), sheetMetal: cell(3, 7),
  lampGlass: cell(4, 7), fruit: cell(5, 7), produce: cell(6, 7), rollerDoor: cell(7, 7),
  brick: cell(2, 6), water: cell(3, 6), grass: cell(4, 6), asphalt: cell(5, 6), signObra: cell(6, 6, 2),
  signTinto: cell(0, 4, 2), signLibros: cell(2, 4, 2), signArtes: cell(4, 4, 2), signChicha: cell(6, 4, 2),
  signBarber: cell(0, 5, 2), signFlor: cell(2, 5, 2), signPan: cell(4, 5, 2), signPapel: cell(6, 5, 2),
  signRopa: cell(0, 6, 2)
});

/** Coordenadas UV de una celda, con un margen para que el filtrado no se contagie de la vecina. */
export function detailRect(name) {
  const { col, row, cols, rows } = DETAIL_CELLS[name];
  const pad = 3 / SHEET;
  // La hoja se voltea en Y al subir a la GPU.
  const u0 = col * CELL / SHEET + pad, u1 = (col + cols) * CELL / SHEET - pad;
  const v1 = 1 - row * CELL / SHEET - pad, v0 = 1 - (row + rows) * CELL / SHEET + pad;
  return [u0, v0, u1, v1];
}

/** Toda la carpintería, herrajes, avisos y toldos en una sola hoja y un solo material. */
export function detailSheet() {
  return once('detalles', () => {
    const a = makeCanvas(SHEET, SHEET), e = makeCanvas(SHEET, SHEET);
    if (!a) return { map: asTexture(null), emissiveMap: asTexture(null) };
    const r = rng(1571), X = a.ctx, E = e.ctx;
    E.fillStyle = '#000'; E.fillRect(0, 0, SHEET, SHEET);
    X.fillStyle = '#444'; X.fillRect(0, 0, SHEET, SHEET);
    const at = name => {
      const { col, row, cols, rows } = DETAIL_CELLS[name];
      return { x: col * CELL, y: row * CELL, w: cols * CELL, h: rows * CELL };
    };
    const noise = (cx, cy, w, h, count, light = .06, dark = .1, size = 1.6) => {
      for (let i = 0; i < count; i++) {
        X.fillStyle = r() < .5 ? `rgba(255,248,230,${light})` : `rgba(12,10,8,${dark})`;
        X.fillRect(cx + r() * w, cy + r() * h, .6 + r() * size, .6 + r() * size);
      }
    };
    const wood = (name, base) => {
      const c = at(name);
      X.fillStyle = base; X.fillRect(c.x, c.y, c.w, c.h);
      for (let i = 0; i < 70; i++) {
        X.fillStyle = r() < .5 ? 'rgba(20,10,4,.17)' : 'rgba(255,220,170,.06)';
        const y = c.y + r() * c.h;
        X.fillRect(c.x, y, c.w, .6 + r() * 1.7);
      }
      noise(c.x, c.y, c.w, c.h, 140);
    };
    wood('woodDark', '#3c2616'); wood('woodRed', '#703729'); wood('woodLight', '#8c633f');
    const door = (name, base) => {
      const c = at(name);
      X.fillStyle = base; X.fillRect(c.x, c.y, c.w, c.h);
      for (let i = 0; i < 60; i++) {
        X.fillStyle = r() < .5 ? 'rgba(16,12,8,.12)' : 'rgba(255,240,220,.05)';
        X.fillRect(c.x + r() * c.w, c.y, .6 + r() * 1.5, c.h);
      }
      // Dos hojas con tableros en relieve pintado; el rectángulo de luz y sombra hace la moldura.
      const panel = (px, py, pw, ph) => {
        X.fillStyle = 'rgba(0,0,0,.34)'; X.fillRect(px, py, pw, ph);
        X.fillStyle = base; X.fillRect(px + 2, py + 2, pw - 3, ph - 3);
        X.fillStyle = 'rgba(255,240,220,.09)'; X.fillRect(px + 2, py + 2, pw - 3, 1.5);
        X.fillStyle = 'rgba(0,0,0,.18)'; X.fillRect(px + 2, py + ph - 3, pw - 3, 2);
      };
      for (const side of [0, 1]) {
        const lx = c.x + 6 + side * (c.w / 2 - 2), lw = c.w / 2 - 12;
        panel(lx, c.y + 8, lw, c.h * .32);
        panel(lx, c.y + c.h * .42, lw, c.h * .22);
        panel(lx, c.y + c.h * .7, lw, c.h * .24);
      }
      X.fillStyle = 'rgba(0,0,0,.55)'; X.fillRect(c.x + c.w / 2 - 1, c.y, 2, c.h);
      X.fillStyle = '#b09660'; X.fillRect(c.x + c.w / 2 + 4, c.y + c.h * .52, 3, 8);
      noise(c.x, c.y, c.w, c.h, 90);
    };
    door('doorGreen', '#32735c'); door('doorBlue', '#375d8d'); door('doorRed', '#973d2f'); door('doorBrown', '#74452c');
    const solid = (name, base, count = 120, light = .05, dark = .08) => {
      const c = at(name);
      X.fillStyle = base; X.fillRect(c.x, c.y, c.w, c.h);
      noise(c.x, c.y, c.w, c.h, count, light, dark);
    };
    solid('whiteTrim', '#e4dfd2', 60, .05, .04); solid('iron', '#1c1b1a', 60, .05, .06);
    solid('plasterCream', '#ded2b4'); solid('plasterWhite', '#e6e1d3'); solid('stoneGray', '#7c776c', 400, .08, .12);
    solid('stoneLight', '#aaa394', 400, .08, .1); solid('concrete', '#8d8c85', 500, .05, .09);
    solid('terracotta', '#99593a', 200); solid('hedge', '#33512c', 800, .1, .24);
    solid('brick', '#8f472f', 200); solid('water', '#587f88', 120, .12, .05); solid('grass', '#49612f', 700, .1, .18);
    solid('asphalt', '#37393b', 400, .06, .1);
    // Vidrios: el oscuro refleja un poco de cielo, los encendidos también pintan su emisivo.
    const glass = (name, top, bottom) => {
      const c = at(name), g = X.createLinearGradient(0, c.y, 0, c.y + c.h);
      g.addColorStop(0, top); g.addColorStop(1, bottom);
      X.fillStyle = g; X.fillRect(c.x, c.y, c.w, c.h);
    };
    glass('glassDark', '#58676a', '#212628');
    glass('glassSky', '#84979f', '#40565f');
    const lit = (name, top, bottom, glow, shade) => {
      glass(name, top, bottom);
      const c = at(name);
      // La luz cae desde el techo de la habitación: una lámina pareja se lee como pintura.
      const g = E.createLinearGradient(0, c.y, 0, c.y + c.h);
      g.addColorStop(0, glow); g.addColorStop(1, shade);
      E.fillStyle = g; E.fillRect(c.x, c.y, c.w, c.h);
    };
    // De día una ventana encendida sigue siendo vidrio: el color de la luz solo vive en el emisivo.
    lit('glassLit', '#78776c', '#4d463c', '#cf9f62', '#8d6538');
    lit('glassCurtain', '#5a544a', '#37332d', '#a07444', '#6a4827');
    lit('glassCold', '#54646c', '#354248', '#86a0ae', '#4f6672');
    const shutter = (name, base) => {
      const c = at(name);
      X.fillStyle = base; X.fillRect(c.x, c.y, c.w, c.h);
      for (let y = c.y + 3; y < c.y + c.h - 3; y += 7) {
        X.fillStyle = 'rgba(0,0,0,.34)'; X.fillRect(c.x + 8, y + 4, c.w - 16, 2);
        X.fillStyle = 'rgba(255,240,220,.1)'; X.fillRect(c.x + 8, y, c.w - 16, 2);
      }
      X.fillStyle = 'rgba(0,0,0,.42)'; X.fillRect(c.x + c.w / 2 - 1, c.y, 2, c.h);
      X.strokeStyle = 'rgba(0,0,0,.4)'; X.lineWidth = 2; X.strokeRect(c.x + 2, c.y + 2, c.w - 4, c.h - 4);
      noise(c.x, c.y, c.w, c.h, 60);
    };
    shutter('shutterGreen', '#3b5a45'); shutter('shutterBlue', '#3b5b7d'); shutter('shutterBrown', '#59391f');
    {
      const c = at('halfTimber');
      paintHomeTextures(X, E, at);
      // El mismo grano y la misma secuencia de la celda que antes vestía el hastial.
      noise(c.x, c.y, c.w, c.h, 200, .05, .06);
    }
    // Desgaste de las lonas, con un azar propio de cada celda: nada de lo que se pinta después en la hoja se corre.
    // Las manchas van más altas que anchas porque la celda se estira a lo ancho sobre un toldo.
    const borron = (cx, cy, rx, ry, tinta) => {
      X.save(); X.translate(cx, cy); X.scale(rx, ry);
      const g = X.createRadialGradient(0, 0, .1, 0, 0, 1);
      g.addColorStop(0, tinta); g.addColorStop(1, tinta.replace(/,[^,]+\)$/, ',0)'));
      X.fillStyle = g; X.fillRect(-1, -1, 2, 2); X.restore();
    };
    const lonaVieja = (name, semilla, velo, pliegues, sombra) => {
      const c = at(name), q = rng(semilla), fin = c.y + c.h;
      const sol = X.createLinearGradient(0, c.y, 0, fin);
      sol.addColorStop(0, `rgba(214,204,176,${velo})`); sol.addColorStop(1, `rgba(196,186,158,${(velo * .4).toFixed(2)})`);
      X.fillStyle = sol; X.fillRect(c.x, c.y, c.w, c.h);
      for (let i = 0; i < 7; i++) { const rx = 6 + q() * 11, ry = 14 + q() * 26; borron(c.x + rx + q() * (c.w - rx * 2), c.y + ry + q() * (c.h - 16 - ry * 2), rx, ry, 'rgba(236,228,206,.16)'); }
      for (let i = 0; i < pliegues; i++) {
        const px = c.x + (i + .25 + q() * .5) * c.w / pliegues, ancho = 5 + q() * 6, desde = Math.max(c.x, px - ancho), hasta = Math.min(c.x + c.w, px + ancho);
        const onda = X.createLinearGradient(px - ancho, 0, px + ancho, 0);
        onda.addColorStop(0, 'rgba(30,26,18,0)'); onda.addColorStop(.42, 'rgba(30,26,18,.16)'); onda.addColorStop(.5, 'rgba(30,26,18,.03)');
        onda.addColorStop(.62, 'rgba(240,232,212,.13)'); onda.addColorStop(1, 'rgba(240,232,212,0)');
        X.fillStyle = onda; X.fillRect(desde, c.y, hasta - desde, c.h);
      }
      for (let i = 0; i < 9; i++) {
        const rx = 1.6 + q() * 3, ry = 5 + q() * 12, mx = c.x + rx + q() * (c.w - rx * 2), my = c.y + ry + q() * c.h * .55;
        borron(mx, my, rx, ry, `rgba(58,52,38,${(.2 + q() * .22).toFixed(2)})`);
        const chorro = X.createLinearGradient(0, my, 0, fin);
        chorro.addColorStop(0, 'rgba(52,46,34,0)'); chorro.addColorStop(.12, 'rgba(52,46,34,.15)'); chorro.addColorStop(1, 'rgba(52,46,34,.02)');
        const ancho = rx * (.5 + q() * .5);
        X.fillStyle = chorro; X.fillRect(mx - ancho / 2, my, ancho, fin - my);
      }
      const dobladillo = X.createLinearGradient(0, fin - 20, 0, fin);
      dobladillo.addColorStop(0, 'rgba(30,26,20,0)'); dobladillo.addColorStop(.25, `rgba(30,26,20,${(sombra * .55).toFixed(2)})`); dobladillo.addColorStop(1, `rgba(30,26,20,${sombra})`);
      X.fillStyle = dobladillo; X.fillRect(c.x, fin - 20, c.w, 20);
      X.fillStyle = 'rgba(34,28,20,.2)'; X.fillRect(c.x, fin - 16, c.w, 1);
      X.fillStyle = 'rgba(232,224,204,.14)';
      for (let bx = c.x + 1; bx < c.x + c.w - 2; bx += 3.6) X.fillRect(bx, fin - 14, 1.6, 1);
      for (let bx = c.x; bx < c.x + c.w - 1;) {
        const paso = 1 + q() * 3.2, arriba = fin - 1 - q() * 4.5;
        X.fillStyle = q() < .5 ? 'rgba(28,24,18,.32)' : 'rgba(214,206,184,.24)'; X.fillRect(bx, arriba, Math.min(paso * .7, c.x + c.w - bx), fin - arriba);
        bx += paso;
      }
    };
    const stripes = (name, colorA, colorB, width) => {
      const c = at(name);
      for (let x = c.x, i = 0; x < c.x + c.w; x += width, i++) {
        X.fillStyle = i % 2 ? colorB : colorA; X.fillRect(x, c.y, width + 1, c.h);
      }
      const g = X.createLinearGradient(0, c.y, 0, c.y + c.h);
      g.addColorStop(0, 'rgba(0,0,0,.14)'); g.addColorStop(.5, 'rgba(255,255,255,.05)'); g.addColorStop(1, 'rgba(0,0,0,.26)');
      X.fillStyle = g; X.fillRect(c.x, c.y, c.w, c.h);
      noise(c.x, c.y, c.w, c.h, 70);
    };
    stripes('redStripe', '#94463a', '#d2c9b1', 20); stripes('blueStripe', '#425c78', '#d2c9b1', 20);
    lonaVieja('redStripe', 2051, .34, 4, .12); lonaVieja('blueStripe', 2052, .1, 4, .12);
    // Lona gastada: pliegues y manchas de sol y de lluvia, nunca una lámina de un solo color.
    const tarp = (name, base, seedOffset) => {
      solid(name, base, 160, .1, .14);
      const c = at(name), wear = rng(4100 + seedOffset);
      for (let i = 0; i < 7; i++) {
        const y = c.y + c.h * wear();
        X.fillStyle = `rgba(0,0,0,${(.08 + wear() * .14).toFixed(3)})`; X.fillRect(c.x, y, c.w, 1 + wear() * 2);
        X.fillStyle = `rgba(255,255,255,${(.05 + wear() * .08).toFixed(3)})`; X.fillRect(c.x, y + 2, c.w, 1);
      }
      for (let i = 0; i < 5; i++) {
        const tinta = wear() < .5 ? 'rgba(245,235,205,.2)' : 'rgba(30,24,16,.22)', rx = c.w * (.08 + wear() * .18), ry = c.h * (.06 + wear() * .12);
        borron(c.x + rx + (c.w - rx * 2) * wear(), c.y + ry + (c.h - ry * 2) * wear(), rx, ry, tinta);
      }
    };
    tarp('greenTarp', '#436b4c', 1); tarp('orangeTarp', '#a66a42', 2); tarp('blueTarp', '#3a5f88', 3);
    lonaVieja('greenTarp', 2053, .2, 0, .22); lonaVieja('orangeTarp', 2054, .2, 0, .22); lonaVieja('blueTarp', 2055, .17, 0, .22);
    solid('burlap', '#a48e62', 900, .12, .18);
    solid('shopDark', '#2b2d2c', 120);
    {
      // Barrera de obra: franjas diagonales naranja y blanco sobre plástico gastado.
      const c = at('barrier');
      X.save(); X.beginPath(); X.rect(c.x, c.y, c.w, c.h); X.clip();
      X.fillStyle = '#e6e2d6'; X.fillRect(c.x, c.y, c.w, c.h);
      X.fillStyle = '#d7621f';
      for (let x = c.x - c.h; x < c.x + c.w; x += 44) {
        X.beginPath(); X.moveTo(x, c.y + c.h); X.lineTo(x + c.h, c.y); X.lineTo(x + c.h + 22, c.y); X.lineTo(x + 22, c.y + c.h); X.closePath(); X.fill();
      }
      X.restore();
      noise(c.x, c.y, c.w, c.h, 160, .05, .14);
    }
    {
      const c = at('plywood');
      X.fillStyle = '#a58a5f'; X.fillRect(c.x, c.y, c.w, c.h);
      for (let i = 0; i < 40; i++) { X.fillStyle = r() < .5 ? 'rgba(60,40,20,.14)' : 'rgba(255,230,190,.07)'; X.fillRect(c.x, c.y + r() * c.h, c.w, .7 + r() * 2.2); }
      noise(c.x, c.y, c.w, c.h, 90);
    }
    {
      // Polisombra verde de obra, tejido fino que se lee a distancia como lona.
      const c = at('mesh');
      X.fillStyle = '#2f5a3e'; X.fillRect(c.x, c.y, c.w, c.h);
      for (let x = c.x; x < c.x + c.w; x += 4) { X.fillStyle = 'rgba(10,24,16,.28)'; X.fillRect(x, c.y, 1, c.h); }
      for (let y = c.y; y < c.y + c.h; y += 4) { X.fillStyle = 'rgba(160,200,170,.08)'; X.fillRect(c.x, y, c.w, 1); }
    }
    {
      // Lámina galvanizada ondulada de los cierres.
      const c = at('sheetMetal');
      for (let x = c.x; x < c.x + c.w; x += 8) {
        const g = X.createLinearGradient(x, 0, x + 8, 0);
        g.addColorStop(0, '#6c7272'); g.addColorStop(.5, '#a4a8a4'); g.addColorStop(1, '#5e6464');
        X.fillStyle = g; X.fillRect(x, c.y, 8, c.h);
      }
      for (let i = 0; i < 7; i++) {
        const px = c.x + r() * c.w, py = c.y + r() * c.h;
        const g = X.createRadialGradient(px, py, 2, px, py, 34);
        g.addColorStop(0, 'rgba(116,62,30,.42)'); g.addColorStop(1, 'rgba(116,62,30,0)');
        X.fillStyle = g; X.fillRect(px - 34, py - 34, 68, 68);
      }
    }
    {
      const c = at('lampGlass');
      const g = X.createRadialGradient(c.x + c.w / 2, c.y + c.h / 2, 4, c.x + c.w / 2, c.y + c.h / 2, c.w * .6);
      g.addColorStop(0, '#f3e0b2'); g.addColorStop(1, '#a58d55');
      X.fillStyle = g; X.fillRect(c.x, c.y, c.w, c.h);
      E.fillStyle = '#ffdf9e'; E.fillRect(c.x, c.y, c.w, c.h);
    }
    {
      // Puesto de mercado: canastas de fruta y verdura vistas desde arriba.
      for (const [name, palette] of [['fruit', ['#d0752a', '#c9a62c', '#b53a25', '#a8b53a']], ['produce', ['#6d8c35', '#8a9e3f', '#c8c0a0', '#a05a2c', '#d9d2b7']]]) {
        const c = at(name);
        X.fillStyle = '#3a2a1a'; X.fillRect(c.x, c.y, c.w, c.h);
        for (let i = 0; i < 170; i++) {
          X.fillStyle = palette[Math.floor(r() * palette.length)];
          const rad = 5 + r() * 5, px = c.x + r() * c.w, py = c.y + r() * c.h;
          X.beginPath(); X.arc(px, py, rad, 0, Math.PI * 2); X.fill();
          X.fillStyle = 'rgba(255,255,255,.2)'; X.beginPath(); X.arc(px - rad * .3, py - rad * .3, rad * .3, 0, Math.PI * 2); X.fill();
        }
      }
    }
    {
      const c = at('rollerDoor');
      X.fillStyle = '#7f827e'; X.fillRect(c.x, c.y, c.w, c.h);
      for (let y = c.y; y < c.y + c.h; y += 6) {
        X.fillStyle = 'rgba(30,30,28,.35)'; X.fillRect(c.x, y, c.w, 1.5);
        X.fillStyle = 'rgba(235,235,225,.14)'; X.fillRect(c.x, y + 2, c.w, 1.2);
      }
      noise(c.x, c.y, c.w, c.h, 90, .05, .14);
    }
    // Avisos pintados a mano: nombres de oficio inventados, sin ninguna marca.
    const sign = (name, title, sub, bg, fg, font = 'bold 44px Georgia, serif') => {
      const c = at(name);
      X.fillStyle = bg; X.fillRect(c.x, c.y, c.w, c.h);
      X.strokeStyle = fg; X.lineWidth = 3; X.strokeRect(c.x + 8, c.y + 8, c.w - 16, c.h - 16);
      X.fillStyle = fg; X.textAlign = 'center'; X.textBaseline = 'middle';
      X.font = font; X.fillText(title, c.x + c.w / 2, c.y + c.h * (sub ? .4 : .5), c.w - 28);
      if (sub) { X.font = 'bold 20px Georgia, serif'; X.fillText(sub, c.x + c.w / 2, c.y + c.h * .74, c.w - 34); }
      noise(c.x, c.y, c.w, c.h, 240, .07, .12);
    };
    sign('signTinto', 'TINTO', 'Y AGUAPANELA', '#6e3a24', '#f0e2c0');
    sign('signLibros', 'LIBROS', 'VIEJOS Y USADOS', '#2d4a6b', '#efe6cf');
    sign('signArtes', 'ARTESANÍAS', 'HECHO A MANO', '#7a5d24', '#f4ebd2');
    sign('signChicha', 'CHICHERÍA', 'LA DEL ROSARIO', '#7c2d24', '#f3e3bd');
    sign('signBarber', 'BARBERÍA', 'CORTE Y AFEITADA', '#21493f', '#f0e7d0', 'bold 40px Arial, sans-serif');
    sign('signFlor', 'FLORISTERÍA', 'RAMOS Y CORONAS', '#7a2f4f', '#fbeee0', 'bold 36px Arial, sans-serif');
    sign('signPan', 'PANADERÍA', 'PAN DE BONO', '#c58b2c', '#30210f', 'bold 40px Arial, sans-serif');
    sign('signPapel', 'PAPELERÍA', 'COPIAS Y MINUTOS', '#e4dcc4', '#1e3a5a', 'bold 40px Arial, sans-serif');
    sign('signRopa', 'REMATE', 'ROPA Y TELAS', '#c9352b', '#fff4dd', 'bold 48px Arial, sans-serif');
    sign('signObra', 'VÍA CERRADA', 'OBRAS DE LA CIUDAD', '#d7621f', '#15130f', 'bold 34px Arial, sans-serif');
    const emissiveMap = asTexture(e);
    return { map: asTexture(a), emissiveMap };
  });
}

/** Murales y grafitis inventados: formas abstractas sobre transparente, para culatas. */
export function muralSheet() {
  return once('murales', () => {
    const s = 1024, a = makeCanvas(s, s);
    if (!a) return { map: asTexture(null), cols: 2, rows: 2 };
    const X = a.ctx, r = rng(2231);
    X.clearRect(0, 0, s, s);
    const cellSize = s / 2;
    const roughEdge = (x, y, w, h, color) => {
      X.fillStyle = color;
      X.beginPath(); X.moveTo(x, y);
      for (let t = 0; t <= w; t += 18) X.lineTo(x + t, y + (r() - .5) * 10);
      for (let t = 0; t <= h; t += 18) X.lineTo(x + w + (r() - .5) * 10, y + t);
      for (let t = w; t >= 0; t -= 18) X.lineTo(x + t, y + h + (r() - .5) * 10);
      for (let t = h; t >= 0; t -= 18) X.lineTo(x + (r() - .5) * 10, y + t);
      X.closePath(); X.fill();
    };
    const palettes = [
      ['#1f3a5f', '#e0b23c', '#c8452f', '#2fa39a', '#f1e9d6'],
      ['#3c1d4e', '#e8527a', '#f5c447', '#37b0c9', '#efe7da'],
      ['#17412f', '#d9703a', '#e9d36b', '#7bb661', '#efe7da'],
      ['#55261c', '#2f7fa8', '#efb23f', '#cf3f3a', '#f2ead9']
    ];
    palettes.forEach((p, i) => {
      const cx = (i % 2) * cellSize, cy = Math.floor(i / 2) * cellSize, m = 20;
      roughEdge(cx + m, cy + m, cellSize - m * 2, cellSize - m * 2, p[0]);
      X.save(); X.beginPath(); X.rect(cx + m, cy + m, cellSize - m * 2, cellSize - m * 2); X.clip();
      // Grandes ondas de color, al estilo de los murales de barrio.
      for (let k = 0; k < 7; k++) {
        X.strokeStyle = p[1 + k % 4]; X.lineWidth = 18 + r() * 46; X.lineCap = 'round'; X.beginPath();
        const y0 = cy + r() * cellSize, phase = r() * 6, amp = 30 + r() * 90, freq = .006 + r() * .014;
        for (let t = 0; t <= cellSize; t += 12) {
          const py = y0 + Math.sin(t * freq + phase) * amp;
          t ? X.lineTo(cx + t, py) : X.moveTo(cx + t, py);
        }
        X.stroke();
      }
      // Círculos y ojos abstractos: la figura central no representa a nadie.
      const big = cellSize * (.16 + r() * .12), bx = cx + cellSize * (.3 + r() * .4), by = cy + cellSize * (.3 + r() * .4);
      X.fillStyle = p[4]; X.beginPath(); X.arc(bx, by, big, 0, Math.PI * 2); X.fill();
      X.fillStyle = p[1]; X.beginPath(); X.arc(bx, by, big * .62, 0, Math.PI * 2); X.fill();
      X.fillStyle = p[0]; X.beginPath(); X.arc(bx, by, big * .3, 0, Math.PI * 2); X.fill();
      for (let k = 0; k < 40; k++) {
        X.fillStyle = p[1 + Math.floor(r() * 4)];
        const size = 4 + r() * 16;
        X.fillRect(cx + r() * cellSize, cy + r() * cellSize, size, size);
      }
      // Letras inventadas, sin relación con nada real.
      X.save(); X.translate(cx + cellSize / 2, cy + cellSize * .82); X.rotate((r() - .5) * .18);
      X.font = '900 92px Impact, Arial Black, sans-serif'; X.textAlign = 'center'; X.textBaseline = 'middle';
      X.lineWidth = 12; X.strokeStyle = '#141414';
      const word = ['RUMBO', 'TINTA', 'ZONA 7', 'PÁRAMO'][i];
      X.strokeText(word, 0, 0); X.fillStyle = p[4]; X.fillText(word, 0, 0);
      X.restore();
      // Pintura vieja: desgaste en manchas, sin tapar del todo.
      for (let k = 0; k < 900; k++) {
        X.fillStyle = `rgba(190,180,160,${.05 + r() * .12})`;
        X.fillRect(cx + r() * cellSize, cy + r() * cellSize, 1 + r() * 4, 1 + r() * 3);
      }
      // La pintura no cubre el pañete uniformemente. En los bordes, pequeñas
      // pérdidas revelan el muro real y conservan el contorno de la brocha.
      const age = rng(18119 + i);
      for (let j = 0; j < 150; j++) {
        const off = (cellSize - 2 * m) * age(), depth = 2 + 9 * age() ** 3;
        const span = 2 + age() * 14;
        const bottom = cy + cellSize - m, right = cx + cellSize - m;
        if (j % 4 === 0) X.clearRect(cx + m + off, cy + m, span, depth);
        if (j % 4 === 1) X.clearRect(cx + m + off, bottom - depth, span, depth);
        if (j % 4 === 2) X.clearRect(cx + m, cy + m + off, depth, span);
        if (j % 4 === 3) X.clearRect(right - depth, cy + m + off, depth, span);
      }
      for (let j = 0; j < 15; j++) {
        const x = cx + m + age() * (cellSize - 2 * m), y = cy + m + (1 - age() ** 2) * (cellSize - 2 * m);
        for (let k = 0; k < 14; k++) X.clearRect(x + age() * 17, y + age() * 8, .7 + age() * 5, .7 + age() * 2);
      }
      X.restore();
    });
    const map = asTexture(a);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    return { map, cols: 2, rows: 2 };
  });
}

/** Primera columna de ladrillo, siete fondos de balcón y ocho variaciones por columna. */
export const TOWER_TILE = Object.freeze({ bays: 8, floors: 8, floorMeters: 3.1 });
export function towerFacade() {
  return once('torres', () => {
    const s = 1024, a = makeCanvas(s, s), e = makeCanvas(s, s);
    if (!a) return { map: asTexture(null), emissiveMap: asTexture(null) };
    const r = rng(5519), X = a.ctx, E = e.ctx, bay = s / TOWER_TILE.bays, floor = s / TOWER_TILE.floors;
    E.fillStyle = '#000'; E.fillRect(0, 0, s, s);
    X.fillStyle = '#9b6750'; X.fillRect(0, 0, s, s);
    const rowH = 5;
    const clay = ['#ac593d', '#9b4b33', '#b36646', '#99533a', '#a96043'];
    for (let y = 0, row = 0; y < s; y += rowH, row++) {
      for (let x = row % 2 ? -5 : 0; x < s; x += 10) {
        X.fillStyle = clay[Math.floor(r() * clay.length)];
        X.fillRect(x + .65, y + .65, 9.4, rowH - .68);
      }
    }
    for (let f = 0; f < TOWER_TILE.floors; f++) {
      for (let b = 1; b < TOWER_TILE.bays; b++) {
        const width = b % 3 === 1 ? .62 : .80;
        const x = (b + (1 - width) / 2) * bay, w = bay * width, y = f * floor + floor * .14, h = floor * .56;
        X.fillStyle = '#512d25'; X.fillRect(x - 3, y - 4, w + 6, h + 7);
        const lit = r(), level = .45 + r() * .55;
        const g = X.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, '#41494c'); g.addColorStop(.45, '#333d3e'); g.addColorStop(1, '#22282a');
        X.fillStyle = g; X.fillRect(x, y, w, h);
        if ((b + f) % 4 === 0) {
          X.fillStyle = '#746053'; X.fillRect(x + w * .03, y + h * .06, w * .27, h * .90);
        }
        // De noche solo una ventana de cada cinco, cada una con su propia lámpara y su cortina.
        if (lit < .2) {
          const glow = E.createLinearGradient(0, y, 0, y + h);
          const tone = lit < .15 ? [190, 140, 82] : [118, 150, 170];
          const color = k => `rgb(${tone.map(v => Math.round(v * level * k)).join(',')})`;
          glow.addColorStop(0, color(1)); glow.addColorStop(1, color(.6));
          E.fillStyle = glow; E.fillRect(x, y, w, h);
          E.fillStyle = 'rgba(0,0,0,.62)';
          if (r() < .6) E.fillRect(x, y, w * (.2 + r() * .3), h);
        }
        const leaves = b % 3 === 1 ? 2 : 3;
        X.fillStyle = '#7a6d5d';
        for (let k = 1; k < leaves; k++) {
          const mullion = x + w * k / leaves;
          X.fillRect(mullion - .75, y, 1.5, h);
          E.fillStyle = '#000'; E.fillRect(mullion - .75, y, 1.5, h);
        }
        X.fillStyle = '#885f48'; X.fillRect(x - 3, y + h + 1.5, w + 6, 3);
      }
    }
    return { map: asTexture(a), emissiveMap: asTexture(e) };
  });
}
