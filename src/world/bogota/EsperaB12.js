import { MathUtils, Vector3 } from 'three';
import { BUS_DOOR_Z } from './BusBody.js';

// La banca mira al carril occidental. Quien espera junto al plano sigue el oriental.
// La mirada usa el mismo cuello y los mismos límites que una charla, sin reservar
// el turno de atención de la calle ni quitarle al vecino la posibilidad de saludar.
export function esperaB12(bus) {
  const frente = new Vector3(), sentido = bus.direction;
  return npc => {
    const { fijo, mind } = npc;
    fijo.foco = null;
    if (!bus.group.visible || bus.stationZ == null || npc.action || npc._witness || npc.talk ||
      npc._noseTimer > 0 || npc._counter || npc.deathResponse || mind?.busy() || mind?.encounter?.target()) return null;
    const falta = (bus.stationZ - bus.position.z) * sentido;
    if (falta > 19 || falta < -6 || (!bus.dwellRemaining && bus.speed < .04)) return null;
    if (mind && (mind.aware.level || mind.aware.gazeUntil > mind.system.time ||
      mind.startledUntil > mind.system.time)) return null;

    const parado = bus.dwellRemaining > 0;
    // Al frenar, la atención pasa del rutero a la puerta sin saltar entre blancos.
    const llega = MathUtils.smoothstep(falta, 0, 4);
    const foco = MathUtils.lerp(BUS_DOOR_Z[0], bus.length / 2 - 1, llega);
    fijo.foco = frente.set(bus.position.x, bus.position.y + MathUtils.lerp(2.23, 2.8, llega),
      bus.position.z + sentido * foco);
    if (fijo.low) return fijo.facing; // Sentada solo vuelve la cabeza.
    // Guarda el celular al leer el rutero. Cambia de apoyo mientras baja la gente.
    npc.stance = parado && bus.doorOpen > .25 ? 'cambiar-peso' : null;
    return Math.atan2(frente.x - npc.position.x, frente.z - npc.position.z) * .72;
  };
}
