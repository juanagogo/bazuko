import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { garmentAllowed, SHOE_TONES, skinDistance, SKIN_CLEARANCE } from '../src/character/archetypes.js';
import { DEFAULT_LOOK, PALETTES, normalizeLook } from '../src/character/look.js';
import { normalizeReal, optionsFor, REALISTIC_SCALE } from '../src/character/RealisticCharacter.js';
import { GARMENTS, normalizeTonos } from '../src/character/streetMaterials.js';
import { applyStreetPreset, matchesStreetPreset, STREET_PRESETS } from '../src/character/presets.js';
import { BOTTOMS, dyeOptions, FABRIC, LEATHER, PRINTS, randomOutfit, selectDye } from '../src/character/creatorWardrobe.js';
import { PREVIEW_FOV, previewFrame } from '../src/ui/creatorPreview.js';

const catalog = JSON.parse(readFileSync(new URL('../public/models/personaje/catalogo.json', import.meta.url)));
const original = normalizeReal(catalog, { ropa: 'chaqueta', calzado: 'zapatos' });

test('cada estilo conserva su iris y sus tintes al guardar y volver a abrir, sin compartir el borrador', () => {
  const current = normalizeLook({ ...DEFAULT_LOOK, nombre: 'Luisa', origen: 'migrante', real: original });
  const before = structuredClone(current);
  for (const preset of STREET_PRESETS) {
    const draft = applyStreetPreset(current, preset);
    const saved = normalizeLook(JSON.parse(JSON.stringify(draft)));
    saved.real = normalizeReal(catalog, saved.real);
    const real = normalizeReal(catalog, preset.look.real);
    assert.ok(matchesStreetPreset(saved, preset, real), preset.id);
    assert.equal(saved.ojos, preset.look.ojos);
    assert.ok(PALETTES.ojos[saved.ojos]);
    assert.deepEqual(saved.real.tonos, preset.look.real.tonos);
    assert.equal(saved.real.ropa, preset.look.real.ropa, preset.id);
    assert.ok(garmentAllowed(real.ropa, real.edad));
    assert.equal(saved.nombre, current.nombre);
    assert.equal(saved.origen, current.origen);
    assert.equal(saved.real.cabeza, preset.look.real.cabeza ?? 'sin-sombrero');
    saved.ojos = (saved.ojos + 1) % PALETTES.ojos.length;
    assert.equal(matchesStreetPreset(saved, preset, real), false);
    draft.real.tonos.arriba = '#112233';
    assert.notEqual(preset.look.real.tonos.arriba, '#112233');
    assert.equal(matchesStreetPreset(draft, preset, real), false);
    assert.deepEqual(current, before);
  }
});

test('solo hay muestras para zonas que el catálogo y el material pueden teñir', () => {
  for (const { id: ropa } of catalog.piezas.ropa) {
    for (const { id: calzado } of catalog.piezas.calzado) {
      const options = dyeOptions({ ropa, calzado });
      assert.ok(GARMENTS[ropa], ropa);
      assert.equal(options.arriba, FABRIC);
      assert.equal(options.abajo, BOTTOMS);
      assert.equal(options.calzado, calzado === 'zapatos' ? LEATHER : null);
      assert.equal(options.patronColor, null);
    }
  }
  assert.deepEqual(dyeOptions({ ropa: 'inexistente' }), {});
  assert.deepEqual(Object.values(LEATHER), SHOE_TONES);
  for (const tint of [...Object.values(FABRIC), ...Object.values(BOTTOMS)]) {
    for (const piel of PALETTES.piel.keys()) assert.ok(skinDistance(tint, piel) >= SKIN_CLEARANCE, tint);
  }
});

