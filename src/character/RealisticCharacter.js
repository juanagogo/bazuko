// src/character/RealisticCharacter.js
// Personaje realista armado por piezas: cuerpo de MakeHuman/MPFB2 (esqueleto Mixamo) + pelo, barba,
// ropa y calzado exportados por tools/personaje/exportar_variantes.py, con animaciones Mixamo.
// Expone la misma interfaz que createCharacter(): { group, setLook, update }.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ACTIONFORGE_CLIPS, buildCharacterClips } from './actionforge.js';
import { buildMixamoPreviewClips, buildMixamoGameComplements, isMixamoProfile, resolveAnimationProfile } from './animationProfiles.js';
import { groundLocomotion, groundMixamoClips, MixamoGroundContact } from './mixamoGrounding.js';
import { createGaitGroundContact } from './gaitSoleSupport.js';
import { gaitStage, locomotionBlend, locomotionRate, measureLocomotion, stageRate } from './locomotion.js';
import { bakeGaitFamily, buildGaitSources, resolveGait } from './gaitFamilies.js';
import { DEFAULT_LOOK, PALETTES } from './look.js';
import { addHairTone } from './weathering.js';
import { applyStreetMaterial, createStreetFrame, curlsWithoutCards, GARMENTS, isStreetColor, normalizeTonos, shoesWithoutSocks, streetFaceTint, streetMaterialSeed, streetSkinColor } from './streetMaterials.js';
import { CIVIL_SHOE_PROFILES, CIVIL_TEXTILES } from './civilianFinish.js';
import { curlVolume } from './curls.js';
import { workwearStyle } from './workwear.js';
import { RECYCLER_VEST_PROFILE } from './recyclerVest.js';
import { createCarrySack } from './carrySack.js';
import { seatDriver } from './DriverPose.js';
import { fitBoarding } from './BoardingPose.js';
import { fitDogPet } from './dogPetPose.js';
import { CaneMotion } from './CaneMotion.js';
import { STREET_CANE_GRIP } from './streetCane.js';
import { PedestrianPose } from './PedestrianPose.js';
import { attachAccessories, attachStreetProps, attachWeapon, FAR_ACCESSORIES, findBone, isStreetProp, placeInHold, swayStreetProps } from './props.js';
import { garmentAllowed, normalizeTalla } from './archetypes.js';
import { attachCigaretteToHand, emberGlow } from './smoking.js';
import { attachBasucoProps } from './pipe.js';
import { addHatClip, hatEdgeProfile } from './hatFit.js';
import { animationDamping, SecondaryMotion } from './SecondaryMotion.js';
import { ajustarNudillos, apoyarPuno } from './contactoPuno.js';
import { ActionPose } from './ActionPose.js';
import { LowCeilingPose } from './LowCeilingPose.js';
import { buildCombatClips, CombatPose } from './CombatClips.js';
import { createWeaponGrip } from './WeaponGrip.js';
import { ConversationGaze } from './ConversationGaze.js';
import { FacialMotion } from './FacialMotion.js';
import { BicyclePose, bicycleGrips } from './bicyclePose.js';
import { airborneStrideRate, nextFootfall } from './jumpMotion.js';
import { BodyLanguage } from './BodyLanguage.js';
import { bakeStances } from './stances.js';
import { benchStanceName, benchSupportFor } from './benchSupport.js';
import { bakePlayerSeat } from './playerBenchPose.js';
import { streetRest } from './streetRest.js';
import { preparePlayback, blendAnimationWeights, HipBlend, PedestrianPlayback } from './AnimationPlayback.js';
import { shareImages } from './sharedImages.js';
import { shareSkeletons } from './sharedSkeleton.js';
import { dressVendorApron } from './vendorApron.js';

const MODEL_BASE = `${import.meta.env?.BASE_URL ?? '/'}models/`;
const BASE = `${MODEL_BASE}personaje/`;
// Animaciones descargadas de Mixamo (tools/personaje/mixamo_a_glb.py); si no están, las de prueba
const ANIM_URLS = ['animaciones.glb', 'animaciones-prueba.glb'].map(file => MODEL_BASE + file);

// El modelo mide ~1,7 m; el mundo usa la escala del personaje procedural (~1,85 m)
export const REALISTIC_SCALE = 1.08;

const ACTIONFORGE_URL = `${MODEL_BASE}animaciones-actionforge.glb`;
const COMBAT_URL = `${MODEL_BASE}combate.glb`;
// Bancos del andar y el reposo: un paso erguido y Sad Walk, Running y Talking de Mixamo.
const GAIT_BANK_URLS = [`${MODEL_BASE}andar-erguido.glb`, `${MODEL_BASE}andar-cansado.glb`];

// Peso compartido de caminar y correr; su reparto lo decide la velocidad.
const LOCOMOTION = 'locomocion';
// Acciones sin clip propio: clip sustituto y velocidad de reproducción.
const ACTION_FALLBACKS = {
  cagar: ['buscar'], lanzar: ['pedir'], saludo: ['pedir']
};

export const REAL_DEFAULT = {
  sexo: 'hombre', edad: 'adulto', pelo: 'desordenado', barba: 'descuidada', ropa: 'chaqueta', calzado: 'tenis-rotos', cabeza: 'sin-sombrero'
};

const loader = new GLTFLoader();
let skinDetailPromise;
function loadStreetSkinDetail() {
  skinDetailPromise ??= new THREE.TextureLoader().loadAsync(`${MODEL_BASE}preview/skin/skin-micro-normal.png`).then(texture => {
    texture.colorSpace = THREE.NoColorSpace;
    texture.flipY = false;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(18, 18);
    return texture;
  }).catch(error => {
    console.warn('El detalle de piel no está disponible; la piel queda sin poros.', error);
    return null;
  });
  return skinDetailPromise;
}
loader.register(shareImages);
const cache = new Map();
const load = (url) => {
  if (!cache.has(url)) {
    cache.set(url, loader.loadAsync(url).catch(error => {
      cache.delete(url);
      throw error;
    }));
  }
  return cache.get(url);
};

let catalogPromise = null;
/** Catálogo exportado: cuerpos (sexo × edad) y piezas con sus etiquetas. */
export function loadCatalog() {
  catalogPromise ??= fetch(BASE + 'catalogo.json').then(response => {
    if (!response.ok) throw new Error(`No se pudo cargar el catálogo de personajes (HTTP ${response.status}).`);
    return response.json();
  }).catch(error => {
    catalogPromise = null;
    throw error;
  });
  return catalogPromise;
}

// Categorías de piezas; `cabeza` puede faltar en catálogos exportados antes de que existiera
const PART_CATS = ['pelo', 'barba', 'ropa', 'calzado', 'cabeza'];

/** Piezas válidas para un sexo */
export function optionsFor(catalog, cat, sexo) {
  return (catalog.piezas[cat] ?? []).filter((p) => !p.sexo || p.sexo === sexo);
}

/** Corrige una apariencia realista para que todas sus piezas existan en ese cuerpo. */
export function normalizeReal(catalog, raw = {}) {
  const r = { ...REAL_DEFAULT, ...(raw || {}) };
  if (!['hombre', 'mujer'].includes(r.sexo)) r.sexo = REAL_DEFAULT.sexo;
  if (!['joven', 'adulto', 'mayor'].includes(r.edad)) r.edad = REAL_DEFAULT.edad;
  for (const cat of PART_CATS) {
    const opts = optionsFor(catalog, cat, r.sexo);
    if (!opts.some((o) => o.id === r[cat])) r[cat] = opts[0]?.id ?? REAL_DEFAULT[cat];
  }
  if (!garmentAllowed(r.ropa, r.edad)) r.ropa = optionsFor(catalog, 'ropa', r.sexo).find((o) => garmentAllowed(o.id, r.edad))?.id ?? REAL_DEFAULT.ropa;
  if (r.sexo === 'mujer') r.barba = 'ninguna';
  const talla = normalizeTalla(r.talla);
  if (talla) r.talla = talla;
  else delete r.talla;
  if (Array.isArray(r.accesorios)) r.accesorios = r.accesorios.filter((item) => isStreetProp(item?.id));
  else delete r.accesorios;
  const tonos = normalizeTonos(r.tonos);
  if (tonos) r.tonos = tonos;
  else delete r.tonos;
  if (r.calzado !== 'zapatos' || !isStreetColor(r.tonoCalzado)) delete r.tonoCalzado;
  return r;
}

