// El modelo de El Chato (public/models/perro.glb) y sus accesorios: lo que la animación y el dibujo dan por hecho.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { beforeEach, test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Dog, DOG_ACCESSORIES } from '../src/entities/Dog.js';
import { Car } from '../src/entities/Car.js';
import { PRIVATE_MIX } from '../src/world/bogota/carModels.js';
import { COLOR } from '../src/world/bogota/carParts.js';
import { getCarGeometry } from '../src/world/bogota/VehicleBody.js';

const ARCHIVO = new URL('../public/models/perro.glb', import.meta.url);
// Pose de reposo de los 22 huesos que mueve Dog._animate: posición y giro (cuaternión) respecto a su padre.
const IZQUIERDOS = {
  muslo_L: [.07, .00217, .04995, .53266, .05945, -.00129, .84424], pierna_L: [0, .15264, 0, .44351, -.02985, .05143, .89429],
  pie_L: [0, .16125, 0, -.56026, 0, 0, .82831], brazo_L: [.07, .20526, .05973, .71704, .04852, .00231, .69533],
  antebrazo_L: [0, .15067, 0, .06137, -.03332, .03534, .99693], mano_L: [0, .17029, 0, -.50376, 0, 0, .86385],
  oreja_L: [.055, .04946, -.13249, .70662, .33122, .0358, .62426]
};
const REPOSO = {
  raiz: [0, 0, 0, 0, 0, 0, 1], pelvis: [0, .44, -.26, .7223, 0, 0, .69158], pecho: [0, .23022, 0, -.06915, 0, 0, .99761],
  cuello: [0, .21474, -.03982, -.27671, 0, 0, .96095], cabeza: [0, .16401, 0, .21839, 0, 0, .97586],
  cola_1: [0, -.03084, -.01868, -.97185, 0, 0, .23561], cola_2: [0, .08062, 0, .04319, 0, 0, .99907], cola_3: [0, .15811, 0, -.01941, 0, 0, .99981],
  ...IZQUIERDOS,
  // Los derechos son el espejo de los izquierdos.
  ...Object.fromEntries(Object.entries(IZQUIERDOS).map(([name, [x, y, z, qx, qy, qz, qw]]) => [name.replace('_L', '_R'), [-x, y, z, qx, -qy, -qz, qw]]))
};
const HUESOS = Object.keys(REPOSO);

beforeEach(() => {
  globalThis.window = new EventTarget();
});

let modelPromise;
function model() {
  globalThis.ProgressEvent ??= class { constructor(type, values) { Object.assign(this, { type }, values); } };
  const data = fs.readFileSync(ARCHIVO);
  return modelPromise ??= new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
}

async function dogWithModel(look) {
  const dog = new Dog(new THREE.Scene(), new THREE.Vector3(), look);
  dog._mountModel((await model()).scene);
  return dog;
}

function mallas(root) {
  const found = [];
  root.traverse(o => { if (o.isSkinnedMesh) found.push(o); });
  return found;
}

/** Vértices en reposo que se mueven sobre todo con un hueso. */
function verticesDe(root, hueso, animados = false) {
  const puntos = [];
  for (const mesh of mallas(root)) {
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (animados) mesh.skeleton.update();
    for (let i = 0; i < position.count; i++) {
      let mayor = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, mayor)) mayor = k;
      if (mesh.skeleton.bones[skinIndex.getComponent(i, mayor)].name !== hueso) continue;
      const punto = new THREE.Vector3();
      puntos.push(animados ? mesh.localToWorld(mesh.getVertexPosition(i, punto)) : punto.fromBufferAttribute(position, i));
    }
  }
  return puntos;
}

function plantar(dog, altura = () => dog.position.y) {
  dog.group.updateMatrixWorld(true);
  return ['mano_L', 'mano_R', 'pie_L', 'pie_R'].map(name =>
    Math.min(...verticesDe(dog.model, name, true).map(p => p.y - altura(p.x, p.z)))
  );
}

