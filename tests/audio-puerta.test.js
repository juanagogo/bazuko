import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import { Car } from '../src/entities/Car.js';
import { AudioSystem } from '../src/systems/AudioSystem.js';
import { CarjackSystem } from '../src/systems/CarjackSystem.js';
import { createFakeAudioContext } from './helpers/fake-audio-context.js';

class Bank {
  starts = 0;
  state() { return 'loaded'; }
  playing(id) { return this.starts === id; }
  play() { return ++this.starts; }
  stop() {}
  volume() {}
  duration() { return 0; }
  rate() {}
  unload() {}
}

test.before(() => { globalThis.window = new EventTarget(); });
test.after(() => { delete globalThis.window; });

function setup(t) {
  const { ctx, master, created } = createFakeAudioContext();
  const createGain = ctx.createGain, createSource = ctx.createBufferSource;
  ctx.createGain = () => Object.assign(createGain(), { context: ctx });
  ctx.createStereoPanner = () => Object.assign(createGain(), { pan: { value: 0 } });
  ctx.createBufferSource = () => Object.assign(createSource(), { playbackRate: { value: 1 } });
  ctx.createBuffer = (channels, length, sampleRate) => {
    assert.equal(channels, 1);
    const data = new Float32Array(length);
    return { sampleRate, getChannelData: () => data };
  };
  const audio = new AudioSystem({ HowlClass: Bank, howler: { volume() {}, masterGain: master, ctx } });
  t.after(() => audio.dispose());
  const sources = () => created.filter(n => n.kind === 'bufferSource');
  return { audio, master, sources, ctx };
}

// Lee el PCM creado por el juego y aplica en memoria la velocidad y ganancia
// de la fuente. Permite comparar las envolventes sin altavoces ni códec.
function render(source) {
  const { buffer, playbackRate } = source, data = buffer.getChannelData(0);
  const gain = source.connections[0].connections[0].gain.value;
  const step = playbackRate.value * buffer.sampleRate / 48000;
  const out = new Float32Array(Math.floor(data.length / step));
  for (let i = 0; i < out.length; i++) {
    const x = i * step, a = Math.floor(x);
    out[i] = (data[a] + ((data[a + 1] ?? 0) - data[a]) * (x - a)) * gain;
  }
  return out;
}

const rms = data => Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length);
const peak = data => data.reduce((p, x) => Math.max(p, Math.abs(x)), 0);

test('el doble clic de la manija y el golpe de cierre se distinguen sin saturación y con finales suaves', t => {
  const { audio, sources } = setup(t);
  const car = { length: 4.25 };
  t.mock.method(Math, 'random', () => { throw new Error('azar de la partida'); });
  assert.ok(audio.playCarDoor(car, 'open'));
  const open = render(sources()[0]);
  assert.ok(audio.playCarDoor(car, 'close'));
  const close = render(sources()[1]);
  const between = rms(open.subarray(19 * 48, 30 * 48));
  assert.ok(rms(open.subarray(0, 14 * 48)) > between * 4);
  assert.ok(rms(open.subarray(33 * 48, 50 * 48)) > between * 4);
  assert.ok(rms(close) > rms(open) * 1.4 && close.length > open.length);
  for (const clip of [open, close]) {
    assert.ok(peak(clip) > .1 && peak(clip) < .5);
    assert.ok(peak(clip.slice(-240)) < .0001);
    assert.ok(clip.length < .32 * 48000);
  }
});

test('la chapa grande resuena más grave con los mismos dos búferes y nunca duplica un contacto', t => {
  const { audio, sources, ctx } = setup(t);
  for (const action of ['open', 'close']) {
    const small = { length: 3.4 }, large = { length: 5.2 };
    assert.equal(audio.playCarDoor(small, action), true);
    assert.equal(audio.playCarDoor(small, action), false);
    const first = sources().at(-1), brief = render(first);
    first.onended();
    ctx.currentTime += 1;
    assert.equal(audio.playCarDoor(large, action), true);
    const heavy = sources().at(-1);
    assert.equal(first.buffer, heavy.buffer);
    assert.ok(heavy.playbackRate.value < first.playbackRate.value);
    assert.ok(render(heavy).length > brief.length);
    assert.equal(first.connections.length, 0);
  }
  assert.equal(sources().length, 4);
});