/** Combinación al azar de piezas realistas */
export function randomReal(catalog, base = {}) {
  const any = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const sexo = base.sexo ?? any(['hombre', 'mujer']);
  const pick = (cat) => any(optionsFor(catalog, cat, sexo)).id;
  return normalizeReal(catalog, {
    sexo, edad: any(['joven', 'adulto', 'mayor']),
    pelo: pick('pelo'), barba: Math.random() < 0.3 ? 'ninguna' : pick('barba'), ropa: pick('ropa'), calzado: pick('calzado'),
    cabeza: Math.random() < 0.6 ? REAL_DEFAULT.cabeza : optionsFor(catalog, 'cabeza', sexo).length ? pick('cabeza') : REAL_DEFAULT.cabeza
  });
}

// ---------- animaciones (retargeteadas una vez por cuerpo) ----------

let animsPromise = null;
function loadAnimations() {
  animsPromise ??= (async () => {
    for (const url of ANIM_URLS) {
      try { return await loader.loadAsync(url); } catch { /* probar la siguiente */ }
    }
    animsPromise = null;
    throw new Error('No hay animaciones del personaje');
  })();
  return animsPromise;
}

const clipCache = new Map();
const groundedClipCache = new Map();
let actionforgePromise;
let mixamoPreviewPromise;
let gaitBanksPromise;
const gaitSourceCache = new Map();
const stanceCache = new Map();
const combatCache = new Map();
let combatBank;

function combatClipsForBody(id, body) {
  if (!combatCache.has(id)) {
    combatBank ??= load(COMBAT_URL).catch(error => {
      console.warn('No se pudo cargar el banco de pelea. Se usarán las poses procedurales.', error);
      return null;
    });
    combatCache.set(id, combatBank.then(bank => buildCombatClips(body, bank)).catch(error => {
      console.warn(`No se pudieron adaptar los gestos de pelea a ${id}.`, error);
      return null;
    }));
  }
  return combatCache.get(id);
}

/** Posturas de un cuerpo, horneadas una sola vez; el liviano y el completo las comparten. */
function stancesForBody(bodyId, bodyGltf) {
  if (!stanceCache.has(bodyId)) {
    let library = null;
    try { library = bakeStances(bodyGltf.scene, gaitSourceCache.get(bodyId)?.standing ?? null, bodyId); }
    catch (error) { console.warn('No se pudieron hornear las posturas de este cuerpo.', error); }
    stanceCache.set(bodyId, library);
  }
  return stanceCache.get(bodyId);
}

/** Sin los bancos de andar se conservan el reposo y el andar de ActionForge. */
function loadGaitBanks() {
  gaitBanksPromise ??= Promise.all(GAIT_BANK_URLS.map(load)).catch(error => {
    console.warn('No se pudieron cargar los bancos de andar; se usará el andar de ActionForge.', error);
    return null;
  });
  return gaitBanksPromise;
}

/** Gestos del banco por defecto, sin hornear lo que las familias de andar sustituyen. */
function gestureClips(bodyId, bodyGltf, banks) {
  const key = `gestos:${bodyId}`;
  if (!clipCache.has(key)) {
    clipCache.set(key, (async () => {
      actionforgePromise ??= load(ACTIONFORGE_URL).catch(error => {
        console.warn('No se pudo cargar ActionForge; se usarán las animaciones anteriores.', error);
        return null;
      });
      const actionforge = await actionforgePromise;
      if (banks) return buildCharacterClips(bodyGltf, actionforge ? null : await loadAnimations(), actionforge, { omit: ['idle', 'walk', 'run'] });
      // El banco anterior (2 MB con mallas y texturas) solo se descarga si falta locomoción.
      const complete = actionforge && ['idle', 'walk', 'run']
        .every(name => actionforge.animations.some(clip => clip.name === ACTIONFORGE_CLIPS[name]));
      const clips = groundLocomotion(bodyGltf.scene, buildCharacterClips(bodyGltf, complete ? null : await loadAnimations(), actionforge));
      if (clips.walk) clips.walk.userData.locomotion = measureLocomotion(bodyGltf.scene, clips.walk, clips.run);
      return clips;
    })().catch(error => {
      // También se agotó el respaldo. En el próximo intento pueden estar disponibles los bancos principales.
      actionforgePromise = null;
      gaitBanksPromise = null;
      clipCache.delete(key);
      throw error;
    }));
  }
  return clipCache.get(key);
}

/**
 * Clips de una persona. El cuerpo liviano y el completo tienen el mismo esqueleto, así que en el
 * perfil por defecto los comparten: `bodyId` no incluye el nivel de detalle y cada familia de andar
 * se hornea una sola vez por cuerpo, la primera vez que alguien la usa.
 */
async function clipsForBody(bodyId, bodyGltf, profile, gait) {
  if (!isMixamoProfile(profile.id)) {
    const banks = await loadGaitBanks();
    const gestures = await gestureClips(bodyId, bodyGltf, banks);
    if (!banks) return gestures;
    const key = `andar:${bodyId}:${gait}`;
    if (!clipCache.has(key)) {
      if (!gaitSourceCache.has(bodyId)) gaitSourceCache.set(bodyId, buildGaitSources(bodyGltf, banks[0], banks[1]));
      clipCache.set(key, bakeGaitFamily(bodyGltf.scene, gaitSourceCache.get(bodyId), gait));
    }
    return { ...gestures, ...clipCache.get(key) };
  }
  const key = `${profile.id}:${bodyId}`;
  if (!clipCache.has(key)) {
    clipCache.set(key, (async () => {
      mixamoPreviewPromise ??= loader.loadAsync(profile.url).catch(error => {
        mixamoPreviewPromise = null;
        throw new Error('No se pudo cargar el banco Mixamo + Blender de prueba.', { cause: error });
      });
      const clips = buildMixamoPreviewClips(bodyGltf, await mixamoPreviewPromise);
      if (profile.id === 'mixamo-game-preview' && (!clips.comer || !clips.cagar)) {
        let actionforge;
        try { actionforge = await load(ACTIONFORGE_URL); }
        catch (error) { throw new Error('Mixamo en juego: no se pudieron cargar los complementos para comer y agacharse.', { cause: error }); }
        Object.assign(clips, buildMixamoGameComplements(bodyGltf, actionforge, clips));
      }
      clips.walk.userData.locomotion = measureLocomotion(bodyGltf.scene, clips.walk, clips.run);
      return clips;
    })().catch(error => {
      clipCache.delete(key);
      throw error;
    }));
  }
  return clipCache.get(key);
}

// ---------- materiales ----------

const HAIR_LIKE = /hair|short0|afro|long0|ponytail|bob0/;
const SOFT_ALPHA = /beard|moustache|eyebrow|eyelash/;

function setupMaterial(mesh, kind) {
  const m = mesh.material = mesh.material.clone();
  const name = mesh.name.toLowerCase();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false; // las mallas con skin se recortan mal al animar
  if (kind === 'pelo' || HAIR_LIKE.test(name)) {
    m.transparent = false;
    m.depthWrite = true; // el archivo lo trae apagado: sin esto las pestañas y las láminas de atrás lo atraviesan
    m.alphaTest = 0.08;
    m.side = THREE.DoubleSide;
  } else if (SOFT_ALPHA.test(name)) {
    m.transparent = true;
    m.depthWrite = false;
    m.alphaTest = 0.02;
    m.side = THREE.DoubleSide;
    mesh.renderOrder = 2;
  } else {
    m.transparent = false;
    m.alphaTest = 0;
    m.depthWrite = true;
    if (kind === 'ropa' || kind === 'calzado') {
      // la ropa gana a la piel cuando quedan muy pegadas
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -2;
    }
  }
  return m;
}

