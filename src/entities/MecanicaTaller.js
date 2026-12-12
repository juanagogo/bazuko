import { Group, MathUtils, Vector3 } from 'three';
import { createCharacter } from '../character/character.js';
import { createRealisticCharacter } from '../character/RealisticCharacter.js';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';
import { TECNICO_TALLER as PUESTO } from '../world/bogota/TallerEstacion.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { ropaTaller, vestirTaller } from './uniformeTaller.js';

const { clamp, smoothstep } = MathUtils;
const pulso = (t, a, b, c, d) => smoothstep(t, a, b) * (1 - smoothstep(t, c, d));
const seguir = (v, objetivo, dt, k) => v + (objetivo - v) * -Math.expm1(-dt * k);

/** Luz atiende desde el lado interior del mostrador. El carro y el juego
 * deciden si se puede reparar. Los gestos se limitan a acompañar el servicio. */
export class MecanicaTaller {
  constructor(scene, npcs) {
    this.scene = scene;
    this.npcs = npcs;
    this.root = withVisualRandom(() => new Group());
    this.root.name = 'Luz en el taller';
    this.root.position.set(PUESTO.x, PUESTO.y, PUESTO.z);
    this.root.rotation.y = PUESTO.yaw;
    this.root.visible = false;
    this.pose = {
      conversationEye: new Vector3(),
      movement: {
        reply: { hand: 0, wrist: 0, yaw: 0, pitch: 0, nod: 0 },
        taller: { guiar: 0, alto: 0, orden: 0, lado: 0, vaiven: 0 }
      }
    };
    this.t = this.acc = this.atencion = 0;
    this.saludo = this.listo = Infinity;
    this.retirar = [];
  }

  preparar() {
    return this.ready ??= this._cargar();
  }

  async _cargar() {
    if (this.disposed) return;
    const ropa = ropaTaller(this.npcs);
    if (ropa) {
      let cuerpo;
      try {
        // El nivel para la llegada al patio se puede mostrar mientras se
        // prepara el del primer plano. Ambos usan el catálogo del distrito.
        for (const lod of [true, false]) {
          cuerpo = await createRealisticCharacter(ropa.look, {
            andar: ropa.andar, lod, buildVisual: withVisualRandom
          });
          if (this.disposed) return cuerpo.dispose();
          this.retirar.push(withVisualRandom(() => vestirTaller(cuerpo)));
          if (lod) this.lod = cuerpo;
          else this.full = cuerpo;
          cuerpo = null;
        }
      } catch (error) {
        cuerpo?.dispose();
        console.warn('Se conserva la mecánica de menor detalle.', error);
      }
    }
    if (this.disposed) return;
    if (!this.lod) {
      this.lod = withVisualRandom(() => createCharacter({
        v: 2, nombre: 'Luz', piel: 2, pelo: 'cola', peloColor: 1, barba: 'ninguna',
        arriba: 'chaqueta', arribaColor: 8, abajo: 'jean', abajoColor: 10,
        cabeza: 'gorra', cabezaColor: 11, zapatos: 'botas', desgaste: 0
      }));
      this.lod.group.traverse(o => { if (o.isMesh) o.castShadow = false; });
      this.alternativa = true;
    }
  }

  confirmar() {
    if (!this.disposed) this.listo = 0;
  }

  update(dt, player, carjack, camera, active) {
    if (this.disposed || !active || !camera) return;
    const pos = this.root.position;
    const distancia2 = pos.distanceToSquared(camera.position);
    if (distancia2 > 34 ** 2 || camera.position.z > pos.z + .7) {
      if (!this.root.visible && this.listo === Infinity) return;
      this.root.removeFromParent();
      this.root.visible = this.cliente = false;
      this.listo = this.saludo = Infinity;
      this.acc = this.atencion = 0;
      const { reply, taller } = this.pose.movement;
      reply.hand = taller.guiar = taller.alto = taller.lado = taller.orden = 0;
      return;
    }
    if (!this.ready) this.preparar();
    if (!this.lod) return;
    const cerca = this.full && distancia2 < (this.body === this.full ? 12 : 9) ** 2;
    const cuerpo = cerca ? this.full : this.lod;
    this.acc += clamp(dt, 0, .15);
    if (cuerpo !== this.body) {
      const estado = this.body?.motionState?.();
      this.body?.group.removeFromParent();
      if (estado) cuerpo.applyMotion?.(estado);
      this.body = cuerpo;
      this.root.add(cuerpo.group);
    } else if (this.root.visible && this.acc < (cerca ? 0 : distancia2 < 21 ** 2 ? 1 / 24 : .1)) return;
    if (!this.root.parent) this.scene.add(this.root);
    this.root.visible = true;
    const car = carjack?.car;
    this._animar(this.acc, car?.position ?? player, car, carjack?.taller, prefiereMovimientoReducido());
    this.acc = 0;
  }

