import { AdditiveBlending, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { skyFogUniforms } from '../../src/core/Scene.js';
import { PigeonFlock } from '../../src/entities/PigeonFlock.js';
import { COLPATRIA } from '../../src/world/bogota/Colpatria.js';
import { METRO_TRAIN_NAME } from '../../src/world/bogota/MetroTrain.js';
import { setSunFieldLight, sunFieldUniforms } from '../../src/world/bogota/SunField.js';

// El boquerón queda entre las dos cumbres del modelo, hacia +X.
function primeraLuz({ scene, sun, skyDome, ambient }) {
  const cielo = skyDome.material.uniforms;
  cielo.sunDirection.value.set(1, .098, -.01).normalize();
  cielo.sunDisc.value = 1;
  cielo.nightFactor.value = 0;
  cielo.moonVisibility.value = 0;
  cielo.sunGlowColor.value.set('#ffac6b');
  cielo.sunGlowIntensity.value = .77;
  cielo.topColor.value.set('#244e8c');
  cielo.bottomColor.value.set('#bc9690');
  cielo.cloudCover.value = .56;
  cielo.cloudLight.value.set('#ffd9ac');
  cielo.cloudShadow.value.set('#485277');
  cielo.cloudOffset.value.set(3.4, .52);
  sunFieldUniforms.uSunCloudDrift.value.set(.21, .03);
  sunFieldUniforms.uSunCloudShade.value = .42;

  // La bruma del juego se cierra a 300 m a pie. Desde el aire se distinguen
  // las torres que sobresalen de ella hasta el pie de la cordillera.
  scene.fog.near = 44;
  scene.fog.far = 262;
  scene.fog.color.set('#8d9baa');
  const rgb = ({ r, g, b }) => ({ r, g, b });
  Object.assign(skyFogUniforms.skyFogLow.value, rgb(scene.fog.color));
  Object.assign(skyFogUniforms.skyFogHigh.value, rgb(cielo.topColor.value));
  Object.assign(skyFogUniforms.skyFogLayer.value, { x: 1 / 24, y: .57, z: 5.3 / 660, w: .45 });
  Object.assign(skyFogUniforms.skyFogCool.value, { r: .38, g: .22, b: .06 });
  ambient.intensity = 1.37;
  ambient.color.set('#a2bae0');
  ambient.groundColor.set('#9c8172');
  scene.environmentIntensity = .68;
  scene.userData.toneMappingExposure = 1.01;

  const direccion = new Vector3(1, .235, -.094).normalize();
  sun.target.position.set(COLPATRIA.x, 48, COLPATRIA.z);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 205);
  sun.color.set('#ffa664');
  sun.intensity = 5.45;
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
        vec3 luz = vec3(.29, .119, .046) * manto + vec3(.82, .46, .14) * corona;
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

// Una franja de niebla baja sobre las cubiertas, a dos distancias. El mismo
// ruido que forma las nubes deja jirones entre las torres, sin tapar las cimas.
function neblina({ scene, skyDome }) {
  const reloj = { value: 0 };
  for (const [x, y, densidad] of [[158, 17, .17], [315, 26, .24]]) {
    const capa = new Mesh(new PlaneGeometry(700, 80), new ShaderMaterial({
      uniforms: { ruido: skyDome.material.uniforms.cloudNoise, reloj, densidad: { value: densidad } },
      vertexShader: `
        varying vec3 punto;
        void main() {
          punto = (modelMatrix * vec4(position, 1.)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        uniform sampler2D ruido;
        uniform float reloj, densidad;
        varying vec3 punto;
        void main() {
          vec2 uv = punto.zy * vec2(.0018, .005) + punto.x * .002;
          vec2 n = texture2D(ruido, uv - vec2(.004, .00065) * reloj).rg;
          float borde = (punto.y - punto.x * .045 - 5. - 9. * n.r) * .068;
          float banco = exp(-borde * borde) * smoothstep(.27, .83, n.r * .78 + n.g * .22);
          float sol = exp(-abs(punto.z - cameraPosition.z) * .021);
          gl_FragColor = vec4(mix(vec3(.57,.69,.86), vec3(1.,.75,.49), sol), banco * densidad);
        }`,
      transparent: true, depthWrite: false, toneMapped: false
    }));
    capa.rotation.y = -Math.PI / 2;
    capa.position.set(x, y, 147);
    scene.add(capa);
  }
  return t => { reloj.value = t; };
}

function vuelo(scene) {
  // La cámara alcanza a las últimas palomas y cruza por encima. Las que
  // abren la bandada siguen recortadas contra el boquerón.
  const posiciones = [
    [-38, 77, 130], [-34, 78.3, 127], [-32, 80, 131],
    [-24, 83, 120], [-22, 82, 125], [-17, 84, 123], [-14, 81, 119],
    [-6, 86, 117], [-3, 88.4, 114], [2, 85, 112], [5, 89, 108]
  ];
  const grupo = new PigeonFlock(scene, { x0: -42, x1: 42, z0: 74, z1: 132 },
    { count: posiciones.length, random: () => .5 });
  for (const mesh of grupo.meshes) {
    mesh.frustumCulled = false; // La caja de la bandada normal solo cubre el parque.
    mesh.castShadow = false;
  }
  return t => {
    grupo.birds.forEach((ave, i) => {
      const [x, y, z] = posiciones[i];
      ave.state = 'flying';
      const fase = i * 4.1, giro = 1.32 * t + fase;
      const lateral = -11 + i * .55;
      ave.phase = (31 + 1.9 * Math.sin(i)) * t + fase + .73 * Math.sin(giro);
      ave.yaw = Math.atan2(10.7 + 1.9 * t, lateral + 1.45 * Math.cos(giro));
      ave.position.set(x + (10.7 + .95 * t) * t,
        y + (3.6 + i * .24) * t + .28 * Math.sin(giro) + .036 * Math.sin(ave.phase),
        z + lateral * t + 1.1 * Math.sin(giro));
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
  camara.fov = 46;
  camara.updateProjectionMatrix();
  distrito.buildingVisibility.update(0, g.player.position, camara);
  const iluminar = primeraLuz(g.sceneMgr);
  const bruma = neblina(g.sceneMgr);
  const tren = distrito.group.getObjectByName(METRO_TRAIN_NAME);
  for (const luz of distrito.towerLights) luz.emissiveIntensity = .61;
  const palomas = vuelo(g.sceneMgr.scene);

  return (t, dt) => {
    const r = MathUtils.clamp(t / 2.4, 0, 1);
    const u = r - .031 * Math.sin(2 * Math.PI * r), arco = Math.sin(Math.PI * u);
    // Vuelta suave hacia Colpatria. El giro se acelera cuando el dron
    // queda a su altura y los edificios de la avenida pasan por debajo.
    const x = -80 + 66 * u, y = 69 + 26 * u + 1.45 * arco, z = 128 - 26 * u - 1.9 * arco;
    const rumbo = .012 + .238 * u - .024 * arco, descenso = .051 + .096 * u;
    camara.position.set(x, y, z);
    camara.lookAt(x + Math.cos(rumbo), y - Math.tan(descenso), z + Math.sin(rumbo));
    camara.rotateZ(-.012 * arco);
    g.sceneMgr.skyDome.position.copy(camara.position);
    g.sceneMgr.update(dt);
    iluminar(camara);
    bruma(t);
    tren.userData.update(dt);
    palomas(t);
  };
}
