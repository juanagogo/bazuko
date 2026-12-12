import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game } from '../src/core/game.js';
import { Input } from '../src/core/Input.js';
import { InventorySystem } from '../src/systems/InventorySystem.js';
import { ITEMS } from '../src/data/items.js';
import { openPauseMenu } from '../src/ui/PauseMenu.js';
import { GAS_STATION } from '../src/world/bogota/GasStation.js';
import { carroDePrueba, escenario, subir } from './helpers/carjack-fisica.js';

function enTaller(t) {
  const carro = carroDePrueba(GAS_STATION);
  carro.danos = { ultimo: 'frente' };
  carro.reparar = () => { carro.danos = null; return true; };
  const escena = escenario(t, { carro, opciones: { fisica: false } });
  const { juego, sistema } = escena;
  Object.setPrototypeOf(juego, Game.prototype);
  globalThis.document = new EventTarget();
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  const input = juego.input = new Input();
  juego.menu = {
    isOpen: false,
    open(config) { this.isOpen = true; this.config = config; },
    close() { this.isOpen = false; this.config.onLeave(); }
  };
  juego.creator = { isOpen: false };
  juego.inventory = new InventorySystem();
  juego.inventory.add(ITEMS.chatarra, 1);
  juego.stats.dinero = 1500;
  juego.world.active.gasStation = GAS_STATION;
  subir(escena);
  function cuadros(n) {
    for (let i = 0; i < n; i++) {
      const dt = juego._pasoDeSimulacion(1 / 60);
      if (!juego.paused && !document.hidden) juego._updateCarjack(dt);
      input.endFrame();
    }
  }
  function sinCobro() {
    assert.equal(juego.stats.dinero, 1500);
    assert.equal(juego.inventory.count('chatarra'), 1);
    assert.ok(carro.danos);
  }
  return { juego, taller: sistema.taller, cuadros, sinCobro };
}

const tecla = (type, code, repeat = false) => window.dispatchEvent(Object.assign(new Event(type), { code, repeat }));

for (const pago of ['KeyE', 'KeyQ']) test(`cambiar de pestaña con ${pago} no completa ni inicia un pago al volver al taller`, t => {
  const { juego, taller, cuadros, sinCobro } = enTaller(t);
  tecla('keydown', pago);
  cuadros(82);
  assert.ok(taller.avance > .95);
  openPauseMenu(juego);
  tecla('keyup', pago);
  cuadros(5);
  tecla('keydown', pago);
  assert.equal(juego._pauseTab, pago === 'KeyQ' ? 'mapa' : 'ajustes');
  juego.menu.close(); // incluso si se cierra en el mismo cuadro que la pulsación
  cuadros(90);
  sinCobro();
  assert.equal(taller.avance, 0);
  tecla('keyup', pago);
  tecla('keydown', pago);
  cuadros(84);
  assert.equal(juego.stats.dinero, pago === 'KeyQ' ? 600 : 1500);
  assert.equal(juego.inventory.count('chatarra'), pago === 'KeyE' ? 0 : 1);
});

test('foto, costal y pérdida de foco interrumpen el arreglo aunque se repita la tecla al regresar', t => {
  const { juego, taller, cuadros, sinCobro } = enTaller(t);
  for (const interrumpir of [
    () => { juego.photoMode = { active: true }; cuadros(1); juego.photoMode.active = false; },
    () => { juego.inventoryUI = { isOpen: true }; cuadros(1); juego.inventoryUI.isOpen = false; },
    () => { window.dispatchEvent(new Event('blur')); },
    () => {
      // Una pestaña oculta puede no recibir un solo cuadro antes de volver.
      document.hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      document.hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    }
  ]) {
    tecla('keydown', 'KeyQ');
    cuadros(82);
    assert.ok(taller.avance > .95);
    interrumpir();
    tecla('keydown', 'KeyQ', true);
    cuadros(5);
    sinCobro();
    assert.equal(taller.avance, 0);
    tecla('keyup', 'KeyQ');
  }
});

test('soltar y pulsar de nuevo entre dos cuadros empieza el arreglo desde cero', t => {
  const { taller, cuadros, sinCobro } = enTaller(t);
  tecla('keydown', 'KeyE');
  cuadros(82);
  tecla('keyup', 'KeyE');
  tecla('keydown', 'KeyE');
  cuadros(3);
  sinCobro();
  assert.ok(taller.avance > 0 && taller.avance < .05);
});
