import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRealisticCharacter, loadCatalog, normalizeReal, optionsFor } from '../src/character/RealisticCharacter.js';
import { GARMENTS, streetMaterialSeed, streetWetness } from '../src/character/streetMaterials.js';
import { createClothingMoisture } from '../src/character/clothingMoisture.js';
import { STREET_CANE_GRIP, STREET_CANE_LENGTH } from '../src/character/streetCane.js';
import { DEFAULT_LOOK, PALETTES } from '../src/character/look.js';
import { Npc } from '../src/entities/Npc.js';
import { seededRandom } from '../src/entities/npc/mind.js';
import { Player } from '../src/entities/Player.js';
import { nightEffects } from '../src/systems/Shelter.js';
import { ARCHETYPES, personLook } from '../src/character/archetypes.js';
import { RISE_TIME } from '../src/character/BodyLanguage.js';
import { createSkinSupport } from '../src/character/mixamoGrounding.js';
import { BENCH_EXIT, benchPush } from '../src/character/stances.js';
import { neighborFinish } from '../src/character/neighborFinish.js';
import { PoliceOfficer } from '../src/entities/PoliceOfficer.js';

// Con los cuerpos y las prendas reales del catálogo: es donde un plano de cintura o un filtro de medias fallaría.
globalThis.ProgressEvent ??= class { constructor(type, values) { Object.assign(this, { type }, values); } };
const models = fileURLToPath(new URL('../public/models/', import.meta.url));
const originalFetch = globalThis.fetch;
const skinDetail = new THREE.Texture();
const detailLoads = [];

