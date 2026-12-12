import { TILE_SIZE } from '../utils/constants.js';
import { viaductSurface } from '../world/bogota/ColpatriaViaduct.js';

const saturar = n => Math.min(1, Math.max(0, n));

function terreno(barrio, x, z) {
  return barrio?.tileTypeAt && (z < 0 || !barrio.getGroundTypeAt)
    ? barrio.tileTypeAt(Math.round(x / TILE_SIZE), Math.round(z / TILE_SIZE))
    : barrio?.getGroundTypeAt?.(x, z);
}

/** Un juego de cuatro contactos por sesión, en orden delantero izq./der. y trasero izq./der.
 * Ambos motores leen la misma resistencia (m/s²) y fracción del agarre en seco. */
export class RodaduraCarro {
  constructor(config) {
    this.config = config;
    this.ruedas = Array.from({ length: 4 }, () => ({ agarre: 1, resistencia: 0 }));
    this.bloqueo = 0;
  }

  actualizar(sistema, velocidad, contactos) {
    const { game, car, _ruedasApoyo } = sistema;
    const { position } = car;
    const c = Math.cos(car.group.rotation.y), s = Math.sin(car.group.rotation.y);
    const barrio = game.world?.active, humedad = saturar(game.weather?.wetness ?? 0);
    const rapidez = Math.abs(velocidad);
    const presion = saturar(rapidez / this.config.maxSpeed) ** 2;
    // Solo las deformaciones profundas afectan la marcha. Leerlas del propio
    // carro conserva la avería al volver a subir y la suelta al reparar.
    const danos = car.danos;
    const frente = saturar(((danos?.frente ?? 0) - .20) / .24);
    const cola = saturar(((danos?.atras ?? 0) - .20) / .24);
    const izquierda = saturar(((danos?.izquierda ?? 0) - .10) / .13);
    const derecha = saturar(((danos?.derecha ?? 0) - .10) / .13);
    this.potencia = 1 - .42 * frente;

    for (let i = 0; i < 4; i++) {
      const rueda = this.ruedas[i], eje = _ruedasApoyo[i], punto = contactos?.[i];
      const x = punto?.x ?? position.x + eje.x * c + eje.z * s;
      const z = punto?.z ?? position.z - eje.x * s + eje.z * c;
      let tipo = terreno(barrio, x, z);
      // La cota del contacto distingue el tablero del césped de abajo.
      // En asfalto seco se ahorran las cuatro consultas de altura por paso.
      const blando = tipo === 'grass' || tipo === 'dirt';
      const y = punto?.y ?? (blando || humedad > 0 ? sistema._ground(x, z, position.y) ?? position.y : position.y);
      if (blando) {
        const tablero = viaductSurface(x, z);
        if (tablero !== null && Math.abs(tablero - y) < .002) tipo = 'road';
      }
      const charco = humedad > 0 && barrio?.streetPuddles?.surfaceAt(x, y, z);
      const mojado = !charco && humedad > 0 && barrio?.rainCover?.heightAt(x, z) > y + .4 ? 0 : humedad;
      let agarre = 1 - (1 - this.config.wetGrip) * mojado;
      let resistencia = 0;
      if (tipo === 'grass') {
        agarre *= .68 - .10 * mojado;
        resistencia = .65 + 2.4 * presion;
      } else if (tipo === 'dirt') {
        agarre *= .81 - .06 * mojado;
        resistencia = .4 + 1.35 * presion;
      }
      if (charco) {
        agarre *= 1 - .26 * presion;
        resistencia += 1.8 * presion;
      }
      const costado = eje.z < 0 ? izquierda : derecha;
      rueda.agarre = agarre * (1 - .18 * costado) * (i < 2 ? 1 : 1 - .22 * cola);
      rueda.resistencia = resistencia * saturar(rapidez / .5) + costado * saturar(rapidez / 4) + 1.6 * frente * presion;
    }
    return this;
  }

  // La tracción disponible limita la salida en un piso suelto.
  empuje(rueda, motor) {
    const base = this.config.acceleration * (motor < 0 ? .7 : 1) * this.potencia;
    return base * motor * Math.min(1, rueda.agarre / .80);
  }

