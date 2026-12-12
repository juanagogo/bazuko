import assert from 'node:assert/strict';
import { test } from 'node:test';
import { medirFila, TIRADAS_HISTORICAS } from './helpers/azar-flota.js';

test('los modelos de patrulla explícitos conservan en frío las 96 tiradas de vehículos anteriores', () => {
  assert.deepEqual(medirFila(true), TIRADAS_HISTORICAS);
});
