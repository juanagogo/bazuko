import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Car } from '../src/entities/Car.js';
import { PatrolCar } from '../src/entities/patrolCar.js';
import { TrafficSystem } from '../src/systems/TrafficSystem.js';
import { TrafficRoute } from '../src/world/bogota/TrafficRoute.js';
import { CAR_MODELS, LAMP } from '../src/world/bogota/carModels.js';
import { getCarBody } from '../src/world/bogota/VehicleBody.js';
import { aplicarPinturaPatrulla, dibujarRotulosPatrulla, UNIDADES } from '../src/world/bogota/pinturaPatrulla.js';
import { ATLAS_SIZE, ATLAS_HEIGHT, getCarAtlas } from '../src/world/bogota/carAtlas.js';
import { medirFila, TIRADAS_HISTORICAS } from './helpers/azar-flota.js';

const modelo = 'todoterrenoPatrulla';
const patrulla = variant => new Car(new THREE.Scene(), new THREE.Vector3(), 0, { traffic: true, kind: 'police', variant });

test('en frío el primer SUV civil estrena su geometría, con idénticas tiradas calientes y total de flota', () => {
  const esperadas = [...TIRADAS_HISTORICAS];
  // La patrulla del puesto 5 antes estrenaba también el SUV civil que aparece en el 15.
  esperadas[5] -= 156;
  esperadas[15] += 156;
  const tiradas = medirFila();
  assert.deepEqual(tiradas, esperadas);
  assert.equal(tiradas.reduce((n, t) => n + t, 0), 8804);
});

test('el tráfico arranca con dos camionetas cerradas y el sedán sigue disponible por modelo explícito', () => {
  const circuito = new TrafficRoute(0, 100, 0, 100);
  for (const random of [() => .07, () => .81]) {
    const traffic = new TrafficSystem(new THREE.Scene(), [circuito], { carsPerRoute: 2, policeCount: 2, random });
    const unidades = traffic.vehicles.filter(v => v.police);
    assert.equal(unidades.length, 2);
    assert.ok(unidades.every(v => v.car.vehicle.model === modelo));
    assert.ok(traffic.vehicles.filter(v => !v.police).every(v => v.car.vehicle.model !== modelo));
    traffic.dispose();
  }
  const sedan = new Car(new THREE.Scene(), new THREE.Vector3(), 0, { traffic: true, kind: 'police', variant: 2, model: 'sedanPopular' });
  assert.equal(sedan.vehicle.model, 'sedanPopular');
  sedan.dispose();
});

test('las letras, el medallón, las seis matrículas y su material no consumen azar del juego', () => {
  const atlas = getCarAtlas(), body = getCarBody(modelo), material = new THREE.MeshPhysicalMaterial();
  const texto = [], nada = () => {};
  const ctx = new Proxy({ fillText: t => texto.push(t), createLinearGradient: () => ({ addColorStop: nada }) },
    { get: (target, key) => target[key] ?? nada });
  const azar = Math.random;
  Math.random = () => { throw new Error('el dibujo consumió azar del juego'); };
  try {
    dibujarRotulosPatrulla(ctx);
    aplicarPinturaPatrulla(material, body, atlas, ATLAS_SIZE, ATLAS_HEIGHT);
    const programa = material.customProgramCacheKey();
    aplicarPinturaPatrulla(material, body, atlas, ATLAS_SIZE, ATLAS_HEIGHT);
    assert.equal(material.customProgramCacheKey(), programa);
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    material.onBeforeCompile(shader);
    assert.ok(shader.uniforms.uPatrullaAtlas.value === atlas);
    assert.ok(shader.uniforms.uPatrullaRotulo.value.w > 1.2, 'el nombre se puede leer desde la acera');
    assert.deepEqual(texto, ['POLICÍA', ...UNIDADES.map(n => 'BZ-' + n)]);
  } finally { Math.random = azar; material.dispose(); }
});

test('al equipar las tripulaciones se conserva el coste frío de las dos unidades y abrir o cerrar no sortea nada', () => {
  const flota = Array.from({ length: 4 }, (_, i) => patrulla(i)), originales = Math.random, tiradas = [];
  let cuenta = 0;
  Math.random = () => { cuenta++; return originales(); };
  try {
    for (let i = 0; i < flota.length; i++) {
      cuenta = 0;
      const fit = new PatrolCar(flota[i], i % 2);
      tiradas.push(cuenta);
      cuenta = 0;
      fit.setDoor(-1, true); fit.setDoor(1, true); fit.update(.5); fit.restore(); fit.dispose();
      assert.equal(cuenta, 0);
    }
  } finally { Math.random = originales; flota.forEach(car => car.dispose()); }
  assert.deepEqual(tiradas, [188, 168, 56, 56], 'mismo coste de los dos agentes y las dos puertas que en la flota anterior');
});

