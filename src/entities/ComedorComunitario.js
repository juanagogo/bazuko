// src/entities/ComedorComunitario.js
// Comedor Comunitario: Almuerzo caliente gratuito cada 5 minutos.
import * as THREE from 'three';
import { armarCarpaComedor } from './comedorCarpa.js';
import { INTERACT_RANGE } from '../utils/constants.js';
import { addComedorCounter, BASKET_SHELF } from './comedorMostrador.js';
import { ServicioAlmuerzo } from './ServicioAlmuerzo.js';
import { Cocinero } from './Cocinero.js';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';

export const COMEDOR_NAME = 'Comedor Comunitario';
// A 1,65 m del centro quedan 15 cm hasta la colisión y otros 15 hasta perder la E.
const COUNTER_RADII = Object.freeze({ x: .54, z: .12 });

export class ComedorComunitario {
  constructor(scene, position, npcs = []) {
    this.scene = scene;
    this.kind = 'comedor';
    this.npcs = npcs;
    this.frame = { viewer: new THREE.Vector3() };

    this.group = new THREE.Group();
    this.group.position.copy(position);
    scene.add(this.group);

    armarCarpaComedor(this.group, addComedorCounter);
  }

  get position() { return this.group.position; }

  get basketBase() {
    return this.group.localToWorld(new THREE.Vector3(0, BASKET_SHELF.y, BASKET_SHELF.z));
  }

  canReceiveBasket(from) {
    return from.z > this.position.z + 1 && Math.abs(from.x - this.position.x) < .95
      && this.position.distanceToSquared(from) < INTERACT_RANGE ** 2;
  }

  /** El mostrador mira a +Z y se atiende desde el borde libre de la plataforma. */
  get gpsWaypoint() {
    const { x, z } = this.position;
    return { x, z: z + 1.65, access: { x, z: z + 2 }, arrivalDistance: 1.2, beaconRadii: COUNTER_RADII };
  }

  acceptsGpsArrival(position, interactionTarget) {
    return interactionTarget === this && position.z > this.position.z;
  }

  get serving() { return !!this.servicio?.pose.serving; }

  _preparar() {
    if (this.servicio || !this.group.parent) return;
    this.servicio = withVisualRandom(() => new ServicioAlmuerzo(this.group));
    this.cocinero = withVisualRandom(() => new Cocinero(this.group));
    this.cocinero.preparar(this.npcs);
  }

  serve() {
    this._preparar();
    // Game ya confirmó la ración. Si el PC durmió cinco minutos, la
    // animación de la anterior pudo quedar en pausa a medio servir.
    return this.servicio?.serve(true) ?? false;
  }

  update(elapsed, player, camera, active, menu) {
    const open = menu?.counter === this;
    if (!camera || (!open && !active) || !this.group.parent) return;
    const frame = this.frame;
    const d2 = camera.position.distanceToSquared(this.position);
    // Detrás del azulejo no se ve la atención. Al alejarse, acabar primero
    // el gesto en curso y dejar el puesto sin trabajo de animación.
    const back = camera.position.z < this.position.z - .85;
    const far = !open && (back || d2 > 24 ** 2 || !this.group.visible);
    if (far && !(this.cocinero?.root.visible || this.servicio?.t >= 0)) return;
    this._preparar();
    frame.open = open;
    frame.active = active;
    frame.distance = far ? Infinity : Math.sqrt(d2);
    frame.near = !far && player.z > this.position.z + .3 && player.distanceToSquared(this.position) < 3.2 ** 2;
    frame.reduced = prefiereMovimientoReducido();
    frame.viewer.copy(open ? camera.position : player).sub(this.position);
    if (!open) frame.viewer.y += 1.55;
    const dt = Math.min(.15, Math.max(0, elapsed));
    frame.pose = this.servicio.update(dt, frame);
    this.cocinero.update(dt, frame);
  }

  dispose() {
    this.cocinero?.dispose();
    this.servicio?.dispose();
    this.npcs = this.servicio = this.cocinero = null;
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      o.geometry?.dispose?.();
      o.material?.map?.dispose?.();
      o.material?.dispose?.();
    });
    this.group.clear();
  }
}
