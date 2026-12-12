import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import * as THREE from 'three';
import { Shop, SHOP_NAME } from '../src/entities/Shop.js';
import { distanceToCarBody } from '../src/systems/boardingPath.js';
import { MandosCarro } from '../src/systems/MandosCarro.js';
import { Bogota, CollisionSystem } from './helpers/traffic-world.js';

const { GpsNavigation } = await import('../src/systems/GpsNavigation.js');
const { PORTAL_LANES } = await import('../src/world/bogota/TransitTerminal.js');
const { viaductSurface } = await import('../src/world/bogota/ColpatriaViaduct.js');
const { CarjackSystem } = await import('../src/systems/CarjackSystem.js');
const { TallerCarro } = await import('../src/systems/TallerCarro.js');
const { cityLandmarks } = await import('../src/world/bogota/CityMapRaster.js');
const { resumenDeRuta } = await import('../src/ui/Minimap.js');

const scene = new THREE.Scene(), collisions = new CollisionSystem(), city = new Bogota();
city.build(scene, collisions);
const shop = new Shop(scene, new THREE.Vector3(city.reserved.shop.x, 0, city.reserved.shop.z));
const shopPoint = { ...shop.gpsWaypoint, icon: '🏪', name: SHOP_NAME };
const from = { x: 130, y: .02, z: 104 };
const car = { width: 1.73, length: 4.35, vehicle: { height: 1.52, wheelbase: 2.63 } };
function sedan(x, z, yaw = 0) {
  return { ...car, position: { x, y: 0, z }, group: { rotation: { y: yaw } }, traffic: false };
}
after(() => { shop.dispose(); city.dispose(scene); });

// La misma selección que guarda el mapa sin conservar el objeto del lugar.
const gas = cityLandmarks().find(p => p.taller);
const workshop = { name: gas.name, icon: gas.icon, x: gas.x, z: gas.z };

test('el taller recibe al conductor por el norte o por el oriente sin pedirle bajar ni cruzar las islas', () => {
  // Las bases elevadas sobresalen más que las cajas de cada surtidor. Incluirlas
  // en el barrido de la carrocería orientada sin tocar los sólidos del distrito.
  const islands = new CollisionSystem();
  for (const x of [149, 159]) islands.add({ position: new THREE.Vector3(x, 0, 100) }, new THREE.Vector3(2.1, 1, 10.6));
  for (const [x, z, heading, east] of [[130, 104, Math.PI / 2, false], [64, -20, -Math.PI / 2, false],
    [170, 92, -Math.PI / 2, true], [176, 122, Math.PI / 2, true]]) {
    const gps = city.createGpsNavigation(), vehicle = sedan(x, z, heading), pos = vehicle.position;
    const game = { world: { active: city }, collisions, gps };
    const system = Object.assign(Object.create(CarjackSystem.prototype), { game, car: vehicle, _rapidez: () => 0 });
    vehicle.danos = { ultimo: 'frente' };
    const taller = new TallerCarro();
    gps.setVehicleSource(city, () => vehicle);
    assert.ok(gps.setWaypoint(workshop, pos, 0));
    assert.deepEqual(gps.serialize(), workshop);
    assert.equal(gps.dropOff, null);
    assert.equal(gps.walkingDistance, 0);
    assert.deepEqual(gps.walkingRoute, []);
    assert.deepEqual(gps.route.at(-1), { x: 154, z: 102 });
    assert.ok(gps.route.some(p => east ? p.z === 109 : p.x === 154 && p.z === 89));
    assert.equal(gps.workshopTurns.length, east ? 2 : 1);
    let now = 0, arrivals = 0;
    const path = gps.route;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const yaw = vehicle.group.rotation.y = Math.atan2(a.z - b.z, b.x - a.x);
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / .25);
      for (let j = 1; j <= steps; j++) {
        pos.x = a.x + (b.x - a.x) * j / steps;
        pos.z = a.z + (b.z - a.z) * j / steps;
        pos.y = city.getGroundHeight(pos.x, pos.z);
        assert.equal(system._bodyOverlap(pos.x, pos.z, pos.y, yaw), 0, `carro en ${pos.x},${pos.z}`);
        game.collisions = islands;
        assert.equal(system._bodyOverlap(pos.x, pos.z, pos.y, yaw), 0, `isla en ${pos.x},${pos.z}`);
        game.collisions = collisions;
        taller.update(0, system, {});
        const status = gps.update(pos, now += 80);
        if (!arrivals && taller.enTaller) {
          assert.equal(status, 'arrived');
          assert.equal(gps.lastArrival.name, workshop.name);
          arrivals++;
        } else assert.equal(status, null);
        if (!arrivals) {
          assert.ok(gps.lookAhead(pos));
          assert.doesNotMatch(resumenDeRuta(gps, pos), /[Pp]ie|[Bb]ájate|[Ss]in ruta/);
        }
      }
    }
    assert.equal(arrivals, 1);
    assert.equal(gps.waypoint, null);
    assert.equal(taller.detenido, true);
  }
});

