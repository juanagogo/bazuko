// src/character/streetMaterials.js
// Materiales de calle de todos los personajes realistas, jugador y peatones, modelo completo y liviano:
// piel curtida, mugre, ropa recoloreada por persona y lluvia. Las marcas se calculan en coordenadas de
// reposo, así que siguen a la superficie al animar, y los programas se comparten entre personas.
import * as THREE from 'three';
import { chainSunField } from '../world/bogota/SunFieldShader.js';
import { finishEyes } from './eyeFinish.js';
import { markSurfaceRelief } from './surfaceRelief.js';
import { fitShortBeard } from './shortBeard.js';
import { SKIN_ALBEDO } from './look.js';
import { CIVIL_FABRIC, CIVIL_FABRIC_SHADE, CIVIL_SHOES, KNIT_FINISH } from './civilianFinish.js';
import { SKIN_FINISH, SKIN_LIGHT } from './skinFinish.js';
import { closeJacketShirt, JACKET_FINISH } from './jacketFinish.js';
import { fitShirtWaist } from './shirtWaist.js';
import { BEARD_FINISH, HAIR_FINISH } from './weathering.js';
import { WORKWEAR } from './workwear.js';
import { RECYCLER_VEST_CLOTH, RECYCLER_VEST_FIT } from './recyclerVest.js';

export { SKIN_ALBEDO };

const KINDS = new Set(['skin', 'fabric', 'shoes', 'hair', 'beard', 'eyes']);

// El entorno y los peatones siguen el pavimento. El protagonista trae su
// propia humedad, que depende de cuánta lluvia le cayó y cuánto se ha secado.
export const streetWetness = { value: 0 };
const NO_SPLASH = { value: new THREE.Vector2() };

// Color lineal medio de la textura de piel de cada cuerpo (medido sobre sus triángulos): en toda la
// piel y solo en la cara, que en estas texturas es más oscura y rojiza que los brazos.
const SKIN_TEXTURES = {
  'hombre-joven': { todo: [.702, .369, .234], cara: [.697, .304, .185] },
  'hombre-adulto': { todo: [.599, .349, .231], cara: [.543, .243, .15] },
  'hombre-mayor': { todo: [.78, .463, .288], cara: [.61, .261, .152] },
  'mujer-joven': { todo: [.638, .37, .251], cara: [.611, .287, .188] },
  'mujer-adulta': { todo: [.64, .383, .259], cara: [.541, .249, .163] },
  'mujer-mayor': { todo: [.685, .445, .329], cara: [.523, .259, .185] }
};
const FACE_MATCH = .7; // cuánto se acerca la cara al color de los brazos

// Altura y profundidad de la boca, altura de la ceja y madurez de la piel.
// Las tres distancias se miden desde el centro de los ojos en reposo.
const FACE_PROFILE = {
  'hombre-joven': new THREE.Vector4(-.0425, .014, .0048, 0),
  'hombre-adulto': new THREE.Vector4(-.043, .013, .0045, .44),
  'hombre-mayor': new THREE.Vector4(-.0436, .011, .0041, 1),
  'mujer-joven': new THREE.Vector4(-.0395, .016, .0059, 0),
  'mujer-adulta': new THREE.Vector4(-.0396, .016, .0058, .4),
  'mujer-mayor': new THREE.Vector4(-.0397, .015, .0058, 1)
};

/** Color del material de piel para que la textura de ese cuerpo dé en promedio el tono de la paleta. */
export function streetSkinColor(tone, bodyId, target = new THREE.Color()) {
  const albedo = SKIN_ALBEDO[tone] ?? SKIN_ALBEDO[2];
  const { todo } = SKIN_TEXTURES[bodyId] ?? SKIN_TEXTURES['hombre-adulto'];
  return target.setRGB(albedo[0] / todo[0], albedo[1] / todo[1], albedo[2] / todo[2]);
}

/** Corrección de la cara de ese cuerpo, que se funde con el cuello en el shader. */
export function streetFaceTint(bodyId) {
  const { todo, cara } = SKIN_TEXTURES[bodyId] ?? SKIN_TEXTURES['hombre-adulto'];
  return new THREE.Vector3(...todo.map((value, i) => (value / cara[i]) ** FACE_MATCH));
}

// Una prenda trae camisa y pantalón en el mismo archivo. Se separan por islas de la malla, no con un
// plano: el dobladillo de una camisa queda por debajo de la pretina del pantalón que tapa, y un corte
// recto pintaría una franja de una prenda con el color de la otra.
// `cintura`: una isla con la altura media por debajo de esto, en fracción de la estatura, es de abajo.
// `arribaUV`: en el overol, lo de arriba es la camiseta (la isla cuyo centro de UV cae aquí) y todo lo
// demás es el overol, que entonces toma el color de abajo.
// `luz`: luminancia lineal media de la textura en cada zona [arriba, abajo], medida sobre los triángulos.
// `metePretina`: el saco cae más justo que el resto y el pantalón ancho se le sale por la cadera.
export const GARMENTS = {
  chaqueta: { cintura: .45, luz: [.051, .125] },
  rayas: { cintura: .45, luz: [.045, .125] },
  camisa: { cintura: .45, luz: [.065, .073] },
  buzo: { cintura: .45, luz: [.095, .125] },
  camiseta: { cintura: .45, luz: [.622, .125] },
  overol: { arribaUV: [.3, .03, .7, .35], luz: [1, .28] },
  blusa: { cintura: .45, luz: [.093, .131] },
  short: { cintura: .6, luz: [.093, .184], piernasAlAire: true },
  sudadera: { cintura: .45, luz: [.097, .057] },
  rota: { cintura: .45, luz: [.93, .014] },
  saco: { cintura: .45, luz: [.083, .014], metePretina: true }
};

