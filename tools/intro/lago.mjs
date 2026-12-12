import {
  AdditiveBlending, Color, Float32BufferAttribute, MathUtils, Mesh, MeshStandardMaterial,
  SphereGeometry, Sprite, SpriteMaterial, Vector3, Vector4
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { skyFogUniforms } from '../../src/core/Scene.js';
import { LAKE_PARK } from '../../src/world/bogota/LakePark.js';
import { METRO_RUN } from '../../src/world/bogota/MetroOperation.js';
import { METRO_TRAIN_NAME } from '../../src/world/bogota/MetroTrain.js';
import { setSunFieldLight, sunFieldUniforms } from '../../src/world/bogota/SunField.js';
import { foliageWind } from '../../src/world/bogota/UrbanTrees.js';
import { radialSprite } from '../../src/world/bogota/textures.js';

function luzDelLago({ scene, sun, skyDome, ambient }) {
  const cielo = skyDome.material.uniforms;
  const direccion = new Vector3(1, .442, -.707).normalize();
  cielo.sunDirection.value.copy(direccion);
  cielo.sunDisc.value = 1;
  cielo.moonVisibility.value = 0;
  cielo.nightFactor.value = 0;
  cielo.sunGlowColor.value.set('#ffb46b');
  cielo.sunGlowIntensity.value = 1.13;
  cielo.topColor.value.set('#3562a1');
  cielo.bottomColor.value.set('#c4a49f');
  cielo.cloudCover.value = .405;
  cielo.cloudLight.value.set('#ffdbb3');
  cielo.cloudShadow.value.set('#515e7e');
  cielo.cloudOffset.value.set(3.53, .56);
  sunFieldUniforms.uSunCloudDrift.value.set(.275, .058);
  sunFieldUniforms.uSunCloudShade.value = .26;
  scene.fog.near = 19;
  scene.fog.far = 217;
  scene.fog.color.set('#d2a481');
  const rgb = ({ r, g, b }) => ({ r, g, b });
  Object.assign(skyFogUniforms.skyFogLow.value, rgb(scene.fog.color));
  Object.assign(skyFogUniforms.skyFogHigh.value, rgb(cielo.topColor.value));
  Object.assign(skyFogUniforms.skyFogLayer.value, { x: 1 / 16, y: .63, z: 5.3 / 420, w: .39 });
  ambient.intensity = 1.79;
  ambient.color.set('#b3c7e8');
  ambient.groundColor.set('#a29482');
  scene.environmentIntensity = .74;
  scene.userData.toneMappingExposure = 1.03;
  sun.target.position.set(LAKE_PARK.lakeX, 5, LAKE_PARK.lakeZ);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 124);
  sun.color.set('#ffbc7b');
  sun.intensity = 4.65;
  Object.assign(sun.shadow.camera, { left: -74, right: 74, top: 38, bottom: -38, far: 260 });
  sun.shadow.camera.updateProjectionMatrix();
  setSunFieldLight(direccion);

  // El disco de la cúpula asoma entre la estación y el convoy. El mismo
  // tablero recorta el resplandor en la bruma conforme avanza la cámara.
  const halo = new Sprite(new SpriteMaterial({ map: radialSprite(256), color: '#ff994b',
    blending: AdditiveBlending, opacity: .23, toneMapped: false, fog: false, depthWrite: false }));
  halo.scale.set(113, 103, 1);
  scene.add(halo);
  return camara => halo.position.copy(camara.position).addScaledVector(direccion, 300);
}