test('el GPS conserva la curva de entrada al taller al adelantar o retrasar el giro y al frenar', () => {
  // Puntos de referencia de los dos motores al cruzar el andén, en X, Z y rumbo.
  // Se intercalan un alto y una nueva selección en plena maniobra.
  for (const [inicio, cruce, alto, salida, techo] of [
    [[140, 82, 0], [151.0399, 85.1529, -.71], [152.5607, 86.2178, -.88], [153.04, 90.29, -1.35], [153.52, 94.71]],
    [[140, 82, 0], [153.9, 85.1, -.92], [155, 86.2, -1.28], [154.8, 89, -1.61], [154, 93]],
    [[170, 92, -1.57], [166.92, 106.54, -2.4], [166.2984, 107.0258, -2.6], [161.63, 108.29, -3.19], [157.74, 107.07]],
    [[170, 92, -1.57], [166.93, 105.96, -2.31], [165.9686, 107.446, -2.54], [160.97, 107.69, -3.12], [158.14, 107.23]],
    [[170, 92, -1.57], [166.55, 108.8, -2.7], [164.25, 109.74, -3.08], [161, 109.5, -3.1], [157, 107.1]]
  ]) {
    const gps = city.createGpsNavigation(), vehicle = sedan(...inicio), pos = vehicle.position;
    gps.setVehicleSource(city, () => vehicle);
    assert.ok(gps.setWaypoint(workshop, pos, 0));
    let now = 0;
    for (const [x, z, heading] of [cruce, alto, alto, salida]) {
      Object.assign(pos, { x, z, y: city.getGroundHeight(x, z) });
      vehicle.group.rotation.y = heading;
      assert.equal(gps.update(pos, now += 1400), null, `en ${x}, ${z}`);
      assert.ok(gps.lookAhead(pos, 5));
      assert.doesNotMatch(resumenDeRuta(gps, pos), /Sin ruta|Bájate|a pie/);
    }
    assert.equal(gps.update({ x: techo[0], z: techo[1] }, now + 300), 'arrived');
    for (const [x, z, heading] of [cruce, alto]) {
      vehicle.group.rotation.y = heading;
      assert.ok(gps.setWaypoint(workshop, { x, z, y: city.getGroundHeight(x, z) }, now += 1400));
      assert.deepEqual(gps.route.at(-1), { x: 154, z: 102 });
      assert.equal(gps.dropOff, null);
    }
  }
});

test('la curva de acceso del taller no permite saltarse postes, surtidores, tienda ni estacionados', () => {
  const gps = city.createGpsNavigation(), vehicle = sedan(154, 88), parked = [];
  gps.setVehicleSource(city, () => vehicle, () => parked);
  for (const [x, z, heading] of [[148, 86, -.6], [150, 88, -.6], [166, 102, -2.4],
    [163, 106, -2.9], [160, 111.5, Math.PI], [154, 85, 0], [166.93, 105.96, .8]]) {
    vehicle.group.rotation.y = heading;
    assert.equal(gps.setWaypoint(workshop, { x, z }, 0), false, `en ${x}, ${z}`);
  }
  const pos = { x: 166.93, z: 105.96, y: .12 };
  vehicle.group.rotation.y = -2.31;
  assert.ok(gps.setWaypoint(workshop, pos, 0));
  parked.push(sedan(163, 109));
  assert.equal(gps.update(pos, 1100), 'replanned');
  assert.equal(gps.lookAhead(pos), null);
  parked.pop();
  assert.equal(gps.update(pos, 2200), 'replanned');
  assert.ok(gps.lookAhead(pos));
});