// Margen de la tela sobre el cuerpo, en fracción de la estatura: tapa la piel que se asoma por lo justo.
// El pantalón suelto queda debajo de la camisa que le cae encima: su pretina se baja lo que la camisa
// tapa y, con `metePretina`, se mete hacia adentro en el último tramo para no atravesarla en la cadera.
const CLOTH_MARGIN = .0028, UNDER_MARGIN = .001, UNDER_LAYER = /pants/i, UNDER_TRIM = .023, UNDER_TUCK = [.05, .006];

const PATTERNS = { liso: 0, rayas: 1, franela: 2 };
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
export const isStreetColor = value => typeof value === 'string' && HEX_COLOR.test(value);

/** `look.real.tonos` válido o null: sin él, o con un color roto, la prenda conserva su textura. */
export function normalizeTonos(raw) {
  if (!raw || !isStreetColor(raw.arriba) || !isStreetColor(raw.abajo)) return null;
  const patron = Object.hasOwn(PATTERNS, raw.patron ?? '') ? raw.patron : 'liso';
  const tonos = { arriba: raw.arriba, abajo: raw.abajo, patron, patronColor: isStreetColor(raw.patronColor) ? raw.patronColor : raw.abajo };
  if (isStreetColor(raw.calzado)) tonos.calzado = raw.calzado;
  return tonos;
}

/** La misma apariencia conserva sus zonas de desgaste al vestirse o volver a cargar. */
export function streetMaterialSeed(look = {}) {
  const { sexo = 'hombre', edad = 'adulto', talla } = look.real ?? {};
  const identity = [look.nombre ?? '', look.piel ?? 2, sexo, edad, talla?.alto, talla?.ancho].join('|');
  let hash = 2166136261;
  for (const char of identity) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % 10000 / 137;
}

/** Marco común congelado ANTES de animar. Las marcas se deforman con la superficie. */
export function createStreetFrame(root, bones, bodyMesh) {
  root.updateMatrixWorld(true);
  const rootInverse = root.matrixWorld.clone().invert();
  const bounds = new THREE.Box3();
  if (bodyMesh?.geometry?.attributes.position) {
    const localBounds = new THREE.Box3().setFromBufferAttribute(bodyMesh.geometry.attributes.position);
    bounds.copy(localBounds).applyMatrix4(rootInverse.clone().multiply(bodyMesh.matrixWorld));
  } else bounds.set(new THREE.Vector3(-.5, 0, -.1), new THREE.Vector3(.5, 1.7, .3));
  const height = Math.max(.5, bounds.max.y - bounds.min.y);
  const centerX = (bounds.max.x + bounds.min.x) * .5;
  const worldToNormalized = new THREE.Matrix4().makeScale(1 / height, 1 / height, 1 / height)
    .multiply(new THREE.Matrix4().makeTranslation(-centerX, -bounds.min.y, 0)).multiply(rootInverse);
  const landmark = (suffix, fallback) => {
    const bone = [...bones.values()].find(item => item.name.endsWith(suffix));
    return bone ? bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(worldToNormalized) : new THREE.Vector3(...fallback);
  };
  const eyes = new THREE.Box3();
  root.traverse(mesh => {
    if (!mesh.isMesh || !/(?:low-poly|eyes?)(?:_|\.|$)/i.test(mesh.name) || /eyebrow|eyelash/i.test(mesh.name)) return;
    if (!mesh.geometry?.attributes.position) return;
    const localBounds = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position);
    eyes.union(localBounds.applyMatrix4(worldToNormalized.clone().multiply(mesh.matrixWorld)));
  });
  const eyeCenter = eyes.isEmpty() ? new THREE.Vector3(0, .933, .075) : eyes.getCenter(new THREE.Vector3());
  const eyeWidth = eyes.isEmpty() ? .052 : eyes.max.x - eyes.min.x;
  // Hombro y dirección del brazo: las rayas de una manga le dan la vuelta al brazo, no van a lo largo.
  const shoulder = landmark('LeftArm', [.105, .8, .007]);
  const elbow = landmark('LeftForeArm', [.2, .69, .01]);
  const armDir = new THREE.Vector2(elbow.x - shoulder.x, elbow.y - shoulder.y).normalize();
  return {
    worldToNormalized, height, skinGeometry: bodyMesh?.geometry,
    hygieneDirt: { value: 0 }, miradaIris: { value: new THREE.Vector2() },
    // El iris queda a un tercio del ancho conjunto desde el eje de la nariz en los seis cuerpos.
    eyes: new THREE.Vector4(eyeCenter.x, eyeCenter.y, eyeCenter.z, eyeWidth * .335),
    arm: new THREE.Vector4(shoulder.x, shoulder.y, armDir.x, armDir.y),
    leftHand: landmark('LeftHand', [.28, .6, .02]), rightHand: landmark('RightHand', [-.28, .6, .02]),
    leftElbow: landmark('LeftForeArm', [.22, .73, 0]), rightElbow: landmark('RightForeArm', [-.22, .73, 0]),
    leftKnee: landmark('LeftLeg', [.06, .27, .015]), rightKnee: landmark('RightLeg', [-.06, .27, .015])
  };
}

/**
 * Las islas de UV son los componentes conexos de la malla: sus vértices están partidos en las costuras.
 * Devuelve la isla de cada vértice y sus medidas en coordenadas de reposo.
 */
