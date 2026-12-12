import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioSystem } from '../src/systems/AudioSystem.js';
import { LlantasEnCharcos } from '../src/systems/LlantasEnCharcos.js';
import { createFakeAudioContext } from './helpers/fake-audio-context.js';

class Sample {
  constructor() { this.voices = new Map(); this.writes = 0; }
  state() { return 'loaded'; }
  duration() { return 7.8; }
  play(id) {
    if (typeof id !== 'number') id = this.voices.size + 1;
    const voice = this.voices.get(id) ?? {};
    voice.playing = true;
    this.voices.set(id, voice);
    return id;
  }
  playing(id) { return !!this.voices.get(id)?.playing; }
  volume(v, id) { this.voices.get(id).volume = v; this.writes++; }
  rate(v, id) { this.voices.get(id).rate = v; this.writes++; }
  pause(id) { this.voices.get(id).playing = false; }
  stop(id) { this.pause(id); }
  seek() {}
  unload() {}
}

test.before(() => { globalThis.window = new EventTarget(); globalThis.document = new EventTarget(); });
test.after(() => { delete globalThis.window; delete globalThis.document; });

function fixture(t) {
  const { ctx, master, created } = createFakeAudioContext();
  // Parámetros automáticos como en Web Audio, sin abrir un dispositivo.
  const gain = ctx.createGain, bufferSource = ctx.createBufferSource;
  ctx.createGain = () => Object.assign(gain(), { context: ctx });
  ctx.createBufferSource = () => Object.assign(bufferSource(), { playbackRate: gain().gain });
  ctx.createStereoPanner = () => Object.assign(gain(), { pan: gain().gain });
  ctx.createBuffer = (channels, length, rate) => {
    assert.equal(channels, 1);
    const samples = new Float32Array(length);
    return { duration: length / rate, getChannelData: () => samples };
  };
  const audio = new AudioSystem({ HowlClass: Sample, howler: { volume() {}, ctx, masterGain: master } });
  t.after(() => audio.dispose());
  const listener = { x: 0, y: 0, z: 0 }, camera = { matrixWorld: { elements: [1, 0, 0] } };
  audio.vehicles.random = () => .5;
  const tick = (cars, bus = null, dt = 1 / 30) => {
    ctx.currentTime += dt;
    audio.updateWorld(dt, listener, camera, cars, bus);
  };
  return { audio, road: audio.vehicles.road, ctx, master, listener, camera, tick,
    sources: () => created.filter(n => n.kind === 'bufferSource') };
}

const car = (x, z = 0, speed = 12) => ({ car: { position: { x, y: 0, z } }, speed });
const engine = (audio, vehicle) => {
  const voice = audio.vehicles.instances.get(vehicle.car).drive;
  return voice.sound.voices.get(voice.id);
};

test('el carro cruza de izquierda a derecha con tono de llegada y retirada, al mismo ritmo a distintos FPS', t => {
  for (const fps of [20, 60, 144]) {
    const { audio, road, tick, camera, sources } = fixture(t);
    const v = car(-12, 2);
    const snapshots = [];
    for (let i = 0; i <= fps * 2; i++) {
      v.car.position.x = -12 + 12 * i / fps;
      tick([v], null, 1 / fps);
      const voice = road.active.get(v.car);
      if (i % (fps / 2) === 0) snapshots.push({
        rate: engine(audio, v).rate, pan: voice.pan.pan.value, gain: voice.gain.gain.value
      });
    }
    const [base, approaching, passing, leaving] = snapshots;
    assert.ok(approaching.rate > base.rate * 1.025 && leaving.rate < base.rate * .975, fps);
    assert.ok(approaching.pan < -.7 && Math.abs(passing.pan) < .2 && leaving.pan > .7, fps);
    assert.ok(passing.gain > approaching.gain * 1.5 && passing.gain > leaving.gain * 1.5);
    assert.equal(sources().length, 1);
    camera.matrixWorld.elements[0] = -1;
    tick([v]);
    assert.ok(road.active.get(v.car).pan.pan.value < -.7, 'al mirar atrás cambia el lado del sonido');
  }
});