// Tingua de pico rojo. El cuerpo avanza a ras de la lámina y el cuello
// acompaña cada impulso. El pico apunta hacia -Z en coordenadas del ave.
function tingua() {
  const plumas = new MeshStandardMaterial({ vertexColors: true, roughness: .63 });
  const piezas = [];
  function forma(color, x, y, z, ancho, alto, largo, giro = 0, punta = 0) {
    const g = new SphereGeometry(1, 16, 12);
    const p = g.attributes.position, colores = new Float32Array(p.count * 3);
    const tono = new Color(color);
    for (let i = 0; i < p.count; i++) {
      const luz = .77 + .23 * p.getY(i);
      if (punta) {
        const factor = 1 - punta * p.getZ(i);
        p.setXYZ(i, p.getX(i) * factor, p.getY(i) * factor, p.getZ(i));
      }
      colores.set([tono.r * luz, tono.g * luz, tono.b * luz], i * 3);
    }
    if (punta) g.computeVertexNormals();
    g.setAttribute('color', new Float32BufferAttribute(colores, 3));
    piezas.push(g.scale(ancho, alto, largo).rotateX(giro).translate(x, y, z));
  }
  const unir = () => {
    const malla = new Mesh(mergeGeometries(piezas), plumas);
    for (const pieza of piezas) pieza.dispose();
    piezas.length = 0;
    return malla;
  };
  forma('#414957', 0, .04, 0, .081, .092, .161, .083, .21);
  forma('#303743', 0, .081, -.089, .061, .099, .065, .34);
  forma('#242732', 0, .088, .14, .046, .032, .077, -.65);
  for (const lado of [-1, 1]) {
    forma('#52433d', lado * .041, .078, .019, .047, .053, .126, -.11, .38);
    forma('#fff1cd', lado * .079, .061, .018, .008, .007, .079, -.19, .38);
    for (let j = 0; j < 4; j++) {
      forma('#735b4a', lado * (.085 - j * .002), .075 + j * .007, -.009, .002, .0016, .035, -.08 * j);
    }
    forma('#fff4da', lado * .031, .07, .15, .015, .018, .05, -.47);
  }
  const cuerpo = unir();
  forma('#28313f', 0, 0, 0, .05, .057, .059);
  forma('#ff3915', 0, -.006, -.06, .024, .019, .041, .1, -.38);
  forma('#ff3311', 0, .018, -.049, .021, .029, .013, -.35);
  forma('#ffcd40', 0, -.011, -.094, .011, .011, .021, 0, -.43);
  for (const lado of [-1, 1]) {
    forma('#cf6c3e', lado * .046, .008, -.015, .005, .008, .007);
    forma('#120f0b', lado * .049, .008, -.015, .004, .005, .005);
  }
  cuerpo.add(unir());
  return cuerpo;
}

// La estela modifica la pendiente que ya usa el lago para reflejar el
// viaducto y el cielo. El frente redondeado se abre en V por detrás del ave.
function estelas(material, rastros) {
  const aplicar = material.onBeforeCompile, clave = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    aplicar.call(material, shader, renderer);
    shader.uniforms.aves = { value: rastros };
    shader.fragmentShader = 'uniform vec4 aves[2];\n' + shader.fragmentShader.replace(
      '#include <normal_fragment_maps>', `
        for (int i = 0; i < 2; i++) {
          vec2 delta = lakeXZ - aves[i].xy;
          if (dot(delta, delta) > 3.24) continue;
          vec2 atras = aves[i].zw, lado = vec2(atras.y, -atras.x);
          vec2 p = vec2(dot(delta, lado), dot(delta, atras));
          float r = length(p);
          float fase = r - .92 * p.y - .17;
          float fuerza = (1. - smoothstep(.0, 1.8, r)) * (1. - smoothstep(.08, .29, abs(fase)));
          lakeSlope += .13 * fuerza * cos(49. * fase) * (delta / max(r,.03) - .92 * atras);
        }
        #include <normal_fragment_maps>`);
  };
  material.customProgramCacheKey = () => clave + '|tinguas';
  material.needsUpdate = true;
}

