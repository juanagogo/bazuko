import { Group, Mesh, MeshBasicMaterial, MeshLambertMaterial } from 'three';
import { canvasTexture, MeshKit, rgb, shade } from './MeshKit.js';
import { METRO } from './MetroBogota.js';

export const PISO = METRO.trackHeight + .77;
export const BANCA = 6.74;
// Los mismos vanos de MetroCivilWorks. Las placas abrazan parales reales.
export const ESTACIONES = [
  { calle: 72, tramo: [78, 117], cubierta: [64, 116.8], banca: 98.14, caneca: 107.45, placas: [4, 6] },
  { calle: 26, tramo: [188, 220], cubierta: [188, 220], banca: 204.1, caneca: 198.3, placas: [2, 5] }
];
const acero = rgb('#829391'), metal = rgb('#b5c1be'), oscuro = rgb('#334548');
const rojo = rgb('#b62b3c'), amarillo = rgb('#d8a639');

function impresion() {
  return canvasTexture(512, 512, ctx => {
    for (const [i, { calle }] of ESTACIONES.entries()) {
      const y = i * 128;
      ctx.fillStyle = '#172f3a'; ctx.fillRect(0, y, 512, 128);
      ctx.fillStyle = '#c7243d'; ctx.fillRect(0, y, 512, 10);
      ctx.beginPath(); ctx.arc(73, y + 69, 44, 0, 2 * Math.PI); ctx.fill();
      ctx.strokeStyle = '#fff8ed'; ctx.lineWidth = 10; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(50, y + 90); ctx.lineTo(50, y + 48); ctx.lineTo(73, y + 71);
      ctx.lineTo(96, y + 48); ctx.lineTo(96, y + 90); ctx.stroke();
      ctx.fillStyle = '#fff8ed'; ctx.font = 'bold 78px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Calle ' + calle, 307, y + 67);
    }
    ctx.fillStyle = '#11614d'; ctx.fillRect(0, 256, 512, 128);
    ctx.fillStyle = '#fffdf4'; ctx.fillText('Salida', 300, 318);
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(40, 304); ctx.lineTo(62, 304); ctx.lineTo(62, 327);
    ctx.lineTo(85, 327); ctx.lineTo(85, 350); ctx.lineTo(112, 350);
    ctx.moveTo(82, 282); ctx.lineTo(120, 320); ctx.lineTo(96, 320);
    ctx.moveTo(120, 321); ctx.lineTo(120, 297); ctx.stroke();
    ctx.fillStyle = '#ced8cb'; ctx.fillRect(0, 384, 512, 128);
    ctx.fillStyle = '#1b362d'; ctx.font = 'bold 74px system-ui, sans-serif';
    ctx.fillText('Orgánicos', 256, 443);
  });
}

function rotulo(placas, s, x, y, z, w, fila) {
  const h = w / 4, v = 1 - fila * .25;
  placas.quad([x, y - h, z - s * w], [x, y - h, z + s * w], [x, y + h, z + s * w], [x, y + h, z - s * w],
    [1, 1, 1], { facing: [-s, 0, 0], uv: [[0, v - .245], [1, v - .245], [1, v - .005], [0, v - .005]] });
}

function columna(k, placas, s, z, placa, fila) {
  k.box(s * 7.04, .11, z, .25, .22, .3, oscuro, { bottom: .5 });
  k.box(s * 7.04, .22, z, .26, .032, .31, acero);
  k.box(s * 7.04, 1.27, z, .19, .16, .24, rojo);
  k.box(s * 7.04, 1.39, z, .19, .042, .24, metal);
  if (!placa) return;
  k.box(s * 6.91, 2.46, z, .09, .38, 1.425, oscuro, { bottom: .53 });
  rotulo(placas, s, s * 6.86, 2.46, z, .695, fila);
}

// El paso oriental de la 72 es más corto y desplazado por la curva del
// viaducto del bus. Las dos barandas empalman con las de MetroCivilWorks.
function salida(k, placas, s, calle) {
  const corta = calle === 72 && s > 0;
  const z = calle === 26 ? 193 : corta ? 116.24 : 115;
  const largo = corta ? 1.98 : 3.22, mitad = s * (7.23 + largo / 2);
  // Tanto en la 26 como al oriente de la 72 hay un paral dentro de la
  // embocadura. La señal va en su frente y la guía por el paso más ancho.
  const hayParal = calle === 26 || corta;
  const guia = z + (calle === 26 ? .315 : corta ? -.29 : 0);
  const eje = s * (hayParal ? 6.91 : 7.23);
  for (const d of [-.76, .76]) {
    for (const h of [.4, 1.08]) k.box(mitad, h, z + d, largo, .053, .072, acero);
    for (const dx of [largo / 2, largo]) k.box(s * (7.23 + dx), .54, z + d, .068, 1.08, .068, oscuro);
    if (!hayParal) k.box(eje, 1.8, z + d, .064, 1.45, .064, oscuro);
    k.box(mitad, .092, z + d, largo, .184, .073, oscuro);
  }
  k.box(eje, 2.4, z, .09, .37, 1.53, oscuro);
  rotulo(placas, s, eje - s * .05, 2.4, z, .68, 2);
  for (const d of [-.08, -.027, .027, .08]) {
    k.box(s * 7.22, .01, guia + d, 2.35, .01, .03, amarillo);
  }
  k.box(s * 5.94, .017, guia, .272, .006, .295, amarillo);
  k.box(s * 8.46, .009, z, .14, .012, 1.44, amarillo);
  for (let i = 0; i < 3; i++) k.box(s * (8.59 + i * .084), .007, z, .043, .012, 1.44, oscuro);
}