test('el Doppler depende del movimiento relativo y se reinicia ante pausas y saltos de posición', t => {
  const { tick, audio, listener } = fixture(t), v = car(7);
  tick([v]);
  const normal = engine(audio, v).rate;
  for (let i = 0; i < 10; i++) {
    listener.x += .4;
    v.car.position.x += .4;
    tick([v]);
  }
  assert.equal(engine(audio, v).rate, normal);
  for (let i = 0; i < 10; i++) { listener.x += .2; tick([v]); }
  assert.ok(engine(audio, v).rate > normal);
  audio.setPaused(true);
  listener.x = -3;
  tick([v]);
  assert.equal(engine(audio, v).rate, normal);
  v.car.position.x = 0;
  tick([v]);
  assert.equal(engine(audio, v).rate, normal);
});

test('la rodadura comparte ruido, limita dos voces, conserva las más cercanas y descarta al conductor y patrullas', t => {
  const { tick, road, sources, audio } = fixture(t);
  const cars = [car(1), car(2), car(3), car(4), car(5), car(6), car(7), car(8)];
  cars[0].police = true;
  cars[1].car.driven = true;
  tick(cars);
  assert.equal(road.active.size, 2);
  assert.ok(road.active.has(cars[2].car) && road.active.has(cars[3].car));
  assert.equal(sources()[0].buffer, sources()[1].buffer);
  assert.equal(audio.vehicleSounds.carIdle.voices.size, 6);
  const data = road.buffer.getChannelData(0);
  const rms = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
  assert.ok(rms > .1 && rms < .35);
  cars[3].car.position.x = 13;
  tick(cars);
  assert.ok(road.active.has(cars[4].car));
  assert.equal(sources().length, 2, 'el relevo no corta ni duplica la fuente');
  tick([]);
  assert.equal(road.active.size, 0);
  assert.ok(sources().every(s => !s.connections.length && s.stopAt !== null));
});

test('el agua que queda en el asfalto aumenta los agudos, la voz baja Tráfico y Efectos va aparte', t => {
  const { audio, tick, road, master } = fixture(t), v = car(3);
  tick([v]);
  const rolling = road.active.get(v.car), dry = rolling.filter.frequency.value, normal = rolling.gain.gain.value;
  const bus = rolling.gain.connections[0];
  assert.deepEqual(bus.connections, [master]);
  audio.setRainLevel(0, 1);
  tick([v]);
  assert.ok(rolling.filter.frequency.value > dry * 1.8);
  assert.ok(rolling.gain.gain.value > normal);
  audio.setMix('effects', 0);
  assert.equal(bus.gain.value, 1);
  audio.setMix('traffic', .5);
  assert.equal(bus.gain.value, .5);
  audio.vehicles.externalVoiceActive = () => true;
  for (let i = 0; i < 30; i++) tick([v]);
  assert.ok(bus.gain.value < .23 && bus.gain.value > .22);
  audio.setMix('traffic', 0);
  tick([v]);
  assert.equal(bus.gain.value, 0);
  assert.equal(road.active.size, 0);
});

test('los dos ejes de un carro civil producen una sola salpicadura de Tráfico al cruzar una cuneta', t => {
  const { audio, tick, master, sources } = fixture(t);
  tick([]);
  const charcos = { surfaceAt: x => x >= 3 && x <= 3.22 ? 1 : 0, step() {} };
  const game = { audio, weather: { wetness: .9 }, world: { active: { streetPuddles: charcos } } };
  const cruzar = speed => {
    const v = car(0, 0, speed);
    Object.assign(v.car, { length: 4, width: 1.8, group: { rotation: { y: 0 } } });
    const ruedas = new LlantasEnCharcos(v, 15);
    for (let frame = 0; frame < 48; frame++) {
      v.car.position.x = frame * speed / 30;
      ruedas.actualizarTrafico(game, 1 / 30, frame);
    }
  };
  cruzar(4);
  assert.equal(sources().length, 0);
  audio.setMix('effects', 0);
  cruzar(12);
  assert.equal(sources().length, 1);
  const [voz] = audio._wheelSplashes;
  assert.ok(voz.pan.pan.value > .7);
  assert.deepEqual(voz.gain.connections, [audio._trafficBus]);
  assert.deepEqual(audio._trafficBus.connections, [master]);
  audio.setMix('traffic', .5);
  assert.equal(audio._trafficBus.gain.value, .5);
  audio.vehicles.externalVoiceActive = () => true;
  for (let i = 0; i < 10; i++) tick([]);
  assert.ok(audio._trafficBus.gain.value < .25);
});