test('el aviso del taller espera a que termine el giro de la calle anterior', () => {
  for (const [x, z, yaw, salida] of [[140, 76, -Math.PI / 2, { x: 143, z: 82 }], [174, 96, Math.PI, { x: 170, z: 98 }]]) {
    const gps = city.createGpsNavigation(), vehicle = sedan(x, z, yaw);
    gps.setVehicleSource(city, () => vehicle);
    assert.ok(gps.setWaypoint(workshop, vehicle.position, 0));
    assert.match(resumenDeRuta(gps, vehicle.position), /Acceso en carro/);
    vehicle.group.rotation.y = yaw + Math.PI / 2;
    gps.update(salida, 1100);
    assert.match(resumenDeRuta(gps, salida), /Der\. en 4 m/);
  }
});

test('el taller cambia de entrada al ocuparse, espera si ambas se bloquean y recupera la guía', () => {
  const gps = city.createGpsNavigation(), vehicle = sedan(130, 104, Math.PI / 2), parked = [];
  gps.setVehicleSource(city, () => vehicle, () => parked);
  assert.ok(gps.setWaypoint(workshop, from, 0));
  assert.equal(gps.workshopTurns.length, 1);
  parked.push(sedan(154, 90));
  assert.equal(gps.update(from, 1100), 'replanned');
  assert.equal(gps.workshopTurns.length, 2);
  parked.push(sedan(163, 109));
  assert.equal(gps.update(from, 2200), 'replanned');
  assert.equal(gps.lookAhead(from), null);
  assert.equal(gps.remainingDistance(from), null);
  assert.equal(gps.dropOff, null);
  assert.deepEqual(gps.serialize(), workshop);
  parked.shift();
  assert.equal(gps.update(from, 3300), 'replanned');
  assert.equal(gps.workshopTurns.length, 1);
});

test('el radar anticipa el giro del taller y, si lo deja atrás, busca el acceso de oriente', () => {
  const gps = city.createGpsNavigation(), vehicle = sedan(140, 82), pos = vehicle.position;
  gps.setVehicleSource(city, () => vehicle);
  assert.ok(gps.setWaypoint(workshop, pos, 0));
  assert.match(resumenDeRuta(gps, pos), /Der\. en 7 m/);
  pos.x = 147;
  assert.equal(gps.update(pos, 1200), null);
  assert.match(resumenDeRuta(gps, pos), /Gire a la der\./);
  pos.x = 153;
  assert.equal(gps.update(pos, 2400), 'replanned');
  assert.ok(gps.lookAhead(pos, 5).x > pos.x);
  assert.ok(gps.route.some(p => p.z === 109));
  assert.equal(gps.dropOff, null);
  assert.deepEqual(gps.serialize(), workshop);
});

test('el acceso del taller respeta la cota, el sentido de entrada, las marcas libres y el recorrido a pie', () => {
  const gps = city.createGpsNavigation(), pos = { x: 154, y: .12, z: 88 };
  let vehicle = sedan(154, 88, -Math.PI / 2);
  gps.setVehicleSource(city, () => vehicle);
  assert.ok(gps.setWaypoint(workshop, pos, 0));
  assert.equal(gps.update({ ...pos, z: 102, y: 5 }, 100), 'replanned');
  assert.equal(gps.remainingDistance(pos), null);
  assert.equal(gps.update(pos, 1200), 'replanned');
  assert.equal(gps.update({ ...pos, z: 95 }, 1250), 'arrived');
  assert.ok(gps.setWaypoint({ x: gas.x, z: gas.z }, from, 1300));
  assert.equal(gps.toWorkshop, false);
  assert.ok(gps.dropOff && gps.walkingDistance > 0);
  assert.notEqual(gps.update({ ...pos, z: 95 }, 1350), 'arrived');
  assert.ok(gps.setWaypoint(workshop, from, 1400));
  vehicle = null;
  assert.equal(gps.update({ x: 152, z: 84 }, 1500), 'replanned');
  assert.equal(gps.toWorkshop, false);
  assert.match(resumenDeRuta(gps, pos), /a pie/);
  assert.equal(gps.update(workshop, 1600), 'arrived');
});

function sample(points, check) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / .25);
    for (let k = 0; k <= n; k++) check(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n);
  }
}

function assertStreet(gps) {
  assert.ok(gps.route.length);
  assert.deepEqual(gps.route.at(-1), gps.dropOff);
  assert.deepEqual(gps.walkingRoute[0], gps.dropOff);
  sample(gps.route, (x, z) => {
    const tx = Math.round(x / 2), tz = Math.round(z / 2);
    assert.equal(city.tileTypeAt(tx, tz), 'road', `sale de la calle en ${x},${z}`);
    if (z < 0) assert.ok(PORTAL_LANES.some(([a, b]) => x >= a && x <= b));
    assert.ok(city._viaductOpening(x, z) > car.vehicle.height);
    assert.ok(!city.getWaterInfo(x, z));
    const y = city._streetHeight(x, z);
    for (const { box: { min, max } } of collisions.queryStatic(x - .9, z - .9, x + .9, z + .9, [])) {
      if (min.y >= y + car.vehicle.height || max.y <= y + .08) continue;
      assert.ok(x < min.x - .9 || x > max.x + .9 || z < min.z - .9 || z > max.z + .9,
        `obstáculo en ${x},${z}`);
    }
  });
}

