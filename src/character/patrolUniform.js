import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Batch, addGeo, addGrid, tube } from '../world/bogota/carParts.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { PATCH, patrolUv } from './patrolFabricAtlas.js';
import { coatPatrolCloth, createPatrolCapMaterial } from './patrolTextile.js';

export const PATROL_COLORS = {
  uniforme: '#304b64',
  pantalon: '#23364b',
  gorra: '#254058',
  chaleco: '#283e54',
  chalecoConductor: '#23384e',
  cinta: '#d6ed69'
};

export const patrolSkinIndex = (index) => 1 + (index * 3 + 1) % 4;

let kitMaterial, capMaterial;
const capShapes = [];
const equipment = new Map();
const rgb = color => new THREE.Color(color).toArray();

function capGeometry(far) {
  const cap = new Batch({ colorSize: 3 });
  // Copa de seis paneles. El borde baja por detrás y la visera curva continúa por delante.
  // [altura, medio ancho, punta delantera, borde trasero], con respecto al hueso de cabeza.
  const rows = [
    [.100, .084, .144, -.082], [.106, .089, .147, -.090], [.116, .088, .147, -.091],
    [.132, .089, .146, -.090], [.154, .087, .144, -.088], [.175, .083, .140, -.085],
    [.193, .076, .130, -.075], [.209, .066, .110, -.063], [.220, .049, .084, -.047],
    [.228, .026, .064, -.027], [.232, .0001, .0221, .0219]
  ];
  const rings = far ? [0, 2, 4, 6, 8, 10] : rows.map((_, i) => i);
  const around = far ? 18 : 36, visorWidth = far ? 12 : 20, visorDepth = far ? 2 : 4;
  addGrid(cap, around, rings.length - 1, (i, j) => {
    const angle = (i / around - .5) * Math.PI * 2, front = Math.cos(angle);
    const [y, halfWidth, tip, back] = rows[rings[j]], bend = (1 - rings[j] / (rows.length - 1)) ** 2;
    return [Math.sin(angle) * halfWidth, y + .009 * front * bend, .022 + front * (front > 0 ? tip - .022 : .022 - back)];
  }, { mirror: false, out: [0, 0, 1], color: [1, 1, 1], uv: (u, v) => {
    const row = rings[Math.round(v * (rings.length - 1))];
    return patrolUv(PATCH.crown, u, (rows[row][0] - .100) / .132);
  } });
  const visorPoint = (i, j, face) => {
    const theta = (i / visorWidth - .5) * 2.25, outer = j / visorDepth;
    const x = Math.sin(theta) * (.081 + .015 * outer);
    const z = .023 + Math.cos(theta) * (.111 + .068 * outer);
    const y = .116 - .012 * outer - .019 * (x / .096) ** 2;
    return [x, y + face * .0022, z];
  };
  for (const face of [1, -1]) addGrid(cap, visorWidth, visorDepth, (i, j) => visorPoint(i, j, face), {
    mirror: false, out: [0, face, 0], color: face > 0 ? [1, 1, 1] : [.54, .60, .68],
    uv: (u, v) => patrolUv(PATCH.brim, u, v)
  });
  addGrid(cap, visorWidth, 1, (i, j) => visorPoint(i, visorDepth, j === 0 ? -1 : 1), {
    mirror: false, out: [0, 0, 1], color: [.58, .62, .68], uv: (u, v) => patrolUv(PATCH.brim, u, .45 + v * .03)
  });
  if (!far) addGeo(cap, new THREE.SphereGeometry(.004, 8, 4), {
    position: [0, .231, .022], color: [.80, .85, .91], uv: () => patrolUv(PATCH.brim, .5, .5)
  });
  return cap.toGeometry('Gorra de patrulla');
}

// Cuello de pie abierto bajo la barbilla. Comparte lote con la pieza de la solapa
// porque ambos se mueven con el pecho, incluso cuando el agente gira la cabeza.
function addStandingCollar(batch) {
  // Pechera interior bajo el escote de la camisa. La curva se apoya en el
  // esternón y entra por detrás de las solapas al acercarse a los hombros.
  const facing = [
    [1.30, .057, .130], [1.335, .086, .117], [1.375, .095, .104],
    [1.408, .079, .095], [1.435, .065, .088], [1.449, .056, .085]
  ];
  const across = [-1, -.65, -.28, -.065, -.025, 0, .025, .065, .28, .65, 1];
  const fabric = rgb('#344d61'), seam = rgb('#263c50'), thread = rgb('#617381');
  addGrid(batch, across.length - 1, facing.length - 1, (i, j) => {
    const [y, width, z] = facing[j], u = across[i];
    return [u * width, y - .004 * u * u, z - .028 * u * u];
  }, { mirror: false, out: [0, 0, 1], color: u => {
    const edge = Math.abs(across[Math.round(u * (across.length - 1))]);
    return edge < .02 ? seam : edge < .04 ? thread : fabric;
  } });
  const rows = [
    [.094, .089, 1.403, '#263d51'], [.077, .076, 1.428, '#344d61'],
    [.069, .070, 1.453, '#354c60'], [.069, .070, 1.455, '#556876'],
    [.067, .068, 1.454, '#263b4c']
  ];
  const colors = rows.map(row => rgb(row[3]));
  addGrid(batch, 28, 4, (i, j) => {
    const angle = .10 + i / 28 * (Math.PI * 2 - .20), front = Math.cos(angle);
    const [rx, rz, y] = rows[j];
    const opening = Math.max(0, front) ** 4;
    const corner = Math.max(0, 1 - Math.min(i, 28 - i) / 1.5);
    return [Math.sin(angle) * rx, y - opening * .013 - corner * (j / 4) ** 2 * .014, .012 + front * rz];
  }, { mirror: false, out: [0, 0, -1], color: (_, v) => colors[Math.round(v * 4)] });
}

