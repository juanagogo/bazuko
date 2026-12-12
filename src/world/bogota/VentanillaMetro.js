import { CatmullRomCurve3, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { canvasTexture, MeshKit, rgb, shade } from './MeshKit.js';
import { withVisualRandom } from './VisualRandom.js';
import { cristalMetro } from './CristalMetro.js';

const MARFIL = rgb('#e8e3d6'), ROJO = rgb('#d52c42'), OCRE = rgb('#f6b82c');
const ACERO = rgb('#a7b2b8'), NEGRO = rgb('#202933'), SOMBRA = rgb('#10181f');
const frente = [0, 0, 1];
const { clamp } = MathUtils;

// Secciones concéntricas de una pieza moldeada. Cada sección define semiancho,
// semialto, radio, profundidad y color. El marco se deja hueco hasta el cristal.
function molde(lote, x, y, perfiles, tapar = false) {
  const [ancho, alto] = perfiles[0];
  const uv = p => [.5 + (p[0] - x) / (2 * ancho), .5 + (p[1] - y) / (2 * alto)];
  let anterior;
  for (const [a, b, r, z, color] of perfiles) {
    const borde = [];
    for (let esquina = 0; esquina < 4; esquina++) {
      const cx = x + (esquina === 0 || esquina === 3 ? a - r : r - a);
      const cy = y + (esquina < 2 ? b - r : r - b);
      for (let paso = 0; paso <= 9; paso++) {
        const angulo = (esquina + paso / 9) * Math.PI / 2;
        const p = [cx + r * Math.cos(angulo), cy + r * Math.sin(angulo), z];
        const c = shade(color, .925 + .075 * (p[1] - y) / b);
        borde.push({ p, c });
      }
    }
    const n = borde.length;
    if (anterior) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const puntos = [anterior[i], anterior[j], borde[j], borde[i]];
      lote.quad(...puntos.map(v => v.p), puntos.map(v => v.c), { facing: frente, uv: puntos.map(v => uv(v.p)) });
    }
    anterior = borde;
  }
  if (!tapar) return;
  const [, , , z, color] = perfiles.at(-1);
  const centro = lote.vertex([x, y, z], frente, color, [.5, .5]);
  for (const v of anterior) lote.vertex(v.p, frente, v.c, uv(v.p));
  for (let i = 0; i < anterior.length; i++) {
    lote.indices.push(centro, centro + 1 + i, centro + 1 + ((i + 1) % anterior.length));
  }
}

// Luz difusa del techo y brillo de la ventanilla sobre los perfiles curvos.
// La orientación de estas piezas respecto al salón es siempre la misma.
function pieza(padre, lote, nombre, material, barniz = 0) {
  const geo = lote.geometry();
  const { color, normal } = geo.attributes;
  for (let i = 0; i < normal.count; i++) {
    const x = normal.getX(i), y = normal.getY(i), z = normal.getZ(i);
    const luz = .62 + .36 * z + .28 * y - .075 * x;
    const filo = barniz * (Math.max(0, -.53 * x + .37 * y + .76 * z) ** 22 +
      .48 * Math.max(0, .73 * x + .68 * z) ** 36);
    color.setXYZ(i, color.getX(i) * luz + filo, color.getY(i) * luz + filo, color.getZ(i) * luz + filo);
  }
  const mesh = new Mesh(geo, material);
  mesh.name = nombre;
  padre.add(mesh);
  return mesh;
}

function tornillo(lote, x, y, z, r = .005) {
  lote.disc([x, y, z], frente, r, 14, ACERO, { edge: shade(ACERO, .53), rim: SOMBRA });
  lote.box(x, y, z + .00055, r * 1.28, r * .21, .0005, NEGRO, { rotation: [0, 0, .65] });
}

