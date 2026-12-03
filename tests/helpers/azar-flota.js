import { makeVehicle } from '../../src/world/bogota/vehicles.js';

// Costes de la fila antes de sumar pasajeros, ópticas y rótulos al transporte público.
// Cada archivo de prueba entra con cachés frías y conserva el azar anterior al salir.
export const TIRADAS_HISTORICAS = [
  244, 244, 236, 196, 92, 272, 40, 240, 96, 56, 96, 224, 72, 116, 92, 68,
  92, 92, 68, 96, 92, 56, 92, 96, 36, 92, 96, 36, 92, 92, 36, 92,
  92, 36, 96, 280, 36, 92, 92, 196, 92, 92, 36, 92, 92, 56, 92, 96,
  36, 92, 92, 40, 92, 92, 36, 96, 92, 36, 92, 92, 36, 92, 92, 40,
  92, 92, 40, 96, 92, 36, 92, 96, 36, 92, 92, 60, 92, 92, 36, 96,
  92, 36, 96, 92, 36, 92, 92, 56, 92, 92, 36, 92, 92, 36, 92, 92,
];

export function medirFila(modelosAnteriores = false) {
  const kinds = ['buseta', 'taxi', 'carro', 'carro', 'taxi', 'police', 'buseta', 'carro'];
  const azar = Math.random, tiradas = [];
  let cuenta = 0;
  Math.random = () => { cuenta++; return azar(); };
  try {
    for (let i = 0; i < TIRADAS_HISTORICAS.length; i++) {
      const kind = kinds[i % kinds.length], seed = i * 37 + i % 5;
      const model = modelosAnteriores && kind === 'police' ? (seed % 2 ? 'suv' : 'sedanPopular') : null;
      cuenta = 0;
      makeVehicle(kind, seed, { model, parked: i % 3 === 0 }).dispose();
      tiradas.push(cuenta);
    }
  } finally { Math.random = azar; }
  return tiradas;
}
