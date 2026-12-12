import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { Player } from '../src/entities/Player.js';
import { AudioSystem } from '../src/systems/AudioSystem.js';
import { createFakeAudioContext } from './helpers/fake-audio-context.js';

class Bank {
  constructor(options) { this.options = options; this.clips = []; }
  state() { return 'loaded'; }
  play(name) { return this.clips.push({ name, playing: true }) - 1; }
  volume(volume, id) { this.clips[id].volume = volume; }
  rate(rate, id) { this.clips[id].rate = rate; }
  playing(id) { return !!this.clips[id]?.playing; }
  stop() { for (const clip of this.clips) clip.playing = false; }
  unload() {}
}

test.before(() => {
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
});
test.after(() => { delete globalThis.window; delete globalThis.document; });

function setup(t) {
  const { ctx, master, created } = createFakeAudioContext();
  ctx.sampleRate = 48000;
  const gain = ctx.createGain;
  ctx.createGain = () => Object.assign(gain(), { context: ctx });
  ctx.createBuffer = (channels, size, sampleRate) => {
    assert.equal(channels, 1);
    const data = new Float32Array(size);
    return { getChannelData: () => data, sampleRate };
  };
  const audio = new AudioSystem({ HowlClass: Bank, howler: { ctx, masterGain: master, volume() {} } });
  t.after(() => audio.dispose());
  const city = {}, weather = {};
  const player = { position: { x: 1, y: .12, z: 3 }, game: { world: { active: city }, weather }, movement: {} };
  const walk = (metres = 1.25, run = false) => audio.updateSteps(true, run, undefined, !!weather.isRaining, metres, 1 / 60, player);
  const layers = () => created.filter(n => n.kind === 'bufferSource');
  return { audio, ctx, master, player, city, weather, walk, layers, clips: audio.sounds.steps.clips };
}

const gainOf = node => node.connections[0].gain.value;
const dataOf = node => node.buffer.getChannelData(0);
const rms = data => Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);

test('cada apoyo baraja las siete tomas sin gastar azar del juego ni trabajar en cuadros sin contacto', t => {
  const a = setup(t), b = setup(t);
  let queries = 0;
  a.city.getGroundTypeAt = () => { queries++; return 'sidewalk'; };
  t.mock.method(Math, 'random', () => { throw new Error('azar compartido'); });
  for (let i = 0; i < 100; i++) a.walk(.01);
  assert.equal(queries, 0);
  assert.equal(a.layers().length, 0);
  for (let i = 0; i < 14; i++) { a.walk(); b.walk(); }
  assert.equal(queries, 14);
  assert.deepEqual(a.clips, b.clips);
  assert.equal(new Set(a.clips.slice(0, 7).map(c => c.name)).size, 7);
  assert.notEqual(a.clips[6].name, a.clips[7].name);
  assert.equal(new Set(a.layers().map(n => n.buffer)).size, 2);
  assert.deepEqual(dataOf(a.layers()[0]), dataOf(b.layers()[0]));
});

test('la superficie, la carrera y la carga cambian el color y la fuerza del mismo apoyo', t => {
  const step = (type, load = 0, run = false) => {
    const s = setup(t);
    s.city.getGroundTypeAt = () => type;
    s.player.load = load;
    s.walk(1.45, run);
    return { ...s.clips[0], layer: s.layers()[0] };
  };
  const walk = step('sidewalk'), run = step('sidewalk', 0, true), loaded = step('sidewalk', 1);
  assert.ok(run.volume > walk.volume && run.rate > walk.rate);
  assert.ok(loaded.rate < walk.rate && gainOf(loaded.layer) > gainOf(walk.layer));
  const grass = step('grass'), road = step('road');
  assert.ok(grass.volume < road.volume && road.volume < walk.volume);
  assert.notDeepEqual(dataOf(grass.layer), dataOf(road.layer));
  assert.notDeepEqual(dataOf(walk.layer), dataOf(road.layer));
});

test('la lluvia moja la suela, un charco salpica más, bajo techo se seca y el viaducto ignora el agua de abajo', t => {
  const s = setup(t);
  let puddle = false, roof = false, probes = 0;
  s.city.streetPuddles = { surfaceAt(x, y, z) {
    probes++;
    assert.deepEqual([x, y, z], [1, .12, 3]);
    return puddle ? 17 : 0;
  } };
  s.city.isRoofedAt = () => roof;
  s.walk();
  assert.equal(s.layers().length, 1);
  assert.equal(probes, 0);
  s.weather.isRaining = true;
  s.walk();
  assert.equal(s.layers().length, 3);
  const rain = s.layers().at(-1);
  assert.ok(rms(dataOf(rain)) > .02);
  s.weather.isRaining = false;
  s.weather.wetness = .75;
  puddle = true;
  s.walk();
  const splash = s.layers().at(-1);
  assert.ok(gainOf(splash) > gainOf(rain));
  roof = true;
  s.walk();
  assert.ok(gainOf(s.layers().at(-1)) < gainOf(splash));
  s.walk(); s.walk();
  const before = s.layers().length;
  s.walk();
  assert.equal(s.layers().length, before + 1);
  roof = false;
  s.player.groundSurface = { layer: 'viaduct' };
  s.walk();
  assert.equal(probes, 2);
  assert.equal(s.audio._lastGroundType, 'road');
});

