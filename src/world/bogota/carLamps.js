// src/world/bogota/carLamps.js
// Ópticas y parrillas de cada modelo. Una sola descripción en metros sobre la chapa (a desde el eje central, y altura):
// el contorno recorta la malla y también el dibujo del atlas, así que nunca se desalinean. Cada parte de una óptica
// lleva su propio canal de lámpara y comparte el dibujo: de noche solo enciende lo que corresponde. Los faros tienen dos
// dibujos a la misma escala: el de siempre da la luz y otro, oscuro, es lo que se ve con el vidrio apagado (`day`).
// Son datos puros: la geometría los usa también en Node, sin canvas. Ninguna celda lleva emblema ni letrero.

/** Recorta un contorno por una línea vertical (a) u horizontal (y) y se queda con el lado pedido. */
function clip(outline, axis, side, t) {
  const k = axis === 'a' ? 0 : 1, inside = p => side === '<' ? p[k] <= t : p[k] >= t, out = [];
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length];
    if (inside(p)) out.push(p);
    if (inside(p) !== inside(q)) {
      const u = (t - p[k]) / (q[k] - p[k]);
      out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]);
    }
  }
  return out;
}

const bboxOf = outline => {
  const as = outline.map(p => p[0]), ys = outline.map(p => p[1]);
  return [Math.min(...as), Math.max(...as), Math.min(...ys), Math.max(...ys)];
};

// ===== Herramientas de dibujo en metros =====

function kit(ctx, [x, y, w, h], [a0, a1, y0, y1], day = false) {
  const px = a => x + (a - a0) / (a1 - a0) * w, py = v => y + (y1 - v) / (y1 - y0) * h;
  const sx = w / (a1 - a0), sy = h / (y1 - y0);
  const d = {
    ctx, px, py, sx, sy, x, y, w, h, day,
    path(pts) { ctx.beginPath(); pts.forEach(([a, v], i) => (i ? ctx.lineTo(px(a), py(v)) : ctx.moveTo(px(a), py(v)))); ctx.closePath(); },
    open(pts) { ctx.beginPath(); pts.forEach(([a, v], i) => (i ? ctx.lineTo(px(a), py(v)) : ctx.moveTo(px(a), py(v)))); },
    rect(a, v, a2, v2, r = 0) {
      ctx.beginPath();
      const X = px(a), Y = py(v2), W = (a2 - a) * sx, H = (v2 - v) * sy;
      if (r) ctx.roundRect(X, Y, W, H, r * sx); else ctx.rect(X, Y, W, H);
    },
    ell(a, v, ra, rv = ra) { ctx.beginPath(); ctx.ellipse(px(a), py(v), ra * sx, rv * sy, 0, 0, Math.PI * 2); },
    down(v2, v1, stops) { const g = ctx.createLinearGradient(0, py(v2), 0, py(v1)); for (const [t, c] of stops) g.addColorStop(t, c); return g; },
    across(a1_, a2_, stops) { const g = ctx.createLinearGradient(px(a1_), 0, px(a2_), 0); for (const [t, c] of stops) g.addColorStop(t, c); return g; },
    round(a, v, r, stops) {
      // Radial en metros: el atlas no tiene la misma escala en ambos ejes y un círculo sobre la chapa debe seguir siéndolo.
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1); for (const [t, c] of stops) g.addColorStop(t, c);
      return { g, a, v, r };
    },
    fillRound(a, v, ra, rv, stops, r0 = 1) {
      ctx.save(); ctx.translate(px(a), py(v)); ctx.scale(ra * sx, rv * sy);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r0); for (const [t, c] of stops) g.addColorStop(t, c);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    },
    line(pts, width, color, cap = 'round') { d.open(pts); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = cap; ctx.lineJoin = 'round'; ctx.stroke(); },
  };
  return d;
}

// Fondo de una óptica clara: carcasa de plástico transparente sobre lámina cromada. Nunca un círculo blanco sobre negro.
const CLEAR = [[0, '#60666c'], [.16, '#a2a8ae'], [.55, '#c0c5ca'], [1, '#868c93']];
const DARK = [[0, '#0d0e10'], [.3, '#24272b'], [.7, '#1c1e21'], [1, '#0b0c0e']];
// De día, cualquier carcasa es la cavidad oscura detrás del vidrio.
const DAY_HOUSING = [[0, '#0b0d0f'], [.4, '#1e2125'], [.8, '#2b2f33'], [1, '#121416']];
function base(d, box, stops) {
  d.ctx.fillStyle = d.down(box[3], box[2], d.day ? DAY_HOUSING : stops); d.ctx.fillRect(d.x, d.y, d.w, d.h);
}

/**
 * Bahía de reflector: un rectángulo redondeado de facetas cromadas y un capuchón pequeño sobre el bombillo. Da el brillo
 * de un faro real sin dibujar pupila; de día la parte alta queda en sombra de la carcasa.
 */
function bay(d, a0, v0, a1, v1, { r = .022, facets = 13, cap = true, tone = 1 } = {}) {
  if (d.day) { dayBay(d, a0, v0, a1, v1, r, cap); return; }
  const { ctx } = d, ca = (a0 + a1) / 2, cv = (v0 + v1) / 2, ra = (a1 - a0) / 2, rv = (v1 - v0) / 2;
  ctx.save();
  d.rect(a0, v0, a1, v1, r); ctx.clip();
  const c = n => `rgb(${n * tone | 0},${(n + 3) * tone | 0},${(n + 7) * tone | 0})`;
  ctx.fillStyle = d.down(v1, v0, [[0, c(120)], [.38, c(214)], [.62, c(238)], [1, c(150)]]);
  ctx.fillRect(d.px(a0), d.py(v1), (a1 - a0) * d.sx, (v1 - v0) * d.sy);
  // Facetas: tiras alternas; a pocos metros se funden en un brillo con grano.
  const fw = (a1 - a0) / facets;
  for (let i = 0; i < facets; i++) {
    const t = Math.abs((i + .5) / facets - .5) * 2;
    ctx.fillStyle = i % 2 ? `rgba(255,255,255,${.12 - t * .08})` : `rgba(58,64,72,${.05 + t * .11})`;
    ctx.fillRect(d.px(a0 + i * fw), d.py(v1), fw * d.sx, (v1 - v0) * d.sy);
  }
  ctx.strokeStyle = 'rgba(58,64,72,.1)'; ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) { const v = v0 + (v1 - v0) * i / 4; ctx.beginPath(); ctx.moveTo(d.px(a0), d.py(v)); ctx.lineTo(d.px(a1), d.py(v)); ctx.stroke(); }
  // El cuenco se oscurece hacia el borde y se abre en el centro.
  d.fillRound(ca, cv, ra * 1.3, rv * 1.3, [[0, 'rgba(255,255,255,.72)'], [.28, 'rgba(255,255,255,.14)'], [.7, 'rgba(30,34,40,.06)'], [1, 'rgba(30,34,40,.42)']]);
  ctx.restore();
  if (cap) {
    const cr = Math.min(ra, rv) * .24;
    d.fillRound(ca, cv, cr, cr, [[0, '#ffffff'], [.5, '#d9dde1'], [.85, '#7c838a'], [1, '#3e4348']]);
  }
  d.rect(a0, v0, a1, v1, r); ctx.strokeStyle = 'rgba(26,28,32,.6)'; ctx.lineWidth = 1.4; ctx.stroke();
}

/**
 * La misma bahía con el faro apagado: un cuenco liso que refleja el pavimento y deja oscura la parte alta, sin facetas que a
 * pocos metros se lean como cuadrícula. El único punto claro es el tajo de sol sobre el vidrio.
 */