function carroceria(grupo, material) {
  const lote = new MeshKit();
  molde(lote, 0, -.025, [
    [.835, .451, .106, -1.199, SOMBRA],
    [.838, .454, .109, -1.183, rgb('#586975')],
    [.841, .457, .112, -1.178, NEGRO],
    [.849, .465, .120, -1.174, rgb('#36434c')],
    [.853, .469, .124, -1.172, SOMBRA],
    [.857, .473, .128, -1.172, rgb('#83959c')],
    [.860, .476, .131, -1.169, rgb('#f2f4f0')],
    [.864, .480, .135, -1.164, rgb('#90979a')],
    [.870, .486, .141, -1.152, shade(MARFIL, .48)],
    [.886, .502, .157, -1.128, shade(MARFIL, .84)],
    [.899, .515, .170, -1.122, shade(MARFIL, 1.05)],
    [.928, .544, .199, -1.121, MARFIL],
    [1.31, .724, .18, -1.121, shade(MARFIL, .73)]
  ]);

  // El canto del paño y la franja roja continúan hacia las puertas del vagón.
  for (const lado of [-1, 1]) {
    lote.box(lado * .985, 0, -1.113, .006, 1.4, .006, NEGRO);
    lote.box(lado * 1.068, 0, -1.106, .142, 1.4, .026, ROJO, { bottom: .56 });
    lote.box(lado * 1.003, 0, -1.092, .008, 1.4, .003, rgb('#ffcd56'));
    for (const y of [-.415, .432]) tornillo(lote, lado * .905, y, -1.118, .006);
  }
  for (const [y, alto, z, color] of [
    [.537, .085, -1.111, ROJO], [.577, .006, -1.097, rgb('#fb775e')],
    [.492, .006, -1.102, rgb('#7c2733')], [-.579, .089, -1.102, ROJO],
    [-.541, .009, -1.086, rgb('#ffbd4a')]
  ]) lote.box(0, y, z, 2.12, alto, .019, color);

  // Repisa de aluminio con un borde de goma hacia el asiento. La salida
  // del desempañador se ve en escorzo junto al cristal.
  lote.box(0, -.535, -1.068, 1.82, .016, .111, shade(ACERO, .6));
  const repisa = (x, y, ancho, z0, z1, c0, c1) => {
    const a = x - ancho / 2, b = x + ancho / 2;
    lote.quad([a, y, z0], [b, y, z0], [b, y, z1], [a, y, z1],
      [c0, c0, c1, c1], { facing: [0, 1, 0] });
  };
  const perfil = [[-1.121, .43], [-1.099, .79], [-1.064, .96], [-1.028, 1.21], [-1.011, .62]];
  for (let i = 1; i < perfil.length; i++) {
    const [a, ca] = perfil[i - 1], [b, cb] = perfil[i];
    repisa(0, -.524, 1.82, a, b, shade(ACERO, ca), shade(ACERO, cb));
  }
  for (let i = -12; i <= 12; i++) {
    repisa(i * .065, -.523, .055, -1.097, -1.089, shade(ACERO, .33), NEGRO);
    repisa(i * .065, -.523, .055, -1.089, -1.087, shade(ACERO, 1.34), ACERO);
  }
  lote.tube([[-.917, -.535, -1.012], [.917, -.535, -1.012]], .0105, 14, NEGRO);
  pieza(grupo, lote, 'Cerco de aluminio, goma y marfil', material, .045);
}

function pasamanos(grupo, material) {
  const lote = new MeshKit();
  const x = .734, z = -.962;
  const vertical = (a, b, r, color) => lote.tube([[x, a, z], [x, b, z]], r, 24, color);
  vertical(-.62, .66, .018, OCRE);
  for (const y of [-.296, .385]) {
    lote.tube([[x, y, z], [.847, y, -1.014], [.909, y, -1.085]], .012, 18, ACERO);
    lote.tube([[.909, y, -1.114], [.909, y, -1.08]], .031, 24, NEGRO);
    lote.disc([.909, y, -1.079], frente, .028, 24, ACERO, { edge: shade(ACERO, .63) });
    for (const dy of [-.019, .019]) tornillo(lote, .909, y + dy, -1.078, .004);
    vertical(y - .033, y + .033, .0206, NEGRO);
    vertical(y - .027, y + .027, .022, ACERO);
    for (const dy of [-.024, .024]) vertical(y + dy - .001, y + dy + .001, .0226, rgb('#e0e5e5'));
  }
  pieza(grupo, lote, 'Pasamanos del salón y abrazaderas', material, .39);
}

