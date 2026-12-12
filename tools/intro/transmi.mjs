import { CubeCamera, HalfFloatType, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, WebGLCubeRenderTarget } from 'three';
import { streetWetness } from '../../src/character/streetMaterials.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';
import { foliageWind } from '../../src/world/bogota/UrbanTrees.js';
import { radialSprite } from '../../src/world/bogota/textures.js';
import { Car } from '../../src/entities/Car.js';
import { MeshKit, rgb } from '../../src/world/bogota/MeshKit.js';
import { dibujaPasajero } from '../../src/world/bogota/pasajerosArticulado.js';

const { smoothstep, lerp } = MathUtils;

function luz({ scene, sun, skyDome, ambient }) {
  const cielo = skyDome.material.uniforms;
  cielo.sunDirection.value.set(1, .115, -.03).normalize();
  cielo.moonVisibility.value = 0;
  cielo.sunGlowColor.value.set('#ffac6b');
  cielo.sunGlowIntensity.value = 1.1;
  cielo.topColor.value.set('#244e8c');
  cielo.bottomColor.value.set('#bc9690');
  cielo.cloudCover.value = .5;
  cielo.cloudLight.value.set('#ffd9ac');
  cielo.cloudShadow.value.set('#485277');
  cielo.cloudOffset.value.set(3.4, .52);
  scene.fog.near = 23;
  scene.fog.far = 171;
  ambient.intensity = 1.9;
  ambient.color.set('#c9d6ee');
  ambient.groundColor.set('#a78980');
  scene.environmentIntensity = .92;
  scene.userData.toneMappingExposure = 1.1;
  const direccion = new Vector3(-.49, .4, -1).normalize();
  sun.target.position.set(120, 9, 190);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 90);
  sun.color.set('#ffb576');
  sun.intensity = 4.65;
  setSunFieldLight(direccion);
}

// Una misma captura de Colpatria y la calle se refleja en las dos carrocerías
// al girar sobre el viaducto. Los buses aún están en los extremos de la ruta.
function panorama(g, bus) {
  const mapa = new WebGLCubeRenderTarget(256, { type: HalfFloatType });
  const sonda = new CubeCamera(.35, 190, mapa);
  const z = 185, x = bus.pathX(z, bus.laneX);
  sonda.position.set(x, bus.groundHeight(x, z) + 2.24, z);
  g.sceneMgr.skyDome.position.copy(sonda.position);
  sonda.update(g.renderer.instance, g.sceneMgr.scene);
  return mapa.texture;
}

function cabina(rig) {
  const lote = new MeshKit();
  // La curva se aprecia desde abajo. Se ve al conductor de frente con el
  // cinturón cruzado, el cuello de la camisa y la visera de la gorra.
  const marino = rgb('#1b2941'), cuello = rgb('#9bbfda');
  lote.ellipsoid([.78, 2.439, 9.64], [.102, .062, .11], marino, { rows: 4, cols: 10 });
  lote.ellipsoid([.78, 2.423, 9.736], [.092, .012, .095], rgb('#263854'), { rows: 3, cols: 10 });
  for (const s of [-1, 1]) {
    lote.box(.78 + .054 * s, 2.151, 9.714, .081, .032, .026, cuello, { rotation: [0, 0, .49 * s] });
  }
  lote.tube([[1.02, 2.21, 9.34], [.966, 2.166, 9.698], [.76, 1.95, 9.748], [.585, 1.67, 9.714]],
    .027, 4, rgb('#12171c'), { flat: true });
  lote.box(.903, 2.034, 9.723, .088, .046, .012, rgb('#bed3d9'));
  lote.box(.903, 2.047, 9.73, .086, .012, .005, rgb('#bf4c42'));
  // Hay espacio libre sobre el pasillo detrás de la mampara, entre el
  // primer paso de rueda y la barra que queda junto al conductor.
  for (const [z, x, seed] of [[8.34, -.046, 7], [7.52, .046, 8]]) {
    dibujaPasajero(lote, x, z, { seed, floor: .9, rail: { x: Math.sign(x) * .34, y: 2.78 } });
  }
  rig.flips[0].add(new Mesh(lote.geometry(), rig.interiorMaterial));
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
  barrio.setWetness(.65);
  streetWetness.value = .65;
  luz(g.sceneMgr);
  const reflejo = panorama(g, bus);
  for (const servicio of barrio.busServices) {
    await servicio.preloadModel();
    servicio.setNight(true);
    const { rig } = servicio;
    rig.reflectanceUniform.value = .17;
    rig.glassAlphaUniform.value = .79;
    rig.interiorMaterial.color.setRGB(1.54, 1.46, 1.45);
    rig.signMap.offset.y = 0;
    rig.signMaterial.color.setScalar(1.34);
    for (const material of rig.owned) {
      if (material !== rig.glassMaterial && material.name !== 'pintura') continue;
      material.envMap = reflejo;
      material.envMapIntensity = material === rig.glassMaterial ? 1.17 : .85;
      material.needsUpdate = true;
    }
    cabina(rig);
    apoyo(rig);
  }
  bus.position.z = 208;
  bus.speed = 10.2;
  sur.position.z = 134;
  sur.speed = 11;
  const taxi = new Car(g.sceneMgr.scene, new Vector3(126, 0, 196), 0, { traffic: true, kind: 'taxi', variant: 3 });
  taxi.setNight(true);
  const frente = new Vector3(), rumbo = new Vector3(), lado = new Vector3(), mirada = new Vector3();
  const sombras = {
    camera: camara, quality: 'alta', vehicles: [...g._contactVehicles, taxi], npcs: barrio.npcs,
    groundHeight: (x, z) => barrio.getGroundHeight(x, z)
  };

  return (t, dt) => {
    const u = t / 3.6;
    const ascenso = smoothstep(u, .355, 1.08);
    const curva = smoothstep(u, 0, .52);
    const cruce = smoothstep(u, .59, 1);
    // Al rodear el morro abrir distancia antes de pasar al lateral. Así
    // el espejo despeja la última letra del destino hasta iniciar la grúa.
    const abrir = curva * (1 - ascenso);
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
      .addScaledVector(rumbo, 5.16 + .2 * curva - 5.45 * ascenso + .93 * abrir)
      .addScaledVector(lado, 2.4 + 2.4 * curva + 9.7 * ascenso - .52 * abrir);
    camara.position.y = bus.position.y + .68 + .37 * curva + 10 * ascenso + 8.4 * cruce;
    mirada.copy(frente).addScaledVector(rumbo, -2.22 - 1.72 * curva - 4.06 * ascenso).addScaledVector(lado, 3.2 * cruce);
    mirada.y += .54 * (1 - curva) - 1.52 * cruce ** 3 - .4 * Math.sin(Math.PI * ascenso);
    camara.fov = lerp(39.5, 39, curva) + 6 * ascenso + 11 * cruce;
    camara.updateProjectionMatrix();
    camara.lookAt(mirada);
    camara.rotateZ(-.032 * Math.sin(2 * Math.PI * u));
    camara.updateMatrixWorld(true);
    g.sceneMgr.skyDome.position.copy(camara.position);
    g.sceneMgr.update(dt);
    foliageWind.value = t;
    barrio.signals.update(t);
    g.traffic.update(dt, { pedestrians: barrio.npcs, camera: camara, hour: g.clock.hour });
    g.contactShadows.update(sombras);
  };
}
