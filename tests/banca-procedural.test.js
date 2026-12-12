import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3, Raycaster } from 'three';
import { createCharacter } from '../src/character/character.js';
import { BENCH_EXIT, benchPush } from '../src/character/stances.js';
import { Banca } from '../src/world/props/Banca.js';
import { CHARACTER_SCALE } from '../src/utils/constants.js';

const arriba = new Vector3(0, 1, 0), abajo = new Vector3(0, -1, 0);
const mundo = nodo => nodo.getWorldPosition(new Vector3());
const lados = ['left', 'right'];
function ensayo(t, look = {}, talla = CHARACTER_SCALE, yaw = 1.36) {
  const banca = new Banca(new Vector3(72.17, 1.15, -63.81), yaw).group;
  const actor = new Group(), modelo = createCharacter({ v: 2, ...look }), huesos = modelo.ragdollRig;
  actor.add(modelo.group);
  modelo.group.scale.setScalar(talla);
  banca.add(actor);
  const local = nodo => banca.worldToLocal(mundo(nodo));
  const posar = (rise, tiempo = 0, extra = {}, dt = 1 / 60) => {
    actor.position.set(0, 0, .1 + BENCH_EXIT * benchPush(rise));
    const antes = actor.position.clone();
    modelo.update(dt, { stance: 'banca', speed: 0, bench: { player: true, rise, advance: 0, yaw, portal: false },
      movement: { grounded: true }, t: tiempo, ...extra });
    assert.deepEqual(actor.position, antes);
    assert.equal(modelo.group.position.lengthSq(), 0);
    banca.updateMatrixWorld(true);
  };
  t.after(() => {
    modelo.dispose();
    banca.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  });
  return { banca, actor, modelo, huesos, local, posar };
}

function suela(banca, pie) {
  let minimo = Infinity;
  pie.traverse(o => {
    if (!o.isMesh) return;
    const vertices = o.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      const vertice = new Vector3().fromBufferAttribute(vertices, i).applyMatrix4(o.matrixWorld);
      minimo = Math.min(minimo, vertice.y - banca.position.y);
    }
  });
  return minimo;
}

// Distancia entre las caras de los listones y de la ropa.
function separacion(banca, prenda, inicio = .145, fin = .245) {
  let diferencia = Infinity;
  const tablas = banca.children.slice(0, 4);
  const rayo = new Raycaster();
  const x = banca.worldToLocal(mundo(prenda)).x;
  for (let z = inicio; z <= fin; z += .003) {
    const punto = banca.localToWorld(new Vector3(x, 1, z));
    rayo.set(punto, abajo);
    const tabla = rayo.intersectObjects(tablas, false)[0];
    if (!tabla) continue;
    punto.y -= 1;
    rayo.set(punto, arriba);
    const tela = rayo.intersectObject(prenda, true)[0];
    if (tela) diferencia = Math.min(diferencia, tela.point.y - tabla.point.y);
  }
  return diferencia;
}

function pantalon(huesos) {
  let prenda;
  huesos.spine.traverse(o => {
    if (o.geometry?.type === 'CylinderGeometry' && o.geometry.parameters.height === .12) prenda = o;
  });
  return prenda;
}

test('la parte trasera del pantalón queda apoyada incluso al respirar y girar los hombros', t => {
  for (const [talla, contextura] of [[.92, 'delgado'], [1.15, 'normal'], [1.24, 'robusto']]) {
    const { huesos, banca, posar } = ensayo(t, { contextura }, talla);
    const cintura = pantalon(huesos);
    cintura.updateMatrix();
    const original = cintura.matrix.clone();
    for (const [tiempo, look] of [[0, 0], [1.4, .87], [3.1, -.87]]) {
      posar(0, tiempo, { look });
      const distancia = separacion(banca, cintura, .035, .095);
      assert.ok(Math.abs(distancia) < .002, `hueco bajo el pantalón ${distancia}`);
    }
    posar(.4, 3.3, { speed: 1.7 });
    assert.deepEqual(cintura.matrix, original);
  }
});

