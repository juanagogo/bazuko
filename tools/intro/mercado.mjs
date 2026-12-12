import { CanvasTexture, CircleGeometry, DirectionalLight, Group, MathUtils, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, PointLight, Shape, ShapeGeometry, SRGBColorSpace, Vector3 } from 'three';
import { BasketHandling } from '../../src/character/BasketHandling.js';
import { MarketProduce } from '../../src/world/bogota/MarketProduce.js';
import { setSunFieldLight } from '../../src/world/bogota/SunField.js';
import { foliageWind } from '../../src/world/bogota/UrbanTrees.js';
import { radialSprite, rng } from '../../src/world/bogota/textures.js';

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
  scene.fog.near = 12;
  scene.fog.far = 91;
  ambient.intensity = 1.62;
  ambient.color.set('#bed0f4');
  scene.environmentIntensity = .73;
  scene.userData.toneMappingExposure = 1.075;
  const direccion = new Vector3(1, .55, -.06).normalize();
  sun.target.position.set(331, 0, 171);
  sun.position.copy(sun.target.position).addScaledVector(direccion, 90);
  sun.color.set('#ffbc80');
  sun.intensity = 4.75;
  setSunFieldLight(direccion);
  const rebote = new DirectionalLight('#ffddaf', 1.38);
  rebote.position.set(-3, 1, 2);
  const bombillo = new PointLight('#ffdda5', 3.45, 3.7);
  bombillo.position.set(x + .84, 2.36, z + .16);
  scene.add(rebote, bombillo);
}

function impreso(ancho, alto, dibujar) {
  const papel = document.createElement('canvas');
  papel.width = ancho;
  papel.height = alto;
  dibujar(papel.getContext('2d'));
  const mapa = new CanvasTexture(papel);
  mapa.colorSpace = SRGBColorSpace;
  mapa.anisotropy = 4;
  return mapa;
}

// En el primer plano se alcanza a leer la escala, de diez en diez gramos.
// Conserva el bisel del puesto y cubre la aguja fija con un dial de esmalte.
function esfera(c) {
  c.translate(256, 256);
  const papel = c.createRadialGradient(-40, 100, 20, 0, 0, 260);
  papel.addColorStop(0, '#fff8dc');
  papel.addColorStop(.84, '#efe7ce');
  papel.addColorStop(1, '#9b8563');
  c.fillStyle = papel;
  c.fillRect(-256, -256, 512, 512);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let i = 0; i <= 100; i++) {
    const a = (i - 50) * .046;
    c.fillStyle = i % 50 ? '#292821' : '#a92e15';
    c.save();
    c.rotate(a);
    const ancho = i % 10 === 0 ? 8 : i % 5 === 0 ? 5 : 2.5;
    c.fillRect(-ancho / 2, -231, ancho, 10 + 4 * ancho);
    c.restore();
    if (i % 10) continue;
    c.font = 'bold 36px Arial';
    c.fillText(10 * i, 154 * Math.sin(a), -154 * Math.cos(a));
  }
  c.fillStyle = '#445347';
  c.font = 'bold 37px Georgia';
  c.fillText('g', 0, 85);
  c.font = 'bold 26px Arial';
  c.fillText('1 kg × 10 g', 0, 155);
  c.fillRect(-65, 121, 130, 3);
  c.fillRect(-65, 182, 130, 3);
}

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
  const dial = pieza(new CircleGeometry(.111, 60), '#ffffff', 0);
  dial.material.map = impreso(512, 512, esfera);
  const perfil = new Shape();
  perfil.moveTo(-.006, -.021);
  perfil.lineTo(.006, -.021);
  perfil.lineTo(0, .097);
  const aguja = pieza(new ShapeGeometry(perfil), '#bd2b12', .001);
  pieza(new CircleGeometry(.01, 24), '#442c21', .002);
  pieza(new CircleGeometry(.005, 18), '#a7895a', .003);
  scene.add(eje);
  return aguja;
}