// Apoyo de acero del Portal, cota de asiento 48,5 cm y 42 cm de fondo.
function banca(k, s, z) {
  const x = s * BANCA;
  k.box(x, .363, z, .09, .09, 1.93, oscuro, { bottom: .48 });
  for (const d of [-.71, .71]) {
    k.box(x, .19, z + d, .088, .38, .09, acero, { bottom: .38 });
    k.box(x, .022, z + d, .41, .044, .114, oscuro);
  }
  for (const d of [-.66, 0, .66]) {
    const l = z + d;
    k.box(x, .46, l, .42, .05, .624, metal, { bottom: .48 });
    k.box(x + s * .19, .692, l, .044, .44, .622, metal, { bottom: .55 });
    for (let i = 0; i < 7; i++) {
      k.box(x + s * .166, .537 + i * .045, l, .005, .012, .531, acero);
    }
    k.box(x - s * .212, .46, l, .009, .025, .591, d === -.66 ? rojo : oscuro);
    k.box(x, .415, l, .317, .041, .092, acero);
  }
  for (const d of [-.985, .985]) {
    k.tube([[x + s * .15, .64, z + d], [x - s * .136, .64, z + d],
      [x - s * .173, .61, z + d], [x - s * .173, .456, z + d], [x, .37, z + d]], .019, 6, acero);
  }
}

function caneca(k, placas, s, z) {
  const x = s * 6.74;
  k.box(x, .06, z, .36, .12, .38, oscuro, { bottom: .48 });
  k.frustum(x, z, .12, .77, .36, .38, .412, .422, rgb('#376554'), { bottom: .45 });
  k.box(x, .78, z, .43, .053, .44, oscuro);
  k.frustum(x, z, .805, .973, .443, .45, .336, .377, acero);
  k.box(x - .203 * s, .878, z, .019, .104, .27, rgb('#162323'), { rotation: [0, 0, -s * .31] });
  rotulo(placas, s, x - .208 * s, .62, z, .148, 3);
}

export function mobiliarioAnden(s) {
  const group = new Group();
  group.name = 'Mobiliario del andén';
  group.position.set(METRO.x, PISO, 0);
  const k = new MeshKit(), placas = new MeshKit(), sombras = new MeshKit({ alpha: true });
  function sombra(x, z, radio, a) {
    sombras.disc([x * s, .005, z], [0, 1, 0], radio, 12, [0, 0, 0, a], { edge: [0, 0, 0, 0] });
  }
  for (const [i, e] of ESTACIONES.entries()) {
    const [a, b] = e.tramo, [c, d] = e.cubierta, largo = b - a, centro = (a + b) / 2;
    for (let j = 0; j < 8; j++) {
      const z = c + .24 + j * (d - c - .48) / 7;
      if (z < a) continue;
      columna(k, placas, s, z, e.placas.includes(j), i);
      sombra(7.04, z, .305, .54);
    }
    // Baldosa guía, hacia el fondo de la plataforma. La franja de advertencia
    // que corre junto a la vía ya pertenece a la obra civil.
    k.box(s * 5.94, .004, centro, .238, .008, largo, shade(amarillo, .74));
    for (const l of [-.08, -.027, .027, .08]) {
      k.box(s * (5.94 + l), .011, centro, .03, .008, largo, amarillo, { bottom: .55 });
    }
    banca(k, s, e.banca);
    for (const dz of [-.71, -.36, 0, .36, .71]) sombra(BANCA, e.banca + dz, .462, .35);
    caneca(k, placas, s, e.caneca);
    sombra(6.74, e.caneca, .456, .69);
    salida(k, placas, s, e.calle);
  }
  const chapa = new Mesh(k.geometry(), new MeshLambertMaterial({ vertexColors: true }));
  chapa.receiveShadow = true;
  const mapa = impresion();
  const rotulos = new Mesh(placas.geometry(), new MeshBasicMaterial({ map: mapa }));
  const contacto = new Mesh(sombras.geometry(), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  group.add(chapa, rotulos, contacto);
  return {
    group,
    update(dia, lluvia) {
      rotulos.material.color.setScalar(.65 + .35 * dia);
      contacto.material.opacity = .62 + .32 * dia - .13 * lluvia;
    },
    dispose() {
      mapa.dispose();
      for (const o of group.children) { o.geometry.dispose(); o.material.dispose(); }
    }
  };
}
