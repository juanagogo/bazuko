import { smoothstep } from '../../character/jumpMotion.js';

// La consulta del cambuche ya cuenta el radio de la cabeza. Al agacharse,
// el cuello queda por delante de la pelvis, sobre todo en el modelo liviano.
const ERGUIDO = 2.05;
const PASO_CORTO = 1.24;
const MARGEN_SALTO = .27;

function medir(techo, x, y, z, fx, fz, largo) {
  let alto = techo.espacioLibre(x, y, z);
  for (let i = 1; i <= 2; i++) {
    const d = largo * .5 * i;
    alto = Math.min(alto, techo.espacioLibre(x + d * fx, y, z + d * fz));
  }
  return alto;
}

/** El jugador se encoge antes de pasar bajo el alero. Se usa la altura real
 * en el punto de apoyo para las colisiones y una previsión solo para la pose. */
export class EntradaCambuche {
  constructor() { this.reset(); }

  reset() {
    this.techo = null;
    this.espacio = this.aqui = this.previsto = Infinity;
  }

  preparar(jugador) {
    const c = jugador.game?.cambuche, p = jugador.position;
    if (!c?.built?.techo || !c.espacioLibre || Math.abs(c.position.x - p.x) > 5 || Math.abs(c.position.z - p.z) > 5 ||
        jugador.atWheel || jugador.isSwimming) {
      if (this.techo) this.reset();
      return false;
    }
    this.techo = c;
    this.largo = jugador.modelKind === 'realista' ? .4 : .67;
    this.aqui = c.espacioLibre(p.x, p.y, p.z);
    this.previsto = Infinity;
    const yaw = jugador.root.rotation.y;
    return medir(c, p.x, p.y, p.z, Math.sin(yaw), Math.cos(yaw), MARGEN_SALTO) < Infinity;
  }

  velocidad(jugador, dir, pedida) {
    const techo = this.techo;
    if (!techo || !jugador.isGrounded || jugador.ridingBike || jugador.hasCart) return pedida;
    const { x, y, z } = jugador.position;
    const intensidad = Math.hypot(dir.x, dir.z);
    if (intensidad < 1e-5) return pedida;
    const fx = dir.x / intensidad, fz = dir.z / intensidad;
    // A 6 m/s hay que perder velocidad antes de agachar la cabeza. El paso
    // vuelve a alargarse en cuanto se puede enderezar al otro lado.
    let limite = this.aqui < ERGUIDO ? PASO_CORTO : pedida;
    for (let i = 1; i <= 10; i++) {
      const d = .2 * i;
      const alto = techo.espacioLibre(x + fx * d, y, z + fz * d);
      if (alto >= ERGUIDO) continue;
      const espacio = d - this.largo;
      const prevision = alto + (ERGUIDO - alto) * smoothstep(.12, 1.12, espacio);
      this.previsto = Math.min(this.previsto, prevision);
      limite = Math.min(limite, PASO_CORTO + 4.8 * smoothstep(.18, 1.35, espacio));
    }
    return Math.min(pedida, limite);
  }

  /** Saltar desde fuera no debe meter la cara por el canto. Deja avanzar
   * hasta el último apoyo despejado sin quitarle altura al arco del salto.
   * Tampoco caben la bicicleta o la carreta debajo de la lona. */
  limitarPaso(jugador, desde) {
    const c = this.techo;
    if (!c || (jugador.isGrounded && !jugador.ridingBike && !jugador.hasCart)) return;
    const p = jugador.position, dx = p.x - desde.x, dz = p.z - desde.z;
    const largo = Math.hypot(dx, dz);
    if (largo < 1e-7 || this.aqui < Infinity) return;
    const fx = dx / largo, fz = dz / largo;
    const cabe = t => medir(c, desde.x + dx * t, desde.y, desde.z + dz * t, fx, fz, MARGEN_SALTO) === Infinity;
    if (cabe(1)) return;
    let libre = 0, ocupado = 1;
    for (let i = 0; i < 8; i++) {
      const t = (libre + ocupado) / 2;
      if (cabe(t)) libre = t;
      else ocupado = t;
    }
    p.x = desde.x + dx * libre;
    p.z = desde.z + dz * libre;
  }

  postura(jugador, dt) {
    const c = this.techo;
    if (!c || !jugador.isGrounded || jugador.ridingBike || jugador.hasCart) {
      this.espacio = Infinity;
      return this.espacio;
    }
    const { x, y, z } = jugador.position, yaw = jugador.root.rotation.y;
    const actual = medir(c, x, y, z, Math.sin(yaw), Math.cos(yaw), this.largo);
    const meta = Math.min(ERGUIDO, actual, this.previsto);
    const anterior = Math.min(ERGUIDO, this.espacio);
    const siguiente = meta < anterior ? Math.max(meta, anterior - 3.45 * dt) : Math.min(meta, anterior + 2.4 * dt);
    // Si la partida aparece ya bajo la lona, nunca se ve la cabeza por encima.
    const libre = Math.min(actual, siguiente);
    this.espacio = libre >= ERGUIDO ? Infinity : libre;
    return this.espacio;
  }
}
