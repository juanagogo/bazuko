import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Bogota } from '../src/world/districts/Bogota.js';
import { ContactShadows } from '../src/core/ContactShadows.js';
import { setArticulatedBusAssets } from '../src/world/bogota/ArticulatedBusRig.js';
import { BUS_DOOR_WIDTH, busGeometry, busTriangleCount } from '../src/world/bogota/BusBody.js';
import { BusService } from '../src/world/bogota/BusService.js';
import { southBusPathX } from '../src/world/bogota/Colpatria.js';
import { buildTransitTerminal, TERMINAL, terminalGroundHeight } from '../src/world/bogota/TransitTerminal.js';
import { viajeroB12 } from '../src/world/bogota/ViajeroB12.js';

const spec = JSON.parse(readFileSync(new URL('../public/models/bus-articulado/bus.json', import.meta.url), 'utf8'));
setArticulatedBusAssets({ spec });
after(() => setArticulatedBusAssets(null));

async function parada(t) {
  const ruta = new Bogota().getBusRoute();
  const piso = new THREE.MeshStandardMaterial();
  const portal = buildTransitTerminal({ asphalt: piso });
  const norte = new BusService(ruta);
  const sur = new BusService({ ...ruta, x: TERMINAL.southLane, startZ: ruta.endZ, endZ: ruta.startZ, pathX: southBusPathX });
  norte.relevo = portal.relevos.norte;
  sur.relevo = portal.relevos.sur;
  await Promise.all([norte.preloadModel(), sur.preloadModel()]);
  t.after(() => { norte.dispose(); sur.dispose(); portal.userData.dispose(); piso.dispose(); });
  return [norte, sur];
}

function llegar(bus, player) {
  bus.position.z = bus.stationZ;
  bus.speed = 0;
  bus.servedStation = false;
  bus.update(.001, { player });
  assert.equal(bus.dwellRemaining, 4);
  assert.equal(bus.doorOpen, 0);
}

// Observa las dos mallas efectivamente dibujadas en el marco de la puerta.
// No presupone en qué instante cambia la figura de una malla a la otra.
function viajeros(bus) {
  const r = bus.relevo;
  bus.group.updateMatrixWorld(true);
  const cuenta = r.interior.attributes.position.count - r.inicioBus;
  return [[r.interior.attributes, r.inicioBus, bus.rig.flips[0].matrixWorld], [r.anden, r.inicio]].map(([atributos, inicio, mundo]) => {
    const puntos = [];
    for (let i = inicio; i < inicio + cuenta; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(atributos.position, i);
      if (mundo) p.applyMatrix4(mundo);
      p.x = (p.x - bus.laneX) * bus.direction;
      p.z = (p.z - r.z) * bus.direction;
      puntos.push(p);
    }
    const ropa = atributos.color.array.slice(inicio * 3, (inicio + cuenta) * 3);
    return { puntos, ropa, limites: new THREE.Box3().setFromPoints(puntos) };
  });
}

test('los dos servicios aíslan su ocupante, conservan el resto del modelo y aprovechan los lotes existentes', async t => {
  const [norte, sur] = await parada(t);
  const base = busGeometry(spec).sections;
  assert.notEqual(norte.relevo.interior, sur.relevo.interior);
  assert.equal(norte.relevo.anden, sur.relevo.anden);
  assert.ok(busTriangleCount(spec) <= 30000);
  const molde = viajeroB12(0).kit;
  for (let i = 1; i < 6; i++) {
    const otro = viajeroB12(i).kit;
    assert.equal(otro.vertexCount, molde.vertexCount);
    assert.deepEqual(otro.indices, molde.indices);
  }
  for (const bus of [norte, sur]) {
    const mallas = [];
    bus.rig.root.traverse(o => { if (o.isMesh) mallas.push(o); });
    assert.equal(mallas.length, 24);
    assert.notEqual(bus.relevo.interior, base[0].interior);
    assert.equal(bus.rig.flips[1].getObjectByName('interior 1').geometry, base[1].interior);
    assert.equal(bus.rig.flips[0].getObjectByName('paint 0').geometry, base[0].paint);
  }
  const antes = viajeros(sur);
  llegar(norte);
  for (let i = 0; i < 8; i++) norte.update(.5);
  assert.deepEqual(viajeros(sur), antes);
});