  _animar(dt, visita, car, taller, quieto) {
    const { pose, body, root } = this;
    const { reply, taller: brazos } = pose.movement;
    const dx = visita.x - PUESTO.x, dz = PUESTO.z - visita.z;
    const distancia = Math.hypot(dx, dz);
    const enFrente = dz > .5 && Math.abs(dx) < Math.min(14, dz * 1.3 + 1.8);
    const servicio = enFrente && distancia < 24 && !!car?.danos?.ultimo;
    const coche = enFrente && !!car && (servicio || distancia < 16);
    const cliente = coche || (!car && enFrente && distancia < (this.cliente ? 5 : 3.9));
    if (cliente && !this.cliente) this.saludo = 0;
    this.cliente = cliente;
    this.t += dt;
    this.saludo += dt;
    this.listo += dt;
    const listo = enFrente && this.listo < 1.55;
    const saludo = !servicio && !listo ? pulso(this.saludo, .05, .34, .7, 1.12) : 0;
    const despedida = listo ? pulso(this.listo, 0, .25, .81, 1.26) : 0;
    const espera = !!(servicio && taller?.enTaller);
    const orden = espera && taller?.tecla ? pulso(taller.avance, 0, .18, .73, 1) : 0;
    const ofrecer = !quieto && servicio && !espera;
    this.atencion = seguir(this.atencion, cliente || listo ? 1 : 0, dt, 6);
    brazos.guiar = seguir(brazos.guiar, ofrecer ? 1 : 0, dt, 8);
    brazos.alto = seguir(brazos.alto, !quieto && espera && !taller?.detenido ? 1 : 0, dt, 11);
    brazos.orden = seguir(brazos.orden, quieto ? 0 : orden, dt, 16);
    brazos.lado = seguir(brazos.lado, clamp((dx - 4) / 4, -1, 1), dt, 4);
    brazos.vaiven = Math.sin(this.t * 6.2);
    const responder = (quieto ? 0 : 1) * Math.max(saludo, despedida);
    reply.hand = seguir(reply.hand, responder, dt, 12);
    reply.wrist = Math.sin(this.t * 12.5);
    reply.nod = pose.conversationNod = quieto ? 0 :
      .11 * pulso(this.saludo, 0, .23, .28, .55) + .13 * pulso(this.listo, .12, .31, .36, .62);
    reply.smile = cliente && (this.saludo < 1.25 || listo);
    const mirar = this.atencion * (1 - brazos.orden * .86);
    const ojo = pose.conversationEye;
    // Conductor a un lado y a la altura de la ventanilla, caminante de pie.
    const yaw = car?.group.rotation.y ?? 0;
    const lado = coche ? (car.vehicle?.driverDoor?.side ?? -1) * .34 : 0;
    const x = visita.x + lado * Math.sin(yaw);
    const z = visita.z + lado * Math.cos(yaw);
    ojo.set(PUESTO.x - .32 + Math.sin(this.t * .55) * .23, 1.14, PUESTO.z - 1.13);
    ojo.x += (x - ojo.x) * mirar;
    ojo.y += (visita.y + (coche ? 1.22 : 1.55) - ojo.y) * mirar;
    ojo.z += (z - ojo.z) * mirar;
    reply.yaw = clamp(Math.atan2(-dx, dz), -.83, .83) * mirar;
    reply.pitch = .27 * (1 - mirar);
    pose.speaking = !quieto && (saludo > .35 || despedida > .54 || brazos.alto > .66);
    root.rotation.y = PUESTO.yaw + reply.yaw * .45;
    // El cuerpo sencillo elige al azar el intervalo entre parpadeos.
    if (this.alternativa) withVisualRandom(() => body.update(dt, pose));
    else body.update(dt, pose);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.root.removeFromParent();
    for (const fn of this.retirar) fn?.();
    this.retirar.length = 0;
    this.lod?.dispose();
    this.full?.dispose();
    this.root.clear();
    this.body = this.full = this.lod = this.npcs = null;
  }
}