// La chapa exterior es curva y el forro interior tiene menos tramos. Probar
// contra los triángulos del forro que de verdad se dibujan sobre el asiento.
function techoDelCarro({ index, attributes: { color, position } }, body) {
  const caras = [];
  for (let i = 0; i < index.count; i += 3) {
    if (!COLOR.headliner.every((v, k) => Math.abs(color.getComponent(index.getX(i), k) - v) < 1e-6)) continue;
    caras.push([0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(position, index.getX(i + j))));
  }
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  const hit = new THREE.Vector3();
  return (x, z) => {
    ray.origin.set(x, 0, z);
    for (const [a, b, c] of caras) if (ray.intersectTriangle(a, b, c, false, hit)) return hit.y;
    return body.topY(x, z) - .025; // delante del cielo raso ya está el panorámico
  };
}

test('en cada particular apoya las patas y asoma los ojos sin atravesar el puesto del pasajero', async () => {
  const dog = await dogWithModel();
  dog.befriend();
  for (const [model] of PRIVATE_MIX) {
    const car = new Car(dog.scene, new THREE.Vector3(10, 0, 10), .82, { model, kind: 'carro' });
    const { trim, spec, body } = getCarGeometry(model);
    const { seat, dash, belt, floor, height } = spec.interior;
    const techo = techoDelCarro(trim, body);
    const player = car.driverDoor();
    const options = { carjack: { car } };
    dog.resetNear(car.group.localToWorld(new THREE.Vector3(0, 0, -2)));
    for (let i = 0; i < 120 && !dog.riding; i++) dog.update(1 / 60, player, [], [], options);
    assert.ok(dog.riding === car, model);
    for (const tamano of [.8, 1.25]) {
      dog.setLook({ tamano, accesorio: tamano === .8 ? 'panuelo' : 'gorra' });
      for (const frames of [0, 42, 6, 69, 88]) {
        if (frames === 6) dog.watchCrash({ ...car.position, severity: .9 });
        for (let i = 0; i < frames; i++) dog.update(1 / 60, player, [], [], options);
        if (frames === 6) {
          assert.ok(dog.riding === car && dog._blink.value > .8 && dog._wary.value > .95, 'se encoge en el asiento');
        }
        car.group.updateMatrixWorld(true);
        const inverse = car.vehicle.bodyVisual.matrixWorld.clone().invert();
        const p = new THREE.Vector3();
        let margen = Infinity, ojos = Infinity;
        for (const mesh of [...mallas(dog.model), dog._accessory]) {
          mesh.skeleton?.update();
          const { position, color } = mesh.geometry.attributes;
          for (let i = 0; i < position.count; i++) {
            const { x, y, z } = mesh.localToWorld(mesh.getVertexPosition(i, p)).applyMatrix4(inverse);
            margen = Math.min(margen, z, techo(x, z) - y, body.sideZ(x, y) - z - .03,
              x - seat + .168 + .09 * (y - floor - .16) / height, y - floor - .16);
            const h = y - belt + .112; // quiebre del tablero
            if (h > -.228 && h < .13) margen = Math.min(margen, dash - .14 + h * (h > 0 ? .032 / .13 : -.129 / .228) - x);
            if (mesh.material.name === 'detalle' && color.getX(i) > .95) ojos = Math.min(ojos, y - body.belt(x));
          }
        }
        assert.ok(margen > -.004, `${model}, escala ${tamano}, margen ${margen}`);
        assert.ok(Number.isFinite(ojos) && ojos > .01, `${model}, brillo de ojos a ${ojos} m del borde`);
        for (const pata of ['mano_L', 'mano_R', 'pie_L', 'pie_R']) {
          const apoyo = verticesDe(dog.model, pata, true).some(v => {
            const { x, y } = v.applyMatrix4(inverse);
            return x > seat - .25 && x < seat + .21 && Math.abs(y - floor - .16) < .01;
          });
          assert.ok(apoyo, `${model}, ${pata} fuera del cojín`);
        }
      }
    }
    dog.resetNear(player);
    car.dispose();
  }
  dog.destroy();
});

