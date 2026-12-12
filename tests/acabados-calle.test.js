import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { asphalt } from '../src/world/bogota/textures.js';
import { dressAsphalt } from '../src/world/bogota/AsphaltDressing.js';
import { dressPaving } from '../src/world/bogota/GroundDressing.js';
import { finishRoadPaint } from '../src/world/bogota/RoadPaintFinish.js';
import { PORTAL_LANES, TERMINAL } from '../src/world/bogota/TransitTerminal.js';
import { wetFloorEnvironment } from '../src/world/bogota/StreetPuddles.js';

const compile = material => {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);
  return shader;
};

test('el asfalto lleva grava y poros en los mismos texeles del color, altura y rugosidad', () => {
  const size = 256, pixels = size * size, maps = asphalt(7, size);
  const { map, bumpMap, roughnessMap } = maps;
  assert.deepEqual([map.format, bumpMap.format, roughnessMap.format], [THREE.RGBAFormat, THREE.RedFormat, THREE.RGFormat]);
  const bytes = Object.values(maps).reduce((sum, texture) => sum + texture.image.data.byteLength, 0);
  assert.equal(bytes, pixels * 7);
  const color = map.image.data, relief = bumpMap.image.data, finish = roughnessMap.image.data;
  let total = 0, energy = 0, exposed = 0, pores = 0;
  for (let i = 0; i < pixels; i++) {
    const gray = color[4 * i + 1];
    total += gray; energy += gray * gray;
    if (gray >= 84 && relief[i] > 130 && finish[2 * i + 1] < 211) exposed++;
    if (gray <= 57 && relief[i] < 123 && finish[2 * i + 1] > 211) pores++;
  }
  const contrast = Math.sqrt(energy / pixels - (total / pixels) ** 2);
  assert.ok(contrast > 7 && contrast < 11, 'contraste moderado para leer las rodadas');
  assert.ok(exposed > pixels * .035 && pores > pixels * .035, 'grava alta pulida y huecos mates');
  for (const texture of Object.values(maps)) texture.dispose();
});

test('la grava se filtra a distancia y el salto entre repeticiones es como el de dos muestras vecinas', () => {
  const size = 251, maps = asphalt(22, size);
  for (const texture of Object.values(maps)) {
    assert.equal(texture.wrapS, THREE.RepeatWrapping);
    assert.equal(texture.wrapT, THREE.RepeatWrapping);
    assert.equal(texture.minFilter, THREE.LinearMipmapLinearFilter);
    assert.equal(texture.generateMipmaps, true);
    const data = texture.image.data, channels = data.length / (size * size);
    const at = (x, y) => data[(y * size + x) * channels + (channels === 4 ? 1 : 0)];
    let across = 0, down = 0, interior = 0;
    for (let i = 0; i < size; i++) {
      across += Math.abs(at(i, 0) - at(i, size - 1));
      down += Math.abs(at(0, i) - at(size - 1, i));
      for (let j = 1; j < size; j++) interior += Math.abs(at(i, j) - at(i, j - 1));
    }
    assert.ok(Math.max(across, down) < 1.35 * interior / (size - 1), 'sin costura visible');
    texture.dispose();
  }
});

test('la troncal, la calzada y el empedrado comparten máscara y programa de iluminación', () => {
  const map = [['sidewalk', 'road', 'road', 'sidewalk']];
  const variants = [{}, { slabs: true }, { cobbles: true }].map(options => dressAsphalt(new THREE.MeshStandardMaterial(), map, options));
  const shaders = variants.map(compile);
  assert.equal(new Set(variants.map(material => material.customProgramCacheKey())).size, 1);
  assert.equal(new Set(shaders.map(shader => shader.fragmentShader)).size, 1);
  assert.equal(new Set(shaders.map(shader => shader.uniforms.uAsphaltMask.value)).size, 1);
  assert.deepEqual(shaders.map(shader => shader.uniforms.uAsphaltSlab.value.x), [0, 1, -1]);
  const glsl = shaders[0].fragmentShader;
  assert.match(glsl, /asphaltAt.y < 0\. && asphaltAt.y >= -74\.0 && asphaltLow > 0\./);
  const offset = Number(/portalAcross = abs\( portalSide - ([\d.]+)/.exec(glsl)[1]);
  const halfLane = Number(/portalLane = abs\( portalAcross - ([\d.]+)/.exec(glsl)[1]);
  for (const [a, b] of PORTAL_LANES) {
    assert.ok(Math.abs(offset - Math.abs((a + b) / 2 - TERMINAL.x)) < 1e-8);
    assert.ok(Math.abs(halfLane - (b - a) / 4) < 1e-8);
  }
  for (const material of variants) material.dispose();
});

test('la pintura del Portal y las cebras respetan el grano de la calzada y la sombra al mojarse', () => {
  const road = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  road.map.userData.scale = 14;
  for (const transparent of [true, false]) {
    const material = new THREE.MeshStandardMaterial({ transparent, vertexColors: true });
    finishRoadPaint(material, road);
    wetFloorEnvironment(material);
    const { uniforms, fragmentShader } = compile(material);
    assert.equal(uniforms.uPaintRoad.value, road.map);
    assert.equal(uniforms.uPaintScale.value, 1 / 14);
    assert.match(fragmentShader, /sunFieldLit/);
    assert.match(fragmentShader, /uWetFloorEnv/);
    assert.match(fragmentShader, /diffuseColor\.a \*= 1\. - paintWear/);
    assert.equal(material.transparent, transparent);
    material.dispose();
  }
  road.map.dispose(); road.dispose();
});

test('la losa de recambio, la guía táctil y la arcilla toman relieve y humedad del andén', () => {
  const material = dressPaving(new THREE.MeshStandardMaterial(), { map: [['sidewalk', 'road']], key: 'sidewalk' });
  const { fragmentShader } = compile(material);
  assert.match(fragmentShader, /pavingDamage = \( 1\. - pavingRepair \) \* pavingPanelDetail/);
  assert.match(fragmentShader, /pavingPanelHeight \+= .*pavingRelief.*pavingDomes/);
  assert.match(fragmentShader, /pavingPanelHeight = mix\( pavingPanelHeight, .*pavingClayHeight, pavingClayStrip/);
  assert.match(fragmentShader, /roughnessFactor \*= 1\. - .*pavingDamp/);
  assert.equal(fragmentShader.match(/texture2D\( uPavingBands,/g).length, 1);
  material.dispose();
});
