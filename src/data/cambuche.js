// src/data/cambuche.js
// Coordenadas locales del patio, en metros. La entrada da hacia +Z.
export const RINCON = Object.freeze({
  guacal: { x: 2.14, z: 2.02, giro: -.36 },
  balde: { x: 1.56, z: 2.08 }
});

// Piezas del cambuche (refugio). Se arman en orden: primero la base.
export const CAMBUCHE = [
  {
    id: 'base', name: 'Base de cartón', icon: 'package', req: { carton: 8 },
    desc: 'Para dormir sin tocar el piso.'
  },
  {
    id: 'techo', name: 'Techo de lona', icon: 'tent', req: { lona: 1 }, needs: 'base',
    desc: 'Duermo mejor: recupero más salud.'
  },
  {
    id: 'paredes', name: 'Paredes de tablas', icon: 'layers', req: { madera: 6 }, needs: 'base',
    desc: 'Nadie me roba mientras duermo.'
  },
  {
    id: 'cama', name: 'Colchón', icon: 'bed', req: { colchon: 1 }, needs: 'base',
    desc: 'Recupero mucha más energía al dormir.'
  },
  {
    id: 'fogon', name: 'Fogón de latas', icon: 'flame', req: { lata: 6, madera: 2 }, needs: 'base',
    desc: 'Calienta: despierto con más ánimo y sin tanta hambre.'
  },
  {
    id: 'vela', name: 'Vela y foto', icon: 'heart', req: { vela: 1 }, needs: 'base',
    desc: 'Despierto más tranquilo: calma el vicio.'
  }
];

// Efectos de dormir según lo construido
export const SLEEP = {
  energia: 45,            // energía base al dormir
  energiaCama: 35,        // extra con colchón
  salud: 10,              // salud base
  saludTecho: 15,         // extra con techo
  animoFogon: 15,         // ánimo extra con fogón
  hambreFogon: 15,        // hambre que no se pierde con fogón
  vicioVela: 15,          // vicio que se calma con vela (en vez de subir)
  roboProb: 0.25,         // probabilidad de robo sin paredes
  roboDinero: 0.4,        // fracción del dinero robado
  roboMaterial: 0.5,      // fracción del material robado
  siestaEspera: 6,        // horas de juego despierto entre una siesta y la siguiente
  siestaEnergiaMax: 70    // con más energía que esto no hay sueño para una siesta
};

/** Por qué no hay siesta, dicho por el personaje. `motivo` es lo que da `Game.motivoSinSiesta`. */
export function textoSinSiesta(motivo) {
  return motivo?.horas ? `Ya eché una siesta: puedo echar otra en ${motivo.horas} h.` : 'Todavía no tengo sueño para una siesta.';
}