test('al sobresaltarse recoge orejas, hocico y cola, flexiona los codos y mantiene el apoyo al retroceder', async () => {
  const dog = await dogWithModel();
  const player = { position: new THREE.Vector3(0, 0, 1) };
  const other = { position: new THREE.Vector3(0, 0, 2) };
  const advance = n => { for (let i = 0; i < n; i++) dog.update(1 / 60, player.position, [], [other]); };
  const top = name => Math.max(...verticesDe(dog.model, name, true).map(p => p.y));
  advance(10);
  dog.group.updateMatrixWorld(true);
  const ear = dog._rig.get('oreja_R').bone.quaternion.clone(), head = top('cabeza');
  dog.watchFight(player, other);
  advance(6);
  dog.group.updateMatrixWorld(true);
  assert.ok(dog._blink.value > .8 && dog._wary.value > .95);
  assert.ok(ear.angleTo(dog._rig.get('oreja_R').bone.quaternion) > .8);
  assert.ok(top('cabeza') < head - .08 && top('cola_3') < .35);
  for (let i = 0; i < 60; i++) {
    advance(1);
    const height = plantar(dog);
    assert.ok(Math.min(...height) > -.005);
    if (dog.speed > .4) {
      assert.ok(height.every((h, j) => !dog._stride.legs[j].planted || h < .006));
    } else if (!dog.speed) assert.ok(Math.max(...height) < .005);
  }
  assert.ok(dog.position.z < -1.35 && dog._blink.value === 0 && top('cola_3') < .30);
  advance(100);
  dog.group.updateMatrixWorld(true);
  assert.ok(dog._wary.value === 0 && top('cola_3') > .65);
  dog.destroy();
});

test('el archivo cabe en el presupuesto: una malla de dos materiales, pocos triángulos y poco peso', async () => {
  assert.ok(fs.statSync(ARCHIVO).size < 250 * 1024, `${fs.statSync(ARCHIVO).size} bytes`);
  const partes = mallas((await model()).scene);
  assert.deepEqual(partes.map(mesh => mesh.material.name).sort(), ['detalle', 'pelaje'], 'dos pedidos de dibujo, como siempre');
  const triangulos = partes.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0);
  assert.ok(triangulos > 500 && triangulos <= 4000, `${triangulos} triángulos`);
  for (const mesh of partes) {
    assert.ok(mesh.geometry.attributes.color, 'los tonos van en colores de vértice');
    assert.equal(mesh.material.map, null, 'sin texturas');
  }
  const pelaje = partes.find(mesh => mesh.material.name === 'pelaje').material;
  assert.equal(pelaje.color.getHex(), 0xffffff, 'el pelaje sale blanco para que el juego lo tiña');
});

test('trae el esqueleto que anima el juego, en su pose de reposo y con las patas en el suelo', async () => {
  const dog = await dogWithModel();
  for (const name of HUESOS) assert.ok(dog._rig.has(name), `falta el hueso ${name}`);
  assert.equal(dog._rig.size, HUESOS.length, 'ni un hueso de más');
  for (const [name, reposo] of Object.entries(REPOSO)) {
    const { position, rest } = dog._rig.get(name);
    const tiene = [...position.toArray(), ...rest.toArray()];
    assert.ok(reposo.every((valor, i) => Math.abs(tiene[i] - valor) < 1e-5), `${name} cambió de pose de reposo: ${tiene.map(v => v.toFixed(5))}`);
  }
  const altura = name => dog._rig.get(name).bone.getWorldPosition(new THREE.Vector3());
  // LEG = .4 en Dog.js: hombros y caderas a esa altura, o la zancada patina.
  for (const name of ['brazo_L', 'brazo_R', 'muslo_L', 'muslo_R']) assert.ok(Math.abs(altura(name).y - .39) < .005, name);
  assert.ok(Math.abs(altura('cabeza').y - .59) < .005 && Math.abs(altura('cabeza').z - .31) < .005, 'la cabeza gira donde siempre');
  assert.ok(Math.abs(altura('oreja_L').x - .055) < .005 && Math.abs(altura('oreja_R').x + .055) < .005);
  for (const name of ['mano_L', 'mano_R', 'pie_L', 'pie_R']) {
    const suelo = Math.min(...verticesDe(dog.model, name).map(p => p.y));
    assert.ok(Math.abs(suelo) < .005, `${name} pisa en y = ${suelo}`);
  }
});

