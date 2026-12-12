import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import { transitPath, rideFrame, TRIP_SECONDS } from '../src/core/TransitPath.js';
import { TransitRide } from '../src/core/TransitRide.js';
import { METRO, METRO_SPANS } from '../src/world/bogota/MetroBogota.js';
import { METRO_TRAIN_NAME } from '../src/world/bogota/MetroTrain.js';
import { TRANSIT_ANCHORS } from '../src/world/bogota/streetLifePlaces.js';
import { busPathX } from '../src/world/bogota/Colpatria.js';
import { viaductHeight } from '../src/world/bogota/ColpatriaViaduct.js';

const [portal, calle72, calle26] = TRANSIT_ANCHORS;
const preferencia = { matches: false };
globalThis.matchMedia = () => preferencia;

test('las seis vistas respetan el sentido de marcha, las rampas y los dos tramos de viaducto', () => {
  for (const from of TRANSIT_ANCHORS) for (const to of TRANSIT_ANCHORS) {
    if (from === to) continue;
    const path = transitPath(from, to), dir = Math.sign(to.z - from.z);
    const metro = from !== portal && to !== portal;
    assert.equal(path.kind, metro ? 'metro' : 'b12');
    assert.equal(path.direction, dir);
    for (const hz of [24, 60, 120]) {
      let prev = rideFrame(path, -1), cortes = 0, recorrido = 0;
      assert.equal(prev.opacity, 1);
      for (let i = 1; i <= Math.ceil(hz * TRIP_SECONDS); i++) {
        const f = rideFrame(path, i / hz);
        assert.ok(Object.values(f).every(Number.isFinite));
        assert.ok(f.speed <= prev.speed && f.speed > 0);
        assert.ok(f.opacity >= 0 && f.opacity <= 1);
        const ds = dir * (f.z - prev.z);
        assert.ok(ds >= 0);
        if (metro) {
          assert.ok(METRO_SPANS.some(([a, b]) => f.z >= a && f.z <= b));
          assert.ok(Math.abs(f.y - METRO.trackHeight - 2.11) < .006);
          assert.equal(f.x, METRO.x + dir * 2.15);
        } else {
          assert.equal(f.x, busPathX(f.z, dir > 0 ? 71.5 : 78.5));
          assert.ok(Math.abs(f.y - viaductHeight(f.z) - 2.1) < .017);
        }
        if (ds > 1) {
          assert.ok(metro && f.opacity > .999 && prev.opacity > .999, 'el cambio de tramo queda oculto');
          cortes++;
        } else {
          assert.ok(ds <= path.speed / hz + 1e-8);
          recorrido += ds;
        }
        prev = f;
      }
      assert.equal(prev.opacity, 1);
      assert.equal(cortes, metro ? 1 : 0);
      assert.ok(recorrido > 51 && recorrido < 60);
    }
  }
});

