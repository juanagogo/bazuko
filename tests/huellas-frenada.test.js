import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { HuellasFrenada } from '../src/systems/HuellasFrenada.js';
import { Bogota } from '../src/world/districts/Bogota.js';
import { viaductSurface } from '../src/world/bogota/ColpatriaViaduct.js';
import { alVolante, carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

function montaje(t) {
  const escena = new Scene(), huellas = new HuellasFrenada(escena);
  const barrio = { getMovementGroundHeight: () => 0, getGroundTypeAt: () => 'road' };
  const car = carroDePrueba();
  car.vehicle.asientosRuedas = () => [[1.46, -.68], [1.46, .68], [-1.2, -.76], [-1.2, .76]];
  const game = { input: entrada(0, 0, true), world: { active: barrio } };
  const sistema = { car, game, speed: 12, velocidadLateral: 0 };
  t.after(() => huellas.dispose());
  const paso = (dx = .2, dt = 1 / 60) => {
    if (sistema.car) sistema.car.position.x += dx;
    return huellas.update(dt, sistema);
  };
  return { escena, huellas, barrio, sistema, paso };
}

// Inspeccionar los cuadriláteros que realmente se envían a Three, incluso tras dar la vuelta a la reserva.
function tramos(huellas) {
  const g = huellas.malla?.geometry;
  if (!g) return [];
  const { start, count } = g.drawRange;
  return Array.from({ length: count / 6 }, (_, i) => {
    const k = g.index.getX(start + i * 6);
    return [0, 1, 2, 3].map(j => new Vector3().fromBufferAttribute(g.attributes.position, k + j));
  });
}

for (const fisica of [false, true]) {
  test('Espacio frena desde 54 km/h y deja la misma distancia a 30, 60 y 144 Hz con ' +
    (fisica ? 'Rapier' : 'manejo habitual'), async t => {
    let origen, largo;
    for (const hz of [30, 60, 144]) {
      const e = escenario(t, { opciones: { fisica } }), { huellas } = montaje(t);
      if (fisica) await alVolante(e);
      else subir(e);
      const actualizar = () => huellas.update(1 / hz, e.sistema);
      e.juego.input = entrada(1);
      manejar(e, 4, e.juego.input, hz, actualizar);
      assert.equal(huellas.malla, undefined, 'rodar sin perder adherencia no crea el lote');
      e.juego.input = entrada(0, 0, true);
      let sonido = 0;
      manejar(e, 2, e.juego.input, hz, tiempo => {
        sonido = actualizar();
        assert.ok(sonido >= 0 && sonido <= 1);
        if (tiempo > .05 && e.sistema.speed > 4) assert.ok(sonido > 0, 'sin cortes entre pasos de la física');
      });
      assert.equal(sonido, 0);
      const marcas = tramos(huellas).filter(([p]) => p.z < 0);
      const inicio = marcas[0][0].x, metros = marcas.at(-1)[2].x - inicio;
      assert.ok(metros > 4 && metros < 12);
      origen ??= inicio;
      largo ??= metros;
      assert.ok(Math.abs(inicio - origen) < .01 && Math.abs(metros - largo) <= .19);
    }
  });
}

test('el freno normal, rodar despacio y girar sin deslizar no marcan el piso. El deslizamiento lateral sí', t => {
  const { huellas, sistema, paso, barrio } = montaje(t);
  sistema.speed = 2.5;
  assert.equal(paso(), 0);
  sistema.speed = 12; sistema.velocidadLateral = 1;
  sistema.mandos = { giro: .13, freno: 1 };
  sistema.game.input = entrada(-1, 1);
  let consultas = 0;
  barrio.getMovementGroundHeight = () => { consultas++; return 0; };
  for (let i = 0; i < 15; i++) assert.equal(paso(), 0);
  assert.equal(consultas, 0);
  assert.equal(huellas.malla, undefined);
  sistema.speed = 0; sistema.velocidadLateral = 6;
  for (let i = 0; i < 12; i++) {
    sistema.car.position.z += .1;
    const nivel = paso(0);
    if (i > 0) assert.ok(nivel > .3 && nivel < 1);
  }
  const marcas = tramos(huellas);
  assert.ok(marcas.length > 8);
  for (const [a, b, c] of marcas) {
    assert.ok(Math.abs(a.x - b.x) > .14 && c.z > a.z, 'la banda sigue siendo ancha al patinar de costado');
  }
  sistema.velocidadLateral = 0;
  assert.equal(paso(), 0);
  assert.deepEqual(tramos(huellas), marcas, 'la goma depositada queda en su sitio');
});

test('cada cinta sigue el asiento de su rueda trasera en una curva y empata con su propio borde', t => {
  const { huellas, sistema, paso } = montaje(t);
  for (let i = 0; i <= 36; i++) {
    const h = i / 50;
    sistema.car.group.rotation.y = h;
    sistema.car.position.set(10 * Math.sin(h), 0, 10 * (Math.cos(h) - 1));
    paso(0);
  }
  const bandas = [[], []];
  for (const segmento of tramos(huellas)) {
    const [a, b, c] = segmento, centro = a.clone().lerp(b, .5);
    const radio = Math.hypot(centro.x, centro.z + 10);
    const lado = radio > 10 ? 1 : 0;
    assert.ok(Math.abs(radio - Math.hypot(10 + (lado ? .76 : -.76), 1.2)) < .01);
    assert.ok(Math.abs(a.distanceTo(b) - .2) < .001);
    assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).y > 0, 'cara superior');
    const anterior = bandas[lado].at(-1);
    if (anterior) assert.deepEqual(segmento.slice(0, 2), anterior.slice(2));
    bandas[lado].push(segmento);
  }
  assert.ok(bandas[1].length > bandas[0].length && bandas[0].length > 30);
  for (const banda of bandas) assert.ok(Math.abs(banda[0][0].x + 1.2) < .02);
});