test('las cuatro patas de El Chato apoyan en la postura sentada y echada', async () => {
  for (const tamano of [.8, 1, 1.25]) {
    const dog = await dogWithModel({ tamano });
    dog.position.y = .12;
    dog.befriend();
    const player = new THREE.Vector3(.8, .12, 1.4);
    const advance = frames => { for (let frame = 0; frame < frames; frame++) dog.update(1 / 60, player); };
    const checkContact = posture => plantar(dog).forEach((bottom, i) =>
      assert.ok(bottom >= -.015 && bottom < .02, `${posture}, escala ${tamano}, pata ${i}: ${bottom} m sobre el suelo`)
    );

    advance(270);
    assert.ok(dog._posture.sit > .99);
    checkContact('sentado');
    dog.restAt(new THREE.Vector3(0, .12, 0));
    assert.equal(dog._posture.sit, 0);
    assert.equal(dog._posture.lie, 1);
    checkContact('dormido tras sentarse');

    dog.wake();
    advance(990);
    assert.ok(dog._posture.lie > .99);
    checkContact('echado por espera');
    dog.destroy();
  }
});

test('al dormir en el borde del andén descansa la grupa sobre el pasto y recoge la cola', async () => {
  const dog = await dogWithModel();
  dog.befriend();
  const contacts = Array.from({ length: 4 }, () => ({ center: new THREE.Vector3() }));
  for (const size of [.8, 1, 1.25]) for (const step of [.06, -.06, .12, -.12]) {
    const floor = (_, z) => z >= 0 ? .12 : .12 - step;
    dog.navigation = { district: { getMovementGroundHeight: floor } };
    dog.setLook({ tamano: size });
    dog.restAt(new THREE.Vector3(-1, .12, 0));
    // Revisar en los dos extremos de la respiración, con el piso que le
    // corresponde a cada vértice de la piel, incluso cuando el prado queda arriba.
    for (const phase of [.5, 1.5]) {
      dog.time = Math.PI * phase / 1.6;
      dog._animate(0);
      for (const y of plantar(dog, floor)) assert.ok(Math.abs(y) < .003, `${size}, escalón ${step}, apoyo ${y}`);
      const bottom = name => Math.min(...verticesDe(dog.model, name, true).map(p => p.y - floor(p.x, p.z)));
      assert.ok(Math.abs(bottom('pecho')) < .005, 'el pecho descansa sobre el pavimento');
      assert.ok(Math.abs(bottom('brazo_L')) < .006 && Math.abs(bottom('brazo_R')) < .006, 'apoya los dos codos');
      const muzzle = bottom('cabeza');
      assert.ok(muzzle > .004 && muzzle < .022, `hocico entre las delanteras a ${muzzle} m`);
    }
    assert.equal(dog._blink.value, 1);
    dog.samplePawContacts(contacts);
    for (const { center, valid } of contacts) assert.ok(valid && Math.abs(center.y - floor(center.x, center.z)) < .012);
    const tip = verticesDe(dog.model, 'cola_3', true).map(p => p.y - floor(p.x, p.z));
    assert.ok(Math.min(...tip) > -.01 && Math.max(...tip) < .1, 'la punta queda recogida a ras del pasto');
    dog.wake();
  }
  dog.destroy();
});

