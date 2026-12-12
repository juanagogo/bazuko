import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createClothingMoisture } from '../src/character/clothingMoisture.js';
import { alResguardo, bajoCubierta, humedadAlPisar, mojarRopa } from '../src/systems/ExposicionLluvia.js';
import { StatsSystem } from '../src/systems/StatsSystem.js';
import { StreetLife } from '../src/systems/StreetLife.js';

function escena() {
  const district = {
    rainCover: { heightAt: x => x > 2 ? 7.5 : null },
    isRoofedAt: (x, z, y) => z < 0 && y < 1
  };
  const weather = { isRaining: true, rainIntensity: 1, wetness: 1 };
  const player = {
    position: new Vector3(0, .12, 0), clothingMoisture: createClothingMoisture()
  };
  const game = player.game = { world: { active: district }, weather, player };
  return { district, weather, player, game };
}

test('el piso de arriba del viaducto recibe agua y el de abajo respeta el techo', () => {
  const { district, player } = escena();
  const pos = player.position;
  pos.set(4, .12, 0);
  assert.ok(alResguardo(player));
  assert.equal(humedadAlPisar(player), 0);
  pos.y = 7.52;
  assert.ok(!alResguardo(player));
  assert.equal(humedadAlPisar(player), 1);
  pos.set(1, 0, -4);
  assert.ok(alResguardo(player), 'una lona de tienda también cubre');
  district.coversRainAt = () => false;
  assert.equal(bajoCubierta(district, pos), false, 'manda el contorno exacto en el borde de la lona');
  district.coversRainAt = () => true;
  district.streetPuddles = { material: { visible: true }, surfaceAt: () => 5 };
  assert.equal(humedadAlPisar(player), 1, 'un pozo ya formado conserva el agua al pasar a cubierto');
  district.streetPuddles.material.visible = false;
  assert.equal(humedadAlPisar(player), 0);
});

test('a cubierto deja de cobrar el frío, pero la tela conserva el agua un tiempo', () => {
  const { player, weather } = escena();
  const noche = { isNight: true };
  const s = new StatsSystem(), referencia = new StatsSystem();
  const avanzar = dt => {
    const cubierto = alResguardo(player);
    mojarRopa(dt, player, weather, cubierto);
    s.update(dt, player, null, noche, null, weather);
    referencia.update(dt, player, null, noche);
  };
  avanzar(6);
  assert.ok(s.isFreezing);
  assert.ok(Math.abs(referencia.energia - s.energia - 2.1) < 1e-9);
  const humedad = player.clothingMoisture.wetness;
  assert.ok(humedad > .6 && humedad < .7);
  player.position.z = -3;
  avanzar(1);
  assert.equal(s.isFreezing, false);
  assert.ok(player.clothingMoisture.wetness > .5 && player.clothingMoisture.wetness < humedad);
  player.position.z = 4;
  player.atWheel = true;
  avanzar(15);
  assert.equal(s.isFreezing, false);
  assert.ok(Math.abs(referencia.energia - s.energia - 2.1) < 1e-9);
  assert.ok(player.clothingMoisture.wetness < humedad * .55);
  player.atWheel = false;
  s.calor = 3;
  avanzar(1);
  assert.equal(s.isFreezing, false);
  avanzar(3);
  assert.ok(s.isFreezing);
  weather.isRaining = false;
  avanzar(1);
  assert.equal(s.isFreezing, false);
});

test('nadar empapa de inmediato y la pausa conserva las gotas de la pernera', () => {
  const { player, weather } = escena();
  weather.isRaining = false;
  player.isSwimming = true;
  mojarRopa(1 / 120, player, weather, false);
  const ropa = player.clothingMoisture;
  assert.equal(ropa.wetness, 1);
  player.isSwimming = false;
  ropa.splash(-1, 1);
  mojarRopa(0, player, weather, true);
  assert.deepEqual(ropa.splashUniform.value.toArray(), [0, 1]);
  mojarRopa(3, player, weather, false);
  assert.ok(ropa.wetness < 1 && ropa.wetness > ropa.splashUniform.value.y);
  ropa.reset();
  assert.equal(ropa.wetness, 0);
  assert.deepEqual(ropa.splashUniform.value.toArray(), [0, 0]);
});

test('la botella se llena a cielo abierto o junto a la pila, también desde el inventario en pausa', t => {
  const old = globalThis.window;
  t.after(() => { if (old) globalThis.window = old; else delete globalThis.window; });
  const win = globalThis.window = new EventTarget(), avisos = [];
  win.addEventListener('toast', e => avisos.push(e.detail.text));
  const { game, player, weather } = escena();
  const fuentes = [];
  const calle = { game, pilaCerca: () => null, fillBottle: f => !!fuentes.push(f) };
  const usar = () => StreetLife.prototype.useBottle.call(calle);
  player.position.x = 3;
  assert.equal(usar(), false);
  assert.match(avisos[0], /techo/);
  player.position.x = 0;
  player.atWheel = true;
  assert.equal(usar(), false);
  player.atWheel = false;
  assert.equal(usar(), true);
  weather.rainIntensity = .15;
  assert.equal(usar(), false);
  calle.pilaCerca = () => ({ position: player.position });
  player.position.z = -2;
  assert.equal(usar(), true);
  assert.deepEqual(fuentes, ['lluvia', 'pila']);
});
