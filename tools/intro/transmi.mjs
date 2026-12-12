import { MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { streetWetness } from '../../src/character/streetMaterials.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';
import { foliageWind } from '../../src/world/bogota/UrbanTrees.js';
import { radialSprite } from '../../src/world/bogota/textures.js';
import { Car } from '../../src/entities/Car.js';

const { smoothstep, lerp } = MathUtils;

function luz({ scene, sun, skyDome, ambient }) {
  const cielo = skyDome.material.uniforms;
  cielo.sunDirection.value.set(1, .18, -.037).normalize();
  cielo.sunGlowColor.value.set('#ff9e5d');
  cielo.sunGlowIntensity.value = 1.1;
  cielo.topColor.value.set('#1c4480');
  cielo.bottomColor.value.set('#b08286');
  cielo.cloudCover.value = .43;
  cielo.cloudLight.value.set('#ffd7a3');
  cielo.cloudShadow.value.set('#4b517a');
  cielo.cloudOffset.value.set(0, 0);
  scene.fog.near = 23;
  scene.fog.far = 171;
  ambient.intensity = 1.9;
  ambient.color.set('#c9d6ee');
  ambient.groundColor.set('#a78980');
  scene.environmentIntensity = .92;
  scene.userData.toneMappingExposure = 1.1;
  const direccion = new Vector3(-.44, .47, -1).normalize();
  sun.target.position.set(120, 9, 190);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 90);
  sun.color.set('#ffb576');
  sun.intensity = 4.4;
  setSunFieldLight(direccion);
}

// La sombra de cada tramo sigue su propio giro en el tablero plano.
// Va en el soporte de la rueda para no girar con la llanta.
function apoyo(rig) {
  const geometria = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const sombra = new MeshBasicMaterial({
    map: radialSprite(96), color: '#030611', opacity: .9,
    transparent: true, depthWrite: false
  });
  function contacto(grupo, x, z, ancho, largo) {
    const mancha = new Mesh(geometria, sombra);
    mancha.position.set(x, .026, z);
    mancha.scale.set(ancho, 1, largo);
    grupo.add(mancha);
  }
  rig.sectionRoots.forEach((tramo, i) => {
    for (const extremo of [-1, 1]) contacto(tramo, 0, extremo * rig.halfLength[i] * .51, 4.6, rig.halfLength[i] * 1.8);
  });
  for (const rueda of rig.wheels) contacto(rueda.parent, rueda.position.x, rueda.position.z, 1.28, 1.93);
}

export async function montar(g) {
  const barrio = g.world.active;
  const camara = g.cameraRig.camera;
  const [bus, sur] = barrio.busServices;
  camara.userData.cameraMode = 'third-person';
  barrio.buildingVisibility.update(0, g.player.position, camara);
  for (const servicio of barrio.busServices) {
    await servicio.preloadModel();
    servicio.setNight(true);
    servicio.rig.reflectanceUniform.value = .14;
    servicio.rig.glassAlphaUniform.value = .87;
    servicio.rig.signMap.offset.y = 0;
    apoyo(servicio.rig);
  }
  bus.position.z = 208;
  bus.speed = 10.2;
  sur.position.z = 134;
  sur.speed = 11;
  const taxi = new Car(g.sceneMgr.scene, new Vector3(126, 0, 196), 0, { traffic: true, kind: 'taxi', variant: 3 });
  taxi.setNight(true);
  barrio.setWetness(.65);
  streetWetness.value = .65;
  luz(g.sceneMgr);
  const frente = new Vector3(), rumbo = new Vector3(), lado = new Vector3(), mirada = new Vector3();
  const sombras = {
    camera: camara, quality: 'alta', vehicles: [...g._contactVehicles, taxi], npcs: barrio.npcs,
    groundHeight: (x, z) => barrio.getGroundHeight(x, z)
  };

  return (t, dt) => {
    const u = t / 3.6;
    const ascenso = smoothstep(u, .38, 1.08);
    const curva = smoothstep(u, 0, .5);
    const cruce = smoothstep(u, .59, 1);
    taxi.position.x = 126 + 8.6 * t;
    taxi.animateDrive(8.6 * dt, false, { dt, speed: 8.6 });

    // El recorrido se mide en metros sobre la curva. Con el reloj del
    // tráfico detenido, update(0) ajusta las dos secciones y el fuelle.
    for (const servicio of barrio.busServices) {
      const viaje = servicio.speed * dt;
      servicio.position.z += servicio.heading.z * viaje;
      servicio.update(0);
      servicio.rig.roll(viaje);
      servicio.group.updateMatrixWorld(true);
    }

    // El primer frontal coincide con el corte del Metro. Seguimos la cabina
    // por el carril libre y pasamos por encima del bus que vuelve al lago.
    const tramo = bus.rig.sectionRoots[0];
    tramo.getWorldDirection(rumbo).negate();
    lado.set(rumbo.z, 0, -rumbo.x);
    frente.set(0, 1.65, -bus.rig.halfLength[0]).applyMatrix4(tramo.matrixWorld);
    camara.position.copy(frente)
      .addScaledVector(rumbo, 5.8 - .3 * curva - 5.5 * ascenso)
      .addScaledVector(lado, 2.9 + 1.6 * curva + 10 * ascenso);
    camara.position.y = bus.position.y + .75 + .25 * curva + 10 * ascenso + 8.4 * cruce;
    mirada.copy(frente).addScaledVector(rumbo, -2.3 - 1.7 * curva - 4 * ascenso).addScaledVector(lado, 3.2 * cruce);
    mirada.y += .55 * (1 - curva) - 1.52 * cruce ** 3;
    camara.fov = lerp(36.6, 39, curva) + 6 * ascenso + 11 * cruce;
    camara.updateProjectionMatrix();
    camara.lookAt(mirada);
    camara.updateMatrixWorld(true);
    g.sceneMgr.skyDome.position.copy(camara.position);
    g.sceneMgr.update(dt);
    foliageWind.value = t;
    barrio.signals.update(t);
    g.traffic.update(dt, { pedestrians: barrio.npcs, camera: camara, hour: g.clock.hour });
    g.contactShadows.update(sombras);
  };
}