async function parseAsset(url) {
  const file = path.join(models, url.replace(/^\/models\//, ''));
  const parser = new GLTFLoader();
  parser.register(() => ({ name: 'CHECK_TEXTURE', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  if (file.endsWith('.glb')) {
    const bytes = readFileSync(file);
    return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  }
  const json = JSON.parse(readFileSync(file));
  json.extensionsUsed = (json.extensionsUsed ?? []).filter(name => name !== 'EXT_texture_webp');
  json.extensionsRequired = (json.extensionsRequired ?? []).filter(name => name !== 'EXT_texture_webp');
  for (const texture of json.textures ?? []) {
    texture.source = texture.extensions?.EXT_texture_webp?.source ?? texture.source;
    delete texture.extensions;
  }
  for (const buffer of json.buffers) buffer.uri = 'data:application/octet-stream;base64,' + readFileSync(path.join(path.dirname(file), buffer.uri)).toString('base64');
  return parser.parseAsync(JSON.stringify(json), '');
}

test.before(() => {
  mock.method(globalThis, 'fetch', (url, ...rest) => url === '/models/personaje/catalogo.json'
    ? Promise.resolve(new Response(readFileSync(path.join(models, 'personaje/catalogo.json'))))
    : originalFetch(url, ...rest));
  mock.method(GLTFLoader.prototype, 'loadAsync', parseAsset);
  mock.method(THREE.TextureLoader.prototype, 'loadAsync', async url => {
    detailLoads.push(url);
    return skinDetail;
  });
});
test.after(() => mock.restoreAll());

const TONOS = { arriba: '#223344', abajo: '#556677', patron: 'rayas', patronColor: '#8a2a20' };
const SIMPLE = { pelo: 'calvo', barba: 'ninguna', calzado: 'tenis', cabeza: 'sin-sombrero' };

function compiled(material) {
  const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader, {});
  return shader;
}
const meshesOf = (character, surface) => {
  const meshes = [];
  character.group.traverse(node => { if (node.isSkinnedMesh && node.material.userData.streetSurface === surface) meshes.push(node); });
  return meshes;
};
const triangles = meshes => meshes.reduce((total, mesh) => total + mesh.geometry.index.count / 3, 0);

test('el modelo liviano no descarga los poros, y el completo los trae', async () => {
  const far = await createRealisticCharacter({ real: SIMPLE }, { lod: true });
  assert.deepEqual(detailLoads, [], 'los poros solo son del modelo completo');
  assert.equal(meshesOf(far, 'skin')[0].material.normalMap, null);
  const near = await createRealisticCharacter({ real: SIMPLE });
  assert.equal(meshesOf(near, 'skin')[0].material.normalMap, skinDetail);
  far.dispose();
  near.dispose();
});

test('la ropa de obra se ve en los dos modelos con casco, solo en las prendas que la llevan', async () => {
  const cases = [
    ['obrero', 'hombre', 'overol', '#e3e1da', 1],
    ['obrero', 'hombre', 'chaqueta', '#d7a92c', 2],
    ['obrero', 'mujer', 'saco', '#c8662a', 3],
    ['obrero', 'mujer', 'saco', null, 0],
    ['obrero', 'hombre', 'camiseta', '#d7a92c', 0],
    ['oficinista', 'hombre', 'chaqueta', '#d7a92c', 0]
  ];
  const keys = new Set();
  for (const [arquetipo, sexo, ropa, color, style] of cases) {
    const look = personLook({ arquetipo, piel: 2, peloColor: 0, real: { ...SIMPLE, pelo: 'corto', sexo, edad: 'adulto', ropa,
      accesorios: color ? [{ id: 'casco', color }] : [] } });
    const full = await createRealisticCharacter(look);
    const proxy = await createRealisticCharacter(look, { lod: true });
    try {
      const fullHelmet = full.group.getObjectByName('prop-casco');
      const proxyHelmet = proxy.group.getObjectByName('prop-casco');
      if (color) {
        assert.equal(fullHelmet.geometry, proxyHelmet.geometry);
        assert.equal(fullHelmet.material, proxyHelmet.material);
      } else assert.ok(!fullHelmet && !proxyHelmet);
      for (const character of [full, proxy]) for (const mesh of meshesOf(character, 'fabric')) {
        assert.equal(compiled(mesh.material).uniforms.uStreetWorkwear.value, style, `${arquetipo}, ${ropa}`);
        keys.add(mesh.material.customProgramCacheKey());
      }
    } finally { full.dispose(); proxy.dispose(); }
  }
  assert.equal(keys.size, 1, 'las cintas se activan en el programa de tela compartido');
});

test('el chaleco del reciclador usa la tela compartida y viaja con su único costal en ambas mallas', async () => {
  const cases = [
    ['reciclador', 'lona', 'hombre', 'overol', true, 1],
    ['reciclador', 'acolchado', 'mujer', 'saco', true, 2],
    ['reciclador', undefined, 'mujer', 'rota', true, 0],
    ['reciclador', 'lona', 'hombre', 'camiseta', false, 0],
    ['habitante', 'acolchado', 'mujer', 'saco', false, 0]
  ];
  const keys = new Set();
  for (const [arquetipo, chalecoReciclador, sexo, ropa, carrying, variant] of cases) {
    const look = personLook({ arquetipo, chalecoReciclador, piel: 3, peloColor: 0, real: { ...SIMPLE, pelo: 'corto', sexo, edad: 'adulto', ropa,
      accesorios: carrying ? [{ id: 'costal', color: '#5f5a4a' }] : [] } });
    for (const lod of [false, true]) {
      const character = await createRealisticCharacter(look, { lod });
      try {
        const sacks = character.group.getObjectsByProperty('name', 'prop-costal');
        assert.equal(sacks.length, Number(carrying));
        if (carrying) assert.match(sacks[0].parent.name, /Spine2$/i);
        for (const mesh of meshesOf(character, 'fabric')) {
          const { uniforms } = compiled(mesh.material);
          assert.equal(uniforms.uStreetRecyclerVest.value, variant);
          assert.equal(uniforms.uStreetWet, streetWetness);
          keys.add(mesh.material.customProgramCacheKey());
        }
        assert.ok(meshesOf(character, 'skin').every(mesh => compiled(mesh.material).uniforms.uStreetRecyclerVest.value === 0));
      } finally { character.dispose(); }
    }
  }
  assert.equal(keys.size, 1);
});

test('la carga realista va en un solo costal aun si se elige mochila al cambiar de ropa', async () => {
  const look = { v: 2, real: { ...SIMPLE, sexo: 'hombre', edad: 'adulto', ropa: 'chaqueta' } };
  const player = await createRealisticCharacter(look, { costalJugador: true });
  const preview = await createRealisticCharacter(look);
  const sack = (character, name) => character.group.getObjectByName(`prop-${name}`);
  try {
    const mesh = sack(player, 'costal-jugador');
    assert.match(mesh.parent.name, /spine2$/i);
    assert.equal(sack(preview, 'costal-jugador'), undefined);
    assert.equal(mesh.visible, false);
    player.update(0, { load: .02 });
    assert.equal(mesh.visible, false);
    const position = new THREE.Vector3();
    const depth = load => {
      player.update(0, { load });
      let z = Infinity;
      // La cuerda sobresale al estar plegado; comparar abajo, donde va la carga.
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        mesh.getVertexPosition(i, position);
        if (position.y < -.26) z = Math.min(z, position.z);
      }
      return z;
    };
    const light = depth(.025);
    assert.equal(mesh.visible, true);
    assert.ok(depth(.5) < light - .04);
    assert.ok(depth(1) < light - .1);

    const chosen = { ...look, accesorios: ['mochila'], real: { ...look.real, ropa: 'camisa' } };
    await player.setLook(chosen);
    await preview.setLook(chosen);
    const carried = sack(player, 'mochila');
    const empty = sack(preview, 'mochila');
    assert.deepEqual(carried.morphTargetInfluences, [0, 1], 'cambiarse conserva la carga');
    assert.ok(empty.visible && empty.morphTargetInfluences[1] === 0, 'la mochila elegida se ve vacía en el creador');
    assert.equal(sack(player, 'costal-jugador'), undefined, 'la mochila se llena sin superponer un costal');
    assert.equal(carried.geometry, empty.geometry);
    assert.equal(carried.material.map, empty.material.map);

    const dry = carried.material.color.r, dryRoughness = carried.material.roughness;
    streetWetness.value = 1;
    player.update(0, { load: .5 });
    assert.ok(carried.material.color.r < dry);
    assert.ok(carried.material.roughness < dryRoughness);
  } finally {
    streetWetness.value = 0;
    player.dispose();
    preview.dispose();
  }
});

/** Altura media en reposo, por área y en fracción de la estatura, de cada zona: no depende de cuántos vértices tenga la malla. */
function zoneHeights(meshes) {
  const zones = [{ y: 0, area: 0 }, { y: 0, area: 0 }], triangle = new THREE.Triangle();
  for (const mesh of meshes) {
    const rest = compiled(mesh.material).uniforms.uStreetRestMatrix.value;
    const { index, attributes: { position, streetZone } } = mesh.geometry;
    assert.ok(streetZone, `${mesh.name} sin zonas`);
    assert.equal(streetZone.count, position.count);
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      triangle.setFromAttributeAndIndices(position, a, index.getX(i + 1), index.getX(i + 2));
      for (const corner of [triangle.a, triangle.b, triangle.c]) corner.applyMatrix4(rest);
      const zone = zones[streetZone.array[a] > 127 ? 1 : 0], area = triangle.getArea();
      zone.y += area * (triangle.a.y + triangle.b.y + triangle.c.y) / 3;
      zone.area += area;
    }
  }
  return zones.map(({ y, area }) => area ? y / area : null);
}

test('la misma persona lleva los mismos colores en los dos modelos, y el liviano se pinta las cejas', async () => {
  const look = { piel: 3, peloColor: 2, desgaste: 2, real: { sexo: 'hombre', edad: 'mayor', pelo: 'corto', barba: 'ninguna', ropa: 'camisa', calzado: 'botas', tonos: TONOS } };
  const near = await createRealisticCharacter(look);
  const far = await createRealisticCharacter(look, { lod: true });
  const skin = character => meshesOf(character, 'skin')[0].material;
  assert.equal(skin(near).color.getHexString(), skin(far).color.getHexString());
  const { uniforms: nearSkin } = compiled(skin(near)), { uniforms: farSkin } = compiled(skin(far));
  for (const name of ['uStreetWear', 'uStreetSeed', 'uStreetStubble']) assert.equal(nearSkin[name].value, farSkin[name].value, name);
  assert.deepEqual(nearSkin.uStreetFaceTint.value.toArray(), farSkin.uStreetFaceTint.value.toArray());
  assert.equal(nearSkin.uStreetBrows.value.w, 0, 'el completo tiene cejas de verdad');
  assert.ok(farSkin.uStreetBrows.value.w > .5);
  const hair = meshesOf(near, 'hair').find(mesh => !/eyebrow/i.test(mesh.name)).material;
  const farHair = meshesOf(far, 'hair').find(mesh => !/eyebrow/i.test(mesh.name)).material;
  assert.equal(hair.color.getHexString(), farHair.color.getHexString());
  assert.equal(farSkin.uStreetBrows.value.x, hair.color.r);
  const cloth = character => compiled(meshesOf(character, 'fabric')[0].material).uniforms;
  for (const name of ['uStreetTop', 'uStreetBottom', 'uStreetPatternColor']) assert.equal(cloth(near)[name].value.getHexString(), cloth(far)[name].value.getHexString());
  near.dispose();
  far.dispose();
});

test('toda prenda de cada cuerpo separa arriba y abajo, igual en los dos modelos', async () => {
  const catalog = await loadCatalog();
  for (const { sexo, edad } of catalog.cuerpos) {
    for (const { id: ropa } of optionsFor(catalog, 'ropa', sexo)) {
      const label = `${sexo} ${edad} ${ropa}`;
      assert.ok(GARMENTS[ropa], `${label}: falta en la tabla de prendas`);
      const real = { ...SIMPLE, sexo, edad, ropa, tonos: TONOS };
      const near = await createRealisticCharacter({ real });
      const far = await createRealisticCharacter({ real }, { lod: true });
      const [nearTop, nearBottom] = zoneHeights(meshesOf(near, 'fabric'));
      const [farTop, farBottom] = zoneHeights(meshesOf(far, 'fabric'));
      assert.ok(nearTop !== null && nearBottom !== null, `${label}: le falta una zona`);
      assert.ok(farTop !== null && farBottom !== null, `${label} liviano: le falta una zona`);
      assert.ok(nearTop > nearBottom + .12 && nearTop > .55, `${label}: arriba ${nearTop}, abajo ${nearBottom}`);
      assert.ok(Math.abs(nearTop - farTop) < .05 && Math.abs(nearBottom - farBottom) < .05,
        `${label}: completo ${nearTop} y ${nearBottom}, liviano ${farTop} y ${farBottom}`);
      near.dispose();
      far.dispose();
    }
  }
});

test('los programas no se multiplican con la persona, los tonos ni el modelo', async () => {
  const looks = [
    { piel: 0, desgaste: 0, real: { sexo: 'hombre', edad: 'joven', pelo: 'corto', barba: 'bigote', ropa: 'buzo', calzado: 'tenis' } },
    { piel: 4, desgaste: 2, real: { sexo: 'hombre', edad: 'mayor', pelo: 'desordenado', barba: 'larga', ropa: 'overol', calzado: 'botas', tonos: TONOS } },
    { piel: 2, desgaste: 1, real: { sexo: 'mujer', edad: 'adulto', pelo: 'cola', ropa: 'blusa', calzado: 'zapatos', tonos: { ...TONOS, patron: 'franela' } } }
  ];
  const keys = new Map();
  for (const lod of [false, true]) for (const look of looks) {
    const character = await createRealisticCharacter(look, { lod });
    character.group.traverse(node => {
      const kind = node.isSkinnedMesh && node.material.userData.streetSurface;
      if (!kind || kind === 'eyes') return;
      if (!keys.has(kind)) keys.set(kind, new Set());
      keys.get(kind).add(node.material.customProgramCacheKey());
    });
    character.dispose();
  }
  assert.deepEqual([...keys.keys()].sort(), ['beard', 'fabric', 'hair', 'shoes', 'skin']);
  for (const [kind, values] of keys) assert.equal(values.size, 1, `${kind}: ${[...values]}`);
});

test('las medias se quitan bajo el pantalón largo, se quedan con el short, y las botas no pierden nada', async () => {
  const shoes = async (ropa, calzado, options) => {
    const character = await createRealisticCharacter({ real: { ...SIMPLE, sexo: 'mujer', edad: 'adulto', ropa, calzado } }, options);
    const value = meshesOf(character, 'shoes');
    character.dispose();
    return value;
  };
  for (const options of [{}, { lod: true }]) {
    for (const calzado of ['tenis', 'tenis-rotos', 'zapatos']) {
      const covered = await shoes('blusa', calzado, options), bare = await shoes('short', calzado, options);
      assert.ok(triangles(covered) < triangles(bare), `${calzado}: ${triangles(covered)} contra ${triangles(bare)}`);
      assert.ok(triangles(covered) > triangles(bare) * .3, 'el zapato sigue ahí');
      assert.equal(covered[0].geometry.attributes.position, bare[0].geometry.attributes.position, 'comparte los datos del zapato');
    }
    assert.equal(triangles(await shoes('blusa', 'botas', options)), triangles(await shoes('short', 'botas', options)));
  }
  const again = await shoes('blusa', 'tenis');
  assert.equal(again[0].geometry, (await shoes('saco', 'tenis'))[0].geometry, 'una sola geometría recortada por zapato');
});

test('el pelo es sólido y el crespo pierde los cuadritos sueltos', async () => {
  const hairOf = async pelo => {
    const character = await createRealisticCharacter({ real: { ...SIMPLE, pelo } });
    const hair = meshesOf(character, 'hair').filter(mesh => !/eyebrow/i.test(mesh.name));
    return { character, hair };
  };
  const { character, hair } = await hairOf('crespo');
  assert.equal(hair[0].material.depthWrite, true);
  assert.equal(hair[0].material.transparent, false);
  assert.equal(hair[0].material.side, THREE.DoubleSide);
  const catalog = await loadCatalog();
  const { piezas } = catalog.cuerpos.find(body => body.sexo === 'hombre' && body.edad === 'adulto');
  const source = await parseAsset(`/models/personaje/hombre-adulto/${piezas.crespo.file}`);
  let sourceTriangles = 0;
  source.scene.traverse(node => { if (node.isSkinnedMesh) sourceTriangles += node.geometry.index.count / 3; });
  assert.ok(triangles(hair) < sourceTriangles, `${triangles(hair)} contra ${sourceTriangles}`);
  assert.ok(triangles(hair) > sourceTriangles * .3, 'la mata de pelo sigue ahí');
  character.dispose();
  const straight = await hairOf('corto');
  assert.ok(straight.hair.every(mesh => mesh.material.depthWrite));
  straight.character.dispose();
});

test('el pelo que lo pide lleva su ajuste, y los demás no', async () => {
  const uniformsOf = async pelo => {
    const character = await createRealisticCharacter({ real: { ...SIMPLE, pelo } });
    const { uniforms } = compiled(meshesOf(character, 'hair').find(mesh => !/eyebrow/i.test(mesh.name)).material);
    character.dispose();
    return uniforms;
  };
  assert.equal((await uniformsOf('crespo')).uStreetCurl.value, 1);
  assert.equal((await uniformsOf('corto')).uStreetCurl.value, 0);
  assert.equal((await uniformsOf('rapado')).uHairContrast.value, .4, 'parches que serían camuflado en las canas');
  assert.equal((await uniformsOf('corto')).uHairContrast.value, 1);
});

test('los grupos del crespo conservan la implantación y las piezas se comparten en cada nivel', async () => {
  const hair = character => meshesOf(character, 'hair').find(mesh => !/eyebrow/i.test(mesh.name));
  for (const lod of [false, true]) for (const sexo of ['hombre', 'mujer']) for (const edad of ['joven', 'adulto', 'mayor']) {
    const look = { real: { ...SIMPLE, sexo, edad, pelo: 'crespo' } };
    const base = await createRealisticCharacter(look, { lod });
    const styled = await createRealisticCharacter(look, { lod, acabadoCivil: true });
    const repeat = await createRealisticCharacter(look, { lod, acabadoCivil: true });
    try {
      const source = hair(base).geometry, relief = hair(styled).geometry;
      assert.equal(hair(repeat).geometry, relief);
      assert.equal(source.index, relief.index);
      for (const attribute of ['uv', 'skinIndex', 'skinWeight']) assert.equal(source.attributes[attribute], relief.attributes[attribute]);
      const before = source.attributes.position, after = relief.attributes.position;
      assert.equal(before.count, after.count);
      let maxDisplacement = 0;
      const used = new Set(source.index.array);
      let minY = Infinity;
      for (const i of used) minY = Math.min(minY, before.getY(i));
      for (const i of used) {
        const shift = Math.hypot(before.getX(i) - after.getX(i), before.getY(i) - after.getY(i), before.getZ(i) - after.getZ(i));
        maxDisplacement = Math.max(maxDisplacement, shift);
        if (before.getY(i) < minY + .017) assert.equal(shift, 0, 'implantación baja intacta');
      }
      assert.ok(maxDisplacement > .006 && maxDisplacement < .017, `${sexo} ${edad} ${lod}: ${maxDisplacement}`);
      assert.equal(hair(styled).material.color.getHexString(), hair(base).material.color.getHexString());
      assert.equal(compiled(hair(styled).material).uniforms.uStreetCurlRelief.value, 1);
    } finally {
      for (const character of [base, styled, repeat]) character.dispose();
    }
  }
  const covered = await createRealisticCharacter({ real: { ...SIMPLE, pelo: 'crespo', cabeza: 'gorro-lana' } }, { acabadoCivil: true });
  const straight = await createRealisticCharacter({ real: { ...SIMPLE, pelo: 'corto' } }, { acabadoCivil: true });
  try {
    for (const character of [covered, straight]) assert.equal(compiled(hair(character).material).uniforms.uStreetCurlRelief.value, 0);
  } finally { covered.dispose(); straight.dispose(); }
});

test('el pantalón ancho queda debajo de la prenda y solo el saco le mete la pretina', async () => {
  const waists = async ropa => {
    const character = await createRealisticCharacter({ real: { ...SIMPLE, ropa } });
    const value = meshesOf(character, 'fabric').map(mesh => ({ pants: /pants/i.test(mesh.name), mesh, waist: compiled(mesh.material).uniforms.uStreetWaist.value, margin: compiled(mesh.material).uniforms.uStreetMargin.value }));
    character.dispose();
    return value;
  };
  for (const ropa of ['saco', 'rota']) {
    const parts = await waists(ropa), pants = parts.find(part => part.pants), top = parts.find(part => !part.pants);
    assert.ok(pants && top, ropa);
    assert.ok(pants.margin < top.margin, 'la camisa va por fuera');
    assert.ok(pants.waist.x < pants.mesh.geometry.boundingBox.max.y, 'la pretina baja');
    assert.equal(top.waist.x, 1e6, 'la camisa no se recorta');
    assert.equal(pants.waist.z > 0, ropa === 'saco', 'en la rota, se vería la piel por los dientes');
  }
});

test('el desgaste sale de la apariencia, y el de las piezas manda si lo traen', async () => {
  const wear = async look => {
    const character = await createRealisticCharacter(look);
    const value = meshesOf(character, 'fabric').map(mesh => compiled(mesh.material).uniforms.uStreetWear.value);
    character.dispose();
    return value[0];
  };
  assert.equal(await wear({ real: SIMPLE }), 1, 'sin dato, el inicial');
  assert.equal(await wear({ desgaste: 1, real: SIMPLE }), .5);
  assert.equal(await wear({ desgaste: 2, real: { ...SIMPLE, desgaste: 0 } }), 0);
});

test('tonos: pasan por el catálogo, los rotos se quitan y el uniforme manda', async () => {
  const catalog = await loadCatalog();
  assert.deepEqual(normalizeReal(catalog, { tonos: TONOS }).tonos, TONOS);
  assert.equal('tonos' in normalizeReal(catalog, {}), false);
  assert.equal('tonos' in normalizeReal(catalog, { tonos: { arriba: 'azul', abajo: '#556677' } }), false);
  const tint = async look => {
    const character = await createRealisticCharacter(look);
    const { uniforms } = compiled(meshesOf(character, 'fabric')[0].material);
    character.dispose();
    return uniforms.uStreetTint.value;
  };
  assert.equal(await tint({ real: { ...SIMPLE, ropa: 'camisa', tonos: TONOS } }), 1);
  assert.equal(await tint({ real: { ...SIMPLE, ropa: 'camisa' } }), 0, 'sin tonos queda la textura original');
  assert.equal(await tint({ uniforme: '#112233', real: { ...SIMPLE, ropa: 'camisa', tonos: TONOS } }), 0, 'el uniforme ya tiene su color');
});

test('chaqueta y buzo conservan el relieve UV y la oclusión con el color propio del uniforme', async () => {
  for (const ropa of ['chaqueta', 'buzo']) for (const lod of [false, true]) {
    const real = { ...SIMPLE, sexo: 'hombre', edad: 'adulto', ropa, tonos: TONOS };
    const uniform = await createRealisticCharacter({ uniforme: '#161618', desgaste: 0, real }, { lod });
    const civil = await createRealisticCharacter({ real }, { lod, acabadoCivil: true });
    try {
      const [material, other] = [uniform, civil].map(person => meshesOf(person, 'fabric')[0].material);
      assert.equal(material.color.getHexString(), '161618');
      assert.equal(compiled(material).uniforms.uStreetClothUniform.value, 1);
      assert.equal(compiled(other).uniforms.uStreetClothUniform.value, 0);
      assert.equal(compiled(material).uniforms.uStreetTint.value, 0);
      assert.ok(material.normalMap?.isTexture && material.roughnessMap?.isTexture);
      assert.notEqual(material.normalMap, material.roughnessMap);
      assert.equal(material.normalMap, other.normalMap);
      assert.equal(material.aoMap, material.roughnessMap);
      assert.equal(material.aoMap, other.aoMap);
      assert.equal(material.aoMap.channel, 0);
      assert.equal(material.metalness, 0);
    } finally {
      uniform.dispose();
      civil.dispose();
    }
  }
});

test('los acabados civiles siguen a la persona al cambiar de modelo y de ropa', async () => {
  const real = { ...SIMPLE, ropa: 'saco', tonos: TONOS, desgaste: 0 };
  const look = personLook({ piel: 4, peloColor: 1, real });
  const explicitLook = { piel: 4, peloColor: 1, real };
  const near = await createRealisticCharacter(look);
  const far = await createRealisticCharacter(look, { lod: true });
  const player = await createRealisticCharacter(explicitLook, { acabadoCivil: true });
  const assigned = await createRealisticCharacter(explicitLook);
  const uniform = await createRealisticCharacter({ ...look, uniforme: '#112233' }, { acabadoCivil: true });
  const material = (character, kind) => meshesOf(character, kind)[0].material;
  const uniforms = (character, kind) => compiled(material(character, kind)).uniforms;

  try {
    for (const kind of ['fabric', 'shoes', 'skin']) {
      for (const character of [near, far, player]) assert.equal(uniforms(character, kind).uStreetCivil.value, 1);
      for (const character of [assigned, uniform]) assert.equal(uniforms(character, kind).uStreetCivil.value, 0);
      assert.equal(material(near, kind).customProgramCacheKey(), material(assigned, kind).customProgramCacheKey());
    }
    const cloth = uniforms(near, 'fabric');
    assert.ok(cloth.uStreetUpperCloth.value.x > cloth.uStreetLowerCloth.value.x, 'lana y lona tienen asperezas distintas');
    for (const name of ['uStreetUpperCloth', 'uStreetLowerCloth']) {
      assert.deepEqual(cloth[name].value.toArray(), uniforms(far, 'fabric')[name].value.toArray());
    }
    const oldRubber = uniforms(player, 'shoes').uStreetRubber.value.getHexString();
    await player.setLook({ ...explicitLook, real: { ...real, calzado: 'botas' } });
    const boots = uniforms(player, 'shoes');
    assert.equal(boots.uStreetCivil.value, 1);
    assert.notEqual(boots.uStreetRubber.value.getHexString(), oldRubber);
  } finally {
    for (const character of [near, far, player, assigned, uniform]) character.dispose();
  }
});

test('el uniforme azul comparte sus gráficos entre agentes y LOD, y deja intacta la camisa del civil al reaparecer', async () => {
  const texts = [];
  const ctx = new Proxy({ fillText(word) { texts.push(word); } }, { get: (target, key) => target[key] ?? (() => {}) });
  const oldDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const scene = new THREE.Scene();
  const agents = [];
  let civilian;
  const worn = (character, name) => character.group.getObjectByName(name);
  const shirt = character => worn(character, 'personajemale_casualsuit01').material;
  const cap = character => worn(character, 'Gorra de patrulla');
  const spawn = async role => {
    const officer = new PoliceOfficer(scene, { role });
    agents.push(officer);
    await officer.preload();
    return officer;
  };
  try {
    const real = { sexo: 'hombre', edad: 'adulto', ropa: 'camisa', pelo: 'rapado', calzado: 'botas', tonos: TONOS };
    civilian = await createRealisticCharacter({ real, accesorios: ['gorra'] }, { acabadoCivil: true });
    const base = shirt(civilian), baseMap = base.map, baseVersion = baseMap.version, baseKey = base.customProgramCacheKey();
    const partner = await spawn('acompanante'), driver = await spawn('conductor');
    const crown = cap(partner.fullChar), atlas = compiled(crown.material).uniforms.uPatrolFabric.value;
    assert.ok(texts.includes('POLICÍA') && texts.includes('BZ-07') && texts.includes('BOGOTÁ'));
    assert.ok(crown.geometry.index.count > cap(partner.lodChar).geometry.index.count);
    for (const officer of agents) for (const model of [officer.fullChar, officer.lodChar]) {
      const cloth = compiled(shirt(model));
      assert.equal(cloth.uniforms.uPatrolFabric.value, atlas);
      assert.equal(cap(model).material, crown.material);
      assert.equal(worn(model, officer === driver ? 'Micrófono de solapa' : 'Radio al pecho').parent.name.endsWith('Spine2'), true);
    }
    assert.notEqual(shirt(partner.fullChar), base);
    assert.equal(shirt(partner.fullChar).map, baseMap);
    const disposed = [];
    for (const [name, resource] of Object.entries({ atlas, baseMap, crown: crown.material, shape: crown.geometry, own: shirt(partner.fullChar) })) {
      resource.addEventListener('dispose', () => disposed.push(name));
    }
    partner.dispose();
    const replacement = await spawn('acompanante');
    assert.deepEqual(disposed, ['own']);
    assert.equal(cap(replacement.fullChar).geometry, crown.geometry);
    assert.equal(compiled(shirt(driver.lodChar)).uniforms.uPatrolFabric.value, atlas);
    assert.equal(compiled(shirt(replacement.fullChar)).uniforms.uPatrolFabric.value, atlas);
    assert.equal(base.map, baseMap);
    assert.equal(baseMap.version, baseVersion);
    assert.equal(base.customProgramCacheKey(), baseKey);
    assert.equal(compiled(base).uniforms.uPatrolFabric, undefined);
    assert.equal(cap(civilian), undefined);
  } finally {
    for (const officer of agents) officer.dispose();
    civilian?.dispose();
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
  }
});

// Comprobar el signo del salpique contra los huesos que mueven cada lado,
// en los vértices visibles de la pantorrilla y del calzado.
function checkSplashSides(player, kind, clothes) {
  const legs = new Set(), p = new THREE.Vector3();
  for (const mesh of meshesOf(player, kind)) {
    const { uniforms } = compiled(mesh.material);
    assert.equal(uniforms.uStreetWet, clothes.wetUniform);
    assert.equal(uniforms.uStreetSplash, clothes.splashUniform);
    const { position, skinIndex, streetZone } = mesh.geometry.attributes;
    for (const i of new Set(mesh.geometry.index.array)) {
      p.fromBufferAttribute(position, i).applyMatrix4(uniforms.uStreetRestMatrix.value);
      if (p.y > .25 || Math.abs(p.x) < .03) continue;
      if (kind === 'fabric') assert.ok(streetZone.getX(i) > .5);
      const side = p.x > 0 ? 'Left' : 'Right';
      assert.ok(mesh.skeleton.bones[skinIndex.getX(i)].name.includes(side), kind + ' ' + side);
      legs.add(side);
    }
  }
  assert.equal(legs.size, 2, kind);
}

test('dos obreros con la misma ropa conservan su propia humedad y el lado del salpique al cambiar de detalle', async t => {
  const scene = new THREE.Scene(), weather = streetWetness.value;
  const spawn = () => new Npc(scene, new THREE.Vector3(), {
    arquetipo: 'obrero', sexo: 'hombre', personRandom: seededRandom(3), facing: Math.PI / 2
  });
  const first = spawn(), other = spawn();
  t.after(() => { first.dispose(); other.dispose(); streetWetness.value = weather; });
  await first.ready;
  const clothes = first.clothingMoisture;
  const look = structuredClone(first.look);
  first.person.paraguas = null;
  first.wait = 0;
  first._updateConduct(4, { isRaining: true, rain: .7 });
  first.reactToSplash(0, -1, .64);
  first.root.rotation.y = -Math.PI / 2;
  assert.ok(clothes.wetness > .3 && clothes.wetness < .5);
  assert.deepEqual(clothes.splashUniform.value.toArray(), [.8, 0]);
  // El modelo completo se carga cuando la ropa ya está mojada.
  await first.preload();
  await other.preload();
  streetWetness.value = 1;
  assert.deepEqual(first.look, look);
  assert.deepEqual(first.look, other.look);
  assert.notEqual(clothes, other.clothingMoisture);
  let previous = .8;
  for (const model of ['fullChar', 'lodChar']) {
    first._updateDetail(model === 'fullChar' ? 3 : 14);
    assert.equal(first.character, first[model]);
    for (const kind of ['fabric', 'shoes']) {
      checkSplashSides(first.character, kind, clothes);
      const [a, b] = [first, other].map(n => meshesOf(n[model], kind)[0]);
      assert.equal(a.geometry.attributes.position, b.geometry.attributes.position);
      assert.equal(a.material.map, b.material.map);
      assert.notEqual(a.material, b.material);
      assert.equal(a.material.customProgramCacheKey(), b.material.customProgramCacheKey());
      const wet = compiled(a.material), dry = compiled(b.material);
      assert.equal(wet.fragmentShader, dry.fragmentShader);
      assert.equal(wet.uniforms.uStreetWet.value, clothes.wetness);
      assert.equal(wet.uniforms.uStreetSplash.value.x, previous);
      assert.equal(dry.uniforms.uStreetWet.value, 0);
      assert.equal(dry.uniforms.uStreetSplash.value.lengthSq(), 0);
      const version = a.material.version;
      first._updateConduct(.5, {});
      assert.equal(a.material.version, version);
      assert.ok(wet.uniforms.uStreetSplash.value.x < previous);
      previous = wet.uniforms.uStreetSplash.value.x;
      assert.equal(wet.uniforms.uStreetSplash.value.y, 0);
      assert.equal(streetWetness.value, 1);
    }
  }
});

test('la misma prenda puede estar mojada en el jugador, seca en el creador y bajo la lluvia en la calle', async () => {
  const weather = streetWetness.value;
  const look = { ...DEFAULT_LOOK, real: { ...SIMPLE, pelo: 'corto', sexo: 'hombre', edad: 'adulto', ropa: 'saco' } };
  const clothes = createClothingMoisture();
  const owner = new Player(new THREE.Scene(), {}, null, null, { clothingMoisture: clothes });
  owner.setLook(look);
  await owner.setModel('realista');
  const player = owner.character;
  const preview = await createRealisticCharacter(look, { acabadoCivil: true, clothingMoisture: createClothingMoisture() });
  const neighbor = await createRealisticCharacter(look);
  try {
    const materials = [];
    for (const kind of ['fabric', 'shoes', 'skin', 'hair']) {
      const [a, b, c] = [player, preview, neighbor].map(person => meshesOf(person, kind)[0]);
      // La cara sí necesita vértices propios para articular los labios.
      if (kind === 'fabric' || kind === 'shoes') assert.equal(a.geometry.attributes.position, b.geometry.attributes.position);
      assert.equal(a.material.map, b.material.map);
      assert.equal(a.material.customProgramCacheKey(), c.material.customProgramCacheKey());
      const [worn, dry, street] = [a, b, c].map(mesh => compiled(mesh.material));
      assert.equal(worn.fragmentShader, street.fragmentShader);
      assert.equal(worn.uniforms.uStreetWet, clothes.wetUniform);
      assert.equal(street.uniforms.uStreetWet, streetWetness);
      if (kind !== 'hair') {
        assert.equal(worn.uniforms.uStreetSplash, clothes.splashUniform);
        assert.match(worn.fragmentShader, /streetSplash\(p, surfaceNoise\)/);
      } else assert.equal(worn.uniforms.uStreetSplash, undefined);
      materials.push({ material: a.material, version: a.material.version, worn, dry, street });
    }
    const sack = player.group.getObjectByName('prop-costal-jugador');
    player.update(0, { load: .6 });
    const color = sack.material.color.r;
    streetWetness.value = 1;
    player.update(0, { load: .6 });
    assert.equal(sack.material.color.r, color, 'el pavimento mojado no empapa el costal');
    clothes.update(6, .72);
    owner.game = { cameraRig: { reducedMotion: false } };
    owner.root.rotation.y = Math.PI / 2;
    owner.reactToSplash(owner.position.x, owner.position.z + 1, .45);
    owner.root.rotation.y = -Math.PI / 2;
    player.update(.1, { speed: 1, load: .6 });
    assert.ok(sack.material.color.r < color);
    for (const { material, version, worn, dry, street } of materials) {
      assert.equal(material.version, version, 'la humedad no recompila el programa');
      assert.equal(worn.uniforms.uStreetWet.value, clothes.wetness);
      assert.equal(dry.uniforms.uStreetWet.value, 0);
      assert.equal(street.uniforms.uStreetWet.value, 1);
      if (!worn.uniforms.uStreetSplash) continue;
      assert.equal(worn.uniforms.uStreetSplash.value.x, 0);
      assert.ok(worn.uniforms.uStreetSplash.value.y > 0, 'el agua sigue en la derecha al darse la vuelta');
      assert.equal(street.uniforms.uStreetSplash.value.lengthSq(), 0);
      assert.equal(dry.uniforms.uStreetSplash.value.lengthSq(), 0);
    }
    await owner.setModel('procedural');
    clothes.update(4, 0);
    await owner.setLook({ ...look, real: { ...look.real, ropa: 'chaqueta', calzado: 'botas' } });
    await owner.setModel('realista');
    assert.equal(owner.character, player);
    checkSplashSides(player, 'fabric', clothes);
    checkSplashSides(player, 'shoes', clothes);
    await owner.setLook({ ...look, real: { ...look.real, sexo: 'mujer', ropa: 'short', calzado: 'descalzo' } });
    checkSplashSides(player, 'skin', clothes);
    clothes.reset();
    assert.equal(materials[0].worn.uniforms.uStreetWet.value, 0);
    assert.equal(streetWetness.value, 1);
  } finally {
    streetWetness.value = weather;
    owner.dispose();
    preview.dispose();
    neighbor.dispose();
  }
});

test('la ducha limpia piel, ropa y calzado del jugador sin quitar el desgaste ni cambiar a otro peatón', async () => {
  const stats = { higiene: 10 };
  const player = new Player(new THREE.Scene(), {}, stats);
  const look = { ...DEFAULT_LOOK, desgaste: 1, real: { ...SIMPLE, ropa: 'chaqueta' } };
  player.setLook(look);
  await player.setModel('realista');
  const other = await createRealisticCharacter(look, { lod: true });
  const surface = (person, kind) => compiled(meshesOf(person, kind)[0].material).uniforms;
  try {
    const worn = ['skin', 'fabric', 'shoes'].map(kind => surface(player.character, kind));
    const far = surface(other, 'skin').uStreetHygiene;
    const dirt = worn[0].uStreetHygiene;
    assert.ok(worn.every(u => u.uStreetHygiene === dirt && u.uStreetWet === streetWetness));
    assert.notEqual(far, dirt);
    player.animateScripted(1 / 60);
    assert.equal(dirt.value, .75);
    assert.equal(far.value, 0);
    other.update(0, { dirt: 2 });
    assert.equal(far.value, 1);
    const change = { ...look, real: { ...look.real, ropa: 'camisa' } };
    await player.character.setLook(change);
    const dressed = ['skin', 'fabric', 'shoes'].map(kind => surface(player.character, kind));
    assert.ok(dressed.every(u => u.uStreetHygiene.value === .75), 'vestirse mantiene la higiene incluso en pausa');
    nightEffects(stats);
    player.animateScripted(1 / 60);
    assert.ok(dressed.every(u => u.uStreetHygiene.value === 0), 'la ducha se refleja en el primer cuadro');
    assert.equal(far.value, 1);
    assert.ok(dressed.every(u => u.uStreetWear.value === .5));
    assert.equal(streetMaterialSeed(look), streetMaterialSeed({ ...change, real: { ...change.real, desgaste: 2 } }));
  } finally {
    player.character.dispose();
    other.dispose();
  }
});

test('el iris sigue la paleta y los labios quedan centrados en los seis cuerpos del catálogo', async () => {
  const { cuerpos } = await loadCatalog(), keys = new Set();
  for (const [ojos, { sexo, edad }] of cuerpos.entries()) {
    const look = { ojos, real: { ...SIMPLE, sexo, edad, ropa: 'saco' } };
    const profiles = [];
    for (const lod of [false, true]) {
      const person = await createRealisticCharacter(look, { lod });
      try {
        const eyes = meshesOf(person, 'eyes')[0].material, iris = compiled(eyes);
        keys.add(eyes.customProgramCacheKey());
        assert.equal('#' + iris.uniforms.uStreetIris.value.getHexString(), PALETTES.ojos[ojos]);
        assert.ok(iris.uniforms.uMiradaIris.value.isVector2);
        assert.match(iris.fragmentShader, /texture2D\( map, irisUv \)/);
        assert.match(iris.fragmentShader, /vSunFieldPos/);
        const skin = meshesOf(person, 'skin')[0], { uniforms } = compiled(skin.material);
        const { position, _vid, streetRelief } = skin.geometry.attributes;
        assert.equal(streetRelief.count, position.count);
        assert.equal(streetRelief.array.byteLength, position.count, 'un byte por vértice');
        assert.ok(streetRelief.array.some(x => x < 0) && streetRelief.array.some(x => x > 0));
        profiles.push(uniforms.uStreetFaceProfile.value.toArray());
        if (!lod) {
          const mouth = new THREE.Vector3().fromBufferAttribute(position, _vid.array.indexOf(523))
            .applyMatrix4(uniforms.uStreetRestMatrix.value);
          const delta = mouth.y - uniforms.uStreetEyes.value.y;
          assert.ok(Math.abs(delta - profiles[0][0]) < .0022, `${sexo} ${edad} boca: ${delta}`);
        }
      } finally { person.dispose(); }
    }
    assert.deepEqual(profiles[0], profiles[1]);
  }
  assert.equal(keys.size, 1, 'un solo programa para todos los iris');
});

test('la barba de días conserva los pesos del maxilar, respeta los labios y reduce los triángulos en cada nivel', async () => {
  const { cuerpos } = await loadCatalog();
  for (const { id, sexo, edad, piezas } of cuerpos.filter(b => b.sexo === 'hombre')) for (const lod of [false, true]) {
    const real = { ...SIMPLE, sexo, edad, barba: 'descuidada', ropa: 'chaqueta' };
    const person = await createRealisticCharacter({ real }, { lod, acabadoCivil: true });
    try {
      const beard = meshesOf(person, 'beard')[0], skin = meshesOf(person, 'skin')[0];
      const { uniforms } = compiled(skin.material);
      const source = JSON.parse(readFileSync(path.join(models, 'personaje', id, lod ? piezas.descuidada.lod : piezas.descuidada.file)));
      const primitive = source.meshes[0].primitives[0];
      const { position, skinWeight, skinIndex } = beard.geometry.attributes;
      assert.ok(position.count <= source.accessors[primitive.attributes.POSITION].count);
      assert.ok(beard.geometry.index.count < source.accessors[primitive.indices].count / 2);
      assert.equal(beard.skeleton, skin.skeleton);
      const p = new THREE.Vector3(), weight = new THREE.Vector4();
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(uniforms.uStreetRestMatrix.value);
        if (Math.abs(p.x) < .011) assert.ok(p.y < uniforms.uStreetEyes.value.y + uniforms.uStreetFaceProfile.value.x - .004, `${id} LOD ${lod}: ${p.y}`);
        weight.fromBufferAttribute(skinWeight, i);
        assert.ok(Math.abs(weight.x + weight.y + weight.z + weight.w - 1) < .001);
        assert.ok(skinIndex.getX(i) < beard.skeleton.bones.length);
      }
    } finally { person.dispose(); }
  }
});

test('los refuerzos de lona respetan el tinte, el uniforme y las cintas del casco de obra', async () => {
  const real = { ...SIMPLE, ropa: 'chaqueta', tonos: TONOS };
  const keys = new Set();
  for (const lod of [false, true]) for (const [look, jacket] of [
    [{ real }, 1],
    [{ real, uniforme: '#15273a' }, 0],
    [{ real: { ...real, accesorios: [{ id: 'casco', color: '#d7a92c' }] }, ropaDeObra: true }, 0]
  ]) {
    const person = await createRealisticCharacter(look, { lod, acabadoCivil: true });
    try {
      const cloth = meshesOf(person, 'fabric')[0].material, { uniforms } = compiled(cloth);
      keys.add(cloth.customProgramCacheKey());
      assert.equal(uniforms.uStreetJacket.value, jacket);
      if (jacket) assert.equal('#' + uniforms.uStreetTop.value.getHexString(), TONOS.arriba);
      assert.ok(cloth.aoMap && cloth.roughnessMap && cloth.normalMap);
    } finally { person.dispose(); }
  }
  assert.equal(keys.size, 1);
});

test('el cuero puede teñirse sin cambiar la tela original y respeta el tono del conjunto', async () => {
  const catalog = await loadCatalog();
  const original = { ...SIMPLE, ropa: 'chaqueta', calzado: 'zapatos', tonoCalzado: '#26201d' };
  const normalized = normalizeReal(catalog, original);
  assert.equal(normalized.tonos, undefined);
  assert.equal(normalized.tonoCalzado, original.tonoCalzado);
  for (const invalid of [{ calzado: 'tenis' }, { tonoCalzado: 'rojo' }, { tonoCalzado: ['#123456'] }]) {
    assert.equal(normalizeReal(catalog, { ...original, ...invalid }).tonoCalzado, undefined);
  }
  for (const tonos of [undefined, { ...TONOS, calzado: '#60342a' }]) {
    const person = await createRealisticCharacter({ real: { ...original, tonos } });
    try {
      const shoes = compiled(meshesOf(person, 'shoes')[0].material).uniforms;
      assert.equal('#' + shoes.uStreetTop.value.getHexString(), tonos?.calzado ?? original.tonoCalzado);
      const jacket = compiled(meshesOf(person, 'fabric')[0].material).uniforms;
      assert.equal(jacket.uStreetTint.value, tonos ? 1 : 0);
    } finally { person.dispose(); }
  }
});

test('cada corte comparte el borde del pelo entre tonos de piel, en ambos niveles de detalle', async () => {
  const { cuerpos, piezas } = await loadCatalog();
  const cuts = piezas.pelo.filter(p => p.id !== 'calvo');
  const hair = person => meshesOf(person, 'hair').find(mesh => !/eyebrow/i.test(mesh.name));
  for (const [index, { id: pelo }] of cuts.entries()) for (const lod of [false, true]) {
    const { sexo, edad } = cuerpos[index % cuerpos.length];
    const real = { ...SIMPLE, sexo, edad, pelo, ropa: 'saco' };
    const a = await createRealisticCharacter({ piel: 0, real }, { lod, acabadoCivil: true });
    const b = await createRealisticCharacter({ piel: 5, real }, { lod, acabadoCivil: true });
    try {
      const { streetRoot, position } = hair(a).geometry.attributes;
      assert.equal(streetRoot, hair(b).geometry.attributes.streetRoot);
      assert.equal(streetRoot.normalized, true);
      assert.equal(streetRoot.array.byteLength, position.count);
      const marked = streetRoot.array.filter(x => x > 0).length;
      assert.ok(marked > 0 && marked < position.count / 4, pelo);
      const scalp = p => compiled(hair(p).material).uniforms.uStreetScalp.value.toArray();
      const dark = scalp(b);
      assert.ok(scalp(a).every((value, i) => value > dark[i] && value <= 1));
    } finally { a.dispose(); b.dispose(); }
  }
});

test('la camisa bajo la chaqueta cubre el fondo del cuello en las tres edades y ambos niveles', async () => {
  for (const edad of ['joven', 'adulto', 'mayor']) for (const lod of [false, true]) {
    const real = { ...SIMPLE, sexo: 'hombre', edad, ropa: 'chaqueta' };
    const person = await createRealisticCharacter({ real }, { lod });
    try {
      const jacket = meshesOf(person, 'fabric')[0];
      const { uniforms } = compiled(jacket.material);
      const shirt = new THREE.Mesh(jacket.geometry, jacket.material);
      shirt.matrixWorld.copy(uniforms.uStreetRestMatrix.value);
      // Probar la abertura en reposo y sin el margen extra del shader.
      const ray = new THREE.Raycaster(new THREE.Vector3(.0025, .803, .2), new THREE.Vector3(0, 0, -1), 0, .16);
      assert.ok(ray.intersectObject(shirt).length > 0, edad + ', LOD ' + lod);
    } finally { person.dispose(); }
  }
});

test('el gorro, las cejas, la trama y los zapatos del vecino conservan el tinte al alejarse', async () => {
  for (const [sexo, cabeza, calzado, pelo] of [
    ['mujer', 'gorro-lana', 'tenis-rotos', 'crespo'],
    ['hombre', 'boina', 'tenis', 'corto'],
    ['mujer', 'gorro-lana', 'botas', 'melena']
  ]) {
    const real = { sexo, cabeza, calzado, pelo, edad: 'joven', barba: 'ninguna', ropa: 'saco', tonos: TONOS };
    const acabadoVecino = neighborFinish('vendedor', real, 3, 12313);
    const person = { piel: 2, peloColor: 3, real };
    const look = personLook({ ...person, acabadoVecino });
    const near = await createRealisticCharacter(look);
    const far = await createRealisticCharacter(look, { lod: true });
    const player = await createRealisticCharacter(person, { acabadoCivil: true });
    const shader = (ch, kind) => compiled(meshesOf(ch, kind)[0].material).uniforms;
    try {
      const hair = meshesOf(near, 'hair')[0].material.color;
      const brows = shader(far, 'skin').uStreetBrows.value;
      assert.deepEqual(brows.toArray().slice(0, 3), hair.toArray());
      assert.notEqual(hair.getHex(), meshesOf(player, 'hair')[0].material.color.getHex());
      for (const ch of [near, far]) {
        for (const part of meshesOf(ch, 'hair')) assert.ok(hair.equals(part.material.color));
        const hat = meshesOf(ch, 'fabric').find(part => /knitted_hat|newsboy_cap/.test(part.name));
        assert.equal('#' + hat.material.color.getHexString(), acabadoVecino.gorro);
        assert.equal(shader(ch, 'fabric').uStreetUpperCloth.value.w, acabadoVecino.escala);
        const shoe = shader(ch, 'shoes');
        assert.equal('#' + shoe.uStreetTop.value.getHexString(), acabadoVecino.empeine);
        assert.equal('#' + shoe.uStreetRubber.value.getHexString(), acabadoVecino.suela);
        assert.ok(shoe.uStreetLight.value.y > 0);
        assert.equal(shoe.uStreetTint.value, 0, 'el tinte de cuero sigue desactivado');
      }
      const shoes = ch => meshesOf(ch, 'shoes')[0];
      assert.equal(shoes(near).material.customProgramCacheKey(), shoes(player).material.customProgramCacheKey());
      assert.strictEqual(shoes(near).geometry, shoes(player).geometry);
      assert.equal(shader(player, 'shoes').uStreetLight.value.y, 0);
      assert.equal(shader(player, 'fabric').uStreetUpperCloth.value.w, 1);
    } finally {
      near.dispose();
      far.dispose();
      player.dispose();
    }
  }
});

// Medir también sobre las aristas que cruzan el canto delantero. Un triángulo
// largo del pantalón puede atravesar el asiento aunque no lo haga un vértice.
function seatedContact(model, portal, player = false) {
  const point = new THREE.Vector3(), depth = portal ? .21 : player ? .244 : .24;
  let cloth = Infinity, edge = Infinity;
  const soles = [Infinity, Infinity];
  const gap = ({ x, y, z }) => {
    if (Math.abs(x) > .22 || y < .33 || Math.abs(z) > depth) return Infinity;
    if (!portal) return y - (player && z > .131 ? .463 : .469);
    const offset = x - .36;
    const rib = Math.abs(offset - Math.round(offset / .125) * .125) <= .025 && Math.abs(z) <= .2;
    return y - (rib ? .493 : .485);
  };
  model.group.updateMatrixWorld(true);
  for (const mesh of meshesOf(model, 'shoes')) {
    for (const i of new Set(mesh.geometry.index.array)) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      const side = point.x < 0 ? 0 : 1;
      soles[side] = Math.min(soles[side], point.y);
    }
  }
  for (const mesh of meshesOf(model, 'fabric')) {
    const indices = mesh.geometry.index.array;
    const points = [];
    for (const i of new Set(indices)) {
      const v = mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
      v.z += .1;
      points[i] = v;
      cloth = Math.min(cloth, gap(v));
    }
    for (let i = 0; i < indices.length; i += 3) for (let j = 0; j < 3; j++) {
      const a = points[indices[i + j]], b = points[indices[i + (j + 1) % 3]];
      if ((a.z < depth) === (b.z < depth)) continue;
      point.lerpVectors(a, b, (depth - a.z) / (b.z - a.z));
      point.z = depth;
      edge = Math.min(edge, gap(point));
    }
  }
  return { cloth, edge, soles };
}

