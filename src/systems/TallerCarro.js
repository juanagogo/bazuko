import { ITEMS } from '../data/items.js';
import { cop } from '../utils/money.js';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';
import { underGasCanopy } from '../world/bogota/GasStation.js';

const TIEMPO = 1.4;
const PRECIO = ITEMS.chatarra.value;
export const COSTO_TALLER = cop(PRECIO);

/** Se elige el pago con una pulsación nueva, ya detenido. Soltar, moverse,
 * pausar o bajarse interrumpe el arreglo sin gastar nada. Se cobra al final. */
export class TallerCarro {
  constructor() { this.reset(); }

  reset() {
    this.metros = null;
    this.enTaller = this.detenido = this.marcado = false;
    this.cancelar();
  }

  cancelar() {
    this.tecla = null;
    this.avance = 0;
  }

  update(dt, sistema, input) {
    const { game, car } = sistema, estacion = game.world?.active?.gasStation;
    if (!estacion || !car?.danos?.ultimo || car._disposed || sistema.transition || game.player?.isStunned) {
      if (this.metros !== null) this.reset();
      return;
    }
    const { x, y, z } = car.position;
    this.metros = Math.round(Math.hypot(x - estacion.x, z - estacion.z));
    const destino = game.gps?.waypoint;
    this.marcado = !!destino && underGasCanopy(destino.x, destino.z);
    this.enTaller = Math.abs(y) < 1.2 && underGasCanopy(x, z, y);
    this.detenido = this.enTaller && sistema._rapidez() < .15;
    if (!this.detenido) return this.cancelar();
    if (this.tecla && !input.isDown(this.tecla)) this.cancelar();
    if (this.tecla) {
      // Soltar y volver a oprimir entre dos cuadros también corta el pago anterior.
      if (input.consumePress(this.tecla)) this.avance = 0;
    } else if (dt > 0) {
      if (input.consumePress('KeyE')) this.tecla = 'KeyE';
      else if (input.consumePress('KeyQ')) this.tecla = 'KeyQ';
    }
    if (!this.tecla || !input.isDown(this.tecla)) return this.cancelar();
    const canje = this.tecla === 'KeyE';
    if (canje ? !(game.inventory?.count('chatarra') >= 1) : !(game.stats?.dinero >= PRECIO)) {
      sistema._toast(canje ? 'Me falta una chatarra.' : `Necesito ${COSTO_TALLER} para el arreglo.`, 'warn');
      return this.cancelar();
    }
    this.avance += dt / TIEMPO;
    if (this.avance < 1 - 1e-8) return;
    this.reset();
    const paneles = prefiereMovimientoReducido() ? null : (sistema._panelesActivos ??= new Set());
    if (!car.reparar?.(paneles)) return;
    if (canje) game.inventory.remove('chatarra', 1);
    else game.stats.dinero -= PRECIO;
    if (game.rastrosChoque?.vapor?.car === car) game.rastrosChoque.vapor = null;
    car.settle?.(.36);
    game.mecanica?.confirmar();
    sistema._toast(canje ? 'Carro arreglado. Entregué una chatarra.' : `Carro arreglado. Pagué ${COSTO_TALLER}.`, 'info');
  }
}