function preparar(t, opciones = {}) {
  const clases = new Set(), componentes = {};
  const nodo = () => Object.assign(new EventTarget(), {
    hidden: true, style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
    querySelector(k) { return componentes[k] ??= nodo(); },
    focus() { this.enFoco = true; }
  });
  const panel = nodo(), veil = nodo(), train = new Group(), bus = new Group(), otro = new Group();
  train.name = METRO_TRAIN_NAME;
  const rain = { visible: opciones.agua ?? true };
  const scene = new Scene(), sceneMgr = {
    scene, setTimeOfDay() {}, followTarget(point) { this.target = point; }
  };
  const window = globalThis.window = new EventTarget();
  const document = globalThis.document = Object.assign(new EventTarget(), {
    hidden: false, createElement: () => ({ getContext: () => null }),
    getElementById: id => id === 'viaje-abordo' && !opciones.sinPanel ? panel : null,
    body: { classList: { add: c => clases.add(c), remove: c => clases.delete(c) } }
  });
  t.after(() => { delete globalThis.window; delete globalThis.document; preferencia.matches = false; });
  const active = {
    animated: [train], busServices: [{ direction: 1, group: bus }, { direction: -1, group: otro }],
    getGroundHeight: () => 0, npcs: []
  };
  const game = {
    input: { locked: false, keys: { KeyE: true }, endFrame() {} },
    world: { active }, sceneMgr, weather: { rainParticles: rain, isRaining: true, rainIntensity: .8 },
    cameraRig: { camera: { aspect: 1.6 } }, clock: { hour: 21, day: 2 },
    player: { position: new Vector3(75, 0, 112) },
    localLights: { update() {} }, renderer: { frames: 0, render() { this.frames++; } }
  };
  const ride = new TransitRide(game);
  const prepare = ride._prepare.bind(ride);
  ride._prepare = signal => { ride.pending = prepare(signal); };
  const trip = { from: opciones.metro ? calle72 : portal, to: calle26, arrivals: 0,
    onArrival() { this.arrivals++; } };
  const key = (code, props) => {
    const e = Object.assign(new Event('keydown', { cancelable: true }), { code }, props);
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  return { panel, veil, clases, key, componentes, window, document, game, ride, trip, bus, otro, train, rain };
}

test('el Metro pausa su reloj al ocultarse y devuelve al jugador la vista, la lluvia y las teclas al llegar', async t => {
  const { panel, veil, clases, key, componentes, document, game, ride, trip, train, bus, rain } = preparar(t, { metro: true });
  ride.begin(trip, veil);
  assert.ok(ride.active && game.input.locked && clases.has('en-viaje'));
  assert.ok(!panel.hidden && !veil.hidden && componentes.button.enFoco);
  assert.equal(componentes.strong.textContent, 'Calle 26');
  await ride.pending;
  assert.ok(ride.overlay && ride.platform && !ride.skip);
  assert.ok(!train.visible && bus.visible && !rain.visible);
  assert.equal(key('KeyM'), true);
  assert.equal(key('F2'), true);
  assert.equal(key('KeyL', { ctrlKey: true }), false);
  assert.equal(key('Escape', { repeat: true }), true);
  assert.ok(!ride.skip);
  game.cameraRig.camera.aspect = 4 / 3;
  ride.update(1 / 60);
  assert.equal(ride.camera.aspect, 4 / 3);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  ride.update(.1);
  assert.equal(game.renderer.frames, 1);
  document.hidden = false;
  for (let i = 0; i < 350; i++) ride.update(1 / 60);
  assert.equal(trip.arrivals, 1);
  assert.ok(!ride.active && veil.hidden && panel.hidden && !clases.size);
  assert.ok(train.visible && rain.visible && !game.input.locked);
  assert.deepEqual(game.input.keys, {});
  assert.equal(game.sceneMgr.scene.children.length, 0);
  assert.equal(game.sceneMgr.target, game.player.position);
  assert.equal(key('KeyM'), false);
});

test('al saltar el B12 por teclado o ratón se restablece el estado original una sola vez', async t => {
  const { componentes, veil, key, game, ride, trip, bus, otro, train, rain } = preparar(t, { agua: false });
  for (const code of ['Escape', 'Enter', 'Space', 'KeyE', 'click']) {
    const anterior = trip.arrivals;
    bus.visible = game.input.locked = code !== 'Enter';
    ride.begin(trip, veil);
    await ride.pending;
    assert.ok(!bus.visible && otro.visible && train.visible && ride.overlay && !ride.platform);
    ride.update(.1);
    if (code === 'click') componentes.button.dispatchEvent(new Event('click'));
    else assert.equal(key(code), true);
    ride.update(.1);
    ride.end();
    assert.equal(trip.arrivals, anterior + 1);
    assert.equal(game.input.locked, code !== 'Enter');
    assert.equal(bus.visible, code !== 'Enter');
    assert.equal(rain.visible, false);
    assert.equal(game.sceneMgr.scene.children.length, 0);
  }
});

test('saltar antes de cargar, agotar el plazo o cerrar la partida no deja una cámara huérfana', async t => {
  const { veil, key, game, ride, trip, train, rain } = preparar(t, { metro: true });
  ride.begin(trip, veil);
  key('Space');
  ride.update(.01);
  const viejo = ride.pending;
  ride.begin(trip, veil);
  for (let i = 0; i < 22; i++) ride.update(.1);
  assert.ok(!ride.active && !game.input.locked);
  await Promise.all([viejo, ride.pending]);
  assert.equal(trip.arrivals, 2);
  assert.ok(train.visible && rain.visible);
  assert.equal(game.sceneMgr.scene.children.length, 0);
  ride.begin(trip, veil);
  await ride.pending;
  ride.end(false);
  assert.equal(trip.arrivals, 2);
  assert.equal(game.sceneMgr.scene.children.length, 0);
  assert.ok(!game.input.locked && train.visible && rain.visible);
});

test('con movimiento reducido se llega al instante, incluso si se activa durante el trayecto', async t => {
  const { veil, ride, trip, game } = preparar(t);
  preferencia.matches = true;
  ride.begin(trip, veil);
  assert.ok(!ride.active && veil.hidden);
  assert.equal(trip.arrivals, 1);
  preferencia.matches = false;
  ride.begin(trip, veil);
  await ride.pending;
  preferencia.matches = true;
  ride.update(.05);
  assert.equal(trip.arrivals, 2);
  assert.ok(!ride.active && !game.input.locked);
});
