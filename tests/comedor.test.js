// tests/comedor.test.js
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

function dom() {
  const nodo = (tag) => ({
    tag, className: '', textContent: '', children: [], attributes: {}, style: {}, dataset: {},
    addEventListener(k, fn) { this['on' + k] = fn; }, removeEventListener(k) { delete this['on' + k]; },
    setAttribute(k, v) { this.attributes[k] = v; },
    append(...n) { this.children.push(...n); },
    appendChild(n) { this.children.push(n); return n; },
    prepend(...n) { this.children.unshift(...n); },
    replaceChildren(...n) { this.children = n; },
    querySelector() { return null; },
    getContext() { return { fillStyle: '', fillRect() {}, strokeStyle: '', strokeRect() {}, fillText() {} }; }
  });
  globalThis.document = { createElement: nodo, activeElement: null };
  globalThis.window = new EventTarget();
  return nodo;
}

test.before(() => {
  dom();
  mock.method(globalThis, 'fetch', () => Promise.resolve(new Response('{}')));
});
test.after(() => mock.restoreAll());

const { ComedorComunitario } = await import('../src/entities/ComedorComunitario.js');
const { openComedor } = await import('../src/ui/placeMenus.js');
const { textoDelPrompt } = await import('../src/ui/HUD.js');
const { Game } = await import('../src/core/game.js');

test('ComedorComunitario se crea como entidad con kind comedor, letrero y grupo', () => {
  const scene = new THREE.Scene();
  const comedor = new ComedorComunitario(scene, new THREE.Vector3(100, 0, 90));

  assert.equal(comedor.kind, 'comedor');
  assert.equal(comedor.position.x, 100);
  assert.equal(comedor.position.z, 90);
  assert.ok(comedor.group.children.length > 5, 'construye mostrador, toldo, olla y letrero');
  comedor.group.updateMatrixWorld(true);
  const counter = comedor.group.getObjectByName('Mesón de acero');
  const down = (x, z) => new THREE.Raycaster(new THREE.Vector3(100 + x, 2, 90 + z), new THREE.Vector3(0, -1, 0));
  for (const [name, x, z] of [['Olla de aluminio', -.72, .34], ['Bandeja de almuerzo', .61, .453]]) {
    const piece = comedor.group.getObjectByName(name);
    const bottom = new THREE.Box3().setFromObject(piece, true).min.y;
    const [surface] = down(x, z).intersectObject(counter);
    assert.ok(Math.abs(bottom - surface.point.y) < 1e-6, `${name} apoya sobre el mesón`);
  }
  const base = comedor.basketBase;
  for (const dx of [-.25, .25]) for (const dz of [-.17, .17]) {
    const [shelf] = down(base.x - 100 + dx, base.z - 90 + dz).intersectObject(counter);
    assert.ok(shelf && Math.abs(shelf.point.y - base.y) < 1e-6, 'las cuatro esquinas de la canasta apoyan en la repisa');
  }

  comedor.dispose();
  assert.equal(comedor.group.children.length, 0);
});

test('comedor comunitario: disponibilidad cada 5 minutos reales y efectos del almuerzo', t => {
  const stats = { hambre: 10, sed: 15, animo: 40, energia: 30, calor: 0, dinero: 1000, xp: 0, addXP(amount) { this.xp += amount; } };
  const clock = { day: 1, hour: 12 };
  let saved = false;
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const game = Object.assign(Object.create(Game.prototype), {
    stats,
    clock,
    lastComedorHour: null,
    lastComedorTimestamp: null,
    audio: { play() {} },
    _save() { saved = true; }
  });

  // 1. Inicialmente disponible
  assert.equal(game.isComedorAvailable(), true);
  assert.equal(game.getComedorRemainingMinutes(), 0);

  // 2. Almorzar gratis
  const ok = game.serveComedor();
  assert.equal(ok, true);
  assert.equal(saved, true);
  assert.equal(stats.hambre, 90);
  assert.equal(stats.sed, 75);
  assert.equal(stats.animo, 65);
  assert.equal(stats.energia, 55);
  assert.equal(stats.calor, 180);
  assert.equal(stats.xp, 30);
  assert.equal(game.lastComedorHour, 12);

  // 3. Ya no está disponible de inmediato
  assert.equal(game.isComedorAvailable(), false);
  assert.equal(game.serveComedor(), false, 'no puede almorzar dos veces en el mismo turno');

  clock.hour += 6;
  now += 299_999;
  assert.equal(game.isComedorAvailable(), false, 'Las horas dentro del juego no adelantan el turno');
  assert.equal(game.getComedorRemainingMinutes(), 1);
  now++;
  assert.equal(game.isComedorAvailable(), true);
  assert.equal(game.getComedorRemainingMinutes(), 0);
  assert.equal(game.serveComedor(), true);
});

