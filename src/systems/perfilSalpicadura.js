// LlantasEnCharcos pasa de .27 a .62 entre 4,5 y 15 m/s. La rueda levanta
// el agua a 4 cm de la calzada. Se toma el alcance al bajar a 20 cm, unos
// 8 cm sobre el andén, para que el chorro aún pueda alcanzar a un peatón.
export function perfilSalpicadura(intensidad) {
  const n = Math.max(0, Math.min(1, (intensidad - .27) / .35));
  const fuerza = n * (2 - n);
  const lateral = 1.95 + 2.8 * fuerza, vertical = 2.1 + 1.65 * fuerza;
  const duracion = (vertical + Math.sqrt(vertical * vertical - 2 * 9.81 * (.20 - .04))) / 9.81;
  return { lateral, vertical, alcance: lateral * duracion, duracion };
}