function meshIslands(geometry, restMatrix) {
  const { index, attributes: { position, uv } } = geometry;
  const parent = Int32Array.from({ length: position.count }, (_, i) => i);
  const find = i => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < index.count; i += 3) {
    const a = find(index.getX(i));
    parent[find(index.getX(i + 1))] = a;
    parent[find(index.getX(i + 2))] = a;
  }
  const islands = new Map(), m = restMatrix.elements, vertex = new Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const root = find(i);
    let island = islands.get(root);
    if (!island) islands.set(root, island = { count: 0, y: 0, minY: Infinity, maxY: -Infinity, u: 0, v: 0 });
    const y = m[1] * position.getX(i) + m[5] * position.getY(i) + m[9] * position.getZ(i) + m[13];
    island.count++;
    island.y += y;
    island.minY = Math.min(island.minY, y);
    island.maxY = Math.max(island.maxY, y);
    if (uv) { island.u += uv.getX(i); island.v += uv.getY(i); }
    vertex[i] = island;
  }
  return vertex;
}

/** Marca una vez, en la geometría compartida de la prenda, cuáles islas van con el color de abajo. */
export function markGarmentZones(geometry, restMatrix, garment) {
  if (geometry.attributes.streetZone || !geometry.index) return;
  const { arribaUV: top, cintura = 0 } = garment;
  const below = island => {
    const u = island.u / island.count, v = island.v / island.count;
    return top ? !(u >= top[0] && v >= top[1] && u <= top[2] && v <= top[3]) : island.y / island.count < cintura;
  };
  const zone = Uint8Array.from(meshIslands(geometry, restMatrix), island => below(island) ? 255 : 0);
  geometry.setAttribute('streetZone', new THREE.BufferAttribute(zone, 1, true));
}

// Los bordes abiertos de la malla de pelo siguen la frente y las patillas.
// Se excluyen las láminas sueltas y la costura entre las dos mitades del UV.
function markHairline(geometry, rest, eyes, scalp) {
  if (geometry.attributes.streetRoot || !geometry.index) return;
  const { position } = geometry.attributes, index = geometry.index.array;
  const roots = new Uint8Array(position.count);
  geometry.setAttribute('streetRoot', new THREE.BufferAttribute(roots, 1, true));
  if (!scalp) return;
  const islands = meshIslands(geometry, rest), border = new Set();
  const local = new THREE.Vector3(), edge = new THREE.Vector3();
  for (let i = 0; i < index.length; i += 3) {
    if (islands[index[i]].count < 100) continue;
    for (let j = 0; j < 3; j++) {
      const a = index[i + j], b = index[i + (j + 1) % 3];
      const key = Math.min(a, b) * position.count + Math.max(a, b);
      if (!border.delete(key)) border.add(key);
    }
  }
  const rim = [];
  for (const key of border) {
    local.fromBufferAttribute(position, Math.floor(key / position.count)).applyMatrix4(rest);
    edge.fromBufferAttribute(position, key % position.count).applyMatrix4(rest);
    if (local.z < eyes.z - .042 || local.y < eyes.y - .022 || local.y > eyes.y + .045) continue;
    if (local.distanceToSquared(edge) < 1e-12) continue;
    if (Math.max(Math.abs(local.x), Math.abs(edge.x)) < .004 && Math.abs(local.y - edge.y) > .001) continue;
    rim.push(new THREE.Line3(local.clone(), edge.clone()));
  }
  for (let i = 0; i < roots.length; i++) {
    if (islands[i].count < 100) continue;
    local.fromBufferAttribute(position, i).applyMatrix4(rest);
    // En los cortes bajos el borde de la nuca queda a la vista bajo el
    // gorro. La curva asciende hacia las orejas. No difuminar las melenas.
    const bottom = islands[i].minY;
    if (bottom > eyes.y - .062 && bottom < eyes.y - .023 && local.z < eyes.z - .058 &&
        local.y < eyes.y - .016 && Math.abs(local.x) < .036) {
      const height = local.y - bottom - 10 * local.x * local.x;
      roots[i] = Math.round(207 * THREE.MathUtils.clamp(1 - height / .015, 0, 1));
      continue;
    }
    if (local.z < eyes.z - .054 || local.y < eyes.y - .028 || local.y > eyes.y + .052) continue;
    let distance = .0064 ** 2;
    for (const segment of rim) distance = Math.min(distance, segment.closestPointToPoint(local, true, edge).distanceToSquared(local));
    roots[i] = Math.round(255 * (1 - Math.sqrt(distance) / .0064));
  }
}

const trimmed = new WeakMap();
/** Versión de una geometría compartida sin ciertas islas; sigue siendo una sola por pieza. */
function withoutIslands(geometry, restMatrix, isDropped) {
  if (trimmed.has(geometry)) return trimmed.get(geometry);
  let result = geometry;
  if (geometry.index) {
    const islands = meshIslands(geometry, restMatrix), { index } = geometry, kept = [];
    for (let i = 0; i < index.count; i += 3) {
      if (!isDropped(islands[index.getX(i)])) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
    }
    if (kept.length < index.count) {
      result = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(geometry.attributes)) result.setAttribute(name, attribute);
      result.setIndex(kept);
    }
  }
  trimmed.set(geometry, result);
  return result;
}

/**
 * Tenis y zapatos traen medias hasta media canilla, que atraviesan cualquier pantalón al que no le
 * caben. Debajo de un pantalón largo no se ven: la media empieza por encima de la suela y sube mucho
 * más que la boca del zapato.
 */
export const shoesWithoutSocks = (geometry, restMatrix) =>
  withoutIslands(geometry, restMatrix, island => island.minY > .012 && island.maxY > .09);

