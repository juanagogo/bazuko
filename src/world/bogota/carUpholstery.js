// Tapicerías pintadas en el atlas de molduras. Los vivos y las franjas se leen a través del vidrio.
const UPHOLSTERY = {
  seat: { base: '#424850', side: '#292d34', insert: '#555c64', edge: '#747a81', thread: '#69717a' },
  seatVinilo: { base: '#373d40', side: '#24282a', insert: '#42484b', edge: '#60696c', thread: '#545a5c' },
  seatPopular: { base: '#414c58', side: '#2a3139', insert: '#54636f', edge: '#7a8c98', thread: '#7f8e9f' },
  seatClasico: { base: '#8c7557', side: '#68553e', insert: '#a28a68', edge: '#bba582', thread: '#c1aa87' },
};

export function drawUpholstery(ctx, rects) {
  for (const [name, colors] of Object.entries(UPHOLSTERY)) {
    const [x, y, w, h] = rects[name];
    const seam = Math.round(w * .17), center = w - seam * 2;
    ctx.fillStyle = colors.base;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = colors.insert;
    ctx.fillRect(x + seam, y, center, h);
    if (name === 'seatClasico') {
      // Vinilo de color miel por fuera y paño listado por dentro.
      ctx.fillStyle = '#70533c';
      for (let u = 6; u < center - 3; u += 11) {
        ctx.fillRect(x + seam + u, y, 2, h);
        ctx.fillRect(x + seam + u + 3, y, 1, h);
      }
    } else if (name === 'seatPopular') {
      // Grupos de hebras claras en espiga entre costuras solas.
      ctx.fillStyle = colors.thread;
      for (let v = 2; v < h - 2; v += 5) for (let u = 3; u < center - 4; u += 8) {
        const offset = Math.floor(v / 5) % 2;
        ctx.fillRect(x + seam + u + offset, y + v, 2, 1);
        ctx.fillRect(x + seam + u + 2 + offset, y + v + 1, 2, 1);
      }
    }
    const falloff = ctx.createLinearGradient(0, y, 0, y + h);
    falloff.addColorStop(0, 'rgba(238,237,229,.08)');
    falloff.addColorStop(.55, 'rgba(22,18,15,0)');
    falloff.addColorStop(1, 'rgba(22,18,15,.32)');
    ctx.fillStyle = falloff;
    ctx.fillRect(x, y, w, h);
    for (const side of [seam, w - seam]) {
      ctx.fillStyle = colors.side;
      ctx.fillRect(x + side - 2, y, 4, h);
      ctx.fillStyle = colors.edge;
      ctx.fillRect(x + side, y, 1.5, h);
    }
    for (const v of [h * .27, h * .66]) {
      ctx.fillStyle = colors.side;
      ctx.fillRect(x + seam + 2, y + v, center - 4, name === 'seatVinilo' ? 2.3 : 1.2);
      ctx.fillStyle = colors.thread;
      for (let u = 4; u < center - 4; u += 5) ctx.fillRect(x + seam + u, y + v - 1, 2, 1);
    }
  }
}

// El dibujo de la escala y la aguja móvil comparten exactamente el mismo arco y la misma unidad.
export const DIAL_KMH = 120;
export const dialAngle = kmh => 2.63 + (Math.PI * 3 - 2 * 2.63) * kmh / DIAL_KMH;