test('openComedor abre el menú con título, opciones y sin emojis', () => {
  let menuConfig = null;
  const menu = {
    isOpen: false,
    open(cfg) { menuConfig = cfg; this.isOpen = true; },
    refresh() {}
  };

  const game = {
    menu,
    isComedorAvailable: () => true,
    getComedorRemainingHours: () => 0,
    serveComedor: () => true
  };

  openComedor(game);
  assert.ok(menuConfig, 'se llamó a game.menu.open');
  assert.equal(menuConfig.title, 'Comedor Comunitario');
  assert.equal(menuConfig.ic, 'food');
  assert.match(menuConfig.sub, /5 minutos reales/);

  const rendered = menuConfig.render();
  assert.ok(rendered.body);
  assert.ok(rendered.foot);

  // Sin emojis en las etiquetas
  const EMOJI = /[\u{1F300}-\u{1F9FF}]/u;
  assert.doesNotMatch(menuConfig.title, EMOJI);
  assert.doesNotMatch(menuConfig.sub, EMOJI);
});

test('textoDelPrompt para comedor cambia según disponibilidad', () => {
  const prevGame = window.__game;
  window.__game = {
    isComedorAvailable: () => true,
    getComedorRemainingHours: () => 0
  };

  const promptAvail = textoDelPrompt({ currentTarget: {}, currentTargetType: 'comedor' }, { items: [] });
  assert.match(promptAvail, /Almorzar en el Comedor Comunitario \(Gratis\)/);

  window.__game = {
    isComedorAvailable: () => false,
    getComedorRemainingHours: () => 14
  };
  const promptWait = textoDelPrompt({ currentTarget: {}, currentTargetType: 'comedor' }, { items: [] });
  assert.match(promptWait, /Próximo servicio en 14 h/);

  window.__game = prevGame;
});

test('la carta limita las cifras al espacio real, sirve una vez y vuelve a ofrecer al acabar la espera', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  let rendered, events = [], draws = 0;
  const game = Object.assign(Object.create(Game.prototype), {
    menu: {
      open(config) { this.config = config; this.isOpen = true; this.refresh(); },
      refresh() { draws++; rendered = this.config.render(); },
      close() { this.config.onLeave(); this.isOpen = false; }
    },
    clock: { day: 1, hour: 13 },
    stats: { hambre: 84, sed: 21, energia: 90, animo: 46, calor: 168 },
    comedor: { serve() { events.push('plato'); } },
    audio: { setPaused(pause) { if (pause) events.push('pausa'); }, playLunch() { events.push('sonido'); } },
    _save() { events.push('guardar'); }
  });
  openComedor(game);
  assert.equal(game.menu.config.counter, game.comedor);
  const [,, portion] = rendered.body.children[0].children;
  const values = portion.children.map(row => {
    const numbers = row.children[2].children;
    return [numbers[0].textContent, numbers.at(-1).textContent];
  });
  assert.deepEqual(values, [['84', '100'], ['21', '81'], ['90', '100'], ['46', '71']]);
  const button = rendered.foot[1];
  assert.equal(button.children[0], 'Recibir almuerzo');
  button.onclick();
  button.onclick();
  assert.deepEqual(events, ['plato', 'pausa', 'sonido', 'guardar']);
  assert.deepEqual(game.stats, { hambre: 100, sed: 81, energia: 100, animo: 71, calor: 300 });
  assert.equal(rendered.foot[0].textContent, 'Siguiente turno en 5:00');
  t.mock.timers.tick(299_000);
  assert.equal(rendered.foot[0].textContent, 'Siguiente turno en 0:01');
  assert.equal(draws, 2, 'el reloj no reconstruye el panel cada segundo');
  t.mock.timers.tick(1000);
  assert.equal(rendered.foot[1].children[0], 'Recibir almuerzo');
  assert.equal(draws, 3);
  rendered.foot[1].onclick();
  rendered.foot[1].onclick();
  assert.equal(game.menu.isOpen, false);
  t.mock.timers.tick(301_000);
  assert.equal(draws, 4, 'después de cerrar no queda un temporizador de la ración anterior');
});

