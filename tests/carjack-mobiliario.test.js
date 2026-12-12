import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { buildColpatriaViaduct, viaductSurface } from '../src/world/bogota/ColpatriaViaduct.js';
import { Bogota, Car, CollisionSystem } from './helpers/traffic-world.js';
import { carroDePrueba, completarTransicion, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

test('el sedán se detiene contra el urapán, el farol y el semáforo de Bogotá, y conserva el carril libre', async t => {
  const scene = new Scene(), city = new Bogota({ seed: 275 }), collisions = new CollisionSystem();
  city.build(scene, collisions);
  await Promise.all(city.npcs.map(npc => npc.ready));
  t.after(() => city.dispose(scene));

  const pole = city.streetPoles.find(p => Math.hypot(p.x - 271.82, p.z - 35.42) < .01);
  assert.ok(pole);
  const cases = [
    { name: 'urapán de Calle 7', x: 336, z: 184, degrees: 20 },
    { name: 'farol', x: 26, z: 18, degrees: 75 },
    { name: 'semáforo visible', x: 25.5, z: 24.5, degrees: 20 },
    { name: 'poste de la red eléctrica', x: pole.x, z: pole.z, degrees: 0 },
    { name: 'carril junto al farol', x: 26, z: 18, degrees: 75, clearance: .04 },
    { name: 'calzada sin semáforo', x: 125.5, z: 142.5, degrees: -90, openRoad: true }
  ];
  for (const { name, x, z, degrees, clearance, openRoad } of cases) await t.test(name, t => {
    const heading = degrees * Math.PI / 180;
    const forward = new Vector3(Math.cos(heading), 0, -Math.sin(heading));
    const side = new Vector3(-forward.z, 0, forward.x);
    const center = new Vector3(x, city.getMovementGroundHeight(x, z, 0), z);
    const posts = collisions.queryFallObstacles(x, z, x, z).filter(({ box, contactRadius }) =>
      contactRadius > 0 && box.containsPoint(new Vector3(x, center.y + .85, z)));
    if (openRoad) {
      assert.ok(city.signals.poles.some(p => p.x === x && p.z === z && p.onRoadway));
      assert.equal(posts.length, 0);
    } else {
      assert.equal(posts.length, 1, name);
      posts[0].box.getCenter(center);
    }
    for (const hz of [30, 60, 120]) {
      const start = center.clone().addScaledVector(forward, -16);
      start.y = city.getMovementGroundHeight(start.x, start.z, 0);
      const car = new Car(scene, start, heading, { kind: 'carro', model: 'sedanPopular', variant: 3 });
      t.after(() => car.dispose());
      if (clearance) car.position.addScaledVector(side, -(car.width / 2 + posts[0].contactRadius + clearance));
      const e = escenario(t, { carro: car, opciones: { fisica: false } });
      e.juego.world.active = city;
      e.juego.collisions = collisions;
      collisions.setVehicles([car]);
      subir(e);
      let nearest = -Infinity;
      manejar(e, 2.8, entrada(1), hz, () => {
        nearest = Math.max(nearest, (car.position.x - center.x) * forward.x + (car.position.z - center.z) * forward.z);
      });
      const impacts = e.avisos.filter(texto => texto === '¡Me estrellé!').length;
      const label = name + ' a ' + hz + ' Hz, avance ' + nearest;
      if (clearance || openRoad) {
        assert.ok(nearest > 8 && e.sistema.speed > 14, label);
        assert.equal(impacts, 0, label);
        assert.equal(e.juego.stats.salud, 100, label);
      } else {
        const gap = -nearest - car.length / 2 - posts[0].contactRadius;
        assert.ok(gap >= -1e-6 && gap < .03, label);
        assert.equal(impacts, 1, label);
        assert.ok(e.juego.stats.salud < 100, label);
      }
    }
  });
});

test('al girar la esquina de la carrocería solo toca el radio real del poste a la altura del carro', t => {
  const { sistema, carro, juego } = escenario(t, { opciones: { fisica: false } });
  sistema.car = carro;
  const radius = .2;
  juego.collisions.addFallObstacle(-radius, -radius, radius, radius, 0, 4, radius);
  juego.collisions.addFallObstacle(-4, -4, 4, 4, 0, 10); // Volumen reservado para caer.
  const heading = .61, forward = new Vector3(Math.cos(heading), 0, -Math.sin(heading));
  const side = new Vector3(-forward.z, 0, forward.x), normal = new Vector3();
  const atCorner = (distance, y) => {
    const x = -(carro.length / 2 + distance), z = -(carro.width / 2 + distance);
    return sistema._bodyOverlap(forward.x * x + side.x * z, forward.z * x + side.z * z, y, heading, false, normal);
  };
  assert.equal(atCorner(.16, 0), 0, 'cabe por la esquina del cuadrado que encierra el poste');
  assert.ok(Math.abs(atCorner(.1, 0) - (radius - Math.SQRT2 * .1)) < 1e-8);
  assert.ok(normal.dot(forward) < -.70 && normal.dot(side) < -.70, 'el radio aparta la esquina en diagonal');
  assert.equal(atCorner(.1, 4), 0, 'el tablero pasa sobre el poste y dentro de la reserva de caída');
  assert.equal(atCorner(.1, -2), 0, 'el techo pasa por debajo del fuste');
  // En el mismo sitio un cambio de rumbo acerca la punta al poste.
  const x = -forward.x * (carro.length / 2) - side.x * (carro.width / 2 + radius + .03);
  const z = -forward.z * (carro.length / 2) - side.z * (carro.width / 2 + radius + .03);
  assert.equal(sistema._bodyOverlap(x, z, 0, heading), 0);
  assert.ok(sistema._bodyOverlap(x, z, 0, heading - .04) > 0);
});

test('al bajar de un carro estacionado junto a un poste los pies salen por el lado libre en todo el paso', t => {
  for (const centerZ of [-1.6, -1.04]) {
    const e = escenario(t, { opciones: { fisica: false }, suelo: (_x, z) => z > 1 ? .12 : 0 });
    subir(e);
    const radius = .1;
    e.juego.collisions.addFallObstacle(-radius, centerZ - radius, radius, centerZ + radius, 0, 3, radius);
    assert.ok(e.sistema.exit());
    assert.ok(e.juego.player.position.z > 0, 'el primer paso evita el poste situado en Z ' + centerZ);
    completarTransicion(e);
    assert.ok(e.juego.player.position.z > e.carro.width / 2);
    assert.equal(e.juego.player.position.y, .12, 'sube el bordillo por ese lado');
  }
});

test('al bajar en el borde del viaducto elige el lado del tablero o sigue al volante si está ocupado', t => {
  const city = new Bogota(), streets = new CollisionSystem();
  city.map = city._layout();
  city._buildCollisions(city.map, streets);
  buildColpatriaViaduct(city.map, { collisions: streets });
  const x = 80.75, z = 60, deck = viaductSurface(75, z);
  for (const occupied of [false, true]) {
    const car = carroDePrueba({ x: 75, y: deck, z, rumbo: -Math.PI / 2, largo: 4.35, ancho: 1.73 });
    const e = escenario(t, { carro: car, estaticas: streets.colliders, opciones: { fisica: false } });
    e.juego.world.active = city;
    subir(e);
    car.position.x = x;
    const side = car.width / 2 + .7, end = car.length / 2 + .7;
    assert.equal(e.sistema._bodyOverlap(x, z, deck, car.group.rotation.y), 0);
    assert.equal(city.getMovementGroundHeight(x + side, z, deck), 0, 'el lado izquierdo da a la calle inferior');
    if (occupied) {
      for (const [px, pz] of [[x - side, z], [x, z + end], [x, z - end]]) {
        e.juego.collisions.addFallObstacle(px - .1, pz - .1, px + .1, pz + .1, deck, deck + 2, .1);
      }
    }
    assert.equal(e.sistema.exit(), !occupied);
    if (occupied) assert.equal(e.sistema.car, car);
    else {
      completarTransicion(e);
      assert.ok(Math.abs(e.juego.player.position.x - (x - side)) < 1e-6);
      assert.equal(e.juego.player.position.y, deck);
    }
  }
});
