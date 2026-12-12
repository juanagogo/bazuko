import { DirectionalLight, MathUtils, Quaternion, Vector3 } from 'three';
import { FacialMotion, blinkWeight } from '../../src/character/FacialMotion.js';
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
  cielo.sunDirection.value.set(1, .185, -.235).normalize();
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

function gesto(t, a, b, c, d) {
  return smoothstep(t, a, b) * (1 - smoothstep(t, c, d));
}

// En este travelling se ven los dos tenis durante la transferencia de peso.
// Proyectar el punto más bajo de la suela vestida sobre el andén conserva
// el cambio de apoyo entre el talón y la puntera sin adelantar la zancada.
function prepararApoyo(juan) {
  let tenis;
  juan.character.group.traverse(o => { if (o.isSkinnedMesh && o.material.userData.streetSurface === 'shoes') tenis = o; });
  const punto = new Vector3();
  const vertices = new Set(tenis.geometry.index.array);
  return () => {
    juan.root.updateMatrixWorld(true);
    tenis.skeleton.update();
    let planta = Infinity;
    for (const i of vertices) {
      tenis.getVertexPosition(i, punto).applyMatrix4(tenis.matrixWorld);
      planta = Math.min(planta, punto.y);
    }
    juan.root.position.y += juan.position.y + .001 - planta;
  };
}

// Usa la sonrisa del saludo sin sustituir el paso ni quitarle al personaje
// el control de la mirada. La pose facial de esta toma tiene su propia piel.
function prepararRostro(cuerpo) {
  let piel;
  cuerpo.group.traverse(o => { if (o.isSkinnedMesh && o.material.userData.streetSurface === 'skin') piel = o; });
  const original = piel.geometry;
  piel.geometry = original.clone();
  const cara = FacialMotion.create(cuerpo.group, piel, original, [], 0);
  return t => {
    const sonrisa = gesto(t, .88, 1.41, 2.62, 5.63);
    const parpadeo = blinkWeight(t - 1.72) + blinkWeight(t - 3.38);
    cara.pose(Math.max(parpadeo, .085 * sonrisa), .52 * gesto(t, .67, 1.02, 1.39, 1.95),
      .13 * gesto(t, 1.05, 1.39, 1.7, 2.32), 1.55 * sonrisa);
  };
}

// El Chato levanta la trufa hacia los dedos cuando la mano derecha va
// adelante. El peso sigue en las piernas del clip durante todo el gesto.
function prepararGesto(cuerpo, chato) {
  const huesos = {};
  cuerpo.group.traverse(o => { if (o.isBone) huesos[o.name.replace(/^mixamorig:?/i, '')] = o; });
  const { Spine, Neck, RightArm, RightHandMiddle3 } = huesos;
  const bases = [Spine, Neck, RightArm].map(b => [b, b.quaternion.clone()]);
  const lateral = new Vector3(1, 0, 0), frente = new Vector3(0, 0, 1);
  const origen = new Vector3(), mano = new Vector3(), destino = new Vector3();
  const giro = new Quaternion(), padre = new Quaternion(), reposo = new Quaternion();
  function girar(hueso, rotacion) {
    hueso.parent.getWorldQuaternion(padre);
    rotacion.multiply(padre).premultiply(padre.invert());
    hueso.quaternion.premultiply(rotacion);
  }
  chato._resetPose();
  const cabeza = chato._rig.get('cabeza').bone;
  const nariz = cabeza.worldToLocal(chato.group.localToWorld(new Vector3(0, .653, .53)));
  let activo = false;
  return {
    retirar() {
      if (activo) for (const [hueso, base] of bases) hueso.quaternion.copy(base);
      activo = false;
    },
    poner(t) {
      const inclinar = gesto(t, .65, 1.09, 1.49, 2.16);
      if (!inclinar) return;
      activo = true;
      for (const [hueso, base] of bases) base.copy(hueso.quaternion);
      girar(Spine, giro.setFromAxisAngle(lateral, -.14 * inclinar));
      girar(Spine, giro.setFromAxisAngle(frente, .095 * inclinar));
      girar(Neck, giro.setFromAxisAngle(lateral, .095 * inclinar));
      const acercar = gesto(t, .69, 1.02, 1.48, 1.97);
      RightArm.getWorldPosition(origen);
      RightHandMiddle3.localToWorld(mano.set(0, .013, 0));
      cabeza.localToWorld(destino.copy(nariz));
      destino.z += .097 - .024 * smoothstep(t, 1.31, 1.44);
      destino.y += .012;
      giro.setFromUnitVectors(mano.sub(origen).normalize(), destino.sub(origen).normalize());
      girar(RightArm, giro.slerp(reposo, 1 - acercar));
    }
  };
}

