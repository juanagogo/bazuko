import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Triangle, Vector3 } from 'three';
import { CAR_MODELS, LAMP } from '../src/world/bogota/carModels.js';
import { proyectarHazJugador } from '../src/world/bogota/carBeam.js';

globalThis.window ??= new EventTarget();
const { Car } = await import('../src/entities/Car.js');
const flota = Object.keys(CAR_MODELS);

function crear(t, model, traffic = true) {
  const kind = model === 'todoterrenoPatrulla' ? 'police' : model === 'buseta' ? 'buseta' : 'carro';
  const carro = new Car(new Scene(), new Vector3(), 0, { kind, model, traffic, variant: 5 });
  t.after(() => carro.dispose());
  return carro;
}

const impacto = (carro, sentido = 1, v = 0, ancho = carro.width) =>
  ({ u: sentido * carro.length / 2, v, a: -sentido, b: 0, ancho });
const luces = carro => carro.vehicle.beam.material.userData.lucesActivas.toArray();
const fisuras = carro => carro.group.getObjectsByProperty('name', 'Fisuras del vidrio');

test('el capó abollado mantiene continuo el reflejo a ambos lados de las costuras del modelo', t => {
  for (const model of flota) {
    const carro = crear(t, model), chapa = carro.vehicle.bodyVisual;
    const original = chapa.geometry.attributes;
    carro.recibirChoque(impacto(carro), 1);
    const { position, normal } = chapa.geometry.attributes;
    const gemelos = new Map();
    let pares = 0;
    for (let i = 0; i < position.count; i++) {
      const n = new Vector3().fromBufferAttribute(normal, i);
      assert.ok(Math.abs(n.lengthSq() - 1) < 1e-5, model + ' normal ' + i);
      if (original.position.getX(i) === position.getX(i)) continue;
      const p = new Vector3().fromBufferAttribute(original.position, i);
      const antes = new Vector3().fromBufferAttribute(original.normal, i);
      const clave = p.toArray().join() + '/' + antes.toArray().join();
      if (gemelos.has(clave)) {
        assert.ok(n.equals(gemelos.get(clave)), model + ' costura ' + i);
        pares++;
      } else gemelos.set(clave, n);
    }
    assert.ok(pares > 0, model);
  }
});

test('al romper cada faro o stop se apagan la óptica completa, el halo y su lado del pavimento', t => {
  for (const model of flota) {
    const carro = crear(t, model), v = carro.vehicle;
    const opticas = v.group.getObjectByName('Lámparas y placas');
    const base = opticas.geometry, { lamp, position } = base.attributes;
    const halo = v.flares[0], origen = halo.geometry.attributes;
    carro.setNight(true);
    for (const sentido of [1, -1]) for (const lado of [-1, 1]) {
      const canal = sentido > 0 ? LAMP.HEAD : LAMP.TAIL;
      const indice = (sentido > 0 ? 0 : 2) + (lado > 0 ? 1 : 0);
      const z = origen.position.getZ(sentido > 0 ? 0 : 4) * lado;
      carro.recibirChoque(impacto(carro, sentido, z, 0), 1);
      const activas = [1, 1, 1, 1];
      activas[indice] = 0;
      assert.deepEqual(luces(carro), activas, model);
      const { corner } = halo.geometry.attributes;
      for (let i = 0; i < corner.count; i++) {
        const rota = origen.facing.getX(i) === sentido && origen.position.getZ(i) * lado > 0;
        assert.equal(corner.getX(i) === 0 && corner.getY(i) === 0, rota, model);
      }
      const nuevas = opticas.geometry.attributes.lamp;
      for (let i = 0; i < lamp.count; i++) {
        const antes = lamp.getX(i);
        if (antes === LAMP.LEFT || antes === LAMP.RIGHT) continue;
        const rota = antes === canal && position.getZ(i) * lado > .2;
        assert.equal(nuevas.getX(i), rota ? LAMP.OFF : antes, model + ' óptica ' + i);
      }
      assert.ok(carro.reparar());
      assert.equal(opticas.geometry, base);
      assert.deepEqual(luces(carro), [1, 1, 1, 1]);
    }
  }
});

function sobreVidrio(punto, vidrio, sentido) {
  const { position, uv } = vidrio.attributes, indices = vidrio.index.array;
  const cara = new Triangle(), cerca = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    if (uv.getX(indices[i]) * sentido < .5) continue;
    cara.a.fromBufferAttribute(position, indices[i]);
    cara.b.fromBufferAttribute(position, indices[i + 1]);
    cara.c.fromBufferAttribute(position, indices[i + 2]);
    if (cara.closestPointToPoint(punto, cerca).distanceTo(punto) < 1e-5) return true;
  }
  return false;
}

