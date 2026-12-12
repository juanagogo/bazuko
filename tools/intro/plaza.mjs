import { DirectionalLight, MathUtils, Matrix4, Object3D, Vector3 } from 'three';
import { streetWetness } from '../../src/character/streetMaterials.js';
import { FOUNTAIN } from '../../src/world/bogota/EastZones.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';

const { lerp, smoothstep } = MathUtils;
const { x, z, radius } = FOUNTAIN;

function primeraLuz({ sun, skyDome, ambient, scene }) {
  const cielo = skyDome.material.uniforms;
  cielo.sunDirection.value.set(1, .268, -.686).normalize();
  cielo.sunGlowColor.value.set('#ff9e5d');
  cielo.sunGlowIntensity.value = 1.21;
  cielo.topColor.value.set('#1c4480');
  cielo.bottomColor.value.set('#b08286');
  cielo.cloudCover.value = .43;
  cielo.cloudLight.value.set('#ffd7a3');
  cielo.cloudShadow.value.set('#4b517a');
  cielo.cloudOffset.value.set(0, 0);
  scene.fog.near = 29;
  scene.fog.far = 137;
  scene.environmentIntensity = .7;
  scene.userData.toneMappingExposure = 1.1;
  ambient.intensity = 1.43;
  ambient.color.set('#afc4f0');
  const direccion = new Vector3(1, .35, -.67).normalize();
  sun.target.position.set(x + 10, 6, z);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 90);
  sun.color.set('#ffa05c');
  sun.intensity = 5.8;
  sun.shadow.bias = -.00008;
  sun.shadow.normalBias = .012;
  setSunFieldLight(direccion);
  const rebote = new DirectionalLight('#ffcd99', 1.09);
  rebote.position.set(-2, 2, 1);
  scene.add(rebote);
}

// Del borde de la pila hacia la Calle 9. El grupo más cercano pasa junto a
// la cámara mientras las últimas aves se elevan delante de la portada.
function vuelo(grupo, sombras) {
  const salidas = [
    // ángulo en la pila, segundo de salida, velocidad en X, ascenso y velocidad en Z
    [-1.29, .79, 3.8, 4.5, 5.1], [-1.06, .62, .4, 4.9, 4.3],
    [-.83, .54, -3.3, 4.2, 6.7], [-.602, .31, -4.2, 3.2, 5.8],
    [-.375, .25, -2.6, 3.7, 7.3], [.005, .37, -4.75, 4.4, 7.1],
    [.23, .58, -2.2, 4.8, 7.7], [.48, .66, 1.8, 4.7, 5.1],
    [.733, .73, 2.8, 3.5, 5.3], [1.06, .81, 5.4, 5.1, 5.45]
  ];
  const cuerpo = new Object3D(), pieza = new Object3D(), matriz = new Matrix4();
  const [pecho, ...miembros] = grupo.meshes;
  const cuello = pecho.geometry.attributes.pigeonDip;
  for (const malla of grupo.meshes) malla.frustumCulled = false;
  return t => {
    grupo.birds.forEach(({ scale }, i) => {
      const [angulo, inicio, vx, vy, vz] = salidas[i];
      const tiempo = t - inicio, a = Math.max(0, tiempo);
      const avance = a - .22 * (1 - Math.exp(-a / .22));
      const fase = 1.7 + (34 + 1.83 * Math.sin(i)) * tiempo;
      const despegar = smoothstep(tiempo, -.09, .04), recoger = smoothstep(a, 0, .2);
      const r = radius + .14 + .044 * Math.sin(i * 7);
      const px = x - r * Math.cos(angulo) + vx * avance;
      const pz = z + r * Math.sin(angulo) + vz * avance;
      const salto = vy * a + .045 * Math.sin(fase) * recoger;
      const giro = Math.atan2(vx, vz) + Math.sin(i * 4.7) * (1 - smoothstep(tiempo, -.19, .05));
      const picoteo = Math.max(0, Math.sin(i * 4.1 + t * 5)) ** 6 * (1 - despegar);
      cuello.setX(i, picoteo);
      cuerpo.position.set(px, .92 + salto, pz).sub(grupo.group.position);
      cuerpo.rotation.set(.07 * picoteo - .12 * despegar + .45 * smoothstep(a, .08, .58),
        giro, .1 * Math.sin(i + a * 3) * recoger, 'YXZ');
      cuerpo.scale.setScalar(scale);
      cuerpo.updateMatrix();
      pecho.setMatrixAt(i, cuerpo.matrix);
      for (let lado = 0; lado < 2; lado++) {
        const s = lado ? 1 : -1;
        // Abre las dos alas sobre el borde y bate hacia abajo al soltar la piedra.
        pieza.position.set(s * .075, .252, .014);
        pieza.rotation.set(0, s * lerp(.84, .095 + .16 * Math.cos(fase), despegar),
          s * lerp(-.58, .15 + 1.13 * Math.sin(fase), despegar), 'YXZ');
        pieza.scale.set(1 + .29 * despegar, 1, 1);
        pieza.updateMatrix();
        miembros[lado].setMatrixAt(i, matriz.multiplyMatrices(cuerpo.matrix, pieza.matrix));
        // Las patas se recogen hacia la cola una vez en el aire.
        pieza.position.set(s * .045, .1 + .021 * recoger, .01 - .032 * recoger);
        pieza.rotation.set(1.5 * recoger, 0, 0);
        pieza.scale.setScalar(1);
        pieza.updateMatrix();
        miembros[lado + 2].setMatrixAt(i, matriz.multiplyMatrices(cuerpo.matrix, pieza.matrix));
      }
      if (salto < .4) {
        sombras._quaternion.identity();
        sombras._stamp(sombras.actors, px, .923, pz, .16, .16, .59 * (1 - salto / .4));
      }
    });
    sombras._finish(sombras.actors);
    cuello.needsUpdate = true;
    for (const malla of grupo.meshes) malla.instanceMatrix.needsUpdate = true;
  };
}

