import { FramebufferTexture, LinearFilter, Mesh, PerspectiveCamera, PlaneGeometry,
  ShaderMaterial, Vector3, Vector4 } from 'three';
import { MIRROR_FACE } from '../world/bogota/VehicleBody.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';

const REFRESH = { alta: 1 / 20, media: 1 / 15, baja: 1 / 10 };

function makeFace(holder, big, side) {
  const { sx, sy, sz } = big ? MIRROR_FACE.bus : MIRROR_FACE.car;
  const texture = new FramebufferTexture(big ? 96 : 160, big ? 192 : 96);
  texture.name = 'Reflejo de la vía';
  texture.magFilter = texture.minFilter = LinearFilter;
  // copyTexSubImage2D necesita el mismo formato RGBA8 que el lienzo. La
  // imagen ya pasó por el grado y la conversión de salida en la primera vista.
  const glass = new ShaderMaterial({
    name: 'Luna del retrovisor', toneMapped: false,
    uniforms: { view: { value: texture } },
    vertexShader: `
      varying vec2 vMirror;
      void main() {
        vMirror = vec2(1. - uv.x, uv.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 vMirror;
      uniform sampler2D view;
      void main() {
        vec3 reflected = texture2D(view, vMirror).rgb;
        gl_FragColor = vec4(reflected * vec3(.88, .93, .96) + vec3(.02, .025, .033), 1.);
      }`
  });
  const face = new Mesh(new PlaneGeometry(sz * 1.55, sy * 1.55), glass);
  face.rotation.y = -Math.PI / 2;
  face.position.x = .006 - sx / 2 - .0015;
  face.name = side < 0 ? 'Retrovisor izquierdo' : 'Retrovisor derecho';
  face.visible = false;
  holder.add(face);
  return { face, side, holder, texture, time: -Infinity };
}

/**
 * Durante la conducción se ve la misma calle y el mismo tráfico en las lunas.
 * Se aprovecha el dibujo de pantalla (mismos programas, sombras y grado de color)
 * limitando la pasada a un recuadro pequeño antes de limpiar el cuadro principal.
 * Como mucho se renueva una luna por cuadro, y solo cuando se ve.
 */
export class SideMirrors {
  constructor() {
    this.car = null;
    this.time = 0;
    this.frames = 0;
    this.eye = new Vector3();
    this.direction = new Vector3();
    this.screen = new Vector3();
    this.scissor = new Vector4();
    this.viewport = new Vector4();
  }

  update(dt, control, rig) {
    const car = control?.driving ? control.car : null;
    if (this.car && (this.car !== car || this.car._disposed || control.transition)) this.dispose();
    if (!car || car._disposed || control.transition || rig.mode !== 'driver' || rig._driver?.rear ||
        !car._mirrorMesh?.visible || !car.mirrors[0].visible || !car.mirrors[1].visible) {
      if (this.car) {
        for (const entry of this.entries) {
          entry.face.visible = false;
          entry.time = -Infinity;
        }
      }
      return null;
    }

    if (!this.car) withVisualRandom(() => {
      this.car = car;
      const big = car.vehicle.model === 'buseta';
      this.camera = new PerspectiveCamera(big ? 68 : 36, big ? .5 : 160 / 96, .12, 68);
      this.camera.userData.sideMirror = true;
      this.entries = car.mirrors.map((m, i) => makeFace(m, big, i ? 1 : -1));
    });
    if (dt > 0) this.time += dt;
    return this;
  }

  paint(renderer, culling, scene, main, quality) {
    if (!this.car || !renderer.isWebGLRenderer || renderer.getRenderTarget()) return;
    main.updateMatrixWorld();
    const period = REFRESH[quality] ?? REFRESH.media;
    let next = null;
    for (const entry of this.entries) {
      const { face, texture } = entry;
      this.screen.setFromMatrixPosition(face.matrixWorld).project(main);
      const { x, y, z } = this.screen;
      const visible = z > -1 && z < 1 && Math.abs(x) < 1.09 && Math.abs(y) < 1.12 &&
        renderer.domElement.width >= texture.image.width && renderer.domElement.height >= texture.image.height;
      entry.inView = visible;
      face.visible = visible && entry.time !== -Infinity;
      if (visible && this.time - entry.time + 1e-6 >= period && (!next || entry.time < next.time)) next = entry;
    }
    if (!next) return;

    const { face, side, texture } = next;
    const camera = this.camera;
    camera.position.setFromMatrixPosition(face.matrixWorld);
    this.direction.set(-1, -.105, side * (camera.aspect < 1 ? .15 : .24)).transformDirection(next.holder.matrixWorld);
    camera.lookAt(this.eye.copy(camera.position).add(this.direction));

    const shadow = renderer.shadowMap;
    const refresh = shadow.needsUpdate, auto = shadow.autoUpdate;
    const cropped = renderer.getScissorTest();
    renderer.getScissor(this.scissor);
    renderer.getViewport(this.viewport);
    const ratio = renderer.getPixelRatio();
    const w = texture.image.width / ratio, h = texture.image.height / ratio;
    // Las sombras y el cielo los comparte con el cuadro de la cabina. El lago
    // tampoco debe hacer otra pasada para un reflejo de tan pocos píxeles.
    try {
      shadow.autoUpdate = shadow.needsUpdate = false;
      for (const entry of this.entries) entry.face.visible = false;
      renderer.setViewport(0, 0, w, h);
      renderer.setScissor(0, 0, w, h);
      renderer.setScissorTest(true);
      culling.apply(camera);
      withVisualRandom(() => renderer.render(scene, camera));
      renderer.copyFramebufferToTexture(texture);
      next.time = this.time;
      this.frames++;
    } finally {
      culling.restore();
      for (const entry of this.entries) entry.face.visible = entry.inView && entry.time !== -Infinity;
      renderer.setViewport(this.viewport);
      renderer.setScissor(this.scissor);
      renderer.setScissorTest(cropped);
      shadow.needsUpdate = refresh;
      shadow.autoUpdate = auto;
    }
  }

  dispose() {
    if (!this.car) return;
    for (const { face, texture } of this.entries) {
      face.removeFromParent();
      face.geometry.dispose();
      face.material.dispose();
      texture.dispose();
    }
    this.entries = this.camera = this.car = null;
  }
}
