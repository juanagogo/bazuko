import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioSystem } from '../src/systems/AudioSystem.js';
import { TransitAudio } from '../src/systems/TransitAudio.js';
import { createFakeAudioContext } from './helpers/fake-audio-context.js';

class Bank {
  state() { return 'loaded'; }
  playing() { return false; }
  stop() {}
  unload() {}
}

function escena(t) {
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  const { ctx, master, created } = createFakeAudioContext();
  const gain = ctx.createGain, source = ctx.createBufferSource;
  ctx.createGain = () => Object.assign(gain(), { context: ctx });
  ctx.createBuffer = (n, length, sampleRate) => {
    const channels = Array.from({ length: n }, () => new Float32Array(length));
    return { channels, sampleRate, getChannelData: i => channels[i] };
  };
  ctx.createBufferSource = () => Object.assign(source(), {
    playbackRate: gain().gain, start(at, offset) { this.at = at; this.offset = offset; }
  });
  const howler = { ctx, masterGain: master, volume: v => { master.gain.value = v; } };
  const audio = new AudioSystem({ HowlClass: Bank, howler });
  t.after(() => { audio.dispose(); delete globalThis.document; delete globalThis.window; });
  const viaje = new TransitAudio(audio);
  return { audio, viaje, ctx, master, fuentes: () => created.filter(n => n.kind === 'bufferSource') };
}

function medir(buffer, desde, hasta) {
  const [l, r] = buffer.channels, i0 = Math.round(desde * buffer.sampleRate), n = Math.round(hasta * buffer.sampleRate);
  let pico = 0, energia = 0, lado = 0;
  for (let i = i0; i < n; i++) {
    pico = Math.max(pico, Math.abs(l[i]), Math.abs(r[i]));
    energia += l[i] * l[i] + r[i] * r[i];
    lado += (l[i] - r[i]) ** 2;
  }
  return { pico, rms: Math.sqrt(energia / (2 * (n - i0))), lado: Math.sqrt(lado / (n - i0)) };
}

test('el viaje no reactiva la calle en pausa y usa su propia rama de Tráfico sobre el maestro', t => {
  const { audio, viaje, master, fuentes } = escena(t);
  const calle = audio._fx('traffic').out;
  viaje.update('b12', 0, 9, 0);
  assert.equal(fuentes().length, 0);
  audio.setPaused(true);
  assert.equal(audio._fx('traffic'), null);
  assert.equal(audio._fx('effects', 'transit'), null);
  audio.setMix('traffic', .42);
  viaje.update('b12', .1, 10, .6);
  assert.equal(fuentes().length, 2);
  const canal = viaje.current.level.connections[0];
  assert.ok(canal !== calle && canal.connections[0] === master);
  assert.equal(canal.gain.value, .42);
  assert.equal(calle.gain.value, 0);
  audio.setMix('traffic', .19);
  assert.equal(canal.gain.value, .19);
  assert.equal(calle.gain.value, 0);
  audio.setPaused(false);
  assert.equal(canal.gain.value, 0);
  assert.ok(!viaje.current && fuentes().every(v => !v.connections.length));
});

test('PCM estéreo determinista, traqueteo y cambio del B12, avisos diferenciados y freno del tren', t => {
  const { audio, viaje } = escena(t);
  audio.setPaused(true);
  t.mock.method(Math, 'random', () => { throw new Error('azar del mundo'); });
  viaje.update('b12', 0, 9, 0);
  const bus = viaje.current;
  viaje.update('metro', 0, 12, 0);
  const tren = viaje.current;
  assert.equal(bus.roll.connections.length, 0);
  for (const toma of [bus, tren]) {
    const base = medir(toma.roll.buffer, 0, 2.4), aviso = medir(toma.cues.buffer, 3.28, 4.21);
    assert.ok(base.rms > .018 && base.rms < .1 && base.lado > .01);
    assert.ok(base.pico < .49 && aviso.pico < .35 && aviso.rms > .009);
    assert.equal(medir(toma.cues.buffer, 5.32, 5.4).pico, 0);
  }
  assert.ok(medir(bus.cues.buffer, 1.4, 1.63).rms > .005);
  assert.equal(medir(tren.cues.buffer, 1.4, 1.63).rms, 0);
  assert.ok(medir(tren.cues.buffer, 4.25, 4.52).rms > .004);
  assert.equal(medir(bus.cues.buffer, 4.25, 4.52).rms, 0);
  viaje.update('b12', .5, 9, .1);
  assert.ok(viaje.current.roll.buffer === bus.roll.buffer);
});