/** Copia una malla con skin de un archivo de pieza y la ata al esqueleto del cuerpo. */
function attachPart(srcMesh, bones, parent, kind) {
  const mesh = new THREE.SkinnedMesh(srcMesh.geometry, srcMesh.material);
  mesh.name = srcMesh.name;
  const skel = srcMesh.skeleton;
  mesh.bind(new THREE.Skeleton(skel.bones.map((b) => bones.get(b.name)), skel.boneInverses), srcMesh.bindMatrix);
  setupMaterial(mesh, kind);
  parent.add(mesh);
  return mesh;
}

/**
 * Oculta los triángulos del cuerpo tapados por la ropa: vértices originales en `hidden`, o los propios
 * índices en el cuerpo liviano, cuyos triángulos grandes solo se quitan si quedan tapados enteros.
 */
function hideCovered(bodyMesh, baseIndex, hidden, light = false) {
  const src = bodyMesh.geometry;
  const geo = new THREE.BufferGeometry();
  // Esta geometría se libera por instancia: sus buffers no pueden pertenecer al caché.
  for (const [k, v] of Object.entries(src.attributes)) geo.setAttribute(k, v.clone());
  geo.morphAttributes = Object.fromEntries(Object.entries(src.morphAttributes).map(([key, values]) => [key, values.map(v => v.clone())]));
  geo.boundingSphere = src.boundingSphere;
  const vid = src.attributes._vid;
  if (!hidden.size || (!vid && !light)) {
    geo.setIndex(baseIndex.clone());
  } else {
    const out = [];
    const idx = baseIndex.array;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      if (light ? hidden.has(a) && hidden.has(b) && hidden.has(c)
        : hidden.has(Math.round(vid.getX(a))) || hidden.has(Math.round(vid.getX(b))) || hidden.has(Math.round(vid.getX(c)))) continue;
      out.push(a, b, c);
    }
    geo.setIndex(out);
  }
  bodyMesh.geometry = geo;
}

// ---------- instancia ----------

async function loadInstanceResources(catalog, look, lod, profile, gait) {
  // Los poros son del modelo completo: de lejos no se ven y el liviano se ahorra una variante del programa.
  const detailPromise = lod ? Promise.resolve(null) : loadStreetSkinDetail();
  const real = normalizeReal(catalog, look.real);
  const body = catalog.cuerpos.find((c) => c.sexo === real.sexo && c.edad === real.edad) ?? catalog.cuerpos[0];
  const folder = `${BASE}${body.id}/`;
  // LOD: cuerpo proxy y piezas simplificadas (si el catálogo las trae)
  const useLod = lod && body.piezas[real.ropa]?.lod;
  const parts = PART_CATS
    .map((cat) => ({ cat, info: body.piezas[real[cat]] }))
    .filter((p) => p.info?.file);
  // Las prendas no dependen de descargar el cuerpo: iniciar todo en paralelo.
  const bodyPromise = load(folder + (useLod ? 'lod/cuerpo.gltf' : 'cuerpo.gltf'));
  const [bodyGltf, sourceClips, combatClips, ...partGltfs] = await Promise.all([
    bodyPromise,
    bodyPromise.then(gltf => clipsForBody(isMixamoProfile(profile.id) ? body.id + (useLod ? ':lod' : '') : body.id, gltf, profile, gait)),
    profile.id === 'mixamo-preview' ? null : bodyPromise.then(gltf => combatClipsForBody(body.id, gltf)),
    ...parts.map((p) => load(folder + (useLod && p.info.lod ? p.info.lod : p.info.file)))
  ]);
  const detailTexture = await detailPromise;
  return { real, body, parts, useLod, bodyGltf, sourceClips, combatClips, partGltfs, detailTexture };
}