test('la prenda y ambas suelas de cada vecino de banca apoyan sin saltos al cambiar de detalle', async () => {
  const seen = new Set(), dt = 1 / 60;
  for (const [id, portal] of [['abuelo', false], ['senora', false], ['senora', true], ['estudiante', false]]) {
    const spec = ARCHETYPES[id];
    for (const sexo of spec.mujer === 1 ? ['mujer'] : ['hombre', 'mujer']) for (const edad of Object.keys(spec.edad))
    for (const ropa of spec.ropa[sexo]) for (const calzado of Object.keys(spec.calzado)) {
      const key = [sexo, edad, ropa, calzado, portal ? 'Portal' : 'parque'].join('/');
      if (seen.has(key)) continue;
      seen.add(key);
      const real = { ...SIMPLE, sexo, edad, ropa, calzado, talla: { alto: 1, ancho: 1 } };
      const look = personLook({ piel: 2, peloColor: 1, real }, () => .5);
      const near = await createRealisticCharacter(look, { andar: spec.andar });
      const far = await createRealisticCharacter(look, { lod: true, andar: spec.andar });
      try {
        const models = [near, far], bench = { portal, advance: 0, yaw: 0, rise: null };
        const hips = models.map(m => meshesOf(m, 'skin')[0].skeleton.bones.find(b => /Hips$/.test(b.name)));
        const feet = models.map(m => createSkinSupport(m.group, { bones: /(?:Foot|ToeBase)$/ }));
        near.snapPose();
        near.update(dt, { stance: 'banca', bench });
        far.applyMotion(near.motionState());
        far.update(0, { stance: 'banca', bench });
        for (const model of models) {
          const { cloth, edge, soles } = seatedContact(model, portal);
          assert.ok(Math.abs(cloth) < .008 && edge > -.008, key + ' sobre la banca ' + [cloth, edge]);
          assert.ok(soles.every(y => Math.abs(y) < .002), key + ' suelas ' + soles);
          const palms = seatedPalms(model, 6);
          assert.ok(palms.every(y => y > -.005 && y < .03), key + ' manos de quien espera en banca ' + palms);
        }
        assert.ok(hips[0].position.distanceTo(hips[1].position) < .001, key + ' salto de cadera al cambiar de detalle');
        for (let i = 0; i < Math.round(RISE_TIME / dt); i++) {
          bench.rise = i * dt / RISE_TIME;
          bench.advance = BENCH_EXIT * benchPush(bench.rise);
          models.forEach((m, j) => {
            m.update(dt, { rising: true, bench });
            const y = feet[j].minimumY() * m.group.scale.y;
            assert.ok(y > -.018 && y < .032, key + ' al levantarse ' + y);
            if (i === Math.round(.16 * RISE_TIME / dt)) {
              const { cloth, edge } = seatedContact(m, portal);
              assert.ok(Math.min(cloth, edge) > -.008, key + ' penetra al inclinarse ' + [cloth, edge]);
            }
          });
          assert.ok(hips[0].position.distanceTo(hips[1].position) < .001, key + ' salto de cadera');
        }
      } finally { near.dispose(); far.dispose(); }
    }
  }
});

