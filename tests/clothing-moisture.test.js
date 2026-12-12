import test from 'node:test';
import assert from 'node:assert/strict';
import { createClothingMoisture } from '../src/character/clothingMoisture.js';
import { WEATHER_TYPES } from '../src/world/Climate.js';

test('la ropa cala con la llovizna, se empapa antes con el aguacero y tarda en secarse al escampar', () => {
  const light = createClothingMoisture(), heavy = createClothingMoisture();
  light.update(1, WEATHER_TYPES.llovizna.rain);
  heavy.update(1, WEATHER_TYPES.aguacero.rain);
  assert.ok(light.wetness > 0 && light.wetness < heavy.wetness && heavy.wetness < .2);
  light.update(29, WEATHER_TYPES.llovizna.rain);
  heavy.update(29, WEATHER_TYPES.aguacero.rain);
  assert.ok(light.wetness > .5 && light.wetness < heavy.wetness);
  assert.ok(heavy.wetness > .85 && heavy.wetness <= 1);
  const before = heavy.wetness;
  heavy.update(1, 0);
  assert.ok(heavy.wetness < before && heavy.wetness > before * .9);
  heavy.update(29, 0);
  assert.ok(heavy.wetness > .2 && heavy.wetness < .4);
  heavy.update(180, 0);
  assert.equal(heavy.wetness, 0);
});

test('la marca de una rueda queda en su lado y se disipa antes que la humedad de la prenda', () => {
  const clothes = createClothingMoisture();
  clothes.splash(1, .25);
  const spray = clothes.splashUniform.value;
  assert.ok(spray.x > 0 && spray.x < 1);
  assert.equal(spray.y, 0);
  assert.equal(clothes.wetness, 0, 'el agua de un charco solo alcanza la pierna');
  const first = spray.x;
  clothes.splash(1, .25);
  assert.ok(spray.x > first && spray.x <= 1);
  clothes.soak();
  assert.equal(clothes.wetness, 1);
  assert.equal(spray.lengthSq(), 0, 'al nadar la película deja de distinguirse');
  clothes.splash(-1, 1);
  assert.deepEqual(spray.toArray(), [0, 1], 'se distingue incluso sobre el pantalón empapado');
  clothes.splash(1, .36);
  clothes.update(5, 0);
  assert.ok(spray.x > 0 && spray.x < spray.y && spray.y < clothes.wetness);
  clothes.update(35, 0);
  assert.equal(spray.lengthSq(), 0);
  assert.ok(clothes.wetness > 0);
  clothes.splash(-1, 2);
  clothes.reset();
  assert.equal(spray.lengthSq(), 0);
  assert.equal(clothes.wetness, 0);
});

test('la humedad usa el reloj de simulación a cualquier frecuencia y conserva los uniformes sin gastar azar', t => {
  t.mock.method(Math, 'random', () => assert.fail('azar de la partida'));
  function run(fps) {
    const clothes = createClothingMoisture();
    const { wetUniform, splashUniform } = clothes;
    for (let i = 0; i < 11 * fps; i++) clothes.update(1 / fps, WEATHER_TYPES.aguacero.rain);
    clothes.splash(1, .5);
    const wet = clothes.wetness, splash = splashUniform.value.x;
    for (const dt of [0, -1, NaN, Infinity]) clothes.update(dt, 0);
    clothes.splash(0, 1);
    clothes.splash(-1, NaN);
    assert.equal(clothes.wetness, wet);
    assert.deepEqual(splashUniform.value.toArray(), [splash, 0]);
    for (let i = 0; i < 7 * fps; i++) clothes.update(1 / fps, 0);
    assert.equal(clothes.wetUniform, wetUniform);
    assert.equal(clothes.splashUniform, splashUniform);
    return [clothes.wetness, splashUniform.value.x];
  }
  const reference = run(1);
  for (const fps of [30, 60, 144]) {
    assert.ok(run(fps).every((v, i) => Math.abs(v - reference[i]) < 1e-10), String(fps));
  }
});