test('el servicio carga al acercarse, congela el gesto con la pausa y libera el esqueleto al alejarse', async () => {
  const point = new THREE.Vector3(102, .06, 98);
  const comedor = new ComedorComunitario(new THREE.Scene(), point);
  const player = point.clone().add(new THREE.Vector3(0, 0, 1.62));
  const camera = new THREE.PerspectiveCamera();
  camera.position.copy(player).z += 30;
  const menu = { counter: null };
  const step = (s = .1, active = true) => comedor.update(s, player, camera, active, menu);
  step();
  assert.equal(comedor.cocinero, undefined);
  camera.position.copy(player).y += 1.65;
  step();
  const actor = comedor.cocinero;
  await actor.ready;
  step();
  assert.ok(actor.root.visible);
  assert.ok(comedor.serve());
  step(.1, false);
  assert.equal(comedor.servicio.t, 0);
  menu.counter = comedor;
  for (let i = 0; i < 16; i++) step(.1, false);
  assert.ok(comedor.serving);
  assert.ok(comedor.group.getObjectByName('Chorro de caldo').visible);
  menu.counter = null;
  camera.position.z += 40;
  for (let i = 0; i < 49; i++) step();
  assert.equal(comedor.serving, false);
  assert.equal(comedor.servicio.t, -1);
  assert.equal(actor.root.parent, null);
  camera.position.copy(player);
  step();
  assert.equal(actor.root.parent, comedor.group);
  assert.equal(comedor.cocinero, actor);
  comedor.dispose();
  assert.ok(actor.disposed);
  assert.equal(comedor.group.children.length, 0);
  assert.equal(comedor.serve(), false);
});

test('Comedor Comunitario figura en _getPOIs y en los servicios del mapa como lugar fijo gratuito', async () => {
  const { hasTag, placeMeta } = await import('../src/ui/mapServices.js');
  const district = {
    reserved: {
      comedor: { x: 60, z: 66 }
    },
    vendors: []
  };

  const game = {
    world: { active: district },
    comedor: { position: { x: 60, z: 66 } },
    _poiCache: null,
    _poiCacheTime: 0,
    stats: {},
    inventory: { items: [] },
    player: {},
    clock: { isNight: false }
  };

  // Reutilizamos la lógica de _getPOIs
  const pois = Game.prototype._getPOIs.call(game);

  const comedorPoi = pois.find(p => p.name === 'Comedor Comunitario');
  assert.ok(comedorPoi, 'el Comedor Comunitario está en la lista de POIs del mapa');
  assert.equal(comedorPoi.x, 60);
  assert.equal(comedorPoi.z, 66);
  assert.equal(comedorPoi.fijo, true);
  assert.equal(comedorPoi.prices?.comida, 0);
  assert.equal(comedorPoi.prices?.agua, 0);

  assert.equal(hasTag(comedorPoi, 'comida'), true);
  assert.equal(hasTag(comedorPoi, 'agua'), true);
  assert.match(placeMeta(comedorPoi), /Almuerzo caliente gratis cada 5 minutos/);
});

test('el comedor sigue marcado sin ofrecer dos almuerzos durante los cinco minutos de espera', t => {
  let ahora = 1_000_000;
  t.mock.method(Date, 'now', () => ahora);
  const game = Object.assign(Object.create(Game.prototype), {
    clock: { hour: 12, day: 1 }, world: { active: { reserved: { comedor: { x: 1, z: 3 } } } },
    stats: {}, inventory: { items: [] }, player: {}, _save() {}
  });
  const mapa = () => game._getPOIs(ahora).find(p => p.name === 'Comedor Comunitario');
  assert.equal(mapa().prices.agua, 0);
  assert.equal(game.serveComedor(), true);
  assert.equal(mapa().espera, 5);
  assert.equal(mapa().prices, undefined);
  ahora += 299_000;
  assert.equal(mapa().espera, 1);
  ahora += 1_000;
  assert.equal(mapa().prices.comida, 0);
  assert.equal(mapa().prices.agua, 0);
});
