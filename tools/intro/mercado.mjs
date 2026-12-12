import { CircleGeometry, DirectionalLight, Group, MathUtils, Mesh, MeshBasicMaterial,
  PointLight, Shape, ShapeGeometry, Vector3 } from 'three';
import { BasketHandling } from '../../src/character/BasketHandling.js';
import { MarketProduce } from '../../src/world/bogota/MarketProduce.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';
import { foliageWind } from '../../src/world/bogota/UrbanTrees.js';
import { rng } from '../../src/world/bogota/textures.js';

const { smoothstep, lerp } = MathUtils;

function luz({ scene, sun, skyDome, ambient }, x, z) {
  const cielo = skyDome.material.uniforms;
  cielo.sunDirection.value.set(1, .2, -.09).normalize();
  cielo.sunGlowColor.value.set('#ff9e5d');
  cielo.sunGlowIntensity.value = 1.08;
  cielo.topColor.value.set('#1c4480');
  cielo.bottomColor.value.set('#b08286');
  cielo.cloudCover.value = .43;
  cielo.cloudLight.value.set('#ffd7a3');
  cielo.cloudShadow.value.set('#4b517a');
  cielo.cloudOffset.value.set(0, 0);
  scene.fog.near = 7;
  scene.fog.far = 75;
  ambient.intensity = 1.85;
  ambient.color.set('#cedaff');
  scene.environmentIntensity = .85;
  scene.userData.toneMappingExposure = 1.11;
  const direccion = new Vector3(1, .55, -.06).normalize();
  sun.target.position.set(331, 0, 171);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 90);
  sun.color.set('#ffbc80');
  sun.intensity = 4.75;
  setSunFieldLight(direccion);
  const rebote = new DirectionalLight('#ffddaf', 1.75);
  rebote.position.set(-3, 1, 2);
  const bombillo = new PointLight('#ffdfa4', 2.8, 3.5);
  bombillo.position.set(x + .45, 2.17, z + .52);
  scene.add(rebote, bombillo);
}

// La aguja original está pintada en la malla de EastLandmarks. Aprovecha
// su esfera graduada y encaja una aguja independiente sobre el centro.
function caratula(scene, x, z) {
  const eje = new Group();
  eje.position.set(x, 1.245 + .031 * Math.sin(.14), z + .9 * (.103 + .031 * Math.cos(.14)));
  eje.rotation.x = -Math.atan(.9 * Math.tan(.14));
  const pieza = (forma, color, altura) => {
    const parte = new Mesh(forma, new MeshBasicMaterial({ color }));
    parte.position.z = altura;
    eje.add(parte);
    return parte;
  };
  pieza(new CircleGeometry(.088, 36), '#e2dccf', 0);
  const perfil = new Shape();
  perfil.moveTo(-.007, -.022);
  perfil.lineTo(.007, -.022);
  perfil.lineTo(0, .085);
  const aguja = pieza(new ShapeGeometry(perfil), '#b43917', .001);
  pieza(new CircleGeometry(.009, 16), '#442c21', .002);
  scene.add(eje);
  return aguja;
}

// El platillo de la primera mesa mira al pasillo. La última naranja cae
// entre las tres que ya estaban encima y rebota dos veces, cada vez menos.
function pesar(scene, x, z) {
  const aguja = caratula(scene, x, z);
  const azar = rng(14);
  const lote = new MarketProduce();
  for (let i = 0; i < 3; i++) {
    const a = i * 2 * Math.PI / 3;
    lote.fruit('orange', x + .071 * Math.sin(a), 1.492, z + .071 * Math.cos(a), .059, azar);
  }
  lote.finish(scene);
  const ultima = new MarketProduce();
  ultima.fruit('orange', 0, -.032, 0, .061, azar);
  const naranja = ultima.finish(scene);
  return t => {
    const vuelo = t < .2 ? .2 ** 2 - t ** 2 : t < .31 ? (t - .2) * (.31 - t) : t < .35 ? (t - .31) * (.35 - t) : 0;
    naranja.position.set(x + .15 * Math.max(.2 - t, 0), 1.599 + 4.905 * vuelo, z);
    naranja.rotation.y = 4 * Math.min(t, .33);
    const d = Math.max(0, t - .2);
    const respuesta = 1 - Math.exp(-13*d) * (Math.cos(35*d) + 13 / 35 * Math.sin(35*d));
    aguja.rotation.z = .47 - .86 * respuesta;
  };
}