  // Al frenar la carga pasa al eje delantero, y al dar reversa al trasero.
  // Acotar la transferencia mantiene las cuatro ruedas útiles en una frenada de emergencia.
  cargaDelantera(velocidad, batalla, freno) {
    const transferencia = Math.min(.20, .46 * freno / (9.81 * batalla));
    return .5 + transferencia * Math.sign(velocidad) * saturar(Math.abs(velocidad) / 2);
  }

  /** Paso del modelo bicicleta. Rapier resuelve los pares de las ruedas por su cuenta. */
  avanzar(sistema, dt, volante, direccion, mano) {
    const { motor, freno, batalla } = sistema.mandos;
    const { braking, handbrake, drag, maxSpeed, reverseSpeed } = this.config;
    const { speed } = sistema;
    this.actualizar(sistema, speed);
    const [di, dd, ti, td] = this.ruedas;
    const adelante = (di.agarre + dd.agarre) / 2, atras = (ti.agarre + td.agarre) / 2;
    const curvatura = Math.tan(volante) / batalla;
    const demanda = saturar(Math.abs(curvatura) * speed ** 2 / 10);
    // El bloqueo trasero se desarrolla al sostener el freno en pleno giro.
    // Un toque para corregir el carril, una maniobra de parqueo o contravolante lo deshacen.
    const cruzado = mano && direccion * volante > 0 && Math.abs(speed) > 3;
    this.bloqueo = saturar(this.bloqueo + dt * (cruzado ? 6 : -9));
    const bloqueo = this.bloqueo * saturar((Math.abs(speed) - 2) / 4);
    // Frenar y guiar comparten el agarre. La rueda que se bloquea pierde guía
    // lateral y el carro recorre más metros que en la misma frenada recta.
    const pedal = freno * braking;
    const esfuerzo = (mano ? handbrake : pedal) * (1 - .30 * demanda * bloqueo);
    const carga = mano ? .24 : this.cargaDelantera(speed, batalla, pedal);
    let empuje = 0, resistencia = 0, diferencia = 0;
    for (let i = 0; i < 4; i++) {
      const rueda = this.ruedas[i];
      const gas = this.empuje(rueda, motor);
      const parar = rueda.resistencia + esfuerzo * rueda.agarre * (i < 2 ? carga : 1 - carga) * 2;
      empuje += gas;
      resistencia += parar;
      diferencia += (gas - Math.sign(speed) * parar) * (i % 2 ? 1 : -1);
    }
    let v = speed + empuje * .25 * dt;
    const frenado = resistencia * .25 + (motor || freno ? 0 : drag);
    v -= Math.sign(v) * Math.min(Math.abs(v), frenado * dt);
    v = Math.max(-reverseSpeed, Math.min(maxSpeed, v));

    const recuperar = Math.exp(-5 * atras * dt);
    const amortiguar = (1 - recuperar) / (5 * atras);
    const giroImpacto = sistema.giroChoque * amortiguar;
    sistema.giroChoque *= recuperar;
    let lateral = sistema.velocidadLateral * Math.exp(-5 * atras * (1 - .84 * bloqueo) * dt);
    // La diferencia de frenado entre costados desvía el morro hacia el que agarra.
    const desvio = diferencia * .018 * saturar(Math.abs(v) / 4) * dt;
    const giro = v * dt * curvatura * adelante;
    const sobreviraje = giro * bloqueo * (1.25 + (1 - atras));
    const deriva = sobreviraje + giro * demanda * (1 - atras) * .75;
    if (deriva) {
      // El chasis rota antes que la trayectoria. Expresar la misma velocidad
      // en sus ejes nuevos evita ganar energía al sacar la cola.
      const cos = Math.cos(deriva), sin = Math.sin(deriva);
      const avance = v * cos - lateral * sin;
      lateral = v * sin + lateral * cos;
      v = avance;
    }
    sistema.speed = Math.max(-reverseSpeed, Math.min(maxSpeed, v));
    sistema.velocidadLateral = Math.abs(lateral) < .0001 ? 0 : lateral;
    if (Math.abs(sistema.giroChoque) < .0001) sistema.giroChoque = 0;
    return giro + sobreviraje + desvio + giroImpacto;
  }
}