test('la posición sigue la manija, el nivel sigue Efectos y la pausa y el silencio cortan la cola', t => {
  const { audio, master, sources, ctx } = setup(t);
  audio._listenerPosition = new Vector3();
  audio.vehicles.camera = { matrixWorld: { elements: [1, 0, 0] } };
  const handle = new Vector3(1, 1, 0);
  const car = { position: new Vector3(-1, 0, 0), driverDoorHandle: () => handle };
  audio.setMix('traffic', 0);
  audio.setMix('effects', .4);
  audio.playCarDoor(car, 'open');
  const source = sources()[0], pan = source.connections[0], gain = pan.connections[0];
  assert.ok(pan.pan.value > 0);
  assert.deepEqual(gain.connections, [audio._effectsBus]);
  assert.deepEqual(audio._effectsBus.connections, [master]);
  assert.equal(audio._effectsBus.gain.value, .4);
  audio.setPaused(true);
  assert.ok([source, pan, gain].every(n => !n.connections.length));
  assert.equal(audio.playCarDoor(car, 'close'), false);
  audio.setPaused(false);
  handle.x = -8;
  assert.ok(audio.playCarDoor(car, 'close'));
  const far = sources()[1].connections[0];
  assert.ok(far.pan.value < 0 && far.connections[0].gain.value < gain.gain.value * .5);
  audio.setMuted(true);
  assert.equal(far.connections.length, 0);
  assert.equal(audio.playCarDoor(car, 'open'), false);
  audio.setMuted(false);
  audio.setMix('effects', 0);
  assert.equal(audio.playCarDoor(car, 'open'), false);
  audio.setMix('effects', 1);
  handle.x = 18;
  assert.equal(audio.playCarDoor(car, 'open'), false);
  ctx.state = 'suspended';
  assert.equal(audio.playCarDoor({}, 'open'), false);
  assert.equal(sources().length, 2);
});

test('sin dispositivo o con la pestaña oculta no queda un pestillo pendiente al volver', t => {
  const { audio, ctx, sources } = setup(t);
  const car = {};
  globalThis.document = { hidden: true };
  try { assert.equal(audio.playCarDoor(car, 'open'), false); }
  finally { delete globalThis.document; }
  assert.equal(audio.playCarDoor(car, 'otra'), false);
  assert.equal(sources().length, 0);
  const create = ctx.createBufferSource;
  ctx.createBufferSource = () => Object.assign(create(), { start() { throw new Error('Sin salida'); } });
  assert.equal(audio.playCarDoor(car, 'open'), false);
  assert.equal(sources()[0].connections.length, 0);
  ctx.createBufferSource = create;
  assert.ok(audio.playCarDoor(car, 'open'));
  audio.setMix('effects', 0);
  assert.equal(sources()[1].connections.length, 0);
});

test('al rodear el taxi la alarma empieza al llegar a la puerta y se sigue excluyendo a los carros de tránsito', t => {
  const { audio } = setup(t);
  const car = new Car(new Scene(), new Vector3(), 0, { kind: 'taxi', model: 'sedanPopular', variant: 1 });
  const player = { position: new Vector3(.2, 0, car.width / 2 + 1.1), root: new Group(), velocity: new Vector3() };
  const system = new CarjackSystem({ player, cars: [car], audio, world: { active: { getGroundHeight: () => 0 } } }, { tablero: false });
  t.after(() => { system.reset(); car.dispose(); });
  t.mock.method(Math, 'random', () => 0); // siempre cae en la rama de la alarma
  system.enter({ car });
  assert.ok(system.transition?.detour);
  assert.ok(!system.audioEntry, 'el motor está apagado mientras busca la puerta');
  const alarm = audio.sounds.carAlarm;
  for (let i = 0; i < 350 && system.transition?.phase === 'walk'; i++) {
    assert.equal(alarm.starts, 0);
    system.update(1 / 60, {});
  }
  assert.equal(system.transition?.phase, 'grab');
  assert.equal(alarm.starts, 1);
  assert.equal(audio.playCarAlarm(car), false);
  assert.equal(audio.playCarAlarm({ traffic: true }), false);
  assert.equal(audio.playCarAlarm({ traffic: true, driven: true }), false);
  assert.equal(alarm.starts, 1);
});

test('se oye el arranque una sola vez, después de cerrar, nunca al cancelar ni al aparecer sentado', t => {
  const { audio, sources } = setup(t);
  const car = new Car(new Scene(), new Vector3(), 0, { kind: 'carro', model: 'citadino', variant: 1 });
  const player = { position: car.driverDoor(), root: new Group(), velocity: new Vector3() };
  const system = new CarjackSystem({ player, cars: [car], audio, world: { active: { getGroundHeight: () => 0 } } }, { tablero: false });
  t.after(() => { system.reset(); car.dispose(); });
  system._owned.add(car);
  const entrar = () => {
    player.position.copy(car.driverDoor());
    system.enter({ car });
    for (let i = 0; i < 180 && system.transition; i++) {
      assert.ok(!system.audioEntry, 'sigue apagado durante ' + system.transition.phase);
      system.update(1 / 60, {});
    }
    assert.ok(!system.transition);
    assert.ok(system.audioEntry?.car === car);
  };
  system.enter({ car });
  system.reset();
  assert.equal(sources().length, 0);
  entrar();
  const [abrir, cerrar, llave] = sources();
  assert.equal(sources().length, 3);
  assert.equal(abrir.buffer, audio._doorAudio.open);
  assert.equal(cerrar.buffer, audio._doorAudio.close);
  assert.ok(llave.started);
  assert.equal(audio.playCarStart(car), false);
  assert.ok(system.exit());
  assert.equal(llave.connections.length, 0, 'no queda arranque al salir de inmediato');
  system.reset();
  entrar();
  const otra = sources().at(-1);
  assert.equal(otra.buffer, llave.buffer);
  system.reset();
  assert.equal(otra.connections.length, 0);
  const antes = sources().length;
  system.enter({ car, alVolante: true });
  assert.equal(sources().length, antes, 'en la práctica ya estaba al volante');
});