/** El pelo crespo trae, sobre sus dos capas, cuadritos sueltos que de cerca forman una malla: se quitan. */
export const curlsWithoutCards = (geometry, restMatrix) =>
  withoutIslands(geometry, restMatrix, island => island.count < 16);

const COMMON = /* glsl */ `
uniform float uStreetWear;
uniform float uStreetHygiene;
uniform float uStreetSeed;
uniform float uStreetWet;
uniform float uStreetStubble;
uniform float uStreetCurl;
uniform float uStreetCurlRelief;
uniform vec3 uStreetFaceTint;
uniform vec4 uStreetBrows;
uniform vec4 uStreetEyes;
uniform vec4 uStreetArm;
uniform vec3 uStreetLeftHand;
uniform vec3 uStreetRightHand;
uniform vec3 uStreetLeftElbow;
uniform vec3 uStreetRightElbow;
uniform vec3 uStreetLeftKnee;
uniform vec3 uStreetRightKnee;
uniform float uStreetTint;
uniform float uStreetPattern;
uniform vec3 uStreetTop;
uniform vec3 uStreetBottom;
uniform vec3 uStreetPatternColor;
uniform vec2 uStreetLight;
uniform float uStreetCivil;
uniform vec4 uStreetUpperCloth;
uniform vec3 uStreetLowerCloth;
uniform vec3 uStreetShoeFinish;
uniform vec3 uStreetRubber;
varying vec3 vStreetRest;
float streetHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float streetNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(streetHash(i), streetHash(i + vec2(1.0, 0.0)), f.x),
    mix(streetHash(i + vec2(0.0, 1.0)), streetHash(i + vec2(1.0)), f.x), f.y);
}
float streetPatch(vec3 p) {
  vec2 q = vec2(p.x * 31.0 + p.z * 17.0, p.y * 37.0) + uStreetSeed;
  return (streetNoise(q) * 2.0 + streetNoise(q * 2.03 + 7.0)) / 3.0;
}
float streetSpot(vec3 p, vec3 center, vec3 radius) {
  vec3 d = (p - center) / radius;
  return 1.0 - smoothstep(0.25, 1.0, dot(d, d));
}
float streetPair(vec3 p, vec3 a, vec3 b, float radius) {
  return max(streetSpot(p, a, vec3(radius)), streetSpot(p, b, vec3(radius)));
}
// Desplegar ambas mejillas hacia fuera, sin comprimir el grano en rayas al
// llegar al perfil. Una coordenada continua entre barba, mandíbula y cuello.
float streetCheekU(vec3 local) {
  return local.x + clamp(51. * local.x, -1., 1.) * .82 * (.052 - abs(local.z + .04));
}
// Onda cuadrada con el borde suavizado: s en periodos, w el ancho de un píxel en periodos. De lejos
// se funde con su promedio en vez de vibrar.
float streetStripe(float s, float duty, float w) {
  float wave = abs(fract(s) - .5) * 2.;
  return mix(smoothstep(duty - w * 2., duty + w * 2., wave), 1. - duty, smoothstep(.22, .6, w));
}
`;

// El salpique queda pegado al tejido y conserva el lado al girar o cruzar
// las piernas. Aprovechar el grano de la prenda para romper el borde del
// agua y separar gotas por encima de la mancha, sin otro mapa de ruido.
const WHEEL_SPLASH = /* glsl */ `
uniform vec2 uStreetSplash;
float streetSplash(vec3 p, float grain) {
  if (max(uStreetSplash.x, uStreetSplash.y) <= 0.) return 0.;
  float pixel = length(fwidth(p));
  float amount = p.x > 0. ? uStreetSplash.x : uStreetSplash.y;
  if (amount <= 0. || p.y >= .42) return 0.;
  float outside = smoothstep(.018, .088, abs(p.x));
  float edge = .13 + .095 * amount + .065 * outside + .25 * (grain - .5);
  float spray = 1. - smoothstep(edge - .026, edge + .024, p.y);
  float drops = .85 * smoothstep(.56, .69, grain);
  // Gotas sueltas en el borde, cada una con centro y tamaño distintos.
  // Cuando la pierna ocupa unos pocos píxeles solo queda la mancha grande.
  if (p.y > .11 && pixel < .01) {
    vec2 grid = vec2(p.x * 66. + p.z * 51. + p.y * 14., p.y * 54. - p.z * 19.) + uStreetSeed;
    float h = streetHash(floor(grid));
    vec2 center = .5 + .36 * (fract(h * vec2(19., 37.)) - .5);
    float radius = .13 + .12 * fract(h * 13.);
    float drop = 1. - smoothstep(radius - .08, radius + .08, length(fract(grid) - center));
    drops = max(drops, drop * step(.68, h) * (1. - smoothstep(.004, .01, pixel)));
  }
  drops *= 1. - smoothstep(.29, .42, p.y);
  float patchy = .47 + .53 * smoothstep(.31, .58, grain);
  return amount * (.44 + .56 * outside) * mix(drops, patchy, spray);
}
`;