test('subir y bajar cambia el trazado al instante y conserva el mostrador, la llegada y el guardado', () => {
  const gps = city.createGpsNavigation(), district = Object.create(city);
  let driving = null, builds = 0, interaction = false;
  district.getTrafficRoutes = () => { builds++; return city.getTrafficRoutes(); };
  gps.setVehicleSource(district, () => driving);
  assert.ok(gps.setWaypoint({ ...shopPoint, acceptsArrival: () => interaction }, from, 0));
  const saved = gps.serialize(), original = gps.waypoint;
  assert.equal(builds, 0, 'a pie no construye la red vial');
  assert.equal(gps.driving, false);
  driving = car;
  assert.equal(gps.update(from, 10), 'replanned');
  assert.equal(gps.driving, true);
  assert.equal(builds, 1);
  assertStreet(gps);
  assert.deepEqual(gps.dropOff, { x: 108, z: 74 });
  assert.deepEqual(gps.walkingRoute.slice(-2), [shopPoint.access, { x: shopPoint.x, z: shopPoint.z }]);
  assert.ok(Math.abs(gps.walkingDistance - 1.55) < 1e-5);
  assert.deepEqual(gps.serialize(), saved);
  assert.equal(gps.waypoint, original);
  assert.equal(gps.remainingDistance(from), gps.routeLength);
  const road = gps.route, walk = gps.walkingRoute, stop = gps.dropOff;
  assert.ok(gps.routeLengthTo(from, city.reserved.sell) > 0);
  assert.equal(gps.route, road);
  assert.equal(gps.walkingRoute, walk);
  assert.equal(gps.update(stop, 20), null);
  assert.equal(gps.remainingDistance(stop), 0);
  assert.deepEqual(gps.lookAhead(stop), stop);
  assert.equal(gps.update(stop, 2500), null);
  driving = null;
  assert.equal(gps.update(stop, 2501), 'replanned');
  assert.equal(gps.driving, false);
  assert.equal(gps.dropOff, null);
  assert.deepEqual(gps.walkingRoute, []);
  assert.equal(gps.walkingDistance, 0);
  assert.deepEqual(gps.route, walk);
  assert.equal(gps.update(shopPoint.access, 2502), null);
  assert.equal(gps.update(shopPoint, 2503), null);
  interaction = true;
  assert.equal(gps.update(shopPoint, 2504), 'arrived');
  assert.equal(gps.lastArrival, original);
  assert.equal(gps.serialize(), null);
  driving = { ...car };
  gps.setWaypoint(shopPoint, from, 3000);
  assert.equal(builds, 1, 'otro carro de las mismas medidas comparte la red');
  assert.ok(!Object.values(gps).includes(driving) && !Object.values(gps._roads).includes(driving));
});

