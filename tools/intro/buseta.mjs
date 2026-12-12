import { BufferAttribute, BufferGeometry, Group, MathUtils, PointLight, Points, PointsMaterial, Vector3 } from 'three';
import { Car } from '../../src/entities/Car.js';
import { streetWetness } from '../../src/character/streetMaterials.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';
import { GENTE, LAMINA } from '../../src/world/bogota/pasajerosBuseta.js';
import { radialSprite, rng } from '../../src/world/bogota/textures.js';

const VELOCIDAD = 9.85;
const CHARCO = 286;

// En el recorrido de juego la gente se dibuja en dos láminas. Durante
// este primer plano conservamos su cielo raso y sentamos vecinos en los
// bancos reales para que se vean de frente y de perfil en el mismo giro.
async function pasajeros(buseta, barrio) {
  const carroceria = buseta.vehicle.bodyVisual;
  const laminas = carroceria.getObjectByName('Pasajeros y cielo raso');
  laminas.geometry = laminas.geometry.clone();
  laminas.geometry.setDrawRange(laminas.geometry.index.count - 6, 6);

  const disponibles = barrio.npcs.filter(n => n.person && !n.style?.carry &&
    !n.person.real.accesorios.some(a => ['casco', 'baston-calle', 'costal'].includes(a.id)));
  async function vecino(oficio, sexo, alVolante = false) {
    const candidatos = disponibles.filter(n => n.person.arquetipo === oficio);
    const n = candidatos.find(n => n.person.sexo === sexo) ?? candidatos[0] ?? disponibles[0];
    disponibles.splice(disponibles.indexOf(n), 1);
    return n.createModel(n.look, { andar: n.andar, poseBicicleta: alVolante });
  }

  const chofer = await vecino('oficinista', 'hombre', true);
  buseta.setPlayerDriver(true);
  const paso = (LAMINA.x1 - LAMINA.x0) / GENTE[0].length;
  const animar = [];
  async function sentar(fila, lado, tipo, sexo, mirar) {
    const persona = await vecino(tipo, sexo);
    const asiento = new Group();
    const escala = persona.group.scale.y;
    asiento.position.set(LAMINA.x0 + .375 + paso * fila, LAMINA.y0 - .015 - .469 * escala / 1.08, .72 * lado);
    asiento.rotation.y = Math.PI / 2;
    asiento.add(persona.group);
    carroceria.add(asiento);
    const foco = new Vector3();
    const avanzar = (t, dt) => {
      const objetivo = mirar(t);
      persona.update(dt, { stance: 'banca',
        conversationEye: objetivo ? asiento.localToWorld(foco.fromArray(objetivo)) : null,
        conversationNod: .034 * Math.sin(t * 4.7 + fila * 1.95) });
    };
    persona.snapPose();
    for (let i = 0; i < 7; i++) avanzar(0, .07);
    animar.push(avanzar);
  }
  // Respecto a cada asiento, -X mira al andén y +Z a la vía.
  await sentar(4, 1, 'oficinista', 'mujer', t => t < 1.13 ? null : [-2, 1.18, 1.7]);
  await sentar(3, 1, 'obrero', 'hombre', t => t < 1.68 ? [-.04, .7, .39] : null);
  await sentar(1, 1, 'estudiante', 'mujer', t => t > 1.46 ? [-2.1, 1.29, .74] : null);
  await sentar(0, 1, 'abuelo', 'hombre', () => [0, .68, .63]);
  await sentar(2, -1, 'oficinista', 'hombre', () => [1.1, 1.3, 1.8]);
  await sentar(0, -1, 'oficinista', 'mujer', () => null);
  const tubo = new PointLight('#ffecca', 2, 3.45);
  tubo.position.set(.16, 2.57, .24);
  carroceria.add(tubo);
  return (t, dt) => {
    buseta.updatePlayerDriver(chofer, dt, VELOCIDAD, null, VELOCIDAD);
    if (dt) for (const mover of animar) mover(t, dt);
  };
}

