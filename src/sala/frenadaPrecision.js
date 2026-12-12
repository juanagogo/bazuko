import { limitesPatio } from './limitesPatio.js';
import { CARJACK } from '../systems/CarjackSystem.js';

// Una frenada por intento. Se mide el parachoques, no la posición de la cámara
// ni el centro del chasis (eso daría ventaja a los carros más largos).
export const PISTA = Object.freeze({
  salida: 26, control: -7, meta: -23, margen: 1.25, minima: 40 / 3.6,
  ancho: 14, fondo: -31, cierre: 38, espesor: .5
});

// La pista usa las mismas cajas y el mismo contacto por subpasos que la calle.
export function limitesPista() {
  const { ancho, fondo, cierre, espesor } = PISTA;
  return limitesPatio({ minX: -ancho / 2, maxX: ancho / 2, minZ: fondo, maxZ: cierre }, 1, espesor);
}

export class FrenadaPrecision {
  constructor() {
    this.marcas = new Map();
    this.reiniciar();
  }

  reiniciar(mojado = false) {
    this.mojado = mojado;
    this.resultado = null;
    this.paso = 'salida';
    this.velocidadControl = null;
    this.anterior = this.velocidadAnterior = null;
    this.distancia = this.masCerca = Infinity;
    this.quieto = 0;
  }

  get mejor() { return this.marcas.get(this.mojado); }

  terminar(motivo, error) {
    if (this.resultado) return;
    const acierto = motivo === 'acierto';
    const record = acierto && error < (this.mejor ?? Infinity);
    if (record) this.marcas.set(this.mojado, error);
    this.resultado = { motivo, error, record, distancia: this.distancia };
    this.paso = motivo;
  }

  medir(dt, manejo) {
    const { car, speed, velocidadLateral } = manejo;
    if (!car || this.resultado || !(dt > 0)) return;
    const rumbo = car.group.rotation.y, s = Math.sin(rumbo), c = Math.cos(rumbo);
    const frente = car.position.z - car.length * .5 * s;
    const avance = speed * s - velocidadLateral * c;
    const rapidez = Math.hypot(speed, velocidadLateral);
    this.distancia = frente - PISTA.meta;
    if (car.danos?.ultimo) return this.terminar('choque');
    if (this.velocidadControl === null && this.anterior !== null && frente <= PISTA.control && this.anterior > PISTA.control) {
      // Interpolar en el instante de cruzar, también si justo ahí se pulsó el freno.
      const k = (this.anterior - PISTA.control) / (this.anterior - frente);
      this.velocidadControl = this.velocidadAnterior + k * (avance - this.velocidadAnterior);
      if (this.velocidadControl + 1e-8 < PISTA.minima) return this.terminar('lento');
    }
    this.anterior = frente;
    this.velocidadAnterior = avance;
    if (this.velocidadControl === null) {
      this.paso = rapidez < .15 ? 'salida' : 'control';
      return;
    }
    this.masCerca = Math.min(this.masCerca, this.distancia);
    // Un rebote invierte la velocidad unos instantes antes de cerrarse el
    // impacto. La corrección en reversa se mide por el retroceso efectivo.
    if (this.distancia > this.masCerca + .24) return this.terminar('reversa');
    // La señal deja 220 ms de reacción. El tiempo de detenerse y la
    // distancia recorrida dependen solo de lo que haga el conductor.
    const a = CARJACK.handbrake * (this.mojado ? CARJACK.wetGrip : 1) + CARJACK.drag;
    const aviso = rapidez * (.22 + rapidez / (2 * a));
    const frenando = manejo.game?.input?.isDown?.('Space') || manejo.mandos?.freno;
    this.paso = rapidez < .15 ? 'parando' : frenando ? 'frenando' : this.distancia <= aviso ? 'frenar' : 'aproximar';
    this.quieto = rapidez < .15 ? this.quieto + dt : 0;
    if (this.quieto < .28) return;
    // Las dos puntas del parachoques deben caber dentro de la franja.
    const error = Math.abs(this.distancia) + Math.abs(c) * car.width * .5;
    const motivo = s < .9 ? 'torcido' : error <= PISTA.margen ? 'acierto'
      : this.distancia > 0 ? 'corto' : 'largo';
    this.terminar(motivo, error);
  }
}
