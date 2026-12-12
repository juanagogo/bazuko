import { LlantasEnCharcos } from './LlantasEnCharcos.js';
import { SalpicadurasLlantas } from './SalpicadurasLlantas.js';
import { perfilSalpicadura } from './perfilSalpicadura.js';
import { pedestrianContact } from './pedestrianContact.js';

// El alcance al andén no depende del nivel de detalle ni de hacia dónde apunta la cámara.
const RADIO = 28;

function altura(chorro, t) {
  return chorro.y + .04 + (chorro.vertical - 4.905 * t) * t;
}

/** Las ruedas lanzan el agua desde el punto de contacto. La reacción espera a que llegue a la pierna. */
export class AguaLlantas {
  constructor(escena, velocidadMaxima) {
    this.visual = new SalpicadurasLlantas(escena);
    this.velocidadMaxima = velocidadMaxima;
    this.enVuelo = [];
    this.cercanos = new Int32Array(32);
    this.obstaculos = [];
    this.contacto = {};
    this.reset();
  }

  reset() {
    this.visual.reset();
    this.enVuelo.length = this.cuadro = this.obstaculos.length = 0;
    this.trafico = new WeakMap();
  }

  lanzar(carro, x, y, z, intensidad, pushX, pushZ, lado) {
    if (!this.visual.spray(x, y, z, intensidad, pushX, pushZ, lado)) return;
    const escala = 1 / Math.hypot(pushX, pushZ);
    this.enVuelo.push({
      ...perfilSalpicadura(intensidad), carro, x, y, z,
      nx: pushX * escala, nz: pushZ * escala, tiempo: 0
    });
  }

  _toca(c, p, dt, colisiones) {
    const dx = p.x - c.x, dz = p.z - c.z;
    const avance = dx * c.nx + dz * c.nz;
    if (Math.abs(p.y - c.y) > .23 || avance < .22 || avance > c.alcance ||
        Math.abs(dx * c.nz - dz * c.nx) > .26 + .23 * avance) return false;
    // El frente se barre entre cuadros. Los últimos hilos salen unos 98 ms más tarde.
    const t = avance / c.lateral;
    if (t > c.tiempo || t < c.tiempo - dt - .098 || altura(c, t) < p.y + .03) return false;
    const objetos = colisiones?.queryFallRoom?.(
      Math.min(c.x, p.x) - .01, Math.min(c.z, p.z) - .01,
      Math.max(c.x, p.x) + .01, Math.max(c.z, p.z) + .01, this.obstaculos);
    if (objetos) for (const entry of objetos) {
      if (entry.vehicle === c.carro || !pedestrianContact(c, dx, dz, .01, entry, this.contacto)) continue;
      const h = altura(c, t * this.contacto.time);
      if (h > entry.box.min.y && h < entry.box.max.y) return false;
    }
    return true;
  }

  _alcanza(c, juego, dt) {
    const { player, collisions } = juego;
    if (!juego.carjack?.car && player.reactToSplash && this._toca(c, player.position, dt, collisions)) {
      // El pantalón ya detuvo el frente del agua, incluso con las manos ocupadas.
      player.reactToSplash(c.x, c.z, Math.min(1, c.alcance / 3.4));
      return true;
    }
    const grid = juego.world.active?.minds?.grid;
    if (!grid) return false;
    const cantidad = grid.query(c.x, c.z, c.alcance + 1, this.cercanos);
    let elegido, cerca = Infinity;
    for (let i = 0; i < cantidad; i++) {
      const persona = grid.agents[this.cercanos[i]];
      if (!persona?.mind?.encounter || !persona.reactToSplash || persona.isDead || persona._disposed) continue;
      const p = persona.position;
      const distancia = (c.x - p.x) ** 2 + (c.z - p.z) ** 2;
      if (distancia < cerca && this._toca(c, p, dt, collisions)) {
        elegido = persona;
        cerca = distancia;
      }
    }
    if (!elegido) return false;
    // El primero que recibe el agua detiene el chorro. Solo la queja tiene tiempo de espera.
    elegido.reactToSplash(c.x, c.z, Math.min(1, c.alcance / 3.4));
    return true;
  }

  update(dt, juego) {
    if (!(dt > 0)) return;
    this.cuadro++;
    const agua = juego.world.active?.streetPuddles;
    if (agua && agua.material?.visible !== false && juego.weather?.wetness > 0) {
      const foco = juego.player.position;
      for (const v of juego.traffic?.vehicles ?? []) {
        if (v.car === juego.carjack?.car || Math.abs(v.speed) < 2 ||
            foco.distanceToSquared(v.car.position) > RADIO ** 2) continue;
        let rastreo = this.trafico.get(v);
        if (!rastreo) {
          rastreo = new LlantasEnCharcos(v, this.velocidadMaxima);
          this.trafico.set(v, rastreo);
        }
        rastreo.actualizarTrafico(juego, dt, this.cuadro);
      }
    }
    this.visual.update(dt, juego);
    let activos = 0;
    for (const c of this.enVuelo) {
      c.tiempo += dt;
      if (!this._alcanza(c, juego, dt) && c.tiempo < c.duracion + .098) this.enVuelo[activos++] = c;
    }
    this.enVuelo.length = activos;
  }

  dispose() {
    this.reset();
    this.visual.dispose();
  }
}