// La pretina y el margen de tela se aplican en el shader antes del skinning.
// Medir la superficie visible a la altura de la mano o del bajo de la camiseta.
function trouserSurface(model) {
  const normal = new THREE.Vector3(), rows = new Map(), hem = [];
  const bin = y => Math.floor(y * 50);
  model.group.updateMatrixWorld(true);
  for (const mesh of meshesOf(model, 'fabric')) {
    const { uStreetMargin, uStreetWaist, uStreetRestMatrix } = compiled(mesh.material).uniforms;
    const { x, y, z } = uStreetWaist.value;
    const { position, streetZone, normal: normals } = mesh.geometry.attributes;
    const indices = mesh.geometry.index.array;
    const points = [];
    for (const i of new Set(indices)) {
      const v = new THREE.Vector3().fromBufferAttribute(position, i);
      const rest = v.clone().applyMatrix4(uStreetRestMatrix.value);
      if (rest.y < .25 || rest.y > .64) continue;
      const lower = streetZone.getX(i) > .5;
      if (!lower && !(Math.abs(rest.x) < .038 && rest.z < -.04 && rest.y > .52 && rest.y < .565)) continue;
      v.addScaledVector(normal.fromBufferAttribute(normals, i),
        uStreetMargin.value - z * THREE.MathUtils.smoothstep(v.y, x - y, x));
      v.y = Math.min(x, v.y);
      mesh.applyBoneTransform(i, v).applyMatrix4(mesh.matrixWorld);
      if (lower) points[i] = v;
      else hem.push(v);
    }
    for (let k = 0; k < indices.length; k += 3) {
      const a = points[indices[k]], b = points[indices[k + 1]], c = points[indices[k + 2]];
      if (!a || !b || !c) continue;
      const triangle = new THREE.Triangle(a, b, c);
      for (let row = bin(Math.min(a.y, b.y, c.y)); row <= bin(Math.max(a.y, b.y, c.y)); row++) {
        if (!rows.has(row)) rows.set(row, []);
        rows.get(row).push(triangle);
      }
    }
  }
  assert.ok(rows.size > 0);
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  return {
    hem,
    lapGap(point) {
      ray.origin.copy(point);
      ray.origin.y += .05;
      ray.direction.set(0, -1, 0);
      let gap = Infinity;
      for (let row = bin(point.y - .05); row <= bin(ray.origin.y); row++) {
        for (const { a, b, c } of rows.get(row) ?? []) {
          if (point.x < Math.min(a.x, b.x, c.x) || point.x > Math.max(a.x, b.x, c.x)
            || point.z < Math.min(a.z, b.z, c.z) || point.z > Math.max(a.z, b.z, c.z)) continue;
          if (ray.intersectTriangle(a, b, c, false, hit)) gap = Math.min(gap, point.y - hit.y);
        }
      }
      return gap;
    },
    // Desde la piel, mirar hacia fuera. Una cara del jean por delante
    // de la mano revela un cruce aunque el hueso de la muñeca esté libre.
    covered(point, x, z) {
      ray.origin.copy(point);
      ray.direction.set(x, 0, z);
      for (const { a, b, c } of rows.get(bin(point.y)) ?? []) {
        if (ray.intersectTriangle(a, b, c, false, hit)) return true;
      }
      return false;
    }
  };
}