function dayBay(d, a0, v0, a1, v1, r, cap) {
  const { ctx } = d, ca = (a0 + a1) / 2, cv = (v0 + v1) / 2, ra = (a1 - a0) / 2, rv = (v1 - v0) / 2;
  ctx.save();
  d.rect(a0, v0, a1, v1, r); ctx.clip();
  ctx.fillStyle = d.down(v1, v0, [[0, '#121416'], [.34, '#343a40'], [.8, '#858d95'], [1, '#454b52']]);
  ctx.fillRect(d.px(a0), d.py(v1), (a1 - a0) * d.sx, (v1 - v0) * d.sy);
  d.fillRound(ca, cv, ra * 1.05, rv * 1.05, [[0, 'rgba(160,168,176,.66)'], [.5, 'rgba(104,111,118,.34)'], [1, 'rgba(20,22,25,0)']]);
  ctx.restore();
  if (cap) {
    const cr = Math.min(ra, rv) * .26;
    d.fillRound(ca, cv, cr, cr, [[0, '#7b828a'], [.55, '#343840'], [1, '#101215']]);
  }
  d.rect(a0, v0, a1, v1, r); ctx.strokeStyle = 'rgba(5,6,7,.85)'; ctx.lineWidth = 1.4; ctx.stroke();
  const x0 = a0 + (a1 - a0) * .14, x1 = a0 + (a1 - a0) * .44, y0 = v1 - (v1 - v0) * .2, y1 = v1 - (v1 - v0) * .13;
  d.line([[x0, y0], [x1, y1]], 3, 'rgba(255,255,255,.95)');
}

/** Proyector: lente pequeña y oscura con un punto de luz, dentro de su aro. */
function projector(d, a, v, r) {
  if (d.day) {
    d.fillRound(a, v, r * 1.32, r * 1.32, [[0, '#101214'], [.72, '#1b1e21'], [.86, '#6d737a'], [1, '#0d0e10']]);
    d.fillRound(a, v, r, r, [[0, '#3c434a'], [.55, '#1c2024'], [1, '#08090b']]);
    d.fillRound(a - r * .28, v + r * .3, r * .26, r * .26, [[0, 'rgba(255,255,255,.98)'], [.6, 'rgba(255,255,255,.8)'], [1, 'rgba(255,255,255,0)']]);
    return;
  }
  d.fillRound(a, v, r * 1.32, r * 1.32, [[0, '#2a2d31'], [.72, '#34383c'], [.86, '#8d939a'], [1, '#17191c']]);
  d.fillRound(a, v, r, r, [[0, '#f7fbff'], [.2, '#c6d2dc'], [.55, '#566069'], [1, '#14171a']]);
  d.fillRound(a - r * .28, v + r * .3, r * .26, r * .26, [[0, 'rgba(255,255,255,.95)'], [1, 'rgba(255,255,255,0)']]);
}

/** Reflector oval prensado. La visera, el cuenco y el borde cambian de brillo a distinta altura. */
function ovalReflector(d, a, y, w, h, facets) {
  const { ctx } = d;
  ctx.save(); d.ell(a, y, w, h); ctx.clip();
  bay(d, a - w, y - h, a + w, y + h, { r: .02, facets });
  d.line([[a - w * .92, y + h * .07], [a - w * .65, y - h * .54], [a - w * .29, y - h * .66]], 3,
    d.day ? '#8996a0' : '#e2e9ed');
  ctx.restore();
  d.ell(a, y, w, h); ctx.lineWidth = 2.3; ctx.strokeStyle = d.day ? '#68747d' : '#e3e7ea'; ctx.stroke();
}

function amber(d, pts, { ribs = 6 } = {}) {
  const { ctx } = d, b = bboxOf(pts);
  ctx.save(); d.path(pts); ctx.clip();
  ctx.fillStyle = d.down(b[3], b[2], [[0, '#86562a'], [.26, '#d39a57'], [.55, '#c27e36'], [1, '#754720']]);
  ctx.fillRect(d.px(b[0]), d.py(b[3]), (b[1] - b[0]) * d.sx, (b[3] - b[2]) * d.sy);
  const width = (b[1] - b[0]) / ribs;
  for (let i = 1; i < ribs; i++) {
    const a = b[0] + width * i;
    d.line([[a, b[3]], [a, b[2]]], 1.5, 'rgba(86,43,14,.44)', 'butt');
    d.line([[a + width * .14, b[3]], [a + width * .14, b[2]]], 1, 'rgba(255,197,114,.3)', 'butt');
  }
  ctx.restore();
}

/** Plástico transparente encima de todo y borde oscuro de la junta con la chapa. */
function lensFinish(d, o, { gloss = .24 } = {}) {
  const { ctx } = d, b = o.box;
  const g = ctx.createLinearGradient(0, d.py(b[3]), 0, d.py(b[3] - (b[3] - b[2]) * .55));
  if (d.day) {
    // El cielo en el vidrio: una franja arriba que termina en un borde, no una neblina sobre todo el faro.
    g.addColorStop(0, 'rgba(206,222,238,.3)'); g.addColorStop(.62, 'rgba(206,222,238,.14)'); g.addColorStop(.66, 'rgba(206,222,238,0)');
  } else {
    g.addColorStop(0, `rgba(255,255,255,${gloss})`); g.addColorStop(1, 'rgba(255,255,255,0)');
  }
  ctx.fillStyle = g; ctx.fillRect(d.x, d.y, d.w, d.h);
  if (o.end === 'tail') tailGlass(d, o);
}

/**
 * Vidrio de un stop: el plástico se hunde hacia la junta y oscurece abajo, y el cielo queda cortado en una franja
 * arriba. De noche el canal multiplica el dibujo: la franja queda como rojo más vivo, no como blanco.
 */
function tailGlass(d, o) {
  const { ctx } = d, b = o.box, h = b[3] - b[2];
  d.path(o.outline); ctx.strokeStyle = 'rgba(24,2,2,.42)'; ctx.lineWidth = 10; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.fillStyle = d.down(b[2] + h * .45, b[2], [[0, 'rgba(20,2,2,0)'], [1, 'rgba(20,2,2,.3)']]);
  ctx.fillRect(d.x, d.py(b[2] + h * .45), d.w, h * .45 * d.sy);
  const g = ctx.createLinearGradient(0, d.py(b[3]), 0, d.py(b[3] - h * .4));
  g.addColorStop(0, 'rgba(232,240,248,.36)'); g.addColorStop(.8, 'rgba(232,240,248,.16)'); g.addColorStop(.86, 'rgba(232,240,248,0)');
  ctx.fillStyle = g; ctx.fillRect(d.x, d.y, d.w, d.h);
}

function clipped(d, o, draw) {
  const { ctx } = d;
  ctx.save(); ctx.beginPath(); ctx.rect(d.x, d.y, d.w, d.h); ctx.clip();
  draw();
  d.path(o.outline); ctx.strokeStyle = '#08090b'; ctx.lineWidth = 3.4; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
}

// ----- Colas -----

