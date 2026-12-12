import { MathUtils, Vector3 } from 'three';
import { distanceToCarBody, pathToDriverDoor } from '../systems/boardingPath.js';
import { pedestrianContact } from '../systems/pedestrianContact.js';
import { CAR_MODELS } from '../world/bogota/carModels.js';
import { getCarBody } from '../world/bogota/VehicleBody.js';
import { dogGround } from './dogStride.js';

const { clamp, smoothstep } = MathUtils;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const JUMP = .24;
const EMPTY = [];
export const DOG_CATCH_UP = 45;

// Las medidas corresponden al cojín, respaldo y tablero de carModels.interior.
// Sentado, con la cola recogida, ocupa 41 cm detrás del origen. El límite
// depende del techo sobre las orejas y del hueco entre respaldo y tablero.
function seatOf(car) {
  const model = car.vehicle?.model, interior = CAR_MODELS[model]?.interior;
  if (!interior || !car.vehicle.bodyVisual || car.driverHidden || model === 'buseta') return null;
  const { seat, floor, dash, wheelZ = .37 } = interior;
  const body = getCarBody(model);
  const y = floor + .157, z = wheelZ - .045;
  // El forro llega hasta el parabrisas. Dejarle margen sobre las orejas
  // incluso cuando gira para mirar al conductor.
  let limit = Math.min(.99, (dash - seat - .014) / .64);
  while (limit > .68) {
    const roof = body.topY(seat + .71 * limit - .179, z + .09);
    if (y + .835 * limit < roof - .066) break;
    limit -= .01;
  }
  return { seat, y, z, limit, sill: body.belt(seat + .4) - y };
}

// Solo la planta de los pies sigue el pavimento. El asiento sigue la
// suspensión, inclinación e interpolación de la propia carrocería.
function beside(car, x, z, target = new Vector3()) {
  const h = car.group.rotation.y, c = Math.cos(h), s = Math.sin(h);
  return target.set(car.position.x + x * c + z * s, car.position.y, car.position.z - x * s + z * c);
}

// El hueco puede estar libre ahora pero ocupado antes de que toque el piso.
function acrossLane(point, vehicle, speed, bus = false) {
  if (!vehicle?.position || !(speed > .35) || (bus && vehicle.group?.visible === false)) return false;
  const dx = point.x - vehicle.position.x, dz = point.z - vehicle.position.z;
  if (Math.abs(point.y - vehicle.position.y) > 1.4 || dx * dx + dz * dz > 30 ** 2) return false;
  const heading = bus ? vehicle.heading : null, h = vehicle.group?.rotation.y ?? 0;
  const x = heading?.x ?? Math.cos(h), z = heading?.z ?? -Math.sin(h);
  const along = x * dx + z * dz, half = vehicle.length / 2 + .55;
  return Math.abs(x * dz - z * dx) < vehicle.width / 2 + .65 && along > -half && along < half + .8 * speed;
}

/** Un solo El Chato: cambia de padre mientras viaja y vuelve a la escena al bajar. */
export class DogRide {
  constructor(dog) {
    this.dog = dog;
    this.car = null;
    this.probe = new Vector3();
    this.escape = new Vector3();
    this.hit = {};
    this.solids = [];
  }

  reset(destroy = false) {
    const dog = this.dog;
    if (this.launch || this.landing) dog._hop = 0;
    if (dog.riding) {
      dog.riding = null;
      dog.scene.add(dog.group);
      dog.group.scale.setScalar(dog.look.tamano);
      dog.group.position.copy(dog.position);
      if (!destroy && this.people && !this.people.includes(dog)) this.people.push(dog);
      this.people = null;
      dog._posture.sit = 0;
      dog._still = 0;
      dog._stride?.reset();
    }
    this.car = this.landing = this.route = this.launch = null;
    this.walkTime = 0;
    this.returning = false;
  }

  fit() {
    const { dog, seat } = this;
    const { tamano } = dog.look;
    const scale = Math.min(tamano, seat.limit * (1 - .2 * (1.25 - tamano)));
    this.lift = .14 * smoothstep(seat.sill / scale, .64, .71);
    dog.group.scale.setScalar(scale);
    dog.group.position.set(seat.seat + .41 * scale - .179, seat.y, seat.z);
    dog.group.rotation.set(0, Math.PI / 2 - .09, 0);
    dog.group.getWorldPosition(dog.position);
  }