const SURFACES = {
  skin: /* glsl */ `
    ${SKIN_FINISH}
    // En la pantorrilla descubierta se nota más el brillo que el cambio de color.
    float splash = streetSplash(p, surfaceNoise);
    diffuseColor.rgb *= 1. - splash * .105;
    streetRoughness *= 1. - splash * .36;
  `,
  fabric: /* glsl */ `
    #ifdef USE_MAP
    if (uStreetClothUniform > .5) {
      // El uniforme ya lleva su color en diffuse. El atlas aporta luz RELATIVA por pieza:
      // multiplicar dos colores oscuros volvía idénticos el buzo, los puños y el jean.
      float meanLight = mix(uStreetLight.x, uStreetLight.y, step(.5, vStreetZone));
      float clothLight = dot(sampledDiffuseColor.rgb, vec3(.2126, .7152, .0722)) / meanLight;
      diffuseColor.rgb = diffuse * clamp(2. * clothLight / (1. + clothLight), .36, 1.6);
    }
    #endif
    if (uStreetTint > .5) {
      // Recoloreado por luminancia: la textura aporta pliegues, costuras y grano; el color es de la persona.
      float below = step(.5, vStreetZone);
      float shade = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)) / mix(uStreetLight.x, uStreetLight.y, below);
      // La textura del pantalón trae el asiento oscurecido: solo el desgaste lo justifica.
      float seat = streetSpot(p, vec3(0., .5, -.07), vec3(.2, .11, .1)) * below * (1. - uStreetWear);
      shade = mix(shade, max(shade, .95), seat * .85);
      vec3 tone = mix(uStreetTop, uStreetBottom, below);
      if (uStreetPattern > .5 && below < .5) {
        vec2 fromShoulder = vec2(abs(p.x) - uStreetArm.x, p.y - uStreetArm.y);
        float along = dot(fromShoulder, uStreetArm.zw);
        float across = fromShoulder.x * uStreetArm.w - fromShoulder.y * uStreetArm.z;
        float sleeve = step(0., along) * step(abs(across), .045);
        float height = mix(p.y, -along, sleeve);
        float pixel = max(length(dFdx(p)), length(dFdy(p)));
        if (uStreetPattern < 1.5) {
          float pitch = .03 * uStreetUpperCloth.w;
          tone = mix(tone, uStreetPatternColor, streetStripe(height / pitch, .52, pixel / pitch));
        } else {
          // Franela: bandas anchas que se cruzan y una línea fina clara, por las vueltas de cuerpo y manga.
          float around = sleeve > .5 ? atan(across, p.z - .01) * .032
            : p.x + sign(p.x) * smoothstep(0., .05, abs(p.x)) * max(0., .055 - abs(p.z - .005));
          float size = .062 * uStreetUpperCloth.w, w = pixel / size;
          float bands = streetStripe(height / size, .5, w) + streetStripe(around / size, .5, w);
          tone = mix(tone, uStreetPatternColor, bands * .44);
          float thin = max(streetStripe(height / size + .25, .9, w), streetStripe(around / size + .25, .9, w));
          tone = mix(tone, tone * .55 + .3, thin * .4);
        }
      }
      float fabricShade = mix(1., clamp(shade, .42, 1.55), .82);
      ${CIVIL_FABRIC_SHADE}
      diffuseColor.rgb = tone * fabricShade;
    }
    float cuffs = streetPair(p, uStreetLeftHand, uStreetRightHand, .075);
    float elbows = streetPair(p, uStreetLeftElbow, uStreetRightElbow, .08);
    float knees = streetPair(p, uStreetLeftKnee, uStreetRightKnee, .085);
    float hem = (1.0 - smoothstep(.065, .16, p.y));
    float abrasion = clamp(knees * .8 + elbows * .6 + cuffs * .55, 0.0, 1.0);
    float faded = abrasion * uStreetWear * (.45 + surfaceNoise * .35);
    float lum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum), .14 * uStreetWear);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * 1.1 + .01, faded * .42);
    float dust = (hem * .7 + cuffs * .36) * min(1., uStreetWear + uStreetHygiene) * smoothstep(.3, .78, surfaceNoise);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.16, .135, .105), dust * .40);
    // Manchas grandes de mugre: solo quien lleva mucho tiempo en la calle.
    float grime = smoothstep(.62, 1., uStreetWear);
    float stains = 0.;
    if (grime > 0.) {
      // Girado y torcido para que la cuadrícula del ruido no dibuje manchas rectangulares.
      vec2 big = vec2(p.x * 7.4 + p.y * 5.2 + p.z * 5., p.y * 9.1 - p.x * 6.) + uStreetSeed * 1.7;
      big += (streetNoise(big * 2.3) - .5) * .9;
      stains = smoothstep(.56, .76, streetNoise(big) * .72 + streetNoise(big * 2.7 + 3.) * .28) * grime;
      vec3 dirty = mix(diffuseColor.rgb, vec3(lum), .55) * vec3(.6, .54, .44) * (.7 + surfaceNoise * .5);
      diffuseColor.rgb = mix(diffuseColor.rgb, dirty, stains * .72);
    }
    streetRoughness = clamp(.88 + abrasion * .07 + dust * .06 + stains * .05 + (surfaceNoise - .5) * .035, .84, .99);
    float clothPixel = max(length(dFdx(p)), length(dFdy(p)));
    ${CIVIL_FABRIC}
    ${JACKET_FINISH}
    ${WORKWEAR}
    ${RECYCLER_VEST_CLOTH}
    float soiled = uStreetHygiene * (.32 + .62 * max(hem, abrasion)) * smoothstep(.22, .72, surfaceNoise);
    diffuseColor.rgb *= mix(vec3(1.), vec3(.58, .52, .48), soiled);
    // Los hombros y el bajo se empapan antes. El agua recién salpicada
    // deja una película más brillante incluso sobre un jean ya húmedo.
    float exposure = max(hem, smoothstep(.723, .825, p.y));
    float wet = clamp(uStreetWet * (.61 + .46 * exposure + .52 * surfaceNoise), 0., 1.);
    float splash = step(.5, vStreetZone) * streetSplash(p, surfaceNoise);
    diffuseColor.rgb *= (1. - wet * .44) * (1. - splash * (.61 - wet * .13));
    streetRoughness = clamp(streetRoughness * (1. - wet * .21) * (1. - splash * .39), .34, .99);
  `,
  shoes: /* glsl */ `
    float sole = 1.0 - smoothstep(.025, .065, p.y);
    float toe = smoothstep(.055, .115, p.z);
    float use = clamp(sole * .8 + toe * .55, 0.0, 1.0) * mix(uStreetWear, 1., uStreetHygiene);
    float lum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
    // El cuero se recolorea por luminancia con el tono de la persona: la textura solo aporta pliegues y costuras.
    if (uStreetTint > .5) {
      float leather = clamp(lum / uStreetLight.x, .12, 2.2);
      diffuseColor.rgb = uStreetTop * (.12 + .73 * leather + .24 * leather * leather);
      lum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
    } else if (uStreetLight.y > 0.) {
      // Preservar los parches claros y el calcetín del atlas al teñir los paneles del empeine.
      float panel = smoothstep(.006, .018, p.y) * (1. - smoothstep(.10, .20, p.y)) * (1. - smoothstep(.15, .38, lum));
      float light = clamp(lum / uStreetLight.x, .12, 2.5);
      diffuseColor.rgb = mix(diffuseColor.rgb, uStreetTop * (.15 + .86 * light), panel * uStreetLight.y);
      lum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
    }
    // El polvo de la calle les quita el color aunque no estén rotos.
    float canvas = step(.5, uStreetShoeFinish.z);
    float washed = .32 + uStreetWear * mix(.38, .18, canvas);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(1.04, .98, .9), washed) * (.92 - .26 * uStreetWear);
    // La tierra se adhiere menos al cuero liso. Conserva la sombra de la lengüeta.
    float dust = mix(.19 + surfaceNoise * .14, .041 + .16 * smoothstep(.29, .85, surfaceNoise), uStreetTint);
    dust *= mix(1., .29 + .68 * smoothstep(.38, .78, surfaceNoise), canvas);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19, .16, .12), use * dust);
    diffuseColor.rgb *= 1.0 + toe * .05;
    // La planta es caucho oscuro: con el pie en el aire, clara parece la planta de un pie descalzo.
    // La cara, medida en el cuerpo de pie, apunta hacia quien la ve: oscurece solo lo que se ve desde abajo, nunca el empeine.
    float underside = smoothstep(.7, .9, -normalize(cross(dFdx(p), dFdy(p))).y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.2126, .7152, .0722))) * vec3(.34, .32, .3), underside);
    streetRoughness = clamp(.82 + use * .12 + surfaceNoise * .035, .80, .98);
    ${CIVIL_SHOES}
    float splash = streetSplash(p, surfaceNoise);
    diffuseColor.rgb *= (1. - uStreetWet * .3) * (1. - splash * .36);
    streetRoughness = mix(streetRoughness, streetRoughness * .72, uStreetWet) * (1. - splash * .36);
  `,
  hair: HAIR_FINISH,
  beard: BEARD_FINISH
};

