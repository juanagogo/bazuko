import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioSystem } from '../src/systems/AudioSystem.js';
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
