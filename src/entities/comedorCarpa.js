import * as THREE from 'three';
import { signMesh } from '../utils/signs.js';
import { canvasTexture, MeshKit, rgb, shade } from '../world/bogota/MeshKit.js';
import { rng } from '../world/bogota/textures.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';

const X = 1.415, FRENTE = .75, FONDO = -.85;
const ALA = 1.575, ANCHO = 2 * ALA / 8;
const LETRERO_Y = 2.929, LETRERO_Z = .875;
const PIZARRA_Y = 1.292;
const ARRIBA = [0, 1, 0], PUBLICO = [0, 0, 1];
const ROJO = rgb('#c73b30'), AMARILLO = rgb('#f1c52b'), MARFIL = rgb('#f1e8ce');
const ACERO = rgb('#919995'), CLARO = rgb('#c4c9c4'), GRAFITO = rgb('#37403f'), GOMA = rgb('#242a2a');

// La geometría, el material y la malla de cada lote sustituyen a una pieza
// anterior, en el mismo orden. Las texturas nuevas usan el azar de decoración.
function montar(grupo, nombre, dibujar, { sombra = true, metal = 0, mapa, lona, emite } = {}) {
  const lote = new MeshKit();
  withVisualRandom(() => dibujar(lote));
  const geometria = lote.geometry();
  const material = emite ? new THREE.MeshBasicMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({
    vertexColors: true, map: mapa ?? null, side: lona ? THREE.DoubleSide : THREE.FrontSide,
    roughness: .85 - .72 * metal, metalness: metal
  });
  const malla = new THREE.Mesh(geometria, material);
  malla.name = nombre;
  if (lona) malla.userData.rainCover = true;
  malla.castShadow = sombra;
  malla.receiveShadow = !emite;
  grupo.add(malla);
}

function plataforma(lote) {
  const cemento = rgb('#948f80'), base = rgb('#6d6c62');
  lote.box(0, .074, -.002, 3.2, .148, 2.196, base, { bottom: .51 });
  // Sombra de contacto sobre el baldosín aun sin sol directo dentro del puesto.
  const contacto = ([x, , z]) => .58 + .42 * Math.min(1,
    Math.max(0, z - .54) * 2.1 + Math.max(0, Math.abs(x) - 1.264) * 3.2);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) {
    const x = (i - 3.5) * .398, z = (j - 2) * .437;
    const k = (j === 0 ? .66 : .93) + ((i * 19 + j * 7) % 5) * .031;
    const suelo = [[x - .197, .15, z - .2165], [x - .197, .15, z + .2165],
      [x + .197, .15, z + .2165], [x + .197, .15, z - .2165]];
    lote.quad(...suelo, suelo.map(p => shade(cemento, k * contacto(p))), { normal: ARRIBA });
  }
  lote.box(0, .106, 1.098, 3.2, .048, .004, rgb('#c89524'), { bottom: .64 });
  for (const z of [1.013, 1.053]) {
    lote.box(0, .148, z, 3.119, .006, .019, GRAFITO);
  }
  for (const x of [-1.4, -.7, 0, .7, 1.4]) {
    lote.box(x, .043, 1.098, .005, .077, .004, shade(base, .61));
  }
}

function tejido() {
  const n = 128, r = rng(0x6ad4), datos = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = i % n, y = Math.floor(i / n);
    const valor = 230 + r() * 20 - (x % 4 === 0 || y % 4 === 0 ? 17 : 0);
    datos[4 * i] = datos[4 * i + 1] = datos[4 * i + 2] = valor;
    datos[4 * i + 3] = 255;
  }
  const t = new THREE.DataTexture(datos, n, n);
  t.name = 'Tejido de la lona del comedor';
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// u recorre una franja. v sigue la pendiente desde el fondo hacia el público.
// La trama se comba entre travesaños y recupera tensión en las costuras.
function paño(i, u, v) {
  const x = -ALA + ANCHO * (i + u), z = -1.043 + v * 2.017;
  const hueco = Math.sin(Math.PI * u), valle = Math.sin(v * Math.PI) ** 2;
  const arruga = .004 * Math.sin(u * 13 + v * 7 + i) * (1 - valle);
  const y = 2.403 + .288 * (1 - v) - .037 * valle - (.012 + .016 * valle + arruga) * hueco;
  return [x, y, z];
}