function fieldEquipment(kind) {
  if (equipment.has(kind)) return equipment.get(kind);
  const detail = new Batch({ uv: false, colorSize: 3 });
  const box = (size, center, round, color) => addGeo(detail, round ? new RoundedBoxGeometry(...size, 1, round) : new THREE.BoxGeometry(...size), {
    position: center, color: rgb(color)
  });
  let name;
  if (kind !== 'pouch') addStandingCollar(detail);
  if (kind === 'radio') {
    name = 'Radio al pecho';
    box([.052, .091, .036], [.101, 1.270, .140], .006, '#282c28');
    box([.034, .018, .004], [.101, 1.289, .159], 0, '#626c60');
    for (const y of [1.272, 1.266, 1.260]) box([.034, .0027, .002], [.101, y, .159], 0, '#101510');
    tube(detail, [.119, 1.310, .135], [.132, 1.389, .084], .0039, 7, { color: rgb('#222720') });
    tube(detail, [.088, 1.310, .136], [.088, 1.323, .135], .006, 9, { color: rgb('#343a34') });
  } else if (kind === 'microfono') {
    name = 'Micrófono de solapa';
    box([.043, .061, .024], [.104, 1.299, .124], .006, '#282f2a');
    for (const y of [1.307, 1.301, 1.295]) box([.025, .0028, .002], [.104, y, .137], 0, '#111611');
    box([.011, .009, .004], [.104, 1.286, .137], .001, '#455348');
  } else {
    name = 'Funda en el cinturón';
    box([.071, .096, .037], [-.140, .949, .111], .009, '#282f2a');
    box([.068, .042, .008], [-.140, .973, .135], .004, '#39413b');
    box([.016, .035, .007], [-.140, .945, .136], 0, '#222822');
  }
  const geometry = detail.toGeometry(name);
  equipment.set(kind, geometry);
  return geometry;
}

/** Accesorios en metros de la camisa en reposo, ajustados a su hueso por la inversa de la pose de enlace. */
function putOnBone(clothing, joint, geometry) {
  const { skeleton, bindMatrix, castShadow } = clothing;
  const index = skeleton.bones.findIndex(bone => bone.name.endsWith(joint));
  if (index < 0) return;
  const part = new THREE.Mesh(geometry, kitMaterial);
  part.name = geometry.name;
  part.castShadow = castShadow;
  part.receiveShadow = true;
  part.applyMatrix4(new THREE.Matrix4().multiplyMatrices(skeleton.boneInverses[index], bindMatrix));
  skeleton.bones[index].add(part);
}

export function dressPatrolOfficer(character, role) {
  const group = character?.group;
  const cap = group?.getObjectByName('prop-gorra');
  if (!cap || cap.userData.patrulla) return;
  const clothing = group.getObjectByName('personajemale_casualsuit01');
  if (!clothing?.isSkinnedMesh) return;
  const driver = role === 'conductor';
  coatPatrolCloth(clothing.material, driver ? PATROL_COLORS.chalecoConductor : PATROL_COLORS.chaleco, PATROL_COLORS.cinta);
  const boots = group.getObjectByName('personajetoigo_ankle_boots_male');
  boots?.material.color.set('#91a3b2');

  kitMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .89 });
  kitMaterial.userData.shared = true;
  // El material y la geometría reducida se suman al modelo previo. Sus UUID no
  // adelantan la secuencia aleatoria con la que se forman las calles y sus vecinos.
  capMaterial ??= withVisualRandom(createPatrolCapMaterial);
  capShapes[0] ??= capGeometry(false);
  const far = !clothing.castShadow;
  const capShape = far ? (capShapes[1] ??= withVisualRandom(() => capGeometry(true))) : capShapes[0];
  const mesh = new THREE.Mesh(capShape, capMaterial);
  mesh.name = capShape.name;
  mesh.castShadow = clothing.castShadow;
  mesh.receiveShadow = true;
  const oldMaterials = new Set(cap.children.map(child => child.material));
  for (const material of oldMaterials) material.dispose();
  cap.clear();
  cap.add(mesh);
  cap.userData.patrulla = true;
  // El gesto de radio lleva la mano a la solapa izquierda.
  putOnBone(clothing, 'Spine2', fieldEquipment(driver ? 'microfono' : 'radio'));
  if (driver) putOnBone(clothing, 'Hips', fieldEquipment('pouch'));
}