test('una fisura por vidrio sigue sus triángulos, se libera al reparar y no aparece en las puertas ciegas', t => {
  for (const model of flota) {
    const carro = crear(t, model), vecino = crear(t, model);
    const vidrio = carro.vehicle.group.getObjectByName('Vidrios'), base = vidrio.geometry;
    const original = base.attributes.position.array.slice();
    for (const sentido of [1, -1]) {
      const golpe = impacto(carro, sentido);
      carro.recibirChoque(golpe, .8);
      carro.recibirChoque(golpe, 1);
    }
    const marcas = fisuras(carro);
    assert.equal(marcas.length, CAR_MODELS[model].backlight ? 2 : 1, model);
    assert.equal(fisuras(vecino).length, 0);
    assert.deepEqual(base.attributes.position.array, original);
    let liberados = 0;
    for (const [indice, marca] of marcas.entries()) {
      assert.equal(marca.parent, vidrio);
      const p = marca.geometry.attributes.position;
      assert.ok(p.count > 20 && p.array.every(Number.isFinite));
      for (let i = 0; i < p.count; i += 17) {
        assert.ok(sobreVidrio(new Vector3().fromBufferAttribute(p, i), vidrio.geometry, indice ? -1 : 1), model);
      }
      for (const recurso of [marca.geometry, marca.material]) recurso.addEventListener('dispose', () => liberados++);
    }
    assert.ok(carro.reparar());
    assert.equal(vidrio.geometry, base);
    assert.equal(fisuras(carro).length, 0);
    carro.dispose();
    assert.equal(liberados, 2 * marcas.length, model);
  }
});

test('un golpe de puerta solo copia las piezas afectadas y conserva las ópticas compartidas', t => {
  const carro = crear(t, 'sedanNoventero', false), v = carro.vehicle;
  const piezas = [v.bodyVisual, v.trimMesh, v.group.getObjectByName('Lámparas y placas'), v.flares[0]];
  const [chapa, moldura, faros, halo] = piezas.map(malla => malla.geometry);
  carro.recibirChoque({ u: 0, v: carro.width / 2, a: 0, b: -1, ancho: 0 }, .35);
  assert.notEqual(piezas[0].geometry, chapa);
  assert.notEqual(piezas[1].geometry, moldura);
  assert.equal(piezas[2].geometry, faros);
  assert.equal(piezas[3].geometry, halo);
});

test('al parquear se libera el haz del jugador y al volver en seco las plumillas arrancan abajo con el daño intacto', t => {
  const carro = crear(t, 'sedanNoventero', false), v = carro.vehicle;
  carro.recibirChoque(impacto(carro, 1, .62, 0), 1);
  const chapa = v.bodyVisual.geometry;
  for (const lluvia of [true, false]) {
    carro.traffic = carro.driven = true;
    carro.setNight(true, lluvia);
    proyectarHazJugador(carro, () => 0, 0);
    carro.setPlayerDriver(true);
    assert.equal(v.bodyVisual.geometry, chapa);
    assert.deepEqual(luces(carro), [1, 0, 1, 1]);
    carro.animateDrive(0, false, { dt: lluvia ? .52 : .016 });
    for (const wiper of v.wipers) assert.equal(wiper.rotation.z > wiper.userData.restAngle, lluvia);
    const haz = v.beam;
    let liberados = 0;
    for (const recurso of [haz.geometry, haz.material]) recurso.addEventListener('dispose', () => liberados++);
    carro.driven = false;
    carro.setPlayerDriver(false);
    carro.traffic = false;
    carro.setNight(true, false);
    assert.equal(haz.parent, null);
    assert.equal(v.beam, null);
    assert.equal(liberados, 2);
    assert.equal(v.wheels.length, 0);
    assert.equal(v.wipers.length, 0);
  }
});

test('subir de noche, interrumpir la subida y volver a conducir no gastan el azar de la ciudad', t => {
  const carro = crear(t, 'citadino', false);
  const azar = Math.random;
  try {
    Math.random = () => { throw new Error('azar compartido'); };
    for (const sentarse of [false, true]) {
      carro.traffic = carro.driven = true;
      carro.setNight(true);
      proyectarHazJugador(carro, () => 0, 0);
      if (sentarse) carro.setPlayerDriver(true);
      carro.traffic = carro.driven = false;
      carro.setPlayerDriver(false);
      carro.setNight(true);
      assert.equal(carro.vehicle.beam, null);
    }
  } finally { Math.random = azar; }
});