function faldon(i, u, v) {
  const [x, y, z] = paño(i, u, 1);
  const onda = Math.sin(u * Math.PI);
  return [x, y - v * (.132 + .027 * onda), z + v * (.012 + onda * (.013 + .004 * Math.sin(4 * Math.PI * u + i)))];
}

function cubierta(lote) {
  for (let i = 0; i < 8; i++) {
    const color = i % 2 ? AMARILLO : ROJO;
    for (let j = 0; j < 8; j++) {
      const a = j / 8, b = (j + 1) / 8;
      for (let k = 0; k < 7; k++) {
        const v = k / 7, w = (k + 1) / 7;
        const tinte = shade(color, 1.04 - .082 * Math.sin((a + b) * Math.PI / 2));
        lote.quad(paño(i, a, v), paño(i, a, w), paño(i, b, w), paño(i, b, v), tinte, {
          facing: ARRIBA, uv: [[a, 5 * v], [a, 5 * w], [b, 5 * w], [b, 5 * v]]
        });
      }
      const cara = shade(color, 1 + .064 * Math.cos((a + b) * Math.PI * 2));
      lote.quad(faldon(i, a, 0), faldon(i, a, 1), faldon(i, b, 1), faldon(i, b, 0),
        [shade(cara, .75), cara, cara, shade(cara, .75)], {
          facing: PUBLICO, uv: [[a, .4], [a, 0], [b, 0], [b, .4]]
        });
    }
  }
  // Dobladillos laterales de caída corta. El agua sale por delante.
  for (const lado of [-1, 1]) {
    const color = lado < 0 ? ROJO : AMARILLO;
    for (let k = 0; k < 7; k++) {
      const a = paño(lado < 0 ? 0 : 7, lado < 0 ? 0 : 1, k / 7);
      const b = paño(lado < 0 ? 0 : 7, lado < 0 ? 0 : 1, (k + 1) / 7);
      const bajo = ([x, y, z], v) => [x + lado * .009 * v, y - .108 * v, z];
      const sombra = shade(color, .72 + .09 * Math.sin(k * 3));
      const tramo = (v, w, tinte) => lote.quad(bajo(a, v), bajo(b, v), bajo(b, w), bajo(a, w), tinte, {
        facing: [lado, 0, 0],
        uv: [[k, .3 * (1 - v)], [k + 1, .3 * (1 - v)], [k + 1, .3 * (1 - w)], [k, .3 * (1 - w)]]
      });
      tramo(0, .918, [sombra, sombra, color, color]);
      tramo(.918, 1, MARFIL);
    }
  }
}

function costuras(lote) {
  for (let i = 0; i <= 8; i++) {
    const hilo = shade(MARFIL, i % 2 ? .79 : .94);
    const union = Array.from({ length: 8 }, (_, j) => paño(i, 0, j / 7));
    lote.tube(union, .005, 4, hilo, { caps: false });
    lote.tube([faldon(i, 0, 0), faldon(i, 0, 1)], .004, 4, hilo, { caps: false });
    if (i === 8) continue;
    const borde = Array.from({ length: 9 }, (_, j) => faldon(i, j / 8, 1));
    lote.tube(borde, .0065, 4, MARFIL, { caps: false });
    for (let j = 0; j < 8; j++) {
      const punto = (u, dy) => {
        const [x, y, z] = faldon(i, u, .896);
        return [x, y + dy, z + .002];
      };
      const a = (j + .17) / 8, b = (j + .78) / 8;
      lote.quad(punto(a, 0), punto(b, 0), punto(b, .003), punto(a, .003), hilo, { facing: PUBLICO });
    }
  }
  lote.tube([[-ALA, 2.691, -1.043], [ALA, 2.691, -1.043]], .006, 6, MARFIL);
}