test('La Esquinita deja el carril libre, respeta la cebra y admite la maniobra con el giro del sedán', () => {
  const gps = city.createGpsNavigation();
  const player = sedan(130, 104, Math.PI / 2), grey = sedan(108, 75.5, Math.PI);
  const opposite = sedan(112.45, 82);
  grey.traffic = true;
  opposite.traffic = true;
  gps.setVehicleSource(city, () => player, () => [player, grey, opposite]);
  assert.ok(gps.setWaypoint(shopPoint, from, 0));
  assert.deepEqual(gps.dropOff, { x: 108, z: 74 }, 'el semáforo no cierra el carril');
  const original = gps.serialize();
  grey.traffic = false;
  grey.driverInside = true;
  grey.group.visible = false; // fuera de cámara sigue ocupando la calle
  opposite.traffic = false;
  assert.equal(gps.update(from, 1000), 'replanned');
  assert.deepEqual(gps.dropOff, { x: 114, z: 74 });
  assert.deepEqual(gps.serialize(), original);
  assertStreet(gps);
  for (const other of [grey, opposite]) {
    sample(gps.route, (x, z) => assert.ok(distanceToCarBody({ x, z }, other) > car.width / 2));
    sample(gps.walkingRoute, (x, z) => assert.ok(distanceToCarBody({ x, z }, other) > .4));
    for (const side of [-1, 1]) {
      const door = { x: gps.dropOff.x, z: gps.dropOff.z + side * (car.width / 2 + .7) };
      assert.ok(distanceToCarBody(door, other) > .4);
    }
  }
  const { x, z } = gps.dropOff;
  for (let along = -car.length / 2; along <= car.length / 2; along += .1) {
    assert.notEqual(gps.costAt(x + along, z), Math.fround(1.3));
  }
  const entry = gps.route.slice(-gps._roads.span - 2);
  const wheelbase = car.vehicle.wheelbase;
  const limit = new MandosCarro(wheelbase).actualizar(1, 3, 0, 1, false).giro;
  assert.equal(entry.at(-2).z, z, 'último tramo paralelo al andén');
  for (let i = 1; i < entry.length; i++) {
    const a = entry[i - 1], b = entry[i], d = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = (b.x - a.x) / d, dz = (b.z - a.z) / d;
    assert.ok(dx < 0, 'sin reversa al arrimarse');
    for (const axle of [1.355, 1.355 - wheelbase]) for (const side of [-1, 1]) {
      const wheelZ = b.z + dz * axle + dx * side * car.width / 2;
      assert.ok(wheelZ > 73, 'hasta el borde exterior de la rueda sigue en la calle');
    }
    if (i < 2) continue;
    const prev = entry[i - 2], before = Math.hypot(a.x - prev.x, a.z - prev.z);
    const curve = 2 * Math.abs((a.x - prev.x) * dz - (a.z - prev.z) * dx) /
      (before * Math.hypot(b.x - prev.x, b.z - prev.z));
    assert.ok(Math.atan(wheelbase * curve) <= limit);
  }
});

test('al bajarse por el lado de la vía rodea el carro girado y el estacionado desde la puerta hasta el mostrador', () => {
  for (const [x, z, yaw, occupied] of [[108.74, 74.07, 2.98, false], [114.8, 74.06, 3.01, true]]) {
    const gps = city.createGpsNavigation();
    const player = sedan(130, 104), parked = sedan(108, 75.5, Math.PI);
    const cars = occupied ? [player, parked] : [player];
    let driver = player;
    gps.setVehicleSource(city, () => driver, () => cars);
    assert.ok(gps.setWaypoint(shopPoint, from, 0));
    const saved = gps.serialize();
    player.position = { x, z, y: 0 };
    player.group.rotation.y = yaw;
    driver = null;
    const door = extra => ({ x: x - (player.width / 2 + extra) * Math.sin(yaw),
      z: z - (player.width / 2 + extra) * Math.cos(yaw) });
    assert.equal(gps.update(door(.25), 30), 'replanned', 'primer cuadro de la animación');
    assert.equal(gps.update(door(.7), 550), null);
    const walk = gps.remainingRoute(door(.7));
    assert.ok(walk.length >= 4 && gps.routeLength < 13);
    assert.deepEqual(walk.at(-1), { x: shopPoint.x, z: shopPoint.z });
    sample(walk, (x, z) => {
      for (const other of cars) assert.ok(distanceToCarBody({ x, z }, other) > .38);
    });
    assert.deepEqual(gps.serialize(), saved);
    assert.equal(gps.update(shopPoint, 1000), 'arrived');
  }
});

test('desde ambos costados del Portal atraviesa barrios, llega a la plaza y respeta el área reservada al B12', () => {
  const gps = city.createGpsNavigation();
  gps.setVehicleSource(city, () => car);
  for (const [start, goal] of [
    [{ x: 62, z: -34 }, { x: 294, z: 55 }],
    [{ x: 88, z: -44 }, { x: 318, z: 52 }],
    [{ x: 16, z: 76 }, { x: 75, z: -30 }],
    [{ x: 310, z: 128 }, city.reserved.sell],
    [{ x: 352, z: 254 }, { x: 294, z: 55 }],
    [from, { x: 75, z: 305 }]
  ]) {
    assert.ok(gps.setWaypoint(goal, start, 0));
    assertStreet(gps);
    assert.ok(gps.walkingDistance > 0);
    assert.deepEqual(gps.walkingRoute.at(-1), { x: gps.waypoint.x, z: gps.waypoint.z });
  }
});

