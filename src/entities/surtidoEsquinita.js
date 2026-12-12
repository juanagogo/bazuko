import { Matrix4, Mesh, MeshLambertMaterial } from 'three';
import { MeshKit, rgb, shade, canvasTexture } from '../world/bogota/MeshKit.js';
import { SHOP_FLOOR, SHOP_COUNTER } from './shopModel.js';

const PAPEL = '#f6e7c2';
const VIVERES = [
  ['Aceite', 'VEGETAL', '#40643f', '#fad067'], ['Vinagre', 'DE FRUTAS', '#982d38', PAPEL],
  ['Miel', 'DE ABEJAS', '#d68624', '#3e2c24'], ['Salsa', 'DE TOMATE', '#9c352f', '#ffd075'],
  ['Atún', 'EN AGUA', '#225477', PAPEL], ['Arvejas', 'AL NATURAL', '#3e6746', '#ffe192'],
  ['Durazno', 'EN ALMÍBAR', '#bd5935', PAPEL], ['Leche', 'EN POLVO', '#265883', PAPEL],
  ['Avena', 'EN HOJUELAS', '#8c3747', PAPEL], ['Arroz', 'DEL LLANO', '#366778', '#ffdd7a'],
  ['Harina', 'DE MAÍZ', '#d69c32', '#682b2a'], ['Café', 'MOLIDO', '#6f392a', '#ffd575']
];

function pintar(c) {
  c.fillStyle = 'white';
  c.fillRect(0, 0, 768, 512);
  c.textAlign = 'center';
  VIVERES.forEach(([nombre, tipo, fondo, tinta], i) => {
    c.save();
    c.translate((i % 4) * 192, Math.floor(i / 4) * 128);
    c.fillStyle = fondo;
    c.fillRect(0, 0, 192, 128);
    c.fillStyle = tinta;
    for (const y of [8, 117]) c.fillRect(0, y, 192, 3);
    c.fillStyle = '#0002';
    c.beginPath(); c.ellipse(96, 53, 69, 33, -.09, 0, Math.PI * 2); c.fill();
    c.fillStyle = tinta;
    c.font = 'italic bold 47px Georgia, serif';
    c.fillText(nombre, 96, 67, 145);
    c.font = 'bold 17px Arial';
    c.fillText(tipo, 96, 100, 142);
    c.restore();
  });
  // Se deja blanca la esquina inferior izquierda que usan las caras sin rótulo.
  ['1.500', '2.800', '3.200'].forEach((precio, i) => {
    c.save();
    c.translate(192 + i * 192, 384);
    c.fillStyle = PAPEL; c.fillRect(0, 0, 192, 128);
    c.fillStyle = '#4c2521'; c.font = 'italic bold 61px Georgia, serif';
    c.fillText('$' + precio, 96, 86, 174);
    c.fillStyle = '#993938'; c.fillRect(59, 98, 107, 5);
    c.restore();
  });
  // Trazos secos de la libreta, en la parte libre de la celda blanca.
  c.save();
  c.translate(96, 448);
  c.fillStyle = '#ded6be'; c.fillRect(-82, -58, 164, 116);
  c.rotate(Math.PI);
  c.fillStyle = '#425476'; c.font = 'italic 16px Georgia, serif';
  c.fillText('Dic. 7', -46, -31); c.fillText('Fiado', 36, -31);
  c.fillText('Luz', -52, -2); c.fillText('1.200', 36, -2);
  c.fillText('D. Polo', -44, 22); c.fillText('3.500', 36, 22);
  c.fillStyle = '#ac8e83'; c.fillRect(-2, -54, 3, 108);
  c.fillStyle = '#798796';
  for (let j = 0; j < 4; j++) c.fillRect(-74, -26 + j * 24, 148, 1);
  c.restore();
}

function cuadro(i, a = 0, b = 1) {
  const u = (i % 4) * .25 + .005, v = .75 - Math.floor(i / 4) * .25 + .007;
  return [[u + .24 * a, v], [u + .24 * b, v], [u + .24 * b, v + .236], [u + .24 * a, v + .236]];
}

const frente = [0, 0, 1], ocre = rgb('#8c6243'), fondo = rgb('#948972'), metal = rgb('#8c8576');
const blanco = rgb('#f5eada'), papel = rgb(PAPEL), tinta = rgb('#433e3a');
function estantes(k) {
  // Luz encerrada entre dos tablones, con sombra de contacto a ambos extremos.
  const tabla = [1.08, 1.52, 1.94, 2.36].map(y => SHOP_FLOOR + y);
  for (let i = 0; i < 3; i++) {
    const y = tabla[i], z = -1.31, v = tabla[i + 1];
    const puntos = [[y, .24], [y + .05, .59], [v - .18, .84], [v, .27]];
    for (let j = 1; j < puntos.length; j++) {
      const [a, lo] = puntos[j - 1], [b, hi] = puntos[j];
      const c = shade(fondo, lo), d = shade(fondo, hi);
      k.quad([-1.09, a, z], [1.09, a, z], [1.09, b, z], [-1.09, b, z], [c, c, d, d]);
    }
    k.box(0, y, -1.067, 2.18, .035, .01, ocre, { bottom: .41 });
    k.box(0, y + .014, -1.06, 2.18, .005, .006, rgb('#b48a5d'));
    for (const x of [-.68, .52]) {
      k.box(x, y - .045, -1.21, .021, .06, .164, metal, { bottom: .5 });
      k.disc([x, y, -1.061], frente, .005, 6, tinta);
    }
    for (const x of [-.63 + i * .07, .36 - i * .045]) {
      const tilt = x < 0 ? .005 : -.003;
      k.quad([x, y - .049, -1.054], [x + .114, y - .049 + tilt, -1.054],
        [x + .114, y + .011 + tilt, -1.055], [x, y + .011, -1.055], blanco, { uv: cuadro(13 + (x < 0 ? i : (i + 1) % 3)) });
      k.box(x + .056, y + .013, -1.052, .032, .011, .002, rgb('#ac9471'));
    }
  }
}