test('la cota de cada borde coincide con la rampa, la calle inferior o el tablero sobre el lago de Bogotá', t => {
  const b = new Bogota();
  b.map = b._layout();
  for (const [z, arriba] of [[30, true], [30, false], [266, true]]) {
    const { huellas, sistema, paso } = montaje(t);
    sistema.game.world.active = b;
    sistema.car.position.set(74, arriba ? viaductSurface(74, z) : 0, z);
    const piso = (x, z) => arriba ? viaductSurface(x, z) : b.getMovementGroundHeight(x, z, 0);
    sistema.chasis = { vehiculo: {
      wheelIsInContact: i => i === 3,
      wheelContactPoint(_i, p) {
        const x = sistema.car.position.x - 1.2;
        return p.set(x, piso(x, z + .76), z + .76);
      }
    } };
    for (let i = 0; i < 15; i++) paso();
    const marcas = tramos(huellas);
    assert.ok(marcas.length > 12);
    for (const p of marcas.flat()) {
      assert.ok(p.z > z, 'la rueda en el aire no toca la calzada');
      const altura = p.y - piso(p.x, p.z);
      assert.ok(altura > 0 && altura < .01);
    }
  }
});

test('un charco entre cuadros, el agua del lago, las zonas verdes y el andén interrumpen cada banda', t => {
  const { huellas, paso, barrio } = montaje(t);
  barrio.streetPuddles = { surfaceAt: x => x > -.55 && x < -.35 ? 1 : 0 };
  barrio.getWaterInfo = x => x > .6 && x < .9 ? { surfaceY: .09 } : null;
  barrio.getGroundTypeAt = x => x > 2 && x < 2.4 ? 'grass' : x > 4.65 ? 'sidewalk' : 'road';
  paso(0);
  for (let i = 0; i < 6; i++) paso(1.2, .1);
  assert.equal(paso(), 0);
  const marcas = tramos(huellas);
  assert.ok(marcas.length > 10);
  for (const [a, , b] of marcas) {
    for (const [x, fin] of [[-.55, -.35], [.6, .9], [2, 2.4], [4.65, Infinity]]) {
      assert.ok(b.x <= x + 1e-5 || a.x >= fin - 1e-5, 'sin tramos sobre el intervalo que no admite huellas');
    }
  }
});

test('el sonido sigue el contacto lento entre dos tramos incluso en cuadros sin nuevo paso de física', t => {
  for (const hz of [30, 60, 144, 240]) for (const lateral of [true, false]) {
    const { sistema, paso } = montaje(t), rapidez = lateral ? 3.4 : 4.1;
    sistema.game.input = entrada(0, 0, !lateral);
    sistema.speed = lateral ? 0 : rapidez;
    sistema.velocidadLateral = lateral ? rapidez : 0;
    for (let i = 0; i <= hz; i++) {
      const ticks = Math.floor(i / hz * 60);
      sistema.car.position[lateral ? 'z' : 'x'] = rapidez * ticks / 60;
      assert.equal(paso(0, 1 / hz) > 0, ticks > 0, 'sonido a ' + hz + ' Hz en cuadro ' + i);
    }
    assert.equal(paso(0, .04), 0, 'sin desplazamiento real termina el sonido');
  }
});