test('dos o tres patas sostienen el paso y las de apoyo pisan tanto césped como andén y calzada', async () => {
  const dog = await dogWithModel();
  const floor = (_, z) => z < 0 ? .06 : z < 1 ? .12 : 0;
  dog.navigation = { district: { getMovementGroundHeight: floor } };
  for (const size of [.8, 1.25]) for (const speed of [.52, 1.5, 2.4, 6]) {
    dog.setLook({ tamano: size });
    dog.resetNear(new THREE.Vector3(0, .06, -.4));
    dog._phase = 0;
    dog.state = 'follow';
    dog.speed = speed;
    let suspension = 0;
    while (dog.position.z < 1.65) {
      dog.position.z += speed / 60;
      dog._groundAndPlace();
      dog._animate(1 / 60);
      const heights = plantar(dog, floor);
      let planted = 0;
      for (let i = 0; i < heights.length; i++) {
        assert.ok(heights[i] > -.005, `atraviesa el borde, escala ${size}, velocidad ${speed}, pata ${i}`);
        if (!dog._stride.legs[i].planted) continue;
        planted++;
        assert.ok(heights[i] < .005, `apoya a ${heights[i]} m, escala ${size}, velocidad ${speed}, pata ${i}`);
      }
      if (speed === .52) assert.ok(planted === 2 || planted === 3, `al paso hay ${planted} apoyos`);
      if (!planted) suspension++;
    }
    if (speed === 6) assert.ok(suspension > 0, 'conserva la suspensión del galope');
  }
  dog.destroy();
});

test('la gradación del manto conserva la topología original y se comparte al recargar sin heredar el parpadeo', async () => {
  const original = mallas((await model()).scene);
  const a = await dogWithModel(), b = await dogWithModel();
  const first = mallas(a.model), second = mallas(b.model);
  for (let i = 0; i < original.length; i++) {
    const mesh = first[i], { geometry } = mesh;
    assert.notEqual(geometry, original[i].geometry, 'no modifica el GLB cargado');
    assert.equal(geometry, second[i].geometry);
    assert.deepEqual(geometry.index.array, original[i].geometry.index.array);
    assert.deepEqual(geometry.attributes.skinWeight.array, original[i].geometry.attributes.skinWeight.array);
    assert.equal(mesh.material.map, null);
    if (mesh.material.name === 'pelaje') {
      const { color } = geometry.attributes;
      const tones = new Set(Array.from({ length: color.count }, (_, j) => color.getX(j).toFixed(3)));
      assert.ok(tones.size > 100);
    }
  }
  a.befriend();
  a.restAt(new THREE.Vector3());
  assert.equal(a._blink.value, 1);
  assert.equal(b._blink.value, 0);
  a.destroy();
  b.destroy();
});

test('al levantarse y caminar fija las patas de apoyo y despega las que avanzan', async () => {
  for (const floor of [() => .12, (_, z) => .12 + .1 * z, (_, z) => z < 2 ? .02 : .14]) {
    const dog = await dogWithModel();
    dog.navigation = { district: { getGroundHeight: floor }, route: (_, target) => [target.clone()] };
    dog.befriend();
    const player = new THREE.Vector3(0, floor(0, 1.8), 1.8);
    for (let i = 0; i < 230; i++) dog.update(1 / 60, player);
    assert.ok(dog._posture.sit > .99);

    const pelvis = dog._rig.get('pelvis').bone;
    const paw = dog._stride.legs[0];
    const lastSupport = new THREE.Vector3();
    const wrist = new THREE.Vector3();
    let supporting = false, movedWhilePlanted = 0, coveredWhilePlanted = 0, airborne = 0;
    let previousHip = pelvis.getWorldPosition(new THREE.Vector3()).y - dog.position.y;
    for (let i = 0; i < 230; i++) {
      const z = 3.3 + (i + 1) * .025;
      const previousZ = dog.position.z;
      player.set(0, floor(0, z), z);
      dog.update(1 / 60, player);
      const heights = plantar(dog, floor);
      assert.ok(Math.min(...heights) >= -.015, `pata bajo el suelo en cuadro ${i}: ${heights}`);
      if (dog._posture.sit > .1) {
        const currentHip = pelvis.getWorldPosition(new THREE.Vector3()).y - dog.position.y;
        assert.ok(currentHip >= previousHip - .005, 'la grupa sube al levantarse');
        previousHip = currentHip;
      }
      paw.paw.getWorldPosition(wrist);
      const planted = i > 70 && paw.planted;
      if (planted && supporting && z > 7) {
        movedWhilePlanted += Math.hypot(wrist.x - lastSupport.x, wrist.z - lastSupport.z);
        coveredWhilePlanted += dog.position.z - previousZ;
      }
      if (i > 70 && !planted && heights[0] > .045) airborne++;
      lastSupport.copy(wrist);
      supporting = planted;
    }
    assert.ok(coveredWhilePlanted > .2 && movedWhilePlanted / coveredWhilePlanted < .06, 'la planta no arrastra con el tronco');
    assert.ok(airborne > 10, 'el ciclo conserva un arco de avance separado del apoyo');
    dog.destroy();
  }
});