function handVertices(skin, side = '') {
  const { skinIndex, skinWeight } = skin.geometry.attributes;
  const ids = [...new Set(skin.geometry.index.array)].filter(i => {
    const bone = skin.skeleton.bones[skinIndex.getX(i)];
    return bone.name.includes(side + 'Hand') && skinWeight.getX(i) > .3;
  });
  assert.ok(ids.length > (side ? 100 : 250));
  return ids;
}

function seatedPalms(model, stride = 1) {
  const trousers = trouserSurface(model), palms = [Infinity, Infinity];
  const skin = meshesOf(model, 'skin')[0], fingers = handVertices(skin);
  const point = new THREE.Vector3();
  for (let i = 0; i < fingers.length; i += stride) {
    skin.getVertexPosition(fingers[i], point).applyMatrix4(skin.matrixWorld);
    const j = point.x < 0 ? 0 : 1;
    palms[j] = Math.min(palms[j], trousers.lapGap(point));
  }
  return palms;
}

test('el jugador se sienta y sale de la banca sobre sus dos pies, sin saltar al reposo', async () => {
  const steps = 24;
  for (const [sexo, edad, ropa, calzado, alto, ancho] of [
    ['hombre', 'adulto', 'chaqueta', 'tenis-rotos', 1, 1],
    ['hombre', 'joven', 'overol', 'zapatos', .94, 1.1],
    ['hombre', 'mayor', 'camisa', 'botas', 1.06, .94],
    ['mujer', 'joven', 'saco', 'zapatos', .94, .94],
    ['mujer', 'adulto', 'blusa', 'descalzo', .94, 1.1],
    ['mujer', 'mayor', 'sudadera', 'tenis', 1.06, 1.1]
  ]) {
    const real = { ...SIMPLE, sexo, edad, ropa, calzado, talla: { alto, ancho } };
    const model = await createRealisticCharacter({ real }, { andar: 'trote', acabadoCivil: true, costalJugador: true, poseBicicleta: true });
    try {
      const skin = meshesOf(model, 'skin')[0];
      const where = name => skin.skeleton.bones.find(b => b.name.endsWith(name)).getWorldPosition(new THREE.Vector3());
      const feet = ['Left', 'Right'].map(side => createSkinSupport(model.group, { bones: new RegExp(side + '(?:Foot|ToeBase)$') }));
      const bench = { player: true, advance: 0, yaw: 0, portal: false, rise: 1 };
      // Lluvia, hambre, el costal lleno y la energía agotada llevan la
      // inclinación de pie al máximo. Sentado siguen apoyando ambas manos.
      const rest = edad === 'adulto' ? { speed: 0, load: 1, style: { stoop: 1.12, headDown: .6, swing: .6 } } : { speed: 0 };
      const pose = () => ['Hips', 'LeftFoot', 'RightFoot', 'LeftHand', 'RightHand'].map(where);
      const down = [];
      model.group.position.z = BENCH_EXIT;
      for (let i = 0; i < 30; i++) model.update(1 / 30, rest);
      let previous = pose();
      for (const direction of [-1, 1]) for (let frame = 0; frame <= steps; frame++) {
        const i = direction < 0 ? steps - frame : frame;
        bench.rise = i / steps;
        const label = [sexo, edad, ropa, calzado, direction, bench.rise].join('/');
        // Player adelanta la raíz. El modelo no debe volver a adelantarla.
        model.group.position.z = BENCH_EXIT * benchPush(bench.rise);
        model.update((direction < 0 ? .86 : .72) / steps, { ...rest, stance: 'banca', bench });
        const current = pose(), [hip, left, right] = current;
        assert.ok(current.every((point, j) => point.distanceTo(previous[j]) < .075), label + ' salto entre poses');
        if (direction < 0) down[i] = current;
        else if (bench.rise < .9) assert.ok(hip.distanceTo(down[i][0]) < .0001, label + ' la cadera debe volver por el mismo camino');
        for (const [j, foot] of [left, right].entries()) {
          const y = feet[j].minimumY() * model.group.scale.y;
          assert.ok(y > -.003 && y < (bench.rise < .85 ? .009 : .021), label + ' apoyo del pie ' + y);
          assert.ok(Math.abs(foot.z - down[steps][j + 1].z) < .009, label + ' desliza el pie');
        }
        if (i <= 4) {
          const { cloth, edge } = seatedContact(model, false, true);
          const gap = Math.min(cloth, edge);
          assert.ok(gap > -.005 && (i > 0 || gap < .006), label + ' asiento ' + gap);
        }
        if (!i) {
          assert.ok(hip.y < .69 && hip.y > .56, label + ' altura sentado');
          const palms = seatedPalms(model);
          assert.ok(palms.every(y => y > -.004 && y < .021), label + ' manos sobre los muslos ' + palms);
          for (const side of ['Left', 'Right']) {
            const wrist = where(side + 'Hand'), fingertip = where(side + 'HandMiddle3'), knee = where(side + 'Leg');
            assert.ok(wrist.y > knee.y && fingertip.z > wrist.z + .09 && Math.abs(fingertip.x - knee.x) < .07, label + ' palma fuera del regazo');
          }
        }
        previous = current;
      }
      model.update(0, rest);
      assert.ok(previous[0].y > .84 && pose().every((p, j) => p.distanceTo(previous[j]) < .0001), ropa + ' no enlaza con el reposo');
    } finally { model.dispose(); }
  }
});

