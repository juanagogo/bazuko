// El tráfico actualiza sus rutas después del conductor. Para cada subpaso del
// carro se estima el tramo del vecino a partir de la velocidad que ya lleva.
// Las cajas que consultan la cámara, el peatón y la calle conservan su posición.
import { Box3, Vector3 } from 'three';

function huella() {
  return { box: new Box3(), obb: { center: new Vector3() } };
}

function proyectar(salida, original, v, tiempo) {
  const { box, obb } = salida, dx = tiempo * v.x, dz = tiempo * v.z;
  salida.vehicle = original.vehicle;
  box.copy(original.box);
  box.min.x += dx; box.max.x += dx;
  box.min.z += dz; box.max.z += dz;
  obb.center.copy(original.obb.center);
  obb.center.x += dx; obb.center.z += dz;
  obb.halfSize = original.obb.halfSize;
  obb.axes = original.obb.axes;
  obb.quaternion = original.obb.quaternion;
  return salida;
}

export class TraficoCercano {
  constructor() {
    this.reserva = [];
    this.porCarro = new Map();
  }

  reset() {
    this.porCarro.clear();
    for (const v of this.reserva) v.antes.vehicle = v.ahora.vehicle = null;
  }

  preparar(sistema) {
    this.reset();
    const trafico = sistema.game.traffic?.vehicles;
    if (!trafico?.length) return;
    const p = sistema.car.position;
    for (const { car, speed } of trafico) {
      if (!car?.traffic || car === sistema.car || car._disposed || !Number.isFinite(speed) || speed <= 0) continue;
      if (Math.abs(car.position.x - p.x) > 14 || Math.abs(car.position.z - p.z) > 14 || Math.abs(car.position.y - p.y) > 4) continue;
      const v = this.reserva[this.porCarro.size] ??= { antes: huella(), ahora: huella() };
      const h = car.group.rotation.y;
      v.x = speed * Math.cos(h);
      v.z = -speed * Math.sin(h);
      this.porCarro.set(car, v);
    }
  }

  // Dos instantes distintos para poder salir de un roce previo sin que una
  // corrección del motor sume otra vez el avance del carro de adelante.
  enPaso(entrada, t, dt) {
    if (!this.porCarro.size || !entrada.obb) return null;
    const v = this.porCarro.get(entrada.vehicle);
    if (!v) return null;
    proyectar(v.antes, entrada, v, t);
    proyectar(v.ahora, entrada, v, t + dt);
    return v;
  }
}