test('se reconoce de lejos: una oreja parada y otra caída, cola en gancho, manchas y brillo en los ojos', async () => {
  const dog = await dogWithModel();
  const alto = name => Math.max(...verticesDe(dog.model, name).map(p => p.y));
  assert.ok(alto('oreja_R') - alto('oreja_L') > .05, 'la oreja derecha va parada y la izquierda caída');
  const cola = verticesDe(dog.model, 'cola_3');
  const punta = cola.reduce((a, b) => (b.y > a.y ? b : a));
  assert.ok(Math.max(...cola.map(p => p.z)) < -.36 && punta.y > .7, 'la cola sube y se enrosca hacia el lomo, no sale recta');
  const tonos = new Set(), colores = [];
  for (const mesh of mallas(dog.model)) {
    const color = mesh.geometry.attributes.color;
    for (let i = 0; i < color.count; i++) {
      const c = new THREE.Color().fromBufferAttribute(color, i);
      if (mesh.material.name === 'pelaje') tonos.add(c.r.toFixed(2));
      else colores.push(c);
    }
  }
  assert.ok(tonos.size >= 4, `${tonos.size} tonos de pelaje: claro, base, lomo y parche`);
  assert.ok(colores.some(c => Math.min(c.r, c.g, c.b) > .95), 'el brillo de los ojos es blanco');
  assert.ok(colores.some(c => Math.max(c.r, c.g, c.b) < .05), 'trufa y ojos oscuros');
  assert.ok(colores.some(c => c.r > c.g * 2 && c.r > .4), 'lengua rosada');
});

/** Puntos de una malla según sus normales: suaves si todas coinciden, con filo si alguna se aparta. */
function filos(mesh, huesos) {
  const { position, normal, skinIndex, skinWeight } = mesh.geometry.attributes, puntos = new Map();
  for (let i = 0; i < position.count; i++) {
    if (huesos) {
      let mayor = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, mayor)) mayor = k;
      if (!huesos.includes(mesh.skeleton.bones[skinIndex.getComponent(i, mayor)].name)) continue;
    }
    const clave = [position.getX(i), position.getY(i), position.getZ(i)].map(v => Math.round(v * 1e4)).join();
    if (!puntos.has(clave)) puntos.set(clave, []);
    puntos.get(clave).push(new THREE.Vector3().fromBufferAttribute(normal, i));
  }
  const cuenta = { suaves: 0, conFilo: 0 };
  for (const normales of puntos.values()) cuenta[normales.every(n => n.dot(normales[0]) > .999) ? 'suaves' : 'conFilo']++;
  return cuenta;
}

test('va con sombreado suave y filo solo en las aristas, el perro y sus accesorios', async () => {
  const dog = await dogWithModel({ accesorio: 'ninguno' });
  assert.equal(dog._coat.flatShading, false, 'el filo viene en las normales del modelo, no de dibujarlo con caras planas');
  const pelaje = mallas(dog.model).find(mesh => mesh.material.name === 'pelaje');
  const cuerpo = filos(pelaje, ['pecho', 'pelvis', 'cuello']);
  assert.ok(cuerpo.suaves > 50, `tronco y cuello suaves: ${cuerpo.suaves} puntos`);
  const patas = filos(pelaje, HUESOS.filter(name => /^(antebrazo|mano|pierna|pie)_/.test(name)));
  assert.ok(patas.conFilo > 60 && patas.suaves < 10, `las patas conservan su filo: ${patas.conFilo} con filo, ${patas.suaves} suaves`);
  for (const name of ['oreja_L', 'oreja_R', 'cola_3']) assert.ok(filos(pelaje, [name]).conFilo > 3, `${name} conserva su filo`);
  for (const kind of Object.keys(DOG_ACCESSORIES).filter(k => k !== 'ninguno')) {
    dog.setLook({ accesorio: kind });
    assert.equal(dog._accessory.material.flatShading, false, `${kind} no se dibuja con caras planas`);
    const { suaves, conFilo } = filos(dog._accessory);
    assert.ok(suaves > 0 && conFilo > 0, `${kind} tiene partes suaves y bordes con filo: ${suaves} y ${conFilo}`);
  }
});

