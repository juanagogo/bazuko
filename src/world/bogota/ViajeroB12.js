// Viajero que se ve de cerca entre el bus y el andén, con el color de la
// luz horneado como en el resto del interior. Todos comparten la topología.
import { MeshKit, rgb, shade } from './MeshKit.js';

const PINTAS = [
  ['#35705b', '#374453', '#c48d66', '#2a201f', '#eaac44'],
  ['#526d88', '#59483b', '#956247', '#171415', '#e6e1c7'],
  ['#833636', '#48484d', '#b77851', '#281c15', '#dda456'],
  ['#7b4858', '#384860', '#c8895e', '#2a201f', '#dcd8ca'],
  ['#ad6442', '#3c424b', '#a8734f', '#171415', '#f2cd76'],
  ['#49596f', '#574b47', '#79503a', '#251919', '#77b89e']
].map(fila => fila.map(hex => rgb(hex)));

const blanco = rgb('#d9d9d0'), cuero = rgb('#232225'), goma = rgb('#898579');
const frente = { facing: [0, 0, 1] }, espalda = { facing: [0, 0, -1] };

// Anillos de abajo hacia arriba. Cada fila indica altura, semiancho, punto
// posterior, punto anterior, color y desplazamiento lateral respecto del eje.
function perfil(kit, lados, filas, fase = 0) {
  const base = kit.vertexCount;
  for (const [j, [y, r, atras, delante, color, eje = 0]] of filas.entries()) {
    for (let i = 0; i < lados; i++) {
      const x = Math.sin(i * 2 * Math.PI / lados + fase), z = Math.cos(i * 2 * Math.PI / lados + fase);
      const fondo = (delante + atras + (delante - atras) * z) * .5;
      const tono = typeof color === 'function' ? color(x, z) : color;
      kit.vertex([eje + r * x, y, fondo], [x, 0, z], shade(tono, .83 - .19 * x + .17 * z));
      if (j) {
        const a = base + (j - 1) * lados + i, b = a - i + (i + 1) % lados;
        kit.indices.push(a, b, b + lados, b + lados, a + lados, a);
      }
    }
  }
}

function rostro(kit, piel, pelo, tez, visera) {
  const sombra = shade(piel, .66), ceja = shade(pelo, 1.9);
  const barba = tez ? shade(piel, .49) : shade(piel, .81);
  const patilla = (x, z) => z < -.2 ? pelo : shade(piel, .84);
  const oreja = (x, z) => z < .15 ? pelo : piel;
  perfil(kit, 10, [
    [1.433, .052, -.054, .056, sombra],
    [1.501, .051, -.032, .071, sombra],
    [1.521, .049, -.026, .106, barba],
    [1.561, .068, -.056, .118, barba],
    [1.596, .077, -.067, .115, patilla],
    [1.616, .086, -.072, .117, oreja],
    [1.639, .081, -.073, .110, patilla],
    [1.659, .084, -.077, .119, oreja],
    [1.697, .086, -.077, .112, (_, z) => z > .4 ? piel : pelo],
    [1.711, .09, -.078, .117, pelo],
    [1.756, .060, -.048, .073, shade(pelo, 1.9)],
    [1.769, .002, .011, .016, pelo]
  ]);
  for (const s of [-1, 1]) {
    // El puente y las aletas de la nariz dan perfil a la cara.
    kit.quad([0, 1.594, .126], [s * .017, 1.6, .108], [s * .008, 1.65, .107], [0, 1.608, .144],
      [sombra, sombra, piel, shade(piel, s > 0 ? .92 : 1.22)], frente);
    const rasgo = (u, v, y, altura, z, color, alza = 0) => {
      const a = z - u * .38, b = z - v * .38;
      kit.quad([s * u, y, a], [s * v, y + alza, b],
        [s * v, y + altura + alza, b], [s * u, y + altura, a], color, frente);
    };
    rasgo(.013, .037, 1.653, .006, .122, ceja, .004);
    rasgo(.037, .054, 1.657, .005, .122, ceja, -.003);
    rasgo(.018, .047, 1.632, .008, .116, shade(blanco, .64));
    rasgo(.024, .037, 1.631, .01, .118, pelo);
    rasgo(.015, .051, 1.64, .002, .118, ceja, .001);
    rasgo(0, .023, 1.565, .005, .122, shade(piel, .32), .001);
    kit.quad([s * .075, 1.591, .026], [s * .091, 1.606, .025],
      [s * .095, 1.643, .02], [s * .075, 1.637, .01], [sombra, piel, piel, sombra], frente);
  }
  const ala = visera ? 1.7 : 1.716, fondo = visera ? .172 : .1;
  for (const arriba of [-1, 1]) kit.quad([-.07, 1.714, .055], [.07, 1.714, .055], [.054, ala, fondo],
    [-.054, ala, fondo], [pelo, pelo, cuero, cuero], { facing: [0, arriba, 0] });
}