// Tono del zapato de cuero cuando la persona no trae el suyo, y luminancia media de su textura sobre el cuero.
const PLAIN_SHOE = '#33261d', SHOE_LIGHT = .11;
const BLACK = new THREE.Color(0);
const WHITE = new THREE.Color(0xffffff);
const NO_FACE_TINT = new THREE.Vector3(1, 1, 1);
const NO_WAIST = new THREE.Vector3(1e6, 1, 0);
const NO_CLOTH_FINISH = new THREE.Vector3();
const NO_UPPER_FINISH = new THREE.Vector4(0, 0, 0, 1);
const NO_SHOE_FINISH = new THREE.Vector3();
const NO_BROWS = new THREE.Vector4(0, 0, 0, 0);
const toneColor = hex => hex ? new THREE.Color(hex) : BLACK;

const FABRIC_VERTEX_DECLARATIONS = /* glsl */ `
attribute float streetZone;
varying float vStreetZone;
uniform float uStreetMargin;
uniform vec3 uStreetWaist;
uniform float uStreetRecyclerVest;
uniform vec4 uStreetArm;
${RECYCLER_VEST_FIT}
`;

const FABRIC_VERTEX = /* glsl */ `
vStreetZone = streetZone;
transformed += normal * (uStreetMargin - uStreetWaist.z * smoothstep(uStreetWaist.x - uStreetWaist.y, uStreetWaist.x, position.y));
transformed.y = min(transformed.y, uStreetWaist.x);
if (uStreetRecyclerVest > .5) {
  float edge = recyclerVestEdge(vStreetRest, uStreetArm.xy);
  float fold = 1. - smoothstep(-.019, .001, edge);
  transformed += normal * fold * mix(.006, .011, step(1.5, uStreetRecyclerVest));
}
`;

const FABRIC_FRAGMENT_DECLARATIONS = /* glsl */ `
varying float vStreetZone;
uniform float uStreetClothUniform;
uniform float uStreetJacket;
uniform float uStreetWorkwear;
uniform float uStreetRecyclerVest;
${RECYCLER_VEST_FIT}
`;

/**
 * Aplica sobre un material de instancia. Mapas/UV/alpha/geometría permanecen compartidos.
 * `stubble`, `faceTint` y `brows` son de la piel; `curl`, del pelo; `tonos` y `garment`, de la ropa que los recibe;
 * `leather` y `shoeTone`, del zapato de cuero, que nadie lleva del naranja de su textura.
 */