export async function montar(g) {
  const barrio = g.world.active, camara = g.cameraRig.camera;
  const palomas = vuelo(barrio.pigeonFlocks.at(-1), g.contactShadows);
  const sombras = { camera: camara, quality: 'alta', npcs: barrio.npcs,
    groundHeight: (x, z) => barrio.getGroundHeight(x, z) };
  for (const { car } of g.traffic.vehicles) car.setDrawn(false);
  for (const objeto of g.pickups) objeto.group.visible = false;
  // Los estudiantes conversan al otro lado de la fuente, fuera del recorrido de cámara.
  for (const persona of barrio.npcs) {
    if (!persona.fijo?.pareja || Math.hypot(persona.home.x - x, persona.home.z - z) > 12) continue;
    persona.home.x += 12;
    persona.position.copy(persona.home);
    persona.root.position.copy(persona.home);
  }
  camara.userData.cameraMode = 'third-person';
  barrio.setWetness(.48);
  streetWetness.value = .48;
  primeraLuz(g.sceneMgr);

  return (t, dt) => {
    const u = t / 3.6, abrir = smoothstep(u, 0, 1);
    const ojo = camara.position;
    ojo.set(x - 6.4 - 15.3 * u + 1.85 * u * u, 1.38 + 5.58 * abrir,
      z - 4.3 + 14.4 * u + 2.3 * u * u);
    camara.fov = lerp(40, 50.5, abrir) + 7.8 * Math.sin(u * Math.PI) ** 2;
    camara.updateProjectionMatrix();
    const rumbo = .423 - 1.01 * u + .304 * u * u;
    const altura = .132 + .041 * Math.sin(u * Math.PI) - .106 * abrir;
    camara.lookAt(ojo.x + Math.cos(rumbo), ojo.y + altura, ojo.z + Math.sin(rumbo));
    camara.updateMatrixWorld(true);
    g.sceneMgr.skyDome.position.copy(ojo);
    g.sceneMgr.update(dt);
    barrio.update(dt, ojo, camara);
    g.contactShadows.update(sombras);
    palomas(t);
  };
}
