import {
  AdditiveBlending, CanvasTexture, CubeCamera, HalfFloatType, MathUtils, Mesh, PlaneGeometry,
  ShaderMaterial, Sprite, SpriteMaterial, Vector3, WebGLCubeRenderTarget
} from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { METRO } from '../../src/world/bogota/MetroBogota.js';
import { METRO_RUN } from '../../src/world/bogota/MetroOperation.js';
import { METRO_TRAIN_NAME } from '../../src/world/bogota/MetroTrain.js';
import { trainRect } from '../../src/world/bogota/MetroTrainTextures.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';

function luzDeLaCaracas({ scene, ambient, skyDome, sun }) {
  const cielo = skyDome.material.uniforms;
  cielo.sunDirection.value.set(1, .091, -.01).normalize();
  cielo.moonVisibility.value = 0;
  cielo.sunGlowColor.value.set('#ff9e5d');
  cielo.sunGlowIntensity.value = .92;
  cielo.topColor.value.set('#1c4480');
  cielo.bottomColor.value.set('#b08286');
  cielo.cloudCover.value = .43;
  cielo.cloudLight.value.set('#ffd7a3');
  cielo.cloudShadow.value.set('#4b517a');
  cielo.cloudOffset.value.set(0, 0);
  scene.environmentIntensity = .92;
  scene.userData.toneMappingExposure = 1.04;
  ambient.color.set('#ced8ed');
  ambient.groundColor.set('#a78980');
  ambient.intensity = 1.68;
  const direccion = new Vector3(1, .39, -.36).normalize();
  sun.target.position.set(METRO.x, METRO.trackHeight, 49);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 90);
  sun.color.set('#ffb576');
  sun.intensity = 4.2;
  setSunFieldLight(direccion);
}

// De cerca se notan el margen vacío de los rótulos y el degradado rojo que
// vuelve a empezar en cada franja del morro. Leer la misma pintura de corrido.
function ajustarPintura({ attributes: { position, uv } }, altura) {
  const rojo = trainRect('rojo');
  const letreros = ['metro', 'pruebas', 'insignia'].map(trainRect);
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const contiene = ([x0, y0, x1, y1]) => u >= x0 && u <= x1 && v >= y0 && v <= y1;
    if (contiene(rojo)) {
      const y = MathUtils.clamp((position.getY(i) - altura + 1.44) / 3.21, 0, 1);
      uv.setY(i, MathUtils.lerp(rojo[1], rojo[3], y));
    } else {
      const indice = letreros.findIndex(contiene);
      if (indice < 0) continue;
      const [, y0, , y1] = letreros[indice];
      uv.setY(i, MathUtils.lerp((y0 + y1) * .5, v, indice === 1 ? .27 : .6));
    }
  }
}

// La cabina norte se dirige al Portal del Centro. Conservar la caja del
// indicador y su luz ámbar tanto en la pintura como en la capa emisiva.
function destino({ map, emissiveMap }) {
  const [u0, v0, u1, v1] = trainRect('pruebas');
  for (const mapa of [map, emissiveMap]) {
    const { width, height } = mapa.image;
    const ctx = mapa.image.getContext('2d');
    const ancho = (u1 - u0) * width, alto = (v1 - v0) * height;
    ctx.save();
    ctx.translate((u0 + u1) * width / 2, (1 - (v0 + v1) / 2) * height);
    ctx.fillStyle = mapa === map ? '#20262a' : '#000';
    ctx.fillRect(-ancho / 2, -alto / 2, ancho, alto);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 26px monospace';
    ctx.fillStyle = '#ffbc4b';
    ctx.fillText('PORTAL', 0, 0, ancho - 5);
    ctx.restore();
    mapa.needsUpdate = true;
  }
}

function reflejos(g, tren, eje, altura) {
  // Una sola captura desde la vía. El reflejo se mueve al girar la cámara
  // alrededor del parabrisas, sin volver a dibujar seis vistas por cuadro.
  const entorno = new WebGLCubeRenderTarget(256, { type: HalfFloatType });
  const sonda = new CubeCamera(.4, 180, entorno);
  sonda.position.set(eje, altura + .3, 39);
  g.sceneMgr.skyDome.position.copy(sonda.position);
  tren.visible = false;
  try { sonda.update(g.renderer.instance, g.sceneMgr.scene); }
  finally { tren.visible = true; }

  let cristales;
  tren.traverse(malla => {
    if (!malla.isMesh) return;
    const material = malla.material;
    // Al mirar la cabina de tres cuartos la punta plana de cada lente
    // quedaría dentro del borde curvo del morro.
    if (material.name === 'Faros cabina norte') malla.geometry.translate(0, 0, -.045);
    malla.castShadow = true;
    if (material.name !== 'Vidrios del Metro' && material.name !== 'Rojo del Metro') return;
    const vidrio = material.name === 'Vidrios del Metro';
    if (vidrio) cristales = material;
    const original = malla.geometry;
    malla.geometry = toCreasedNormals(original, .63);
    if (original !== malla.geometry) original.dispose();
    ajustarPintura(malla.geometry, altura);
    material.envMap = entorno.texture;
    material.envMapIntensity = vidrio ? 1.65 : 1;
    material.roughness = vidrio ? .09 : .27;
    material.metalness = vidrio ? .39 : .18;
    material.needsUpdate = true;
  });
  destino(cristales);
  const via = new Set(['Balasto', 'RielAcero', 'ConcretoMetro', 'Acero pintado del Metro']);
  g.world.active.group.traverse(malla => {
    if (via.has(malla.material?.name)) malla.receiveShadow = true;
    if (malla.material?.name === 'RielAcero') {
      malla.material.envMap = entorno.texture;
      malla.material.roughness = .15;
      malla.material.needsUpdate = true;
    }
  });
}

