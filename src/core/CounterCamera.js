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

  shot(position, aspect, occupied) {
    const camera = this.camera;
    const { x, y, z } = position;
    camera.position.set(x - .38, y + 1.64, z + 1.18);
    camera.lookAt(x - .13, y + 1.55, z - .56);
    const shift = MathUtils.clamp(occupied, 0, .6);
    // En ventanas angostas se abre el ángulo para que quepan las dos manos.
    const height = Math.max(1.1, .9 / (aspect * (1 - shift)));
    camera.aspect = aspect;
    camera.fov = MathUtils.radToDeg(2 * Math.atan(height / 3.52));
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = -shift;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
    return camera;
  }
}