test('al escuchar, el vecino del parque mete las manos en los bolsillos o rodea la cintura para juntarlas detrás', async () => {
  // Vecino del parque en (103.5, 95), con su encorvamiento al conversar.
  const real = { ...SIMPLE, sexo: 'hombre', edad: 'mayor', ropa: 'saco', pelo: 'corto', cabeza: 'boina',
    calzado: 'zapatos', talla: { alto: .945, ancho: 1.006 } };
  const style = { stoop: .365, swing: .517, limp: .136 };
  const look = personLook({ piel: 2, peloColor: 1, real }, () => .5);
  const point = new THREE.Vector3();
  for (const lod of [true, false]) {
    const model = await createRealisticCharacter(look, { lod, andar: 'lento' });
    try {
      const skin = meshesOf(model, 'skin')[0], fingers = handVertices(skin);
      function check(stance, frame, held) {
        const trousers = trouserSurface(model);
        let hidden = 0, behind = 0;
        for (let i = 0; i < fingers.length; i += held ? 1 : 6) {
          skin.getVertexPosition(fingers[i], point).applyMatrix4(skin.matrixWorld);
          // Una mano queda más alta que la pretina cuando están juntas a la espalda.
          if (held && stance === 'manos-atras') assert.ok(point.z < -.09);
          if (!trousers.covered(point, 0, 1)) continue;
          if (trousers.covered(point, 0, -1)) hidden++;
          else if (point.z < 0) behind++;
        }
        const key = [lod, stance, frame, hidden, behind].join('/');
        if (stance === 'bolsillos') {
          assert.equal(behind, 0, key);
          if (held) assert.ok(hidden > fingers.length * .9, key);
        } else {
          assert.equal(hidden, 0, key);
          if (held) assert.ok(behind > fingers.length * .4, key);
        }
      }
      model.snapPose();
      model.update(1 / 60, { style, stance: 'bolsillos' });
      check('bolsillos', 0, true);
      for (const stance of ['bolsillos', 'manos-atras']) {
        model.snapPose();
        model.update(1, { style, stance: 'hablar' });
        for (let i = 1; i <= 44; i++) {
          model.update(1 / 60, { style, stance: i <= 24 ? stance : 'hablar' });
          if (i % 2 === 0) check(stance, i, i === 24);
        }
      }
    } finally { model.dispose(); }
  }
});