function nadar(scene, agua) {
  const primera = tingua(), aves = [primera, primera.clone()];
  aves[1].scale.setScalar(.88);
  scene.add(...aves);
  const rastros = [new Vector4(), new Vector4()];
  estelas(agua.material, rastros);
  // Compartir el espejo del puente y sus recortes, sin otra pasada del lago.
  const reflejos = aves.map(ave => ave.clone());
  const sincronizar = agua.material.userData.setBridgeReflection;
  agua.material.userData.setBridgeReflection = espejo => {
    if (espejo && !reflejos[0].parent) espejo.scene.add(...reflejos);
    sincronizar(espejo);
  };
  return t => {
    const reloj = agua.material.userData.uniforms.lakeTime.value;
    aves.forEach((ave, i) => {
      const fase = t * 8.4 + i * 2.2;
      const x = 36.42 + 2.65 * i + .11 * t;
      const z = 266.5 + 1.38 * i - (.62 + i * .06) * t + .012 * Math.cos(fase);
      // Las tres ondas largas de LakeWaterMaterial, en la parte profunda.
      const y = LAKE_PARK.surfaceY + .016 * Math.sin(.76 * x + .29 * z - 1.05 * reloj)
        + .01 * Math.sin(-.39 * x + .65 * z - .74 * reloj)
        + .008 * Math.sin(1.15 * x - .7 * z - 1.63 * reloj);
      const rumbo = -Math.atan2(.11, .62 + i * .06);
      ave.position.set(x, y, z);
      ave.rotation.set(.038 * Math.cos(fase), rumbo, .055 * Math.sin(.5 * fase), 'YXZ');
      const cabeza = ave.children[0];
      cabeza.position.set(0, .163 + .008 * Math.sin(fase), -.119 - .012 * Math.cos(fase));
      cabeza.rotation.y = .24 * Math.sin(2.9 * t + i * 3);
      rastros[i].set(x, z, Math.sin(rumbo), Math.cos(rumbo));
      reflejos[i].copy(ave, false);
      reflejos[i].children[0].copy(cabeza, false);
    });
  };
}

function brisa(agua) {
  const posiciones = agua.userData.reeds.geometry.attributes.position;
  const base = posiciones.array.slice();
  const { lakeTime, lakeDeep } = agua.material.userData.uniforms;
  lakeDeep.value.set('#173f43');
  return t => {
    foliageWind.value = lakeTime.value = 18 + t;
    for (let i = 0; i < base.length; i += 3) {
      const altura = Math.max(0, base[i + 1] - LAKE_PARK.surfaceY);
      const curva = altura ** 2 * .037 * Math.sin(2.7 * t - base[i] * .78 - base[i + 2] * .62);
      posiciones.array[i] = base[i] + curva;
      posiciones.array[i + 2] = base[i + 2] + curva * .42;
    }
    posiciones.needsUpdate = true;
  };
}

export async function montar(g) {
  const distrito = g.world.active, camara = g.cameraRig.camera;
  const bus = distrito.reverseBusService, tren = distrito.group.getObjectByName(METRO_TRAIN_NAME);
  await bus.preloadModel();
  bus.setNight(true);
  bus.rig.time = 0;
  bus.rig.signMap.offset.y = 0;
  distrito.busService.group.visible = false;
  // La cabina que mira al norte se enciende al invertir el recorrido.
  // El segundo par de rieles está 3,8 m hacia la orilla de la cámara.
  tren.userData.update(METRO_RUN.stationPause + 10);
  tren.position.x = -3.8;
  camara.userData.cameraMode = 'third-person';
  camara.near = .055;
  camara.far = 1200;
  camara.fov = 51;
  camara.updateProjectionMatrix();
  const sol = luzDelLago(g.sceneMgr);
  const viento = brisa(distrito.lakeWater);
  const tinguas = nadar(g.sceneMgr.scene, distrito.lakeWater);
  distrito.buildingVisibility.update(0, g.player.position, camara);

  return (t, dt) => {
    const r = MathUtils.clamp(t / 3, 0, 1);
    const u = r + .036 * Math.sin(Math.PI * r), arco = Math.sin(Math.PI * u);
    // Rasante sobre el junco, se levanta al cruzarse el tren y el articulado.
    const x = 26.45 + 9 * u, z = 269.45 - 5.4 * u - .19 * arco, giro = -.46 - .126 * u;
    const y = .38 + 1.04 * u * u + .05 * Math.sin(2 * Math.PI * u);
    camara.position.set(x, y, z);
    camara.lookAt(x + Math.cos(giro), y + .045 + .071 * u, z + Math.sin(giro));
    camara.rotateZ(.009 * arco);
    g.sceneMgr.skyDome.position.copy(camara.position);
    g.sceneMgr.update(dt);
    sol(camara);
    viento(t);
    tinguas(t);

    // El tren rueda sobre el tablero sur, por encima del carril del articulado.
    tren.position.z = 279 - 14 * t - METRO_RUN.initialCenter;
    bus.position.z = 231 + 10.2 * t;
    bus.speed = 10.2;
    bus.update(0);
    bus.rig.roll(bus.speed * dt);
  };
}