test('la pose se sienta sobre los listones con las dos suelas en el piso y las manos en los muslos', t => {
  for (const [talla, zapatos, contextura, cuerpo] of [
    [.92, 'chanclas', 'delgado', 'b'], [1, 'tenis', 'normal', 'a'], [CHARACTER_SCALE, 'botas', 'normal', 'b'],
    [CHARACTER_SCALE * 1.08, 'tenis', 'robusto', 'a']
  ]) {
    const { modelo, banca, huesos, local, posar } = ensayo(t, { zapatos, contextura, cuerpo }, talla);
    posar(0);
    assert.ok(local(huesos.hips).z < .24 && local(huesos.hips).z > 0);
    const ancho = contextura === 'delgado' ? .86 : contextura === 'robusto' ? 1.2 : 1;
    const radio = .085 * Math.sqrt(ancho) * (cuerpo === 'b' ? 1.04 : 1);
    for (const lado of lados) {
      const pie = huesos[lado + 'Foot'], pierna = huesos[lado + 'UpLeg'];
      const mano = modelo.anclaGolpe(lado === 'left' ? 'L' : 'R', 'punos');
      const apoyo = pierna.worldToLocal(mundo(mano));
      assert.ok(Math.abs(separacion(banca, pierna)) < .003, 'contacto del pantalón con el listón');
      assert.ok(Math.abs(suela(banca, pie)) < 1e-6, 'suela plana');
      assert.ok(local(pie).z > .4 && local(pie).z < .51);
      assert.ok(local(huesos[lado + 'Leg']).z > .38, 'rodilla por delante de la madera');
      assert.ok(Math.abs(apoyo.x) < .01 && Math.abs(apoyo.z - radio - .07) < .005);
      assert.ok(apoyo.y < -.12 && apoyo.y > -.21);
    }
  }
});

test('la salida y el regreso mantienen la suela plantada mientras se carga el peso', t => {
  for (const [hz, talla, zapatos] of [[30, .92, 'chanclas'], [60, 1.15, 'tenis'], [144, 1.08, 'botas']]) {
    const { modelo, banca, local, huesos, posar } = ensayo(t, { zapatos }, talla, -.82);
    for (const [sale, duracion] of [[false, .86], [true, .72]]) {
      let apoyo, previa, avance = 0, salto = 0, bajo = Infinity, alto = -Infinity;
      const cuadros = Math.ceil(hz * duracion);
      for (let i = 0; i <= cuadros; i++) {
        const q = sale ? i / cuadros : 1 - i / cuadros;
        posar(q, i / hz, {}, 1 / hz);
        const pies = lados.map(lado => local(huesos[lado + 'Foot']));
        if (q < .63) {
          apoyo ??= pies;
          for (let j = 0; j < 2; j++) assert.ok(pies[j].distanceTo(apoyo[j]) < 1e-6);
        }
        for (const lado of lados) {
          const pie = huesos[lado + 'Foot'];
          const suelo = suela(banca, pie);
          assert.ok(suelo >= -.016 && suelo < .002, `suela ${suelo} a ${q}`);
          bajo = Math.min(bajo, -pie.position.y);
          alto = Math.max(alto, -pie.position.y);
        }
        const marcas = [local(huesos.head), local(huesos.leftLeg), local(modelo.anclaGolpe('R', 'punos'))];
        if (previa) for (let j = 0; j < marcas.length; j++) salto = Math.max(salto, marcas[j].distanceTo(previa[j]) * hz);
        previa = marcas;
        avance = Math.max(avance, marcas[0].z - local(huesos.hips).z);
      }
      assert.ok(avance > .29 && avance < .45, 'inclina el tronco al cargar el peso');
      assert.ok(salto < 2.3, 'ninguna articulación salta de un cuadro al siguiente');
      assert.ok(bajo > .23 && alto < .44, 'la pernera cambia gradualmente con la postura');
    }
  }
});

test('la mirada acompaña los giros y la respiración mueve la espalda sin mover los pies', t => {
  const { local, huesos, posar } = ensayo(t);
  const mirada = () => new Vector3(0, 0, 1).applyQuaternion(huesos.head.quaternion);
  posar(0, 1, { look: -.72 });
  const pie = local(huesos.leftFoot);
  assert.ok(mirada().x < -.48);
  posar(0, 1, { look: .72 });
  assert.ok(mirada().x > .48);
  const espalda = huesos.spine.quaternion.clone(), cabeza = huesos.head.quaternion.clone();
  posar(0, 2.6, { look: .72 });
  assert.ok(espalda.angleTo(huesos.spine.quaternion) > .012);
  assert.ok(cabeza.angleTo(huesos.head.quaternion) > .01);
  assert.ok(local(huesos.leftFoot).distanceTo(pie) < 1e-7);
});