test('la lluvia aclara el caucho a cielo abierto y conserva el tono en la calle bajo el viaducto', t => {
  const { sistema, paso, huellas, barrio } = montaje(t);
  const alfa = () => {
    huellas.reset();
    paso(0); paso(); paso();
    const g = huellas.malla.geometry;
    return g.attributes.color.getW(2);
  };
  const seco = alfa();
  sistema.game.weather = { wetness: 1 };
  const mojado = alfa();
  assert.ok(mojado > 0 && mojado < seco * .65);
  barrio.rainCover = { heightAt: () => 7.82 };
  assert.equal(alfa(), seco);
  sistema.game.world.active = { ...barrio };
  assert.equal(paso(), 0);
  assert.equal(huellas.malla.visible, false, 'el distrito nuevo no hereda marcas del anterior');
});

test('una sola malla limitada, sin alterar el azar, se desvanece al bajarse y libera todos sus recursos', t => {
  const { sistema, paso, huellas, escena } = montaje(t);
  const otro = carroDePrueba();
  let sorteos = 0;
  t.mock.method(Math, 'random', () => { sorteos++; return .2; });
  paso(0);
  assert.equal(escena.children.length, 0);
  paso();
  const { geometry: g, material } = huellas.malla;
  assert.equal(material.depthWrite, false);
  assert.ok(huellas.malla.renderOrder > -3 && huellas.malla.renderOrder < -2);
  assert.equal(g.groups.length, 0);
  const buffers = [g.index, ...Object.values(g.attributes)].map(a => a.array);
  assert.ok(buffers.reduce((n, a) => n + a.byteLength, material.map.image.data.byteLength) < 65536);
  for (let i = 0; i < 560; i++) paso();
  assert.equal(sorteos, 0);
  assert.equal(escena.children.length, 1);
  assert.ok(g.drawRange.start > 0 && g.drawRange.start + g.drawRange.count <= g.index.count);
  assert.equal(g.drawRange.count, g.attributes.position.count / 4 * 6);
  assert.ok(tramos(huellas).every(([a]) => a.x > 70), 'se conservan los metros más recientes al dar la vuelta');
  assert.ok(huellas.malla.frustumCulled);
  assert.ok(tramos(huellas).flat().every(p => g.boundingSphere.distanceToPoint(p) < .0001));
  const k = g.index.getX(g.drawRange.start), alfa = g.attributes.color.getW(k);
  assert.ok(alfa > .4);
  sistema.car = null;
  assert.equal(paso(0, 0), 0);
  assert.equal(g.attributes.color.getW(k), alfa);
  assert.equal(paso(0, 8.5), 0);
  assert.ok(g.attributes.color.getW(k) < alfa && g.attributes.color.getW(k) > 0);
  paso(0, 5);
  assert.equal(g.drawRange.count, 0);
  assert.equal(huellas.malla.visible, false);
  sistema.car = otro;
  paso(); paso();
  assert.ok(huellas.malla.visible);
  huellas.reset();
  assert.equal(g.drawRange.count, 0);
  assert.equal(paso(), 0);
  assert.ok(paso() > 0);
  assert.equal(huellas.malla.geometry, g);
  [g.index, ...Object.values(g.attributes)].forEach((a, i) => assert.equal(a.array, buffers[i]));
  let liberados = 0;
  for (const recurso of [g, material, material.map]) recurso.addEventListener('dispose', () => liberados++);
  huellas.dispose(); huellas.dispose();
  assert.equal(paso(), 0);
  assert.equal(liberados, 3);
  assert.equal(escena.children.length, 0);
});

test('teletransportar, cambiar de vehículo, levantar el freno o perder una rueda no une dos derrapes', t => {
  const { sistema, paso, huellas } = montaje(t);
  paso(0); paso();
  assert.equal(paso(70), 0);
  assert.ok(paso() > 0);
  sistema.car = carroDePrueba({ x: 70.7 });
  assert.equal(paso(0), 0);
  assert.ok(paso() > 0);
  sistema.transition = { kind: 'exit' };
  assert.equal(paso(), 0);
  sistema.transition = null;
  assert.equal(paso(), 0);
  assert.ok(paso() > 0);
  sistema.game.input = entrada();
  assert.equal(paso(), 0);
  let contacto = false;
  sistema.game.input = entrada(0, 0, true);
  sistema.chasis = { vehiculo: {
    wheelIsInContact: () => contacto,
    wheelContactPoint: (i, p) => p.set(sistema.car.position.x - 1.2, 0, i === 2 ? -.7 : .7)
  } };
  assert.equal(paso(), 0);
  contacto = true;
  assert.equal(paso(), 0);
  assert.ok(paso() > 0);
  contacto = false;
  assert.equal(paso(), 0);
  for (const [a, , b] of tramos(huellas)) assert.ok(a.distanceTo(b) < .21 && (b.x < 1 || a.x > 65));
});
