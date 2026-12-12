// La carta y la partida calculan la misma porción, incluidos los topes.
export function resultadoAlmuerzo(stats = {}) {
  return {
    hambre: Math.min(100, (stats.hambre ?? 0) + 80),
    sed: Math.min(100, (stats.sed ?? 0) + 60),
    energia: Math.min(100, (stats.energia ?? 0) + 25),
    animo: Math.min(100, (stats.animo ?? 0) + 25),
    calor: Math.min(300, (stats.calor ?? 0) + 180)
  };
}

export const SEGUNDOS_POR_TURNO = 300;