test('la chapa, el vidrio y la manija se van con cada puerta y se recupera toda la geometría al cerrarla', () => {
  const car = patrulla(4), otra = patrulla(4), fit = new PatrolCar(car);
  const cuerpo = car.vehicle.bodyVisual, vidrio = cuerpo.getObjectByName('Vidrios'), trim = cuerpo.getObjectByName('Molduras e interior');
  const originales = [cuerpo, trim, vidrio].map(m => m.geometry);
  const hayCara = (malla, lado, x, y) => {
    const hastaElCanto = 2 - getCarBody(modelo).sideZ(x, y) + .05;
    const rayo = new THREE.Raycaster(new THREE.Vector3(x, y, lado * 2), new THREE.Vector3(0, 0, -lado), 0, hastaElCanto);
    return rayo.intersectObject(malla, false).length > 0;
  };
  for (const lado of [-1, 1]) {
    car.group.updateMatrixWorld(true);
    assert.ok(hayCara(cuerpo, lado, .10, .90) && hayCara(vidrio, lado, .10, 1.43));
    const xManija = CAR_MODELS[modelo].gaps.doors[0][0] + .12;
    assert.ok(hayCara(trim, lado, xManija, 1.18), 'manija en el costado cerrado');
    fit.setDoor(lado, true); fit.update(1);
    car.group.updateMatrixWorld(true);
    assert.ok(!hayCara(cuerpo, lado, .10, .90) && !hayCara(vidrio, lado, .10, 1.43) && !hayCara(trim, lado, xManija, 1.18));
    assert.ok(hayCara(cuerpo, -lado, .10, .90) && hayCara(vidrio, -lado, .10, 1.43), 'el otro costado permanece cerrado');
    const [chapa, molduras, luna] = fit.doors[lado].pivot.children;
    assert.ok(chapa.material === cuerpo.material && molduras.material === trim.material && luna.material === vidrio.material);
    assert.ok([chapa, molduras, luna].every(m => m.geometry.index.count >= 6));
    assert.ok(otra.vehicle.bodyVisual.geometry === originales[0], 'la puerta de otra unidad no cambia');
    fit.setDoor(lado, false); fit.update(1);
    assert.ok([cuerpo, trim, vidrio].every((m, i) => m.geometry === originales[i]));
  }
  fit.dispose(); car.dispose(); otra.dispose();
});

test('la barra conserva ambos canales independientes, con el centro claro y apoyos cercanos al techo', () => {
  const car = patrulla(4), otra = patrulla(4), body = getCarBody(modelo), v = car.vehicle;
  const { position, lamp } = v.bodyVisual.getObjectByName('Lámparas y placas').geometry.attributes;
  const lados = new Set();
  for (let i = 0; i < position.count; i++) {
    if (![LAMP.RED, LAMP.BLUE].includes(lamp.getX(i))) continue;
    const x = position.getX(i), z = position.getZ(i), sobreTecho = position.getY(i) - body.topY(x, 0);
    assert.ok(sobreTecho > 0 && sobreTecho < .12, 'puente bajo sobre la chapa');
    assert.ok(Math.abs(z) > .16 && Math.abs(z) < v.width / 2, 'mitad de color en su extremo');
    lados.add(Math.sign(z) + '/' + lamp.getX(i));
  }
  assert.deepEqual([...lados].sort(), ['-1/' + LAMP.RED, '1/' + LAMP.BLUE].sort());
  car.setNight(true);
  const vecina = otra.vehicle.policeLights.blue.color.getHex();
  const fase = () => v.policeLights.blue.color.b > v.policeLights.red.color.r;
  const fases = new Set();
  for (let i = 0; i < 20; i++) { car.animateDrive(0, false, { dt: .05 }); fases.add(fase()); }
  assert.equal(fases.size, 2);
  assert.equal(otra.vehicle.policeLights.blue.color.getHex(), vecina);
  car.dispose(); otra.dispose();
});