test('el chapoteo cambia de lado con la cámara, pierde fuerza con la distancia y no reserva voces lejanas', t => {
  const { audio, tick, camera, listener, sources } = fixture(t);
  assert.equal(audio.playWheelSplash(.4, 3, 0, 0), false);
  listener.x = 10;
  tick([]);
  for (const p of [[.4, 38, 0, 0], [.4, 10, 35, 0], [.62, 36, 0, 0], [NaN, 8, 0, 0], [.4, NaN, 0, 0]]) {
    assert.equal(audio.playWheelSplash(...p), false);
  }
  assert.equal(sources().length, 0);
  assert.equal(audio._wheelSplashBuffers.length, 0);
  assert.ok(audio.playWheelSplash(.4, 13, 0, 0));
  const [cerca] = audio._wheelSplashes;
  assert.ok(cerca.pan.pan.value > .7);
  cerca.source.onended();
  assert.ok([cerca.source, cerca.gain, cerca.pan].every(n => !n.connections.length));
  camera.matrixWorld.elements[0] = -1;
  assert.ok(audio.playWheelSplash(.4, 25, 0, 0));
  const [lejos] = audio._wheelSplashes;
  assert.ok(lejos.pan.pan.value < -.7);
  assert.ok(lejos.gain.gain.value < cerca.gain.gain.value / 3);
});

test('dos tomas breves de rueda, sin azar del mundo, con cola de gotas y margen al superponerlas', t => {
  const { audio, tick, sources } = fixture(t);
  tick([]);
  t.mock.method(Math, 'random', () => { throw new Error('azar del juego'); });
  assert.ok(audio.playWheelSplash(.62, 3, 0, 0));
  assert.ok(audio.playWheelSplash(.62, -3, 0, 0));
  assert.equal(audio.playWheelSplash(.62, 0, 0, 3), false);
  assert.equal(sources().length, 2);
  const [a, b] = audio._wheelSplashes;
  assert.ok(a.source.buffer !== b.source.buffer && b.gain.gain.value < a.gain.gain.value);
  let sumaPicos = 0;
  for (const { source, gain } of [a, b]) {
    const data = source.buffer.getChannelData(0), duration = source.buffer.duration / source.playbackRate.value;
    const rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
    const frente = rms(data.subarray(0, data.length / 4)), gotas = rms(data.subarray(-data.length / 4));
    assert.ok(duration > .37 && duration < .5 && !source.loop);
    assert.ok(frente > .15 && gotas > .009 && gotas < frente * .25);
    assert.ok(data[0] === 0 && data.at(-1) === 0);
    sumaPicos += data.reduce((max, v) => Math.max(max, Math.abs(v)), 0) * gain.gain.value;
  }
  assert.ok(sumaPicos < .5);
  a.source.onended();
  b.source.onended();
  assert.ok(audio.playWheelSplash(.27, 3, 0, 0));
  const [lenta] = audio._wheelSplashes;
  assert.equal(lenta.source.buffer, a.source.buffer);
  assert.ok(lenta.gain.gain.value < a.gain.gain.value && lenta.source.playbackRate.value < a.source.playbackRate.value);
});

test('la salpicadura de rueda se suelta en pausa, silencio y ocultación sin afectar el agua del jugador', t => {
  const { audio, tick, sources, ctx } = fixture(t);
  tick([]);
  const sonar = () => audio.playWheelSplash(.5, 2, 0, 2);
  for (const cortar of [
    v => audio.setPaused(v),
    v => audio.setMuted(v),
    v => audio.setVolume(v ? 0 : .7),
    v => audio.setMix('traffic', v ? 0 : 1),
    v => { document.hidden = v; document.dispatchEvent(new Event('visibilitychange')); }
  ]) {
    assert.ok(sonar());
    const [voz] = audio._wheelSplashes, n = sources().length;
    cortar(true);
    assert.equal(voz.source.stopAt, 0);
    assert.equal(voz.source.connections.length, 0);
    assert.equal(sonar(), false);
    cortar(false);
    tick([]);
    assert.equal(sources().length, n);
    assert.equal(audio._wheelSplashes.size, 0);
  }
  ctx.state = 'suspended';
  assert.equal(sonar(), false);
  ctx.state = 'running';
  audio.setMix('traffic', 0);
  audio.playWaterSplash(.5);
  assert.equal(sources().at(-1).buffer, audio._splashBuffer);
  assert.ok(audio._effectsBus.gain.value > 0);
});

