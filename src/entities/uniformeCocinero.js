import { Group, Matrix4, Mesh, MeshLambertMaterial, Vector3 } from 'three';
import { MeshKit, rgb, shade } from '../world/bogota/MeshKit.js';

const lienzo = rgb('#f2e6c9'), vino = rgb('#963e39'), bolsillo = rgb('#dfc99e');
const piel = rgb('#c58e68'), camisa = rgb('#28685e'), cabello = rgb('#817a71');
const tela = new Map();
const recortes = new WeakMap();
let material;

// Un único material y una geometría por molde. Ni el gorro ni los brazos
// se duplican al volver a la partida o al cambiar el nivel de detalle.
function pieza(molde, nombre) {
  if (!material) {
    material = new MeshLambertMaterial({ vertexColors: true });
    material.userData.shared = true;
  }
  if (!tela.has(molde)) {
    const kit = new MeshKit();
    molde(kit);
    tela.set(molde, kit.geometry());
  }
  const m = new Mesh(tela.get(molde), material);
  m.name = nombre;
  m.receiveShadow = true;
  return m;
}

// Banda cosida y tela fruncida hacia la coronilla. La costura baja en la
// nuca y despeja las cejas. El origen es el eje de giro de la cabeza.
function gorro(k) {
  const perfil = [
    // altura, radio, pliegue, color
    [.119, .69, 0, shade(lienzo, .47)],
    [.118, .985, 0, shade(lienzo, .63)], [.124, 1, 0, lienzo],
    [.13, 1, 0, vino], [.133, 1, 0, lienzo], [.163, .99, 0, lienzo],
    [.167, .98, .012, shade(lienzo, .72)], [.183, 1.06, .043, lienzo],
    [.218, 1.02, .061, lienzo], [.241, .87, .05, lienzo], [.25, .48, .015, lienzo],
    [.247, 0, 0, lienzo]
  ];
  const anillo = (fila, i) => {
    const [y, r, frunce] = perfil[fila], a = i * Math.PI / 16;
    const radio = r + frunce * Math.sin(9 * a + y * 10);
    return [-.003 + .096 * radio * Math.sin(a) - frunce * .17,
      y + (.013 - frunce * .22) * r * Math.cos(a), .034 + .118 * radio * Math.cos(a)];
  };
  for (let j = 0; j < perfil.length - 1; j++) for (let i = 0; i < 32; i++) {
    const color = perfil[j][3];
    k.quad(anillo(j, i), anillo(j, i + 1), anillo(j + 1, i + 1), anillo(j + 1, i),
      shade(color, 1 + perfil[j][2] * 1.8 * Math.cos(i * 9 * Math.PI / 16)));
  }
}

// El bigote largo del catálogo tapa la sonrisa. Deja libres las comisuras
// sin alterar las mallas que usan los vecinos con el mismo vello facial.
function recortarBigote(original) {
  if (recortes.has(original)) return recortes.get(original);
  const g = original.clone(), p = g.attributes.position;
  g.computeBoundingBox();
  const cima = g.boundingBox.max.y;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), lado = Math.min(1, Math.abs(x) / .026);
    const y = cima + (p.getY(i) - cima) * (.78 - .21 * lado);
    p.setXYZ(i, x * .94, y, p.getZ(i) - .0013 * lado);
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  recortes.set(original, g);
  return g;
}

export function vestirCocinero(cuerpo, manos) {
  const g = cuerpo.group;
  // El mismo patrón de cocina de los vendedores con paño, peto y bolsillo.
  // Sólo se cambian los tintes propios de esta instancia.
  g.traverse(m => {
    if (!m.isMesh) return;
    m.castShadow = false;
    if (/moustache/i.test(m.name)) m.geometry = recortarBigote(m.geometry);
    if (m.material.userData.delantal !== 'fritanga') return;
    const vestir = m.material.onBeforeCompile;
    m.material.onBeforeCompile = function (shader, renderer) {
      vestir.call(this, shader, renderer);
      shader.uniforms.uApronCanvas.value.fromArray(lienzo);
      shader.uniforms.uApronStrap.value.fromArray(vino);
      shader.uniforms.uApronPocket.value.fromArray(bolsillo);
    };
  });
  const gorra = pieza(gorro, 'Gorro de cocina');
  g.add(gorra);
  gorra.position.copy(g.worldToLocal(manos.cabeza.getWorldPosition(new Vector3())));
  manos.cabeza.attach(gorra);
}

// Sin un cuerpo precargado se monta el cocinero ligero por piezas rígidas.
// El patrón conserva la altura de hombros y los puntos de agarre del mayor.
function piernas(k) {
  for (const s of [-1, 1]) {
    k.tube([[s * .123, .054, 0], [s * .104, .51, .012], [s * .08, .94, 0]], .083, 8, rgb('#293237'));
    k.ellipsoid([s * .123, .064, .05], [.081, .065, .15], rgb('#252329'));
  }
  k.ellipsoid([0, .958, 0], [.18, .16, .113], camisa);
}

