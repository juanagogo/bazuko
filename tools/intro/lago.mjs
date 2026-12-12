import { AdditiveBlending, MathUtils, Sprite, SpriteMaterial, Vector3 } from 'three';
import { skyFogUniforms } from '../../src/core/Scene.js';
import { LAKE_PARK } from '../../src/world/bogota/LakePark.js';
import { METRO_RUN } from '../../src/world/bogota/MetroOperation.js';
import { METRO_TRAIN_NAME } from '../../src/world/bogota/MetroTrain.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';
import { foliageWind } from '../../src/world/bogota/UrbanTrees.js';
import { radialSprite } from '../../src/world/bogota/textures.js';

function luzDelLago({ scene, sun, skyDome, ambient }) {
  const cielo = skyDome.material.uniforms;
  const direccion = new Vector3(1, .458, -.82).normalize();
  cielo.sunDirection.value.copy(direccion);
  cielo.sunDisc.value = 1;
  cielo.moonVisibility.value = 0;
  cielo.sunGlowColor.value.set('#ffab5d');
  cielo.sunGlowIntensity.value = 1.48;
  cielo.topColor.value.set('#1c4480');
  cielo.bottomColor.value.set('#b08286');
  cielo.cloudCover.value = .28;
  cielo.cloudLight.value.set('#ffd7a3');
  cielo.cloudShadow.value.set('#4b517a');
  cielo.cloudOffset.value.set(0, 0);
  scene.fog.near = 19;
  scene.fog.far = 184;
  scene.fog.color.set('#e9a96a');
  const rgb = ({ r, g, b }) => ({ r, g, b });
  Object.assign(skyFogUniforms.skyFogLow.value, rgb(scene.fog.color));
  Object.assign(skyFogUniforms.skyFogHigh.value, rgb(cielo.topColor.value));
  Object.assign(skyFogUniforms.skyFogLayer.value, { x: 1 / 14, y: .58, z: 5.3 / 420, w: .5 });
  ambient.intensity = 1.59;
  ambient.color.set('#a9bddd');
  scene.environmentIntensity = .62;
  scene.userData.toneMappingExposure = 1.08;
  sun.target.position.set(LAKE_PARK.lakeX, 5, LAKE_PARK.lakeZ);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 124);
  sun.color.set('#ffae66');
  sun.intensity = 4.4;
  Object.assign(sun.shadow.camera, { left: -74, right: 74, top: 38, bottom: -38, far: 260 });
  sun.shadow.camera.updateProjectionMatrix();
  setSunFieldLight(direccion);

  // El disco de la cúpula asoma entre la estación y el convoy. El mismo
  // tablero recorta el resplandor en la bruma conforme avanza la cámara.
  const halo = new Sprite(new SpriteMaterial({ map: radialSprite(256), color: '#ff994b',
    blending: AdditiveBlending, opacity: .32, toneMapped: false, fog: false, depthWrite: false }));
  halo.scale.set(113, 103, 1);
  scene.add(halo);
  return camara => halo.position.copy(camara.position).addScaledVector(direccion, 300);
}

function brisa(agua) {
  const posiciones = agua.userData.reeds.geometry.attributes.position;
  const base = posiciones.array.slice();
  const { lakeTime, lakeDeep } = agua.material.userData.uniforms;
  lakeDeep.value.set('#25454a');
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
  camara.fov = 50;
  camara.updateProjectionMatrix();
  const sol = luzDelLago(g.sceneMgr);
  const viento = brisa(distrito.lakeWater);
  distrito.buildingVisibility.update(0, g.player.position, camara);

  return (t, dt) => {
    const u = MathUtils.clamp(t / 3, 0, 1);
    const x = 26.45 + 9 * u, z = 269.45 - 5.4 * u, giro = -.48 - .12 * u;
    const y = .53 + .88 * u * u;
    camara.position.set(x, y, z);
    camara.lookAt(x + Math.cos(giro), y + .052 + .063 * u, z + Math.sin(giro));
    g.sceneMgr.skyDome.position.copy(camara.position);
    g.sceneMgr.update(dt);
    sol(camara);
    viento(t);

    // El tren rueda sobre el tablero sur, por encima del carril del articulado.
    tren.position.z = 279 - 14 * t - METRO_RUN.initialCenter;
    bus.position.z = 231 + 10.2 * t;
    bus.speed = 10.2;
    bus.update(0);
    bus.rig.roll(bus.speed * dt);
  };
}
