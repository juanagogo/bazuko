import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import * as details from '../src/world/bogota/mobiliarioDenso.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { reactionClear } from '../src/entities/npc/room.js';
import { AVOID } from '../src/entities/npc/steering.js';
import { TILE_SIZE } from '../src/utils/constants.js';

// Captura el mismo plan que dibuja la calle para comparar las reservas con las piezas presentes.
let pieces;
mock.module('../src/world/bogota/mobiliarioDenso.js', { namedExports: {
  ...details,
  addMobiliarioDenso(...args) {
    const plan = details.addMobiliarioDenso(...args);
    pieces = plan.piezas;
    return plan;
  }
} });
const { Bogota } = await import('../src/world/districts/Bogota.js');
const { addStreetDetails } = await import('../src/world/bogota/StreetDetails.js');
const { activateSunField } = await import('../src/world/bogota/SunField.js');

test('al retroceder respeta las canecas dobles y bolsas que se dibujaron sin ocupar el carril, la cebra ni el paso del andén', t => {
  const city = new Bogota(), collisions = new CollisionSystem();
  t.after(() => activateSunField(null));
  city.map = city._layout();
  Object.assign(city, { props: [], treePlan: [], vegetationPlan: { clusters: [] }, vendors: [], fireBarrels: [],
    signals: { poles: [] }, renderSectors: [], isNearReserved: () => false, buildingVisibility: { buildings: [] }, groundMaterials: {} });
  addStreetDetails(city, collisions);
  const rules = city._pedestrianRules(), found = new Set(), sides = new Set();
  const near = (x, y) => Math.abs(x - y) < 1e-6;
  const walker = { position: { x: 0, y: .12, z: 0 }, collisions, isWalkable: () => true };
  for (const { clase, x, z, dx, dz, tx, tz } of pieces) {
    if (clase !== 'caneca' && clase !== 'bolsas') continue;
    const { medio, fondo } = details.HUELLA[clase];
    const rx = dx ? fondo : medio, rz = dx ? medio : fondo;
    const boxes = collisions.queryFallObstacles(x, z, x, z).filter(({ box: { min, max } }) =>
      near(min.x, x - rx) && near(max.x, x + rx) && near(min.z, z - rz) && near(max.z, z + rz));
    assert.equal(boxes.length, 1, `${clase} en ${x}, ${z}`);
    const entry = boxes[0];
    assert.equal(entry.contactRadius, undefined, 'solo reserva espacio de reacción');
    assert.ok(near(entry.box.min.y, .12) && near(entry.box.max.y, clase === 'caneca' ? 1.2 : .58));
    assert.equal(city.map[tz][tx], 'sidewalk');
    assert.ok(!rules.isCrossing(tx + dx, tz + dz));
    const curb = (x - tx * TILE_SIZE) * dx + (z - tz * TILE_SIZE) * dz;
    assert.ok(curb + fondo < TILE_SIZE / 2 && curb - fondo > AVOID.body);
    walker.position.x = tx * TILE_SIZE; walker.position.z = tz * TILE_SIZE;
    assert.equal(reactionClear(walker, .56 * dx, .56 * dz, AVOID.body), false);
    found.add(entry); sides.add(`${clase} ${dx ? 'X' : 'Z'}`);
  }
  assert.equal(sides.size, 4);
  const all = collisions.queryFallObstacles(0, 0, city.width * TILE_SIZE, city.height * TILE_SIZE);
  const matching = all.filter(({ box: { min, max } }) => {
    const w = max.x - min.x, d = max.z - min.z;
    return near(Math.min(w, d), .36) && (near(Math.max(w, d), .8) || near(Math.max(w, d), 1.8));
  });
  assert.ok(found.size > 12);
  assert.equal(matching.length, found.size, 'ningún volumen donde faltó la pieza');
  assert.equal(collisions.colliders.length, 0, 'no se añaden muros a la circulación normal');
});