function armazon(lote) {
  const cuadro = (z, y) => {
    lote.box(0, y, z, X * 2, .041, .041, GRAFITO, { bottom: .67 });
    for (const x of [-ALA / 2, 0, ALA / 2]) lote.box(x, y, z, .048, .049, .05, ACERO);
  };
  cuadro(FONDO, 2.605);
  cuadro(FRENTE, 2.373);
  for (const x of [-X, -ALA / 2, ALA / 2, X]) {
    const caida = Math.abs(x) === X ? .03 : 0;
    lote.tube([[x, 2.628 - caida, -1.015], [x, 2.338 - caida, .947]], .0145, 8, ACERO);
    lote.box(x, 2.59, FONDO, .047, .069, .048, ACERO);
    lote.box(x, 2.354, FRENTE, .047, .064, .048, ACERO);
  }
  for (const lado of [-1, 1]) {
    // El tirante diagonal va junto al poste, fuera del espacio de preparación.
    const x = lado * X;
    lote.tube([[x, 1.924, FONDO], [x, 2.472, -.16]], .014, 7, GRAFITO, { caps: false });
    lote.tube([[x, 1.947, FRENTE], [x, 2.404, .298]], .014, 7, GRAFITO, { caps: false });
    lote.tube([[x, 2.024, FONDO], [x * .62, 2.605, FONDO]], .012, 7, ACERO, { caps: false });
    lote.tube([[x, 2.015, FRENTE], [x * .76, 2.374, FRENTE]], .012, 7, ACERO, { caps: false });
  }
}

function poste(lote, x, z) {
  const frente = z === FRENTE, lado = Math.sign(x);
  const altura = frente ? 2.399 : 2.631;
  lote.box(x, .161, z, .154, .022, .154, GRAFITO, { bottom: .55 });
  for (const dx of [-.056, .056]) for (const dz of [-.056, .056]) {
    lote.tube([[x + dx, .172, z + dz], [x + dx, .181, z + dz]], .011, 6, ACERO);
  }
  const tubo = (a, b, radio, color, caps = false) => lote.tube([[x, a, z], [x, b, z]], radio, 9, color, { caps });
  tubo(.172, .305, .047, GOMA, true);
  tubo(.305, 1.18, .036, GRAFITO);
  tubo(1.18, altura, .03, ACERO, true);
  for (const y of [.307, 1.18, altura - .057]) {
    tubo(y - .02, y + .02, .042, CLARO, true);
    tubo(y - .014, y + .012, .044, GRAFITO);
    lote.disc([x, y, z + .045], PUBLICO, .009, 6, ACERO);
  }
  // Los cuatro vientos se amarran a las patas en lugar de atravesar el andén.
  const nudo = [x + lado * .042, altura - .69, z];
  const ojal = [lado * 1.587, frente ? 2.347 : 2.619, frente ? .963 : -1.023];
  lote.tube([nudo, ojal], .005, 6, MARFIL);
  lote.tube([[x, nudo[1] - .014, z], [x, nudo[1] + .014, z]], .037, 9, GOMA);
  lote.tube([[x, nudo[1], z], nudo, [nudo[0], nudo[1] + .033, z]], .009, 7, ACERO);
  lote.disc(ojal, [lado, 0, 0], .012, 10, GOMA, { rim: CLARO });
}

function bastidor(lote) {
  // Chapa doblada por detrás del rótulo. Los montantes prolongan las dos
  // patas delanteras y reciben el empuje del viento por los tornapuntas.
  lote.box(0, LETRERO_Y, .838, 2.85, .746, .046, GRAFITO);
  for (const lado of [-1, 1]) {
    const x = lado * X;
    lote.box(x, 2.807, FRENTE, .042, .852, .042, GRAFITO);
    lote.box(x, 2.429, FRENTE, .076, .039, .076, GOMA);
    lote.tube([[x, 2.402, .298], [x, 2.965, FRENTE]], .014, 7, ACERO);
    lote.box(x, LETRERO_Y, .863, .031, .73, .042, CLARO);
    lote.box(0, LETRERO_Y + lado * .363, .859, 2.862, .026, .05, ACERO);
    for (const y of [2.645, 3.178]) {
      lote.box(x, y, .792, .051, .062, .093, ACERO);
      lote.disc([x, y, .886], PUBLICO, .008, 6, GRAFITO);
    }
    for (const dy of [-.33, .33]) {
      lote.disc([lado * 1.38, LETRERO_Y + dy, LETRERO_Z + .002], PUBLICO, .01, 8, CLARO, { edge: GRAFITO });
    }
  }

  // Sale del poste, baja, para ver la olla y al cocinero también de perfil.
  const madera = rgb('#b87a44');
  lote.box(-X, PIZARRA_Y + .302, .8, .023, .023, .1, GRAFITO);
  lote.box(-1.362, PIZARRA_Y + .302, .85, .139, .022, .027, ACERO);
  for (const x of [-1.454, -1.154]) {
    lote.tube([[-1.304, PIZARRA_Y + .302, .862], [x, PIZARRA_Y + .14, .884]], .004, 6, MARFIL);
    lote.disc([x, PIZARRA_Y + .14, .887], PUBLICO, .006, 8, GRAFITO);
  }
  lote.box(-1.304, PIZARRA_Y, .859, .444, .296, .044, madera, { bottom: .62 });
  lote.box(-1.304, PIZARRA_Y - .139, .884, .448, .017, .035, madera);
}

