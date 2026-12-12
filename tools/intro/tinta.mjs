import { LETRA } from '../../src/ui/letra.js';
import { MARCA } from '../../src/ui/marcaBazuko.js';
import { c as curva, makeNib, rnd, sampleStroke, sweep } from '../fuente/nib.mjs';

// Una pausa entre letras y otra, más corta, al levantar la punta en cada letra.
const ataques = [
  5.70, 5.79, 5.89, // B
  6.02, 6.11, 6.20, // A
  6.27, 6.33, 6.43, // Z
  6.51,             // U
  6.76, 6.86, 6.94, // K
  7.03, 7.18,       // O
];
const punta = makeNib({ angle: 28, w: 146, t: 48, r: 16 });
const marcador = '#14110c';
const cinta = '#e9dbb4';
const trazos = MARCA.trazos.map(({ lomo, tinta, largo }, i) => ({
  // La marca está en coordenadas de SVG. La punta trabaja con Y hacia arriba.
  puntos: lomo.slice(1).split('L').map(p => {
    const [x, y] = p.split(' ').map(Number);
    return [x, -y];
  }),
  tinta, lomo, largo, inicio: ataques[i], fin: i + 1 < ataques.length ? ataques[i + 1] - .012 : 7.35,
}));

// Barrer la misma punta biselada que dibujó la marca, hasta donde llegó la mano.
function escribir(t) {
  let palabra = '';
  for (const { puntos, tinta, largo, inicio, fin } of trazos) {
    if (t < inicio) break;
    if (t >= fin) {
      palabra += tinta;
      continue;
    }
    const u = (t - inicio) / (fin - inicio);
    let falta = largo * (u - .05 * Math.sin(2 * Math.PI * u));
    const recorrido = [puntos[0]];
    for (let i = 1; i < puntos.length; i++) {
      const [x, y] = puntos[i - 1], dx = puntos[i][0] - x, dy = puntos[i][1] - y;
      const paso = Math.hypot(dx, dy);
      if (paso > falta) {
        recorrido.push([x + dx * falta / paso, y + dy * falta / paso]);
        break;
      }
      recorrido.push(puntos[i]);
      falta -= paso;
    }
    palabra += 'M' + sweep(recorrido, punta).map(([x, y]) => `${x} ${-y}`).join('L') + 'Z';
    break;
  }
  return new Path2D(palabra);
}

// Las fibras secas siguen el movimiento del fieltro incluso en las curvas.
// La textura entera se imprime una sola vez, sin depender del fotograma.
function imprimir() {
  const azar = rnd(625);
  const papel = new OffscreenCanvas(Math.ceil(MARCA.ancho / 2), Math.ceil(MARCA.alto / 2));
  const c = papel.getContext('2d');
  c.scale(.5, .5);
  c.translate(0, -MARCA.arriba);
  const color = c.createLinearGradient(0, MARCA.arriba, 0, 0);
  color.addColorStop(0, '#fff1ce');
  color.addColorStop(.6, cinta);
  color.addColorStop(1, '#ddbd88');
  c.fillStyle = color;
  c.fillRect(0, MARCA.arriba, MARCA.ancho, MARCA.alto);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const { lomo, tinta } of trazos) {
    const camino = new Path2D(lomo);
    c.save();
    c.clip(new Path2D(tinta));
    for (let i = 0; i < 26; i++) {
      const d = (azar() - .5) * 146;
      c.save();
      c.translate(d * .883, -d * .469);
      c.strokeStyle = i % 3 ? marcador : '#fff9de';
      c.globalAlpha = i < 4 ? .36 : .07 + azar() * .12;
      c.setLineDash([14 + azar() * 140, 8 + azar() * 112]);
      c.lineDashOffset = azar() * 180;
      c.lineWidth = 1 + azar() * 5;
      c.stroke(camino);
      c.restore();
    }
    c.restore();
  }
  c.fillStyle = marcador;
  for (let i = 0; i < 19000; i++) {
    c.globalAlpha = azar() ** 3 * .63;
    c.fillRect(azar() * MARCA.ancho, MARCA.arriba + azar() * MARCA.alto, 1 + azar() * 9, 2 + azar() * 4);
  }
  return papel;
}

