/** El abrigo se mide donde está la persona, aunque la cámara ya haya salido al aguacero. */
export function bajoCubierta(barrio, posicion, altura = 1.6) {
  if (!barrio || !posicion) return false;
  const { x, z, y = 0 } = posicion;
  const cabeza = Math.min(altura, 1.6);
  return barrio.coversRainAt?.(x, z, y, cabeza) ??
    (barrio.rainCover?.heightAt?.(x, z) > y + cabeza || !!barrio.isRoofedAt?.(x, z, y));
}

export function alResguardo(jugador, barrio = jugador?.game?.world?.active) {
  return !!jugador?.atWheel || bajoCubierta(barrio, jugador?.position, jugador?.movement?.espacioLibre);
}

/** La ropa tarda en secarse. El frío y la lluvia directa sí se cortan al entrar. */
export function mojarRopa(dt, jugador, clima, aCubierto) {
  const ropa = jugador.clothingMoisture;
  if (!ropa || !(dt > 0)) return;
  if (jugador.isSwimming) ropa.soak();
  else ropa.update(dt, clima?.isRaining && !aCubierto ? clima.rainIntensity ?? 1 : 0);
}

/** Un techo protege el paso salvo que ya haya agua a la altura de la suela. */
export function humedadAlPisar(jugador) {
  const juego = jugador.game, humedad = juego?.weather?.wetness ?? 0;
  if (!(humedad > 0)) return 0;
  const barrio = juego.world?.active, p = jugador.position;
  if (!bajoCubierta(barrio, p, jugador.movement?.espacioLibre)) return humedad;
  const agua = barrio.streetPuddles;
  return agua?.material?.visible && agua.surfaceAt?.(p.x, p.y, p.z) ? humedad : 0;
}
