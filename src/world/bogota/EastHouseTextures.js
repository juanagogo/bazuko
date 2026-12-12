// Carpintería y fondos de los salones. Todas estas superficies comparten las dos hojas
// de detalle de la ciudad. El relieve de la puerta se pinta a la escala de cada hoja.
import { rng } from './textures.js';

function panelledDoor(ctx, { x, y, w, h }, seed) {
  const random = rng(seed);
  ctx.save();
  ctx.translate(x, y);
  const wash = ctx.createLinearGradient(0, 0, 0, h);
  wash.addColorStop(0, 'rgba(16,9,4,.62)');
  wash.addColorStop(.17, 'rgba(240,193,131,.08)');
  wash.addColorStop(.72, 'rgba(174,142,87,.04)');
  wash.addColorStop(1, 'rgba(15,10,9,.5)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);
  for (const side of [0, 1]) {
    for (const [top, height] of [[8, 41], [54, 28], [90, 30]]) {
      const left = 6 + 62 * side, width = 52;
      const bevel = (offset, dark, light) => {
        const x = left + offset, y = top + offset, w = width - 2 * offset, h = height - 2 * offset;
        ctx.fillStyle = dark;
        ctx.fillRect(x, y, w, 1.8);
        ctx.fillRect(x, y + 1, 2.8, h - 1);
        ctx.fillStyle = light;
        ctx.fillRect(x, y + h - 1.8, w, 1.8);
        ctx.fillRect(x + w - 2.7, y, 2.7, h - 1);
      };
      bevel(0, 'rgba(10,5,4,.62)', 'rgba(255,222,167,.21)');
      bevel(4, 'rgba(255,222,167,.29)', 'rgba(7,4,3,.51)');
    }
    // Clavos de cabeza redonda y arañazos donde salpica el andén.
    for (const dx of [9, 55]) for (const dy of [6, 51, 86, 122]) {
      const px = dx + side * 63;
      ctx.fillStyle = '#211b16'; ctx.fillRect(px - 1.5, dy - .45, 3, 1.6);
      ctx.fillStyle = '#b09a68'; ctx.fillRect(px - 1, dy - .55, 1.8, .6);
    }
    for (let i = 0; i < 44; i++) {
      ctx.fillStyle = random() < .48 ? 'rgba(201,157,104,.28)' : 'rgba(17,12,8,.27)';
      ctx.fillRect(5 + 62 * side + random() * 54, h - 3 - random() ** 2 * 24, .5 + random() * 2, .5 + random());
    }
  }
  ctx.restore();
}

function windowGlass(ctx, glow, { x, y, w, h }, curtain, seed) {
  const random = rng(seed);
  for (const c of [ctx, glow]) {
    c.save();
    c.translate(x, y);
    c.beginPath(); c.rect(0, 0, w, h); c.clip();
    if (curtain) {
      // Visillo plisado a contraluz, recogido a un lado de la ventana.
      for (const side of [0, 1]) {
        const count = side ? 4 : 7;
        for (let i = 0; i < count; i++) {
          const left = side ? w - 7 * (i + 1) : 7 * i;
          const linen = c.createLinearGradient(left, 0, left + 7, 0);
          linen.addColorStop(0, c === ctx ? '#755941' : '#392210');
          linen.addColorStop(.43, c === ctx ? '#d2b996' : '#996432');
          linen.addColorStop(1, c === ctx ? '#907558' : '#4f2d14');
          c.fillStyle = linen;
          c.fillRect(left, 0, 7.4, h);
        }
        c.fillStyle = 'rgba(30,21,11,.52)';
        c.fillRect(side ? w - 28 : 0, 102, 7 * count, 2);
        c.fillRect(side ? w - 28 : 0, 107, 7 * count, 1);
      }
    }
    if (c === ctx) {
      // Reflejo de aleros, cubiertas escalonadas y cable aéreo en las ventanas cerradas.
      c.fillStyle = 'rgba(20,22,24,.21)';
      c.beginPath(); c.moveTo(-1, h);
      for (let j = 0; j < 3; j++) {
        const roof = h * (.5 + random() * .28);
        c.lineTo(j * 44, roof); c.lineTo(j * 44 + 31, roof - 5); c.lineTo(j * 44 + 44, roof - 4);
      }
      c.lineTo(w, h); c.closePath(); c.fill();
      c.strokeStyle = 'rgba(19,24,25,.39)'; c.lineWidth = .7;
      c.beginPath(); c.moveTo(0, 22 + random() * 15); c.quadraticCurveTo(68, 53, w, 40 + random() * 14); c.stroke();
      c.fillStyle = 'rgba(216,236,247,.075)';
      for (const [x, size] of [[8, 4], [18, 22], [112, 10]]) {
        c.beginPath(); c.moveTo(x, h); c.lineTo(x + 42, 0); c.lineTo(x + size + 42, 0);
        c.lineTo(x + size, h); c.closePath(); c.fill();
      }
    }
    const shade = c.createRadialGradient(64, 60, 22, 64, 60, 83);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.63)');
    c.fillStyle = shade; c.fillRect(0, 0, w, h); c.restore();
  }
}

