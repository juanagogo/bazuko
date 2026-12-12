// El relevo son dos figuras del mismo tipo que los pasajeros del articulado.
// Una pertenece al lote del interior y otra al del andén. Se intercambian al
// cruzar el umbral, sin insertar peatones en el carril ni quitar vecinos del barrio.
import { MathUtils, Vector3 } from 'three';
import { viajeroB12 } from './ViajeroB12.js';
import { withVisualRandom } from './VisualRandom.js';

const { smoothstep, lerp } = MathUtils;
const ADENTRO = .77, AFUERA = 2.22;
const CENTRO = .28, LADO = .405;
const moldes = new Map();

function molde(id) {
  if (moldes.has(id)) return moldes.get(id);
  const cuerpo = viajeroB12(id);
  moldes.set(id, cuerpo);
  return cuerpo;
}

// Los mismos índices y el mismo orden de vértices para todos los viajeros.
// Al subir o bajar cambian el apoyo, el rumbo y la ropa del ocupante de cada lote.
function agregar(lote, id, x, y, z, sentido) {
  const { kit } = molde(id), inicio = lote.vertexCount;
  for (let i = 0; i < kit.vertexCount; i++) {
    const j = i * 3;
    lote.vertex([x + sentido * kit.positions[j], y + kit.positions[j + 1], z + sentido * kit.positions[j + 2]],
      [sentido * kit.normals[j], kit.normals[j + 1], sentido * kit.normals[j + 2]],
      kit.colors.slice(j, j + 3), [.72, 1.22]);
  }
  for (const index of kit.indices) lote.indices.push(inicio + index);
  return inicio;
}

/** Última figura de la sección delantera. Su posición se expresa en el marco del bus. */
export function pasajeroDePuerta(interior, z, piso) {
  agregar(interior, 0, ADENTRO, piso, z + CENTRO, 1);
}

// En cuatro apoyos cambia de lado. Mientras una planta está en el suelo la otra
// adelanta primero medio paso, luego un paso completo y al final vuelve a juntarse.
function apoyo(p, pie) {
  const i = Math.min(3, Math.floor(p));
  if (i % 2 !== pie) return i / 3;
  return lerp(Math.max(0, i - 1), Math.min(3, i + 1), smoothstep(p - i, 0, 1)) / 3;
}

// Cuatro pasos entre la barra amarilla y el lado de la puerta. La mochila gira
// con el pecho, los brazos contrapesan las piernas y cada rodilla flexiona al alzar el pie.
function contacto() {
  const suelas = [new Vector3(), new Vector3()];
  return {
    position: new Vector3(), visible: false, suelas,
    character: {
      sampleSoleContacts(destino) {
        for (let i = 0; i < 2; i++) {
          const suela = destino[i];
          suela.center.copy(suelas[i]);
          suela.width = .132;
          suela.length = .214;
          suela.yaw = this.rumbo;
          suela.valid = true;
        }
      }
    }
  };
}

