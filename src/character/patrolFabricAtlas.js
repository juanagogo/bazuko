import * as THREE from 'three';

// Un pliego común para los dos agentes y ambos niveles de detalle. Los gráficos se
// dibujan sobre la prenda en reposo y se doblan con ella. Los distintivos son del juego.
const WIDTH = 1024, HEIGHT = 512;
export const PATCH = {
  front: [4, 4, 384, 392],
  back: [396, 4, 384, 392],
  sleeve: [792, 4, 144, 152],
  brim: [792, 170, 192, 172],
  crown: [4, 408, 768, 96]
};
const lime = '#dbef71', ink = '#172b3d', seam = '#526578';
const navy = '#283e54';

export function patrolUv(rect, u, v) {
  return [(rect[0] + u * rect[2]) / WIDTH, 1 - (rect[1] + (1 - v) * rect[3]) / HEIGHT];
}

function polygon(ctx, points, color) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function stitch(ctx, points, color = seam, width = 1.5, dash = []) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.setLineDash(dash);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.setLineDash([]);
}

function strip(ctx, x, y, width, square) {
  ctx.fillStyle = ink;
  ctx.fillRect(x, y, width, square * 2);
  ctx.fillStyle = lime;
  for (let at = 0; at < width; at += square) {
    ctx.fillRect(x + at, y + (Math.round(at / square) % 2) * square, Math.min(square, width - at), square);
  }
}

function label(ctx, word, x, y, width, size, color = lime) {
  ctx.fillStyle = color;
  ctx.font = `900 ${size}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(word, x, y, width);
}

function drawPocket(ctx, x) {
  const body = [[x, 207], [x + 113, 207], [x + 109, 306], [x + 91, 322], [x + 16, 321], [x + 2, 308]];
  polygon(ctx, body, '#344b60');
  stitch(ctx, [...body, body[0]], '#1e3244', 4);
  stitch(ctx, [[x + 6, 241], [x + 8, 305], [x + 19, 316], [x + 90, 317], [x + 103, 304]], seam, 1.4, [3, 3]);
  const flap = [[x - 1, 204], [x + 115, 204], [x + 112, 228], [x + 89, 238], [x + 3, 231]];
  polygon(ctx, flap, '#41596c');
  stitch(ctx, flap.slice(1), '#213445', 3);
  stitch(ctx, [[x + 5, 225], [x + 87, 232], [x + 108, 223]], '#6a7a84', 1.5, [3, 3]);
  stitch(ctx, [[x + 18, 241], [x + 20, 306]], '#253849', 2);
}

function drawPanel(ctx, front) {
  ctx.fillStyle = navy;
  ctx.fillRect(0, 0, 400, 400);
  const yoke = [[0, 0], [400, 0], [400, 102], [323, 85], [258, 91], [200, 105], [142, 91], [77, 85], [0, 102]];
  polygon(ctx, yoke, '#334b63');
  stitch(ctx, yoke.slice(2), '#182e42', 4);
  stitch(ctx, yoke.slice(2), seam, 1, [4, 3]);
  if (front) {
    for (const x of [42, 244]) drawPocket(ctx, x);
    for (const x of [54, 234]) {
      ctx.fillStyle = ink;
      ctx.fillRect(x, 102, 110, 34);
      stitch(ctx, [[x, 102], [x + 110, 102], [x + 110, 136], [x, 136], [x, 102]], '#8da765', 2);
      strip(ctx, x + 2, 133, 106, 3);
    }
    label(ctx, 'POLICÍA', 109, 119, 103, 24);
    label(ctx, 'BZ-07', 289, 119, 84, 22);
    ctx.fillStyle = '#132434';
    ctx.fillRect(193, 85, 14, 315);
    stitch(ctx, [[200, 85], [200, 400]], '#75838b', 2.3, [2, 2]);
    stitch(ctx, [[188, 97], [188, 400]], seam, 1.3, [3, 3]);
    stitch(ctx, [[212, 97], [212, 400]], seam, 1.3, [3, 3]);
  } else {
    const panel = [[38, 113], [362, 113], [356, 207], [336, 221], [64, 221], [44, 207]];
    polygon(ctx, panel, '#20364a');
    stitch(ctx, [...panel, panel[0]], '#51677a', 1.7, [4, 3]);
    label(ctx, 'POLICÍA', 200, 150, 293, 62);
    label(ctx, 'BOGOTÁ', 200, 196, 119, 22, '#c7d8d5');
    strip(ctx, 49, 226, 302, 7);
    for (const x of [54, 346]) stitch(ctx, [[x, 259], [x, 301], [200 + (x - 200) * .65, 337]], '#3f5363', 2);
  }
  ctx.fillStyle = '#203346';
  ctx.fillRect(0, 350, 400, 32);
  stitch(ctx, [[0, 353], [400, 353]], '#425567', 1.8, [4, 3]);
  stitch(ctx, [[0, 378], [400, 378]], '#152a3d', 2);
}

function drawSleeve(ctx) {
  ctx.fillStyle = '#24394c';
  ctx.fillRect(0, 0, 144, 152);
  stitch(ctx, [[5, 5], [139, 5], [139, 146], [5, 146], [5, 5]], '#6d7e89', 2, [4, 3]);
  // Tricolor de la manga y los cerros de Bogotá, dibujados para este parche de tela.
  for (const [y, h, color] of [[12, 14, '#eacc53'], [26, 7, '#4568a3'], [33, 7, '#be5656']]) {
    ctx.fillStyle = color;
    ctx.fillRect(30, y, 84, h);
  }
  stitch(ctx, [[16, 101], [48, 68], [64, 84], [89, 56], [130, 99]], '#bed872', 7);
  label(ctx, 'BOGOTÁ', 72, 121, 104, 20, '#d0ddcc');
}

function drawCap(ctx) {
  ctx.fillStyle = '#254058';
  ctx.fillRect(0, 0, 768, 96);
  for (let x = 0; x <= 768; x += 128) stitch(ctx, [[x, 0], [x, 96]], '#3b5165', 2, [3, 2]);
  ctx.fillStyle = '#1b3146';
  ctx.fillRect(0, 80, 768, 16);
  for (const x of [116, 496]) strip(ctx, x, 53, 156, 10);
  ctx.save();
  ctx.translate(384, 55);
  ctx.scale(1.23, .89);
  label(ctx, 'POLICÍA', 0, 0, 190, 36);
  ctx.restore();
  stitch(ctx, [[0, 86], [768, 86]], '#475c6c', 1, [4, 3]);
}

function drawBrim(ctx) {
  ctx.fillStyle = '#22394f';
  ctx.fillRect(0, 0, 192, 172);
  for (const y of [6, 17, 29]) stitch(ctx, [[0, y], [192, y]], '#4b5d68', 2, [3, 2]);
}

let atlas;
export function patrolFabricAtlas() {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = navy;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const draw = (rect, w, h, paint) => {
    const [x, y, width, height] = rect;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width / w, height / h);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    paint(ctx);
    ctx.restore();
  };
  draw(PATCH.front, 400, 400, ctx => drawPanel(ctx, true));
  draw(PATCH.back, 400, 400, ctx => drawPanel(ctx, false));
  draw(PATCH.sleeve, 144, 152, drawSleeve);
  draw(PATCH.crown, 768, 96, drawCap);
  draw(PATCH.brim, 192, 172, drawBrim);
  atlas = new THREE.CanvasTexture(canvas);
  atlas.name = 'Tela de patrulla de Bogotá';
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  return atlas;
}