test('una sola pareja de fuentes sigue velocidad y humedad con inercia y se apaga al saltar', t => {
  const { audio, viaje, ctx, fuentes } = escena(t);
  audio.setPaused(true);
  viaje.update('b12', 0, 12, 0);
  const v = viaje.current, tasa = v.roll.playbackRate, inicial = tasa.value, brillo = v.filter.frequency.value;
  for (let i = 1; i <= 240; i++) {
    ctx.currentTime = i / 120;
    viaje.update('b12', ctx.currentTime, 12, 1);
  }
  assert.equal(fuentes().length, 2);
  assert.ok(tasa.value < inicial - .18 && v.filter.frequency.value > brillo);
  assert.ok(tasa.events.length <= 72 && tasa.events.every(e => e.type === 'target'));
  ctx.currentTime = 4.98;
  viaje.update('b12', 4.98, 2, .2);
  assert.ok(tasa.value < .7);
  viaje.stop();
  assert.ok(!viaje.current && v.roll.stopAt - ctx.currentTime < .03);
  assert.equal(v.cues.stopAt, v.roll.stopAt);
  assert.equal(v.level.gain.value, 0);
  audio.setPaused(false);
  assert.equal(audio._transitBus.gain.events.at(-1).time, v.roll.stopAt);
  assert.equal(audio._fx('traffic'), null);
  ctx.currentTime += .025;
  assert.ok(audio._fx('traffic'));
  v.roll.onended();
  assert.ok([v.roll, v.cues, v.filter, v.gain, v.level].every(n => n.connections.length === 0));
  viaje.stop();
});

test('ocultar, silenciar o salir no deja avisos pendientes al reanudar a mitad de recorrido', t => {
  const { audio, viaje, ctx, fuentes } = escena(t);
  audio.setPaused(true);
  for (const cortar of [
    v => audio.setMuted(v), v => audio.setMix('traffic', v ? 0 : 1),
    v => audio.setVolume(v ? 0 : .4),
    v => { document.hidden = v; document.dispatchEvent(new Event('visibilitychange')); }
  ]) {
    viaje.update('metro', 2.95, 13, .5);
    const antes = fuentes();
    cortar(true);
    assert.ok(!viaje.current && antes.every(f => !f.connections.length));
    viaje.update('metro', 3.26, 14, 0);
    assert.equal(fuentes().length, antes.length);
    cortar(false);
    viaje.update('metro', 4.2, 9, 0);
    assert.equal(viaje.current.cues.offset, 4.2);
    viaje.update('metro', 5.4, 0, 0);
    assert.ok(!viaje.current);
    fuentes().at(-2).onended?.();
  }
  const n = fuentes().length;
  ctx.state = 'suspended';
  viaje.update('metro', 0, 10, 0);
  assert.equal(fuentes().length, n);
  ctx.state = 'running';
  viaje.update('otro', 0, 10, 0);
  assert.equal(fuentes().length, n);
  ctx.createBufferSource = () => { throw new Error('sin audio'); };
  viaje.update('b12', 0, 10, 0);
  assert.ok(!viaje.current);
});

test('un primer cuadro de 336 ms no interrumpe la rodadura ni adelanta el aviso respecto al viaje', t => {
  const { audio, viaje, ctx, fuentes } = escena(t);
  audio.setPaused(true);
  viaje.update('b12', 0, 11, 0);
  const v = viaje.current;
  // El juego limita el paso de simulación a 100 ms. El reloj de Web Audio
  // sigue corriendo mientras se dibujan por primera vez los materiales.
  for (let i = 0; i < 318; i++) {
    ctx.currentTime = .336 + i / 60;
    if (v.roll.stopAt <= ctx.currentTime) v.roll.onended?.();
    viaje.update('b12', .1 + i / 60, 11, 0);
  }
  assert.equal(fuentes().length, 2);
  assert.ok(viaje.current === v);
  assert.ok(Math.abs(v.cues.at - v.cues.offset - .236) < .001);
  viaje.stop(true);
});