function posar(atributos, inicio, id, x, y, z, rumbo, pasos, mirada, cambiarRopa, apoyo) {
  const { kit, talla, piernas, brazos, cabeza } = molde(id);
  const { position, color } = atributos;
  if (cambiarRopa) color.array.set(kit.colors, inicio * 3);
  const s = Math.sin(rumbo), c = Math.cos(rumbo);
  const sh = Math.sin(mirada), ch = Math.cos(mirada);
  const { avance, desvio, primero } = apoyo;
  const baja = avance * avance * .69;
  const giro = -.4 * avance, sg = Math.sin(giro), cg = Math.cos(giro);
  const agarre = apoyo.agarre, flexion = 1.99 * agarre;
  const sinCodo = Math.sin(flexion), cosCodo = Math.cos(flexion);
  let brazo = 0, pie = 0, alza = 0, rodilla = 0, pasoLateral = 0;
  for (let i = 0; i < kit.vertexCount; i++) {
    const j = i * 3;
    let dx = kit.positions[j], dy = kit.positions[j + 1], dz = kit.positions[j + 2];
    if (i < piernas[0]) {
      dy -= baja;
      if (i >= cabeza) {
        const a = dx;
        dx = ch * dx + sh * dz;
        dz = ch * dz - sh * a;
      } else {
        const a = dx;
        dx = cg * dx + sg * dz;
        dz = cg * dz - sg * a;
      }
    } else {
      const lado = i < piernas[1] ? 0 : 1;
      if (i === piernas[lado]) {
        const fase = pasos % 2 - (lado === primero ? 0 : 1);
        const arco = fase > 0 && fase < 1 ? Math.sin(Math.PI * fase) : 0;
        alza = .079 * arco;
        pie = lado ? -avance : avance;
        pasoLateral = lado ? -desvio : desvio;
        brazo = -.78 * pie;
        rodilla = pie * .5 + .16 * arco;
        if (apoyo.visible) {
          const px = (lado ? .091 : -.091) + pasoLateral, pz = pie + .051;
          const co = Math.cos(apoyo.character.rumbo), si = Math.sin(apoyo.character.rumbo);
          apoyo.suelas[lado].set(px * co + pz * si, alza + .001, pz * co - px * si).add(apoyo.position);
        }
      }
      if (i < brazos[lado]) {
        // Las tres secciones del pantalón corresponden a cadera, rodilla y tobillo.
        if (dy > .7) dy -= baja;
        else if (dy > .25) { dx += pasoLateral * .5; dz += rodilla; dy += (alza - baja) * .5; }
        else { dx += pasoLateral; dz += pie; dy += alza; }
      } else {
        const parte = Math.max(0, 1.394 * talla - dy) * 1.58;
        const codo = Math.max(0, parte - .48);
        // Quien espera descansa una mano en la cargadera. La suelta al girar.
        if (lado === id % 2 && dy < 1.11 * talla) {
          const alto = dy - 1.115 * talla, fondo = dz + .024;
          const mano = smoothstep(dy / talla, .73, .91);
          dy = (1.115 - .039 * agarre) * talla + alto * cosCodo + fondo * sinCodo;
          dz = -.024 + fondo * cosCodo - alto * sinCodo - (.101 - .084 * mano) * agarre;
          dx += (lado ? -1 : 1) * .094 * agarre;
        }
        dz += brazo * (.2 + .78 * parte) + codo * (brazo + .044);
        dy += brazo * brazo * parte + codo * .34 * brazo - baja;
      }
    }
    position.setXYZ(inicio + i, x + dx * c + dz * s, y + dy, z + dz * c - dx * s);
  }
}

// Ambos costados comparten el lote del andén. Su rango de subida también es
// compartido para no acumular regiones si la cámara deja fuera la estación.
function actualizar(atributo, inicio, cantidad) {
  atributo.clearUpdateRanges();
  atributo.addUpdateRange(inicio * 3, cantidad * 3);
  atributo.needsUpdate = true;
}

class RelevoB12 {
  constructor(terminal, zPuerta, sentido, lote) {
    this.sentido = sentido;
    this.carril = sentido > 0 ? terminal.southLane : terminal.northLane;
    this.piso = terminal.platformY;
    this.zPuerta = zPuerta;
    this.z = terminal.z + sentido * zPuerta;
    this.primero = sentido > 0 ? 0 : 3;
    this.subiendo = this.primero + 1;
    this.bajando = this.primero;
    this.lado = 1;
    this.contactos = [contacto(), contacto()];
    this.inicio = agregar(lote, this.subiendo, this.carril + sentido * AFUERA, this.piso, this.z - sentido * LADO, sentido);
    this.tiempo = this.reloj = 0;
    this.enParada = false;
    this.traspaso = false;
  }

  vincular(rig) {
    // El resto del articulado conserva las geometrías compartidas. Solo la sección
    // con el viajero necesita su propia posición y color, una vez por servicio.
    const malla = rig.flips[0].getObjectByName('interior 0');
    this.interior = malla.geometry = withVisualRandom(() => malla.geometry.clone());
    this.inicioBus = this.interior.attributes.position.count - molde(0).kit.vertexCount;
    this.centro = rig.centerZ;
    this._dibujar(0, true);
  }

  siguienteBus() {
    // El siguiente pasajero solo aparece en el extremo del recorrido, con el bus oculto.
    if (!this.interior) return;
    this.bajando = this.primero + (this.bajando + 1) % 3;
    if (this.bajando === this.subiendo) this.bajando = this.primero + (this.bajando + 1) % 3;
    this._dibujar(0, true);
  }