function manija(grupo, material) {
  const lote = new MeshKit();
  lote.box(0, -.077, 0, .037, .158, .009, NEGRO, { bottom: 1.25 });
  for (const x of [-.013, .013]) {
    for (let i = 0; i < 11; i++) lote.box(x, -.019 - i * .009, .0048, .0012, .005, .0007, rgb('#727b7f'));
  }
  lote.box(0, -.137, 0, .043, .038, .017, SOMBRA);
  for (const x of [-.011, .011]) tornillo(lote, x, -.134, .009, .0042);
  const puntos = [[-.023, -.157], [-.07, -.221], [-.073, -.242], [-.059, -.254],
    [-.045, -.254], [0, -.254], [.045, -.254], [.059, -.254],
    [.073, -.242], [.07, -.221], [.023, -.157], [0, -.15]];
  const arco = new CatmullRomCurve3(puntos.map(([x, y]) => new Vector3(x, y, 0)), true);
  lote.tube(arco.getPoints(54).map(p => p.toArray()), .0115, 18, OCRE, { caps: false });
  lote.tube([[-.024, -.154, 0], [.024, -.154, 0]], .014, 18, rgb('#ea9523'));
  for (const lado of [-1, 1]) {
    lote.tube([[lado * .017, -.154, 0], [lado * .02, -.154, 0]], .0147, 14, ACERO);
  }
  for (let i = -8; i <= 8; i++) {
    lote.tube([[i * .0055 - .0006, -.254, 0], [i * .0055 + .0006, -.254, 0]],
      .0121, 18, shade(OCRE, .79), { caps: false });
  }
  return pieza(grupo, lote, 'Manija suspendida del Metro', material, .32);
}

function tapiceria() {
  const mapa = canvasTexture(512, 512, ctx => {
    ctx.fillStyle = '#355779';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = -1; y <= 16; y++) for (let x = -1; x <= 12; x++) {
      const i = x * 48 + (y % 2) * 24, j = y * 32;
      ctx.strokeStyle = ['#4d7292', '#274762', '#476583', '#5a7793'][(y + x * 3) & 3];
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(i - 11, j + 12); ctx.lineTo(i + 4, j - 6); ctx.lineTo(i + 12, j + 2); ctx.stroke();
      ctx.fillStyle = ((x + y) & 3) === 0 ? '#d6aa6b' : '#7191a9';
      ctx.fillRect(i + 17, j + 3, 5, 4);
    }
    for (let i = 0; i < 512; i += 3) {
      ctx.fillStyle = 'rgba(17,27,39,.21)'; ctx.fillRect(i, 0, 1, 512);
      ctx.fillStyle = 'rgba(218,230,240,.09)'; ctx.fillRect(0, i, 512, 1);
    }
  });
  mapa.name = 'Tejido azul del Metro';
  return mapa;
}

function asiento(grupo, material, tela) {
  const butaca = new Group();
  butaca.name = 'Butaca contigua del Metro';
  grupo.add(butaca);
  const casco = new MeshKit(), cojin = new MeshKit();
  molde(casco, 0, 0, [
    [.28, .334, .079, -.041, NEGRO], [.279, .333, .078, -.014, shade(MARFIL, .62)],
    [.275, .329, .074, .003, MARFIL], [.265, .319, .064, .011, shade(MARFIL, 1.2)],
    [.245, .298, .057, .014, MARFIL], [.239, .292, .051, .011, NEGRO],
    [.231, .284, .043, .014, SOMBRA]
  ]);
  molde(cojin, 0, 0, [
    [.235, .288, .048, .016, rgb('#83929b')], [.229, .282, .043, .030, rgb('#ecf3f8')],
    [.221, .274, .04, .034, rgb('#ffffff')], [.217, .270, .036, .032, rgb('#b6c5d3')],
    [.213, .266, .033, .035, rgb('#ffffff')], [.178, .231, .03, .045, rgb('#ffffff')]
  ], true);
  pieza(butaca, casco, 'Borde moldeado del asiento', material, .13);
  pieza(butaca, cojin, 'Respaldo tejido del Metro', tela);
  butaca.rotation.y = -.31;
  return butaca;
}