function peto(k) {
  k.ellipsoid([0, .205, 0], [.231, .283, .122], camisa, { rows: 9, cols: 14 });
  k.ellipsoid([0, .378, 0], [.215, .111, .106], camisa, { rows: 8, cols: 12 });
  k.tube([[0, .41, 0], [0, .563, .024]], .061, 10, shade(piel, .83));
  k.ellipsoid([0, .469, 0], [.102, .043, .084], shade(camisa, .79));
  for (const s of [-1, 1]) {
    k.tube([[s * .067, .35, .128], [s * .078, .41, .099], [s * .088, .46, .056],
      [s * .079, .485, .013], [s * .08, .437, -.061]], .012, 6, vino);
  }
  k.frustum(0, .085, -.12, .365, .353, .113, .191, .112, lienzo);
  k.box(.026, .28, .144, .123, .089, .007, bolsillo);
  k.box(.026, .318, .149, .123, .006, .004, vino);
  k.box(0, .101, .145, .304, .012, .006, vino);
}

function rostro(k) {
  k.ellipsoid([0, .069, .029], [.089, .137, .103], v => shade(piel, .73 + v * .36), { rows: 10, cols: 16 });
  for (const s of [-1, 1]) {
    k.ellipsoid([s * .09, .063, .014], [.017, .031, .012], piel);
    k.ellipsoid([s * .074, .107, .026], [.015, .061, .047], cabello);
    k.ellipsoid([s * .033, .079, .125], [.016, .006, .005], shade(lienzo, .75));
    k.ellipsoid([s * .032, .079, .13], [.006, .0056, .003], rgb('#402e24'));
    k.tube([[s * .018, .08, .13], [s * .032, .085, .13], [s * .049, .08, .124]], .0018, 4, rgb('#73503f'));
    k.tube([[s * .014, .096, .128], [s * .037, .099, .123], [s * .056, .093, .113]], .0039, 5, cabello);
    k.tube([[0, .035, .132], [s * .017, .034, .129], [s * .032, .031, .122]], .007, 6, cabello);
  }
  k.ellipsoid([0, .063, .132], [.013, .022, .013], piel);
  k.ellipsoid([0, .05, .137], [.017, .009, .013], shade(piel, .96));
}

function sonrisa(k) {
  k.tube([[-.024, .005, -.004], [-.013, .001, 0], [0, 0, .001], [.013, .001, 0], [.024, .005, -.004]], .0023, 4, rgb('#6d382c'));
}

function brazo(k, perfil) {
  k.matrix = new Matrix4().makeRotationZ(Math.PI / 2);
  k.revolve(perfil.map(([r, y, color = camisa]) => [r, y, color]), 10);
}

function manga(k) {
  brazo(k, [[0, -.298], [.062, -.273], [.073, -.239], [.069, -.208, shade(camisa, .78)],
    [.075, -.195], [.073, -.163], [.081, -.062], [.08, 0], [.066, .041], [.036, .065], [0, .072]]);
}

function antebrazo(k) {
  brazo(k, [[0, -.278, piel], [.032, -.261, piel], [.035, -.229, piel], [.046, -.139, piel], [.048, -.09, piel],
    [.047, -.076, shade(piel, .72)], [.068, -.073, shade(camisa, .72)], [.071, -.065, shade(camisa, 1.19)],
    [.073, -.041], [.067, -.035], [.069, -.006], [.059, .036], [.031, .055], [0, .062]]);
}

function palma(k, lado) {
  const s = lado === 'right' ? 1 : -1;
  const dorso = lado === 'right' ? [.062, .035, -.065] : [0, .065, -.072];
  k.tube([dorso, [.015 * s, .041, -.029], [0, .043, -.012]], .027, 8, piel);
  k.ellipsoid([0, .037, -.006], [.049, .023, .035], piel);
  for (const x of [-.03, -.01, .01, .03]) {
    k.tube([[x, .037, -.002], [x, .022, .022], [x, -.006, .028], [x, -.023, .012]],
      .011, 5, piel);
  }
  k.tube([[s * .024, .033, -.037], [s * .043, .005, -.031], [s * .03, -.023, -.018]], .014, 6, piel);
}

const derecha = k => palma(k, 'right'), izquierda = k => palma(k, 'left');

export function cocineroLiviano() {
  const group = new Group(), spine = pieza(peto, 'Delantal'), head = pieza(rostro, 'Don Álvaro');
  const boca = pieza(sonrisa, 'Sonrisa');
  const rig = { head, spine };
  const centroPalma = { right: new Vector3(-.062, -.035, .065), left: new Vector3(0, -.065, .072) };
  group.add(pieza(piernas, 'Pantalón'), spine);
  spine.position.y = 1;
  spine.add(head);
  head.position.set(0, .555, .016);
  head.add(boca);
  boca.position.set(0, .016, .125);
  for (const lado of ['left', 'right']) {
    const arriba = pieza(manga, 'Manga'), abajo = pieza(antebrazo, 'Antebrazo'), mano = new Group();
    arriba.position.set(lado === 'left' ? .193 : -.193, .413, 0);
    abajo.position.y = -.274;
    mano.position.y = -.248;
    const dedos = pieza(lado === 'left' ? izquierda : derecha, 'Mano');
    dedos.position.copy(centroPalma[lado]);
    mano.add(dedos);
    spine.add(arriba);
    arriba.add(abajo);
    abajo.add(mano);
    rig[lado + 'Arm'] = arriba;
    rig[lado + 'ForeArm'] = abajo;
    rig[lado + 'Hand'] = mano;
  }
  return { group, rig, centroPalma, look: { nombre: 'Don Álvaro' },
    update(dt, pose) {
      const { pitch, nod, yaw, smile } = pose.movement.reply;
      head.rotation.set(pitch + nod, yaw, 0, 'YXZ');
      boca.scale.y = smile ? 1.25 : pose.speaking ? .86 : .45;
    },
    dispose() { group.removeFromParent(); }
  };
}