async function vecinos(barrio) {
  const personas = [], animar = [];
  const puesto = barrio.favorStall.attendant;
  const disponibles = barrio.npcs.filter(n => n !== puesto && n.fullChar && n.person &&
    !n.person.real.accesorios.some(a => ['casco', 'baston-calle'].includes(a.id)));
  for (const n of barrio.npcs) n.root.visible = false;
  function elegir(tipo, sexo) {
    const buscar = n => n.person.arquetipo === tipo && (!sexo || sexo === n.person.sexo);
    const vecino = disponibles.find(n => buscar(n) && (tipo === 'senora' || !n.style?.carry)) ??
      disponibles.find(buscar) ?? disponibles.find(n => n.person.arquetipo === tipo) ?? disponibles[0];
    disponibles.splice(disponibles.indexOf(vecino), 1);
    return vecino;
  }
  function colocar(n, x, z, rumbo, gesto, mirada, paso = 0, modelo = n.fullChar) {
    n._show(modelo);
    n.root.visible = n.root.matrixWorldAutoUpdate = true;
    n.root.rotation.y = rumbo;
    const fase = personas.length * 1.72;
    const atencion = new Vector3();
    personas.push(n);
    const actualizar = (t, dt) => {
      const px = x + paso * Math.sin(rumbo) * t, pz = z + paso * Math.cos(rumbo) * t;
      n.position.set(px, barrio.getGroundHeight(px, pz), pz);
      n.root.position.copy(n.position);
      if (!dt) return;
      const mira = typeof mirada === 'function' ? mirada(t) : mirada;
      n.character.update(dt, {
        speed: paso / n.character.group.scale.z,
        stance: typeof gesto === 'function' ? gesto(t) : gesto,
        style: n.style,
        conversationEye: mira ? atencion.fromArray(mira) : null,
        conversationNod: .055 * Math.sin(5 * t + fase) + .027 * Math.sin(9 * t + fase)
      });
    };
    n.character.snapPose();
    for (let j = 0; j < 12; j++) actualizar(0, .07);
    animar.push(actualizar);
  }

  colocar(elegir('vendedor', 'mujer'), 325.73, 164.93, -.22,
    t => t < .67 ? 'atender' : 'hablar', t => t < .57 ? [324.08, 1.53, 166.85] : [326.35, 1.71, 168.45]);
  colocar(elegir('senora'), 326.35, 168.45, -2.56, 'cambiar-peso',
    t => t < 1.53 ? [325.1, 1.14, 166.7] : [325.73, 1.7, 164.93]);
  colocar(elegir('vendedor', 'hombre'), 331.35, 164.92, -.34, 'hablar', [330, 1.7, 168.1]);
  colocar(elegir('abuelo', 'hombre'), 330.03, 168.13, 2.81, 'mirar-surtido', null);
  colocar(puesto, 337.14, 164.95, 0, 'atender', [336, 1.6, 168.12]);
  colocar(elegir('estudiante'), 336.16, 168.16, 2.96, 'hablar', [337.14, 1.7, 164.95]);
  colocar(elegir('vendedor', 'hombre'), 327.53, 173.12, -1.18, 'hablar', [326.27, 1.7, 173.53]);
  colocar(elegir('oficinista', 'mujer'), 326.27, 173.53, 1.99, 'cambiar-peso', [327.53, 1.7, 173.12]);
  colocar(elegir('vendedor'), 330.46, 177.05, -2.98, 'atender', [329.9, 1.7, 173.9]);
  colocar(elegir('senora'), 329.91, 173.86, .32, 'cambiar-peso', [331, 1.28, 175.25]);
  colocar(elegir('vendedor'), 337.5, 177.05, 3.1, 'atender', [337.2, 1.7, 174]);
  colocar(elegir('oficinista'), 337.12, 173.9, .21, 'hablar', [337.5, 1.71, 177]);

  // Dos corrientes por el centro del pasillo y una pareja que conversa al fondo.
  colocar(elegir('estudiante', 'mujer'), 326.15, 172.15, 1.62, null,
    t => t > 1.95 ? [331, 1.32, 175.1] : null, 1.13);
  const cargadora = elegir('senora');
  // El modelo completo de los peatones normalmente omite el ajuste de ambas
  // manos a las asas. Activarlo solo en quien lleva la canasta de la plaza.
  const modelo = await cargadora.createModel(cargadora.look, { andar: cargadora.andar, poseBicicleta: true });
  colocar(cargadora, 330.8, 170.22, -1.55, null,
    t => t < 2 ? [329.15, 1.32, 166.3] : null, 1.12, modelo);
  const canasta = new BasketHandling({ root: cargadora.root, character: cargadora.character, isGrounded: true });
  canasta.setCarry(true);
  animar.push((t, dt) => canasta.update(dt));
  colocar(elegir('obrero'), 335.72, 171.42, 1.24, 'hablar', [336.6, 1.68, 171.72]);
  colocar(elegir('estudiante'), 336.66, 171.79, -1.99, 'brazos-cruzados', [335.72, 1.73, 171.42]);
  return { personas, avanzar(t, dt) { for (const actualizar of animar) actualizar(t, dt); } };
}

export async function montar(g) {
  const barrio = g.world.active;
  const { sceneMgr } = g;
  const camara = g.cameraRig.camera;
  const mesa = barrio._eastMarket.colliders[0];
  const x = mesa.x - 3.2 / 3, z = mesa.z + .525;
  luz(sceneMgr, x, z);
  const fruta = pesar(sceneMgr.scene, x, z);
  const { personas, avanzar } = await vecinos(barrio);
  const suelo = (x, z) => barrio.getGroundHeight(x, z);
  const sombras = { camera: camara, npcs: personas, quality: 'alta', groundHeight: suelo };
  camara.near = .035;
  return (t, dt) => {
    const u = t / 3.6;
    const viaje = .18 * u + .82 * smoothstep(u, .05, .97);
    const giro = smoothstep(u, .08, .87);
    const rumbo = lerp(.49, 1.575, giro);
    const descenso = lerp(.216, .084, smoothstep(u, .04, .68));
    camara.position.set(x - .29 - 1.71 * viaje, 1.609 + .055 * viaje, z + 1.01 + 3.17 * viaje);
    camara.fov = lerp(37, 54, smoothstep(u, .05, .86));
    camara.updateProjectionMatrix();
    const ojo = camara.position;
    camara.lookAt(ojo.x + Math.sin(rumbo), ojo.y - descenso, ojo.z - Math.cos(rumbo));
    camara.updateMatrixWorld();
    avanzar(t, dt);
    fruta(t);
    sceneMgr.skyDome.position.copy(ojo);
    sceneMgr.update(dt);
    foliageWind.value = t;
    g.localLights.update(dt, ojo, suelo, camara);
    g.contactShadows.update(sombras);
  };
}
