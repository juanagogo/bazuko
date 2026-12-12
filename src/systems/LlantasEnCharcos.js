import { Vector3 } from 'three';

// La cuneta más angosta mide 20 cm. También se detecta cuando un cuadro recorre más que su ancho.
const PASO_DE_MUESTREO = .10;

export class LlantasEnCharcos {
  constructor(sistema, velocidadMaxima) {
    this.sistema = sistema;
    this.velocidadMaxima = velocidadMaxima;
    this.contacto = new Vector3();
    this.ruedas = Array.from({ length: 4 }, () => ({ antes: new Vector3(), apoyada: false, charco: 0 }));
    this.ultimoContacto = new Map();
  }

  _posicion(i, c, s) {
    const { chasis, car, _ruedasApoyo } = this.sistema;
    if (chasis) {
      const ruedas = chasis.vehiculo;
      return ruedas.wheelIsInContact(i) && ruedas.wheelContactPoint(i, this.contacto);
    }
    const rueda = _ruedasApoyo[i];
    return this.contacto.set(car.position.x + rueda.x * c + rueda.z * s, rueda.cota ?? car.position.y,
      car.position.z - rueda.x * s + rueda.z * c);
  }

  actualizar(distancia) {
    const { car, game, speed, _ruedasApoyo: huella } = this.sistema;
    const charcos = game.world?.active?.streetPuddles;
    if (!charcos || !huella || !(game.weather?.wetness > 0) || charcos.material?.visible === false) {
      this.huella = null;
      return;
    }
    if (Math.abs(distancia) < .0001) return;
    const primero = this.huella !== huella || this.indice !== charcos;
    if (primero) {
      this.huella = huella;
      this.indice = charcos;
      this.ultimoContacto.clear();
      this.recorrido = 0;
      for (const rueda of this.ruedas) { rueda.apoyada = false; rueda.charco = 0; }
    }
    this.recorrido += Math.abs(distancia);
    const sentido = Math.sign(distancia), rapidez = Math.abs(speed);
    const intensidad = .12 + .50 * Math.min(1, rapidez / this.velocidadMaxima);
    const c = Math.cos(car.group.rotation.y), s = Math.sin(car.group.rotation.y);
    // Entre ambos ejes las cuatro llantas pueden quedar fuera de una cuneta en el mismo cruce.
    const despeje = Math.hypot(car.length, car.width);
    for (const [id, ultimo] of this.ultimoContacto) {
      if (this.recorrido - ultimo > despeje || (sentido !== this.sentido && !this.ruedas.some(r => r.charco === id))) {
        this.ultimoContacto.delete(id);
      }
    }
    this.sentido = sentido;

    for (let i = 0; i < this.ruedas.length; i++) {
      const rueda = this.ruedas[i], p = this._posicion(i, c, s);
      if (!p) { rueda.apoyada = false; rueda.charco = 0; continue; }
      const antes = rueda.antes;
      if (!rueda.apoyada) {
        antes.copy(p);
        if (primero) { antes.x -= c * distancia; antes.z += s * distancia; }
      }
      const dx = p.x - antes.x, dy = p.y - antes.y, dz = p.z - antes.z;
      const tramo = Math.hypot(dx, dz);
      // Una recolocación del coche muestrea solo el destino.
      const pasos = tramo > Math.abs(distancia) + car.length ? 1 : Math.max(1, Math.ceil(tramo / PASO_DE_MUESTREO));
      const costado = Math.sign(huella[i].z) * (1 + intensidad * 3);
      for (let j = 1; j <= pasos; j++) {
        const f = j / pasos, x = antes.x + dx * f, y = antes.y + dy * f, z = antes.z + dz * f;
        const id = charcos.surfaceAt(x, y, z), anterior = rueda.charco;
        rueda.charco = id;
        if (!id) continue;
        const yaSono = this.ultimoContacto.has(id);
        if (yaSono) this.ultimoContacto.set(id, this.recorrido);
        if (id === anterior || rapidez < .8) continue;
        charcos.step(x, y, z, id);
        game.waterEffects?.spray(x, y, z, intensidad, s * costado, c * costado);
        if (!yaSono) {
          game.audio?.playWaterSplash?.(intensidad);
          this.ultimoContacto.set(id, this.recorrido);
        }
      }
      antes.copy(p);
      rueda.apoyada = true;
    }
  }
}