test('un origen en el patio del B12, la isla, las escaleras, el agua o el tablero no da una ruta inventada', () => {
  const gps = city.createGpsNavigation();
  gps.setVehicleSource(city, () => car);
  for (const pos of [
    { x: 71.5, z: -85.5 }, { x: 71.5, z: -52 }, { x: 75, z: -30 },
    { x: 318, z: 52 }, { x: 75, z: 262 },
    { x: 75, z: 76, y: viaductSurface(75, 76) }
  ]) {
    assert.equal(gps.setWaypoint(shopPoint, pos, 0), false);
    assert.equal(gps.waypoint.name, SHOP_NAME);
    assert.equal(gps.dropOff, null);
    assert.deepEqual(gps.remainingRoute(pos), []);
    assert.equal(gps.remainingDistance(pos), null);
    assert.equal(gps.lookAhead(pos), null);
    assert.equal(gps.update(pos, 3000), null);
  }
  assert.equal(gps.update({ x: 75, z: 76, y: .02 }, 4000), 'replanned');
  assertStreet(gps);
  assert.equal(gps.update({ x: 75, z: 76, y: viaductSurface(75, 76) }, 4010), 'replanned');
  assert.equal(gps.route.length, 0);
  assert.equal(gps.serialize().name, SHOP_NAME);
});

test('avanzar por giros consecutivos no recalcula y desviarse respeta el intervalo', () => {
  const gps = city.createGpsNavigation();
  gps.setVehicleSource(city, () => car);
  const start = { x: 62, z: -34 };
  assert.ok(gps.setWaypoint({ x: 294, z: 55 }, start, 0));
  const route = gps.route;
  let now = 0;
  sample(route, (x, z) => { now += 25; assert.equal(gps.update({ x, z }, now), null); });
  assert.equal(gps.route, route);
  assert.equal(gps.remainingDistance(gps.dropOff), 0);
  assert.equal(gps.update(from, now + 5), 'replanned');
  assert.equal(gps.update(start, now + 15), null);
  assert.equal(gps.update(start, now + 1005), 'replanned');
  assertStreet(gps);
});

// Casos de topología que no dependen de que el mapa actual tenga una glorieta
// o una rampa justo delante del comercio elegido para la prueba.
function districtFixture(road, { height = () => .02, barriers = [], walkable = () => true, clearance } = {}) {
  const gps = new GpsNavigation({
    width: 34, zMin: 0, zMax: 26, tileSize: 2,
    cost: (x, z) => !walkable(x, z) ? Infinity : road(x, z) ? 8 : 1
  });
  const fixture = {
    tileTypeAt: (x, z) => road(x, z) ? 'road' : 'sidewalk',
    getMovementGroundHeight: height,
    _viaductOpening: clearance,
    _navigationCollisions: { colliders: barriers.map(box => ({ box })) }
  };
  return { gps, fixture };
}

test('en la calle completa evita la caja girada, sin rehacer el plan por un cambio lejano ni recorrer los carros por cuadro', () => {
  const { gps, fixture } = districtFixture((x, z) => x >= 1 && x <= 32 && z >= 4 && z <= 9);
  const player = sedan(6, 16), obstacle = sedan(26, 16, Math.PI / 7);
  obstacle.position.y = 5;
  const far = sedan(35, 47), cars = [player, obstacle, far];
  let reads = 0;
  gps.setVehicleSource(fixture, () => player, () => { reads++; return cars; });
  const dest = { x: 54, z: 20 };
  for (let i = 0; i < 40; i++) gps.update(player.position, i);
  assert.equal(reads, 0);
  assert.ok(gps.setWaypoint(dest, player.position, 0));
  const initial = gps.route;
  assert.equal(reads, 1);
  assert.ok(initial[1].x > 26 && initial[1].z === 16, 'pasa por debajo del estacionado en otro piso');
  for (let i = 1; i < 1000; i += 5) assert.equal(gps.update(player.position, i), null);
  assert.equal(reads, 1);
  far.position.x++;
  assert.equal(gps.update(player.position, 1000), null);
  assert.equal(reads, 2);
  assert.equal(gps.route, initial);
  obstacle.position.y = 0;
  assert.equal(gps.update(player.position, 2000), 'replanned');
  assert.equal(reads, 3);
  assert.notEqual(gps.route, initial);
  assert.ok(gps.dropOff.x >= 50);
  sample(gps.route, (x, z) => assert.ok(distanceToCarBody({ x, z }, obstacle) > player.width / 2));
  assert.equal(gps.update(player.position, 3000), null);
  gps.clear();
  assert.equal(gps.update(player.position, 4000), null);
  assert.equal(reads, 4);
});

