import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import * as THREE from 'three';
import * as textures from '../src/world/bogota/textures.js';
import * as characters from '../src/character/RealisticCharacter.js';
import { createFavorBasket } from '../src/character/favorBasket.js';
import { Clock } from '../src/core/Clock.js';
import { ITEMS } from '../src/data/items.js';
import { ComedorComunitario, COMEDOR_NAME } from '../src/entities/ComedorComunitario.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { DailyMissionSystem } from '../src/systems/DailyMissionSystem.js';
import { DiseaseSystem } from '../src/systems/DiseaseSystem.js';
import { InteractionSystem } from '../src/systems/InteractionSystem.js';
import { InventorySystem } from '../src/systems/InventorySystem.js';
import { PlazaFavor } from '../src/systems/PlazaFavor.js';
import { SaveSystem } from '../src/systems/SaveSystem.js';
import { StatsSystem } from '../src/systems/StatsSystem.js';
import { TalentSystem } from '../src/systems/TalentSystem.js';
import { vozDePersona } from '../src/systems/voces/identidad.js';
import { textoDelPrompt } from '../src/ui/HUD.js';
import { PLAYER_RADIUS } from '../src/utils/constants.js';

// Sólo la ciudad de Node sustituye las texturas de Canvas y los cuerpos externos de sus peatones.
const surface = () => ({ map: new THREE.Texture(), bumpMap: new THREE.Texture(), roughnessMap: null, emissiveMap: new THREE.Texture() });
const replacements = { ...textures };
for (const id of ['asphalt', 'sidewalk', 'brick', 'facade', 'roofTiles', 'slab', 'cardboard', 'trashBag', 'dirt', 'concrete']) replacements[id] = surface;
for (const id of ['radialSprite', 'lightbox', 'neon']) replacements[id] = () => new THREE.Texture();
mock.module('../src/world/bogota/textures.js', { namedExports: replacements });
mock.module('../src/character/RealisticCharacter.js', { namedExports: { ...characters,
  createRealisticCharacter: async (_, { andar } = {}) => ({ group: new THREE.Group(), andar, update() {}, dispose() {} }),
  loadCatalog: async () => ({}), normalizeReal: (_, look) => look, optionsFor: () => [{ id: 'test' }]
} });
const { Game } = await import('../src/core/game.js');
const { Player } = await import('../src/entities/Player.js');
const { Bogota } = await import('../src/world/districts/Bogota.js');

test('construir la canasta y pasarla del puesto a las manos conserva el azar de la calle', t => {
  const random = t.mock.method(Math, 'random', Math.random);
  const counter = createFavorBasket(), hands = createFavorBasket();
  assert.notEqual(counter, hands);
  assert.equal(counter.geometry, hands.geometry);
  assert.equal(random.mock.callCount(), 0);
});

test('la vendedora viste piezas ya cargadas por sus vecinas en una partida nueva y al restaurar bajas', async t => {
  globalThis.window = new EventTarget();
  t.mock.method(Math, 'random', textures.rng(4));
  async function barrio(data) {
    const scene = new THREE.Scene(), city = new Bogota(data);
    city.build(scene, new CollisionSystem());
    t.after(() => city.dispose(scene));
    const seller = city.favorStall.attendant;
    await seller.preload();
    const cercanas = city.npcs.filter(npc => npc !== seller && npc.look?.real?.sexo === 'mujer' && npc.look.real.edad === seller.look.real.edad);
    for (const pieza of ['pelo', 'barba', 'ropa', 'calzado', 'cabeza']) {
      assert.ok(cercanas.some(npc => npc.look.real[pieza] === seller.look.real[pieza]), `pieza compartida: ${pieza}`);
    }
    for (const model of [seller.lodChar, seller.fullChar]) assert.ok(cercanas.some(npc => npc.andar === model.andar));
    return { city, seller };
  }
  // Esta población le sorteaba un gorro de lana que ninguna de las otras 88 personas necesitaba.
  const { city, seller } = await barrio({ seed: 503043382 });
  assert.equal(seller.person.real.cabeza, 'gorro-lana');
  assert.notEqual(seller.look.real.cabeza, 'gorro-lana');
  const save = city.getPopulationSaveData();
  const superviviente = city.npcs.find(npc => npc.person?.sexo === 'mujer' && !npc.isVendor);
  for (const [slot, { npc }] of city.population.records) {
    if (npc?.person?.sexo === 'mujer' && !npc.isVendor && npc !== superviviente) save.people[slot] = { dead: true };
  }
  const { seller: vuelta } = await barrio(save);
  assert.equal(vuelta.stableId, seller.stableId);
  assert.equal(vuelta.person.arquetipo, 'vendedor');
  assert.deepEqual(vuelta.look.real.talla, seller.look.real.talla);
  assert.deepEqual(vuelta.look.real.tonos, seller.look.real.tonos);
});