function frasco(k, x, y, botella, id) {
  const r = botella ? .044 : .052, a = botella ? .043 : .015, b = botella ? .157 : .104;
  const tapa = botella ? .282 : .118, ancho = botella ? .021 : .051;
  k.tube([[x, y + tapa - .016, -1.18], [x, y + tapa, -1.18]], ancho, 9, botella ? rgb('#9b3930') : metal);
  const punto = (t, h) => [x + r * Math.sin(t), y + h, -1.18 + r * Math.cos(t)];
  const luz = t => shade(blanco, .59 + .33 * Math.cos(t));
  for (let i = 0; i < 6; i++) {
    const izq = (i - 3) * .46, der = izq + .46;
    const c = luz(izq), d = luz(der);
    k.quad(punto(izq, a), punto(der, a), punto(der, b), punto(izq, b), [c, d, d, c],
      { uv: cuadro(id, i / 6, (i + 1) / 6) });
  }
}

function pan(k, x, z, turn) {
  k.matrix = new Matrix4().makeRotationY(turn).setPosition(x, SHOP_COUNTER + .077, z);
  const corteza = rgb('#b06f39');
  k.ellipsoid([0, 0, 0], [.088, .053, .053], v => shade(corteza, .44 + v), { rows: 6, cols: 10 });
  for (const lado of [-1, 1]) {
    const p = .025 * lado;
    k.tube([[p - .012, .018, .048], [p, .041, .03], [p + .011, .049, -.002]], .004, 4, rgb('#e1b87b'), { caps: false });
  }
  k.matrix = null;
}

function mostrador(k) {
  // Los renglones finos sustituyen a los trazos del cuaderno en la cámara del mostrador.
  const y = SHOP_COUNTER + .018;
  k.quad([-.394, y, -.205], [-.2, y, -.205], [-.2, y, -.381], [-.394, y, -.381], blanco, {
    uv: [[.023, .018], [.227, .018], [.227, .232], [.023, .232]]
  });
  // Gramos en el cuadrante, remache, filo del plato y cauchos de apoyo.
  const cx = .295, cy = SHOP_COUNTER + .19;
  k.disc([cx, cy, -.292], frente, .057, 18, rgb('#efe6d0'), { rim: metal });
  for (let i = -7; i <= 7; i++) {
    const t = i * .3, r = .047;
    k.box(cx + r * Math.sin(t), cy + r * Math.cos(t), -.291, .003, i % 2 ? .008 : .014, .001, tinta,
      { skip: 'px nx py ny nz', rotation: [0, 0, -t] });
  }
  k.disc([cx, cy, -.284], frente, .009, 8, tinta);
  k.tube([[cx, cy - .064, -.2], [cx, cy - .055, -.2]], .129, 14, metal, { caps: false });
  for (const x of [.214, .376]) k.box(x, SHOP_COUNTER + .008, -.16, .041, .015, .132, tinta);
}

/** Un atlas y una sola malla de cerca. Cada etiqueta queda en el envase que produjo shopModel. */
export function despensa(surtido) {
  const k = new MeshKit();
  estantes(k);
  mostrador(k);
  surtido.forEach(({ tipo, x, y, z, turn, w, h }, i) => {
    if (tipo === 'tarro' || tipo === 'botella') {
      frasco(k, x, y, tipo === 'botella', (tipo === 'botella' ? 0 : 4) + (i % 4));
    } else if (tipo === 'pan') {
      pan(k, x, z, turn);
    } else if (tipo === 'rollos') {
      for (const [dx, dy] of [[0, 0], [.105, 0], [.052, .09]]) {
        k.disc([x + dx, y + .05 + dy, -1.098], frente, .021, 9, ocre);
        k.disc([x + dx, y + .05 + dy, -1.097], frente, .017, 9, tinta);
      }
    } else {
      const bolsa = tipo === 'bolsa';
      const izq = x - (bolsa ? .05 : w * .45), der = x + (bolsa ? .05 : w * .45);
      const a = y + .026, b = y + (bolsa ? .145 : h * .83);
      const z0 = bolsa ? -1.131 : -1.088, z1 = bolsa ? -1.146 : z0;
      k.quad([izq, a, z0], [der, a, z0], [der, b, z1], [izq, b, z1], blanco, { uv: cuadro(8 + i % 4) });
      if (bolsa) k.box(x, y + .192, -1.15, .134, .012, .006, papel);
      else k.box(x, y + h - .011, -1.088, w * .91, .004, .003, ocre);
    }
  });
  const material = new MeshLambertMaterial({ vertexColors: true, map: canvasTexture(768, 512, pintar) });
  const mesh = new Mesh(k.geometry(), material);
  mesh.name = 'Despensa y precios de La Esquinita';
  return mesh;
}