export async function montar(g) {
  const { player: juan, dog: chato, sceneMgr, world } = g;
  const camara = g.cameraRig.camera;
  const suelo = (x, z) => world.active.getGroundHeight(x, z);
  const mirada = new Vector3();
  const velocidad = prepararPaso(juan);
  const apoyar = prepararApoyo(juan);
  const rostro = prepararRostro(juan.character);
  const saludo = prepararGesto(juan.character, chato);
  const sombras = { player: juan, dog: chato, groundHeight: suelo, camera: camara, quality: 'alta' };
  for (const persona of world.active.npcs) persona.root.visible = false;
  for (const { car } of g.traffic.vehicles) car.setDrawn(false);
  juan.root.rotation.y = chato.group.rotation.y = -Math.PI / 2;
  chato.befriend();
  chato._greeting = chato._tailPhase = chato._headPitch = chato._headYaw = 0;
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

    // Un paso hacia la mano y otro hacia la calle. La velocidad del cuerpo
    // y la dirección de las patas salen de esa misma curva sobre el andén.
    const cerca = gesto(t, .12, 1.05, 1.55, 2.9);
    const adelanto = -.25 + .17 * smoothstep(t, .1, 1.24) + .48 * smoothstep(t, 1.46, 3.26);
    const separacion = .77 - .21 * cerca;
    const dx = x - adelanto - chato.position.x, dz = Z - separacion - chato.position.z;
    chato.position.set(x - adelanto, 0, Z - separacion);
    chato._groundAndPlace();
    chato.speed = dt ? Math.hypot(dx, dz) / dt : velocidad;
    if (dt) chato.group.rotation.y = Math.atan2(dx, dz);
    chato.time = t;
    const atencion = gesto(t, .12, .65, 1.56, 2.16);
    chato._posture.alert = .76 * atencion;
    chato._happy = .28 + .65 * gesto(t, .35, 1.12, 2.1, 3.7);
    chato._lookAt = null;
    // Los ojos se adelantan a la elevación del hocico y el regreso es
    // más lento. Al acercarse a la mano estabiliza la cabeza sobre el paso.
    const volver = gesto(t, .11, .61, 1.53, 2.24);
    chato._headYaw = .8 * volver;
    chato._headPitch = -.4 * gesto(t, .18, .72, 1.63, 2.31);
    chato._animate(dt);
    const roce = gesto(t, .69, 1.04, 1.46, 1.84);
    chato._turn('cuello', -.044 * Math.sin(4 * Math.PI * chato._phase) * roce);
    chato._turn('cabeza', -.18 * atencion - .065 * roce, 0, -.11 * atencion + .15 * roce);
    chato._blink.value = Math.max(chato._blink.value, .6 * blinkWeight(t - 1.28), .07);
    saludo.retirar();
    if (dt) {
      const lejos = smoothstep(t, 1.96, 2.81);
      mirada.set(x - lerp(adelanto + .53, 14, lejos), juan.position.y + lerp(.75, 2.52, lejos), Z - lerp(separacion - .08, 3.8, lejos));
      juan.character.update(dt, {
        speed: velocidad / juan.modelScale,
        conversationEye: t > .52 ? mirada : null
      });
    }
    apoyar();
    saludo.poner(t);
    rostro(t);

    // Travelling bajo a la altura del perro. Al abrir, el torso queda en la
    // derecha del encuadre y la mitad izquierda queda libre para el título.
    const abrir = 1 - (1 - Math.min(1, t / 1.48)) ** 3;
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
  };
}
