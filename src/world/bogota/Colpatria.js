import * as THREE from 'three';
import { vestirVidrio, vestirFachada, vestirNervios, fachadaDeTorre } from './fachadaColpatria.js';

export const COLPATRIA = Object.freeze({ x: 81, z: 168, width: 24, depth: 26, height: 112 });
export const COLPATRIA_ANNEX = Object.freeze({ x: 98, z: 168, width: 10, depth: 18, height: 22 });
export const BUS_DETOUR = Object.freeze({ z0: 80, z1: 260, offset: 44 });

export function bridgeCenter(z) {
  const {z0,z1,offset}=BUS_DETOUR;
  const t=THREE.MathUtils.clamp(z<154?(z-z0)/(154-z0):(z1-z)/(z1-182),0,1);
  const ease=t*t*t*(10+t*(-15+6*t));
  return 75+offset*ease;
}
// Cuánto avanza el eje en X por cada metro de Z.
function bridgeSlope(z) {return (bridgeCenter(z+.01)-bridgeCenter(z-.01))/.02;}
export function bridgeNormal(z) {
  const dx=bridgeSlope(z);
  const scale=Math.hypot(1,dx);
  return {x:1/scale,z:-dx/scale};
}
// Los carriles son desplazamientos perpendiculares del mismo eje. Se invierte
// su Z para mantener el contrato de rutas expresadas en coordenadas del mundo.
export function busPathX(z,laneX=78.5) {
  if(z<=BUS_DETOUR.z0-5 || z>=BUS_DETOUR.z1+5) return laneX;
  const offset=laneX-75;
  let lo=z-10,hi=z+10;
  // La normal de bridgeNormal sin crear objetos ni llamar a Math.hypot: esto corre muchas veces por cuadro.
  for(let i=0;i<28;i++) {
    const t=(lo+hi)/2, dx=bridgeSlope(t);
    if(t-dx/Math.sqrt(1+dx*dx)*offset<z)lo=t;else hi=t;
  }
  const t=(lo+hi)/2, dx=bridgeSlope(t);
  return bridgeCenter(t)+1/Math.sqrt(1+dx*dx)*offset;
}
export function busHeading(z,laneX=78.5) {
  const dx=busPathX(z-.01,laneX)-busPathX(z+.01,laneX),scale=Math.hypot(dx,.02);
  return {x:dx/scale,z:-.02/scale};
}
export function busLaneSpread() {return 0;}
export function southBusPathX(z,laneX=71.5) {return busPathX(z,laneX);}

export function paintColpatria(map) {
  // Reserva el volumen barrido por el bus completo, también en las curvas.
  for (let z = BUS_DETOUR.z0; z <= BUS_DETOUR.z1; z += .4) {
    const x = busPathX(z), h = busHeading(z);
    for (let along = -9.2; along <= 9.2; along += .8) for (let side = -3; side <= 3; side += .5) {
      const tx = Math.round((x + h.x * along - h.z * side) / 2);
      const tz = Math.round((z + h.z * along + h.x * side) / 2);
      if (map[tz][tx] !== 'road') map[tz][tx] = 'busway';
    }
  }
  for (let z = 78; z <= 90; z++) for (let x = 35; x <= 46; x++) map[z][x] = 'colpatria';
  for (let z = 80; z <= 88; z++) for (let x = 47; x <= 51; x++) map[z][x] = 'colpatriaAnnex';
}