function bookcase(ctx, c) {
  const { x, y, w, h } = c, random = rng(3279);
  ctx.fillStyle = '#392219'; ctx.fillRect(x, y, w, h);
  const palette = ['#b87e45', '#98402c', '#2d5660', '#788473', '#e1bf83', '#6a2d2b', '#64371f'];
  for (let row = 0; row < 4; row++) {
    const base = y + h - 6 - row * 22;
    ctx.fillStyle = '#915833'; ctx.fillRect(x + 2, base, w - 4, 3);
    ctx.fillStyle = '#bd8e5a'; ctx.fillRect(x + 2, base, w - 4, .85);
    for (let spine = x + 4; spine < x + w - 9;) {
      const width = 2 + Math.floor(random() * 4), height = 11 + random() * 7;
      ctx.fillStyle = palette[Math.floor(random() * palette.length)];
      ctx.fillRect(spine, base - height, width, height);
      ctx.fillStyle = 'rgba(254,216,140,.76)';
      ctx.fillRect(spine, base - height + 3, width, 1);
      ctx.fillRect(spine, base - 3, width, 1);
      spine += width + .4;
    }
  }
}

export function paintHomeTextures(X, E, at) {
  ['doorGreen', 'doorBlue', 'doorRed', 'doorBrown'].forEach((name, i) => panelledDoor(X, at(name), 360 + i));
  ['glassDark', 'glassSky', 'glassLit', 'glassCurtain', 'glassCold'].forEach((name, i) =>
    windowGlass(X, E, at(name), name === 'glassCurtain', 927 + i));

  bookcase(X, at('bookcase'));
  const { x, y, w, h } = at('roomWall');
  for (const c of [X, E]) {
    c.save(); c.translate(x, y); c.scale(w / 64, h / 96);
    const amber = c.createRadialGradient(32, 36, 3, 32, 36, 60);
    amber.addColorStop(0, c === X ? '#e1b07b' : '#f9b961');
    amber.addColorStop(.48, c === X ? '#ae7b52' : '#a85f28');
    amber.addColorStop(1, c === X ? '#553b32' : '#482817');
    c.fillStyle = amber; c.fillRect(0, 0, 64, 96); c.restore();
  }
  for (const [name, heart, edge] of [
    ['geranium', '#ad1330', '#ff716a'], ['coral', '#ce2a4f', '#ffd1ad'], ['leaf', '#33541e', '#9ebf52']
  ]) {
    const c = at(name), tint = X.createLinearGradient(c.x, c.y + c.h, c.x, c.y);
    tint.addColorStop(0, heart); tint.addColorStop(1, edge);
    X.fillStyle = tint; X.fillRect(c.x, c.y, c.w, c.h);
    X.strokeStyle = name === 'leaf' ? 'rgba(205,226,151,.3)' : 'rgba(226,23,46,.28)';
    X.lineWidth = 1.3;
    for (let j = -2; j < 3; j++) {
      X.beginPath(); X.moveTo(c.x + c.w * .5, c.y + c.h);
      X.lineTo(c.x + c.w * (.5 + j * .23), c.y + Math.abs(j) * 6); X.stroke();
    }
  }
  const numerals = at('enamel');
  X.fillStyle = '#14344d'; X.fillRect(numerals.x, numerals.y, numerals.w, numerals.h);
  X.fillStyle = '#fff8d9'; X.textAlign = 'center'; X.textBaseline = 'middle';
  X.font = 'bold 21px Arial, sans-serif';
  for (let i = 0; i < 11; i++) X.fillText(i === 10 ? 'A' : String(i), numerals.x + i * 11 + 5.5, numerals.y + 17, 9);
}