// Contacto difuso entre el bajo de los coches y la vía. La plataforma del
// juego está a 31 cm por debajo de la cabeza de los rieles.
function sombraDeLosVagones(tren, eje) {
  const sombra = new Mesh(new PlaneGeometry(5.4, 60), new ShaderMaterial({
    vertexShader: `
      varying vec2 metros;
      void main() {
        metros = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec2 metros;
      void main() {
        vec2 esquina = max(abs(metros) - vec2(.8, 27.45), 0.);
        float penumbra = 1. - smoothstep(.12, 1.78, length(esquina));
        gl_FragColor = vec4(.028, .024, .041, .78 * penumbra);
      }
    `,
    transparent: true, depthWrite: false, toneMapped: false
  }));
  sombra.rotation.x = -Math.PI / 2;
  sombra.position.set(eje, METRO.trackHeight + .315, METRO_RUN.initialCenter + .8);
  tren.add(sombra);
}

function encenderFaros(tren, eje, altura) {
  const lienzo = new OffscreenCanvas(128, 128);
  const ctx = lienzo.getContext('2d');
  const gradiente = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradiente.addColorStop(0, '#fff');
  gradiente.addColorStop(.16, '#fff9');
  gradiente.addColorStop(.44, '#fff2');
  gradiente.addColorStop(1, '#fff0');
  ctx.fillStyle = gradiente;
  ctx.fillRect(0, 0, 128, 128);
  const luz = new SpriteMaterial({
    map: new CanvasTexture(lienzo), color: '#ffd296', depthWrite: false, blending: AdditiveBlending,
    fog: false, toneMapped: false, opacity: .85, depthTest: false
  });
  for (const lado of [-1, 1]) {
    const brillo = new Sprite(luz);
    brillo.position.set(eje + 1.11 * lado, altura - .36, METRO_RUN.initialCenter - 27.48);
    brillo.scale.set(1.36, 1.05, 1);
    tren.add(brillo);
  }
}

// Del andén de la Calle 72 hacia el Portal. La cámara se recoge sobre la
// otra vía al bajar y alcanza la cabina a la entrada de la cercha de acero.
export async function montar(g) {
  const camara = g.cameraRig.camera;
  const distrito = g.world.active;
  const tren = distrito.group.getObjectByName(METRO_TRAIN_NAME);
  camara.userData.cameraMode = 'third-person';
  camara.near = .14;
  distrito.buildingVisibility.update(0, g.player.position, camara);
  luzDeLaCaracas(g.sceneMgr);
  // El tren al arrancar el juego llega desde el norte. Avanzar hasta
  // el recorrido de vuelta enciende los faros de la cabina correcta.
  tren.userData.update(METRO_RUN.stationPause + 10);
  const eje = METRO.x + 1.9, altura = METRO.trackHeight + 2;
  reflejos(g, tren, eje, altura);
  sombraDeLosVagones(tren, eje);
  encenderFaros(tren, eje, altura);

  return (t, dt) => {
    const u = MathUtils.clamp(t / 3.6, 0, 1);
    const arco = Math.sin(u * Math.PI * .5);
    const frente = 55 - METRO_RUN.topSpeed * t;
    tren.position.z = frente + 27.6 - METRO_RUN.initialCenter;
    camara.position.set(eje - 12.8 + 9.7 * u, altura + 3.2 - 4.1 * arco, frente - 11.8 + 6.9 * u);
    camara.fov = 35 + 8 * u;
    camara.updateProjectionMatrix();
    camara.lookAt(eje, altura + .7 - .25 * u, frente + 8.6 - 6.3 * arco);
    camara.rotateZ(.025 * (1 - u));
    g.sceneMgr.skyDome.position.copy(camara.position);
    g.sceneMgr.update(dt);
  };
}
