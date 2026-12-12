import { BufferAttribute, BufferGeometry, MathUtils, Points, PointsMaterial, Vector3 } from 'three';
import { Car } from '../../src/entities/Car.js';
import { streetWetness } from '../../src/character/streetMaterials.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';
import { radialSprite, rng } from '../../src/world/bogota/textures.js';

const VELOCIDAD = 9.85;

// La primera rueda salpica y, cuatro metros después, la trasera vuelve
// a pasar sobre el mismo charco. Cada gota cae por gravedad.
function salpicadura(buseta, neblina) {
  const azar = rng(neblina ? 920 : 921);
  const gotas = [];
  for (const rueda of buseta.vehicle.wheels) {
    const { x, z } = rueda.parent.position;
    if (z < 0) continue;
    for (let i = 0; i < (neblina ? 50 : 450); i++) {
      const vy = .7 + 1.8 * azar();
      gotas.push({ x, z, vy, vx: VELOCIDAD - azar() * 4, vz: .4 + 2 * azar(),
        fase: azar(), ancho: azar() * .18, brillo: .4 + .6 * azar() });
    }
  }
  const nube = new BufferGeometry();
  const puntos = new BufferAttribute(new Float32Array(3 * gotas.length), 3);
  const tonos = new BufferAttribute(new Float32Array(4 * gotas.length), 4);
  nube.setAttribute('position', puntos);
  nube.setAttribute('color', tonos);
  const material = new PointsMaterial({
    size: neblina ? 1.04 : .048, map: radialSprite(48), vertexColors: true,
    transparent: true, depthWrite: false, opacity: neblina ? .09 : .9
  });
  const estela = new Points(nube, material);
  estela.frustumCulled = false;
  buseta.group.add(estela);

  return t => {
    gotas.forEach(({ x, z, vx, vy, vz, fase, ancho, brillo }, i) => {
      const vida = 2 * vy / 9.81;
      const u = (t / vida + fase) % 1;
      const edad = u * vida;
      const origen = buseta.position.x - x + VELOCIDAD * edad;
      const agua = .12 + .88 * Math.exp(-((origen - 286) ** 2) / 2.2);
      const alto = edad * (vy - 4.905 * edad);
      puntos.setXYZ(i, x - .1 - vx * edad, .025 + alto, z + ancho + vz * edad);
      tonos.setXYZW(i, 1, .82, .60, agua * brillo * 4 * u * (1 - u));
    });
    puntos.needsUpdate = tonos.needsUpdate = true;
  };
}

function contraluz({ scene, sun, skyDome, ambient }) {
  const cielo = skyDome.material.uniforms;
  cielo.sunDirection.value.set(1, .22, -.037).normalize();
  cielo.sunGlowColor.value.set('#ff9e5d');
  cielo.sunGlowIntensity.value = 1.1;
  cielo.topColor.value.set('#1c4480');
  cielo.bottomColor.value.set('#b08286');
  cielo.cloudCover.value = .43;
  cielo.cloudLight.value.set('#ffd7a3');
  cielo.cloudShadow.value.set('#4b517a');
  cielo.cloudOffset.value.set(0, 0);
  scene.fog.near = 18;
  scene.fog.far = 95;
  ambient.intensity = 1.75;
  ambient.color.set('#b3ccff');
  scene.environmentIntensity = .7;
  scene.userData.toneMappingExposure = 1.1;
  const direccion = new Vector3(1, .32, -.19).normalize();
  sun.target.position.set(295, 0, 77);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 90);
  sun.color.set('#ffab6d');
  sun.intensity = 6.2;
  setSunFieldLight(direccion);
}

// Calle 9, sobre los adoquines al sur de la plaza de La Candelaria.
export async function montar(g) {
  const barrio = g.world.active;
  const { scene } = g.sceneMgr;
  const camara = g.cameraRig.camera;
  for (const { car } of g.traffic.vehicles) car.setDrawn(false);
  const buseta = new Car(scene, new Vector3(301, 0, 77), Math.PI, { traffic: true, kind: 'buseta', variant: 6 });
  const taxi = new Car(scene, new Vector3(292, 0, 81), 0, { traffic: true, kind: 'taxi', variant: 3 });
  buseta.setNight(true);
  taxi.setNight(true);
  barrio.setWetness(.84);
  streetWetness.value = .84;
  contraluz(g.sceneMgr);
  const estela = salpicadura(buseta, true);
  const gotas = salpicadura(buseta, false);
  const sombras = {
    camera: camara, quality: 'alta', vehicles: [buseta, taxi], npcs: barrio.npcs,
    groundHeight: (x, z) => barrio.getGroundHeight(x, z)
  };

  return (t, dt) => {
    const u = t / 2.4;
    buseta.position.x = 301 - VELOCIDAD * t;
    buseta.animateDrive(VELOCIDAD * dt, false, { dt, speed: VELOCIDAD });
    estela(t);
    gotas(t);
    taxi.position.x = 292 + 7 * t;
    taxi.animateDrive(7 * dt, false, { dt, speed: 7 });

    // El travelling pierde velocidad y gira hacia el puesto de tinto
    // mientras la buseta pasa entre la cámara y las casas.
    const x = 288 - 5 * t + t * t;
    const z = 73.72 - 2 * u;
    const giro = .36 + .25 * u + 1.15 * u ** 2 + .29 * MathUtils.smoothstep(u, .55, .95);
    camara.position.set(x, .65 - .17 * u, z);
    camara.fov = 34 + 20 * u + 7 * Math.sin(u * Math.PI) ** 3;
    camara.updateProjectionMatrix();
    camara.lookAt(x + Math.cos(giro), camara.position.y + .09 + .133 * Math.sin(u * Math.PI * .745), z + Math.sin(giro));
    camara.updateMatrixWorld();
    g.sceneMgr.skyDome.position.copy(camara.position);
    g.sceneMgr.update(dt);
    barrio.update(dt, camara.position, camara);
    g.contactShadows.update(sombras);
  };
}
