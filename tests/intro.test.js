import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mostrarIntro } from '../src/ui/Intro.js';
import { PLANOS, CUADROS_INTRO, FPS_INTRO, irAlPlano, planoEn } from '../src/ui/planosIntro.js';

test('la intro automática se muestra una vez en la pestaña y respeta el movimiento reducido', () => {
  assert.equal(mostrarIntro(null, false, false), true);
  assert.equal(mostrarIntro(null, true, false), false);
  assert.equal(mostrarIntro(null, false, true), false);
  assert.equal(mostrarIntro('0', false, false), false);
  assert.equal(mostrarIntro('1', true, true), true);
});

test('la película local incluye la imagen VP9 y el sonido Opus en un solo WebM', () => {
  const pelicula = readFileSync(new URL('../public/intro/bazuko.webm', import.meta.url));
  const cabecera = pelicula.subarray(0, 4096);
  assert.equal(cabecera.readUInt32BE(), 0x1a45dfa3);
  for (const dato of ['webm', 'V_VP9', 'A_OPUS']) assert.ok(cabecera.includes(dato), dato);
});

test('el recorrido abarca los ocho planos completos y las flechas permiten volver al principio', () => {
  assert.equal(CUADROS_INTRO / FPS_INTRO, 26.4);
  assert.equal(PLANOS.length, 8);
  PLANOS.forEach(({ inicio }, i) => {
    assert.equal(planoEn(inicio / FPS_INTRO), i);
    if (i) assert.equal(planoEn((inicio - 1) / FPS_INTRO), i - 1);
    assert.equal(irAlPlano(i, false), inicio / FPS_INTRO);
    assert.equal(planoEn(irAlPlano(i, true)), i);
  });
  assert.equal(irAlPlano(8, false), 0);
  assert.equal(planoEn(irAlPlano(-1, true)), 7);
});
