import { DirectionalLight, MathUtils, Vector3 } from 'three';
import { foliageWind } from '../../src/world/bogota/UrbanTrees.js';
import { streetWetness } from '../../src/character/streetMaterials.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';

const { smoothstep, lerp, degToRad } = MathUtils;
const PASO = .60, PRIMER_APOYO = .15;
// Andén norte de la plaza de La Candelaria, junto a la Calle 10.
const X = 316.35, Z = 37.2;

// El ciclo del cuerpo empieza al apoyar el izquierdo. Medir la zancada del
// modelo ya vestido permite acompasar los pies a la música sin hacerlos patinar.
function prepararPaso(jugador) {
  const cuerpo = jugador.character;
  const dt = 1 / 30;
  let a = .75, b = 2;
  for (let i = 0; i < 12; i++) {
    const speed = (a + b) / 2;
    cuerpo.update(1.2, { speed });
    const antes = cuerpo.motionState().phase;
    cuerpo.update(dt, { speed });
    const avance = (cuerpo.motionState().phase - antes + 1) % 1;
    if (avance < dt / (PASO * 2)) a = speed;
    else b = speed;
  }
  const velocidad = jugador.modelScale * (a + b) / 2;
  cuerpo.applyMotion({ ...cuerpo.motionState(), phase: 1 - (PRIMER_APOYO + dt) / (PASO * 2) });
  cuerpo.update(dt, { speed: velocidad / jugador.modelScale });
  return velocidad;
}

function contraluz({ skyDome, sun, ambient, scene }) {
  const cielo = skyDome.material.uniforms;
  cielo.sunDirection.value.set(1, .18, -.251).normalize();
  cielo.sunGlowColor.value.set('#ff9e5d');
  cielo.sunGlowIntensity.value = 1.08;
  cielo.topColor.value.set('#1c4480');
  cielo.bottomColor.value.set('#b08286');
  cielo.cloudCover.value = .43;
  cielo.cloudLight.value.set('#ffd7a3');
  cielo.cloudShadow.value.set('#4b517a');
  cielo.cloudOffset.value.set(0, 0);
  scene.fog.near = 8;
  scene.fog.far = 95;
  ambient.intensity = 1.75;
  ambient.color.set('#b3ccff');
  scene.environmentIntensity = .7;
  scene.userData.toneMappingExposure = 1.065;
  const direccion = new Vector3(1, .32, -.19).normalize();
  sun.target.position.set(X, 0, Z);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 90);
  sun.color.set('#ffab6d');
  sun.intensity = 4.65;
  sun.shadow.bias = -.00008;
  sun.shadow.normalBias = .012;
  setSunFieldLight(direccion);
  // Rebote de las fachadas claras sobre los rostros a contraluz.
  const rebote = new DirectionalLight('#ffd4ac', 2.25);
  rebote.position.set(-2, 1, 1);
  scene.add(rebote);
}

// A ras de suelo se ven los apoyos por separado. Sumarlos al mismo lote
// de oclusión del juego, siguiendo la altura de cada pata durante el paso.
function apoyarPatas(sombras, chato, punto) {
  sombras._quaternion.identity();
  for (const { paw, rest } of chato._stride.legs) {
    paw.getWorldPosition(punto);
    const altura = punto.y - rest.y - chato.position.y;
    const apoyo = 1 - smoothstep(altura, .008, .087);
    sombras._stamp(sombras.actors, punto.x - .035, chato.position.y + .004, punto.z, .12, .095, .57 * apoyo);
  }
  sombras._finish(sombras.actors);
}

export async function montar(g) {
  const { player: juan, dog: chato, sceneMgr, world } = g;
  const camara = g.cameraRig.camera;
  const suelo = (x, z) => world.active.getGroundHeight(x, z);
  const mirada = new Vector3();
  const pata = new Vector3();
  const velocidad = prepararPaso(juan);
  const sombras = { player: juan, dog: chato, groundHeight: suelo, camera: camara, quality: 'alta' };
  for (const persona of world.active.npcs) persona.root.visible = false;
  for (const { car } of g.traffic.vehicles) car.setDrawn(false);
  juan.root.rotation.y = chato.group.rotation.y = -Math.PI / 2;
  chato.befriend();
  chato.state = 'follow';
  chato._stride.reset();
  chato._phase = .73;
  chato._happy = .58;
  camara.fov = 29.5;
  camara.updateProjectionMatrix();
  world.active.setWetness(.45);
  streetWetness.value = .45;
  contraluz(sceneMgr);

  return (t, dt) => {
    const x = X - t * velocidad;
    juan.position.set(x, suelo(x, Z), Z);
    juan.root.position.copy(juan.position);

    // El Chato acorta la distancia para mirarlo. Al mirar de nuevo al frente
    // toma la delantera y vuelve al ritmo de su compañero.
    const adelanto = -.23 + .46 * smoothstep(t, .2, 1.2) + .17 * smoothstep(t, 2, 3.2);
    const anterior = chato.position.x;
    chato.position.set(x - adelanto, 0, Z - .77);
    chato._groundAndPlace();
    chato.speed = dt ? (anterior - chato.position.x) / dt : velocidad;
    chato.time = t;
    const atencion = smoothstep(t, .16, .66) * (1 - smoothstep(t, 1.5, 2));
    chato._posture.alert = .85 * atencion;
    chato._lookAt = t > .2 && t < 1.56 ? juan.position : null;
    chato._animate(dt);
    chato._turn('cabeza', -.23 * atencion, 0, -.12 * atencion);
    if (dt) {
      const lejos = smoothstep(t, 1.84, 2.53);
      mirada.set(x - lerp(adelanto + .51, 14, lejos), juan.position.y + lerp(.73, 2.65, lejos), Z - lerp(.77, 3.95, lejos));
      juan.character.update(dt, {
        speed: velocidad / juan.modelScale,
        conversationEye: t > .62 ? mirada : null,
        conversationNod: .068 * Math.sin((t - 1.25) * 8) * atencion
      });
    }

    // Travelling bajo a la altura del perro. Al abrir, el torso queda en la
    // derecha del encuadre y la mitad izquierda queda libre para el título.
    const abrir = 1 - (1 - Math.min(1, t / 1.64)) ** 3;
    const arco = smoothstep(t, 0, 4.2);
    const distancia = lerp(2.57, 4.98, abrir) - .22 * arco;
    const angulo = lerp(.31, .204, abrir) - .026 * arco;
    const altura = lerp(.24, .66, abrir) + .09 * arco;
    const centro = lerp(.48, .86, abrir);
    const lateral = lerp(.715, .793, abrir);
    const giro = Math.atan((2 * lateral - 1) * Math.tan(degToRad(camara.fov * .5)) * camara.aspect);
    const brazo = distancia * Math.cos(giro);
    const pie = juan.position.y;
    const ojo = camara.position;
    ojo.set(x - distancia * Math.cos(angulo), pie + altura, Z - distancia * Math.sin(angulo));
    camara.lookAt(ojo.x + brazo * Math.cos(angulo - giro), pie + centro, ojo.z + brazo * Math.sin(angulo - giro));
    camara.updateMatrixWorld(true);

    sceneMgr.skyDome.position.copy(camara.position);
    sceneMgr.update(dt);
    foliageWind.value = t;
    g.localLights.update(dt, juan.position, suelo, camara);
    g.contactShadows.update(sombras);
    apoyarPatas(g.contactShadows, chato, pata);
  };
}
