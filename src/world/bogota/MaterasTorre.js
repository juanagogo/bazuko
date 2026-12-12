import { rgb, shade } from './MeshKit.js';

// Sólo geometría del lote de la fachada. Cada hoja se dobla a distinta altura
// y proyecta su extremo fuera del borde. No necesita recorte alfa ni animación.
export function matera(lote, x, y, z, ancho, alto, r, jardinera = false) {
  const barro = rgb(r() < .5 ? '#c8734c' : '#aaa58b');
  const fondo = jardinera ? ancho * .45 : ancho, pared = fondo * .92;
  lote.frustum(x, z, y, y + pared, ancho * .8, fondo * .78, ancho, fondo, barro,
    { bottom: .48, skipTop: true });
  lote.box(x, y + pared, z, ancho * 1.06, fondo * .13, fondo * 1.06, barro, { skip: 'ny', bottom: .62 });
  lote.box(x, y + pared + fondo * .067, z, ancho * .89, .008, fondo * .9, rgb('#443224'), { skip: 'pxnxnypznz' });
  const n = jardinera ? 19 : 12;
  for (let j = 0; j < n; j++) {
    const a = j * 2.4, u = Math.cos(a), v = Math.sin(a);
    const h = (alto - pared) * (.48 + r() * .52);
    const largo = fondo * (.3 + (alto - pared - h) / alto * 1.4);
    const origen = x + (r() - .5) * ancho * (jardinera ? .9 : .25);
    const punto = (t, altura, w) => [origen + u * largo * t - v * fondo * w, y + pared + h * altura, z + v * largo * t + u * fondo * w];
    const verde = rgb(r() < .45 ? '#5b9144' : '#87ad58');
    const base = shade(verde, .28), punta = shade(verde, 1.15);
    const cara = { facing: [0, 0, 1] };
    const l = punto(.46, .84, .16), d = punto(.46, .84, -.16);
    lote.quad(punto(0, 0, -.04), punto(0, 0, .04), l, d, [base, base, verde, verde], cara);
    const caida = .46 + r() * .6;
    lote.quad(d, l, punto(1, caida, .008), punto(1, caida, -.008), [verde, verde, punta, punta], cara);
  }
}