test('las manos libres quedan fuera del pantalón al descansar, mirar y cargar el peso en una pierna', async () => {
  const point = new THREE.Vector3();
  for (const [id, sexo, edad, ropa, alto, ancho] of [
    ['habitante', 'mujer', 'joven', 'saco', .945, .999],
    ['vendedor', 'mujer', 'mayor', 'saco', 1.02, .967],
    ['oficinista', 'mujer', 'adulto', 'blusa', 1.056, .959],
    ['abuelo', 'hombre', 'mayor', 'camisa', .94, 1.1],
    ['estudiante', 'hombre', 'joven', 'buzo', 1.06, .94],
    ['obrero', 'hombre', 'adulto', 'camiseta', .981, 1.021]
  ]) for (const lod of [true, false]) {
    const real = { ...SIMPLE, sexo, edad, ropa, talla: { alto, ancho } };
    const spec = ARCHETYPES[id];
    const look = personLook({ piel: 2, peloColor: 1, real }, () => .5);
    const model = await createRealisticCharacter(look, { lod, andar: spec.andar });
    try {
      const skin = meshesOf(model, 'skin')[0];
      const fingers = handVertices(skin);
      for (const stance of [null, 'mirar-izquierda', 'mirar-derecha', 'cambiar-peso', null]) {
        model.snapPose();
        model.update(.18, { stance, style: { stoop: spec.estilo.stoop?.[1] ?? 0 } });
        const trousers = trouserSurface(model);
        for (const i of fingers) {
          skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld);
          assert.ok(!trousers.covered(point, Math.sign(point.x), 0), [id, edad, ropa, lod, stance, i].join('/'));
        }
      }
    } finally { model.dispose(); }
  }
});

