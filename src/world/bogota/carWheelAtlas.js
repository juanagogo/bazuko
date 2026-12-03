// El ancho de las celdas deja espacio para mipmaps a los lados de la banda y alrededor de cada maza.
const TAU = Math.PI * 2;

function cell(ctx, [x, y, w, h], paint) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.translate(x, y); ctx.scale(w / 128, h / 128);
  paint(ctx);
  ctx.restore();
}

function circle(ctx, x, y, radius, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.arc(x, y, radius, 0, TAU); ctx.fill();
}

function radial(ctx, stops) {
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [offset, color] of stops) grad.addColorStop(offset, color);
  return grad;
}

function bolt(ctx, x, y, size, raised) {
  circle(ctx, x, y, size, raised ? '#464a48' : '#595d5b');
  circle(ctx, x, y, size * .78, '#303332');
  ctx.fillStyle = raised ? '#afb0a8' : '#929691';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i + .5) * TAU / 6, px = x + Math.cos(a) * size * .58, py = y + Math.sin(a) * size * .58;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
}

function hub(ctx, boltCount) {
  ctx.fillStyle = '#909591'; ctx.fillRect(0, 0, 128, 128);
  circle(ctx, 64, 64, 63, radial(ctx, [[0, '#bdc0bc'], [.35, '#a9adaa'], [.4, '#7b827e'], [.46, '#b8bcb8'], [.85, '#b2b6b3'], [1, '#8b918e']]));
  for (let i = 0; i < boltCount; i++) {
    const a = i * TAU / boltCount;
    bolt(ctx, 64 + 42 * Math.cos(a), 64 + 42 * Math.sin(a), 11.3, false);
  }
}

function brake(ctx) {
  ctx.fillStyle = '#131617'; ctx.fillRect(0, 0, 128, 128);
  circle(ctx, 64, 64, 64, radial(ctx, [
    [0, '#2e2f2c'], [.30, '#31332f'], [.35, '#252826'], [.40, '#4a4e4b'],
    [.56, '#555955'], [.64, '#494d49'], [.664, '#3b3935'], [.682, '#191c1b'], [1, '#131617'],
  ]));
  ctx.strokeStyle = '#434742'; ctx.lineWidth = .7;
  for (const r of [29, 34, 38]) {
    ctx.beginPath(); ctx.arc(64, 64, r, 0, TAU); ctx.stroke();
  }
}

function pressedWheel(ctx, bus) {
  ctx.fillStyle = '#555a57'; ctx.fillRect(0, 0, 128, 128);
  const finish = bus ? ['#737972', '#8f9590', '#5c625d'] : ['#717974', '#9ba19c', '#565e5a'];
  circle(ctx, 64, 64, 64, radial(ctx, [
    [0, '#767d77'], [.29, finish[1]], [.39, finish[0]], [.51, finish[2]], [.62, finish[0]],
    [.78, finish[1]], [.89, finish[0]], [.95, finish[1]], [1, '#505651'],
  ]));
  const vents = bus ? 6 : 8;
  for (let i = 0; i < vents; i++) {
    ctx.save(); ctx.translate(64, 64); ctx.rotate(i * TAU / vents);
    ctx.beginPath(); ctx.ellipse(44, 0, bus ? 6 : 8.1, bus ? 9 : 9.8, 0, 0, TAU);
    ctx.strokeStyle = '#656c67'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.fillStyle = '#282c29'; ctx.fill(); ctx.restore();
  }
  const bolts = bus ? 8 : 4, pitch = bus ? 20.5 : 18;
  for (let i = 0; i < bolts; i++) {
    const a = (i + .5) * TAU / bolts;
    bolt(ctx, 64 + Math.cos(a) * pitch, 64 + Math.sin(a) * pitch, bus ? 3.3 : 4.7, true);
  }
  circle(ctx, 64, 64, bus ? 12 : 9, '#515852');
  circle(ctx, 64, 64, bus ? 10 : 7.3, '#91968d');
}

// Muestra continua de dos sectores de neumático. U sigue la rodadura; V sube por el flanco,
// dobla por el hombro y cruza la huella. El desagüe tiene tres canales y tacos de paso alternado.
function tread(ctx) {
  const base = ctx.createLinearGradient(0, 8, 0, 120);
  for (const [offset, shade] of [[0, '#a3a4a0'], [.10, '#d1d3ce'], [.22, '#e7e8e3'], [.34, '#c5c9c4'], [.46, '#dadcd7'], [.7, '#eef0ea'], [1, '#d1d4ce']]) base.addColorStop(offset, shade);
  ctx.fillStyle = base; ctx.fillRect(0, 0, 128, 128);
  ctx.translate(8, 8);
  const cut = (x, near, far, sweep, width) => {
    const bend = near + (far - near) * .48;
    ctx.beginPath(); ctx.moveTo(x, near);
    ctx.quadraticCurveTo(x + sweep * .12, bend, x + sweep, far);
    ctx.lineTo(x + sweep + width, far);
    ctx.quadraticCurveTo(x + width, bend, x + .5, near);
    ctx.closePath(); ctx.fill();
  };
  for (let i = -2; i < 9; i++) {
    const x = i * 112 / 6 + (i % 2 === 0 ? 0 : 1.8);
    ctx.fillStyle = '#80847f';
    cut(x, 30, 57, 6.8, 2.9);
    cut(x + 5, 112, 89, -6, 2.3);
    ctx.fillStyle = '#a5aaa3';
    cut(x + 7, 60, 69, 4, 1.5);
    cut(x - 2, 86, 76, -3.6, 1.4);
  }
  for (const y of [56, 73, 90]) {
    ctx.fillStyle = '#d9dcd5'; ctx.fillRect(-8, y - 1.1, 128, 1.2);
    ctx.fillStyle = '#777c76'; ctx.fillRect(-8, y, 128, 2.7);
  }
  // Estrías finas en una zona del molde; el resto del flanco conserva su acabado liso.
  ctx.strokeStyle = '#bcc0ba'; ctx.lineWidth = .9; ctx.beginPath();
  for (let x = 12; x < 45; x += 3.2) { ctx.moveTo(x, 10); ctx.lineTo(x + 2, 21); }
  ctx.stroke();
}

export function drawWheelAtlas(ctx, rect) {
  cell(ctx, rect.brake, brake);
  cell(ctx, rect.tire, tread);
  cell(ctx, rect.hubFour, c => hub(c, 4));
  cell(ctx, rect.hubFive, c => hub(c, 5));
  cell(ctx, rect.hubSix, c => hub(c, 6));
  cell(ctx, rect.rimAcero, c => pressedWheel(c, false));
  cell(ctx, rect.rimBuseta, c => pressedWheel(c, true));
}