let textura;
function titulo(ctx, t) {
  textura ??= imprimir();
  const palabra = escribir(t);
  ctx.translate(563, 510);
  ctx.transform(.252, -.021, -.029, .275, 0, 0);
  ctx.translate(-MARCA.ancho / 2, -MARCA.arriba - MARCA.alto / 2);
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = marcador;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 17;
  ctx.stroke(palabra);
  ctx.translate(-10, 17);
  ctx.shadowColor = 'rgba(20, 17, 12, .9)';
  ctx.shadowBlur = 28;
  ctx.fill(palabra);
  ctx.restore();
  ctx.clip(palabra);
  ctx.drawImage(textura, 0, MARCA.arriba, MARCA.ancho, MARCA.alto);
}

const paradas = [
  [0, 2.4, 'Bogotá D. C.'],
  [2.4, 6, 'Metro de Bogotá'],
  [6, 9.6, 'TransMilenio'],
  [9.6, 12.6, 'Parque del Lago'],
  [12.6, 16.2, 'Plaza de mercado'],
  [16.2, 19.8, 'La Candelaria'],
];

// El último gesto de cada firma es un tramo de ruta dibujado con la punta de lado.
const filo = makeNib({ angle: -19, w: 10, t: 2.4, r: 1 });
function ruta(ctx, t, ancho, semilla) {
  const avance = Math.min(1, (t - .73) / .32);
  const x = ancho * .82;
  const gesto = curva([4, 20], [x * .35, 15], [x * .64, 18], [x, 16]);
  const pasos = sampleStroke(gesto, { seed: semilla, amp: 1.65, wave: 29, step: 4 });
  const puntos = pasos.slice(0, 1 + Math.round((pasos.length - 1) * avance * (2 - avance)));
  const linea = new Path2D('M' + sweep(puntos, filo).map(p => p.join(' ')).join('L') + 'Z');
  ctx.lineWidth = 2.6;
  ctx.shadowBlur = 6;
  ctx.stroke(linea);
  ctx.fill(linea);
  if (avance < 1) return;
  ctx.translate(...pasos.at(-1));
  const punto = new Path2D('M-7 -1Q-5 -8 2 -7Q9 -6 7 1Q6 8 -2 7Q-9 6 -7 -1Z');
  ctx.lineWidth = 6;
  ctx.stroke(punto);
  ctx.lineWidth = 3;
  ctx.strokeStyle = cinta;
  ctx.stroke(punto);
  ctx.fillStyle = '#ab1d17';
  ctx.fill(punto);
}

function lugar(ctx, t, texto, inicio) {
  ctx.translate(181, inicio ? 950 : 908);
  ctx.rotate(-.026);
  ctx.font = `800 52px ${LETRA}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const ancho = ctx.measureText(texto).width;
  const borde = (ancho + 70) * Math.min(1, (t - .32) / .45);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = marcador;
  ctx.shadowColor = marcador;
  ctx.shadowBlur = 14;
  ctx.fillStyle = cinta;
  ctx.save();
  ctx.clip(new Path2D(`M-20 -90H${borde}l-45 130H-20Z`));
  ctx.strokeText(texto, 0, 0);
  ctx.fillText(texto, 0, 0);
  ctx.restore();
  if (inicio && t >= .73) ruta(ctx, t, ancho, Math.round(inicio * 30));
}

/** Sobreimpresión en un fotograma de 1920 × 1080. t es el tiempo global en segundos. */
export function pintar(ctx, t) {
  ctx.save();
  for (const [inicio, fin, texto] of paradas) {
    if (t >= inicio + .32 && t < fin) lugar(ctx, t - inicio, texto, inicio);
  }
  // El mismo plano de El Chato arranca a los 22,2 s en vez de a los 4,8 s.
  const tiempoTitulo = t - 17.4;
  if (tiempoTitulo >= ataques[0]) titulo(ctx, tiempoTitulo);
  ctx.restore();
}