function buildInstance(resources, look, lod, profile, acabadoCivil, costalJugador, poseBicicleta, clothingMoisture) {
  const { real, body, parts, useLod, bodyGltf, sourceClips, combatClips, partGltfs, detailTexture } = resources;
  const root = cloneSkinned(bodyGltf.scene);
  const bones = new Map();
  let bodyMesh = null;
  root.traverse((o) => {
    if (o.isBone) bones.set(o.name, o);
    if (o.isSkinnedMesh) {
      if (o.name.toLowerCase().includes('body')) bodyMesh = o;
      setupMaterial(o, 'cuerpo');
    }
  });

  // El pelo solo se aclara lo justo para que la luz le saque detalle a los tonos más oscuros.
  const hairTone = new THREE.Color(PALETTES.pelo[look.peloColor] ?? PALETTES.pelo[0]).lerp(new THREE.Color(1, 1, 1), .012);
  const wear = look.real?.desgaste ?? look.desgaste ?? DEFAULT_LOOK.desgaste;
  const seed = Math.random() * 100;
  const civilian = (acabadoCivil || look.acabadoCivil === true) && !look.uniforme;
  const curls = real.pelo === 'crespo';
  const curlRelief = curls && civilian && !parts.some(part => part.cat === 'cabeza') &&
    !real.accesorios?.some(item => item.id === 'casco') &&
    !look.accesorios?.some(id => id === 'gorra' || id === 'pasamontanas');
  const streetOptions = { frame: createStreetFrame(root, bones, bodyMesh), wear, seed: streetMaterialSeed(look),
    detailTexture, civilian, vecino: look.acabadoVecino, clothingMoisture };
  if (bodyMesh) {
    streetSkinColor(look.piel, body.id, bodyMesh.material.color);
    applyStreetMaterial(bodyMesh.material, bodyMesh, {
      ...streetOptions, kind: 'skin', bodyId: body.id, faceTint: streetFaceTint(body.id),
      beardTone: real.barba === 'descuidada' ? hairTone : null,
      // Sombra de barba: a quien se afeita se le nota más cuanto más tiempo lleva en la calle.
      stubble: real.sexo === 'hombre' ? (real.barba === 'ninguna' ? .32 + wear * .19 : .3 + wear * .1) : 0,
      brows: useLod ? new THREE.Vector4(hairTone.r, hairTone.g, hairTone.b, .8) : null
    });
  }

  const hidden = new Set();
  const hair = [], hatPositions = [], soles = bodyMesh ? [bodyMesh] : [];
  const uniform = look.uniforme ? new THREE.Color(look.uniforme) : null;
  const workwear = look.ropaDeObra && !uniform ? workwearStyle(real.ropa, real.accesorios?.find(item => item.id === 'casco')) : 0;
  const vest = look.chalecoReciclador;
  const recyclerVest = civilian && !look.delantal && Object.hasOwn(RECYCLER_VEST_PROFILE, vest)
    && real.accesorios?.some(item => item.id === 'costal') ? RECYCLER_VEST_PROFILE[vest] : 0;
  parts.forEach((p, i) => {
    for (const v of (useLod ? p.info.ocultaLod : p.info.oculta) ?? []) hidden.add(v);
    partGltfs[i].scene.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const mesh = attachPart(o, bones, bodyMesh?.parent ?? root, p.cat);
      if (p.cat === 'calzado') soles.push(mesh);
      if (p.cat === 'pelo' || p.cat === 'barba') {
        mesh.material.color.copy(hairTone);
        addHairTone(mesh.material, p.cat === 'pelo' && real.pelo === 'rapado' ? .4 : 1);
        if (p.cat === 'pelo') hair.push(mesh);
      } else if (uniform && p.cat !== 'barba') {
        // uniforme: la prenda entera de un color (la textura conserva costuras y pliegues)
        mesh.material.color.copy(uniform);
      }
      applyStreetMaterial(mesh.material, mesh, {
        ...streetOptions,
        kind: p.cat === 'pelo' ? 'hair' : p.cat === 'barba' ? 'beard' : p.cat === 'calzado' ? 'shoes' : 'fabric',
        ...(p.cat === 'ropa' ? {
          tonos: uniform ? null : real.tonos, garment: GARMENTS[real.ropa], clothUniform: !!uniform,
          textiles: civilian ? CIVIL_TEXTILES[real.ropa] : null, workwear, recyclerVest
        } : null),
        ...(p.cat === 'calzado' && !uniform ? {
          leather: real.calzado === 'zapatos', shoeTone: real.tonos?.calzado ?? real.tonoCalzado,
          shoeFinish: civilian ? CIVIL_SHOE_PROFILES[real.calzado] : null
        } : null),
        ...(p.cat === 'pelo' && curls ? { curl: 1, curlRelief: curlRelief ? 1 : 0 } : null)
      });
      if (p.cat === 'ropa' && look.delantal) dressVendorApron(mesh.material, look.delantal, streetOptions.frame.arm);
      const trim = p.cat === 'pelo' && curls ? curlsWithoutCards
        : p.cat === 'calzado' && !GARMENTS[real.ropa]?.piernasAlAire ? shoesWithoutSocks : null;
      if (trim) {
        const rest = streetOptions.frame.worldToNormalized.clone().multiply(mesh.matrixWorld);
        mesh.geometry = trim(mesh.geometry, rest);
        if (p.cat === 'pelo' && curlRelief) mesh.geometry = curlVolume(mesh.geometry, rest);
      }
      if (p.cat === 'cabeza') for (const v of mesh.geometry.attributes.position.array) hatPositions.push(v);
    });
  });
  // el pelo que quedaría por fuera del sombrero se recorta en su borde
  if (hatPositions.length) {
    const profile = hatEdgeProfile(hatPositions);
    for (const mesh of hair) addHatClip(mesh.material, profile);
  }
  // cejas del color del pelo
  root.traverse((o) => {
    if (!o.isSkinnedMesh || !/eyebrow/.test(o.name.toLowerCase())) return;
    o.material.color.copy(hairTone);
    addHairTone(o.material);
    applyStreetMaterial(o.material, o, { ...streetOptions, kind: 'hair' });
  });
  root.traverse(mesh => {
    if (mesh.isSkinnedMesh && /(?:low-poly|eyes?)(?:_|\.|$)/i.test(mesh.name) && !/eyebrow|eyelash/i.test(mesh.name)) {
      applyStreetMaterial(mesh.material, mesh, { ...streetOptions, kind: 'eyes', iris: PALETTES.ojos[look.ojos] ?? PALETTES.ojos[0] });
    }
  });
  const mochila = !useLod && !!look.accesorios?.includes('mochila');
  const worn = (look.accesorios ?? []).filter(id => id !== 'mochila' && (!useLod || FAR_ACCESSORIES.has(id)));
  const accessories = worn.length ? attachAccessories(root, bones, worn, wear) : null;
  const chest = (costalJugador || mochila) ? findBone(bones, 'Spine2') : null;
  let carrySack = null;
  if (chest) {
    carrySack = createCarrySack(real.sexo, clothingMoisture);
    carrySack.dress({ mochila, wear });
    const anchor = (findBone(bones, 'Neck') ?? chest).getWorldPosition(carrySack.mesh.position);
    root.worldToLocal(anchor);
    root.add(carrySack.mesh);
    chest.attach(carrySack.mesh);
  }
  const stanceLibrary = stancesForBody(body.id, bodyGltf);
  // Lo que carga la gente de la calle: de lejos solo lo que se nota.
  const streetProps = attachStreetProps(root, bones, (real.accesorios ?? []).filter((item) => !useLod || FAR_ACCESSORIES.has(item.id)), stanceLibrary?.holds, real.sexo, real);
  const cane = caneGrip(streetProps, stanceLibrary?.holds);
  const bodySource = bodyMesh && (bodyGltf.scene.getObjectByName(bodyMesh.name)?.geometry ?? bodyMesh.geometry);
  if (bodyMesh) hideCovered(bodyMesh, bodySource.index, hidden, !!useLod);
  const ownedGeometries = bodyMesh ? [bodyMesh.geometry] : [];
  const face = !lod && bodyMesh ? FacialMotion.create(root, bodyMesh, bodySource, ownedGeometries, seed, streetOptions.frame.miradaIris) : null;

  let clips = sourceClips;
  if (isMixamoProfile(profile.id)) {
    const key = `${profile.id}:${body.id}:${!!useLod}:${parts.map(part => part.info.file).join('|')}`;
    if (!groundedClipCache.has(key)) {
      const grounded = groundMixamoClips(root, sourceClips);
      grounded.walk.userData.locomotion = measureLocomotion(bodyGltf.scene, grounded.walk, grounded.run);
      groundedClipCache.set(key, grounded);
    }
    clips = groundedClipCache.get(key);
  }

  shareSkeletons(root);
  const mixer = new THREE.AnimationMixer(root);
  const neighbor = civilian && !acabadoCivil;
  const rest = neighbor ? streetRest(clips, bones, real, stanceLibrary) : null;
  const actions = {};
  for (const [name, clip] of Object.entries(clips)) {
    actions[name] = mixer.clipAction(rest?.[name] ?? clip);
    if (['comer', 'beber', 'lanzar', 'saludo'].includes(name)) {
      actions[name].setLoop(THREE.LoopOnce, 1);
      actions[name].clampWhenFinished = true;
    }
    // Caminar y correr avanzan por la fase compartida de update(), no por el reloj del mezclador.
    if (clips.walk?.userData.locomotion && (name === 'walk' || name === 'run' || name === 'trote')) actions[name].timeScale = 0;
    actions[name].play();
    actions[name].setEffectiveWeight(name === 'idle' ? 1 : 0);
  }
  if (useLod) root.traverse((o) => { if (o.isMesh) o.castShadow = false; }); // lejos: sin sombra propia
  // Lejos no se distinguen las dos pasadas de barbas y cejas, y cada una le pide programa a Three.
  if (lod) root.traverse((o) => { if (o.isMesh && o.material.transparent) o.material.forceSinglePass = true; });
  // Los NPC lejanos conservan su ruta liviana, incluso si el catálogo carece de proxy.
  const secondaryMotion = lod ? null : new SecondaryMotion(bones, seed);
  const actionPose = new ActionPose(bones, { lod, frame: root, fists: stanceLibrary?.fists });
  const { head, neck } = actionPose.joints;
  const { eyes, worldToNormalized } = streetOptions.frame;
  const conversationGaze = head && new ConversationGaze(root, head, neck,
    new THREE.Vector3(eyes.x, eyes.y, eyes.z).applyMatrix4(worldToNormalized.clone().invert()));
  let bicyclePose = null;
  if (poseBicicleta) {
    const handProps = [];
    for (const side of ['left', 'right']) {
      for (const mesh of streetProps) if (mesh.parent === actionPose.joints[`${side}Hand`]) handProps.push({ mesh, side });
    }
    const caneInHand = accessories?.objects.find(mesh => mesh.name === 'prop-baston');
    if (caneInHand) handProps.push({ mesh: caneInHand, side: 'right' });
    bicyclePose = new BicyclePose(actionPose, { grips: bicycleGrips(body.id, bodyGltf.scene), bones, handProps });
  }
  const mixamoPreview = isMixamoProfile(profile.id);
  const hipBone = [...bones.values()].find(bone => /hips$/i.test(bone.name));
  const hipBlend = mixamoPreview || !hipBone ? null : new HipBlend(actions, hipBone);
  const groundContact = mixamoPreview ? new MixamoGroundContact(root)
    : hipBone && clips.walk?.userData.gait ? createGaitGroundContact(root, hipBone, soles) : null;
  const bodyLanguage = stanceLibrary ? new BodyLanguage(bones, rest?.library ?? stanceLibrary, {
    lod, seed, lean: clips.walk?.userData.lean ?? 0, neighbor
  }) : null;
  // Cada uno empieza en otro punto del paso: dos que salen juntos no marchan al compás. El banco de revisión empieza siempre en su primer cuadro.
  return { root, bones, mixer, actions, real, face, ownedGeometries, hygieneDirt: streetOptions.frame.hygieneDirt, bodySource: bodyGltf.scene, holds: stanceLibrary?.holds ?? null, streetProps, cane, accessories, carrySack, secondaryMotion, actionPose, combatClips, conversationGaze, bicyclePose, groundContact, hipBlend, bodyLanguage, swaying: streetProps.filter((mesh) => mesh.userData.sway), playback: {}, phase: mixamoPreview ? 0 : seed % 1, runShare: 0 };
}

