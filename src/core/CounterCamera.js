import { PerspectiveCamera, MathUtils } from 'three';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';

/**
 * Encuadra la cara y la entrega por encima de la vitrina. Descentrar el
 * frustum mantiene la mirada de frente aunque el listado ocupe media ventana.
 * La cámara de juego conserva órbita, efecto de zoom, altura y seguimiento.
 */
export class CounterCamera {
  constructor() {
    this.camera = withVisualRandom(() => new PerspectiveCamera(35, 1, .045, 55));
  }

  shot(position, aspect, occupied, kind = 'shop') {
    const camera = this.camera;
    const { x, y, z } = position;
    const shift = MathUtils.clamp(occupied, 0, .6);
    const space = aspect * (1 - shift);
    let aperture;
    if (kind === 'comedor') {
      // La olla es alta y el tazón pequeño. Mirar desde un poco más arriba
      // deja ver la sopa y el trayecto del cucharón, incluida la entrega.
      camera.position.set(x - .22, y + 1.88, z + 2.38);
      camera.lookAt(x - .10, y + 1.41, z + .16);
      aperture = Math.max(.337, .406 / space);
    } else {
      camera.position.set(x - .38, y + 1.64, z + 1.18);
      camera.lookAt(x - .13, y + 1.55, z - .56);
      aperture = Math.max(1.1, .9 / space) / 3.52;
    }
    camera.aspect = aspect;
    camera.fov = MathUtils.radToDeg(2 * Math.atan(aperture));
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = -shift;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
    return camera;
  }
}
