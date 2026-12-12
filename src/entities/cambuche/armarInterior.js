import { MathUtils, Matrix4, Vector3 } from 'three';
import { withVisualRandom } from '../../world/bogota/VisualRandom.js';

const { smoothstep } = MathUtils;
function banda(v, a, b, d) {
  return smoothstep(v, a - d, a) * (1 - smoothstep(v, b, b + d));
}

// El escaneo contiene tanto la estructura como una cobija abultada. Estirar
// la lona donde se apoya el colchón y tender la cama antes de poner la funda.
// Todo en metros del grupo. No tocar los extremos que definen el tamaño del GLB.
function acomodar(p) {
  const { x, y, z } = p;
  if (y > .8) {
    const techo = banda(x, -1.24, .72, .26) * banda(z, -.98, .15, .24);
    if (techo > 0 && y < 1.69) p.y += techo * smoothstep(y, .8, 1.22) * (1.69 - y) * .85;
    const dintel = banda(x, .29, .89, .19) * banda(z, .4, .69, .16);
    p.y += dintel * banda(y, 1.15, 1.52, .24) * .085;
  } else if (y > .1) {
    const cama = banda(x, -1.09, .45, .09) * banda(z, -1.025, .14, .09);
    // Las arrugas conservan su volumen relativo debajo del tendido.
    p.y -= cama * Math.max(0, y - .24) * .93;
  }

  // La repisa de la vela se apoya en la cara interna del frente izquierdo.
  if (z > .18 && z < .54) {
    const repisa = banda(x, -1.18, -.51, .13) * banda(y, .29, 1.21, .16);
    p.z += repisa * smoothstep(z, .18, .34) * (.54 - z) * .94;
  }
  // Arrimar el poste a la pared oriental, fuera del giro entre la
  // puerta y la cama. El cartón nuevo se apoya sobre el piso despejado.
  if (x > .85 && x < 1.1) {
    const puerta = banda(z, .02, .56, .14) * banda(y, .08, 1.46, .05);
    p.x += puerta * smoothstep(x, .85, .95) * (1.10 - x) * .85;
  }
  if (y > .05 && y < .29) {
    const paso = banda(x, .49, 1.06, .03) * banda(z, -.96, .54, .03);
    const umbral = banda(x, -.51, .06, .03) * banda(z, .18, .53, .03);
    p.y -= Math.max(paso, umbral) * (1 - smoothstep(y, .26, .29)) * Math.max(0, p.y - .052);
  }
}

/** Solo la instancia que se habita recibe el ajuste. Los demás usos del
 * recurso siguen compartiendo los buffers originales del cargador. */
export function armarInterior(grupo, modelo) {
  const copias = [], p = new Vector3(), matriz = new Matrix4(), inversa = new Matrix4();
  modelo.updateWorldMatrix(true, true);
  const local = grupo.matrixWorld.clone().invert();
  modelo.traverse(obj => {
    if (!obj.isMesh || !obj.geometry.attributes.position) return;
    matriz.multiplyMatrices(local, obj.matrixWorld);
    inversa.copy(matriz).invert();
    const g = withVisualRandom(() => obj.geometry.clone());
    const position = g.attributes.position;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(matriz);
      acomodar(p);
      p.applyMatrix4(inversa);
      position.setXYZ(i, p.x, p.y, p.z);
    }
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    obj.geometry = g;
    copias.push(g);
  });
  return () => {
    for (const g of copias) g.dispose();
    copias.length = 0;
  };
}