/** Rojo con profundidad: fondo hondo, estrías y celdas más claras por donde sale la luz. */
function redBase(d, pts, { ribs = 11, horizontal = true, hi = '#a81a15', lo = '#5e0807' } = {}) {
  const { ctx } = d, b = bboxOf(pts);
  // El fondo oscuro evita halos en los bordes del stop al generar los mipmaps.
  ctx.fillStyle = '#231214'; ctx.fillRect(d.x, d.y, d.w, d.h);
  ctx.save(); d.path(pts); ctx.clip();
  ctx.fillStyle = d.down(b[3], b[2], [[0, lo], [.42, hi], [.62, hi], [1, lo]]);
  ctx.fillRect(d.px(b[0]), d.py(b[3]), (b[1] - b[0]) * d.sx, (b[3] - b[2]) * d.sy);
  ctx.strokeStyle = 'rgba(30,0,0,.3)'; ctx.lineWidth = 1;
  for (let i = 1; i < ribs; i++) {
    ctx.beginPath();
    if (horizontal) { const v = b[2] + (b[3] - b[2]) * i / ribs; ctx.moveTo(d.px(b[0]), d.py(v)); ctx.lineTo(d.px(b[1]), d.py(v)); } else { const a = b[0] + (b[1] - b[0]) * i / ribs; ctx.moveTo(d.px(a), d.py(b[2])); ctx.lineTo(d.px(a), d.py(b[3])); }
    ctx.stroke();
  }
  ctx.restore();
}
/** Celda de luz roja: lo que brilla de noche. El canal multiplica este color, así que el fondo oscuro no enciende. */
function redCell(d, a0, v0, a1, v1, r = .012) {
  const { ctx } = d;
  d.rect(a0, v0, a1, v1, r);
  ctx.fillStyle = d.down(v1, v0, [[0, '#a01e17'], [.5, '#dc3a2b'], [1, '#941a13']]); ctx.fill();
  ctx.strokeStyle = 'rgba(40,0,0,.55)'; ctx.lineWidth = 1.2; ctx.stroke();
  // El reflector del bombillo detrás de la lente: un punto más claro que le da fondo.
  const rr = Math.min(a1 - a0, v1 - v0) * .42;
  d.fillRound((a0 + a1) / 2, (v0 + v1) / 2, rr, rr, [[0, 'rgba(255,170,140,.5)'], [.45, 'rgba(255,90,60,.18)'], [1, 'rgba(255,90,60,0)']]);
}
function whiteLens(d, pts, { ribs = 6 } = {}) {
  const { ctx } = d, b = bboxOf(pts);
  ctx.save(); d.path(pts); ctx.clip();
  ctx.fillStyle = d.down(b[3], b[2], [[0, '#a4a9ae'], [.5, '#d9dcdf'], [1, '#989da2']]);
  ctx.fillRect(d.px(b[0]), d.py(b[3]), (b[1] - b[0]) * d.sx, (b[3] - b[2]) * d.sy);
  ctx.strokeStyle = 'rgba(70,76,84,.3)'; ctx.lineWidth = 1;
  for (let i = 1; i < ribs; i++) { const a = b[0] + (b[1] - b[0]) * i / ribs; ctx.beginPath(); ctx.moveTo(d.px(a), d.py(b[2])); ctx.lineTo(d.px(a), d.py(b[3])); ctx.stroke(); }
  ctx.restore();
}
const divider = (d, pts, w = 2.6, c = '#0b0606') => d.line(pts, w, c, 'butt');

// ----- Parrillas -----

function honeycomb(d, size, { light = '#2d3033', back = '#08090a', row = .85 } = {}) {
  const { ctx } = d;
  ctx.fillStyle = back; ctx.fillRect(d.x, d.y, d.w, d.h);
  const stepY = size * row;
  const hexagon = (x, y, radius, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const angle = k * Math.PI / 3 + Math.PI / 6, px = x + Math.cos(angle) * radius, py = y + Math.sin(angle) * radius;
      if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  };
  for (let j = 0, y = d.y; y < d.y + d.h + stepY; j++, y += stepY) {
    for (let x = d.x + (j % 2) * size / 2; x < d.x + d.w + size; x += size) {
      hexagon(x, y, size * .54, light);
      hexagon(x, y - size * .06, size * .36, back);
    }
  }
}
function slats(d, box, n, { light = '#55595e', dark = '#121315', back = '#060708' } = {}) {
  const { ctx } = d, [, , y0, y1] = box, h = (y1 - y0) / n;
  ctx.fillStyle = back; ctx.fillRect(d.x, d.y, d.w, d.h);
  for (let i = 0; i < n; i++) {
    const top = y1 - i * h, bot = top - h * .68;
    ctx.fillStyle = d.down(top, bot, [[0, light], [.16, light], [.6, dark], [1, dark]]);
    ctx.fillRect(d.x, d.py(top), d.w, h * .68 * d.sy);
  }
}
/** Marco negro brillante: una franja gruesa siguiendo el contorno, con filo claro arriba. */
function frame(d, o, width, { color = '#0d0e10', edge = 'rgba(150,156,162,.5)' } = {}) {
  // Al espejar una parrilla, el eje del carro queda dentro de ella y no lleva marco.
  const [first, second] = o.outline;
  if (first[0] === 0 && second[0] === 0) d.open([...o.outline.slice(1), first]);
  else d.path(o.outline);
  d.ctx.strokeStyle = color; d.ctx.lineWidth = width; d.ctx.lineJoin = 'round'; d.ctx.stroke();
  d.ctx.strokeStyle = edge; d.ctx.lineWidth = 1.6; d.ctx.stroke();
}
/** Hueco de exploradora: fondo oscuro, faro redondo pequeño y aro de plástico. */
function fogPocket(d, o, a, v, r) {
  const { ctx } = d;
  ctx.fillStyle = '#08090a'; ctx.fillRect(d.x, d.y, d.w, d.h);
  ctx.fillStyle = d.down(o.box[3], o.box[2], [[0, '#1b1d20'], [1, '#2a2d30']]); d.path(o.outline); ctx.fill();
  d.fillRound(a, v, r * 1.25, r * 1.25, [[0, '#15171a'], [.78, '#16181b'], [.86, '#6d7278'], [1, '#111214']]);
  d.fillRound(a, v, r, r, [[0, '#f4f7fa'], [.3, '#bfc6cd'], [.7, '#6c747c'], [1, '#2a2e33']]);
}

// ===== Las ópticas =====