test('al borde del charco cuenta el pie apoyado, y el techo del Portal tapa la lluvia', t => {
  const s = setup(t);
  s.weather.wetness = 1;
  s.city.streetPuddles = {
    material: { visible: true },
    soles: [
      { valid: true, center: { x: .85, y: .21, z: 3 } },
      { valid: true, center: { x: 1.2, y: .12, z: 3 } }
    ],
    surfaceAt: x => x > 1.1 ? 4 : 0
  };
  s.walk();
  assert.ok(gainOf(s.layers()[1]) > .4);
  const portal = setup(t);
  portal.player.position = { x: 76, y: .92, z: -30 };
  portal.city.tileTypeAt = (tx, tz) => tx === 38 && tz === -15 ? 'plaza' : 'road';
  portal.city.rainCover = { heightAt: () => 4 };
  portal.weather.wetness = 1;
  portal.walk();
  assert.equal(portal.audio._lastGroundType, 'plaza');
  assert.equal(portal.layers().length, 1);
});

test('al frenar y girar hay un roce por maniobra, sin sumar pisadas ni repetirlo en reposo', t => {
  const s = setup(t);
  const pose = s.player.movement.stride = { brake: .85, bank: 0 };
  for (let i = 0; i < 10; i++) s.walk(.03);
  assert.equal(s.layers().length, 1);
  pose.brake = 0; s.walk(.04);
  pose.bank = -.7; s.walk(0);
  assert.equal(s.layers().length, 1);
  s.walk(.03);
  assert.equal(s.layers().length, 2);
  assert.equal(s.clips.length, 0);
  s.walk(.89);
  assert.equal(s.clips.length, 1);
});

test('el giro de 90° y la parada del personaje en carrera producen el mismo número de apoyos y roces a distintos FPS', t => {
  for (const fps of [20, 60, 144]) {
    const { audio, clips } = setup(t);
    const input = { axis: { x: 0, z: 1 }, isRunning: true, consumePress: () => false };
    const player = new Player(new Scene(), input);
    t.after(() => player.dispose());
    player.position.set(0, 0, 0);
    player.root.position.copy(player.position);
    player.game = { weather: { wetness: 1 } };
    player.load = 1;
    const layer = t.mock.method(audio._feet, '_layer');
    for (let i = 0; i < 3 * fps; i++) {
      if (i === fps) input.axis = { x: 1, z: 0 };
      if (i === 2 * fps) input.axis.x = 0;
      const { x, z } = player.position;
      player.update(1 / fps, null, null, () => 0);
      const distance = Math.hypot(player.position.x - x, player.position.z - z);
      audio.updateSteps(distance > .001, player.state === 'run', undefined, true, distance, 1 / fps, player);
    }
    assert.equal(clips.length, 8, fps);
    assert.equal(layer.mock.calls.filter(call => call.arguments[1] === 'scuff').length, 2, fps);
  }
});

test('el aterrizaje reemplaza la pisada del cuadro y lleva la fuerza del contacto', t => {
  const soft = setup(t), hard = setup(t);
  soft.player.landingImpact = 0;
  hard.player.landingImpact = 1;
  for (const s of [soft, hard]) {
    s.player.landing = 1;
    s.audio.playLanding(s.player);
    s.walk();
    assert.equal(s.clips.length, 1);
    assert.equal(s.layers().length, 1);
  }
  assert.ok(hard.clips[0].rate < soft.clips[0].rate);
  assert.ok(gainOf(hard.layers()[0]) > gainOf(soft.layers()[0]));
});

test('al vadear se oye agua al pisar el fondo, sin doblar la entrada ni sonar al nadar, saltar o pedalear', t => {
  const s = setup(t);
  s.player.inWater = true;
  s.player.waterFrame = { entered: true };
  s.audio.playLanding(s.player);
  s.walk();
  assert.equal(s.layers().length, 0);
  s.player.waterFrame.entered = false;
  s.walk();
  assert.equal(s.layers().length, 1);
  assert.ok(s.clips[0].volume < .15 && gainOf(s.layers()[0]) > .5);
  s.player.isSwimming = true; s.walk();
  s.player.inWater = s.player.isSwimming = false;
  s.player.isGrounded = false; s.walk();
  s.player.isGrounded = s.player.ridingBike = true; s.walk();
  assert.equal(s.layers().length, 1);
});

test('la toma y la textura siguen Efectos, se cortan en silencio, pausa y pestaña oculta y sueltan sus nodos', t => {
  const s = setup(t);
  s.walk();
  const source = s.layers()[0], bus = source.connections[0].connections[0];
  assert.deepEqual(bus.connections, [s.master]);
  const initial = s.clips[0].volume;
  s.audio.setMix('effects', .25);
  assert.equal(s.clips[0].volume, initial * .25);
  assert.equal(bus.gain.value, .25);
  s.audio.setMix('effects', 0);
  assert.equal(source.connections.length, 0);
  assert.equal(s.clips[0].playing, false);
  s.walk();
  s.audio.setMix('effects', 1);
  s.audio.setMuted(true); s.walk();
  s.audio.setMuted(false);
  s.audio.setPaused(true); s.walk();
  s.audio.setPaused(false);
  s.ctx.state = 'suspended'; s.walk();
  s.ctx.state = 'running';
  assert.equal(s.layers().length, 1);
  s.walk();
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  s.walk();
  document.hidden = false;
  assert.equal(s.layers().length, 2);
  assert.equal(s.layers()[1].connections.length, 0);
  assert.equal(s.clips[1].playing, false);
});

test('si falta la toma o Web Audio, la otra capa sigue disponible', t => {
  const s = setup(t);
  s.audio.sounds.steps.state = () => 'loading';
  s.walk();
  assert.equal(s.layers().length, 1);
  assert.equal(s.clips.length, 0);
  s.layers()[0].onended();
  assert.equal(s.layers()[0].connections.length, 0);
  s.audio.sounds.steps.state = () => 'loaded';
  s.audio.howler.ctx = null;
  s.walk();
  assert.equal(s.clips.length, 1);
  assert.equal(s.layers().length, 1);
});