test('el extremo cercano del articulado rueda junto al andén y el freno libera aire una vez al parar', t => {
  const { tick, road, sources } = fixture(t);
  const bus = { position: { x: 2, y: 0, z: 7 }, length: 18, speed: 0, group: { rotation: { y: 0 } } };
  tick([], bus);
  assert.equal(sources().length, 0, 'no sopla cuando aparece detenido');
  bus.speed = 5;
  tick([], bus);
  const rolling = road.active.get(bus);
  assert.ok(rolling.pan.pan.value > .7 && rolling.gain.gain.value > .18);
  for (const speed of [2, 1.2, .6, 0]) { bus.speed = speed; tick([], bus); }
  assert.equal(road.active.size, 0);
  assert.equal(road.vent.source.loop, false);
  assert.equal(road.vent.filter.type, 'bandpass');
  assert.ok(road.vent.gain.gain.events[1].value > .12);
  road.vent.source.onended();
  for (let i = 0; i < 60; i++) tick([], bus);
  assert.equal(sources().length, 2);
  bus.speed = 4;
  tick([], bus);
  bus.speed = 0;
  tick([], bus);
  assert.ok(road.vent);
  tick([]);
  assert.equal(road.vent, null);
});

test('una cola estable deja de escribir en Howler y un pito en marcha sigue al carro', t => {
  const { audio, tick, sources } = fixture(t), v = car(2, 0, 0);
  for (let i = 0; i < 90; i++) tick([v]);
  const idle = audio.vehicleSounds.carIdle, writes = idle.writes;
  for (let i = 0; i < 60; i++) tick([v]);
  assert.equal(idle.writes, writes);
  assert.equal(sources().length, 0);
  v.personBlocked = true;
  const state = audio.vehicles.instances.get(v.car);
  state.patience = 0;
  tick([v]);
  const horn = state.horn.sound.voices.get(state.horn.id);
  const near = horn.volume;
  v.car.position.x = 18;
  tick([v]);
  assert.ok(horn.volume < near / 3);
});

test('en el viaducto importa la distancia en altura, y el motor sigue si falla la síntesis', t => {
  const { audio, ctx, road, tick } = fixture(t);
  const high = car(1), ground = [car(2), car(3), car(4), car(5), car(6), car(7)];
  high.car.position.y = 10;
  const buffer = t.mock.method(ctx, 'createBuffer', () => { throw new Error('Sin búfer'); });
  for (let i = 0; i < 10; i++) tick([high, ...ground]);
  assert.equal(audio.vehicles.instances.get(high.car).drive, null);
  assert.ok(ground.every(v => engine(audio, v).volume > 0));
  assert.equal(buffer.mock.callCount(), 1);
  assert.equal(road.active.size, 0);
});

test('pausa, silencio y pestaña oculta sueltan el grafo y no quedan fuentes al liberar', t => {
  const { audio, road, tick, sources, ctx } = fixture(t), v = car(3);
  tick([v]);
  audio.setPaused(true);
  assert.equal(road.active.size, 0);
  audio.setMuted(true);
  tick([v]);
  assert.equal(road.active.size, 0);
  audio.setMuted(false);
  tick([v]);
  assert.equal(road.active.size, 1);
  document.hidden = true;
  tick([v]);
  assert.equal(road.active.size, 0);
  document.hidden = false;
  ctx.state = 'suspended';
  tick([v]);
  assert.equal(sources().length, 2);
  ctx.state = 'running';
  tick([v]);
  assert.equal(road.active.size, 1);
  audio.vehicles.clear();
  assert.equal(road.buffer, null);
  assert.ok(sources().every(s => s.connections.length === 0));
});
