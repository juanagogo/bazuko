import { Vector2 } from 'three';

// Segundos de simulación. El tejido absorbe agua más rápido de lo que
// la evapora. La película fresca que deja una rueda se dispersa antes.
const SOAK_TIME = 6;
const DRY_TIME = 24;
const SPLASH_TIME = 5;
const FADED = .001;

/** Humedad de una sola persona. Se conserva al cambiar de modelo o de ropa.
 * Los materiales reciben siempre las mismas referencias, también en pausa.
 */
export function createClothingMoisture() {
  const wetUniform = { value: 0 };
  const spray = new Vector2();
  return {
    wetUniform,
    splashUniform: { value: spray },
    get wetness() { return wetUniform.value; },
    get damp() { return wetUniform.value > 0 || spray.x > 0 || spray.y > 0; },

    /** Exposición de 0 (a cubierto) a 1 (tormenta), independiente del pavimento. */
    update(dt, exposure = 0) {
      if (!(dt > 0) || !Number.isFinite(dt)) return;
      const rain = Number.isFinite(exposure) ? Math.max(0, Math.min(1, exposure)) : 0;
      if (rain || wetUniform.value) {
        // Integrar la absorción de la parte seca y la evaporación de la mojada.
        // Con llovizna, el agua también se acumula si pasa suficiente tiempo.
        const uptake = rain / SOAK_TIME;
        const rate = uptake + (1 - rain) / DRY_TIME;
        wetUniform.value += (uptake / rate - wetUniform.value) * -Math.expm1(-rate * dt);
        if (!rain && wetUniform.value < FADED) wetUniform.value = 0;
      }
      if (spray.x || spray.y) {
        spray.multiplyScalar(Math.exp(-dt / SPLASH_TIME));
        if (spray.x < FADED) spray.x = 0;
        if (spray.y < FADED) spray.y = 0;
      }
    },

    /** Mismo lado que el sobresalto del jugador. +X es su izquierda en reposo. */
    splash(side, strength) {
      if (!Number.isFinite(strength) || strength <= 0 || (side !== 1 && side !== -1)) return;
      const amount = Math.sqrt(Math.min(1, strength));
      if (side > 0) spray.x += (1 - spray.x) * amount;
      else spray.y += (1 - spray.y) * amount;
    },

    soak() {
      wetUniform.value = 1;
      spray.set(0, 0);
    },

    reset() {
      wetUniform.value = 0;
      spray.set(0, 0);
    }
  };
}
