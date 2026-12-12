import assert from 'node:assert/strict';
import test from 'node:test';
import { ARCHETYPES, personLook, rollPerson, SKIN_CLEARANCE, skinDistance } from '../src/character/archetypes.js';
import { normalizeLook } from '../src/character/look.js';

const zones = ['andenes', 'barrio', 'cartucho', 'chapinero', 'candelaria', 'parque', 'metro'];
function seeded(state) {
  const next = () => {
    next.draws++;
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  next.draws = 0;
  return next;
}

test('la zona matiza las prendas sin alterar la identidad ni consumir más azar', () => {
  // Conteos originales para 64 vecinos por oficio, incluida su apariencia.
  // Un sorteo adicional aquí desplazaría las siguientes voces y trayectos.
  const draws = { oficinista: 2578, estudiante: 2593, senora: 2696, abuelo: 2661,
    obrero: 2515, vendedor: 2608, reciclador: 2679, habitante: 2553 };
  for (const [i, id] of Object.keys(draws).entries()) {
    const rng = seeded(820029 + i), other = seeded(820029 + i);
    let local = 0;
    for (let k = 0; k < 64; k++) {
      const options = { sinCarga: k % 7 === 3, tallaFija: k % 7 === 4 };
      const a = rollPerson(id, { ...options, random: rng, zona: zones[k % 7] });
      const b = rollPerson(id, { ...options, random: other, zona: zones[(k + 1) % 7] });
      const left = personLook(a, rng), right = personLook(b, other);
      const { real: ar, ...ai } = a, { real: br, ...bi } = b;
      assert.deepEqual(ai, bi);
      assert.equal(left.ojos, right.ojos);
      for (const key of ['edad', 'pelo', 'barba', 'ropa', 'cabeza', 'talla', 'calzado', 'desgaste']) {
        assert.deepEqual(ar[key], br[key], id + ' ' + key);
      }
      if (ar.tonos.arriba !== br.tonos.arriba) local++;
    }
    assert.equal(rng.draws, draws[id], id);
    assert.equal(other.draws, draws[id], id);
    if (id === 'obrero') assert.equal(local, 0, 'la dotación de obra conserva su color');
    else assert.ok(local > 0 && local < 48, id);
  }
});

test('cada zona conserva varios estilos y todos los tintes se distinguen de la piel', () => {
  const random = seeded(77273), dyes = new Map();
  for (const zona of zones) {
    const colors = new Set(), patterns = new Set(), knits = new Set();
    for (const id of Object.keys(ARCHETYPES)) for (let i = 0; i < 48; i++) {
      const { real, piel, acabadoVecino: finish } = rollPerson(id, { random, zona });
      const { arriba, abajo, patron, patronColor } = real.tonos;
      colors.add(arriba);
      patterns.add(patron);
      if (finish.tejido) knits.add(finish.tejido);
      for (const tone of [arriba, abajo, patronColor, finish.empeine, finish.suela, finish.gorro]) {
        if (tone) assert.ok(skinDistance(tone, piel) >= SKIN_CLEARANCE, zona + ' ' + id + ' ' + tone);
      }
      if (finish.empeine) {
        if (!dyes.has(real.calzado)) dyes.set(real.calzado, new Set());
        dyes.get(real.calzado).add(finish.empeine);
      }
    }
    assert.ok(colors.size > 24, zona);
    assert.equal(patterns.size, 3, zona);
    assert.equal(knits.size, 2, zona);
  }
  for (const type of ['tenis', 'botas', 'tenis-rotos']) assert.ok(dyes.get(type).size >= 4, type);
});

test('bajo el gorro no queda una cola flotando y solo se descalzan algunos adultos en reposo', () => {
  const random = seeded(615);
  let barefoot = 0, hats = 0, helmets = 0;
  for (const id of Object.keys(ARCHETYPES)) for (let i = 0; i < 256; i++) {
    const sinCarga = i % 3 === 0;
    const person = rollPerson(id, { random, sinCarga });
    const { pelo, cabeza, accesorios, edad, calzado, desgaste } = person.real;
    if (cabeza !== 'sin-sombrero') {
      hats++;
      assert.notEqual(pelo, 'cola');
      assert.ok(person.acabadoVecino.gorro);
    }
    if (accesorios.some(item => item.id === 'casco')) {
      helmets++;
      assert.equal(calzado, 'botas');
    }
    if (id === 'habitante') assert.equal(desgaste, 2);
    if (calzado === 'descalzo') {
      barefoot++;
      assert.equal(id, 'habitante');
      assert.ok(sinCarga && edad !== 'joven');
      assert.equal(person.acabadoVecino.empeine, undefined);
    }
  }
  assert.ok(hats && helmets && barefoot);
});

test('el acabado del vecino no entra en una apariencia guardada del jugador', () => {
  const random = seeded(22);
  const person = rollPerson('vendedor', { random, zona: 'barrio' });
  const look = personLook(person, random);
  assert.strictEqual(look.acabadoVecino, person.acabadoVecino);
  assert.equal(normalizeLook(look).acabadoVecino, undefined);
});
