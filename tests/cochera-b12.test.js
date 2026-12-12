import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Bogota, BusService, CollisionSystem, TrafficSystem } from './helpers/traffic-world.js';

const { buildTransitTerminal, TERMINAL } = await import('../src/world/bogota/TransitTerminal.js');
const { buildTerminalEdge } = await import('../src/world/bogota/CityEdge.js');
const { southBusPathX } = await import('../src/world/bogota/Colpatria.js');
const { setArticulatedBusAssets } = await import('../src/world/bogota/ArticulatedBusRig.js');

function portal(t) {
  const city = new Bogota(), asphalt = new THREE.MeshStandardMaterial();
  const station = city.stationGroup = buildTransitTerminal({ asphalt });
  const route = city.getBusRoute();
  const north = new BusService(route), south = new BusService({ ...route, x: TERMINAL.southLane,
    startZ: route.endZ, endZ: route.startZ, pathX: southBusPathX });
  t.after(() => { north.dispose(); south.dispose(); station.userData.dispose(); asphalt.dispose(); });
  return { city, station, north, south };
}

test('los dos portones del B12 ocultan el bus al cerrar y dejan paso bajo techo sin abrir el borde jugable', t => {
  const { station, north, south } = portal(t);
  const detail = new THREE.MeshStandardMaterial();
  const border = buildTerminalEdge({ ...TERMINAL, z1: -4, lanes: [68.3, 81.7] }, { detail });
  t.after(() => { detail.dispose(); border.traverse(o => o.geometry?.dispose()); });
  const collisions = new CollisionSystem();
  collisions.colliders.push(...station.userData.colliders);
  const garage = station.cochera;
  const shutter = station.getObjectByName('Estación: doorFrame');
  const roof = station.getObjectByName('Estación: roof');
  assert.equal(roof.userData.rainCover, true);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1), 0, 26.5);
  for (const bus of [north, south]) {
    const x = bus.laneX;
    assert.ok(garage.z - bus.length / 2 > -96.84, 'cabe antes de la pared trasera');
    assert.ok(garage.z + bus.length / 2 < garage.portonZ, 'cabe detrás de la persiana');
    for (const open of [0, 1, 0]) {
      garage.mover(bus.direction, open);
      for (const side of [-1.55, 0, 1.55]) for (const y of [.18, .9, 1.6, 3.6]) {
        ray.ray.origin.set(x + side, y, -70);
        const first = ray.intersectObjects([station, border])[0];
        if (open) assert.equal(first, undefined, 'sin lámina ni barrera atravesando la boca');
        else assert.equal(first?.object.name, shutter.name, 'persiana opaca en todo el gálibo');
      }
      const p = collisions.resolveMove(new THREE.Vector3(x, .02, -71), new THREE.Vector3(0, 0, -8), .4);
      assert.ok(Math.abs(p.z + 72.9) < .001, 'el peatón sigue detrás del límite incluso con la persiana abierta');
    }
  }
  assert.ok(shutter.geometry.attributes.position.updateRanges.length <= 1);
});

test('la cochera libera la cebra al peatón y espera el frente del vehículo al volante sin enganchar un costado', t => {
  for (const hz of [30, 60, 120]) {
    const { north, south } = portal(t);
    const car = { position: new THREE.Vector3(66.8, .02, -58), length: 7.6, width: 2.3, group: new THREE.Group() };
    const driven = { player: car.position, drivenCar: car };
    for (let i = 0; i < hz * 12; i++) south.update(1 / hz, driven);
    assert.equal(south.speed, 0);
    assert.ok(Math.abs(south.position.z + south.length / 2 - (car.position.z - car.width / 2 - .8)) < .001);
    assert.equal(south.group.visible, true);
    assert.equal(south.depot.saliendo.apertura, 1);
    car.position.x = 64;
    const crossing = new THREE.Vector3(71.5, .02, -58);
    for (let i = 0; i < hz * 3; i++) south.update(1 / hz, { player: crossing });
    assert.equal(south.speed, 0);
    assert.ok(Math.abs(south.position.z + south.length / 2 - (crossing.z - .8)) < .001);
    for (let i = 0; i < hz * 12; i++) south.update(1 / hz, driven);
    assert.ok(south.servedStation, 'continúa sin depender de que el jugador deje de mirar');

    north.position.z = north.stationZ;
    car.position.set(80.42, .02, -26);
    car.group.rotation.y = Math.PI / 2;
    car.length = 4.4;
    car.width = 1.73;
    for (let i = 0; i < hz * 10; i++) north.update(1 / hz, driven);
    assert.ok(north.position.z < -43, 'el roce lateral deja arrancar al bus y despeja la salida del carro');
  }
});