test('el saludo gira suavemente, asiente y vuelve al frente sin desanclar manos o pies', t => {
  for (const lado of [-1, 1]) {
    let inicio;
    for (const hz of [30, 60, 144]) {
      const { modelo, banca, huesos, local, posar } = ensayo(t, {}, 1.15, -1.2);
      const eye = banca.localToWorld(new Vector3(lado * .77, 1.35, .2));
      const look = lado * .87;
      const saludar = (nod = 0, dt = 1 / hz) => posar(0, 0, {
        bench: { player: true, rise: 0, eye, nod, look }, look
      }, dt);
      const direccion = () => banca.worldToLocal(huesos.head.localToWorld(new Vector3(0, 0, 1)))
        .sub(local(huesos.head)).normalize();
      posar(0);
      const pie = local(huesos.leftFoot), mano = local(modelo.anclaGolpe('R', 'punos'));
      saludar();
      assert.ok(lado * direccion().x > 0 && lado * direccion().x < .16);
      for (let i = 1; i < hz / 6; i++) saludar();
      inicio ??= direccion();
      assert.ok(direccion().distanceTo(inicio) < .002);
      for (let i = 0; i < hz / 2; i++) saludar();
      const atento = direccion();
      assert.ok(lado * atento.x > .7);
      saludar(.19, 0);
      assert.ok(direccion().distanceTo(atento) < 1e-6);
      for (let i = 0; i < hz / 4; i++) saludar(.19);
      assert.ok(direccion().y < atento.y - .11, 'inclina la cabeza');
      assert.ok(local(huesos.leftFoot).distanceTo(pie) < 1e-6);
      assert.ok(local(modelo.anclaGolpe('R', 'punos')).distanceTo(mano) < .005);
      posar(0, 0, {}, 1 / hz);
      assert.ok(lado * direccion().x > .55, 'no vuelve al frente de golpe');
      for (let i = 0; i < hz / 2; i++) posar(0, 0, {}, 1 / hz);
      assert.ok(Math.abs(direccion().x) < .012);
      saludar(.19, .25);
      posar(0, 0, { speed: 1.5 });
      posar(0);
      assert.ok(Math.abs(direccion().x) < .012, 'olvida el saludo al interrumpir la pose');
    }
  }
});

test('invertir la transición o salir caminando restaura exactamente las proporciones', t => {
  const { modelo, huesos, posar } = ensayo(t);
  const pose = () => Object.values(huesos).flatMap(o => [...o.position.toArray(), ...o.quaternion.toArray()])
    .map(x => x === 0 ? 0 : x); // 0 y −0 representan la misma rotación.
  modelo.update(0);
  const normal = pose();
  posar(.42, 2, {}, 0);
  const parcial = pose();
  posar(0, 2, {}, 0);
  posar(.42, 2, {}, 0);
  assert.deepEqual(pose(), parcial);
  posar(.42, 2, { speed: 1.6 }, 0);
  assert.deepEqual(pose(), normal);
  for (const lado of lados) {
    assert.equal(huesos[lado + 'Foot'].position.y, -.24);
    assert.equal(huesos[lado + 'Leg'].position.y, -.24);
    huesos[lado + 'UpLeg'].traverse(o => { if (o.isGroup) assert.equal(o.scale.y, 1); });
  }
  posar(.34, 2, {}, 0);
  posar(1, 2, {}, 0);
  assert.deepEqual(pose(), normal);
});

test('cambiar la ropa sentado sigue usando el tobillo de reposo para construir cada zapato', t => {
  const { modelo, banca, huesos, posar } = ensayo(t);
  for (const zapatos of ['tenis', 'botas', 'chanclas', 'tenis']) {
    posar(0);
    modelo.setLook({ v: 2, zapatos, estatura: .94 });
    posar(0);
    for (const lado of lados) assert.ok(Math.abs(suela(banca, huesos[lado + 'Foot'])) < 1e-6);
  }
});
