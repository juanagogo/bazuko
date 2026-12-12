import { AdditiveBlending, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { skyFogUniforms } from '../../src/core/Scene.js';
import { PigeonFlock } from '../../src/entities/PigeonFlock.js';
import { COLPATRIA } from '../../src/world/bogota/Colpatria.js';
import { METRO_TRAIN_NAME } from '../../src/world/bogota/MetroTrain.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';

// El boquerón queda entre las dos cumbres del modelo, hacia +X.
function primeraLuz({ scene, sun, skyDome, ambient }) {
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

  // La bruma del juego se cierra a 300 m a pie. Desde el aire se distinguen
  // las torres que sobresalen de ella hasta el pie de la cordillera.
  scene.fog.near = 54;
  scene.fog.far = 300;
  scene.fog.color.set('#7c8ba2');
  const rgb = ({ r, g, b }) => ({ r, g, b });
  Object.assign(skyFogUniforms.skyFogLow.value, rgb(scene.fog.color));
  Object.assign(skyFogUniforms.skyFogHigh.value, rgb(cielo.topColor.value));
  Object.assign(skyFogUniforms.skyFogLayer.value, { x: 1 / 26, y: .56, z: 5.3 / 660, w: .38 });
  ambient.intensity = 1.18;
  ambient.color.set('#a0b3d3');
  scene.environmentIntensity = .58;
  scene.userData.toneMappingExposure = 1.03;

  const direccion = new Vector3(1, .24, -.17).normalize();
  sun.target.position.set(COLPATRIA.x, 48, COLPATRIA.z);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 205);
  sun.color.set('#ff984e');
  sun.intensity = 5.7;
  Object.assign(sun.shadow.camera, { left: -134, right: 134, top: 106, bottom: -106, far: 400 });
  sun.shadow.camera.updateProjectionMatrix();
  setSunFieldLight(direccion);

  // Dispersión sobre la bruma distante. Las fachadas y los pájaros pasan
  // por delante del halo, que sigue la dirección del disco de la cúpula.
  const halo = new Mesh(new PlaneGeometry(650, 650), new ShaderMaterial({
    vertexShader: `
      varying vec2 punto;
      void main() {
        punto = uv - 0.5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec2 punto;
      void main() {
        float d = length(punto);
        float manto = exp(-9. * length(punto * vec2(.83, 1.23))) * (1. - smoothstep(.32, .5, d));
        float corona = exp(-26. * d);
        vec3 luz = vec3(.4, .151, .044) * manto + vec3(.9, .52, .2) * corona;
        gl_FragColor = vec4(luz, 1.);
      }
    `,
    transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false
  }));
  scene.add(halo);
  return camara => {
    halo.position.copy(camara.position).addScaledVector(cielo.sunDirection.value, 430);
    halo.quaternion.copy(camara.quaternion);
  };
}

function vuelo(scene) {
  // Posiciones iniciales en metros. Las aves cruzan el valle en un grupo
  // irregular, cada una con su propia fase de aleteo.
  const posiciones = [
    [-27, 87, 109], [-24, 89, 112], [-26, 86, 114], [-17, 87, 117],
    [-12, 90, 112], [-10, 89, 107], [-19, 86, 105]
  ];
  const grupo = new PigeonFlock(scene, { x0: -32, x1: 42, z0: 80, z1: 132 },
    { count: posiciones.length, random: () => .5 });
  for (const mesh of grupo.meshes) {
    mesh.frustumCulled = false; // La caja de la bandada normal solo cubre el parque.
    mesh.castShadow = false;
  }
  return t => {
    grupo.birds.forEach((ave, i) => {
      const [x, y, z] = posiciones[i];
      ave.state = 'flying';
      ave.phase = (31 + Math.sin(i)) * t + i * 4.1;
      ave.yaw = Math.atan2(14, -5 + i * .4);
      ave.position.set(x + 14 * t, y + 4.15 * t + .04 * Math.sin(ave.phase), z + (-5 + i * .4) * t);
    });
    grupo._paint();
  };
}

export async function montar(g) {
  const camara = g.cameraRig.camera;
  const distrito = g.world.active;
  camara.userData.cameraMode = 'third-person';
  camara.near = 1.5;
  camara.far = 2400;
  camara.fov = 45;
  camara.updateProjectionMatrix();
  distrito.buildingVisibility.update(0, g.player.position, camara);
  const iluminar = primeraLuz(g.sceneMgr);
  const tren = distrito.group.getObjectByName(METRO_TRAIN_NAME);
  for (const luz of distrito.towerLights) luz.emissiveIntensity = .82;
  const palomas = vuelo(g.sceneMgr.scene);

  return (t, dt) => {
    const u = MathUtils.clamp(t / 2.4, 0, 1);
    const x = -74 + 58 * u, y = 75 + 19 * u, z = 126 - 28 * u + 4 * u * u;
    const rumbo = .265 * u, descenso = .065 + .07 * u;
    camara.position.set(x, y, z);
    camara.lookAt(x + Math.cos(rumbo), y - Math.tan(descenso), z + Math.sin(rumbo));
    g.sceneMgr.skyDome.position.copy(camara.position);
    g.sceneMgr.update(dt);
    iluminar(camara);
    tren.userData.update(dt);
    palomas(t);
  };
}