test('por ambos costados salen y entran sin duplicarse, atravesar marcos, flotar ni cambiar de ropa a la vista', async t => {
  for (const bus of await parada(t)) {
    for (let vuelta = 0; vuelta < 3; vuelta++) {
      llegar(bus);
      const original = viajeros(bus);
      assert.notDeepEqual(original[0].ropa, original[1].ropa);
      const lado = Math.sign(original[0].limites.min.z);
      let anteriores = original, cambios = 0, invertido = false, cruce = false;
      for (let cuadro = 1; cuadro <= 241; cuadro++) {
        bus.update(1 / 60);
        const ahora = viajeros(bus);
        const cambia = ahora[0].ropa[0] === original[1].ropa[0] && ahora[0].ropa[1] === original[1].ropa[1];
        if (cambia !== invertido) cambios++;
        invertido = cambia;
        if (invertido) ahora.reverse();
        for (const [i, persona] of ahora.entries()) {
          const { limites, puntos, ropa } = persona;
          assert.deepEqual(ropa, original[i].ropa);
          assert.ok(Math.abs(limites.min.y - TERMINAL.platformY) < .004);
          assert.ok(limites.max.x < 2.61, 'queda libre el centro del andén');
          for (let j = 0; j < puntos.length; j++) {
            const p = puntos[j];
            assert.ok(p.distanceToSquared(anteriores[i].puntos[j]) < .08 ** 2, 'la misma persona cruza sin saltos');
            if (p.x < 1.16 || p.x > 1.72) continue;
            cruce = true;
            assert.equal(bus.doorOpen, 1);
            assert.equal(bus.speed, 0);
            assert.ok(Math.abs(p.z) < BUS_DOOR_WIDTH / 2 - .045);
          }
        }
        const [a, b] = ahora.map(o => o.limites);
        assert.ok(lado > 0 ? a.min.z > b.max.z : b.min.z > a.max.z, 'se dejan pasar');
        anteriores = ahora;
      }
      assert.ok(cruce);
      assert.equal(cambios, 1);
      assert.equal(bus.doorOpen, 0);
      assert.ok(anteriores[0].limites.min.x > 1.8 && anteriores[1].limites.max.x < 1.1);
      const espera = viajeros(bus)[1].ropa;
      bus.relevo.siguienteBus();
      assert.deepEqual(viajeros(bus)[1].ropa, espera, 'la llegada del siguiente bus conserva a quien espera');
    }
  }
});

test('si el jugador ocupa el vano nadie intenta cruzarlo ni retrasa la salida', async t => {
  for (const bus of await parada(t)) {
    const jugador = new THREE.Vector3(bus.laneX + bus.direction * 2.26, TERMINAL.platformY, bus.relevo.z);
    llegar(bus, jugador);
    const antes = viajeros(bus);
    for (let i = 0; i < 16; i++) {
      bus.update(.25, { player: jugador });
      const [dentro, fuera] = viajeros(bus);
      assert.deepEqual(dentro.ropa, antes[0].ropa);
      assert.deepEqual(fuera.ropa, antes[1].ropa);
      assert.ok(dentro.limites.max.x < 1.1 && fuera.limites.min.x > 1.8);
    }
    bus.update(.25);
    assert.equal(bus.doorOpen, 0);
    assert.ok(bus.speed > 0);
  }
});

test('quien pisa la isla se apoya allí incluso con el bus lejos y comparte el límite de sombras con el jugador', async t => {
  const buses = await parada(t);
  const frame = {
    vehicles: buses.map(vehicle => ({ vehicle, forwardAxis: 'z' })), groundHeight: terminalGroundHeight,
    camera: { position: new THREE.Vector3(75, 2, -30) }
  };
  const sombras = new ContactShadows(new THREE.Scene());
  const pocas = new ContactShadows(new THREE.Scene(), { capacity: 1 });
  t.after(() => { sombras.dispose(); pocas.dispose(); });
  sombras.update(frame);
  assert.equal(sombras.actors.count, 6, 'dos sombras de cuerpo y cuatro suelas');
  const matriz = new THREE.Matrix4();
  for (let i = 0; i < sombras.actors.count; i++) {
    sombras.actors.getMatrixAt(i, matriz);
    assert.ok(Math.abs(matriz.elements[13] - TERMINAL.platformY) < .025);
  }
  const player = { position: new THREE.Vector3(75, TERMINAL.platformY, -30) };
  for (const bus of buses) llegar(bus);
  for (let paso = 0; paso < 16; paso++) {
    for (const bus of buses) bus.update(.25, { player });
    pocas.update({ ...frame, player });
    assert.equal(pocas.actors.count, 1);
    assert.equal(pocas.vehicles.count, 0);
    pocas.actors.getMatrixAt(0, matriz);
    assert.equal(matriz.elements[12], player.position.x);
  }
});
