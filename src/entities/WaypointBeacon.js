// src/entities/WaypointBeacon.js
// Haz vertical y anillo en el suelo sobre el destino del GPS. Solo materiales básicos, sin luces.
import * as THREE from 'three';

const BEAM_HEIGHT = 36;
const RING_RADIUS = 1.45;

export class WaypointBeacon {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'Destino del GPS';
    this.group.visible = false;

    // Gradiente por vértice: intenso en la base y desvanecido arriba.
    const beamMaterial = new THREE.MeshBasicMaterial({
      color: 0xf6c400, transparent: true, opacity: .42, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    const beamGeometry = new THREE.CylinderGeometry(.55, .55, BEAM_HEIGHT, 16, 6, true);
    beamGeometry.translate(0, BEAM_HEIGHT / 2, 0);
    const colors = [];
    const pos = beamGeometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const fade = 1 - pos.getY(i) / BEAM_HEIGHT;
      colors.push(fade, fade, fade);
    }
    beamGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    beamMaterial.vertexColors = true;
    this.beam = new THREE.Mesh(beamGeometry, beamMaterial);
    this.beam.renderOrder = 5;
    this.group.add(this.beam);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(1.1 / RING_RADIUS, 1, 32),
      new THREE.MeshBasicMaterial({ color: 0xf6c400, transparent: true, opacity: .85, depthWrite: false, side: THREE.DoubleSide })
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = .08;
    this.group.add(this.ring);

    scene.add(this.group);
    this._t = 0;
  }

  /** Coloca el haz o lo oculta si `waypoint` es null. */
  set(waypoint, groundY = 0, playerPos) {
    this.group.visible = !!waypoint;
    if (!waypoint) return;
    this.group.position.set(waypoint.x, groundY, waypoint.z);
    this._fixedRing = waypoint.arrivalDistance != null;
    if (this._fixedRing) {
      // El GPS exige estar estrictamente dentro del radio. Algunos mostradores
      // tienen menos fondo de atención que ancho. El eje Y del aro apunta a −Z.
      const limit = Math.min(RING_RADIUS, waypoint.arrivalDistance * .99);
      const radii = waypoint.beaconRadii;
      this.ring.scale.set(Math.min(limit, radii?.x ?? limit), Math.min(limit, radii?.z ?? limit), 1);
    }
    // Al marcar desde el mapa puede haber un render antes del siguiente paso del GPS.
    this.update(0, playerPos);
  }

  update(dt, playerPos) {
    if (!this.group.visible) return;
    this._t += dt;
    const pulse = .5 + .5 * Math.sin(this._t * 3);
    // El pulso de un negocio aclara la marca sin extenderla hasta la calle.
    // En una parada del carro o una marca libre se mantiene el aro amplio.
    this.ring.material.opacity = this._fixedRing ? .74 + pulse * .24 : .85;
    if (!this._fixedRing) this.ring.scale.setScalar(RING_RADIUS * (1 + pulse * .25));
    // En los últimos metros se ve el piso sin una columna encima del personaje.
    const d = playerPos ? Math.hypot(playerPos.x - this.group.position.x, playerPos.z - this.group.position.z) : Infinity;
    const fade = THREE.MathUtils.smoothstep(d, 3, 15);
    this.beam.visible = fade > 0;
    this.beam.material.opacity = (.28 + pulse * .14) * fade;
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  }
}