// La aguja central se monta en la geometría. El resto del dibujo se comparte con toda la flota.
export function drawDashboard(ctx, rects) {
  const cell = ([x, y, w, h], draw) => {
    ctx.save(); ctx.translate(x, y);
    const base = ctx.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, '#333941'); base.addColorStop(.28, '#4d5359'); base.addColorStop(1, '#202327');
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    draw();
    ctx.restore();
  };
  const panel = (x, y, w, h, r, color) => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  };
  const circle = (x, y, r, color) => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };
  const line = (x, y, u, v, width, color) => {
    ctx.lineWidth = width; ctx.strokeStyle = color;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(u, v); ctx.stroke();
  };
  const dark = '#0e1215', edge = '#9ba1a3', satin = '#636b72';
  cell(rects.gauges, () => {
    ctx.scale(rects.gauges[2] / 128, rects.gauges[3] / 64);
    panel(4, 5, 120, 55, 15, satin);
    panel(4, 3, 120, 55, 15, dark);
    for (const [x, r, needle] of [[25, 14, 3.4], [64, 23, null], [103, 14, 4.2]]) {
      circle(x, 31, r, edge); circle(x, 31, r - 1.7, '#1c2124');
      const speed = needle === null, count = speed ? DIAL_KMH / 5 : 10;
      for (let i = 0; i <= count; i++) {
        const a = speed ? dialAngle(i * 5) : 2.39 + 4.65 * i / count, c = Math.cos(a), s = Math.sin(a);
        const inner = r - (i % 2 ? 5 : 7);
        line(x + c * inner, 31 + s * inner, x + c * (r - 3), 31 + s * (r - 3),
          i % 2 ? 1 : 1.8, i >= count - 2 ? '#ef6940' : '#e0e5d6');
        if (speed && !(i % 4)) {
          ctx.fillStyle = '#dde4df'; ctx.font = 'bold 4.4px sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(i * 5), x + 12 * c, 31 + 12 * s);
        }
      }
      if (!speed) line(x, 31, x + Math.cos(needle) * (r - 4), 31 + Math.sin(needle) * (r - 4), 2, '#f47943');
      else ctx.fillText('km/h', x, 37);
      circle(x, 31, 2.6, edge);
    }
    panel(56, 40, 16, 5, 1, '#738b82');
    for (let i = 0; i < 5; i++) panel(57 + i * 3, 41, 2, 3, .4, '#243532');
  });
  cell(rects.console, () => {
    panel(3, 4, 58, 30, 4, dark);
    for (const x of [6, 34]) {
      for (let y = 8; y <= 28; y += 5) line(x, y, x + 24, y, 2, satin);
      panel(x + 9, 16, 7, 5, 1, edge);
    }
    panel(24, 37, 16, 9, 2, dark);
    line(28, 44, 32, 39, 2, '#e46447'); line(32, 39, 36, 44, 2, '#e46447');
    line(28, 44, 36, 44, 1.5, '#e46447');
    panel(4, 50, 56, 28, 3, dark);
    panel(19, 55, 36, 8, 1, '#617e73');
    for (let i = 0; i < 6; i++) panel(20 + i * 6, 68, 5, 5, 1, satin);
    for (const [x, y, r] of [[12, 63, 5], [14, 94, 8], [32, 94, 8], [50, 94, 8]]) {
      circle(x, y, r, edge); circle(x, y, r - 1.5, dark);
      line(x, y, x - 2, y - r + 1, 1.5, '#d1e0dd');
    }
    panel(8, 110, 48, 9, 3, dark);
  });
  cell(rects.horn, () => {
    ctx.scale(rects.horn[2] / 64, rects.horn[3] / 64);
    const satinWing = ctx.createLinearGradient(0, 5, 0, 53);
    satinWing.addColorStop(0, '#d0d3d6'); satinWing.addColorStop(.35, '#898f92'); satinWing.addColorStop(1, '#52585e');
    panel(1, 4, 62, 56, 7, dark);
    panel(2, 7, 60, 40, 4, satinWing);
    for (const x of [3, 51]) {
      panel(x, 12, 10, 26, 2, '#24282d');
      line(x + 2, 18, x + 8, 18, 1.5, edge);
      line(x + 5, 15, x + 5, 21, 1.5, edge);
      line(x + 1, 25, x + 9, 25, 1.5, dark);
      line(x + 2, 31, x + 8, 31, 1.5, edge);
    }
    const pad = ctx.createLinearGradient(0, 3, 0, 58);
    pad.addColorStop(0, '#737880'); pad.addColorStop(.16, '#494f56');
    pad.addColorStop(.72, '#363b42'); pad.addColorStop(1, '#23262c');
    panel(14, 1, 36, 62, 8, dark); panel(15, 3, 34, 55, 8, pad);
    panel(17, 6, 30, 45, 7, '#2a2f34'); panel(17, 7, 30, 42, 7, pad);
    // Relieve de bocina en el pulsador central, sin escudo ni texto.
    panel(27, 26, 3, 5, .8, edge);
    line(30, 28, 33, 24, 1.4, edge); line(30, 29, 33, 33, 1.4, edge);
    line(33, 24, 33, 33, 1.4, edge);
    ctx.beginPath(); ctx.arc(33, 28.5, 4.2, -.76, .76); ctx.stroke();
  });
  cell(rects.doorCard, () => {
    panel(1, 4, 62, 31, 5, satin); panel(3, 7, 58, 24, 4, '#353a40');
    panel(43, 9, 15, 8, 3, dark); panel(45, 10, 11, 3, 1, edge);
    panel(9, 25, 39, 9, 3, '#24282c'); panel(10, 24, 37, 3, 1, '#74787b');
    panel(6, 44, 49, 11, 4, dark);
  });
}