// El marco ensombrece los cantos y queda una franja de brillo en el esmalte.
// Se pinta en el mismo lienzo del aviso institucional, sin otra capa en 3D.
function esmalte(mapa) {
  const lienzo = mapa.image;
  const ctx = lienzo?.getContext?.('2d');
  if (!ctx?.createLinearGradient) return;
  const brillo = ctx.createLinearGradient(0, 0, lienzo.width * .026, lienzo.height);
  brillo.addColorStop(0, 'rgba(42,12,3,.19)');
  brillo.addColorStop(.128, 'rgba(255,239,211,.083)');
  brillo.addColorStop(.54, 'rgba(255,244,231,.008)');
  brillo.addColorStop(.88, 'rgba(74,17,7,.023)');
  brillo.addColorStop(1, 'rgba(39,13,6,.16)');
  ctx.fillStyle = brillo;
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
}

function menu() {
  return canvasTexture(512, 328, (ctx, w, h) => {
    ctx.fillStyle = '#203d36';
    ctx.fillRect(0, 0, w, h);
    const r = rng(0x150b);
    ctx.fillStyle = 'rgba(234,235,212,.052)';
    for (let i = 0; i < 300; i++) ctx.fillRect(r() * w, r() * h, r() * 75, r() * 4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe787';
    ctx.font = 'bold 88px system-ui, sans-serif';
    ctx.fillText('HOY', w / 2, 83);
    for (const x of [24, 390]) ctx.fillRect(x, 84, 98, 5);
    ctx.fillStyle = '#fffce8';
    ctx.font = 'bold italic 109px "Chalkboard SE", "Segoe Print", sans-serif';
    ctx.fillText('Sancocho', w / 2, 211, w - 26);
  });
}

function pizarra(lote) {
  const abajo = PIZARRA_Y - .128, arriba = PIZARRA_Y + .129;
  lote.quad([-1.506, abajo, .883], [-1.102, abajo, .883], [-1.102, arriba, .883], [-1.506, arriba, .883],
    [1, 1, 1], { facing: PUBLICO, uv: [[0, 0], [1, 0], [1, 1], [0, 1]] });
}

function luminaria(lote) {
  for (const lado of [-1, 1]) {
    lote.tube([[lado * ALA / 2, 2.406, .489], [lado * .577, 2.323, .489]], .007, 6, ACERO);
    lote.box(lado * .618, 2.258, .489, .046, .109, .079, GRAFITO);
    lote.box(lado * .6, 2.229, .489, .025, .054, .054, MARFIL);
  }
  lote.box(0, 2.306, .489, 1.298, .044, .139, CLARO, { bottom: .73 });
  lote.frustum(0, .489, 2.264, 2.29, 1.338, .187, 1.298, .139, MARFIL);
  // Cable sujeto al marco y al poste trasero, con holgura a la entrada del tubo.
  lote.tube([[.633, 2.309, .489], [.852, 2.314, .489], [1.081, 2.298, .489],
    [1.4, 2.367, .489], [1.4, 2.552, FONDO], [X, 1.428, FONDO]], .006, 6, GOMA);
  lote.box(X, 1.429, FONDO, .095, .129, .095, CLARO);
  lote.box(X + .044, 1.429, FONDO, .022, .084, .058, GRAFITO);
}

function tubo(lote) {
  lote.tube([[-.592, 2.229, .489], [.592, 2.229, .489]], .021, 10, rgb('#fff0cf', 1.85));
}

function higiene(lote) {
  // Gel al alcance de quien recoge el almuerzo. La botella va en una
  // abrazadera, no ocupa sitio en el mesón ni en el paso del cocinero.
  const z = .879, gel = rgb('#47b7b2'), blanco = rgb('#eeeede');
  lote.box(X, 1.281, .834, .148, .019, .228, GRAFITO);
  lote.box(X, 1.361, .799, .117, .186, .022, ACERO);
  const botella = (a, b, radio, color) => lote.tube([[X, a, z], [X, b, z]], radio, 12, color);
  botella(1.289, 1.459, .064, gel);
  botella(1.305, 1.32, .067, ACERO);
  botella(1.339, 1.42, .065, blanco);
  lote.disc([X, 1.38, .945], PUBLICO, .023, 12, gel);
  lote.box(X, 1.38, .947, .009, .033, .003, blanco);
  for (const lado of [-1, 1]) lote.box(X + lado * .0105, 1.38, .947, .012, .009, .003, blanco);
  const cuello = (i, y, r) => {
    const angulo = Math.PI / 4 + i * Math.PI / 6;
    return [X - r * Math.sin(angulo), y, z - r * Math.cos(angulo)];
  };
  for (let i = 0; i < 12; i++) {
    lote.quad(cuello(i, 1.459, .064), cuello(i + 1, 1.459, .064),
      cuello(i + 1, 1.483, .029), cuello(i, 1.483, .029), gel, { facing: ARRIBA });
  }
  botella(1.481, 1.511, .03, blanco);
  botella(1.511, 1.537, .013, blanco);
  lote.tube([[X, 1.535, z - .016], [X, 1.535, .953], [X, 1.52, .975]], .012, 7, blanco);

  // Paño de cocina doblado sobre la baranda de la derecha.
  lote.tube([[X, 1.122, FONDO], [X, 1.122, FRENTE]], .014, 8, ACERO);
  for (const lado of [-1, 1]) {
    const tela = (u, v) => [
      X + lado * (.019 + v * (.021 + .009 * Math.sin(u * 9))),
      1.143 - v * ((lado > 0 ? .361 : .303) + .023 * u),
      .049 + .321 * u
    ];
    const alturas = [0, .742, .774, .819, .898, 1];
    for (let i = 0; i < 8; i++) {
      const a = i / 8, b = (i + 1) / 8;
      for (let j = 1; j < alturas.length; j++) {
        const v = alturas[j - 1], w = alturas[j];
        const tinte = j % 2 ? MARFIL : ROJO;
        const color = u => shade(tinte, .91 + .14 * Math.cos(9 * u));
        lote.quad(tela(a, v), tela(b, v), tela(b, w), tela(a, w),
          [color(a), color(b), color(b), color(a)], { facing: [lado, 0, 0] });
      }
    }
  }
  lote.box(X, 1.142, .2095, .039, .005, .321, MARFIL);
}

/** Conserva el orden de construcción y las 188 tiradas de UUID del exterior.
 * El mesón se monta una sola vez, entre la base y el grupo de ocho mallas. */
export function armarCarpaComedor(grupo, montarMostrador) {
  montar(grupo, 'Zócalo del comedor', plataforma, { sombra: false });
  const mostrador = montarMostrador(grupo);

  const toldo = new THREE.Group();
  toldo.name = 'Carpa del Comedor Comunitario';
  montar(toldo, 'Lona a rayas', cubierta, { lona: true, mapa: withVisualRandom(tejido) });
  montar(toldo, 'Costuras y ribetes', costuras);
  montar(toldo, 'Travesaños y riostras', armazon, { metal: .43 });
  montar(toldo, 'Soportes del aviso y pizarra', bastidor, { metal: .26 });
  montar(toldo, 'Lámpara del mesón', luminaria, { metal: .39 });
  montar(toldo, 'Tubo del mesón', tubo, { sombra: false, emite: true });
  montar(toldo, 'Menú del día', pizarra, { mapa: withVisualRandom(menu), sombra: false });
  montar(toldo, 'Gel de manos y paño de cocina', higiene);
  grupo.add(toldo);

  for (const x of [-X, X]) for (const z of [FONDO, FRENTE]) {
    montar(grupo, 'Poste del comedor', lote => poste(lote, x, z), { metal: .31 });
  }

  const letrero = signMesh({
    title: 'COMEDOR COMUNITARIO',
    sub: 'ALCALDÍA MAYOR - INTEGRACIÓN SOCIAL',
    bg: '#991b1b',
    fg: '#ffffff',
    accent: '#fef08a'
  }, 2.8);
  esmalte(letrero.material.map);
  letrero.name = 'Letrero del Comedor Comunitario';
  letrero.position.set(0, LETRERO_Y, LETRERO_Z);
  grupo.add(letrero);

  const luz = new THREE.PointLight(0xffead0, 1.12, 3.6);
  luz.name = 'Luz de trabajo del comedor';
  luz.position.set(-.095, 2.16, .50);
  grupo.add(luz);
  return mostrador;
}
