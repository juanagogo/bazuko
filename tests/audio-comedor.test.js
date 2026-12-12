import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioSystem } from '../src/systems/AudioSystem.js';
import { DailyMissionSystem } from '../src/systems/DailyMissionSystem.js';
import { createFakeAudioContext } from './helpers/fake-audio-context.js';

class Bank {
  state() { return 'loaded'; }
  playing() { return false; }
  play() { assert.fail('Sonó una muestra además del servicio'); }
  stop() {}
  unload() {}
}

function comedor(t) {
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
    start(at, offset) { this.at = at; this.offset = offset; }
  });
  const howler = { ctx, masterGain: master, volume: v => { master.gain.value = v; } };
  const audio = new AudioSystem({ HowlClass: Bank, howler });
  t.after(() => { audio.dispose(); delete globalThis.document; delete globalThis.window; });
  return { audio, ctx, master, fuentes: () => created.filter(n => n.kind === 'bufferSource') };
}

function medir({ channels, sampleRate }, desde, hasta) {
  const [l, r] = channels, inicio = Math.round(desde * sampleRate), fin = Math.round(hasta * sampleRate);
  let pico = 0, izq = 0, der = 0;
  for (let i = inicio; i < fin; i++) {
    pico = Math.max(pico, Math.abs(l[i]), Math.abs(r[i]));
    izq += l[i] ** 2;
    der += r[i] ** 2;
  }
  return { pico, rms: Math.sqrt((izq + der) / (2 * (fin - inicio))), balance: Math.sqrt(izq / der) };
}

// Howler toma el volumen del grupo al arrancar la muestra, antes de que
// se pueda ajustar por id. Guardamos por separado ese primer bloque.
function observarPremios(audio) {
  return Object.assign(audio.sounds.treasure, {
    inicios: [], grupo: .9, id: null,
    volume(v, id) {
      if (id == null) this.grupo = v;
      else if (id === this.id) this.nivel = v;
    },
    play() {
      this.nivel = this.grupo;
      return this.id = this.inicios.push(this.grupo);
    },
    playing(id = this.id) { return this.id != null && id === this.id; },
    stop(id = this.id) { if (id === this.id) this.id = null; }
  });
}

test('Almuerzo solidario paga y avisa al clic, con la nota atenuada desde el primer bloque solo en esa misión', t => {
  const { audio, master } = comedor(t);
  const sonido = observarPremios(audio);
  const stats = { dinero: 1000, animo: 40, xp: 0, addXP(xp) { this.xp += xp; } };
  const diario = new DailyMissionSystem({ audio, stats });
  diario.init(1);
  t.after(() => diario.dispose());
  const avisos = [], cumplidas = [];
  window.addEventListener('toast', e => avisos.push(e.detail.text));
  window.addEventListener('mission-completed', e => cumplidas.push(e.detail.mission.type));
  audio.setPaused(true);
  audio.setVolume(.35);
  audio.setMix('effects', .6);
  audio.playLunch();
  window.dispatchEvent(new Event('comedor-served'));
  window.dispatchEvent(new Event('comedor-served'));
  assert.deepEqual(cumplidas, ['comedor']);
  assert.match(avisos[0], /Almuerzo solidario.*1\.500/);
  assert.deepEqual([stats.dinero, stats.xp, stats.animo], [2500, 30, 60]);
  assert.deepEqual(sonido.inicios, [.9 * .6 * .035]);
  assert.equal(master.gain.value, .35);
  audio.setMix('effects', .37);
  assert.equal(sonido.nivel, .9 * .37 * .035);
  sonido.stop();
  diario.reportProgress('fogata');
  assert.deepEqual(cumplidas, ['comedor', 'fogata']);
  assert.deepEqual(sonido.inicios, [.9 * .6 * .035, .9 * .37]);
  audio.setPaused(false);
  audio.setPaused(true);
  assert.ok(sonido.playing(), 'la limpieza del comedor no corta la misión siguiente');
});

test('la nota de almuerzo respeta silencio, efectos y visibilidad, sin encolar un aviso tardío', t => {
  const { audio } = comedor(t);
  const sonido = observarPremios(audio);
  audio.setPaused(true);
  for (const silenciar of [
    v => audio.setVolume(v ? 0 : .7),
    v => audio.setMuted(v),
    v => audio.setMix('effects', v ? 0 : 1),
    v => { document.hidden = v; document.dispatchEvent(new Event('visibilitychange')); }
  ]) {
    audio.play('treasure', 'comedor');
    assert.ok(sonido.playing());
    silenciar(true);
    assert.ok(!sonido.playing());
    audio.play('treasure', 'comedor');
    silenciar(false);
    assert.ok(!sonido.playing());
  }
  sonido.state = () => 'loading';
  audio.play('treasure', 'comedor');
  assert.equal(sonido.inicios.length, 4);
});