test('cada accesorio es una sola malla que se ata a su hueso y se libera al cambiarlo', async () => {
  const dog = await dogWithModel({ accesorio: 'ninguno' });
  assert.ok(!dog._accessory, 'sin accesorio no se arma nada');
  for (const kind of Object.keys(DOG_ACCESSORIES).filter(k => k !== 'ninguno')) {
    dog.setLook({ accesorio: kind });
    const accessory = dog._accessory;
    assert.ok(accessory?.isMesh, `${kind} es una sola malla (un pedido de dibujo)`);
    assert.equal(accessory.name, `accesorio-${kind}`);
    assert.equal(accessory.parent, dog._rig.get(kind === 'gorra' ? 'cabeza' : 'cuello').bone);
    assert.ok(accessory.geometry.attributes.color && accessory.material.vertexColors, 'pintado por vértice');
    const triangulos = accessory.geometry.attributes.position.count / 3;
    assert.ok(triangulos > 20 && triangulos < 400, `${kind}: ${triangulos} triángulos`);
    let liberados = 0;
    accessory.geometry.addEventListener('dispose', () => liberados++);
    accessory.material.addEventListener('dispose', () => liberados++);
    dog.setLook({ accesorio: 'ninguno' });
    assert.equal(liberados, 2, `${kind} libera su geometría y su material`);
    assert.equal(accessory.parent, null);
  }
  dog.setLook({ accesorio: 'collar' });
  let liberados = 0;
  dog._accessory.geometry.addEventListener('dispose', () => liberados++);
  dog.destroy();
  assert.equal(liberados, 1, 'al destruir al perro se libera el accesorio puesto');
});

test('la gorra no atraviesa las orejas y el pañuelo cae sobre el pecho', async () => {
  const dog = await dogWithModel({ accesorio: 'gorra' });
  dog.group.updateMatrixWorld(true);
  const gorra = new THREE.Box3().setFromObject(dog._accessory).expandByScalar(-.004);
  for (const name of ['oreja_L', 'oreja_R']) {
    for (const p of verticesDe(dog.model, name)) assert.ok(!gorra.containsPoint(p), `la gorra pisa la ${name}`);
  }
  assert.ok(gorra.min.y > .7, 'va sobre la cabeza');
  dog.setLook({ accesorio: 'panuelo' });
  dog.group.updateMatrixWorld(true);
  const panuelo = new THREE.Box3().setFromObject(dog._accessory);
  assert.ok(panuelo.min.y < .42 && panuelo.max.y > .62, 'del nudo en la nuca a la punta sobre el pecho');
});

test('la caricia inclina la cabeza y aviva la cola sin saltos de fase aunque lleve horas despierto', async () => {
  const dog = await dogWithModel();
  dog.befriend();
  dog.time = 7200;
  const player = new THREE.Vector3(0, 0, 1.5);
  const head = dog._rig.get('cabeza').bone;
  const tail = dog._rig.get('cola_1').bone;
  for (let i = 0; i < 360; i++) dog.update(1 / 60, player);
  const neutral = head.quaternion.clone(), previous = tail.quaternion.clone();
  assert.ok(dog.pet());
  let wag = 0;
  for (let i = 0; i < 100; i++) {
    dog.update(1 / 60, player);
    const change = previous.angleTo(tail.quaternion);
    assert.ok(change < .23, `giro brusco de la cola: ${change}`);
    wag += change;
    previous.copy(tail.quaternion);
    if (i === 40) assert.ok(neutral.angleTo(head.quaternion) > .18, 'ladea el hocico al recibir cariño');
  }
  assert.ok(wag > 5, 'batea la cola varias veces');
  assert.equal(dog.pet(), false, 'el gesto no acorta el enfriamiento');
  dog.destroy();
});

