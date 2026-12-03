/** Fracción continua alcanzable antes del primer contacto, incluida la aproximación final al borde. */
export function clearFraction(length, step, clearAt) {
  const samples = Math.max(1, Math.ceil(length / step));
  let safe = 0;
  for (let i = 1; i <= samples; i++) {
    let end = i / samples;
    if (clearAt(end)) { safe = end; continue; }
    for (let j = 0; j < 7; j++) {
      const middle = (end + safe) / 2;
      if (clearAt(middle)) safe = middle;
      else end = middle;
    }
    return safe;
  }
  return 1;
}
