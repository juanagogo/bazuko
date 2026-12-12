// src/entities/Shop.js
// Tienda La Esquinita: comida, remedios y materiales para el cambuche.
import * as THREE from 'three';
import { signMesh, signTexture } from '../utils/signs.js';
import { glowMaterial, followNight } from '../world/bogota/StoreGlow.js';
import { buildShopGeometry } from './shopModel.js';
import { INTERACT_RANGE } from '../utils/constants.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { Tendera } from './Tendera.js';

export const SHOP_NAME = 'Tienda La Esquinita';
const ATENCION_Z = 1.45;

// Letreros pintados a mano en los costados: crema, rojo y azul, como el resto de la caseta.
const HAND_PAINTED = { bg: '#f1e6c8', fg: '#b3261e', accent: '#1d4f91', w: 512, h: 256 };

export class Shop {
  constructor(scene, position, npcs = []) {
    this.scene = scene;
    this.kind = 'shop';
    this.npcs = npcs;

    this.group = new THREE.Group();
    this.group.position.copy(position);
    scene.add(this.group);

    // Caseta, mercancía, toldo y bombillos: una sola malla. Lo que brilla se enciende de noche.
    this.surtido = [];
    const body = new THREE.Mesh(buildShopGeometry(this.surtido), glowMaterial(THREE.MeshLambertMaterial));
    body.name = 'Caseta La Esquinita';
    body.castShadow = body.receiveShadow = true;
    this.group.add(followNight(body, { day: .12, night: .76 }));

    // Letrero sobre el techo
    const sign = signMesh({ title: 'LA ESQUINITA', sub: 'TIENDA · MISCELÁNEA', bg: '#742e29', fg: '#f5ead1', accent: '#efc66e' }, 2.6);
    sign.position.set(0, 3.14, -.04);
    this.group.add(sign);

    // Avisos de los costados
    const notice = (opts, x, yaw) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.1, .55),
        new THREE.MeshBasicMaterial({ map: signTexture({ ...HAND_PAINTED, ...opts }) }));
      mesh.position.set(x, 1.98, -.72);
      mesh.rotation.y = yaw;
      this.group.add(mesh);
    };
    notice({ title: 'HOY NO FÍO', sub: 'MAÑANA SÍ' }, 1.206, Math.PI / 2);
    notice({ title: 'MINUTOS', sub: 'RECARGAS · LLAMADAS' }, -1.206, -Math.PI / 2);

    // Luz cálida del local
    const light = new THREE.PointLight(0xffd9a0, 3, 7);
    light.position.set(0, 2, 0.4);
    this.group.add(light);
  }

  get position() { return this.group.position; }

  /** Punto de compra delante del mostrador (+Z), unido al siguiente nodo de la grilla. */
  get gpsWaypoint() {
    const { x, z } = this.position;
    return { x, z: z + ATENCION_Z, access: { x, z: z + 3 }, arrivalDistance: .27 };
  }

  // Ya dentro del alcance, cuenta también el punto donde se para el cliente.
  // Así un carro junto al andén no le gana la E al mostrador al llegar a pie.
  interactDistance(from) {
    const center = this.position.distanceTo(from);
    const dz = from.z - this.position.z;
    if (center >= INTERACT_RANGE || dz <= ATENCION_Z / 2) return center;
    return Math.hypot(from.x - this.position.x, from.y - this.position.y, dz - ATENCION_Z);
  }

  acceptsGpsArrival(position, interactionTarget) {
    return interactionTarget === this && position.z > this.position.z;
  }

  update(elapsed, player, camera, active, menu) {
    const open = menu?.counter === this;
    if ((!active && !open) || !camera || !this.group.parent) return;
    const distance2 = this.position.distanceToSquared(camera.position);
    if (!open && (distance2 > 28 * 28 || camera.position.z < this.position.z || !this.group.visible)) {
      if (this.tendera?.root.visible) {
        // Three actualiza las matrices de los huesos incluso si una rama no se ve.
        this.tendera.root.visible = false;
        this.tendera.root.removeFromParent();
      }
      return;
    }
    this.tendera ??= withVisualRandom(() => new Tendera(this.group, this.npcs, this.surtido));
    this.tendera.update(elapsed, player, camera, distance2, open);
  }

  entregar() { this.tendera?.entregar(); }

  dispose() {
    this.tendera?.dispose();
    this.tendera = null;
    this.npcs = null;
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      o.geometry?.dispose?.();
      o.material?.map?.dispose?.();
      o.material?.dispose?.();
    });
  }
}
