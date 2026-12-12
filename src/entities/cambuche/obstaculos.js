import { Box3, Vector3 } from 'three';
import { OrientedBox } from '../../utils/OrientedBox.js';
import { techoArmado } from './piezas.js';
import { RINCON } from '../../data/cambuche.js';

// Los tramos siguen el eje de cada pared en XZ. Para un poste los dos
// extremos coinciden y el contacto de los pies es cilíndrico.
function tramos(marco, entradas) {
  marco.updateWorldMatrix(true, false);
  const matriz = marco.matrixWorld, escala = new Vector3().setFromMatrixScale(matriz);
  const giro = Math.atan2(-matriz.elements[2], matriz.elements[0]);
  return (x0, z0, x1, z1, grosor, alto) => {
    const dx = x1 - x0, dz = z1 - z0, largo = Math.hypot(dx, dz);
    const obb = new OrientedBox();
    obb.center.set((x0 + x1) / 2, alto / 2, (z0 + z1) / 2).applyMatrix4(matriz);
    obb.halfSize.set((largo || grosor) / 2, alto / 2, grosor / 2).multiply(escala);
    obb.setYaw(giro - Math.atan2(dz, dx));
    const entrada = { box: obb.getBounds(new Box3()), obb, mesh: marco, layered: true, cambuche: true };
    if (!largo) entrada.contactRadius = obb.halfSize.x;
    entradas.push(entrada);
  };
}

function maqueta({ paredes, techo, vela }, entradas) {
  // En las piezas armadas la escala ya viene del padre de cada malla.
  if (paredes.visible) {
    const pared = tramos(paredes, entradas);
    pared(-1.64, -1.2, 1.64, -1.2, .1, 1.55);
    pared(-1.6, -1.2, -1.6, .81, .1, 1.33);
    pared(1.6, -1.2, 1.6, .81, .1, 1.47);
    pared(-1.6, .78, .08, .78, .08, 1.16);
  } else if (techo.visible) {
    // Sin tablas se puede entrar por los cuatro lados, entre los apoyos.
    const poste = tramos(techo, entradas);
    for (const x of [-1.6, 1.6]) for (const z of [-1.2, .78]) {
      poste(x, z, x, z, .1, techoArmado(x, z) + .1);
    }
  }
  if (vela.visible) tramos(vela, entradas)(-.18, 0, .18, 0, .22, .34);
}

function terminado(cambuche, entradas) {
  // Perfil a la altura del cuerpo en el modelo importado, en metros del
  // grupo. La cortina y los pliegues de las jambas ceden al pasar.
  const pared = tramos(cambuche.group, entradas);
  // La cara de fuera sigue la lona y la interior los cartones del forro.
  pared(-1.47, -1.15, 1.48, -1.15, .22, 1.38);
  pared(-1.415, -1.2, -1.415, .51, .31, 1.23);
  pared(-1.55, .48, .01, .675, .2, 1.29);
  pared(1.33, -1.19, 1.21, .38, .24, 1.76);
  pared(1.21, .33, 1.4, .74, .2, 1.68);
  // Bultos exteriores bajo el alero. Dentro se deja libre la cama.
  pared(-1.55, .81, -.93, .81, .34, .8);
  if (cambuche.encima?.visible) {
    // Repisa delante de la cama. El cajón y su estampa se apoyan encima.
    pared(-1.15, .325, -.5, .325, .31, cambuche.pieces.vela.visible ? .61 : .34);
    const poste = tramos(cambuche.encima, entradas);
    poste(-1.76, 1.61, -1.76, 1.61, .09, 1.6);
    poste(-.27, 1.62, -.27, 1.62, .09, 1.6);
  }
}

const sinObstaculos = () => {};

/** Registra solo las piezas firmes visibles. Retirar antes de cambiar la
 * etapa o volver a plantar el cambuche sobre el terreno. */
export function enlazarObstaculos(cambuche, colisiones) {
  if (!Array.isArray(colisiones?.colliders)) return sinObstaculos;
  const entradas = [];
  if (cambuche.model?.visible) terminado(cambuche, entradas);
  else maqueta(cambuche.pieces, entradas);
  if (cambuche.pieces.fogon.visible) {
    const olla = tramos(cambuche.pieces.fogon, entradas);
    olla(0, 0, 0, 0, .26, .376);
  }
  if (cambuche.patio?.rincon?.visible) {
    const patio = tramos(cambuche.patio.rincon, entradas);
    const { guacal, balde } = RINCON;
    const dx = .225 * Math.cos(guacal.giro), dz = -.225 * Math.sin(guacal.giro);
    patio(guacal.x - dx, guacal.z - dz, guacal.x + dx, guacal.z + dz, .35, .31);
    patio(balde.x, balde.z, balde.x, balde.z, .29, .26);
  }
  if (cambuche.patio?.tendedero?.visible) {
    const poste = tramos(cambuche.patio.tendedero, entradas);
    poste(.47, -2.24, .47, -2.24, .09, 1.72);
    poste(2.03, -1.41, 2.03, -1.41, .09, 1.7);
  }
  if (!entradas.length) return sinObstaculos;
  colisiones.colliders.push(...entradas);
  colisiones.invalidateStaticIndex?.();
  return () => {
    if (!entradas.length) return;
    for (let n = entradas.length - 1; n >= 0; n--) {
      const i = colisiones.colliders.lastIndexOf(entradas[n]);
      if (i !== -1) colisiones.colliders.splice(i, 1);
    }
    entradas.length = 0;
    colisiones.invalidateStaticIndex?.();
  };
}