test('si el paso se ocupa, vuelve a abrirlo al despejarse, sin perder el marcador ni invalidar el mapa base', () => {
  const road = (x, z) => x >= 1 && x <= 32 && z >= 4 && z <= 9;
  const { gps, fixture } = districtFixture(road, { walkable: x => x !== 15 });
  const player = sedan(6, 16), transverse = sedan(30, 13, Math.PI / 2);
  transverse.length = 8;
  const cars = [player, transverse];
  gps.setVehicleSource(fixture, () => player, () => cars);
  const goal = { x: 54, z: 20, icon: '📍', name: 'Al otro lado' };
  assert.equal(gps.setWaypoint(goal, player.position, 0), false);
  const roads = gps._roads;
  assert.deepEqual(gps.serialize(), goal);
  assert.equal(gps.remainingDistance(player.position), null);
  assert.equal(gps.update(player.position, 1000), null);
  cars.pop();
  assert.equal(gps.update(player.position, 2000), 'replanned');
  assert.ok(gps.dropOff.x > 50);
  assert.equal(gps._roads, roads);
  cars.push(transverse);
  assert.equal(gps.update(player.position, 3000), 'replanned');
  assert.deepEqual(gps.route, []);
  transverse._disposed = true;
  assert.equal(gps.update(player.position, 4000), 'replanned');
  assert.ok(gps.dropOff.x > 50);
  assert.deepEqual(gps.serialize(), goal);
});

test('al cambiar de sedán excluye al nuevo conductor y cuenta al anterior desde el mismo cuadro', () => {
  const { gps, fixture } = districtFixture((x, z) => x >= 1 && x <= 32 && z >= 4 && z <= 9);
  const a = sedan(6, 16), b = sedan(24, 16);
  let current = a;
  gps.setVehicleSource(fixture, () => current, () => [a, b]);
  assert.ok(gps.setWaypoint({ x: 54, z: 20 }, a.position, 0));
  const roads = gps._roads;
  assert.equal(roads.parking.cars.length, 1);
  assert.equal(roads.parking.cars[0].x, 24);
  current = b;
  assert.equal(gps.update(b.position, 25), 'replanned');
  assert.equal(gps._roads, roads);
  assert.equal(roads.parking.cars.length, 1);
  assert.equal(roads.parking.cars[0].x, 6);
  assert.ok(gps.dropOff.x > 50);
  for (const values of [gps, roads, roads.parking, ...roads.parking.cars]) {
    assert.ok(!Object.values(values).includes(a) && !Object.values(values).includes(b));
  }
});

test('descarta la bajada si una puerta da a un escalón alto aunque la calzada esté libre', () => {
  const { gps, fixture } = districtFixture((x, z) => x >= 1 && x <= 32 && z >= 4 && z <= 9, {
    height: (x, z) => Math.abs(x - 54) < 3 && z > 19 ? .9 : 0
  });
  gps.setVehicleSource(fixture, () => car);
  assert.ok(gps.setWaypoint({ x: 54, z: 20 }, { x: 6, z: 16 }, 0));
  assert.ok(gps.dropOff.z < 16 || Math.abs(gps.dropOff.x - 54) >= 3);
});

test('por la puerta del pasajero también rodea y una salida sin obstáculos conserva la ruta peatonal', t => {
  const { gps, fixture } = districtFixture((x, z) => x >= 1 && x <= 32 && z >= 4 && z <= 9);
  gps.cost.fill(1); // El peatón cruza en línea recta sin buscar un paso más barato.
  const random = t.mock.method(Math, 'random');
  const vehicle = sedan(54, 18);
  let driver;
  gps.setVehicleSource(fixture, () => driver, () => [vehicle]);
  for (const side of [-1, 1]) {
    driver = vehicle;
    const to = { x: 54, z: 10 }, door = { x: 54, z: 18 + side * (car.width / 2 + .7) };
    const direct = gps.findPath(door, to);
    assert.ok(gps.setWaypoint(to, { x: 6, z: 16 }, 0));
    driver = null;
    assert.equal(gps.update(door, 50), 'replanned');
    if (side < 0) assert.deepEqual(gps.route, direct);
    else assert.ok(gps.route.length > direct.length);
    sample(gps.remainingRoute(door), (x, z) => assert.ok(distanceToCarBody({ x, z }, vehicle) > .38));
    assert.deepEqual(gps.findPath(door, to), direct, 'el rodeo de salida no se guarda en la red peatonal');
  }
  assert.equal(random.mock.callCount(), 0, 'la guía no altera el azar de las mentes o los eventos');
});