/** Conjunto estilizado: torre ancha, zócalo acristalado y volumen comercial gris. */
export function buildColpatria({ createSign = null } = {}) {
  const group = new THREE.Group(); group.name = 'Torre Colpatria';
  const stone = vestirNervios(new THREE.MeshStandardMaterial({ color: '#c1beb0', roughness: .87 }));
  const grey = new THREE.MeshStandardMaterial({ color: '#a9aaa5', roughness: .95 });
  const glass = new THREE.MeshStandardMaterial({ color: '#26353b', roughness: .32, metalness: .28 });
  const frame = new THREE.MeshStandardMaterial({ color: '#505b60', roughness: .65 });
  const box = (w, h, d, x, y, z, material, name = '') => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z); mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); return mesh;
  };
  const { x, z, width: w, depth: d, height } = COLPATRIA;
  // El cuerpo es de franjas verticales de concreto y vidrio: los vanos caen entre los nervios.
  vestirFachada(box(w, height - 2, d, x, (height - 2) / 2, z, glass, 'Cuerpo de la torre').geometry, w, height - 2, d, { vanosX: 8, vanosZ: 9 });
  box(w - 1.5, 2, d - 1.5, x, height - 1, z, stone, 'Coronación');
  // Las franjas de luz son grises de día y solo toman color al encenderse.
  const lights = ['#e52a32', '#134bff', '#ffcc32'].map(color => new THREE.MeshStandardMaterial({
    color: '#5c5f60', emissive: color, emissiveIntensity: 1.8, roughness: .5
  }));
  vestirVidrio(glass, lights);
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 8; i++) {
      const fx = x - w / 2 + .4 + i * (w - .8) / 8;
      box(.72, 110, .48, fx, 55, z + side * d / 2, stone, 'Costilla vertical');
      for (const [index, y, h] of [[0, 25, 38], [1, 58, 28], [2, 91, 38]])
        box(.11, h, .04, fx, y, z + side * (d / 2 + .25), lights[index]);
    }
    for (let i = 0; i <= 9; i++) {
      const fz = z - d / 2 + .4 + i * (d - .8) / 9;
      box(.48, 110, .72, x + side * w / 2, 55, fz, stone, 'Costilla vertical');
      for (const [index, y, h] of [[0, 25, 38], [1, 58, 28], [2, 91, 38]])
        box(.04, h, .11, x + side * (w / 2 + .25), y, fz, lights[index]);
    }
    // Travesaños entre pisos: proporcionan escala al vidrio, incluso desde la calle.
    for (let y = 5; y < 110; y += 3) {
      box(w, .16, .05, x, y, z + side * (d / 2 + .03), frame);
      box(.05, .16, d, x + side * (w / 2 + .03), y, z, frame);
    }
  }
  // Acceso norte: marquesina, vestíbulo de vidrio oscuro entre las costillas y una puerta en cada uno de los dos
  // vanos del centro. El vestíbulo lee de la fachada una muestra propia: vidrio oscuro y, de noche, luz tibia tenue.
  box(8, .3, 1.6, x, 4.3, z - d / 2 - .3, stone, 'Marquesina de acceso').userData.rainCover = true;
  const vano = (w - .8) / 8 - .72, puerta = side => box(vano, .12, .1, x + side * (w - .8) / 16, 2.5, z - d / 2 - .14, frame, 'Dintel de puerta');
  puerta(-1);
  const vestibulo = box(w - .8, 4.9, .04, x, 2.45, z - d / 2 - .1, glass, 'Vestíbulo de acceso');
  const muestra = fachadaDeTorre()?.vestibulo;
  if (muestra) {
    const { uv, position } = vestibulo.geometry.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, muestra.u, position.getY(i) < 0 ? muestra.pie : muestra.cabeza);
  }
  puerta(1);
  const a = COLPATRIA_ANNEX;
  const anexo = box(a.width, a.height, a.depth, a.x, a.height / 2, a.z, glass, 'Edificio anexo gris');
  vestirFachada(anexo.geometry, a.width, a.height, a.depth);
  // Del vidrio del anexo solo se ve la planta comercial, bajo los paneles: lee la misma muestra que el vestíbulo.
  if (muestra) {
    const { uv, position } = anexo.geometry.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, muestra.u, muestra.pie + (position.getY(i) + a.height / 2) / 5 * (muestra.cabeza - muestra.pie));
  }
  // El bloque ciego superior deja una planta comercial acristalada bajo columnas.
  box(a.width + .1, 17, a.depth + .1, a.x, 13.5, a.z, grey, 'Paneles grises del anexo');
  box(a.width + .25, .4, a.depth + .25, a.x, 22, a.z, stone);
  for (const fz of [160, 164, 168, 172, 176]) {
    box(.6, 5, .6, 103.15, 2.5, fz, stone, 'Columna del anexo');
    box(.06, 16.5, .08, 103.08, 13.4, fz, frame, 'Junta vertical');
  }
  for (const fx of [94, 98, 102]) box(.6, 5, .6, fx, 2.5, 158.85, stone, 'Columna del anexo');
  box(.15, .3, 18.4, 103.18, 3.55, a.z, stone);
  if (createSign) {
    // Los letreros reciben la luz de la escena; de noche se prenden tenues con las franjas.
    const sign = (title, sub, x, y, z, yaw, width) => {
      const geometry = new THREE.PlaneGeometry(width, width / 4);
      const map = createSign({ title, sub, bg: '#a9aaa5', fg: '#273137', border: false, w: 768, h: 192 });
      const material = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0, roughness: .8, metalness: 0 });
      material.onBeforeRender = () => {
        material.emissiveIntensity = THREE.MathUtils.clamp((lights[0].emissiveIntensity - .05) / 1.75, 0, 1) * .12;
      };
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z); mesh.rotation.y = yaw; mesh.receiveShadow = true; group.add(mesh);
    };
    // Sobre la marquesina y por delante de costillas, franjas y columnas. Los del anexo van a su cara norte,
    // la que da a la calle: la del oriente queda pegada a las casas de la manzana.
    sign('TORRE COLPATRIA', 'ACCESO PRINCIPAL', 81, 5.55, 154.6, Math.PI, 8);
    sign('TORRE COLPATRIA', 'EDIFICIO ANEXO', 98, 6.5, 158.9, Math.PI, 7);
    sign('LOCALES', 'CAFÉ · SERVICIOS', 98, 4.3, 158.5, Math.PI, 6);
  }
  group.userData.lightMaterials = lights;
  return group;
}
