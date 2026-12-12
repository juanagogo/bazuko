import { MathUtils, Vector3 } from 'three';
import { criticalSpring, snapSpring, spring } from '../character/springs.js';

const { clamp, smoothstep } = MathUtils;
const UP = new Vector3(0, 1, 0);
const BASE_FOV = 75;

export function hasCabin(manejo) {
  return !!(manejo?.driving && !manejo.transition && manejo.car?.vehicle?.bodyVisual && manejo.car.driverCabin);
}

// La física y el dibujo pueden llevarse una fracción de paso. Aplicar al punto
// de vista la misma pose interpolada que usa Game._renderFrame evita que el
// tablero tiemble en relación con las manos, sin modificar la simulación.
function worldEye(point, manejo, yaw) {
  const car = manejo.car, model = car.vehicle.group;
  point.applyMatrix4(car.vehicle.bodyVisual.matrix).applyMatrix4(model.matrix);
  if (manejo.alturaVisualModelo != null) point.y += manejo.alturaVisualModelo - model.position.y;
  point.applyAxisAngle(UP, yaw).add(manejo.posicionVisual ?? car.position);
}

/** Cámara al volante. Shift vuelve la mirada por encima del baúl. */
export class DriverCamera {
  constructor() {
    this.car = null;
    this.eye = new Vector3();
    this.forward = new Vector3();
    this.pitch = spring();
    this.pan = 0;
    this.tilt = 0;
    this.zoom = 0;
    this.hold = 0;
    this.rear = false;
  }

  orbit(dx, dy) {
    if (this.rear || (!dx && !dy)) return;
    this.pan = clamp(this.pan - dx * .005, -1.32, 1.32);
    this.tilt = clamp(this.tilt + dy * .004, -.44, .45);
    this.hold = .6;
  }

  zoomBy(delta) {
    if (!this.rear) this.zoom = clamp(this.zoom + delta * .021, -17, 8);
  }

  restore(camera, fov) {
    if (!this.car) return;
    this.car = null;
    this.rear = false;
    this.pan = this.tilt = this.zoom = this.hold = 0;
    camera.near = this.oldNear;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  follow(camera, manejo, dt, calm, dragging) {
    const { car } = manejo, { driver, wheel } = car.driverCabin;
    const first = this.car !== car;
    if (!this.car) this.oldNear = camera.near;
    this.car = car;
    const yaw = manejo.rumboVisual ?? car.group.rotation.y;
    const body = car.vehicle.bodyVisual;
    body.updateWorldMatrix(true, false);
    const eye = this.eye;
    // Respaldo para el modelo liviano y para los cuadros de carga al cambiar de ropa.
    if (!car.localDriverEyes?.(eye)) {
      // El asiento sencillo queda más alto que el real en las cabinas de nariz corta.
      // Mantener visible la parte superior del volante sin inclinar el horizonte.
      const altura = Math.min(driver.h - .14, wheel.y + (wheel.x - driver.x - .128) * 1.40);
      eye.set(driver.x + .09, altura, driver.z);
    }
    eye.x += .038;
    // Cada cabina tiene su altura y su distancia al volante. El horizonte se
    // mantiene estable cuando el cuerpo se inclina al girar o tras un golpe.
    const angle = Math.atan2(eye.y - wheel.y, Math.max(.12, wheel.x - eye.x));
    const framing = clamp(angle - .49, .155, .395);
    if (first) snapSpring(this.pitch, framing);
    else if (!calm) criticalSpring(this.pitch, framing, 4, dt);

    if (!dragging) {
      const release = Math.max(0, dt - this.hold);
      this.hold = Math.max(0, this.hold - dt);
      this.pan *= Math.exp(-4.8 * release);
      this.tilt *= Math.exp(-4.8 * release);
      if (Math.abs(this.pan) < 1e-4) this.pan = 0;
      if (Math.abs(this.tilt) < 1e-4) this.tilt = 0;
    }

    const rear = this.rear;
    if (rear) eye.set(.2 - car.length / 2, Math.max(1.42, driver.h + .15), 0);
    worldEye(eye, manejo, yaw);
    camera.position.copy(eye);

    // Arriba de una rampa interesa seguir la pendiente, no cada vibración de la carrocería.
    const grade = this.forward.set(1, 0, 0).transformDirection(car.vehicle.group.matrix).y;
    const tilt = rear ? .24 + grade : this.pitch.x + this.tilt - grade * Math.cos(this.pan);
    const turn = rear ? Math.PI / 2 : this.pan - Math.PI / 2;
    camera.rotation.set(-tilt, yaw + turn, 0, 'YXZ');

    // Con una mirada lateral el plano cercano pasa por delante del pelo y las orejas.
    const side = Math.abs(this.pan);
    const near = rear ? .1 : .045 + .065 * smoothstep(side, .42, 1.3)
      + .052 * smoothstep(Math.abs(this.tilt), .1, .44) + .016 * smoothstep(side, .7, 1.3);
    const speed = Math.hypot(manejo.speed ?? 0, manejo.velocidadLateral ?? 0);
    const fov = rear ? 68 : BASE_FOV + this.zoom + (calm ? 0 : 2.5 * smoothstep(speed, 6, 23));
    if (camera.near !== near || Math.abs(camera.fov - fov) > .01) {
      camera.near = near;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    return yaw - Math.PI / 2;
  }
}