const OPTIC_LIST = {
  // Citadino: faro grande en flecha que nace junto a la parrilla y sube por el guardabarro hacia el pilar.
  citadinoHead: {
    end: 'nose', flare: true, bulge: .016,
    outline: [[.310, .717], [.345, .755], [.542, .767], [.724, .795], [.890, .850], [.934, .856], [.895, .777], [.759, .658], [.636, .610], [.477, .610], [.391, .646]],
    parts: [{ where: [['a', '<', .762]], lamp: 'HEAD' }, { where: [['a', '>', .762]], lamp: 'signal' }],
    art(d, o) {
      base(d, o.box, CLEAR);
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        ovalReflector(d, .512, .683, .114, .063, 15);
        ovalReflector(d, .684, .721, .067, .045, 9);
        d.line([[.360, .729], [.535, .747], [.710, .776], [.830, .815], [.911, .844]], 4,
          d.day ? '#88959f' : '#e1e8ed');
        // El intermitente ocupa el extremo bajo de la aleta; el resto es la lámina del faro tras el vidrio claro.
        amber(d, [[.762, .660], [.762, .718], [.887, .791], [.927, .817], [.908, .747]]);
        d.line([[.766, .746], [.833, .786], [.892, .824]], 3, d.day ? '#71808c' : '#d6e1e5');
        lensFinish(d, o);
        d.ctx.restore();
      });
    },
  },
  // Frente del sedán: la guía bordea el reflector principal y continúa bajo la óptica hacia la parrilla.
  sedanPopularHead: {
    end: 'nose', flare: true, bulge: .012,
    outline: [[.334, .754], [.365, .812], [.568, .835], [.839, .867], [1.053, .889], [1.107, .865], [1.013, .765], [.860, .700], [.530, .697], [.396, .714]],
    parts: [{ where: [['a', '<', .881]], lamp: 'HEAD' }, { where: [['a', '>', .881]], lamp: 'signal' }],
    art(d, o) {
      base(d, o.box, CLEAR);
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        bay(d, .385, .721, .560, .803, { facets: 7, r: .017, cap: false });
        ovalReflector(d, .722, .776, .138, .052, 14);
        amber(d, [[.882, .751], [.90, .813], [1.055, .847], [1.07, .826], [.956, .768]], { ribs: 7 });
        const guide = [[.405, .795], [.735, .837], [1.039, .863], [1.013, .814], [.891, .741], [.821, .718], [.500, .714]];
        d.line(guide, 5.5, d.day ? '#8997a0' : '#e9ecea');
        d.line([[.413, .799], [.690, .835]], 1.5, 'rgba(255,255,255,.9)');
        lensFinish(d, o);
        d.ctx.restore();
      });
    },
  },
  // Hatch compacto: reflector ancho bajo el capó y direccional ámbar en la esquina.
  hatchPopularHead: {
    end: 'nose', flare: true, bulge: .01,
    outline: [[.287, .652], [.270, .674], [.270, .762], [.290, .786], [.728, .786], [.812, .768], [.843, .732], [.81, .676], [.72, .652]],
    parts: [{ where: [['a', '<', .665]], lamp: 'HEAD' }, { where: [['a', '>', .665]], lamp: 'signal' }],
    art(d, o) {
      base(d, o.box, [[0, '#3d4143'], [.31, '#879098'], [.55, '#aeb4b7'], [1, '#595c5e']]);
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        bay(d, .282, .66, .663, .778, { facets: 14, r: .014, cap: false });
        // El vidrio prismático separa los campos del reflector y deja una nervadura horizontal baja.
        const rib = d.day ? 'rgba(28,34,37,.23)' : 'rgba(72,82,84,.41)';
        for (const a of [.322, .388, .459, .529, .599]) d.line([[a, .668], [a, .773]], 1.6, rib, 'butt');
        d.line([[.29, .692], [.661, .692]], 2.1, rib, 'butt');
        amber(d, [[.665, .64], [.665, .80], [.86, .80], [.86, .64]], { ribs: 8 });
        divider(d, [[.665, .649], [.665, .79]], 3.5, '#191a1c');
        lensFinish(d, o);
        d.ctx.restore();
      });
    },
  },
  // Sedán deportivo: ranura fina y angulosa con punta aguda hacia atrás; fondo negro, proyector y tira de luz.
  sedanDeportivoHead: {
    end: 'nose', flare: true, bulge: .006,
    outline: [[.50, .622], [.45, .66], [.80, .712], [1.10, .775], [1.32, .828], [1.06, .73], [.78, .636]],
    parts: [{ where: [['a', '<', 1.0]], lamp: 'HEAD' }, { where: [['a', '>', 1.0]], lamp: 'signal' }],
    art(d, o) {
      base(d, o.box, DARK);
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        d.fillRound(.66, .668, .2, .05, [[0, 'rgba(120,130,140,.5)'], [1, 'rgba(120,130,140,0)']]);
        projector(d, .615, .664, .036);
        bay(d, .71, .655, .885, .722, { facets: 5, cap: false, tone: .62, r: .012 });
        // Tira diurna a lo largo del filo alto, hasta la punta.
        d.line([[.47, .655], [.80, .704], [1.10, .768], [1.3, .82]], 3.6, d.day ? '#777e86' : '#f2f6ff');
        amber(d, [[1.0, .68], [1.0, .742], [1.34, .84], [1.34, .68]], { ribs: 8 });
        lensFinish(d, o, { gloss: .16 });
        d.ctx.restore();
      });
    },
  },
  // Camioneta compacta: dos cuencos halógenos bajo una sola franja estriada de intermitencia.
  suvHead: {
    end: 'nose', flare: true, bulge: .008,
    outline: [[.413, .809], [.402, .838], [.405, .947], [.441, 1.007], [.728, 1.020], [.931, 1.034], [.974, 1.016], [.954, .943], [.896, .854], [.799, .824]],
    parts: [{ where: [['y', '<', .978]], lamp: 'HEAD' }, { where: [['y', '>', .978]], lamp: 'signal' }],
    art(d, o) {
      base(d, o.box, DARK);
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        for (const [a, y, w, h] of [[.540, .894, .099, .068], [.771, .903, .120, .082]]) {
          d.ctx.save(); d.ell(a, y, w, h); d.ctx.clip();
          bay(d, a - w, y - h, a + w, y + h, { facets: 10, r: .035 });
          if (d.day) {
            // La media luna recoge el cielo en el polo inferior de la copa, aunque el bombillo esté apagado.
            d.line([[a - w * .82, y - h * .25], [a - w * .61, y - h * .60], [a - w * .14, y - h * .76], [a + w * .47, y - h * .57]],
              4.2, '#a1a9ae');
            d.line([[a - w * .58, y + h * .41], [a - w * .22, y + h * .58]], 3.4, 'rgba(255,255,255,.88)');
            d.fillRound(a, y, w * .19, h * .24, [[0, '#b5a896'], [.42, '#918d82'], [1, 'rgba(122,124,121,0)']]);
          }
          d.ctx.restore();
          d.ell(a, y, w, h); d.ctx.strokeStyle = d.day ? '#969fa4' : '#a8b1b4'; d.ctx.lineWidth = 2.8; d.ctx.stroke();
        }
        const strip = [[.39, .978], [.39, 1.05], [.99, 1.05], [.99, .978]];
        if (d.day) {
          d.path(strip); d.ctx.fillStyle = d.down(1.03, .978, [[0, '#858d92'], [.45, '#a5aaab'], [1, '#4e565b']]); d.ctx.fill();
          for (let a = .44; a < .97; a += .032) d.line([[a, .981], [a + .012, 1.03]], 1.1, '#70787a', 'butt');
        } else whiteLens(d, strip, { ribs: 20 });
        d.fillRound(.49, .994, .041, .013, [[0, '#c69662'], [.4, '#bab1a4'], [1, 'rgba(171,172,170,0)']]);
        divider(d, [[.392, .978], [.969, .978]], 2.1, '#44474b');
        lensFinish(d, o, { gloss: .13 });
        d.ctx.restore();
      });
    },
  },
  // Reflector principal bajo vidrio claro, con la direccional dentro de una segunda cámara que dobla por la aleta.
  pickupHead: {
    end: 'nose', flare: true, bulge: .015,
    outline: [[.511, .914], [.536, .984], [.569, 1.078], [.589, 1.092], [.836, 1.106], [1.057, 1.105], [1.229, 1.098], [1.235, 1.083], [1.169, 1.035], [1.088, .989], [.943, .958], [.77, .932], [.572, .913]],
    parts: [{ where: [['a', '<', .909]], lamp: 'HEAD' }, { where: [['a', '>', .909]], lamp: 'signal' }],
    art(d, o) {
      base(d, o.box, CLEAR);
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        // Un solo reflector halógeno grande. El borde oblicuo de la cuba llega al cromo central.
        const bowl = [[.536, .922], [.572, 1.042], [.606, 1.07], [.845, 1.078], [.887, 1.048], [.894, .963], [.837, .945], [.656, .920]];
        d.ctx.save(); d.path(bowl); d.ctx.clip();
        bay(d, .526, .906, .902, 1.087, { facets: 16, r: .015 });
        d.line([[.545, .95], [.625, .946], [.697, .949], [.783, .941], [.873, .957]], 2.7,
          d.day ? 'rgba(137,151,160,.84)' : 'rgba(239,243,246,.86)');
        for (let i = 0; i < 4; i++) {
          const a = .573 + i * .076, inward = .71 - a;
          d.line([[a, .932], [a + inward * .22, .957], [a + inward * .5, .978]], 1.4,
            d.day ? 'rgba(154,165,173,.72)' : 'rgba(238,244,247,.76)');
        }
        d.ctx.restore();
        d.path(bowl); d.ctx.strokeStyle = d.day ? '#849099' : '#eaf0f4'; d.ctx.lineWidth = 2.1; d.ctx.stroke();
        bay(d, .920, .951, 1.218, 1.082, { facets: 11, cap: false, tone: .87, r: .019 });
        // Se ve el bombillo ámbar dentro del vidrio incoloro, rodeado por el reflector lateral.
        d.fillRound(1.005, 1.018, .034, .025, [[0, '#c27532'], [.45, '#91603e'], [1, 'rgba(70,48,35,0)']]);
        for (let n = 0; n < 4; n++) {
          const y = .974 + n * .024;
          d.line([[.94, y], [1.08, y + .007], [1.199, y + .023]], 1.1, 'rgba(75,86,95,.48)');
        }
        divider(d, [[.897, .935], [.900, 1.051], [.881, 1.092]], 4.8, d.day ? '#47505a' : '#bcc7cd');
        d.line([[.561, 1.073], [.77, 1.085], [.97, 1.088], [1.23, 1.091]], 3.3, d.day ? '#89939b' : '#e2e8eb');
        lensFinish(d, o, { gloss: .2 });
        d.ctx.restore();
      });
    },
  },
  // Furgón: faro alto y vertical, con dos reflectores uno sobre otro y la direccional en la columna exterior.
  furgonHead: {
    end: 'nose', flare: true, bulge: .008,
    outline: [[.40, .79], [.38, 1.0], [.44, 1.042], [.78, 1.036], [.86, .99], [.86, .83], [.76, .775], [.46, .775]],
    parts: [{ where: [['a', '<', .76]], lamp: 'HEAD' }, { where: [['a', '>', .76]], lamp: 'signal' }],
    art(d, o) {
      base(d, o.box, CLEAR);
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        bay(d, .43, .905, .735, 1.02, { facets: 8 });
        bay(d, .43, .79, .735, .892, { facets: 8, tone: .94 });
        amber(d, [[.76, .7], [.76, 1.06], [.9, 1.06], [.9, .7]], { ribs: 3 });
        divider(d, [[.76, .7], [.76, 1.06]], 2.4, '#26292c');
        lensFinish(d, o);
        d.ctx.restore();
      });
    },
  },

  // ----- Colas -----

  // En la esquina del portón, dos cámaras redondas rojas sobre una banda corta de luz clara.
  citadinoTail: {
    end: 'tail', flare: true, bulge: .007,
    outline: [[.479, .795], [.466, .903], [.504, 1.071], [.604, 1.161], [.720, 1.193], [.850, 1.143], [.894, 1.017], [.855, .863], [.722, .786], [.576, .770]],
    parts: [{ where: [['y', '>', .902]], lamp: 'TAIL' }, { where: [['y', '<', .902], ['a', '>', .666]], lamp: 'signal' }, { where: [['y', '<', .902], ['a', '<', .666]], lamp: 'OFF' }],
    art(d, o) {
      redBase(d, o.outline, { ribs: 14 });
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        for (const [a, v, radius] of [[.705, 1.090, .076], [.646, .965, .058]]) {
          d.fillRound(a, v, radius * 1.29, radius, [[0, '#e9573b'], [.48, '#991b18'], [.72, '#711619'], [.82, '#df432d'], [.94, '#a4241e'], [1, '#5a151a']]);
        }
        amber(d, [[.666, .807], [.666, .881], [.803, .904], [.814, .851]], { ribs: 6 });
        whiteLens(d, [[.495, .799], [.488, .867], [.657, .880], [.657, .809]], { ribs: 6 });
        lensFinish(d, o, { gloss: .14 });
        d.ctx.restore();
      });
    },
  },
  // El stop trapezoidal dobla sobre la aleta; el freno rodea la cámara clara cercana a la junta del baúl.
  sedanPopularTail: {
    end: 'tail', flare: true, bulge: .006,
    outline: [[.44, .818], [.475, .968], [.567, .998], [.837, 1.014], [1.019, .987], [1.103, .940], [1.031, .844], [.901, .789], [.532, .793]],
    parts: [{ where: [['y', '>', .904]], lamp: 'TAIL' }, { where: [['y', '<', .904], ['a', '>', .695]], lamp: 'TAIL' }, { where: [['y', '<', .904], ['a', '<', .695], ['y', '>', .849]], lamp: 'signal' }, { where: [['y', '<', .849], ['a', '<', .695]], lamp: 'OFF' }],
    art(d, o) {
      redBase(d, o.outline, { ribs: 9 });
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        redCell(d, .520, .919, 1.048, .981, .027);
        redCell(d, .719, .822, .974, .898, .020);
        d.line([[.544, .962], [.831, .975], [.997, .955], [1.032, .934], [.936, .851], [.754, .840]], 4, '#f04a35');
        amber(d, [[.485, .852], [.495, .904], [.689, .903], [.689, .852]], { ribs: 6 });
        whiteLens(d, [[.497, .820], [.493, .846], [.689, .847], [.682, .820]], { ribs: 7 });
        divider(d, [[.702, .812], [.706, .911]], 2);
        lensFinish(d, o, { gloss: .13 });
        d.ctx.restore();
      });
    },
  },
  // Hatch compacto: stop horizontal en esquina, con ámbar y reversa hacia el portón.
  hatchPopularTail: {
    end: 'tail', flare: true, bulge: .007,
    outline: [[.405, .721], [.382, .744], [.382, .847], [.411, .87], [.705, .87], [.78, .843], [.791, .76], [.755, .722]],
    parts: [{ where: [['a', '>', .54]], lamp: 'TAIL' }, { where: [['a', '<', .54], ['y', '>', .796]], lamp: 'signal' }, { where: [['a', '<', .54], ['y', '<', .796]], lamp: 'OFF' }],
    art(d, o) {
      redBase(d, o.outline, { ribs: 10, hi: '#a71914', lo: '#660d08' });
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        redCell(d, .55, .801, .785, .871, .011);
        redCell(d, .55, .721, .785, .79, .011);
        amber(d, [[.37, .796], [.37, .88], [.54, .88], [.54, .796]]);
        whiteLens(d, [[.37, .71], [.37, .796], [.54, .796], [.54, .71]]);
        divider(d, [[.54, .71], [.54, .88]], 3.8);
        divider(d, [[.37, .796], [.8, .796]], 3);
        lensFinish(d, o, { gloss: .14 });
        d.ctx.restore();
      });
    },
  },
  // Sedán deportivo: ranura fina y angulosa con dos barras de luz; la punta corre hacia el costado.
  sedanDeportivoTail: {
    end: 'tail', flare: true, bulge: .005,
    outline: [[.50, .945], [.46, .985], [.86, 1.014], [1.16, 1.018], [1.32, .985], [1.06, .935], [.76, .925]],
    parts: [{ where: [['a', '>', .74]], lamp: 'TAIL' }, { where: [['a', '<', .74], ['a', '>', .60]], lamp: 'signal' }, { where: [['a', '<', .60]], lamp: 'OFF' }],
    art(d, o) {
      redBase(d, o.outline, { ribs: 4, hi: '#6e0d0b', lo: '#2d0404' });
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        d.line([[.76, .992], [.92, 1.002], [1.16, 1.002], [1.28, .985]], 5.5, '#ff4632', 'butt');
        d.line([[.78, .948], [1.04, .95], [1.2, .972]], 4.5, '#e1281d', 'butt');
        amber(d, [[.60, .9], [.60, 1.03], [.74, 1.03], [.74, .9]], { ribs: 4 });
        whiteLens(d, [[.44, .9], [.44, 1.03], [.60, 1.03], [.60, .9]], { ribs: 4 });
        divider(d, [[.60, .9], [.60, 1.03]]); divider(d, [[.74, .9], [.74, 1.03]]);
        lensFinish(d, o, { gloss: .12 });
        d.ctx.restore();
      });
    },
  },
  // Camioneta: columna estrecha junto al portón, con la direccional circular entre freno y reversa.
  suvTail: {
    end: 'tail', flare: true, bulge: .008,
    outline: [[.619, .873], [.603, .909], [.605, 1.118], [.622, 1.218], [.648, 1.261], [.728, 1.272], [.795, 1.239], [.858, 1.167], [.883, .982], [.85, .898], [.795, .865]],
    parts: [{ where: [['y', '>', 1.082]], lamp: 'TAIL' }, { where: [['y', '<', 1.082], ['y', '>', .967]], lamp: 'signal' }, { where: [['y', '<', .967]], lamp: 'OFF' }],
    art(d, o) {
      redBase(d, o.outline, { ribs: 15, hi: '#9b201d', lo: '#440a0a' });
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        redCell(d, .634, 1.096, .808, 1.232, .045);
        d.ctx.save(); d.ell(.716, 1.026, .069, .053); d.ctx.clip();
        whiteLens(d, [[.636, .966], [.636, 1.085], [.806, 1.085], [.806, .966]], { ribs: 12 });
        d.fillRound(.714, 1.025, .032, .025, [[0, '#ddaa75'], [.55, '#cfb797'], [1, 'rgba(170,143,115,0)']]);
        d.ctx.restore();
        whiteLens(d, [[.654, .899], [.653, .929], [.676, .948], [.775, .951], [.792, .923], [.768, .9]], { ribs: 8 });
        lensFinish(d, o, { gloss: .11 });
        d.ctx.restore();
      });
    },
  },
  // Piloto alto en la esquina del platón. Las dos cámaras rojas envuelven la franja clara de giro y reversa.
  pickupTail: {
    end: 'tail', flare: true, bulge: .009,
    outline: [[.697, .825], [.697, 1.158], [.704, 1.173], [.798, 1.173], [.859, 1.157], [.924, 1.114], [.989, 1.033], [1.013, .909], [1.008, .852], [.99, .824], [.936, .815], [.717, .815]],
    parts: [{ where: [['y', '>', 1.018]], lamp: 'TAIL' }, { where: [['y', '<', 1.018], ['y', '>', .943], ['a', '>', .818]], lamp: 'signal' }, { where: [['y', '<', 1.018], ['y', '>', .943], ['a', '<', .818]], lamp: 'OFF' }, { where: [['y', '<', .943]], lamp: 'TAIL' }],
    art(d, o) {
      redBase(d, o.outline, { ribs: 21, hi: '#ae1424', lo: '#550816' });
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        redCell(d, .703, 1.033, .887, 1.16, .022);
        redCell(d, .713, .855, .903, .933, .018);
        whiteLens(d, [[.70, .946], [.70, 1.006], [.808, 1.008], [.879, .990], [.867, .948]], { ribs: 10 });
        amber(d, [[.826, .959], [.829, .990], [.864, .989], [.870, .962]], { ribs: 4 });
        d.line([[.698, 1.023], [.821, 1.024], [.986, 1.01]], 2.9, '#797a7e');
        d.line([[.697, .942], [.878, .938], [1.008, .95]], 1.7, '#440714');
        lensFinish(d, o, { gloss: .12 });
        d.ctx.restore();
      });
    },
  },
  // Furgón: columna alta en la esquina de las puertas de atrás.
  furgonTail: {
    end: 'tail', flare: true, bulge: .004,
    outline: [[.60, .84], [.60, 1.28], [.63, 1.31], [.77, 1.31], [.80, 1.28], [.80, .84]],
    parts: [{ where: [['y', '>', 1.08]], lamp: 'TAIL' }, { where: [['y', '<', 1.08], ['y', '>', .99]], lamp: 'signal' }, { where: [['y', '<', .99], ['y', '>', .90]], lamp: 'OFF' }, { where: [['y', '<', .90]], lamp: 'TAIL' }],
    art(d, o) {
      redBase(d, o.outline, { ribs: 18 });
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        redCell(d, .615, 1.10, .785, 1.29, .012);
        amber(d, [[.55, .99], [.55, 1.08], [.85, 1.08], [.85, .99]], { ribs: 5 });
        whiteLens(d, [[.55, .90], [.55, .99], [.85, .99], [.85, .90]], { ribs: 5 });
        for (const v of [1.08, .99, .90]) divider(d, [[.55, v], [.85, v]]);
        lensFinish(d, o, { gloss: .12 });
        d.ctx.restore();
      });
    },
  },

  // ----- Parrillas y tomas de aire (mitad, en espejo desde el eje central) -----

  // Citadino: parrilla alta pequeña y toma baja grande.
  citadinoGrille: { end: 'nose', trim: true, metal: .22,
    outline: [[0, .653], [0, .725], [.21, .727], [.328, .740], [.32, .701], [.25, .666]],
    art(d, o) { slats(d, o.box, 2); frame(d, o, 4); },
  },
  citadinoIntake: { end: 'nose', trim: true, metal: .1,
    outline: [[0, .354], [0, .60], [.394, .605], [.477, .582], [.492, .547], [.444, .396], [.391, .364]],
    art(d, o) { honeycomb(d, 15); frame(d, o, 6, { color: '#111214', edge: 'rgba(90,94,98,.5)' }); },
  },
  citadinoFog: { end: 'nose', trim: true, metal: .1,
    outline: [[.554, .388], [.587, .458], [.733, .515], [.813, .517], [.801, .417], [.753, .380]],
    art(d, o) { fogPocket(d, o, .713, .442, .041); },
  },
  // Sedán popular: parrilla ancha con barra cromada; toma baja sencilla.
  sedanPopularGrille: { end: 'nose', trim: true, metal: .2,
    outline: [[0, .650], [0, .790], [.197, .791], [.381, .813], [.456, .815], [.533, .714], [.507, .698], [.408, .698], [.320, .689], [.194, .659]],
    art(d, o) { slats(d, o.box, 5, { light: '#4b4f54' }); frame(d, o, 5, { color: '#17191b', edge: 'rgba(120,125,130,.55)' }); },
  },
  sedanPopularIntake: { end: 'nose', trim: true, metal: .1,
    outline: [[0, .334], [0, .553], [.460, .553], [.541, .476], [.578, .363], [.504, .341]],
    art(d, o) { slats(d, o.box, 4, { light: '#52595e', dark: '#171a1c' }); frame(d, o, 4, { color: '#151719', edge: 'rgba(90,94,98,.5)' }); },
  },
  sedanPopularFog: { end: 'nose', trim: true, metal: .1,
    outline: [[.601, .395], [.634, .526], [.722, .563], [.957, .549], [.936, .496], [.791, .404]],
    art(d, o) { fogPocket(d, o, .758, .477, .042); },
  },
  // Dos ranuras bajo el travesaño del capó. La defensa tiene su propia toma de plástico.
  hatchPopularGrille: { end: 'nose', trim: true, metal: .2,
    outline: [[0, .655], [0, .741], [.207, .74], [.23, .72], [.215, .659]],
    art(d, o) { slats(d, o.box, 2, { light: '#737778', dark: '#35383a' }); frame(d, o, 8, { color: '#161719' }); },
  },
  hatchPopularIntake: { end: 'nose', trim: true, metal: .1,
    outline: [[0, .396], [0, .468], [.35, .468], [.405, .439], [.381, .403]],
    art(d, o) { slats(d, o.box, 2, { light: '#464a4e', dark: '#141618' }); frame(d, o, 8, { color: '#25282b' }); },
  },
  hatchPopularFog: { end: 'nose', trim: true, metal: .1,
    outline: [[.60, .43], [.60, .50], [.68, .535], [.80, .50], [.80, .43], [.70, .405]],
    art(d, o) { fogPocket(d, o, .70, .465, .036); },
  },
  // Sedán deportivo: parrilla de cinco lados con marco negro brillante; panal fino por dentro.
  sedanDeportivoGrille: { end: 'nose', trim: true, metal: .3,
    outline: [[0, .405], [0, .665], [.40, .652], [.50, .615], [.39, .44]],
    art(d, o) { honeycomb(d, 9.5, { light: '#303337', back: '#050506' }); frame(d, o, 11, { color: '#050506', edge: 'rgba(150,156,162,.42)' }); },
  },
  sedanDeportivoIntake: { end: 'nose', trim: true, metal: .1,
    outline: [[0, .245], [0, .325], [.50, .335], [.62, .30], [.50, .25]],
    art(d, o) { slats(d, o.box, 2, { light: '#2a2c2f', dark: '#0e0f10' }); frame(d, o, 4, { color: '#0d0e0f', edge: 'rgba(90,94,98,.4)' }); },
  },
  sedanDeportivoFog: { end: 'nose', trim: true, metal: .22,
    outline: [[.63, .36], [.60, .44], [.72, .50], [.88, .47], [.88, .40], [.78, .345]],
    art(d, o) { fogPocket(d, o, .745, .425, .032); },
  },
  // Camioneta: tres travesaños de canto brillante entre los faros, con los soportes al fondo.
  suvGrille: { end: 'nose', trim: true, metal: .47,
    outline: [[0, .799], [0, 1.012], [.43, 1.007], [.408, .951], [.397, .823], [.38, .806]],
    art(d, o) {
      d.ctx.fillStyle = '#101519'; d.ctx.fillRect(d.x, d.y, d.w, d.h);
      for (const a of [.084, .228, .358]) d.line([[a, .802], [a + .016, 1.01]], 4.5, '#394044', 'butt');
      for (const y of [.828, .905, .984]) {
        const end = y > .96 ? .43 : .403;
        d.path([[0, y - .018], [0, y + .010], [end, y + .018], [end, y - .008]]);
        d.ctx.fillStyle = d.down(y + .017, y - .018, [[0, '#c1c8cd'], [.28, '#dbe0df'], [.53, '#a6b0b7'], [.82, '#525e65'], [1, '#242b2f']]); d.ctx.fill();
      }
      frame(d, o, 2.7, { color: '#313a40', edge: '#a5acaf' });
    },
  },
  suvIntake: { end: 'nose', trim: true, metal: .1,
    outline: [[0, .454], [0, .625], [.415, .623], [.477, .602], [.543, .489], [.519, .459]],
    art(d, o) {
      slats(d, o.box, 6, { light: '#424a4e', dark: '#1d2427', back: '#090d0e' });
      for (let a = .038; a < .55; a += .073) d.line([[a, .45], [a - .018, .63]], 3, '#333b40', 'butt');
      frame(d, o, 5, { color: '#141617', edge: '#4b5052' });
    },
  },
  suvFog: { end: 'nose', trim: true, metal: .1,
    outline: [[.625, .528], [.60, .591], [.626, .617], [.815, .636], [.861, .619], [.855, .554], [.806, .503], [.695, .501]],
    art(d, o) { fogPocket(d, o, .746, .562, .047); },
  },
  // Trapecio invertido con tres lamas estrechas sobre las costillas del radiador. El marco metálico está en relieve.
  pickupGrille: { end: 'nose', trim: true, metal: .27,
    outline: [[0, .873], [0, 1.095], [.34, 1.095], [.399, 1.086], [.568, 1.086], [.540, 1.015], [.509, .922], [.481, .887], [.44, .873]],
    art(d, o) {
      d.ctx.fillStyle = '#0d1013'; d.ctx.fillRect(d.x, d.y, d.w, d.h);
      for (let i = 0; i < 18; i++) {
        const a = .012 + i * .032;
        d.line([[a, .873], [a, 1.098]], i % 5 ? .8 : 2.1, i % 5 ? '#262b2e' : '#33383b');
      }
      for (const y of [.925, .979, 1.033]) {
        const top = [[0, y], [.232, y], [.31, y + .008], [.566, y + .011]];
        d.line(top, 8.5, '#252b30', 'butt'); d.line(top, 5, '#56606a', 'butt');
        d.line(top.map(([a, v]) => [a, v + .004]), 1.5, '#8a939a', 'butt');
      }
      frame(d, o, 4, { color: '#92999e', edge: '#bbc2c6' });
    },
  },
  pickupIntake: { end: 'nose', trim: true, metal: .1,
    outline: [[0, .590], [0, .757], [.489, .751], [.466, .647], [.448, .613], [.410, .595]],
    art(d, o) {
      slats(d, o.box, 4, { light: '#41474b', dark: '#15191b' });
      for (let i = 0; i < 6; i++) d.line([[.042 + .079 * i, .59], [.047 + .079 * i, .76]], 1.6, '#25292a');
      frame(d, o, 5, { color: '#151819', edge: '#41464a' });
    },
  },
  pickupFog: { end: 'nose', trim: true, metal: .1,
    outline: [[.604, .616], [.622, .67], [.646, .726], [.681, .744], [.772, .772], [.815, .767], [.843, .741], [.85, .703], [.835, .659], [.806, .640], [.746, .634]],
    art(d, o) {
      fogPocket(d, o, .783, .701, .049);
      for (let i = 0; i < 3; i++) d.line([[.617, .638 + i * .021], [.717, .655 + i * .022]], 1.6, '#34393c');
      d.ell(.783, .701, .054); d.ctx.strokeStyle = '#8a9297'; d.ctx.lineWidth = 3; d.ctx.stroke();
    },
  },
  // Todoterreno cerrado: lente rasgada, tres diodos junto a la parrilla y un proyector bajo la ceja cromada.
  todoterrenoPatrullaHead: {
    end: 'nose', flare: true, dayY: 2272, bulge: .006,
    outline: [[.465, 1.098], [.515, 1.145], [.665, 1.152], [.856, 1.172], [1.025, 1.192], [1.156, 1.215],
      [1.123, 1.176], [1.006, 1.129], [.875, 1.066], [.814, 1.047], [.711, 1.043], [.555, 1.065]],
    parts: [{ where: [['a', '<', 1.021]], lamp: 'HEAD' }, { where: [['a', '>', 1.021]], lamp: 'signal' }],
    art(d, o) {
      base(d, o.box, DARK);
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        bay(d, .525, 1.078, .691, 1.128, { facets: 7, r: .014, cap: false });
        d.line([[.473, 1.105], [.557, 1.079], [.718, 1.055], [.814, 1.056], [.874, 1.077], [1.01, 1.147], [1.146, 1.201]],
          4.1, d.day ? '#939ea4' : '#edf4fd');
        for (const a of [.542, .599, .656]) {
          const y = 1.101 + (a - .542) * .055;
          d.path([[a - .020, y - .011], [a - .004, y + .015], [a + .026, y + .018], [a + .014, y - .008]]);
          d.ctx.fillStyle = d.day ? '#a0abb0' : '#edf4ff'; d.ctx.fill();
        }
        projector(d, .783, 1.106, .043);
        d.line([[.506, 1.137], [.790, 1.154], [1.011, 1.181], [1.140, 1.205]], 4.3, d.day ? '#969fa5' : '#e2eaf2');
        lensFinish(d, o, { gloss: .14 });
        d.ctx.restore();
      });
    },
  },
  // Furgón: parrilla angosta entre los faros y gran parte baja negra.
  furgonGrille: { end: 'nose', trim: true, metal: .15,
    outline: [[0, .815], [0, .945], [.33, .94], [.36, .88], [.31, .82]],
    art(d, o) { slats(d, o.box, 4, { light: '#3e4247' }); frame(d, o, 5, { color: '#121315' }); },
  },
  furgonIntake: { end: 'nose', trim: true, metal: .1,
    outline: [[0, .40], [0, .535], [.40, .535], [.46, .47], [.40, .40]],
    art(d, o) { honeycomb(d, 15, { light: '#2a2d30' }); frame(d, o, 5, { color: '#0f1012', edge: 'rgba(70,74,78,.4)' }); },
  },
  // El piloto ocupa portón y aleta; la guía LED superior llega hasta el canto de la luneta.
  todoterrenoPatrullaTail: {
    end: 'tail', flare: true, bulge: .006,
    outline: [[.327, 1.133], [.321, 1.161], [.417, 1.203], [.672, 1.220], [.907, 1.225], [1.121, 1.240],
      [1.249, 1.247], [1.191, 1.210], [1.042, 1.113], [.969, 1.073], [.742, 1.066], [.620, 1.087], [.487, 1.112]],
    parts: [{ where: [['y', '>', 1.162]], lamp: 'TAIL' }, { where: [['y', '<', 1.162], ['a', '<', .607]], lamp: 'OFF' },
      { where: [['y', '<', 1.162], ['a', '>', .607], ['a', '<', .913]], lamp: 'signal' }, { where: [['y', '<', 1.162], ['a', '>', .913]], lamp: 'TAIL' }],
    art(d, o) {
      redBase(d, o.outline, { ribs: 8, hi: '#9f1720', lo: '#490b12' });
      clipped(d, o, () => {
        d.ctx.save(); d.path(o.outline); d.ctx.clip();
        d.line([[.336, 1.157], [.438, 1.189], [.736, 1.199], [1.056, 1.207], [1.226, 1.234]], 6.9, '#ea383e');
        whiteLens(d, [[.393, 1.145], [.485, 1.161], [.944, 1.171], [1.062, 1.187],
          [.967, 1.138], [.738, 1.133], [.622, 1.129], [.480, 1.131]], { ribs: 19 });
        d.line([[.383, 1.140], [.620, 1.120], [.752, 1.089], [.954, 1.090], [1.162, 1.195]], 4.3, '#bd292d');
        divider(d, [[.686, 1.051], [.690, 1.233]], 2.4, '#3e141a');
        lensFinish(d, o, { gloss: .13 });
        d.ctx.restore();
      });
    },
  },
  // Las dos piezas pequeñas aprovechan la celda libre al lado del faro de día; no crece el atlas de la flota.
  todoterrenoPatrullaGrille: {
    end: 'nose', trim: true, metal: .38, atlas: [256, 2272, 181, 112],
    outline: [[0, .841], [0, 1.151], [.485, 1.151], [.568, 1.159], [.548, 1.127], [.508, 1.101],
      [.442, .994], [.393, .889], [.408, .864], [.468, .857], [.461, .840]],
    art(d, o) {
      honeycomb(d, 10.4, { light: '#3d464c', back: '#13191c', row: .72 });
      for (const [y, a] of [[.871, .333], [.951, .363], [1.031, .405], [1.110, .469]]) {
        d.path([[0, y - .008], [0, y + .016], [.21, y + .015], [a, y + .024], [a, y + .004], [.21, y - .008]]);
        d.ctx.fillStyle = d.down(y + .023, y - .009, [[0, '#a1abb2'], [.22, '#74818a'], [.40, '#55616a'], [.60, '#293239'], [1, '#1d2428']]);
        d.ctx.fill();
      }
      // En la lámina estampada se reflejan el cielo, el horizonte y el suelo. El filete tiene
      // un reflejo largo independiente que todavía separa la rejilla de una carrocería blanca en sombra.
      const bordes = [[.842, .311, .461], [.861, .321, .408], [.905, .336, .408],
        [.996, .374, .444], [1.074, .413, .489], [1.122, .458, .535], [1.153, .494, .571]];
      const fascia = t => bordes.map(([y, dentro, fuera]) => [dentro + t * (fuera - dentro), y]);
      for (const [izq, der, reflejos] of [
        [0, .13, [[0, '#222c33'], [.32, '#6d7881'], [.49, '#2c3841'], [1, '#263139']]],
        [.13, .32, [[0, '#f3f7fa'], [.25, '#c9d3db'], [.48, '#a2b2bf'], [.54, '#647683'], [.83, '#e4eaf0'], [1, '#acb9c4']]],
        [.32, .90, [[0, '#b7c6d0'], [.24, '#9caebc'], [.43, '#7b8b97'], [.49, '#4d606d'], [.63, '#687c89'], [.85, '#91a2ae'], [1, '#d2dae0']]],
        [.90, 1, [[0, '#59676f'], [.4, '#444f57'], [.6, '#63737e'], [1, '#8b969e']]],
      ]) {
        d.path([...fascia(izq), ...fascia(der).reverse()]);
        d.ctx.fillStyle = d.down(1.153, .842, reflejos); d.ctx.fill();
      }
    },
  },
  todoterrenoPatrullaFog: {
    end: 'nose', trim: true, metal: .28, atlas: [441, 2272, 71, 112],
    outline: [[.570, .817], [.603, .858], [.685, .873], [.858, .876], [.904, .861], [.923, .830],
      [.916, .674], [.894, .636], [.835, .624], [.746, .638], [.714, .664], [.659, .768]],
    art(d, o) {
      const { ctx } = d;
      base(d, o.box, [[0, '#414a52'], [.11, '#1c252b'], [.47, '#101519'], [.82, '#263039'], [1, '#444c54']]);
      const hojas = [[.656, .814, .876], [.682, .778, .847], [.711, .743, .793]];
      for (const [a, y, fin] of hojas) {
        d.line([[a, y], [fin, y + .006]], 3, '#101519', 'butt');
        d.line([[a + .012, y + .003], [fin, y + .009]], 1.2, '#586269', 'butt');
      }
      d.fillRound(.832, .703, .070, .061, [[0, '#222b31'], [.72, '#0c1115'], [.80, '#77838c'], [.87, '#2c363d'], [1, '#151b1f']]);
      d.rect(.786, .683, .877, .726, .010); ctx.fillStyle = d.down(.728, .681, [[0, '#4d5964'], [.32, '#83949e'], [.51, '#c6d7df'], [.70, '#93a2a9'], [1, '#424f58']]); ctx.fill();
      d.fillRound(.826, .704, .017, .010, [[0, '#f6f9f9'], [.58, '#d8e2e7'], [1, 'rgba(156,178,192,0)']]);
      frame(d, o, 3.8, { color: '#1c2227', edge: '#5f6970' });
    },
  },
};