/** Bastón en la mano: al andar apoya en el piso y al correr se agarra por la mitad; el peso cambia sin saltos. */
function caneGrip(props, holds) {
  const mesh = props.find(prop => prop.name === 'prop-baston-calle');
  const walk = holds?.['cargar-derecha'], run = holds?.['baston-correr'];
  if (!mesh || !walk || !run) return null;
  // El marco de correr tiene +X hacia la palma y +Z hacia los dedos.
  // Centrar la curva en el puño para que el palo pivote dentro de la mano.
  const grip = new THREE.Vector3(.024, -.015, .068).applyQuaternion(run.quaternion);
  const arc = new THREE.Vector3(...STREET_CANE_GRIP).multiply(mesh.scale).applyQuaternion(walk.quaternion);
  mesh.position.copy(grip).sub(arc);
  return new CaneMotion(mesh, { ...walk, position: mesh.position.clone() }, run);
}

/** Solo recursos de instancia; los modelos y texturas del banco siguen compartidos. */
/** Dónde va un modelo: paso, acciones y lo que el lenguaje corporal tiene puesto. */
export function readMotion(inst, weights) {
  const times = {};
  for (const name of Object.keys(inst.actions)) times[name] = inst.actions[name].time;
  const gaze = inst.conversationGaze;
  return { phase: inst.phase, runShare: inst.runShare, weights: { ...weights }, times, poseTime: inst.bodyLanguage?.time ?? 0,
    pose: inst.bodyLanguage?.state() ?? null, cane: inst.cane?.state() ?? null, gaze: gaze && { yaw: gaze.yaw, pitch: gaze.pitch },
    pedestrian: inst.pedestrianPlayback?.state() ?? null, combat: inst.combatPose?.state() ?? null };
}

export function writeMotion(inst, weights, state) {
  inst.phase = state.phase;
  inst.runShare = state.runShare;
  for (const key of Object.keys(weights)) if (key in state.weights) weights[key] = state.weights[key];
  for (const name of Object.keys(inst.actions)) if (name in state.times) inst.actions[name].time = state.times[name];
  if (inst.bodyLanguage) {
    inst.bodyLanguage.time = state.poseTime;
    if (state.pose) inst.bodyLanguage.setState(state.pose);
  }
  if (state.cane) inst.cane?.applyState(state.cane);
  if (state.combat && inst.combatClips) {
    (inst.combatPose ??= new CombatPose(inst.bones, inst.combatClips)).setState(state.combat);
  } else inst.combatPose?.reset();
  if (state.pedestrian) {
    inst.pedestrianPlayback ??= new PedestrianPlayback();
    inst.pedestrianPlayback.applyState(state.pedestrian);
  } else inst.pedestrianPlayback?.reset(weights[LOCOMOTION]);
  if (inst.conversationGaze) {
    inst.conversationGaze.yaw = state.gaze?.yaw ?? 0;
    inst.conversationGaze.pitch = state.gaze?.pitch ?? 0;
  }
}

export function disposeRealisticInstance(instance) {
  if (!instance || instance.disposed) return;
  instance.driverPose?.leave();
  instance.lowCeiling?.restore();
  instance.disposed = true;
  instance.weaponGrip?.restore();
  instance.groundContact?.restore();
  instance.combatPose?.restore();
  instance.actionPose?.restore();
  instance.secondaryMotion?.restore();
  instance.bodyLanguage?.restore();
  instance.hipBlend?.restore();
  instance.weapon?.dispose();
  instance.cigarette?.dispose();
  instance.basucoProps?.dispose();
  instance.mixer.stopAllAction();
  instance.mixer.uncacheRoot(instance.root);
  const materials = new Set(), skeletons = new Set();
  instance.root.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const material of [mesh.material].flat()) materials.add(material);
    if (mesh.skeleton) skeletons.add(mesh.skeleton);
  });
  // Los materiales compartidos (accesorios de la calle) son de todos: los demás los siguen usando.
  for (const material of materials) if (!material.userData?.shared) material.dispose();
  for (const skeleton of skeletons) skeleton.dispose();
  for (const geometry of instance.ownedGeometries ?? []) geometry.dispose();
  instance.root.removeFromParent();
}

/**
 * Crea el personaje. `look` es la apariencia compartida con el procedural (nombre, piel, peloColor…)
 * más `look.real` con las piezas realistas. Los peatones de calle traen su acabado en la apariencia.
 * El jugador y el creador lo eligen para toda la instancia, aunque cambie la ropa.
 */