test('en la ciudad construida ambos B12 hacen dos vueltas con tráfico, se detienen cuatro segundos y cruzan la cebra opacos', async t => {
  const scene = new THREE.Scene(), city = new Bogota(), collisions = new CollisionSystem();
  const spec = JSON.parse(readFileSync(new URL('../public/models/bus-articulado/bus.json', import.meta.url), 'utf8'));
  setArticulatedBusAssets({ spec });
  city.build(scene, collisions);
  let seed = 947;
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const traffic = new TrafficSystem(scene, city.getTrafficRoutes(), { random });
  t.after(() => { traffic.dispose(); city.dispose(scene); setArticulatedBusAssets(null); });
  const buses = city.busServices, garage = city.stationGroup.cochera;
  await Promise.all([...city.npcs.map(npc => npc.ready), ...buses.map(bus => bus.preloadModel())]);
  assert.equal(buses.length, 2);
  assert.equal(buses[0].endZ, garage.z);
  assert.equal(buses[1].startZ, garage.z);
  assert.equal(buses[1].group.visible, false);
  assert.equal(city.isWalkableAt(71.5, -80), false);
  for (const bus of buses) assert.ok(city.rainCover.heightAt(bus.laneX, garage.z) > 4.2);
  const positions = [garage.posicion, ...buses.map(bus => bus.group.getObjectByName('interior 0').geometry.attributes.position)];
  const versions = positions.map(() => -1);
  traffic.setBus(buses);
  traffic.signals = city.signals;
  const player = new THREE.Vector3(64, .02, -58);
  const state = buses.map(() => ({ laps: 0, dwell: 0, painted: false, through: false }));
  const dt = .05;
  for (let tick = 0; tick < 12000 && state.some(s => s.laps < 2); tick++) {
    city.signals.update(tick * dt);
    if (tick % 1800 === 0) for (const bus of buses) bus.setNight(!bus.night);
    buses.forEach((bus, i) => {
      const item = state[i], before = bus.position.z, v = bus.speed;
      const gate = bus.direction > 0 ? garage.saliendo : garage.entrando;
      bus.update(dt, { player, vehicles: traffic.vehicles });
      const z = bus.position.z, travel = (z - before) * bus.direction;
      assert.ok(bus.speed <= 5 + 1e-7 && bus.speed <= v + 1.1 * dt + 1e-7);
      if (travel < -1) {
        assert.equal(gate.apertura, 0, 'portón cerrado antes de cambiar el bus');
        assert.equal(bus.group.visible, false);
        assert.ok(item.painted && item.through);
        assert.ok(item.dwell >= 3.95 && item.dwell <= 4.1);
        item.laps++;
        item.dwell = 0;
        item.painted = item.through = false;
        return;
      }
      assert.ok(travel >= -1e-8 && travel < 5 * dt + 1e-7);
      if (bus.dwellRemaining > 0) {
        assert.equal(z, -30);
        assert.equal(bus.speed, 0);
        item.dwell += dt;
      }
      if (Math.abs(z - garage.portonZ) <= bus.length / 2) {
        assert.equal(gate.apertura, 1);
        item.through = true;
      }
      if (Math.abs(z + 58) <= bus.length / 2 + 1.15) item.painted = true;
      if (z < 0 && (z !== garage.z || gate.apertura > 0)) {
        assert.equal(bus.group.visible, true);
        for (const [material, base] of bus.materials) {
          assert.equal(material.opacity, base.opacity);
          assert.equal(material.transparent, base.transparent);
          assert.equal(material.depthWrite, base.depthWrite);
        }
      }
    });
    collisions.setVehicles([], buses);
    assert.equal(collisions.dynamicColliders.length, buses.filter(b => b.group.visible).length);
    positions.forEach((attribute, i) => {
      if (attribute.version === versions[i]) return;
      versions[i] = attribute.version;
      assert.ok(attribute.array.every(Number.isFinite), `posición inválida en ${i ? 'viajero' : 'persiana'} al paso ${tick}`);
    });
    traffic.update(dt, { player });
  }
  assert.ok(state.every(s => s.laps >= 2), JSON.stringify(state));
});