test('el cuero y la tela pueden volver por separado a su acabado original', () => {
  const leather = normalizeReal(catalog, selectDye(original, 'calzado', LEATHER.castaño));
  assert.equal(leather.tonoCalzado, LEATHER.castaño);
  assert.equal(leather.tonos, undefined);
  const blue = normalizeReal(catalog, selectDye(leather, 'arriba', FABRIC.azul));
  assert.equal(blue.tonos.arriba, FABRIC.azul);
  assert.equal(blue.tonos.calzado, LEATHER.castaño);
  assert.equal(blue.tonoCalzado, undefined);
  const clothOnly = normalizeReal(catalog, selectDye(blue, 'calzado', null));
  assert.equal(clothOnly.tonos.calzado, undefined);
  assert.equal(clothOnly.tonos.arriba, FABRIC.azul);
  assert.deepEqual(normalizeReal(catalog, selectDye(blue, 'patron', 'original')), leather);
  assert.deepEqual(normalizeReal(catalog, selectDye(leather, 'calzado', null)), original);
  assert.equal(normalizeReal(catalog, { ...leather, calzado: 'tenis' }).tonoCalzado, undefined);
  assert.equal(normalizeReal(catalog, { ...leather, tonoCalzado: 'verde' }).tonoCalzado, undefined);
  assert.equal(original.tonos, undefined);
  assert.equal(original.tonoCalzado, undefined);
});

test('las rayas y los cuadros conservan contraste aunque se cambie la tela al mismo tono del dibujo', () => {
  for (const { id } of PRINTS) {
    const patterned = selectDye(original, 'patron', id);
    assert.equal(patterned.tonos.patron, id);
    assert.equal(dyeOptions(patterned).patronColor, id === 'liso' ? null : FABRIC);
    const lighter = selectDye(patterned, 'arriba', patterned.tonos.patronColor);
    assert.notEqual(lighter.tonos.arriba, lighter.tonos.patronColor);
    assert.deepEqual(normalizeTonos(lighter.tonos), lighter.tonos);
  }
});

test('al cambiar a joven, al azar y al teñir se mantiene la ropa cubierta en los dos cuerpos', () => {
  let seed = 21;
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 2 ** 32;
  for (const sexo of ['hombre', 'mujer']) {
    for (const { id: ropa } of optionsFor(catalog, 'ropa', sexo)) {
      for (const { id: calzado } of catalog.piezas.calzado) {
        const young = normalizeReal(catalog, { sexo, edad: 'joven', ropa, calzado });
        const result = randomOutfit(young, random);
        assert.equal(garmentAllowed(result.ropa, 'joven'), true);
        assert.deepEqual(result, normalizeReal(catalog, result));
        assert.equal(!!result.tonos.calzado, calzado === 'zapatos');
      }
    }
  }
});

test('el retrato de los seis cuerpos incluye el pelo y el gorro aun en la talla más alta', () => {
  for (const body of catalog.cuerpos) {
    // Límites publicados por los glTF en reposo. No hace falta decodificar texturas ni cargar la ciudad.
    const bounds = file => {
      const url = new URL('../public/models/personaje/' + body.id + '/' + file, import.meta.url);
      const { meshes, accessors } = JSON.parse(readFileSync(url));
      return meshes.map(mesh => ({ name: mesh.name, ...accessors[mesh.primitives[0].attributes.POSITION] }));
    };
    const head = [...catalog.piezas.pelo, ...catalog.piezas.cabeza]
      .flatMap(({ id }) => body.piezas[id]?.file ? bounds(body.piezas[id].file) : []);
    const iris = bounds('cuerpo.gltf').find(mesh => mesh.name === 'low-poly');
    const scale = REALISTIC_SCALE * 1.06;
    const eyes = (iris.min[1] + iris.max[1]) * .5 * scale;
    const top = Math.max(...head.map(mesh => mesh.max[1])) * scale;
    for (const aspect of [.75, 1.3, 2.1]) {
      const halfHeight = z => z * Math.tan(PREVIEW_FOV * Math.PI / 360);
      const face = previewFrame('face', eyes, aspect);
      assert.ok(face.y + halfHeight(face.z - .21) >= top, body.id);
      assert.ok(face.y - halfHeight(face.z - .15) < eyes - .17);
      const whole = previewFrame('body', eyes, aspect);
      assert.ok(whole.y - halfHeight(whole.z) < -.1);
      assert.ok(whole.y + halfHeight(whole.z) > top + .05);
      assert.ok(previewFrame('feet', eyes, aspect).y < .3);
    }
  }
});
