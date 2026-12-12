import { BASKET_GRIP_HEIGHT, createFavorBasket } from '../character/favorBasket.js';
import { ITEMS } from '../data/items.js';
import { COMEDOR_NAME } from '../entities/ComedorComunitario.js';
import { INTERACT_RANGE } from '../utils/constants.js';

const OPENS = 6, CLOSES = 18;
const HOURS = `de ${String(OPENS).padStart(2, '0')}:00 a ${CLOSES}:00`;
const OFFER = `¿Me lleva esta canasta al Comedor Comunitario? Reciben la verdura ${HOURS}.`;
const CLOSED = `La recepción de canastas está cerrada. Conservo la verdura. Reciben ${HOURS}.`;
const THANKS = '¡Usted es quien llevó la verdura! Le guardé una porción de papa criolla.';
export const PLAZA_DELIVERY_NAME = `Entrega en el ${COMEDOR_NAME}`;

/** El encargo y el costal entran juntos en el guardado del juego, justo cuando las manos hacen la entrega. */
export class PlazaFavor {
  constructor(game) {
    this.game = game;
    this.phase = 'available';
    this.deliveredDay = null;
    this.revision = 0;
  }

  bind(stall, comedor) {
    this.revision++;
    this.stall = stall;
    this.comedor = comedor;
    if (stall && comedor && !this.basket) {
      this.basket = createFavorBasket();
      this.game.sceneMgr.scene.add(this.basket);
    }
    this.syncBasket();
  }

  get reserved() { return this.phase === 'delivered' && this.game.clock.day > this.deliveredDay; }

  get receiving() { return this.game.clock.hour >= OPENS && this.game.clock.hour < CLOSES; }

  get stallPrompt() {
    if (this.phase === 'available') return `[E] Llevar la canasta al Comedor Comunitario · Reciben ${HOURS}`;
    if (this.reserved) return '[E] Recoger mi porción de papa criolla';
    return '[E] Hablar con la vendedora de verduras';
  }

  get counterPrompt() {
    if (!this.atDeliveryCounter()) return '';
    return this.receiving ? '[E] Entregar la canasta · [Q] Abrir el comedor' : `[E] Abrir el comedor · Canastas ${HOURS}`;
  }

  get journal() {
    if (!this.stall || !this.comedor) return null;
    if (this.phase === 'carrying') return this.receiving
      ? `Llevo la verdura. La reciben ${HOURS} por el frente del Comedor Comunitario, junto al parque.`
      : `${CLOSED} La mesa queda por el frente del Comedor Comunitario, junto al parque.`;
    if (this.reserved) return 'La vendedora de Chapinero me guardó una porción. Ya puedo pasar por ella.';
    if (this.phase === 'delivered') return 'La verdura llegó al comedor. Mañana puedo volver al puesto por mi porción.';
    if (this.phase === 'claimed') return 'La vendedora me guardó papa criolla por llevar la verdura al comedor. Ya recibí mi porción.';
    return `En el puesto nororiental de la plaza de Chapinero, la vendedora tiene una canasta para el comedor. Allí reciben ${HOURS}.`;
  }

  get destination() {
    if (!this.stall || !this.comedor || this.phase === 'claimed') return null;
    return this.phase === 'carrying'
      ? { name: PLAZA_DELIVERY_NAME, icon: '🍲', ...this.comedor.gpsWaypoint }
      : { name: this.stall.title, icon: '🧺', ...this.stall.gpsWaypoint };
  }

  greet() {
    const message = this.phase === 'available' ? OFFER : this.reserved ? THANKS : null;
    if (message) this.stall.attendant?.say(message, 4);
  }

  atStall() {
    if (this.phase === 'available') return this.transfer('pickup', this.stall);
    if (this.reserved) {
      // El inventario avisa a sus observadores al añadir. Una segunda E ya debe ver la porción cobrada.
      this.phase = 'claimed';
      if (!this.game.inventory.add(ITEMS.papaCriolla, 1)) {
        this.phase = 'delivered';
        this.stall.attendant?.say('Aquí se la guardo. Vuelva cuando tenga espacio en el costal.', 4);
        this.notify('La porción sigue apartada. Necesito un cuarto de kilo libre en el costal.');
        return false;
      }
      this.syncBasket();
      this.game._save();
      this.stall.attendant?.say(THANKS, 4);
      this.notify('Recibí mi porción de papa criolla. Está en el costal.');
      return true;
    }
    const message = this.phase === 'carrying' ? `Se la reciben ${HOURS} en el Comedor Comunitario, por el frente.`
      : this.phase === 'delivered' ? 'Ya me contaron que llegó la verdura. Vuelva mañana por su porción.'
      : '¡Qué bueno volver a verlo! Gracias por la mano con la verdura.';
    this.stall.attendant?.say(message, 4);
    return false;
  }

  atDeliveryCounter() {
    return this.phase === 'carrying' && !!this.comedor?.canReceiveBasket(this.game.player.position);
  }

  canDeliver() { return this.receiving && this.atDeliveryCounter(); }

  deliver() { return this.canDeliver() && this.transfer('dropoff', this.comedor); }

  transfer(kind, counter) {
    const pickup = kind === 'pickup';
    const before = this.phase, revision = this.revision;
    const anchor = counter.basketBase.clone();
    anchor.y += BASKET_GRIP_HEIGHT;
    return this.game.player.playBasketContact(kind, anchor, () => {
      if (this.phase !== before || this.revision !== revision) return false;
      if (!pickup && !this.receiving) {
        this.notify(CLOSED);
        return false;
      }
      if (pickup ? this.stall.interactDistance(this.game.player.position) >= INTERACT_RANGE : !this.atDeliveryCounter()) return false;
      this.phase = pickup ? 'carrying' : 'delivered';
      if (!pickup) this.deliveredDay = this.game.clock.day;
      this.syncBasket();
      this.game._save();
      this.notify(pickup ? `Llevo la canasta al Comedor Comunitario. Reciben ${HOURS}. En J puedo marcar el camino.`
        : 'Recibieron la verdura. Mañana me guardan una porción en el puesto de Chapinero.');
      return true;
    }, Math.PI);
  }

  notify(text) {
    window.dispatchEvent(new CustomEvent('toast', { detail: { text, type: 'info' } }));
  }

  syncBasket() {
    this.game.player.setBasketCarry(this.phase === 'carrying');
    if (!this.basket) return;
    const base = this.phase === 'available' ? this.stall?.basketBase : this.phase === 'delivered' ? this.comedor?.basketBase : null;
    this.basket.visible = !!base;
    if (base) {
      this.basket.position.copy(base);
      this.basket.rotation.y = Math.PI;
    }
  }

  serialize() { return { phase: this.phase, deliveredDay: this.deliveredDay }; }

  deserialize(data) {
    this.revision++;
    this.phase = ['carrying', 'delivered', 'claimed'].includes(data?.phase) ? data.phase : 'available';
    const day = data?.deliveredDay;
    this.deliveredDay = this.phase === 'delivered' || this.phase === 'claimed'
      ? (Number.isSafeInteger(day) && day > 0 ? Math.min(day, this.game.clock.day) : this.game.clock.day) : null;
    this.syncBasket();
  }

  dispose() {
    this.revision++;
    this.basket?.removeFromParent();
  }
}