// Cartones apoyados contra los guacales. Las marcas de rotulador y la
// regla de abajo se imprimen una vez, quedan en perspectiva al abrirse el plano.
function precio(scene, x, z, producto, valor, giro) {
  const map = impreso(480, 232, c => {
    c.fillStyle = '#efd399';
    c.fillRect(0, 0, 480, 232);
    c.translate(240, 116);
    c.rotate(-.025);
    c.textAlign = 'center';
    c.fillStyle = '#462519';
    c.font = 'bold italic 87px Arial';
    c.fillText(producto, 0, -19, 426);
    c.fillStyle = '#a62d16';
    c.fillRect(-190, -3, 388, 6);
    c.font = 'bold italic 82px Arial';
    c.fillText(valor, 0, 83, 420);
  });
  const ficha = new Mesh(new PlaneGeometry(.288, .139), new MeshStandardMaterial({ map }));
  ficha.position.set(x, 1.084, z);
  ficha.rotation.set(-.39, 0, giro);
  ficha.receiveShadow = true;
  scene.add(ficha);
}

function surtir(scene, lote, x, z) {
  const centro = x + 3.2 / 3;
  lote.papaya(centro + .246, 1.157, z - .017, .351, .03, rng(97));
  lote.onions(centro - .2, 1.157, z - .9, .51, .62, .15, rng(92), 'low');
  precio(scene, centro - .245, z + .199, 'PAPAYA', '$2.000 lb', -.04);
  precio(scene, centro + .996, z + .199, 'NARANJA', '$500 c/u', .035);

  // Oclusión corta en la madera bajo el hierro y en la bandeja de fruta.
  const map = radialSprite(64);
  const sombra = new MeshBasicMaterial({ map, color: '#3a170b', transparent: true, depthWrite: false, opacity: .76 });
  for (const [px, y, pz, w, d] of [
    [x, 1.011, z, .58, .43], [centro, 1.16, z - .15, .98, .62],
    [centro - .19, 1.16, z - .015, .54, .32], [centro + .246, 1.16, z - .017, .48, .32],
  ]) {
    const apoyo = new Mesh(new PlaneGeometry(w, d), sombra);
    apoyo.position.set(px, y, pz);
    apoyo.rotation.x = -Math.PI / 2;
    scene.add(apoyo);
  }
}

// El platillo de la primera mesa mira al pasillo. La última naranja cae
// entre las tres que ya estaban encima y rebota dos veces, cada vez menos.
function pesar(scene, x, z) {
  const aguja = caratula(scene, x, z);
  const azar = rng(14);
  const lote = new MarketProduce();
  for (let i = 0; i < 3; i++) {
    const a = i * 2 * Math.PI / 3;
    lote.fruit('orange', x + .068 * Math.sin(a), 1.486, z + .068 * Math.cos(a), .059, azar);
  }
  surtir(scene, lote, x, z);
  lote.finish(scene);
  const ultima = new MarketProduce();
  ultima.fruit('orange', 0, -.052, 0, .061, azar, .02);
  const naranja = ultima.finish(scene);
  return t => {
    const vuelo = t < .2 ? .2 ** 2 - t ** 2 : t < .31 ? (t - .2) * (.31 - t) : t < .35 ? (t - .31) * (.35 - t) : 0;
    naranja.position.set(x + .23 * Math.max(.24 - t, 0), 1.603 + 4.905 * vuelo, z + .05 * Math.max(.2 - t, 0));
    naranja.rotation.set(-.25 * Math.min(1, t / .35), 3 * Math.min(t, .33), 2.2 * Math.min(t, .28));
    const d = Math.max(0, t - .2);
    const respuesta = 1 - Math.exp(-13*d) * (Math.cos(35*d) + 13 / 35 * Math.sin(35*d));
    aguja.rotation.z = .0046 * (500 - 420 - 141 * respuesta);
  };
}

function reparto(barrio) {
  return barrio.npcs.filter(n => n !== barrio.favorStall.attendant && n.fullChar && n.person &&
    !n.person.real.accesorios.some(a => ['casco', 'baston-calle'].includes(a.id)));
}

// La misma vecina sale del mercado y cruza la plaza con la canasta.
export function vecinaConCanasta(barrio) {
  const vecinas = reparto(barrio).filter(n => n.person.arquetipo === 'senora');
  return vecinas.find(n => !n.style?.carry && !n.fijo) ?? vecinas.find(n => !n.style?.carry) ?? vecinas[0];
}