export async function createRealisticCharacter(look = {}, {
  lod = false, animaciones = 'default', andar = null, acabadoCivil = false, costalJugador = false, poseBicicleta = false,
  clothingMoisture = null, buildVisual = create => create()
} = {}) {
  const profile = resolveAnimationProfile(animaciones, MODEL_BASE);
  const gait = resolveGait(andar);
  const catalog = await loadCatalog();
  const group = buildVisual(() => new THREE.Group());
  group.scale.setScalar(REALISTIC_SCALE);
  let inst = null;
  let token = 0;
  let disposed = false;
  const weights = {};
  let weaponId = null; // arma en mano (cuchillo, botella_picada) o null
  let smoking = null;   // qué se fuma en la mano izquierda ('cigarrillo', 'hierba') o null
  let basuco = false;   // pipa en la izquierda y encendedor en la derecha
  let carryLoad = 0;

  function syncWeapon() {
    if (!inst || inst.weaponId === weaponId) return;
    inst.combatPose?.reset();
    inst.weaponGrip?.restore();
    inst.weapon?.dispose();
    inst.weapon = weaponId ? attachWeapon(inst.root, inst.bones, weaponId) : null;
    inst.weaponGrip = createWeaponGrip(inst.bones, inst.bodySource, inst.actionPose.fists, inst.weapon?.object, weaponId);
    inst.weaponGrip?.apply();
    inst.weaponId = weaponId;
  }

  function syncCigarette() {
    if (!inst || (inst.cigarette?.kind ?? null) === smoking) return;
    inst.cigarette?.dispose();
    inst.cigarette = smoking ? attachCigaretteToHand(inst.root, inst.bones, smoking) : null;
    if (inst.cigarette) inst.cigarette.kind = smoking;
  }

  function syncBasuco() {
    if (!inst || !!inst.basucoProps === basuco) return;
    inst.basucoProps?.dispose();
    inst.basucoProps = basuco ? attachBasucoProps(inst.root, inst.bones) : null;
  }

  async function setLook(l) {
    if (disposed) return;
    const my = ++token;
    // Las descargas dejan libre el azar de la partida. Sólo el montaje síncrono crea UUID del nuevo personaje.
    const resources = await loadInstanceResources(catalog, l, lod, profile, gait);
    const next = buildVisual(() => buildInstance(resources, l, lod, profile, acabadoCivil, costalJugador, poseBicicleta, clothingMoisture));
    if (my !== token || disposed) { disposeRealisticInstance(next); return; }
    if (inst) next.hygieneDirt.value = inst.hygieneDirt.value;
    disposeRealisticInstance(inst);
    inst = next;
    look = l;
    group.add(inst.root);
    inst.carrySack?.update(0, carryLoad);
    // Talla por persona; sin `look.real.talla` (el jugador) queda la escala de siempre.
    const talla = inst.real.talla;
    group.scale.set(REALISTIC_SCALE * (talla?.ancho ?? 1), REALISTIC_SCALE * (talla?.alto ?? 1), REALISTIC_SCALE * (talla?.ancho ?? 1));
    syncWeapon();
    syncCigarette();
    syncBasuco();
    for (const k of Object.keys(weights)) delete weights[k];
    for (const k of [...Object.keys(inst.actions), LOCOMOTION]) if (k !== 'walk' && k !== 'run' && k !== 'trote') weights[k] = k === 'idle' ? 1 : 0;
  }

  await setLook(look);

  return {
    group,
    animationProfile: profile.id,
    sampleSoleContacts(contacts) { inst?.actionPose.sampleSoleContacts(contacts); },
    get animationStatus() {
      const actions = Object.entries(inst?.actions ?? {});
      return {
        profile: profile.id, source: profile.url, clips: actions.map(([name]) => name),
        clipSources: Object.fromEntries(actions.map(([name, action]) => [name, action.getClip().userData.source ?? 'default'])),
        durations: Object.fromEntries(actions.map(([name, action]) => [name, action.getClip().duration])),
        loops: Object.fromEntries(actions.map(([name, action]) => [name, action.getClip().userData.loop]))
      };
    },
    get look() { return look; },
    setLook,
    /** Arma visible en la mano derecha; null para ir con las manos vacías */
    setWeapon(id) { weaponId = id || null; syncWeapon(); },
    /** Cigarrillo (o porro, con kind = 'hierba') en la mano izquierda */
    setSmoking(on, kind = 'cigarrillo') { smoking = on ? kind : null; syncCigarette(); },
    /** Brasa del cigarrillo en el mundo, o null si no está fumando */
    cigaretteTip(target) { return inst?.cigarette ? inst.cigarette.tip.getWorldPosition(target) : null; },
    /** Pipa de basuco y encendedor en las manos */
    setBasuco(on) { basuco = !!on; syncBasuco(); },
    /** Ata un objeto rígido a la mano con el marco horneado de `pose` (ver `holds` en stances.js). */
    hold(object, pose) {
      const hold = inst?.holds?.[pose], bone = hold && inst.bones.get(hold.boneName);
      if (!bone) return false;
      placeInHold(object, bone, hold);
      return true;
    },
    /**
     * Agarra algo que está en el mundo: pasa a colgar de la mano sin moverse de donde está. `pose` es un marco horneado
     * o lo que esta persona ya carga (`prop-...`). Devuelve de dónde viene y a dónde va en la mano, para acercarlo poco a poco.
     */
    grab(object, pose) {
      const prop = inst?.streetProps?.find(item => item.name === pose);
      const hold = inst?.holds?.[pose], bone = prop?.parent ?? (hold && inst.bones.get(hold.boneName));
      if (!bone) return null;
      bone.updateWorldMatrix(true, false);
      object.updateWorldMatrix(true, false);
      const from = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() };
      new THREE.Matrix4().copy(bone.matrixWorld).invert().multiply(object.matrixWorld).decompose(from.position, from.quaternion, from.scale);
      const to = prop ?? hold;
      bone.add(object);
      return { from, to: { position: to.position.clone(), quaternion: to.quaternion.clone(), scale: to.scale.clone() } };
    },
    /** Muestra u oculta lo que carga esta persona: un bastón que se le cayó, por ejemplo. */
    setPropVisible(id, on) {
      for (const prop of inst?.streetProps ?? []) if (prop.name === `prop-${id}`) prop.visible = on;
    },
    clearCanePickup(mesh, groundHeight, yaw) { inst?.cane?.clearGround(mesh, groundHeight, yaw); },
    /** Por dónde va el movimiento: el otro modelo de la misma persona sigue desde ahí. */
    motionState() { return inst ? readMotion(inst, weights) : null; },
    applyMotion(state) { if (inst && state) writeMotion(inst, weights, state); },
    /** Cazoleta de la pipa en el mundo, o null si no la tiene */
    pipeBowl(target) { return inst?.basucoProps ? inst.basucoProps.pipe.top.getWorldPosition(target) : null; },
    /** Boca en el mundo, para el humo de la calada */
    mouth(target) { return inst?.actionPose.mouth(target) ?? null; },
    /** Centro de los ojos en la pose visible, sin recorrer la malla. */
    eyePosition(target) { return inst?.conversationGaze?.eyePosition(target) ?? null; },
    anclaGolpe(lado, arma) {
      if (arma === weaponId && inst?.weapon?.object.visible) return inst.weapon.object;
      const mano = inst?.actionPose.joints[lado === 'L' ? 'leftHand' : 'rightHand'];
      return mano && (inst.bones.get(mano.name + 'Middle1') ?? mano);
    },
    pecho(destino) { return inst?.actionPose.joints.spine?.getWorldPosition(destino) ?? null; },
    /** Cuánto sigue acostado, de 0 (de pie) a 1 */
    get sleepWeight() { return inst?.actionPose.sleep?.weight ?? 0; },
    /** Cuánto baja la cadera visible respecto a la raíz por el salto (m) */
    get jumpHipDrop() { return inst?.actionPose.jumpHipDrop ?? 0; },
    /** Olvida una pose de dormir que quedó a medias, para no retomarla al volver a este modelo */
    clearSleepPose() { inst?.actionPose.sleep?.reset(); },
    dispose() {
      if (disposed) return;
      disposed = true; token++;
      disposeRealisticInstance(inst); inst = null;
      group.removeFromParent();
    },
    /** Al cambiar de modelo, la postura que se esté pidiendo entra sin transición. */
    snapPose() { inst?.bodyLanguage?.snap(); },
    drivePose(seat, car, dt, speed, impact) {
      if (!inst) return false;
      if (inst.driverPose?.seat !== seat) {
        inst.driverPose?.leave();
        inst.driverPose = seatDriver(inst, seat, car, group.scale);
      }
      if (!inst.driverPose) return false;
      inst.driverPose.update(dt, car, speed, impact);
      return true;
    },
    leaveDriver(seat = null) {
      if (!inst?.driverPose || (seat && inst.driverPose.seat !== seat)) return;
      inst.driverPose.leave();
      inst.driverPose = null;
    },
    fitBicycle(bike) {
      if (!inst?.bicyclePose) return;
      inst.weaponGrip?.restore();
      inst.bicyclePose.fit(bike);
      if (inst.weapon) inst.weapon.object.visible = false;
      if (inst.cigarette) inst.cigarette.object.visible = false;
      if (inst.basucoProps) inst.basucoProps.pipe.object.visible = inst.basucoProps.lighter.object.visible = false;
    },
    fitCart(cart) {
      if (!inst?.bicyclePose) return;
      inst.weaponGrip?.restore();
      inst.bicyclePose.fitCart(cart);
      if (inst.weapon) inst.weapon.object.visible = false;
    },
    carryGripCenter(target) { return inst?.bicyclePose?.carryGripCenter(target) ?? null; },
    fitBoarding(transition, progress) { fitBoarding(inst?.bicyclePose, transition, progress, inst); },
    fitDogPet(contact) { fitDogPet(inst?.bicyclePose, contact); },
    clearHandContact() { if (inst?.bicyclePose?.handContact) inst.bicyclePose.restore(); },
    fitHandContact(contact) {
      if (!inst?.bicyclePose) return;
      inst.weaponGrip?.restore();
      inst.bicyclePose.fitHandContact(contact);
      if (inst.weapon) inst.weapon.object.visible = false;
      if (inst.cigarette) inst.cigarette.object.visible = false;
      if (inst.basucoProps) inst.basucoProps.pipe.object.visible = inst.basucoProps.lighter.object.visible = false;
    },
    update(dt, { speed = 0, running = false, action = null, load = 0, dirt, movement = {}, actionProgress, troncoDirigido = false, attack = null, combatGuard = false, startle = 0, smoke = null, basuco: pipeT = null, look: glance = 0, point = 0, stance = null, style = null, stanceWeight = 1, ko = 0, koRising = false, koPlan = 'espalda', koFrom = null, rising = false, poses = null, caneGround = null, caneYaw = 0, conversationEye = null, conversationNod = 0, speaking = false, bench = null, pedestrianMotion = null, espacioLibre = Infinity } = {}) {
      if (!inst) return;
      if (Number.isFinite(dirt)) inst.hygieneDirt.value = THREE.MathUtils.clamp(dirt, 0, 1);
      const a = inst.actions;
      const sourceCadence = isMixamoProfile(profile.id) && movement.previewCadence === 'source';
      const detached = movement.swimming || movement.grounded === false;
      const airborne = movement.grounded === false && !movement.swimming;
      const restingOnBed = action === 'dormir' && !!movement.restSurface;
      const previewClip = !restingOnBed && isMixamoProfile(profile.id) && !!a[action];
      const poseAction = action === 'saltar' || action === 'golpear' || action === 'recibirGolpe' || (action === 'saludo' && !previewClip);
      const gaitClip = a.walk?.getClip();
      const locomotion = gaitClip?.userData.locomotion;
      const pedestrian = locomotion && gaitClip.userData.gait && pedestrianMotion?.elapsed > 0
        && !detached && !ko && !koRising && !rising && !running && !action && !attack && !point && !poses && !bench
        ? pedestrianMotion : null;
      const gaitDt = pedestrian?.elapsed ?? dt;
      // En el aire la zancada no se pierde: saltar corriendo sigue en el paso (ver la fase más abajo).
      const gaitSpeed = movement.swimming ? 0 : pedestrian ? pedestrian.distance / (gaitDt * group.scale.z) : speed;
      const ceiling = (Number.isFinite(espacioLibre) || movement.apoyoCambuche) && !detached && !bench && !ko && !koRising && !rising && action !== 'dormir'
        ? (inst.lowCeiling ??= new LowCeilingPose(inst.actionPose, group, inst.bodySource, inst.real.calzado, inst.groundContact)).plan(espacioLibre, speed, dt)
        : null;
      const handsBlocked = detached || movement.landing > 0 || action === 'recibirGolpe' || action === 'dormir';
      const pipeAllowed = !handsBlocked && !attack && action !== 'golpear' && speed < .15 && pipeT != null;
      const smokeAllowed = !handsBlocked && !attack && action !== 'golpear' && !pipeAllowed;
      const fightAllowed = !detached && !movement.landing && !movement.stunned && !ko && !koRising && !rising && !bench && !point && !pipeAllowed && !(smokeAllowed && smoke);
      const fists = fightAllowed && attack?.weapon === 'punos';
      const guardAllowed = fightAllowed && !action && !attack && !weaponId;
      const guarding = guardAllowed && combatGuard;
      const poseHit = action === 'recibirGolpe' && !detached && !ko && !koRising && !rising && !bench;
      if (inst.combatClips && (fists || guarding || poseHit)) inst.combatPose ??= new CombatPose(inst.bones, inst.combatClips);
      if (inst.weapon) inst.weapon.object.visible = !detached && !pipeAllowed && action !== 'dormir';
      if (inst.cigarette) inst.cigarette.object.visible = smokeAllowed;
      if (inst.basucoProps) {
        inst.basucoProps.pipe.object.visible = pipeAllowed;
        inst.basucoProps.lighter.object.visible = pipeAllowed;
      }
      // destino: acción especial si existe el clip (o su sustituto); si no, reposo o locomoción
      let target = gaitSpeed < 0.15 ? 'idle' : a.walk ? LOCOMOTION : 'idle';
      let scale = 1;
      if (action && !poseAction && !restingOnBed && !detached && speed < 0.15) {
        const [clip, clipScale = 1] = a[action] ? [action] : profile.id === 'default' ? ACTION_FALLBACKS[action] ?? [] : [];
        if (a[clip]) { target = clip; scale = clipScale; }
      }
      if (inst?.root) {
        const targetY = action === 'cagar' && !a.cagar ? -0.3 : 0;
        inst.root.position.y += (targetY - inst.root.position.y) * animationDamping(dt, 10);
        if (bench) {
          const angle = bench.yaw - caneYaw;
          inst.root.position.x = bench.advance * Math.sin(angle) / group.scale.x;
          inst.root.position.z = bench.advance * Math.cos(angle) / group.scale.z;
        }
      }
      preparePlayback(a, inst.playback, { target, action, progress: actionProgress, scale,
        loop: isMixamoProfile(profile.id) ? a[target]?.getClip().userData.loop : undefined });
      const walking = target === LOCOMOTION;
      const streetGait = pedestrian && weights.idle + weights[LOCOMOTION] >= 1 - 1e-7;
      if (streetGait) {
        inst.pedestrianPlayback ??= new PedestrianPlayback(weights[LOCOMOTION]);
        weights[LOCOMOTION] = inst.pedestrianPlayback.toward(gaitDt, walking, pedestrian.reset);
        weights.idle = 1 - weights[LOCOMOTION];
      } else {
        blendAnimationWeights(weights, target, dt, inst.playback.rate);
        inst.pedestrianPlayback?.reset(weights[LOCOMOTION]);
      }
      const k = animationDamping(gaitDt, 8);
      const freeToWalk = !handsBlocked && !action && !attack && !guarding && !ko && !rising && !bench && !poses && !point;
      const streetPose = pedestrianMotion?.pose && freeToWalk ? pedestrianMotion : null;
      // Caminar y correr comparten fase; su mezcla depende de la velocidad para que los pies no deslicen.
      // Con tres pasos (el del jugador) `runShare` va de 0 a 2: andar, trote y correr.
      const trot = a.trote?.getClip().userData.locomotion;
      let stepFoot = 0, strideRate = 0;
      if (locomotion) {
        const blend = sourceCadence ? { run: running && a.run ? 1 : 0 } : trot ? { run: gaitStage(gaitSpeed, locomotion, trot) } : locomotionBlend(gaitSpeed, locomotion);
        // Los peatones pueden acortar y aligerar el apoyo al apurarse. La zancada se mide
        // para esa mezcla real, sin adelantar el reloj ni mover la raíz para simular velocidad.
        const jog = streetPose?.jog && walking && a.run ? streetPose.jog : 0;
        inst.runShare += (Math.max(jog, blend.run) - inst.runShare) * k;
        // La cadencia corresponde al reparto suavizado, no al reparto futuro: evita
        // que el pie patine mientras se acelera de caminar a correr (o al frenar).
        let rate = sourceCadence
          ? (gaitSpeed < .15 ? 0 : 1 / THREE.MathUtils.lerp(locomotion.walkDuration, locomotion.runDuration ?? locomotion.walkDuration, inst.runShare))
          : trot ? stageRate(gaitSpeed, locomotion, trot, inst.runShare) : locomotionRate(gaitSpeed, locomotion, inst.runShare);
        if (streetPose?.shorten > .002 && walking) rate /= 1 - streetPose.shorten;
        if (ceiling && rate > 0 && walking) rate = gaitSpeed / ceiling.shorter(gaitSpeed / rate);
        if (streetPose?.sideRate && pedestrianMotion.elapsed > 0) {
          if (streetPose.lead && weights[LOCOMOTION] < .08) inst.phase = streetPose.lead > 0 ? .5 : 0;
          if (walking) {
            rate = Math.max(rate, streetPose.sideRate);
            // Un último tramo de pocos milímetros al llegar a una baldosa acorta
            // el avance de fase, pero no ensancha la zancada de ese único cuadro.
            const prior = streetPose.cadence || rate;
            streetPose.cadence = prior + (rate - prior) * -Math.expm1(-gaitDt * 29);
          }
          strideRate = streetPose.cadence || streetPose.sideRate;
        }
        if (airborne) {
          const aligned = !!a.walk.getClip().userData.gait;
          rate = airborneStrideRate(rate, inst.phase, movement.timeToGround, dt, aligned, movement.verticalVelocity, movement.launchSpeed > 0);
          if (aligned) stepFoot = nextFootfall(inst.phase);
        }
        const advance = streetGait ? inst.pedestrianPlayback.advance(gaitDt, rate, walking) : rate * gaitDt;
        inst.phase = movement.cartBacking || movement.guardBacking ? THREE.MathUtils.euclideanModulo(inst.phase - advance, 1) : (inst.phase + advance) % 1;
        a.walk.time = inst.phase * locomotion.walkDuration;
        if (trot) {
          a.trote.time = inst.phase * trot.walkDuration;
          a.run.time = inst.phase * trot.runDuration;
        } else if (a.run) a.run.time = inst.phase * locomotion.runDuration;
      } else {
        inst.runShare += ((running && a.run ? 1 : 0) - inst.runShare) * k;
        const direction = movement.cartBacking || movement.guardBacking ? -1 : 1;
        if (a.walk) a.walk.timeScale = direction * (sourceCadence ? 1 : THREE.MathUtils.clamp(gaitSpeed / 1.4, 0.6, 1.6));
        if (a.run) a.run.timeScale = direction * (sourceCadence ? 1 : THREE.MathUtils.clamp(gaitSpeed / 3.5, 0.7, 1.4));
      }
      const stage = inst.runShare;
      const share = trot ? { walk: Math.max(0, 1 - stage), trote: stage <= 1 ? stage : 2 - stage, run: Math.max(0, stage - 1) } : { walk: 1 - stage, run: stage };
      for (const key of Object.keys(a)) {
        const weight = key in share ? weights[LOCOMOTION] * share[key] : weights[key];
        a[key].enabled = weight > 0 || key === target;
        a[key].setEffectiveWeight(weight);
      }
      // Las capas se retiran en orden inverso al de composición; ningún frame deja
      // offsets sobre la base que evaluará el mezclador o leerá un futuro ragdoll.
      inst.lowCeiling?.restore();
      inst.conversationGaze?.restore();
      inst.cane?.restore();
      inst.bicyclePose?.restore();
      inst.weaponGrip?.restore();
      inst.groundContact?.restore();
      inst.combatPose?.restore();
      inst.actionPose.restore();
      inst.pedestrianPose?.restore();
      inst.secondaryMotion?.restore();
      inst.bodyLanguage?.restore();
      inst.hipBlend?.restore();
      inst.mixer.update(dt);
      inst.hipBlend?.apply(weights);
      // Lo que no es un paso ni un reposo es dueño del cuerpo o de las manos: la capa se retira.
      if (!inst.bodyLanguage) group.rotation.x = -ko * Math.PI / 2; // sin posturas horneadas, al menos se acuesta
      const support = bench ? benchSupportFor(inst.real, bench.portal, inst.bodyLanguage?.library?.knockout?.benchExit) : 'parque';
      const benchStance = benchStanceName(support);
      // La trayectoria completa ya incluye la postura sentada. En el otro
      // extremo debe quedar libre el reposo que esté reproduciendo el mixer.
      const playerSeat = bench?.player && inst.bodyLanguage ? (inst.playerSeat ??= bakePlayerSeat(inst, group.scale)) : null;
      // La postura de cansancio y el peso del costal vuelven al soltar las
      // manos. Mientras apoyan, encorvar el pecho las hundiría en los muslos.
      if (playerSeat) playerSeat.freeTorso = THREE.MathUtils.smoothstep(bench.rise, .48, 1);
      inst.bodyLanguage?.apply(dt, {
        stance: playerSeat ? null : stance === 'banca' ? benchStance : stance,
        koFrom: koFrom === 'banca' ? benchStance : koFrom,
        style, stanceWeight, ko, koRising, koPlan, rising, poses, speed: gaitSpeed, phase: inst.phase,
        benchRise: bench?.rise, benchSupport: support, playerSeat,
        blocked: handsBlocked || target === action || poseAction,
        handsBusy: !!attack || guarding || action === 'golpear' || pipeAllowed || !!point || (smokeAllowed && !!smoke)
      });
      inst.secondaryMotion?.apply(dt, {
        speed: gaitSpeed, load: playerSeat ? load * playerSeat.freeTorso : load, phase: inst.phase, turnRate: pedestrian ? pedestrian.angle / gaitDt : movement.turnRate,
        turnInPlace: !!pedestrian && !(inst.bodyLanguage?.hipWeight > .25),
        action: handsBlocked || attack || guarding || smoke || pipeAllowed || point ? 'gesture' : action
      });
      const bag = andar && !acabadoCivil && freeToWalk && style?.carry === 'izquierda' && inst.real.sexo === 'mujer'
        && inst.real.ropa === 'saco' && inst.bodyLanguage?.carryWeight;
      if (streetPose || bag) {
        const pose = inst.pedestrianPose ??= new PedestrianPose(inst.actionPose.joints, inst.bodySource, inst.real.calzado);
        if (streetPose) pose.apply(streetPose, inst.phase, strideRate, group.scale);
        if (bag) pose.roomForBag(inst.bodyLanguage, strideRate ? streetPose.side * streetPose.shuffle : 0);
      }
      // Un saludo o descanso horneado es dueño de la pose; no sumar encima el
      // gesto procedural. Las acciones sin clip conservan su capa identificable.
      const overlayAction = previewClip && target === action ? 'clip' : action;
      const hipLow = inst.bodyLanguage?.hipWeight ?? 0;
      const clipHit = !!inst.combatPose && poseHit && hipLow < .05;
      const clipPunch = !!inst.combatPose && fists && attack.step === 1;
      const stepSupport = inst.actionPose.apply(dt, { speed, running, action: overlayAction, actionProgress, troncoDirigido, movement, attack, clipPunch, clipHit, combatGuard: guarding && !inst.combatPose, startle: guardAllowed && !guarding ? startle : 0, smoke: smokeAllowed ? smoke : null, basuco: pipeAllowed ? pipeT : null, look: glance, point, hipLow, step: stepFoot });
      if (inst.combatPose) {
        if (clipHit) inst.combatPose.hit(actionProgress ?? 0);
        else if (fists || guarding || (guardAllowed && inst.combatPose.guardWeight)) inst.combatPose.fight(dt, fists ? attack : null, guarding);
        else inst.combatPose.reset();
      }
      const contact = fists && attack.contact && hipLow < .05 && apoyarPuno(inst.actionPose, attack, speed);
      const onFoot = (!action || action === 'golpear') && !handsBlocked && !hipLow && !ko && !koRising && !bench && !rising && !inst.actionPose.sleep?.weight
        && weights.idle + weights[LOCOMOTION] >= 1 - 1e-7;
      inst.groundContact?.apply(!detached && (isMixamoProfile(profile.id) || onFoot || (playerSeat && bench.rise > .8)), inst.pedestrianPose?.support);
      if (stepSupport) inst.actionPose.fitFeetToSteps(movement.footSupport, movement.footSupportHeight);
      if (contact) ajustarNudillos(inst.actionPose, attack, contact);
      if (inst.weapon?.object.visible) inst.weaponGrip?.apply();
      inst.conversationGaze?.update(dt, conversationEye, !(ko || rising || running || attack || smoke || pipeAllowed || point || action || handsBlocked), conversationNod);
      inst.face?.update(dt, inst.conversationGaze, glance, action === 'dormir' || stance === 'dormido' || ko > .42,
        startle, poseHit && (actionProgress ?? 0) < .55, speaking || stance === 'hablar', running,
        action === 'saludo' || !!movement.reply?.smile);
      inst.cigarette?.setGlow(emberGlow(smokeAllowed ? smoke?.puff : null));
      if (pipeAllowed) inst.basucoProps?.update(pipeT);
      inst.accessories?.update();
      if (inst.carrySack) {
        carryLoad = load;
        inst.carrySack.update(dt, carryLoad);
      }
      ceiling?.apply(inst.phase, !freeToWalk || smoke || pipeAllowed || movement.reply?.hand,
        stepSupport || movement.landing, movement.apoyoCambuche, inst.carrySack?.mesh);
      if (inst.cane) {
        const handFree = !handsBlocked && !poseAction && !attack && !point
          && (!stance || stance.startsWith('mirar-') || stance === 'cambiar-peso');
        inst.cane.update(dt, { phase: inst.phase, speed: gaitSpeed, running, active: koRising || !ko && handFree,
          rising: koRising || rising, groundHeight: caneGround, yaw: caneYaw });
      }
      if (inst.swaying.length) swayStreetProps(inst.swaying, inst.phase, (weights[LOCOMOTION] ?? 0) * (1 + Math.min(stage, 1) * .5));
    }
  };
}