function chaqueta(kit, tela, jean, detalle) {
  const borde = shade(tela, .42), lona = shade(jean, .86);
  perfil(kit, 8, [
    [.858, .17, -.122, .125, borde], [.889, .18, -.127, .13, shade(tela, .83)],
    [1.016, .165, -.115, .123, shade(tela, .6)], [1.225, .19, -.13, .149, tela],
    [1.386, .201, -.117, .12, shade(tela, 1.39)], [1.438, .146, -.099, .094, shade(tela, 1.66)],
    [1.458, .068, -.064, .066, borde]
  ]);
  perfil(kit, 8, [
    [.965, .132, -.202, -.107, shade(lona, .61)], [1.021, .167, -.261, -.066, lona],
    [1.301, .164, -.247, -.076, shade(lona, 1.48)], [1.38, .114, -.181, -.086, shade(lona, 2)]
  ]);
  kit.box(0, 1.126, -.238, .211, .147, .059, shade(lona, 1.5), { bottom: .5, skip: 'pz' });
  kit.quad([-.094, 1.172, -.269], [.094, 1.172, -.269], [.094, 1.18, -.269], [-.094, 1.18, -.269], detalle, espalda);
  for (const s of [-1, 1]) {
    const linea = [[.121, .954, .08], [.11, 1.22, .123], [.096, 1.404, .09],
      [.101, 1.457, -.018], [.113, 1.339, -.156]];
    for (let j = 1; j < linea.length; j++) {
      const [x, y, z] = linea[j - 1], [u, v, w] = linea[j];
      kit.quad([s * x - .022, y, z], [s * x + .022, y, z], [s * u + .022, v, w], [s * u - .022, v, w],
        [lona, cuero, cuero, lona]);
    }
    kit.quad([s * .098, 1.426, .091], [s * .087, 1.477, .032], [0, 1.445, .065], [0, 1.348, .137],
      [tela, tela, borde, borde], frente);
  }
  kit.quad([-.005, .89, .135], [.005, .89, .135], [.005, 1.242, .152], [-.005, 1.242, .152], borde, frente);
  kit.quad([-.005, 1.242, .152], [.005, 1.242, .152], [.005, 1.36, .138], [-.005, 1.36, .138], detalle, frente);
}

function pierna(kit, s, jean) {
  const x = .091 * s;
  perfil(kit, 6, [
    [.071, .071, -.069, .063, shade(jean, .54), x], [.174, .071, -.07, .064, jean, x],
    [.467, .078, -.061, .087, shade(jean, 1.56), x], [.521, .079, -.075, .078, jean, x],
    [.908, .088, -.079, .077, shade(jean, .47), s * .071]
  ]);
  perfil(kit, 6, [
    [.001, .067, -.08, .182, goma, x], [.025, .068, -.08, .184, goma, x],
    [.03, .065, -.078, .183, cuero, x], [.107, .064, -.071, .065, shade(cuero, 1.5), x]
  ], Math.PI / 6);
}

function brazo(kit, s, piel, tela) {
  const borde = shade(tela, .52);
  perfil(kit, 6, [
    [.866, .039, .014, .107, borde, s * .207], [.898, .049, .005, .106, tela, s * .207],
    [1.115, .064, -.088, .039, shade(tela, .64), s * .201],
    [1.364, .076, -.079, .084, tela, s * .186], [1.418, .045, -.054, .044, shade(tela, 1.5), s * .155]
  ]);
  const sombra = shade(piel, .5);
  perfil(kit, 5, [
    [.738, .011, .081, .122, sombra, s * .181], [.803, .026, .04, .132, piel, s * .201],
    [.882, .03, .023, .094, sombra, s * .207]
  ]);
  kit.quad([s * .209, .849, .089], [s * .176, .842, .094], [s * .178, .799, .149], [s * .192, .802, .15],
    [sombra, piel, sombra, piel], frente);
}

export function viajeroB12(id) {
  const kit = new MeshKit(), piernas = [], brazos = [];
  const [tela, jean, piel, pelo, detalle] = PINTAS[id];
  chaqueta(kit, tela, jean, detalle);
  const cabeza = kit.vertexCount;
  rostro(kit, piel, pelo, id % 2 === 0, id % 3 === 0);
  for (const s of [-1, 1]) {
    piernas.push(kit.vertexCount);
    pierna(kit, s, jean);
    brazos.push(kit.vertexCount);
    brazo(kit, s, piel, tela);
  }
  const talla = [1.01, .966, 1.035, .978, .992, 1.024][id];
  for (let j = 1; j < kit.positions.length; j += 3) kit.positions[j] *= talla;
  return { kit, piernas, brazos, cabeza, talla };
}