async function vecinos(barrio, basculaX, basculaZ) {
  const personas = [], animar = [];
  const puesto = barrio.favorStall.attendant;
  const cargadora = vecinaConCanasta(barrio);
  const disponibles = reparto(barrio).filter(n => n !== cargadora);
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
      const postura = typeof gesto === 'function' ? gesto(t) : gesto;
      const contestar = postura === 'hablar';
      n.character.update(dt, {
        speed: paso / n.character.group.scale.z,
        stance: postura,
        style: n.style,
        conversationEye: mira ? atencion.fromArray(mira) : null,
        conversationNod: (contestar ? .069 : .027) * Math.sin(5 * t + fase) + .017 * Math.sin(9 * t + fase)
      });
    };
    n.character.snapPose();
    for (let j = 0; j < 12; j++) actualizar(0, .07);
    animar.push(actualizar);
  }

  // La vendedora comprueba el peso, canta el precio y espera la respuesta.
  // Los demás diálogos se alternan para que en cada pareja uno escuche.
  colocar(elegir('vendedor', 'mujer'), 325.57, 165.18, -.15,
    t => t < .48 ? 'mirar-surtido' : t < 1.82 ? 'hablar' : 'atender',
    t => t < .56 ? [basculaX, 1.24, basculaZ] : [326.35, 1.63, 168.45]);
  colocar(elegir('senora'), 326.35, 168.45, -2.56,
    t => t < 1.98 ? 'cambiar-peso' : t < 2.89 ? 'hablar' : 'cambiar-peso',
    t => t < 1.41 ? [basculaX, 1.24, basculaZ] : [325.57, 1.64, 165.18]);
  colocar(elegir('vendedor', 'hombre'), 331.35, 164.92, -.34,
    t => t < 2.36 ? 'hablar' : 'atender', [330, 1.57, 168.1]);
  colocar(elegir('abuelo', 'hombre'), 330.03, 168.13, 2.81,
    t => t < 2.54 ? 'mirar-surtido' : 'hablar', t => t < 2.22 ? null : [331.35, 1.7, 164.92]);
  colocar(puesto, 337.14, 164.95, 0, t => t < 2.88 ? 'atender' : 'hablar', [336, 1.6, 168.12]);
  colocar(elegir('estudiante'), 336.16, 168.16, 2.96,
    t => t < 2.64 ? 'hablar' : 'bolsillos', [337.14, 1.7, 164.95]);
  colocar(elegir('vendedor', 'hombre'), 327.53, 173.12, -1.18,
    t => t < 2.79 ? 'hablar' : 'atender', [326.27, 1.65, 173.53]);
  colocar(elegir('oficinista', 'mujer'), 326.27, 173.53, 1.99,
    t => t < 2.89 ? 'cambiar-peso' : 'hablar', [327.53, 1.7, 173.12]);
  colocar(elegir('vendedor'), 330.46, 177.05, -2.98, 'atender', [329.9, 1.7, 173.9]);
  colocar(elegir('senora'), 329.91, 173.86, .32, 'cambiar-peso', [331, 1.28, 175.25]);
  colocar(elegir('vendedor'), 337.5, 177.05, 3.1, 'atender', [337.2, 1.7, 174]);
  colocar(elegir('oficinista'), 337.12, 173.9, .21, 'hablar', [337.5, 1.71, 177]);

  // Dos corrientes por el centro del pasillo y una pareja que conversa al fondo.
  colocar(elegir('estudiante', 'mujer'), 326.15, 172.15, 1.62, null,
    t => t > 1.95 ? [331, 1.32, 175.1] : null, 1.13);
  // El modelo completo de los peatones normalmente omite el ajuste de ambas
  // manos a las asas. Activarlo solo en quien lleva la canasta de la plaza.
  const modelo = await cargadora.createModel(cargadora.look, { andar: cargadora.andar, poseBicicleta: true });
  colocar(cargadora, 330.8, 170.22, -1.55, null,
    t => t < 2.39 ? [326.35, 1.52, 168.45] : t < 3.21 ? [324.47, 1.5, 170.22] : [324.3, 1.3, 169], 1.12, modelo);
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
  const { personas, avanzar } = await vecinos(barrio, x, z);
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