  board() {
    const { dog, car } = this;
    dog._alarm = null;
    const pedestrians = dog.navigation?.district?.trafficPedestrians;
    const index = pedestrians?.indexOf(dog) ?? -1;
    if (index >= 0) {
      this.people = pedestrians;
      pedestrians.splice(index, 1);
    }
    dog.riding = car;
    car.vehicle.bodyVisual.add(dog.group);
    this.fit();
    dog._trail.reset();
    dog._stride?.reset();
    dog._still = 4;
    dog._hop = dog._sniffLeft = dog.speed = 0;
    dog._posture.sit = 1;
    dog._posture.lie = 0;
    dog.state = 'ride';
    dog._lookAt = null;
    this.walkTime = this.elapsed = this.retry = 0;
    this.gaze = -.95;
    this.route = this.launch = null;
  }

  pose(dt) {
    const { dog, car } = this;
    const alert = dog._posture.ears;
    const flinch = dog._alarm?.flinch ?? 0;
    const tuck = 1 - smoothstep(this.elapsed, 0, .45);
    let aim = -.58 + .24 * Math.sin(this.elapsed * 1.9) + .86 * Math.max(0, Math.sin(this.elapsed * .85)) ** 8;
    if (dog._lookAt) {
      const angle = Math.atan2(dog._lookAt.x - dog.position.x, dog._lookAt.z - dog.position.z)
        - car.group.rotation.y - dog.group.rotation.y;
      aim = clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -1, .55);
    }
    this.gaze += (aim * (1 - tuck) - .95 * tuck - this.gaze) * -Math.expm1(-6 * dt);
    dog._turn('pecho', .083);
    for (const side of ['L', 'R']) {
      const shoulder = dog._rig.get('brazo_' + side).bone.position;
      const axes = dog._rig.get('pecho').axes;
      shoulder.addScaledVector(axes[1], -.018).addScaledVector(axes[2], -.024);
      dog._turn('brazo_' + side, .835);
      dog._turn('antebrazo_' + side, -.44);
      dog._turn('mano_' + side, -.185);
    }
    dog._turn('cuello', .2 + .14 * tuck - this.lift, this.gaze * .31);
    dog._turn('cabeza', .29 - .08 * alert + .13 * tuck + .18 * flinch, this.gaze * .69, .06 * Math.sin(this.elapsed * 2.3));
    dog._turn('oreja_R', .10 - .12 * alert, -.28 * flinch, .6 - .10 * alert + .27 * flinch);
    dog._turn('oreja_L', -.24 * alert, .31 * flinch, .08 * alert - .29 * flinch);
    // La cola se dobla por el costado, sin atravesar el respaldo.
    dog._turn('cola_1', 2.35, -2.4, .94);
    dog._turn('cola_2', 0, -.58);
    dog._turn('cola_3', 0, .12 + .06 * Math.sin(this.elapsed * 6));
  }

  ground(x, z, y) {
    const nav = this.dog.navigation, district = nav?.district, collisions = nav?.collisions;
    const floor = dogGround(district, x, z, y);
    if (!Number.isFinite(floor) || Math.abs(floor - y) > .48 || district?.isWalkableAt?.(x, z) === false ||
        district?.getWaterInfo?.(x, z)?.surfaceY - floor > .15) return null;
    const radius = .31 * Math.max(1, this.dog.look.tamano);
    if (collisions?.postBlocksGroundPath?.(x, z, x, z, floor, radius)) return null;
    const p = this.probe.set(x, floor, z);
    const solids = collisions?.queryStatic?.(x - radius, z - radius, x + radius, z + radius, this.solids)
      ?? collisions?.colliders ?? EMPTY;
    for (const entry of solids) if (pedestrianContact(p, 0, 0, radius, entry, this.hit)) return null;
    for (const entry of collisions?.dynamicColliders ?? EMPTY) {
      if (entry.vehicle !== this.car && pedestrianContact(p, 0, 0, radius, entry, this.hit)) return null;
    }
    return floor;
  }

  path(from, to) {
    return pathToDriverDoor(this.car, from, to, (x, z, y) => this.ground(x, z, y));
  }

  entry(player) {
    const { car, dog } = this;
    if (!this.seat || distance(player, dog.position) > 6 || Math.abs(car.position.y - dog.position.y) > .9) return null;
    // Si viene por la izquierda le deja libre al jugador la puerta delantera.
    let shortest = 5, result = null;
    for (const side of [1, -1]) {
      const entry = beside(car, this.seat.seat - (side === 1 ? .16 : .94), side * (car.width / 2 + .68));
      const route = this.path(dog.position, entry);
      if (!route) continue;
      let length = 0, last = dog.position;
      for (const point of route) { length += distance(point, last); last = point; }
      if (length < shortest) { shortest = length; result = route; }
    }
    return result;
  }

  // Además del lugar donde cae comprueba el último tramo del salto.
  exit(player, end, npcs, traffic) {
    const { car } = this;
    const hx = car.length / 2, hz = car.width / 2;
    const center = this.seat?.seat ?? 0;
    const clear = p => {
      const y = this.ground(p.x, p.z, car.position.y);
      if (y === null || distance(p, player) < .84 || (end && distance(p, end) < .84)) return false;
      p.y = y;
      if (traffic.some(v => acrossLane(p, v?.car, v?.speed))) return false;
      if (this.dog.navigation?.district?.busServices?.some(bus => acrossLane(p, bus, bus.speed, true))) return false;
      return !npcs.some(n => n?.position && Math.abs(n.position.y - y) < 1 && distance(p, n.position) < .8);
    };
    const candidates = [];
    let fallback = null;
    for (const side of [1, -1]) {
      // Al bajarse el conductor da un paso hacia atrás para cerrar. Dejar otro
      // hueco a la altura de la rueda trasera antes de probar el parachoques.
      const trasera = Math.max(-hx + .18, center - 1.5);
      for (const x of [center, center - .96, trasera, center + .72]) {
        candidates.push([x, side * hz, 0, side]);
      }
    }
    for (const sign of [-1, 1]) for (const z of [.55, -.55]) candidates.push([sign * hx, z, sign, 0]);
    for (const [x, z, dx, dz] of candidates) {
      const point = step => beside(car, x + dx * step, z + dz * step);
      const from = point(.64), to = point(1.04);
      if (!clear(from) || !clear(to) || !clear(point(.84)) || !clear(point(.36)) ||
          !clear(point(1.04 + .4 * this.dog.look.tamano))) continue;
      if (this.dog.navigation?.collisions?.postBlocksGroundPath?.(from.x, from.z, to.x, to.z, from.y, .34)) continue;
      const landing = { from, to, yaw: Math.atan2(to.x - from.x, to.z - from.z) };
      // Evitar dejarlo entre un carro y un muro, con las dos esquinas cerradas.
      if (this.path(to, end ?? player)) return landing;
      fallback ??= landing;
    }
    return fallback;
  }

  walk(dt, traffic) {
    const { dog, route } = this;
    while (route?.length && distance(dog.position, route[0]) < .2) route.shift();
    if (!route?.length) return false;
    this.walkTime += dt;
    if (this.walkTime > 4) { this.route = null; return false; }
    dog.state = 'follow';
    dog._still = 0;
    dog.speed = dog._trail.advance(dog, dt, route[0], 5.3, Infinity, traffic);
    dog._groundAndPlace();
    return true;
  }

  rejoin(player) {
    this.walkTime = 0;
    this.returning = true;
    this.route = this.path(this.dog.position, player);
    this.route?.pop(); // el último tramo ya lo sigue el comportamiento de a pie
  }

  // No lo hace perseguir un carro que ya arrancó. Si estaba en su línea
  // de marcha, sale por el costado más corto que tenga paso.
  wait(dt, driver, traffic, npcs) {
    const { dog, car } = this;
    this.route = null;
    const h = car.group.rotation.y, c = Math.cos(h), s = Math.sin(h);
    const dx = dog.position.x - car.position.x, dz = dog.position.z - car.position.z;
    const ahead = dx * c - dz * s, side = dx * s + dz * c;
    const speed = driver.speed ?? 0;
    const edge = car.width / 2 + .87;
    if (Math.abs(side) < edge && Math.abs(dog.position.y - car.position.y) < 1.4 &&
        Math.abs(ahead) < car.length / 2 + 1.9 + Math.abs(speed) * 1.2 && ahead * speed >= 0) {
      const preferred = (Math.sign(side) || 1) * (edge + .28);
      for (let i = 0; i < 2; i++) {
        if (i && Math.abs(ahead) < car.length / 2 + .5) break;
        const goal = beside(car, ahead, i ? -preferred : preferred, this.escape);
        if (this.ground(goal.x, goal.z, dog.position.y) === null ||
            dog.navigation?.clearLine?.(dog.position, goal) === false) continue;
        // Para salir de la línea de las ruedas corre hacia delante, aunque
        // el ruido del choque lo hubiera hecho empezar a retroceder.
        if (dog._alarm) dog._alarm.moving = false;
        dog.state = 'follow';
        dog._still = 0;
        dog.speed = dog._trail.advance(dog, dt, goal, 5.4, Infinity, traffic);
        dog._groundAndPlace();
        return;
      }
    }
    if (dog._alarm) {
      dog._alarm.walk(dog, dt, null, npcs, traffic, driver);
      dog._groundAndPlace();
      return;
    }
    dog.state = 'idle';
    dog.speed = 0;
    dog._still += dt;
    if (distance(dog.position, car.position) < 12) dog._lookAt = car.position;
  }

  // Devuelve false al terminar la bajada para retomar el seguimiento normal.
  update(dt, player, driver, npcs, traffic) {
    const { dog } = this, car = driver?.car;
    if (dog.riding) {
      this.elapsed += dt;
      dog.group.getWorldPosition(dog.position);
      if (this.car._disposed || (car !== dog.riding && distance(player, dog.position) > DOG_CATCH_UP)) {
        dog.resetNear(player);
        return false;
      }
      if (car === dog.riding) return true;
      if ((this.retry -= dt) > 0) return true;
      const landing = this.exit(player, driver?.transition?.to, npcs, traffic);
      if (!landing) { this.retry = .3; return true; }
      const parked = this.car;
      this.reset();
      this.car = parked;
      this.landing = landing;
      this.elapsed = 0;
    }
    if (this.landing) {
      const { from, to, yaw } = this.landing;
      this.elapsed += dt;
      const k = Math.min(1, this.elapsed / JUMP);
      dog.position.lerpVectors(from, to, k);
      dog.group.position.copy(dog.position);
      dog.group.rotation.set(0, yaw, 0);
      dog._hop = .5 * (1 - k);
      dog.state = 'jump';
      if (k >= 1) {
        this.landing = null;
        this.rejoin(driver?.transition?.to ?? player);
      }
      return true;
    }
    if (!car) {
      // Si no alcanzó a subir, el regreso de muy lejos espera hasta que el
      // jugador esté a pie. Elige un punto despejado fuera de las ruedas.
      if (!this.returning && !this.launch && distanceToCarBody(player, this.car) < 3) {
        if (distance(player, dog.position) > DOG_CATCH_UP) {
          const landing = this.exit(player, driver?.transition?.to, npcs, traffic);
          if (!landing) return true;
          dog.position.copy(landing.to);
          dog._groundAndPlace();
          dog._trail.reset();
          dog._stride?.reset();
        }
        if (distance(player, dog.position) < 12) this.rejoin(driver?.transition?.to ?? player);
      }
      if (this.returning && this.walk(dt, traffic)) return true;
      this.reset();
      return false;
    }
    const speed = Math.hypot(driver.speed ?? 0, driver.velocidadLateral ?? 0);
    const stopped = speed < .5;
    if (this.car !== car || this.returning) {
      this.car = car;
      this.seat = seatOf(car);
      this.returning = false;
      this.launch = null;
      this.route = stopped && this.entry(player);
      this.retry = .75;
      this.walkTime = this.elapsed = 0;
      dog._trail.reset();
    } else if (!this.route && this.seat) {
      // Si el jugador regresa a recogerlo, solo reanuda la marcha tras
      // una parada real. No se acerca para aprovechar una frenada corta.
      if (speed >= .1) this.retry = .75;
      else if ((this.retry -= dt) <= 0) {
        this.retry = .75;
        this.walkTime = 0;
        this.route = this.entry(player);
      }
    }
    if (this.launch || (stopped && this.route)) {
      if (this.walk(dt, traffic)) return true;
      if (!this.route) { this.wait(dt, driver, traffic, npcs); return true; }
      dog.speed = dog._still = 0;
      dog._lookAt = car.position;
      dog.state = 'board';
      const angle = Math.atan2(car.position.x - dog.position.x, car.position.z - dog.position.z) - dog.group.rotation.y;
      dog.group.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * -Math.expm1(-14 * dt);
      // Si el conductor tuvo que subir por este lado, le deja libre el asiento
      // hasta que cierre y se deslice detrás del volante.
      const tr = driver.transition;
      if (tr?.kind === 'enter' && (tr.lado === 1 || tr.phase !== 'slip')) return true;
      this.launch ??= dog.position.clone();
      this.elapsed += dt;
      const k = smoothstep(this.elapsed, 0, JUMP);
      const distanceToDoor = Math.max(0, distanceToCarBody(this.launch, car) - .38);
      dog.position.lerpVectors(this.launch, car.position, k * distanceToDoor / Math.max(.1, distance(this.launch, car.position)));
      dog._groundAndPlace();
      dog._hop = 1 - .5 * k;
      if (this.elapsed >= JUMP || !stopped) this.board();
      return true;
    }
    this.wait(dt, driver, traffic, npcs);
    return true;
  }
}