test('el puesto sigue atendido si la partida agotó los modelos femeninos del barrio', async t => {
  const document = globalThis.document, window = globalThis.window;
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };
  globalThis.window = new EventTarget();
  t.after(() => { globalThis.document = document; globalThis.window = window; });
  const city = new Bogota({ seed: 503043382 });
  city.scene = new THREE.Scene();
  city._eastMarket = { basketBase: new THREE.Vector3(337.14, 1.01, 167.27) };
  city.getGroundHeight = () => .12;
  const random = t.mock.method(Math, 'random', Math.random);
  city._staffMarketStall();
  const seller = city.favorStall.attendant;
  await seller.preload();
  seller.character.update(4, {});
  assert.equal(random.mock.callCount(), 0);
  assert.ok(seller.fullChar.group.children.length);
  assert.equal(seller.person.sexo, 'mujer');
  assert.equal(vozDePersona(seller), 'vendedora');
  assert.equal(city.favorStall.interactDistance(city.favorStall.position), 0);
  const inventory = new InventorySystem();
  const favor = new PlazaFavor({ clock: { day: 2 }, inventory, player: { setBasketCarry() {} }, _save() {} });
  favor.stall = city.favorStall;
  favor.deserialize({ phase: 'delivered', deliveredDay: 1 });
  const mensaje = t.mock.method(seller, 'say', () => {});
  assert.ok(favor.atStall());
  assert.match(mensaje.mock.calls[0].arguments[0], /le guardé una porción/i);
  assert.equal(favor.atStall(), false);
  assert.equal(inventory.count('papaCriolla'), 1);

  const pendientes = new Set();
  for (const model of [seller.lodChar, seller.fullChar]) model.group.traverse(obj => {
    // El molde del costal se comparte con el jugador; el material le pertenece a esta instancia.
    if (obj.geometry && obj.name !== 'prop-costal-jugador') pendientes.add(obj.geometry);
    for (const material of [obj.material].flat()) if (material) pendientes.add(material);
  });
  for (const resource of pendientes) resource.addEventListener('dispose', () => pendientes.delete(resource));
  seller.dispose();
  assert.equal(pendientes.size, 0);
  assert.equal(seller.root.parent, null);
});

function visit(game, destination) {
  const { player, world, gps, collisions } = game;
  assert.equal(game.setGpsWaypoint(destination, { silent: true }), true, `hay ruta a ${destination.name}`);
  const pos = player.position, delta = new THREE.Vector3(), next = delta.clone();
  for (const point of gps.remainingRoute(pos).slice(1)) {
    let distance = Math.hypot(point.x - pos.x, point.z - pos.z);
    while (distance > .03) {
      delta.set(point.x - pos.x, 0, point.z - pos.z).clampLength(0, .1);
      collisions.resolveMove(pos, delta, PLAYER_RADIUS, next);
      pos.copy(next);
      pos.y = world.active.getMovementGroundHeight(pos.x, pos.z, pos.y);
      const remaining = Math.hypot(point.x - pos.x, point.z - pos.z);
      assert.ok(remaining < distance - .00001, `paso libre camino a ${destination.name} en ${pos.toArray()}`);
      distance = remaining;
    }
  }
  player.root.position.copy(pos);
  game.interaction.update(0, game.input);
  assert.equal(gps.update(pos), 'arrived');
}

