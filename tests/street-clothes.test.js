import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRealisticCharacter, loadCatalog, normalizeReal, optionsFor } from '../src/character/RealisticCharacter.js';
import { GARMENTS, streetMaterialSeed, streetWetness } from '../src/character/streetMaterials.js';
import { DEFAULT_LOOK, PALETTES } from '../src/character/look.js';
import { Player } from '../src/entities/Player.js';
import { nightEffects } from '../src/systems/Shelter.js';
import { personLook } from '../src/character/archetypes.js';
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