test('en una glorieta respeta la isla, los costados y las curvas sin circuitos de tráfico precalculados', () => {
  const ring = (x, z) => x >= 2 && x <= 30 && z >= 3 && z <= 23 && (x < 7 || x > 25 || z < 8 || z > 18);
  const { gps, fixture } = districtFixture(ring);
  gps.setVehicleSource(fixture, () => car);
  assert.ok(gps.setWaypoint({ x: 63, z: 24 }, { x: 8, z: 24 }));
  assert.ok(gps.route.length > 5);
  sample(gps.route, (x, z) => assert.ok(ring(Math.round(x / 2), Math.round(z / 2))));
  assert.ok(gps.dropOff.x > 50);
});

test('con pendiente continua llega por la calle y una losa a distinta cota no corta el paso inferior', () => {
  const lane = (x, z) => x >= 1 && x <= 32 && z >= 4 && z <= 9;
  const bridge = new THREE.Box3(new THREE.Vector3(28, 5, 0), new THREE.Vector3(30, 6, 26));
  const { gps, fixture } = districtFixture(lane, { barriers: [bridge], height: x => .1 * x });
  gps.setVehicleSource(fixture, () => car);
  assert.ok(gps.setWaypoint({ x: 54, z: 20 }, { x: 6, y: .6, z: 16 }));
  assert.ok(gps.dropOff.x > 50);
  sample(gps.route, (x, z) => assert.ok(lane(Math.round(x / 2), Math.round(z / 2))));
});

test('sin conexión por muro, escalón o gálibo insuficiente, guarda el destino sin mentir sobre el tramo en carro', () => {
  const lane = (x, z) => x >= 1 && x <= 32 && z >= 4 && z <= 9;
  const wall = new THREE.Box3(new THREE.Vector3(28, .01, 0), new THREE.Vector3(30, 6, 26));
  for (const obstruction of [
    { barriers: [wall] },
    { height: x => x < 30 ? 0 : 3 },
    { clearance: x => x >= 28 && x <= 30 ? 1.32 : Infinity }
  ]) {
    const { gps, fixture } = districtFixture(lane, { ...obstruction, walkable: x => x !== 15 });
    gps.setVehicleSource(fixture, () => car);
    const target = { x: 54, z: 20, icon: '📍', name: 'Al otro lado' };
    const pos = { x: 6, y: 0, z: 16 };
    let attempts = 0;
    const findPath = gps.findPath.bind(gps);
    gps.findPath = (...args) => { attempts++; return findPath(...args); };
    assert.equal(gps.setWaypoint(target, pos, 0), false);
    assert.deepEqual(gps.serialize(), target);
    assert.deepEqual(gps.route, []);
    assert.equal(gps.update(pos, 2000), null);
    assert.ok(attempts <= 4);
  }
});

test('una bajada en el punto de partida cuenta cero metros al volante y exige salir antes de llegar', () => {
  const gps = city.createGpsNavigation();
  let vehicle = car;
  gps.setVehicleSource(city, () => vehicle);
  const pos = { x: 108, z: 76 };
  assert.ok(gps.setWaypoint(pos, pos));
  assert.equal(gps.routeLength, 0);
  assert.equal(gps.remainingDistance(pos), 0);
  assert.deepEqual(gps.lookAhead(pos), pos);
  assert.equal(gps.update(pos), null);
  assert.ok(gps.waypoint);
  vehicle = null;
  assert.equal(gps.update(pos), 'arrived');
  assert.equal(gps.driving, false);
  assert.equal(gps.waypoint, null);
});

test('una ciudad sin red vial conserva el punto y recupera la ruta a pie al salir del carro', () => {
  const gps = new GpsNavigation({ width: 21, zMin: 0, zMax: 12, cost: () => 1 });
  let current = car;
  gps.setVehicleSource({}, () => current);
  const start = { x: 4, z: 10 }, goal = { x: 32, z: 18, name: 'Destino', icon: '📍' };
  assert.equal(gps.setWaypoint(goal, start, 0), false);
  assert.equal(gps.driving, true);
  assert.deepEqual(gps.serialize(), goal);
  assert.deepEqual(gps.remainingRoute(start), []);
  assert.equal(gps.update(start, 1500), null);
  current = null;
  assert.equal(gps.update(start, 1501), 'replanned');
  assert.equal(gps.driving, false);
  assert.deepEqual(gps.route.at(-1), { x: goal.x, z: goal.z });
  assert.equal(gps.update(goal, 1502), 'arrived');
});