// La primera rueda salpica y, cuatro metros después, la trasera vuelve
// a pasar sobre el mismo charco. Cada gota cae por gravedad.
function salpicadura(buseta, neblina) {
  const azar = rng(neblina ? 920 : 921);
  const gotas = [];
  for (const rueda of buseta.vehicle.wheels) {
    const { x, z } = rueda.parent.position;
    if (z < 0) continue;
    for (let i = 0; i < (neblina ? 50 : 450); i++) {
      const vy = .8 + 2.21 * azar();
      gotas.push({ x, z, vy, vx: VELOCIDAD - azar() * 4, vz: .56 + 2.55 * azar(),
        fase: azar(), ancho: azar() * .18, brillo: .4 + .6 * azar() });
    }
  }
  const nube = new BufferGeometry();
  const puntos = new BufferAttribute(new Float32Array(3 * gotas.length), 3);
  const tonos = new BufferAttribute(new Float32Array(4 * gotas.length), 4);
  nube.setAttribute('position', puntos);
  nube.setAttribute('color', tonos);
  const material = new PointsMaterial({
    size: neblina ? .76 : .05, map: radialSprite(48), vertexColors: true,
    transparent: true, depthWrite: false, opacity: neblina ? .14 : .93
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
      const agua = .045 + .955 * Math.exp(-((origen - CHARCO) ** 2) / 1.9);
      const alto = edad * (vy - 4.905 * edad);
      puntos.setXYZ(i, x - .1 - vx * edad, .025 + alto, z + ancho + vz * edad);
      tonos.setXYZW(i, 1, .87, .69, agua * brillo * 4 * u * (1 - u));
    });
    puntos.needsUpdate = tonos.needsUpdate = true;
  };
}

// Las dos ruedas del lado del andén cruzan el mismo desnivel. Se hunde
// el eje que pasa primero y la caja se asienta con una oscilación corta.
function baden(buseta) {
  const body = buseta.vehicle.bodyVisual;
  const respuesta = (eje, t) => {
    const tiempo = t - (301 - eje - CHARCO) / VELOCIDAD;
    return tiempo < 0 ? 0 : -.047 * Math.exp(-5.9 * tiempo) * Math.sin(17 * tiempo);
  };
  const [delante, atras] = buseta.vehicle.wheels.filter(w => w.parent.position.z > 0)
    .map(w => w.parent.position.x).sort((a, b) => b - a);
  return t => {
    const a = respuesta(delante, t), b = respuesta(atras, t);
    body.position.y += (a + b) * .45;
    body.rotation.z = (a - b) / (delante - atras);
    body.rotation.x = -(a + b) * .22;
  };
}

// Vapor tenue que se desprende de los vasos pequeños en la bandeja del
// puesto de la Calle 9. El vendedor sigue con la mirada la llegada del bus.
function tinto(barrio, scene) {
  const { position, attendant } = barrio.vendors.find(p => p.title === 'Tinto de la plaza');
  const { x, z } = position, y = barrio.getGroundHeight(x, z);
  const foco = new Vector3();
  attendant.fijo.foco = foco;
  attendant.fijo.alternas = null;
  const material = new PointsMaterial({ size: .115, map: radialSprite(48), color: '#fff2da',
    vertexColors: true, transparent: true, depthWrite: false, opacity: .23 });
  const n = 44;
  const nube = new BufferGeometry();
  const puntos = new BufferAttribute(new Float32Array(n * 3), 3);
  const tonos = new BufferAttribute(new Float32Array(n * 4), 4);
  nube.setAttribute('position', puntos);
  nube.setAttribute('color', tonos);
  const vapor = new Points(nube, material);
  vapor.position.set(x + .04, y + .836, z - .04);
  vapor.frustumCulled = false;
  const farol = new PointLight('#ffcf86', 2.1, 2.25);
  farol.position.set(x + .43, y + 1.61, z - .46);
  scene.add(vapor, farol);
  return (t, bus) => {
    const volver = MathUtils.smoothstep(t, 1.9, 2.15);
    foco.set(MathUtils.lerp(bus.position.x - 2.74, x + .16, volver), MathUtils.lerp(2, .92, volver), z + .23 - volver * .34);
    attendant.stance = t < 1.94 ? 'hablar' : 'atender';
    for (let i = 0; i < n; i++) {
      const u = (i * .618 + t * (.77 + .08 * (i % 3))) % 1;
      puntos.setXYZ(i, -.09 * (i % 2) + u * (.083 + .062 * Math.sin(12 * u + t * 3)),
        u * .39, .08 * (i % 4 < 2) + .058 * u * Math.cos(11 * u + t * 2));
      tonos.setXYZW(i, 1, 1, 1, Math.sin(u * Math.PI) * (1 - u));
    }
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
  const viajar = await pasajeros(buseta, barrio);
  const atender = tinto(barrio, scene);
  const balanceo = baden(buseta);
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
    balanceo(t);
    viajar(t, dt);
    atender(t, buseta);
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
    g.localLights.update(dt, camara.position, sombras.groundHeight, camara);
    g.contactShadows.update(sombras);
  };
}