// Las celdas van después del atlas original: cuatro por fila de 256 × 112 desde la fila 1024.
const CELL = [256, 112], ORIGIN = 1024;
// El dibujo de día de cada faro queda a la misma X y justo esto más abajo, en el último piso del atlas.
const DAY_DROP = 1024;
export const OPTICS = Object.freeze(Object.fromEntries(Object.entries(OPTIC_LIST).map(([name, o], i) => {
  const rect = o.atlas ?? [(i % 4) * CELL[0], ORIGIN + Math.floor(i / 4) * CELL[1], CELL[0], CELL[1]];
  const box = bboxOf(o.outline);
  const parts = (o.parts ?? [{ lamp: 'OFF' }]).map(({ where = [], lamp }) => ({
    lamp,
    outline: where.reduce((poly, [axis, side, t]) => clip(poly, axis === 'a' ? 'a' : 'y', side, t), o.outline),
  })).filter(p => p.outline.length >= 3);
  const day = o.end === 'nose' && parts.some(p => p.lamp === 'HEAD') ? [rect[0], o.dayY ?? rect[1] + DAY_DROP, rect[2], rect[3]] : null;
  return [name, { ...o, name, rect, box, parts, day }];
})));

/** Dibuja una celda de una óptica: su dibujo de siempre o, con `day`, el de día en su propia celda. */
export function drawOptic(ctx, o, day = false) {
  const rect = day ? o.day : o.rect;
  ctx.save(); ctx.beginPath(); ctx.rect(rect[0], rect[1], rect[2], rect[3]); ctx.clip();
  o.art(kit(ctx, rect, o.box, day), o);
  ctx.restore();
}

/** Dibuja todas las ópticas en el atlas. */
export function drawOptics(ctx) {
  for (const o of Object.values(OPTICS)) {
    drawOptic(ctx, o);
    if (o.day) drawOptic(ctx, o, true);
  }
}