test('sigue el olor útil más cercano y levanta la cabeza si oye la patrulla', async () => {
  const dog = await dogWithModel();
  dog.befriend();
  const player = new THREE.Vector3(0, 0, 1.5);
  const nearby = new THREE.Vector3(2, 0, 2);
  const bags = [{ position: new THREE.Vector3(0, 0, 6) }, { used: true, position: player }, { position: nearby }];
  const muzzle = () => {
    dog.group.updateMatrixWorld(true);
    return Math.min(...verticesDe(dog.model, 'cabeza', true).map(p => p.y));
  };
  dog._barkTimer = 11;
  for (let i = 0; i < 60; i++) dog.update(1 / 60, player, bags);
  assert.equal(dog._lookAt, nearby);
  const sniff = muzzle();
  assert.ok(sniff > 0 && sniff < .34, `baja el hocico, sin enterrarlo: ${sniff}`);
  const patrol = { police: true, state: 'chase', car: { position: new THREE.Vector3(-8, 0, 5) } };
  let alerts = 0;
  window.addEventListener('dog-alert', () => alerts++);
  for (let i = 0; i < 45; i++) dog.update(1 / 60, player, bags, [], { patrols: [patrol] });
  assert.equal(alerts, 1);
  assert.equal(dog._lookAt, patrol.car.position);
  assert.ok(muzzle() > sniff + .17 && dog._posture.ears > .5, 'alza el hocico y las orejas');
  dog.destroy();
});

test('bajo el viaducto las patas y el cuerpo siguen en la calle al recuperar la ruta', async () => {
  const dog = await dogWithModel();
  const floor = .08;
  const point = () => new THREE.Vector3(0, 6, 0);
  dog.navigation = {
    district: { getGroundHeight: () => 6, getMovementGroundHeight: (x, z, height) => height < 2 ? floor : 6 },
    nearest: () => 0, point,
    route: (_, target) => [point(), target.clone()],
  };
  dog.befriend();
  dog.resetNear(new THREE.Vector3(0, floor, 0));
  const player = new THREE.Vector3(0, floor, 6);
  for (let i = 0; i < 45; i++) {
    dog.update(1 / 60, player);
    assert.equal(dog.position.y, floor);
    assert.ok(Math.max(...plantar(dog)) < .13, 'las patas no buscan la cara superior del puente');
  }
  assert.ok(dog.position.z > 1, 'el primer nodo se descarta aunque esté a otra altura');
  dog.destroy();
});

test('en la transición al trote alterna las patas traseras y recoge los codos en sentido opuesto a las rodillas', async () => {
  const dog = await dogWithModel();
  const upper = new THREE.Vector3(), lower = new THREE.Vector3(), paw = new THREE.Vector3();
  dog.state = 'follow';
  dog.speed = 1.92; // punto medio de la mezcla de paso y trote
  let alternate = 0;
  for (let i = 0; i < 120; i++) {
    dog.position.z += dog.speed / 60;
    dog._groundAndPlace();
    dog._animate(1 / 60);
    let left;
    for (const [index, leg] of dog._stride.legs.entries()) {
      leg.upper.getWorldPosition(upper);
      leg.lower.getWorldPosition(lower);
      leg.paw.getWorldPosition(paw);
      const fraction = (lower.y - upper.y) / (paw.y - upper.y);
      const bend = lower.z - THREE.MathUtils.lerp(upper.z, paw.z, fraction);
      assert.ok(index < 2 ? bend < 0 : bend > 0, `flexión de la pata ${index}`);
      if (index === 2) left = paw.y;
      if (index === 3 && Math.abs(left - paw.y) > .02) alternate++;
    }
  }
  assert.ok(alternate > 80, 'las dos traseras no se levantan y bajan al tiempo');
  dog.destroy();
});