test('un solo gesto estéreo de 3,2 s con olla a la izquierda, caldo en la taza y bandeja', t => {
  const { audio, fuentes } = comedor(t);
  audio.setPaused(true);
  t.mock.method(Math, 'random', () => { throw new Error('azar del mundo'); });
  assert.ok(audio.playLunch());
  assert.equal(audio.playLunch(), false);
  assert.equal(fuentes().length, 1);
  const toma = fuentes()[0], { buffer } = toma;
  assert.equal(toma.loop, false);
  assert.equal(buffer.channels.length, 2);
  for (const canal of buffer.channels) {
    assert.equal(canal.length / buffer.sampleRate, 3.2);
    assert.equal(canal.at(-1), 0);
  }
  const total = medir(buffer, 0, 3.2);
  assert.ok(total.pico < .23 && total.rms > .011 && total.rms < .025);
  assert.ok(medir(buffer, .13, .25).balance > 1.45);
  assert.ok(medir(buffer, .27, .48).rms > .009);
  assert.equal(medir(buffer, .52, 1.32).pico, 0);
  const taza = medir(buffer, 1.34, 2);
  assert.ok(taza.balance < .89 && taza.rms > .014);
  assert.ok(medir(buffer, 2.22, 3.02).rms > .006);
  assert.ok(medir(buffer, 3.02, 3.075).balance > 1.3);
  assert.ok(medir(buffer, 3.08, 3.16).rms > .01);
  toma.onended();
  assert.deepEqual(toma.connections, []);
  assert.ok(audio.playLunch());
  assert.equal(fuentes()[1].buffer, buffer);
});

test('sirve con la calle pausada y termina al cerrar el menú, salvo si se vuelve a pausar', t => {
  const { audio, master, fuentes } = comedor(t);
  const calle = audio._fx().out;
  audio.setPaused(true);
  assert.ok(audio.playLunch());
  const toma = fuentes()[0], canal = toma.connections[0];
  assert.ok(canal !== calle && canal.connections[0] === master);
  assert.equal(audio._fx(), null);
  audio.setPaused(true);
  audio.setMix('effects', .29);
  audio.setVolume(.43);
  assert.equal(master.gain.value, .43);
  assert.equal(canal.gain.value, .29);
  assert.equal(calle.gain.value, 0);
  audio.setPaused(false);
  assert.equal(calle.gain.value, .29);
  assert.equal(toma.stopAt, null);
  assert.equal(toma.connections[0], canal);
  audio.setPaused(true);
  assert.equal(toma.stopAt, 0);
  assert.deepEqual(toma.connections, []);
});

test('cero maestro, silencio, cero efectos y pestaña oculta detienen y bloquean la toma', t => {
  const { audio, fuentes } = comedor(t);
  audio.setPaused(true);
  for (const silenciar of [
    v => audio.setVolume(v ? 0 : .7),
    v => audio.setMuted(v),
    v => audio.setMix('effects', v ? 0 : 1),
    v => { document.hidden = v; document.dispatchEvent(new Event('visibilitychange')); }
  ]) {
    assert.ok(audio.playLunch());
    const toma = fuentes().at(-1), n = fuentes().length;
    silenciar(true);
    assert.equal(toma.stopAt, 0);
    assert.deepEqual(toma.connections, []);
    assert.equal(audio.playLunch(), false);
    silenciar(false);
    assert.equal(fuentes().length, n);
  }
});

test('el clic despierta el contexto suspendido y compensa la demora aunque se cierre el menú', async t => {
  const { audio, ctx, fuentes } = comedor(t);
  audio.setPaused(true);
  let ms = 1000;
  t.mock.method(performance, 'now', () => ms);
  ctx.state = 'suspended';
  ctx.resume = t.mock.fn(async () => { ctx.state = 'running'; });
  assert.ok(audio.playLunch());
  assert.equal(audio.playLunch(), false);
  assert.equal(ctx.resume.mock.callCount(), 1);
  assert.equal(fuentes().length, 0);
  audio.setPaused(false);
  ms += 80;
  await Promise.resolve();
  assert.equal(fuentes()[0].offset, .08);
});

test('no revive una entrega silenciada, demasiado tardía o sin Web Audio', async t => {
  const { audio, ctx, fuentes } = comedor(t);
  audio.howler._autoSuspend = t.mock.fn();
  audio.setPaused(true);
  let ms = 1000;
  t.mock.method(performance, 'now', () => ms);
  ctx.state = 'suspended';
  ctx.resume = async () => { ctx.state = 'running'; };
  assert.ok(audio.playLunch());
  audio.setMuted(true);
  audio.setMuted(false);
  await Promise.resolve();
  ctx.state = 'suspended';
  assert.ok(audio.playLunch());
  ms += 1000;
  await Promise.resolve();
  assert.equal(audio.howler._autoSuspend.mock.callCount(), 2);
  ctx.state = 'suspended';
  ctx.resume = async () => { throw new Error('desbloqueo denegado'); };
  assert.ok(audio.playLunch());
  await Promise.resolve();
  await Promise.resolve();
  ctx.state = 'closed';
  assert.equal(audio.playLunch(), false);
  assert.equal(fuentes().length, 0);
});