  update(bus, dt, jugador) {
    if (!this.interior) return;
    this.tiempo += dt;
    const restante = bus.dwellRemaining;
    if (restante > 0 && !this.enParada) {
      this.enParada = true;
      // Si el jugador ocupa la puerta, esperan el siguiente viaje sin empujarlo.
      this.ocupada = jugador && Math.abs(jugador.x - (this.carril + this.sentido * AFUERA)) < .88 &&
        Math.abs(jugador.z - this.z) < 1.56 && Math.abs(jugador.y - this.piso) < 1.9;
    }
    if (this.enParada && !this.ocupada) {
      this._dibujar(4 - restante, false);
      if (restante <= 0) {
        const sale = this.bajando;
        this.bajando = this.subiendo;
        this.subiendo = sale;
        this.lado *= -1;
        this.traspaso = false;
      }
    } else if (jugador && Math.abs(jugador.z - this.z) < 14 && Math.abs(jugador.x - this.carril) < 12 &&
      this.tiempo >= this.reloj) {
      this.reloj = this.tiempo + .1;
      this._dibujar(0, false);
    }
    if (restante <= 0) this.enParada = false;
  }

  _dibujar(t, ropa) {
    const cruce = t >= 2;
    const cambia = ropa || cruce !== this.traspaso;
    this.traspaso = cruce;
    this._figura(this.bajando, true, !cruce, t, cambia);
    this._figura(this.subiendo, false, cruce, t, cambia);
    const n = molde(0).kit.vertexCount, base = this.inicioAnden;
    actualizar(this.anden.position, base, n * 2);
    actualizar(this.interior.attributes.position, this.inicioBus, n);
    if (cambia) {
      actualizar(this.anden.color, base, n * 2);
      actualizar(this.interior.attributes.color, this.inicioBus, n);
    }
  }

  _figura(id, sale, enBus, t, ropa) {
    // La primera persona da el paso antes. Los dos pasan por mitades distintas
    // del mismo vano únicamente mientras las dos hojas están del todo abiertas.
    const sentido = sale ? 1 : -1;
    const inicio = sale ? 1.05 : 1.32;
    const pasos = MathUtils.clamp((t - inicio) * 4 / 1.71, 0, 4);
    const sombra = this.contactos[sale ? 0 : 1];
    // Da el paso lateral con el pie más cercano al costado. El otro se queda
    // plantado en su lugar, también cuando gira para dejar libre la puerta.
    const primero = sombra.primero = sentido * this.lado > 0 ? 0 : 1;
    const origen = sale ? ADENTRO : AFUERA, destino = sale ? AFUERA : ADENTRO;
    const ix = lerp(origen, destino, apoyo(pasos, primero)), dx = lerp(origen, destino, apoyo(pasos, 1 - primero));
    const iz = lerp(CENTRO, LADO, smoothstep(ix, 1.82, AFUERA)), dz = lerp(CENTRO, LADO, smoothstep(dx, 1.82, AFUERA));
    sombra.avance = sentido * (ix - dx) * .5;
    sombra.desvio = -this.lado * (iz - dz) * .5;
    const x = (ix + dx) * .5, z = sentido * this.lado * (iz + dz) * .5;
    const giro = smoothstep(t, .24, inicio) - smoothstep(t, inicio + 1.71, 3.95);
    sombra.agarre = (1 - giro) * (id % 3 === 1 ? .13 : .99);
    const rumbo = sentido * Math.PI / 2 * giro;
    const mirada = (1 - giro) * (.37 * Math.sin(this.tiempo * .81 + id * 1.3) + (enBus ? .28 : -.28));
    const d = this.sentido;
    sombra.visible = x >= 1.5; // El piso del articulado viaja con él y no recibe sombras de la calle.
    sombra.position.set(this.carril + x * d, this.piso, this.z + (z - this.centro) * d);
    sombra.character.rumbo = rumbo + (d > 0 ? 0 : Math.PI);
    if (enBus) {
      posar(this.interior.attributes, this.inicioBus, id, x, .9, this.zPuerta + z, rumbo, pasos, mirada, ropa, sombra);
    } else {
      posar(this.anden, this.inicio, id, sombra.position.x, this.piso, sombra.position.z,
        sombra.character.rumbo, pasos, mirada, ropa, sombra);
    }
  }

  dispose() { this.interior?.dispose(); }
}

/** Un lugar por costado en el lote ya existente de luz ambiente del Portal. */
export function prepararRelevos(terminal, zPuerta, lote) {
  const inicio = lote.vertexCount;
  const norte = new RelevoB12(terminal, zPuerta, -1, lote);
  const sur = new RelevoB12(terminal, zPuerta, 1, lote);
  norte.inicioAnden = sur.inicioAnden = inicio;
  return { norte, sur };
}
