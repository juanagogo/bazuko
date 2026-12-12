import {
  AdditiveBlending, CanvasTexture, CubeCamera, HalfFloatType, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  PlaneGeometry, Scene, ShaderMaterial, SpotLight, Sprite, SpriteMaterial, Vector3, WebGLCubeRenderTarget, WebGLRenderTarget
} from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { METRO } from '../../src/world/bogota/MetroBogota.js';
import { METRO_RUN } from '../../src/world/bogota/MetroOperation.js';
import { METRO_TRAIN_NAME } from '../../src/world/bogota/MetroTrain.js';
import { trainRect } from '../../src/world/bogota/MetroTrainTextures.js';
import { MeshKit, rgb } from '../../src/world/bogota/MeshKit.js';
import { dibujaPasajero } from '../../src/world/bogota/pasajerosArticulado.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';

function luzDeLaCaracas({ scene, ambient, skyDome, sun }) {
  const cielo = skyDome.material.uniforms;
  cielo.sunDirection.value.set(1, .091, -.01).normalize();
  cielo.moonVisibility.value = 0;
  cielo.sunGlowColor.value.set('#ffac6b');
  cielo.sunGlowIntensity.value = .92;
  cielo.topColor.value.set('#244e8c');
  cielo.bottomColor.value.set('#bc9690');
  cielo.cloudCover.value = .46;
  cielo.cloudLight.value.set('#ffd9ac');
  cielo.cloudShadow.value.set('#485277');
  cielo.cloudOffset.value.set(3.4, .52);
  scene.fog.near = 36;
  scene.fog.far = 207;
  scene.environmentIntensity = .92;
  scene.userData.toneMappingExposure = 1.04;
  ambient.color.set('#ced8ed');
  ambient.groundColor.set('#a78980');
  ambient.intensity = 1.68;
  const direccion = new Vector3(1, .39, -.36).normalize();
  sun.target.position.set(METRO.x, METRO.trackHeight, 49);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 90);
  sun.color.set('#ffbd81');
  sun.intensity = 4.72;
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