// Dos caras impresas al fabricar el rótulo. Cada sentido selecciona una mitad
// del mismo mapa. No se dibuja texto ni se actualiza un lienzo durante el viaje.
function rutaImpresa() {
  const mapa = canvasTexture(1024, 224, ctx => {
    for (let cara = 0; cara < 2; cara++) {
      ctx.save();
      ctx.translate(0, cara * 112);
      ctx.fillStyle = '#f9f5e8'; ctx.fillRect(0, 0, 1024, 112);
      ctx.fillStyle = '#c7243d'; ctx.beginPath(); ctx.arc(81, 56, 40, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff9ee'; ctx.lineWidth = 11; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(59, 75); ctx.lineTo(59, 36); ctx.lineTo(81, 58);
      ctx.lineTo(103, 36); ctx.lineTo(103, 75); ctx.stroke();
      ctx.fillStyle = '#c7243d'; ctx.fillRect(179, 79, 729, 8);
      for (const x of [318, 768]) {
        ctx.beginPath(); ctx.arc(x, 83, 15, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#fffcf5'; ctx.beginPath(); ctx.arc(318, 83, 8.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1c303d'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 56px system-ui, sans-serif';
      ctx.fillText(cara ? 'Calle 26' : 'Calle 72', 318, 39);
      ctx.fillText(cara ? 'Calle 72' : 'Calle 26', 768, 39);
      ctx.strokeStyle = '#c7243d'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(508, 38); ctx.lineTo(565, 38); ctx.moveTo(546, 20);
      ctx.lineTo(565, 38); ctx.lineTo(546, 56); ctx.stroke();
      ctx.restore();
    }
  });
  mapa.name = 'Línea 1 · Calle 72 y Calle 26';
  mapa.repeat.y = .5;
  return mapa;
}

function indicador(grupo, material, mapa, lampara) {
  const soporte = new MeshKit();
  const y = .535;
  molde(soporte, 0, y, [
    [.399, .052, .014, -1.095, SOMBRA], [.397, .05, .012, -1.085, NEGRO],
    [.39, .047, .01, -1.079, ACERO], [.383, .043, .008, -1.077, shade(MARFIL, .92)],
    [.378, .042, .006, -1.076, MARFIL]
  ], true);
  const placa = new Mesh(new PlaneGeometry(.744, .0814), new MeshBasicMaterial({ map: mapa, fog: false }));
  placa.name = 'Itinerario esmaltado de la Línea 1';
  placa.position.set(0, y, -1.074);
  grupo.add(placa);
  for (const x of [-.359, .359]) tornillo(soporte, x, y, -1.072);
  const x = .186, alto = y - .0196;
  soporte.disc([x, alto, -1.072], frente, .009, 18, NEGRO, { rim: ACERO });
  const diodo = new MeshKit();
  for (const lado of [-1, 1]) {
    // El borde superior del aplique también debe sobresalir del difusor
    // en perspectiva para que no parpadee al oscilar la cámara.
    soporte.box(lado * .68, .593, -1.104, .524, .016, .017, shade(ACERO, .22));
    diodo.box(lado * .68, .591, -1.0935, .505, .007, .004, rgb('#ffefd9', .64));
  }
  pieza(grupo, soporte, 'Aplique del itinerario', material, .12);
  diodo.disc([x, alto, -1.07], frente, .0065, 18, rgb('#fff7ac'), { edge: rgb('#ffb424') });
  pieza(grupo, diodo, 'Piloto de la próxima estación', lampara);
  return placa;
}

function montar() {
  const group = new Group(), mural = new Group();
  group.name = 'Salón del Metro de Bogotá';
  mural.name = 'Ventanilla del Metro';
  group.add(mural);
  const acabado = new MeshBasicMaterial({ vertexColors: true, fog: false });
  const tela = new MeshBasicMaterial({ vertexColors: true, map: tapiceria(), fog: false });
  const lampara = new MeshBasicMaterial({ vertexColors: true, fog: false });
  const mapa = rutaImpresa();
  carroceria(mural, acabado);
  pasamanos(mural, acabado);
  const agarre = manija(group, acabado);
  const butaca = asiento(group, acabado, tela);
  const placa = indicador(group, acabado, mapa, lampara);
  const cristal = cristalMetro(mural);

  let anterior = -1, rapidez = 0, velocidadAngular = 0, angulo = 0, sentido = 1;
  function update(t, speed, daylight, wetness, direction) {
    const v = Math.abs(speed), marcha = clamp(v / 14, 0, 1.25);
    const dia = clamp(daylight, 0, 1), humedad = clamp(wetness, 0, 1);
    // Al mirar por el otro costado en el viaje de vuelta, el frente del
    // vagón sigue quedando a la derecha y el agua resbala hacia la izquierda.
    mapa.offset.y = direction > 0 ? .5 : 0;
    const factor = clamp((group.parent?.aspect ?? 1.6) / 1.6, .83, 1.1);
    mural.scale.x = factor;
    agarre.position.set(-.504 * factor, .456, -.742);
    butaca.position.set(.481 * factor + .255, -.555, -.767);

    // Péndulo amortiguado. Al acelerar se queda atrás y al frenar sigue
    // hacia delante. Subpasos para que tampoco salte al bajar los FPS.
    const dt = t - anterior;
    if (anterior < 0 || dt < 0 || dt > .3 || sentido !== direction) {
      angulo = -.045 * marcha;
      velocidadAngular = 0;
    } else if (dt > 0) {
      const pasos = Math.ceil(dt * 90), h = dt / pasos;
      const aceleracion = clamp((v - rapidez) / dt, -2.6, 2.6);
      for (let i = 0; i < pasos; i++) {
        const tiempo = anterior + h * (i + 1);
        const traqueteo = (.23 * Math.sin(6.2 * tiempo) + .11 * Math.sin(12.8 * tiempo)) * marcha;
        velocidadAngular += ((traqueteo - aceleracion - 9.81 * Math.sin(angulo)) / .246 - 3.4 * velocidadAngular) * h;
        angulo = clamp(angulo + velocidadAngular * h, -.27, .27);
      }
    }
    anterior = t;
    rapidez = v;
    sentido = direction;
    agarre.rotation.set(.029 * Math.sin(t * 5.1) * marcha, -.27 + .075 * Math.sin(t * 3.2) * marcha, angulo);
    group.position.y = marcha * (.001 * Math.sin(10.5 * t) + .00045 * Math.sin(25.1 * t));
    group.rotation.z = marcha * .0019 * Math.sin(t * 4.48);
    acabado.color.setRGB(.34 + .71 * dia, .412 + .624 * dia, .558 + .462 * dia);
    tela.color.copy(acabado.color);
    placa.material.color.setRGB(.715 + .285 * dia, .767 + .233 * dia, .832 + .168 * dia);
    lampara.color.setScalar(1.43 + .82 * (1 - dia));
    cristal(t, v, dia, humedad);
  }

  let cerrado = false;
  function dispose() {
    if (cerrado) return;
    cerrado = true;
    group.removeFromParent();
    const materiales = new Set();
    group.traverse(p => {
      if (!p.isMesh) return;
      p.geometry.dispose();
      materiales.add(p.material);
    });
    for (const m of materiales) {
      m.map?.dispose();
      m.dispose();
    }
    group.clear();
  }

  update(0, 0, 1, 0, 1);
  return { group, update, dispose };
}

/** Decorado en metros para la cámara del pasajero. El cristal queda en −Z. */
export function crearVentanillaMetro() {
  return withVisualRandom(montar);
}
