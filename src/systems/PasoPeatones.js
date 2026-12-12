// Último recurso cuando el peatón no alcanzó a correrse. Los dos motores
// recortan el mismo tramo al primer contacto, sin mandar personas a la física
// de los muros, doblar la chapa ni disparar un combate.
import { AVOID } from '../entities/npc/steering.js';
import { atBodyHeight } from '../entities/npc/bodyContact.js';
import { circleBoxContact } from './pedestrianContact.js';

export class PasoPeatones {
  constructor() {
    this.cerca = [];
    this.roce = {};
    this.reset();
  }

  reset() {
    this.cerca.length = 0;
    this.ultimo = null;
    this.enfriar = this.frenando = 0;
  }

  preparar(sistema, dt) {
    this.sistema = sistema;
    this.cerca.length = 0;
    this.frenando = Math.max(0, this.frenando - dt);
    this.enfriar = Math.max(0, this.enfriar - dt);
    if (!this.enfriar) this.ultimo = null;
    const { car, game } = sistema;
    const gente = game.world?.active?.npcs;
    if (!gente?.length) return;
    // El paso acumulado máximo es 0,1 s. El alcance extra cubre el viaje y el radio del cuerpo.
    const r = Math.hypot(car.length, car.width) / 2 + 2.6, p = car.position;
    for (let i = 0; i < gente.length; i++) {
      const n = gente[i], q = n?.position;
      if (!q || Math.abs(p.x - q.x) > r || Math.abs(p.z - q.z) > r ||
          !n.person || n._disposed || n.koState || n.isDead || !atBodyHeight(n, p.y + .3, 1.2)) continue;
      this.cerca.push(n);
    }
  }

  // En los ejes del carro, el cuerpo redondo pasa de un punto a otro incluso
  // si el carro solo giró. La prueba distingue la esquina del hueco a su lado.
  limite(x, z, c, s, x1, z1, c1, s1, dt) {
    if (!this.cerca.length) return 1;
    const { car, game } = this.sistema, r = this.roce;
    let k = 1, primero, velocidad = 0, nx = 0, nz = 0;
    for (const n of this.cerca) {
      const p = n.position, dx = p.x - x, dz = p.z - z;
      const u = c * dx - s * dz, v = s * dx + c * dz;
      const du = c1 * (p.x - x1) - s1 * (p.z - z1) - u;
      const dv = s1 * (p.x - x1) + c1 * (p.z - z1) - v;
      if (!circleBoxContact(u, v, du, dv, car.length / 2, car.width / 2, AVOID.body, r) || r.time >= k) continue;
      const entrada = -du * r.nx - dv * r.nz;
      if (entrada <= 1e-8) continue; // Rozar tangencialmente y dar reversa siempre quedan libres.
      primero = n; k = r.time; velocidad = entrada / dt;
      nx = c * r.nx + s * r.nz; nz = -s * r.nx + c * r.nz;
    }
    if (!primero) return 1;
    if (primero !== this.ultimo) {
      this.ultimo = primero;
      this.enfriar = .9;
      const { mind, position: p } = primero;
      if (mind) {
        // Para salir por un costado hace falta librar el largo del carro.
        const f = Math.abs(c * nx - s * nz), l = Math.abs(s * nx + c * nz);
        mind.despejar = { car, x, y: car.position.y, z, hx: nx, hz: nz, speed: 2,
          halfLength: (car.length * f + car.width * l) / 2,
          halfWidth: (car.width * f + car.length * l) / 2, hasta: mind.system.time + .85 };
        mind.startledUntil = mind.system.time + .52;
        mind.leaveTalk();
        mind.aware.lookAt(x, z, .85);
      }
      if (velocidad > 1.4) {
        this.frenando = .28;
        primero.hitLean?.kick({ x: nx, z: nz }, primero.root.rotation.y, Math.min(.9, velocidad * .09));
        car.settle?.(.55);
        game.audio?.playThud?.();
        game.world.active.minds?.emit('choque', p.x, p.z, 12, Math.min(.85, velocidad / 15), null, p.y);
      }
    }
    return Math.max(0, k - .001);
  }
}
