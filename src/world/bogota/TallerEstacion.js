import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { withVisualRandom } from './VisualRandom.js';
import { encenderDeNoche } from './gasolineraPiezas.js';
import { atlasTaller, UV_TALLER } from './tallerRotulos.js';

// Metros de mundo. El punto de apoyo del técnico es el piso interior. En el
// mesón, la cota indica la superficie donde se apoyan los objetos y las manos.
export const TECNICO_TALLER = Object.freeze({ x: 150, y: .19, z: 113.02, yaw: Math.PI });
export const MESON_TALLER = Object.freeze({ x: 150, y: 1.14, z: 112.24, w: 4.5, d: .48 });

const CARAS = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

/** Una sola malla de piezas fijas. La cara -Z da hacia la Calle 9. */
function piezas() {
  const partes = [];
  function poner(geo, x, y, z, material, caras = null, giro = 0) {
    const { uv, normal } = geo.attributes;
    const rgb = new THREE.BufferAttribute(new Float32Array(uv.count * 3), 3);
    for (let i = 0; i < uv.count; i++) {
      const zona = caras?.[CARAS[Math.floor(i / 4)]] ?? material;
      const [u, v, ancho, alto] = UV_TALLER[zona];
      const altoLocal = uv.getY(i);
      uv.setXY(i, u + ancho * uv.getX(i), v + alto * altoLocal);
      // Un poco de oclusión pintada en el canto inferior de las piezas y bajo los estantes.
      const azimut = .86 + .11 * normal.getY(i) - .06 * normal.getZ(i);
      const luz = zona === 'luz' ? 1 : (1 - .22 * (1 - altoLocal)) * azimut;
      rgb.setXYZ(i, luz, luz, luz);
    }
    geo.setAttribute('color', rgb);
    if (giro) geo.rotateY(giro);
    partes.push(geo.translate(x, y, z));
  }
  const caja = (w, h, d, x, y, z, material, caras, giro) =>
    poner(new THREE.BoxGeometry(w, h, d), x, y, z, material, caras, giro);
  const tarro = (x, y, z, tono, alto) => {
    const r = alto * .39;
    poner(new THREE.CylinderGeometry(r, r, alto, 12), x, y + alto / 2, z, tono);
    poner(new THREE.CylinderGeometry(r + .006, r + .006, .019, 12), x, y + alto, z, 'aluminio');
    // La etiqueta abraza cuatro caras del envase, del lado que da al cliente.
    const arco = Math.PI * 2 / 3;
    poner(new THREE.CylinderGeometry(r + .002, r + .002, alto * .78, 4, 1, true, arco, arco),
      x, y + alto * .51, z, tono === 'petroleo' ? 'base' : 'lata');
  };

  // Tres paredes y un dintel completan el local contiguo a la tienda. El
  // mostrador se apoya en la línea de colisión que ya tenía su fachada.
  caja(4.75, .07, 4, 149.875, .155, 114, 'concreto');
  caja(.25, 3.33, 4, 147.625, 1.855, 114, 'hueso', { px: 'muro' });
  caja(4.5, 2.63, .16, 150, 1.505, 115.92, 'hueso', { nz: 'muro' });
  caja(4.5, .7, 4, 150, 3.17, 114, 'hueso', { ny: 'concreto' });
  caja(4.72, .67, .112, 149.995, 3.135, 111.929, 'hierro', { nz: 'letrero' });
  caja(4.5, .18, .21, 150, 2.73, 112.136, 'rodillo');
  caja(4.5, .043, .237, 150, 2.625, 112.136, 'acero');
  for (const x of [147.807, 152.193]) {
    caja(.114, 2.42, .21, x, 1.4, 112.128, 'hierro');
    caja(.039, 2.41, .015, x, 1.4, 112.016, 'aluminio');
  }
  for (const z of [112.96, 114.68]) {
    caja(2.41, .1, .258, 150, 2.764, z, 'acero');
    for (const dz of [-.059, .059]) caja(2.29, .052, .08, 150, 2.688, z + dz, 'luz');
  }
  // Dos montantes a los lados de la antigua vitrina, ahora lateral entre locales.
  for (const z of [112.515, 115.485]) caja(.086, 1.985, .076, 152.208, 1.72, z, 'acero');
  for (const y of [.748, 2.692]) caja(.086, .055, 2.92, 152.208, y, 114, 'aluminio');
  // Alféizares, tapajuntas y tirador sobre las vitrinas del patio.
  for (const x of [154, 158]) {
    caja(2.99, .064, .154, x, .744, 111.921, 'acero');
    caja(2.98, .073, .104, x, 2.699, 111.944, 'hierro');
    for (const dx of [-1.461, 0, 1.461]) caja(.047, 1.902, .092, x + dx, 1.72, 111.939, 'aluminio');
  }
  caja(.75, .033, .037, 156, 1.161, 111.852, 'aluminio');
  for (const x of [155.665, 156.335]) caja(.042, .061, .08, x, 1.161, 111.903, 'hierro');

  // Herramientas colgadas al fondo, carrete de aire, compresor y mesa de latonería.
  caja(4.33, .91, .76, 150, .645, 115.419, 'petroleo');
  caja(4.39, .082, .85, 150, 1.14, 115.396, 'borde');
  caja(4.42, .035, .88, 150, 1.198, 115.396, 'acero');
  for (const x of [148.655, 150, 151.345]) caja(1.29, .842, .035, x, .651, 115.02, 'gavetas');
  caja(2.16, 1.27, .08, 150.444, 1.988, 115.79, 'hierro', { nz: 'tablero' });
  for (const y of [1.36, 2.61]) caja(2.18, .043, .103, 150.444, y, 115.77, 'aluminio');
  caja(.694, .34, .05, 148.483, 2.383, 115.807, 'hierro', { nz: 'placa' });
  caja(.07, .51, .13, 148.529, 1.849, 115.768, 'hierro');
  for (const r of [.221, .277, .333]) poner(new THREE.TorusGeometry(r, .03, 5, 17), 148.529, 1.825, 115.565, 'naranja');
  caja(.33, .06, .315, 148.529, 2.126, 115.674, 'acero');
  caja(.32, .122, .135, 148.529, 2.156, 115.505, 'amarillo');
  caja(.048, .47, .048, 148.859, 1.596, 115.553, 'naranja');
  caja(.065, .118, .065, 148.859, 1.36, 115.553, 'hierro');
  poner(new THREE.CylinderGeometry(.182, .182, .553, 12).rotateZ(Math.PI / 2), 151.724, 1.421, 115.413, 'esmalte');
  caja(.315, .112, .221, 151.724, 1.639, 115.413, 'hierro');
  for (const x of [151.53, 151.907]) caja(.066, .062, .25, x, 1.247, 115.413, 'caucho');
  for (let i = 0; i < 4; i++) tarro(149.28 + i * .252, 1.216, 115.336, ['petroleo', 'esmalte', 'azul', 'amarillo'][i], i % 2 ? .243 : .296);

  // Estantes de repuestos sobre el costado ciego. Las latas no ocupan el
  // espacio de trabajo del técnico ni tapan la vista desde la calle.
  for (const z of [113.51, 114.868]) caja(.078, 1.772, .074, 147.793, 1.7, z, 'hierro');
  for (const [i, y] of [1.283, 1.741, 2.202].entries()) {
    caja(.446, .045, 1.703, 147.973, y, 114.19, 'acero');
    caja(.034, .061, 1.711, 148.197, y, 114.19, 'amarillo');
    for (let j = 0; j < 5; j++) {
      const h = .231 + .059 * ((i + j) % 3);
      caja(.24, h, .279, 148.025, y + .023 + h / 2, 113.564 + .309 * j,
        ['esmalte', 'petroleo', 'borde', 'azul'][(j * 3 + i) % 4], { px: ['lija', 'base', 'lata'][(j + i) % 3] });
    }
  }

  // El paño central se deja libre para el saludo y para trabajar sobre la mesa.
  const { w, d, x, y, z } = MESON_TALLER;
  caja(w - .22, .84, d - .028, x, .61, z + .014, 'petroleo');
  caja(w - .19, .084, d - .012, x, y - .066, z + .006, 'borde');
  caja(w - .19, .024, d, x, y - .012, z, 'aluminio');
  caja(4.282, .135, .092, x, .241, 112.049, 'hierro');
  caja(3.047, .606, .035, 149.402, .68, 112.007, 'azul', { nz: 'pago' });
  caja(1.083, .464, .035, 151.546, .68, 112.007, 'marfil', { nz: 'aviso' });
  // Prensa de banco, mordazas y manivela.
  caja(.455, .064, .347, 151.644, 1.172, z, 'azul');
  caja(.29, .174, .253, 151.69, 1.287, z, 'azul');
  caja(.477, .085, .165, 151.583, 1.316, z, 'hierro');
  for (const a of [151.41, 151.678]) {
    caja(.09, .153, .247, a, 1.39, z, 'azul');
    caja(.107, .049, .266, a, 1.476, z, 'acero');
  }
  caja(.03, .265, .03, 151.352, 1.287, z, 'aluminio');
  for (const a of [1.172, 1.412]) caja(.047, .036, .047, 151.352, a, z, 'hierro');
  tarro(148.224, 1.14, z, 'esmalte', .329);
  tarro(148.529, 1.14, z + .04, 'petroleo', .257);
  caja(.334, .038, .285, 148.921, 1.159, z, 'borde', { py: 'libreta' }, -.213);
  caja(.024, .02, .209, 149.028, 1.187, z, 'azul', null, -.126);

  // El rótulo elevado se ve desde la Calle 9 y desde la Carrera 8. La parte
  // que vuela sobre la entrada está siempre por encima de la marquesina.
  for (const a of [-1.54, 1.54]) {
    caja(.083, .235, .114, 154 + a, 5.402, 92.802, 'hierro');
    caja(.114, .235, .083, 162.448, 5.402, 100 + a, 'hierro');
  }
  caja(5.33, .992, .21, 154, 5.991, 92.802, 'hierro', { nz: 'ingreso', pz: 'letrero' });
  caja(.21, .992, 5.33, 162.448, 5.991, 100, 'hierro', { px: 'ingreso', nx: 'letrero' });
  // Dos chevrones de pintura en el paso central, a ras de la placa.
  for (const a of [-1, 1]) for (const b of [90.465, 91.397]) {
    poner(new THREE.PlaneGeometry(1.084, .174).rotateX(-Math.PI / 2), 154 + a * .428, .134, b, 'amarillo', null, a * .62);
  }
  const geo = mergeGeometries(partes);
  for (const p of partes) p.dispose();
  return geo;
}

export function crearTallerEstacion() {
  return withVisualRandom(() => {
    const map = atlasTaller();
    const mat = encenderDeNoche(new THREE.MeshStandardMaterial({
      map, vertexColors: true, roughness: .78, metalness: .06,
      emissive: map ? '#ffeeda' : '#000000', emissiveMap: map
    }), .55, .112);
    mat.name = 'Taller: pintura y herramientas';
    const mesh = new THREE.Mesh(piezas(), mat);
    mesh.name = 'Taller de latonería';
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  });
}