export function applyStreetMaterial(material, mesh, {
  kind, frame, clothingMoisture = null, wear = 2, seed = 0, detailTexture = null, stubble = 0, faceTint = null, brows = null, bodyId, iris, beardTone, curl = 0, curlRelief = 0,
  tonos = null, garment = null, clothUniform = false, leather = false, shoeTone = null, civilian = false, vecino = null, textiles = null, shoeFinish = null, workwear = 0, recyclerVest = 0
} = {}) {
  if (!KINDS.has(kind)) throw new Error(`Superficie de personaje desconocida: ${kind}`);
  material.metalness = 0;
  material.userData.streetSurface = kind;
  if (recyclerVest && kind === 'fabric') material.userData.chalecoReciclador = recyclerVest;
  if (kind === 'eyes') {
    material.roughness = .22;
    finishEyes(material, iris, frame?.miradaIris);
    return;
  }
  if (!frame?.worldToNormalized) throw new Error('El material necesita el marco de reposo del personaje.');
  const finish = civilian ? vecino : null;
  // El cuerpo se arma primero. Cejas lejanas, barba y mechones usan el mismo
  // matiz de la persona, nunca el color del material compartido de origen.
  if (kind === 'skin' && finish?.pelo) {
    const tint = frame.hairTint = new THREE.Color(finish.pelo).lerp(WHITE, .008);
    if (beardTone) beardTone = tint;
    if (brows) brows.set(tint.r, tint.g, tint.b, brows.w);
  }
  if ((kind === 'hair' || kind === 'beard') && frame.hairTint) material.color.copy(frame.hairTint);
  if (kind === 'fabric' && finish?.gorro && /knitted_hat_01|newsboy_cap/i.test(mesh.name)) material.color.set(finish.gorro);
  material.roughness = kind === 'skin' ? .8 : kind === 'hair' ? .74 : kind === 'beard' ? .80 : .9;
  if (kind === 'skin' && detailTexture && !material.normalMap) {
    material.normalMap = detailTexture;
    material.normalScale.set(.5, .5);
  }
  if (kind === 'skin') {
    const { cara } = SKIN_TEXTURES[bodyId] ?? SKIN_TEXTURES['hombre-adulto'];
    frame.scalp = new THREE.Vector3(cara[0] * material.color.r, cara[1] * material.color.g, cara[2] * material.color.b);
    if (faceTint) frame.scalp.multiply(faceTint);
  }
  mesh.updateWorldMatrix(true, false);
  const restMatrix = frame.worldToNormalized.clone().multiply(mesh.matrixWorld);
  const scruff = kind === 'beard' && /scruffy_beard/i.test(mesh.name);
  if (scruff) mesh.geometry = fitShortBeard(mesh.geometry, frame.skinGeometry, restMatrix, frame.eyes);
  if (garment === GARMENTS.chaqueta && /male_casualsuit05/i.test(mesh.name)) mesh.geometry = closeJacketShirt(mesh.geometry, restMatrix);
  if (kind === 'hair') markHairline(mesh.geometry, restMatrix, frame.eyes, !/eyebrow/i.test(mesh.name));
  const cloth = kind === 'fabric';
  const tinted = cloth && !!tonos && !!garment;
  const shoeColor = kind === 'shoes' && leather ? shoeTone ?? PLAIN_SHOE : null;
  const shoeDye = !leather && finish?.empeine && shoeFinish?.dye;
  const civilSurface = civilian && (kind === 'skin' || (kind === 'fabric' && textiles) || (kind === 'shoes' && shoeFinish));
  if (garment) markGarmentZones(mesh.geometry, restMatrix, garment);
  if (garment === GARMENTS.camiseta && /male_casualsuit06/i.test(mesh.name)) mesh.geometry = fitShirtWaist(mesh, restMatrix);
  const relief = kind === 'skin' || cloth;
  if (relief) markSurfaceRelief(mesh.geometry);
  const scale = restMatrix.getMaxScaleOnAxis();
  const underLayer = garment && UNDER_LAYER.test(mesh.name);
  const margin = garment ? (underLayer ? UNDER_MARGIN : CLOTH_MARGIN) / scale : 0;
  if (underLayer && !mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const waist = underLayer
    ? new THREE.Vector3(mesh.geometry.boundingBox.max.y - UNDER_TRIM / scale, UNDER_TUCK[0] / scale, garment.metePretina ? UNDER_TUCK[1] / scale : 0)
    : NO_WAIST;
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey?.() ?? '';
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    // Cada peatón viste varias piezas. Solo guardar los parámetros usados por
    // esta superficie, sin copiar colores de ropa ni articulaciones al pelo.
    const u = shader.uniforms;
    Object.assign(u, {
      uStreetRestMatrix: { value: restMatrix },
      uStreetSeed: { value: seed },
      uStreetWet: clothingMoisture?.wetUniform ?? streetWetness
    });
    if (kind === 'hair' || kind === 'beard' || kind === 'skin') u.uStreetEyes = { value: frame.eyes };
    if (kind === 'hair') Object.assign(u, {
      uStreetCurl: { value: curl },
      uStreetCurlRelief: { value: curlRelief },
      uStreetScalp: { value: frame.scalp ?? BLACK }
    });
    if (kind === 'beard') u.uStreetScruff = { value: scruff ? 1 : 0 };
    if (relief || kind === 'shoes') Object.assign(u, {
      uStreetSplash: clothingMoisture?.splashUniform ?? NO_SPLASH,
      uStreetWear: { value: THREE.MathUtils.clamp(wear / 2, 0, 1) },
      uStreetHygiene: frame.hygieneDirt,
      uStreetCivil: { value: civilSurface ? 1 : 0 }
    });
    if (relief) Object.assign(u, {
      uStreetLeftHand: { value: frame.leftHand },
      uStreetRightHand: { value: frame.rightHand },
      uStreetRecyclerVest: { value: recyclerVest }
    });
    if (kind === 'skin') Object.assign(u, {
      uStreetStubble: { value: stubble },
      uStreetFaceTint: { value: faceTint ?? NO_FACE_TINT },
      uStreetBrows: { value: brows ?? NO_BROWS },
      uStreetFaceProfile: { value: FACE_PROFILE[bodyId] ?? FACE_PROFILE['hombre-adulto'] },
      uStreetBeardTone: { value: beardTone ? new THREE.Vector4(beardTone.r, beardTone.g, beardTone.b, 1) : NO_BROWS }
    });
    if (cloth || kind === 'shoes') Object.assign(u, {
      uStreetTint: { value: tinted || shoeColor ? 1 : 0 },
      uStreetTop: { value: toneColor(shoeDye ? finish.empeine : shoeColor ?? (tinted && tonos.arriba)) },
      uStreetLight: { value: new THREE.Vector2(...(shoeDye || garment?.luz || [shoeColor ? SHOE_LIGHT : 1, 0])) }
    });
    if (kind === 'shoes') Object.assign(u, {
      uStreetShoeFinish: { value: shoeFinish ? new THREE.Vector3(shoeFinish.height, shoeFinish.roughness, shoeDye ? shoeFinish.atlas : 0) : NO_SHOE_FINISH },
      uStreetRubber: { value: toneColor(shoeDye ? finish.suela : shoeFinish?.rubber) }
    });
    if (cloth) Object.assign(u, {
      uStreetArm: { value: frame.arm },
      uStreetLeftElbow: { value: frame.leftElbow },
      uStreetRightElbow: { value: frame.rightElbow },
      uStreetLeftKnee: { value: frame.leftKnee },
      uStreetRightKnee: { value: frame.rightKnee },
      uStreetPattern: { value: tinted ? PATTERNS[tonos.patron] : 0 },
      uStreetBottom: { value: toneColor(tinted && tonos.abajo) },
      uStreetPatternColor: { value: toneColor(tinted && tonos.patronColor) },
      uStreetClothUniform: { value: clothUniform && garment ? 1 : 0 },
      uStreetJacket: { value: garment === GARMENTS.chaqueta && !clothUniform && !workwear && !recyclerVest ? 1 : 0 },
      uStreetWorkwear: { value: workwear },
      uStreetUpperCloth: { value: textiles ? new THREE.Vector4(...(KNIT_FINISH[finish?.tejido] ?? textiles[0]), finish?.escala ?? 1) : NO_UPPER_FINISH },
      uStreetLowerCloth: { value: textiles ? new THREE.Vector3(...textiles[1]) : NO_CLOTH_FINISH },
      uStreetMargin: { value: margin },
      uStreetWaist: { value: waist }
    });
    const reliefVarying = relief ? 'varying float vStreetRelief;' : '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform mat4 uStreetRestMatrix;
        varying vec3 vStreetRest;
        ${kind === 'hair' ? 'attribute float streetRoot; varying float vStreetRoot;' : ''}
        ${relief ? 'attribute float streetRelief;' + reliefVarying : ''}
        ${cloth ? FABRIC_VERTEX_DECLARATIONS : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vStreetRest = (uStreetRestMatrix * vec4(position, 1.0)).xyz;
        ${kind === 'hair' ? 'vStreetRoot = streetRoot;' : ''}
        ${relief ? 'vStreetRelief = streetRelief;' : ''}
        ${cloth ? FABRIC_VERTEX : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${COMMON}${reliefVarying}
        ${relief || kind === 'shoes' ? WHEEL_SPLASH : ''}
        ${kind === 'skin' ? 'uniform vec4 uStreetFaceProfile; uniform vec4 uStreetBeardTone;' : ''}
        ${kind === 'beard' ? 'uniform float uStreetScruff;' : ''}
        ${kind === 'hair' ? 'uniform vec3 uStreetScalp; varying float vStreetRoot;' : ''}
        ${cloth ? FABRIC_FRAGMENT_DECLARATIONS : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat streetRoughness = roughness;\nfloat streetHeight = 0.;\n{
        vec3 p = vStreetRest; float surfaceNoise = streetPatch(p);\n${SURFACES[kind]}\n}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= streetRoughness / max(roughness, .001);');
    if (kind === 'skin') shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${SKIN_LIGHT}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_NORMALMAP_TANGENTSPACE
          normal = normalize(mix(nonPerturbedNormal, normal, .48));
        #endif`);
    // Pelo y barba son láminas sueltas con la normal de la cabeza: las que quedan al revés no deben
    // apagarse como si les diera la espalda a la luz, o la coronilla se llena de parches negros.
    if (kind === 'hair' || kind === 'beard') shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    if (kind !== 'skin') shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Pendiente de la fibra en metros, en el marco de la superficie animada.
        {
          vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
          vec3 across = cross(dy, normal), along = cross(normal, dx);
          float area = dot(dx, across);
          vec3 gradient = dFdx(streetHeight) * across + dFdy(streetHeight) * along;
          normal = normalize(normal - sign(area) * gradient / max(abs(area), 1e-9));
        }`);
  };
  material.customProgramCacheKey = () => `${previousKey}|street:v9:${kind}`;
  chainSunField(material);
  material.needsUpdate = true;
}