test('la llave, las compresiones y el encendido ceden al ralentí sin adelantar ni duplicar el motor', t => {
  const { audio, sources, ctx } = setup(t);
  const position = new Vector3();
  const car = { length: 3.64, vehicle: { model: 'citadino' }, driven: true, position };
  const heavy = { ...car, length: 5.1, vehicle: { model: 'pickup' } };
  const flota = [{ car, speed: 0 }];
  t.mock.method(Math, 'random', () => { throw new Error('azar del juego'); });
  assert.ok(audio.playCarStart(car));
  const [small] = sources();
  const data = small.buffer.getChannelData(0);
  const slice = (a, b) => data.subarray(a * 24, b * 24);
  assert.ok(rms(slice(0, 56)) > .01 && rms(slice(105, 290)) > .02);
  assert.ok(rms(slice(330, 460)) > rms(slice(105, 290)));
  assert.ok(peak(data) < .3 && peak(slice(530, 540)) < .003);
  assert.ok(small.connections[0] === audio._trafficBus);
  ctx.currentTime = .32;
  audio.vehicles.update(1 / 30, position, flota);
  assert.equal(audio.vehicleSounds.carIdle.starts, 0);
  ctx.currentTime = .42;
  audio.vehicles.update(1 / 30, position, flota);
  assert.equal(audio.vehicleSounds.carIdle.starts, 1);
  small.onended();
  assert.ok(audio.playCarStart(heavy));
  const large = sources()[1];
  assert.ok(large.buffer === small.buffer);
  assert.ok(large.playbackRate.value < small.playbackRate.value);
  audio.setMix('traffic', 0);
  assert.equal(large.connections.length, 0);
  assert.equal(audio.playCarStart(heavy), false);
});

test('la llave respeta pausa, silencio y audio no disponible sin arrancar tarde', t => {
  const { audio, sources, ctx } = setup(t);
  const car = { length: 4.2, vehicle: { model: 'sedanNoventero' }, driven: true };
  assert.equal(audio.playCarStart({}), false);
  for (const desactivar of [v => audio.setPaused(v), v => audio.setMuted(v), v => audio.setVolume(v ? 0 : .6)]) {
    assert.ok(audio.playCarStart(car));
    const fuente = sources().at(-1);
    desactivar(true);
    assert.equal(fuente.connections.length, 0);
    assert.equal(audio.playCarStart(car), false);
    desactivar(false);
    assert.ok(sources().at(-1) === fuente);
    assert.ok(!audio.vehicles.starter.current);
  }
  ctx.state = 'suspended';
  assert.equal(audio.playCarStart(car), false);
  assert.equal(sources().length, 3);
});

test('al salir por la derecha alcanza primero el otro asiento y ambos contactos siguen esa manija', t => {
  const { audio, sources } = setup(t);
  const car = new Car(new Scene(), new Vector3(), 0, { kind: 'carro', model: 'citadino', variant: 1 });
  const player = { position: car.driverDoor(), root: new Group(), velocity: new Vector3() };
  const system = new CarjackSystem({ player, cars: [car], audio, world: { active: { getGroundHeight: () => 0 } } }, { tablero: false });
  t.after(() => { system.reset(); car.dispose(); });
  system._pointBlocked = (x, z) => z < -.5;
  audio._listenerPosition = car.position.clone();
  audio.vehicles.camera = { matrixWorld: { elements: [0, 0, 1] } };
  const cambiarDeAsiento = () => {
    system.enter({ car, alVolante: true });
    assert.ok(system.exit());
    assert.equal(car.puerta?.lado, 1);
    for (let i = 0; i < 28; i++) system.update(1 / 60, {});
    assert.equal(sources().length, 0, 'la puerta sigue cerrada mientras cruza');
  };
  cambiarDeAsiento();
  system.reset();
  cambiarDeAsiento();
  system.update(1 / 60, {});
  assert.equal(sources().length, 1);
  assert.ok(sources()[0].connections[0].pan.value > 0);
  for (let i = 0; i < 90 && system.transition; i++) system.update(1 / 60, {});
  assert.equal(sources().length, 2);
  assert.ok(sources()[1].connections[0].pan.value > 0);
});
