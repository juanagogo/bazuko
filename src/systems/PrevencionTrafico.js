// Se observan desplazamientos, no la orientación del modelo: alguien puede
// mirar al bus mientras sigue caminando y un carro puede venir de reversa.
function observar(muestra, p, dt, maxima) {
  const dx = p.x - muestra.x, dz = p.z - muestra.z;
  if (dt > 0 && dx * dx + dz * dz <= (maxima * dt) ** 2) {
    muestra.vx = dx / dt;
    muestra.vz = dz / dt;
  } else {
    // Primera observación, viaje o reaparición: no barrer la ciudad entera.
    muestra.vx = muestra.vz = 0;
  }
  muestra.x = p.x;
  muestra.z = p.z;
}

export class PrevencionTrafico {
  constructor() {
    this.movimientos = new WeakMap();
    this.jugador = {};
    this.cuadro = 0;
  }

  actualizar(dt, jugador, peatones, estacionados) {
    this.cuadro++;
    this.conductor = null;
    for (const otro of estacionados ?? []) {
      if (!otro.car.driven) continue;
      this.conductor = otro;
      observar(otro, otro.car.position, otro.cuadro === this.cuadro - 1 ? dt : 0, 22);
      otro.cuadro = this.cuadro;
      break;
    }
    const p = this.conductor?.car.position;
    const aPie = jugador && !(p && (p.x - jugador.x) ** 2 + (p.z - jugador.z) ** 2 < .25 &&
      Math.abs(p.y - jugador.y) < 1.5);
    if (aPie) {
      observar(this.jugador, jugador, this.jugador.cuadro === this.cuadro - 1 ? dt : 0, 10);
      this.jugador.cuadro = this.cuadro;
    }
    for (const peaton of peatones) {
      let m = this.movimientos.get(peaton);
      if (!m) this.movimientos.set(peaton, m = {});
      observar(m, peaton.position, m.cuadro === this.cuadro - 1 ? dt : 0, 8);
      m.cuadro = this.cuadro;
    }
    return aPie ? jugador : null;
  }
}

/** Distancia al punto donde se encontrarían la carrocería y alguien que
 * aún no está en el carril. Es una indicación para frenar, nunca una pared. */
export function crucePrevisto(vehiculo, dx, dz, hx, hz, movimiento, carro) {
  if (!movimiento || vehiculo.speed < 1 || !(movimiento.vx || movimiento.vz)) return Infinity;
  const lado = dz * hx - dx * hz;
  const transversal = movimiento.vz * hx - movimiento.vx * hz;
  if (Math.abs(transversal) < .35 || lado * transversal >= 0) return Infinity;
  let ancho = vehiculo.car.width / 2 + (carro ? .15 : .55);
  let frente = vehiculo.car.length / 2 + .8;
  if (carro) {
    // Un carro que se incorpora de costado ocupa el carril desde que entra
    // el capó hasta que sale el baúl, aunque el conductor ya lo haya dejado.
    const ux = Math.cos(carro.group.rotation.y), uz = -Math.sin(carro.group.rotation.y);
    const a = Math.abs(hx * ux + hz * uz), b = Math.abs(hx * uz - hz * ux);
    ancho += (b * carro.length + a * carro.width) / 2;
    frente += (a * carro.length + b * carro.width) / 2;
  }
  const entra = (Math.abs(lado) - ancho) / Math.abs(transversal);
  if (entra <= 0 || entra > 3.8) return Infinity;
  const longitudinal = movimiento.vx * hx + movimiento.vz * hz;
  const relativa = vehiculo.speed - longitudinal;
  const distancia = dx * hx + dz * hz - frente;
  if (distancia <= 0 || relativa <= .1) return Infinity;
  // Si pasaría antes de que llegue el capó o después del baúl, sigue su camino.
  const sale = entra + 2 * ancho / Math.abs(transversal);
  if (distancia / relativa > sale + .5 || (distancia + 2 * frente) / relativa < entra - .25) return Infinity;
  return Math.max(0, distancia + Math.min(0, longitudinal) * entra);
}

// Proyectar únicamente la velocidad del vehículo que sigue nuestro carril.
// Si está atravesado, cada metro al que avance seguirá ocupando el cruce.
function marchaDelante(vehiculo) {
  const otro = vehiculo.delante;
  if (!otro || otro.impactStop || otro.hold) return 0;
  const yaw = vehiculo.car.group.rotation.y;
  if (otro.car.driven) {
    if (Math.abs(Math.cos(otro.car.group.rotation.y - yaw)) < .9) return 0;
    return Math.max(0, (otro.vx ?? 0) * Math.cos(yaw) - (otro.vz ?? 0) * Math.sin(yaw));
  }
  if (!otro.speed) return 0;
  const cos = Math.cos(otro.car.group.rotation.y - yaw);
  return cos > .9 ? otro.speed * cos : 0;
}

/** Velocidad para llegar a la cola o al borde del cruce sin agotar el espacio.
 * La distancia incluye el tiempo de soltar el acelerador y aplicar el freno.
 * Si el de adelante sigue andando, cuenta lo que aún recorrerá al frenar. */
export function velocidadPreventiva(vehiculo, freno, margen) {
  const hueco = Math.min(vehiculo.hardClearance, vehiculo.crucePrevisto);
  vehiculo.frenazo = 0;
  if (!Number.isFinite(hueco)) return Infinity;
  const marcha = hueco < vehiculo.hardClearance ? 0 : marchaDelante(vehiculo);
  const libre = Math.max(0, hueco - Math.max(0, margen - vehiculo.speed) - .5);
  const reserva = freno * (.65 + (vehiculo.reactionTime ?? .35));
  const objetivo = Math.sqrt(reserva ** 2 + marcha ** 2 + 2 * freno * libre) - reserva;
  // Si alguien se mete a última hora, avisar al de atrás y usar la reserva
  // de frenada. El límite geométrico queda para contactos inevitables.
  const necesaria = (vehiculo.speed ** 2 - marcha ** 2) / (2 * Math.max(.5, hueco));
  if (vehiculo.speed > 2 && necesaria > freno * 1.08) {
    vehiculo.frenazo = Math.min(7.5, necesaria * 1.22);
    if (necesaria > 4 && vehiculo.speed > 4) vehiculo.avisoFrenada = 1.8;
  }
  // Ante una fila inmóvil deja el mismo espacio que necesita para volver
  // a arrancar. Así no se acerca a tirones durante el último metro.
  if (vehiculo.delante && marcha === 0 && vehiculo.hardClearance <= 1) return 0;
  return objetivo;
}