// Las ventanillas del modelo de calle están pintadas sobre una caja cerrada.
// Dibujamos el salón con la misma cámara y lo vemos solo por esos cristales,
// conservando el reflejo de las fachadas y el borde de goma de cada hueco.
function salon(g, tren, eje, altura, vidrio) {
  const lote = new MeshKit();
  const tubo = rgb('#ecb954'), pared = rgb('#686b73'), cielo = rgb('#aaabb1');
  const franja = rgb('#e4effa'), butaca = rgb('#345477');
  const piso = -1.04, barra = { x: .63, y: .92 };
  for (let i = 0; i < 3; i++) {
    const z = METRO_RUN.initialCenter + (i - 1) * 18.6;
    lote.matrix = new Matrix4().makeTranslation(eje, altura, z);
    lote.box(0, 1.14, 0, 3, .08, 18, cielo);
    lote.box(0, piso - .03, 0, 3, .06, 18, rgb('#414451'));
    lote.box(1.49, 0, 0, .05, 2.25, 18, pared);
    for (const lado of [-1, 1]) {
      lote.box(0, 0, 8.96 * lado, 3, 2.25, .06, pared);
      lote.box(lado * .68, 1.08, 0, .18, .06, 17.9, franja);
      lote.box(lado * .63, barra.y, 0, .044, .044, 17.9, tubo);
    }
    for (let j = 0; j < 8; j++) {
      const p = -7.48 + j * 2.11;
      lote.matrix.makeTranslation(eje, altura, z);
      lote.box(1.44, .41, p, .065, 1.03, 1.8, rgb('#93a5ab'));
      lote.box(1.22, -.32, p, .14, 1, 1.75, butaca);
      lote.box(.63, -.08, p, .04, 2.02, .04, tubo);
      lote.box(-1.29, -.08, p + .38, .04, 2.02, .04, tubo);
      lote.matrix.makeRotationY(-Math.PI / 2).setPosition(eje + 1.03, altura, z + p);
      dibujaPasajero(lote, 0, 0, { floor: piso, seed: 8 * i + j });
      if ((j + i) % 4 === 2) continue;
      lote.matrix.makeRotationY(Math.PI).setPosition(eje, altura, z + p + .71);
      dibujaPasajero(lote, .32, 0, { floor: piso, seed: i + 2 * j, rail: barra });
    }
  }
  const escena = new Scene();
  const interior = new Mesh(lote.geometry(), new MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  escena.add(interior);
  const vista = new WebGLRenderTarget(1536, 864, { samples: 2 });
  const [x0, y0, x1, y1] = trainRect('vidrio');
  const original = vidrio.onBeforeCompile;
  vidrio.onBeforeCompile = (shader, renderer) => {
    original.call(vidrio, shader, renderer);
    shader.uniforms.salon = { value: vista.texture };
    shader.vertexShader = 'varying vec4 posicionSalon;\n' + shader.vertexShader
      .replace('#include <project_vertex>', '#include <project_vertex>\nposicionSalon = gl_Position;');
    shader.fragmentShader = 'varying vec4 posicionSalon;\nuniform sampler2D salon;\n' + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vMapUv.x > ${x0} && vMapUv.x < ${x1} && vMapUv.y > ${y0} && vMapUv.y < ${y1}) {
          vec2 pixel = .5 + .5 * posicionSalon.xy / posicionSalon.w;
          float paso = .35 + .65 * smoothstep(.035, .48, abs(dot(normal, normalize(vViewPosition))));
          totalEmissiveRadiance += texture2D(salon, pixel).rgb * vec3(.57, .56, .54) * paso;
        }`);
  };
  vidrio.customProgramCacheKey = () => 'metro-salon';
  vidrio.needsUpdate = true;
  return camara => {
    const renderer = g.renderer.instance, previo = renderer.getRenderTarget();
    interior.position.z = tren.position.z;
    renderer.setRenderTarget(vista);
    try { renderer.render(escena, camara); }
    finally { renderer.setRenderTarget(previo); }
  };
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
  return cristales;
}

// La franja amarilla está a 4,13 m del eje y la baranda a 7,23 m.
// Quienes van hacia la salida caminan detrás de quienes esperan.
function anden(g, distrito) {
  const trayectorias = [
    [-4.87, 61.4, -.16, 0, 'hablar'], [-5.17, 62.75, 2.84, 0, 'brazos-cruzados'], [-6.2, 59.7, 0, 1.34],
    [-5.27, 68.2, 1.4, 0], [-6.35, 75.1, Math.PI, 1.18], [-4.77, 76.7, 2.01, 0]
  ];
  const gente = distrito.npcs.filter(n => n.fullChar && n.person && !n.style?.carry &&
    !n.person.real.accesorios.some(a => ['casco', 'baston-calle'].includes(a.id))).slice(0, trayectorias.length);
  const actualizar = (t, dt) => gente.forEach((n, i) => {
    const [x, z, giro, paso, stance] = trayectorias[i];
    n.position.set(METRO.x + x, METRO.trackHeight + .77, z + Math.cos(giro) * paso * t);
    n.root.position.copy(n.position);
    if (dt) n.character.update(dt, { speed: paso / n.character.group.scale.z, style: n.style, stance });
  });
  gente.forEach((n, i) => {
    n._show(n.fullChar);
    n.root.visible = n.root.matrixWorldAutoUpdate = true;
    n.root.rotation.y = trayectorias[i][2];
    n.character.snapPose();
  });
  for (let i = 0; i < 10; i++) actualizar(0, .07);
  const sombras = { camera: g.cameraRig.camera, quality: 'alta', npcs: gente, groundHeight: () => METRO.trackHeight + .77 };
  return (t, dt) => {
    actualizar(t, dt);
    g.contactShadows.update(sombras);
  };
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
    const haz = new SpotLight('#ffdda2', 22, 8, .42, .82);
    haz.position.copy(brillo.position);
    haz.position.z -= .2;
    haz.target.position.set(eje + .78 * lado, METRO.trackHeight + .31, METRO_RUN.initialCenter - 31.15);
    tren.add(haz, haz.target);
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
  const peatones = anden(g, distrito);
  const vidrio = reflejos(g, tren, eje, altura);
  const verSalon = salon(g, tren, eje, altura, vidrio);
  sombraDeLosVagones(tren, eje);
  encenderFaros(tren, eje, altura);

  return (t, dt) => {
    const u = MathUtils.clamp(t / 3.6, 0, 1);
    const arco = Math.sin(u * Math.PI * .5);
    const frente = 55 - METRO_RUN.topSpeed * t;
    tren.position.z = frente + 27.6 - METRO_RUN.initialCenter;
    const acercar = u + .06 * Math.sin(u * Math.PI);
    camara.position.set(eje - 13.4 + 10.3 * acercar, altura + 6.2 - 7.1 * arco, frente - 10.7 + 5.8 * u);
    camara.fov = 35.5 + 7.5 * u;
    camara.updateProjectionMatrix();
    camara.lookAt(eje, altura + .6 - .15 * u, frente + 8.8 - 6.5 * arco);
    camara.rotateZ(.037 * (1 - u) - .016 * Math.sin(u * Math.PI));
    camara.updateMatrixWorld();
    peatones(t, dt);
    distrito.signals.update(t);
    g.traffic.update(dt, { pedestrians: distrito.npcs, camera: camara, hour: g.clock.hour });
    g.sceneMgr.skyDome.position.copy(camara.position);
    g.sceneMgr.update(dt);
    verSalon(camara);
  };
}