test('el recorrido a pie conserva la canasta, el turno de almuerzo y una sola porción al volver otro día', async t => {
  const values = new Map();
  globalThis.window = new EventTarget();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key)
  } });
  t.mock.method(Math, 'random', textures.rng(89123));
  const scene = new THREE.Scene(), city = new Bogota(), collisions = new CollisionSystem();
  city.build(scene, collisions);
  await Promise.all(city.npcs.map(npc => npc.ready));
  t.after(() => city.dispose(scene));
  const { x, z } = city.reserved.comedor;
  const comedor = new ComedorComunitario(scene, new THREE.Vector3(x, 0, z));
  comedor.position.y = city.getGroundHeightUnder(comedor.group);
  collisions.add(comedor.group, new THREE.Vector3(3.2, 2.2, 2.2), new THREE.Vector3(0, 1.1, 0));
  const keys = new Set();
  const input = { axis: { x: 0, z: 0 }, isDown: () => false, consumePress: key => keys.delete(key) };
  const game = Object.assign(Object.create(Game.prototype), {
    sceneMgr: { scene }, world: { active: city }, collisions, gps: city.createGpsNavigation(), cameraRig: { camera: null },
    stats: new StatsSystem(), clock: new Clock(), inventory: new InventorySystem(), diseases: new DiseaseSystem(), talents: new TalentSystem(),
    save: new SaveSystem(), input, comedor
  });
  const player = game.player = new Player(scene, input, game.stats);
  const favor = game.plazaFavor = new PlazaFavor(game);
  const interactions = game.interaction = new InteractionSystem(player, game.inventory, game.stats);
  favor.bind(city.favorStall, comedor);
  interactions.plazaFavor = favor;
  interactions.register(city.favorStall);
  interactions.register(comedor);
  game.dailyMissions = new DailyMissionSystem(game);
  game._aplicarPartida(null);
  player.position.set(city.reserved.spawn.x, 0, city.reserved.spawn.z);
  player.position.y = city.getGroundHeight(player.position.x, player.position.z);
  player.root.position.copy(player.position);
  t.after(() => { game.dailyMissions.dispose(); favor.dispose(); comedor.dispose(); });
  const press = key => { keys.add(key); interactions.update(0, input); };
  const step = seconds => { for (let i = 0; i < Math.ceil(60 * seconds); i++) game._updatePlayerMovement(1 / 60); };
  const prompt = () => textoDelPrompt(interactions, game.inventory);
  const messages = [];
  city.favorStall.attendant.say = message => messages.push(message);
  let menus = 0, meals = 0;
  window.addEventListener('open-comedor', () => menus++);
  window.addEventListener('comedor-served', () => meals++);
  const originalMissions = structuredClone(game.dailyMissions.serialize());

  visit(game, favor.destination);
  assert.equal(interactions.currentTarget, city.favorStall);
  assert.match(messages.at(-1), /canasta/);
  assert.match(prompt(), /\[E\] Llevar/);
  press('KeyE');
  step(.05);
  input.axis.x = 1; step(.1); input.axis.x = 0;
  assert.equal(favor.phase, 'available', 'moverse antes de tocar deja la canasta en el puesto');
  assert.ok(favor.basket.visible);
  const seller = city.favorStall.attendant;
  press('KeyE'); step(.1);
  seller.position.z -= 1.4;
  step(1.5);
  assert.equal(favor.phase, 'available', 'si quien atiende se aleja antes del contacto conserva la canasta');
  seller.position.copy(seller.home);
  press('KeyE'); press('KeyE'); step(2);
  assert.equal(favor.phase, 'carrying');
  assert.equal(favor.basket.visible, false);
  assert.equal(game.save.load().plazaFavor.phase, 'carrying');
  assert.ok(game._loadIfSave());
  assert.ok(player._basket.carrying);

  visit(game, favor.destination);
  assert.equal(interactions.currentTarget, comedor);
  assert.match(prompt(), /\[E\] Entregar.*\[Q\] Abrir/);
  const side = new THREE.Vector3(x + .97, player.position.y, z + 1.505);
  game.setGpsWaypoint(favor.destination, { silent: true });
  game.setGpsWaypoint(game.gps.serialize(), { silent: true });
  assert.equal(game.gps.update(side), null, 'la ruta de entrega espera a que se alcancen las asas, incluso tras recargar el destino');
  assert.equal(game.gps.update(player.position), 'arrived');
  game.setGpsWaypoint({ name: COMEDOR_NAME, ...comedor.gpsWaypoint }, { silent: true });
  assert.equal(game.gps.update(side), 'arrived', 'el mapa sigue aceptando el costado para pedir almuerzo');
  press('KeyQ');
  assert.equal(menus, 1);
  assert.equal(favor.phase, 'carrying');
  press('KeyE'); step(.1);
  assert.ok(game._loadIfSave(), 'recargar antes del contacto recupera el estado anterior');
  step(1);
  assert.equal(favor.phase, 'carrying');
  visit(game, favor.destination);
  game.clock.hour = 18 - 1 / 3600;
  assert.ok(favor.canDeliver());
  press('KeyE'); step(.1);
  game.clock.hour = 18;
  step(2);
  assert.equal(favor.phase, 'carrying', 'si dan las seis antes de soltarla se conserva la canasta');
  assert.match(prompt(), /Abrir el comedor.*06:00 a 18:00/);
  game.setGpsWaypoint(favor.destination, { silent: true });
  assert.equal(game.gps.update(player.position), null, 'el encargo espera a que abra la recepción de verdura');
  press('KeyE');
  assert.equal(menus, 2, 'con la recepción cerrada se puede entrar a pedir almuerzo');
  assert.deepEqual(game.dailyMissions.serialize(), originalMissions);
  game._save();
  assert.ok(game._loadIfSave());
  assert.equal(favor.receiving, false);
  game.clock.hour = 23.999;
  game.clock.update(1);
  game.clock.hour = 6 - 1 / 3600;
  assert.equal(favor.canDeliver(), false);
  press('KeyQ');
  assert.equal(menus, 3);
  game.clock.hour = 6;
  assert.ok(favor.canDeliver());
  assert.equal(game.gps.update(player.position), 'arrived');
  game.dailyMissions.update(1, game.clock);
  const missionsOnDelivery = structuredClone(game.dailyMissions.serialize());
  press('KeyE'); step(2);
  assert.equal(favor.phase, 'delivered');
  assert.ok(favor.basket.visible && favor.basket.position.equals(comedor.basketBase));
  assert.deepEqual(game.save.load().plazaFavor, { phase: 'delivered', deliveredDay: 2 });
  assert.deepEqual(game.dailyMissions.serialize(), missionsOnDelivery);
  assert.equal(meals, 0);
  press('KeyE');
  assert.equal(menus, 4);
  assert.equal(game.serveComedor(), true);
  assert.equal(game.serveComedor(), false);
  assert.equal(meals, 1);

  visit(game, favor.destination);
  press('KeyE');
  assert.match(messages.at(-1), /mañana/);
  assert.equal(game.inventory.count('papaCriolla'), 0);
  game.clock.hour = 23.999;
  game.clock.update(1);
  assert.equal(game.clock.day, 3);
  assert.match(prompt(), /Recoger mi porción/);
  assert.ok(game.inventory.add(ITEMS.madera, 10));
  game._save();
  press('KeyE');
  assert.equal(favor.reserved, true);
  assert.match(messages.at(-1), /guardo/);
  assert.ok(game._loadIfSave());
  assert.equal(game.inventory.count('papaCriolla'), 0);
  game.inventory.remove('madera', 1);
  const unsubscribe = game.inventory.onChange(() => favor.atStall());
  press('KeyE'); press('KeyE');
  unsubscribe();
  assert.equal(game.inventory.count('papaCriolla'), 1, 'una sola porción incluso si la notificación de inventario repite la interacción');
  assert.equal(game.save.load().plazaFavor.phase, 'claimed');
  assert.ok(game._loadIfSave());
  game.clock.day += 2; press('KeyE');
  assert.equal(favor.phase, 'claimed');
  assert.equal(game.inventory.count('papaCriolla'), 1);

  game._aplicarPartida({ clock: { day: 3, hour: 10 } });
  assert.equal(favor.phase, 'available', 'una partida anterior al encargo conserva la oferta');
  assert.ok(favor.basket.visible && favor.basket.position.equals(city.favorStall.basketBase));
});
