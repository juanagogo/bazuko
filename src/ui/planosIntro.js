// La captura y el reproductor comparten los cortes, expresados en cuadros.
export const FPS_INTRO = 30;
export const PLANOS = [
  { id: 'amanecer', nombre: 'Cerros', inicio: 0 },
  { id: 'metro', nombre: 'Metro', inicio: 72 },
  { id: 'transmi', nombre: 'TransMilenio', inicio: 180 },
  { id: 'lago', nombre: 'Lago', inicio: 288 },
  { id: 'mercado', nombre: 'Mercado', inicio: 378 },
  { id: 'plaza', nombre: 'La Candelaria', inicio: 486 },
  { id: 'buseta', nombre: 'Buseta', inicio: 594 },
  { id: 'chato', nombre: 'El Chato', inicio: 666 }
];
export const CUADROS_INTRO = 792;

export function planoEn(segundos) {
  return Math.max(0, PLANOS.findLastIndex(p => p.inicio <= segundos * FPS_INTRO + 1e-6));
}

export function irAlPlano(indice, enPausa) {
  const n = (indice + PLANOS.length) % PLANOS.length;
  const inicio = PLANOS[n].inicio;
  const fin = PLANOS[n + 1]?.inicio ?? CUADROS_INTRO;
  // En pausa se salta a una vista representativa, sin fundido ni texto a medias.
  const cuadro = enPausa ? Math.round(inicio + (fin - inicio) * (n === PLANOS.length - 1 ? .8 : .55)) : inicio;
  return cuadro / FPS_INTRO;
}