test('el centro de la pretina del jean se mantiene bajo la camiseta al alternar los muslos', async () => {
  for (const edad of ['joven', 'adulto', 'mayor']) for (const lod of [false, true]) {
    const real = { ...SIMPLE, sexo: 'hombre', edad, ropa: 'camiseta' };
    const model = await createRealisticCharacter(personLook({ piel: 2, peloColor: 0, real }), { lod, andar: 'firme' });
    try {
      for (let i = 0; i < 30; i++) model.update(1 / 60, { speed: 1.3 });
      for (let frame = 0; frame < 8; frame++) {
        model.update(.125, { speed: 1.3 });
        const trousers = trouserSurface(model);
        assert.ok(trousers.hem.length >= 5, 'muestras de camiseta sobre la pretina');
        for (const p of trousers.hem) {
          assert.ok(!trousers.covered(p, 0, -1), [edad, lod, frame, p.toArray()].join('/'));
        }
      }
    } finally { model.dispose(); }
  }
});

test('el braceo libra los muslos al acelerar y con carga en las cuatro marchas', async () => {
  const point = new THREE.Vector3();
  const stride = { drive: 0, brake: 0, bank: 0, slope: 0, step: 0, bump: 0, brace: 0, side: 0, exertion: .9 };
  for (const [id, sexo, ropa, lod, swing, prop] of [
    ['oficinista', 'mujer', 'saco', false, 1.05],
    ['vendedor', 'mujer', 'saco', true, .7],
    ['habitante', 'hombre', 'saco', false, .3],
    ['abuelo', 'mujer', 'saco', true, .75],
    ['vendedor', 'mujer', 'blusa', false, .85, 'bolsa'],
    ['oficinista', 'hombre', 'camisa', true, 1, 'maletin']
  ]) {
    const spec = ARCHETYPES[id], accesorios = prop ? [{ id: prop, color: '#343331' }] : [];
    const real = { ...SIMPLE, sexo, edad: 'mayor', ropa, accesorios };
    const look = personLook({ piel: 2, peloColor: 1, real }, () => .5);
    const style = { swing, stoop: spec.estilo.stoop?.[1] ?? 0, carry: prop ? 'izquierda' : null };
    const model = await createRealisticCharacter(look, { andar: spec.andar, lod });
    try {
      const skin = meshesOf(model, 'skin')[0], fingers = handVertices(skin);
      const wrist = skin.skeleton.bones.find(bone => bone.name.endsWith('RightHand'));
      const path = [];
      model.applyMotion({ ...model.motionState(), phase: .08 });
      model.snapPose();
      for (let frame = 0; frame <= 20; frame++) {
        const speed = prop ? 1.1 : Math.min(4.6, frame * .34);
        stride.breath = .77 * Math.sin(frame * .45);
        model.update(.085, { speed, running: speed >= 2.6, style, load: .88, movement: prop ? {} : { stride } });
        const trousers = trouserSurface(model);
        path.push(wrist.getWorldPosition(point).z);
        for (const i of fingers) {
          skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld);
          assert.ok(!trousers.covered(point, Math.sign(point.x), 0), [id, ropa, frame, i].join('/'));
        }
      }
      assert.ok(Math.max(...path) - Math.min(...path) > .11, id + ' conserva el balanceo');
    } finally { model.dispose(); }
  }
});

test('el bolso queda tras la mano izquierda y la derecha conserva el agarre del paraguas', async () => {
  const real = { ...SIMPLE, sexo: 'mujer', edad: 'adulto', ropa: 'saco', accesorios: [{ id: 'bolso', color: '#20242c' }] };
  const look = personLook({ piel: 2, peloColor: 1, real }, () => .5);
  const near = await createRealisticCharacter(look, { andar: 'normal' });
  const far = await createRealisticCharacter(look, { andar: 'normal', lod: true });
  const original = await createRealisticCharacter({ ...look, acabadoCivil: false }, { andar: 'normal', lod: true });
  try {
    const bags = [near, far].map(model => model.group.getObjectByName('prop-bolso'));
    assert.equal(bags[0].geometry, bags[1].geometry);
    assert.equal(bags[0].material, bags[1].material);
    const point = new THREE.Vector3();
    for (const model of [near, far]) {
      const bag = model.group.getObjectByName('prop-bolso');
      const skin = meshesOf(model, 'skin')[0];
      const { skinIndex } = skin.geometry.attributes;
      const fingers = [...new Set(skin.geometry.index.array)].filter(i =>
        /LeftHand/.test(skin.skeleton.bones[skinIndex.getX(i)].name));
      const position = bag.geometry.attributes.position;
      let front = -Infinity;
      for (let i = 0; i < position.count; i++) if (position.getY(i) < -.42) front = Math.max(front, position.getZ(i));
      assert.ok(Number.isFinite(front) && fingers.length > 100);
      for (let frame = 0; frame < 5; frame++) {
        model.update(.4, {});
        model.group.updateMatrixWorld(true);
        const toBag = new THREE.Matrix4().copy(bag.matrixWorld).invert().multiply(skin.matrixWorld);
        for (const i of fingers) {
          skin.getVertexPosition(i, point).applyMatrix4(toBag);
          if (point.y < -.42) assert.ok(point.z > front, 'el bolso no atraviesa la mano');
        }
      }
    }
    original.applyMotion(far.motionState());
    for (const model of [original, far]) {
      model.snapPose();
      model.update(1 / 60, { stance: 'paraguas' });
    }
    for (const name of ['RightArm', 'RightForeArm', 'RightHand']) {
      const [a, b] = [original, far].map(model => meshesOf(model, 'skin')[0].skeleton.bones.find(bone => bone.name.endsWith(name)));
      assert.ok(a.quaternion.angleTo(b.quaternion) < .001, name);
    }
  } finally { original.dispose(); far.dispose(); near.dispose(); }
});

test('el puño con bastón queda fuera del muslo y la contera sigue sobre el andén al mirar y cambiar el peso', async () => {
  const point = new THREE.Vector3();
  for (const sexo of ['mujer', 'hombre']) for (const lod of [false, true]) {
    const real = { ...SIMPLE, sexo, edad: 'mayor', ropa: 'saco', accesorios: [{ id: 'baston-calle', color: '#5f452e' }] };
    const look = personLook({ piel: 2, peloColor: 0, real }, () => .5);
    const model = await createRealisticCharacter(look, { lod, andar: 'lento' });
    try {
      const cane = model.group.getObjectByName('prop-baston-calle');
      const skin = meshesOf(model, 'skin')[0];
      const fingers = handVertices(skin, 'Right');
      const middle = skin.skeleton.bones.find(bone => bone.name.endsWith('RightHandMiddle1'));
      const grip = new THREE.Vector3(), knuckle = new THREE.Vector3();
      const clearance = () => {
        grip.set(...STREET_CANE_GRIP).applyMatrix4(cane.matrixWorld);
        assert.ok(grip.distanceTo(middle.getWorldPosition(knuckle)) < .046, 'la curva queda en el puño');
        return point.set(0, -STREET_CANE_LENGTH, 0).applyMatrix4(cane.matrixWorld).y;
      };
      const state = { style: { stoop: .5, swing: .62, carry: 'derecha' }, caneGround: () => 0 };
      for (const stance of [null, 'mirar-izquierda', 'cambiar-peso', 'mirar-derecha']) {
        model.snapPose();
        model.update(.18, { stance, ...state });
        const trousers = trouserSurface(model);
        const height = clearance();
        assert.ok(Math.abs(height - .006) < .002, [sexo, lod, stance, height].join('/'));
        for (const i of fingers) {
          skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld);
          assert.ok(!trousers.covered(point, -1, 0), [sexo, lod, stance, i].join('/'));
        }
      }
      let support = 0, lift = 0;
      for (let i = 0; i < 90; i++) {
        model.group.position.z += .72 / 30;
        model.update(1 / 30, { speed: .72, ...state });
        model.group.updateMatrixWorld(true);
        const height = clearance();
        assert.ok(height >= 0, 'el bastón no traspasa el piso');
        if (height < .018) support++;
        lift = Math.max(lift, height);
      }
      assert.ok(support > 30 && lift > .06, [sexo, lod, support, lift].join('/'));
    } finally { model.dispose(); }
  }
});
