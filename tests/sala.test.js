import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GridHelper, Mesh, Raycaster, Scene, Vector3 } from 'three';
import { PRUEBAS } from '../src/sala/pruebas.js';
import { montarPista } from '../src/sala/pistaFrenado.js';
import { montarCancha } from '../src/sala/canchaBarrio.js';
import { limitesPatio } from '../src/sala/limitesPatio.js';

test('cada prueba de la sala tiene id único, nombre, descripción y montaje', () => {
  const ids = PRUEBAS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'ids repetidos');
  for (const p of PRUEBAS) {
    assert.match(p.id, /^[a-z]+$/, `${p.id}: el id va en la URL (?prueba=)`);
    assert.ok(p.nombre && p.descripcion, p.id);
    assert.equal(typeof p.montar, 'function', p.id);
  }
});

test('la pista conserva el suelo mojado al anochecer y deja libres sus recursos al cerrar', t => {
  const scene = new Scene(), ground = new Mesh(), grid = new GridHelper();
  scene.add(ground, grid);
  const azar = Math.random;
  const pista = montarPista({ scene, ground, hour: 13 });
  t.after(() => {
    pista.dispose();
    for (const m of [ground, grid]) { m.geometry.dispose(); m.material.dispose(); }
  });
  assert.equal(Math.random, azar);
  assert.ok(!ground.visible && !grid.visible);
  const piso = scene.getObjectByName('Asfalto de la pista');
  const focos = piso.parent.children.filter(m => m.isSpotLight);
  assert.ok(focos.length > 0 && focos.every(luz => !luz.visible));
  const seco = piso.material.roughness;
  pista.mojar(true);
  pista.cambiarHora(22);
  assert.ok(piso.material.roughness < seco);
  assert.ok(focos.every(luz => luz.visible && luz.intensity > 0));
  pista.mojar(false);
  assert.equal(piso.material.roughness, seco);
  const recursos = [piso.geometry, piso.material, piso.material.map, piso.material.roughnessMap, piso.material.bumpMap];
  const liberados = recursos.map(() => 0);
  recursos.forEach((recurso, i) => recurso.addEventListener('dispose', () => liberados[i]++));
  pista.dispose();
  pista.dispose();
  assert.ok(liberados.every(n => n === 1));
  assert.ok(ground.visible && grid.visible);
  assert.deepEqual(scene.children, [ground, grid]);
});

test('la cancha deja libre el giro de cámara y el jugador se detiene en los cuatro cercos visibles', t => {
  const scene = new Scene(), cancha = montarCancha({ scene });
  t.after(() => cancha.dispose());
  const muros = limitesPatio(cancha.limites, 3), radio = .3;
  scene.updateMatrixWorld();
  // El pasamanos del fondo se mide fuera de la boca del arco.
  for (const [x, z] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) {
    const pies = new Vector3(0, 0, x ? 3.5 : .51), rumbo = new Vector3(x, 0, z);
    const rayo = new Raycaster(pies.clone().setY(x ? .92 : .85), rumbo);
    const [cerco] = rayo.intersectObject(scene);
    const tope = muros.resolveMove(pies, rumbo.clone().multiplyScalar(20), radio);
    assert.ok(cerco && Math.abs(cerco.distance - pies.distanceTo(tope) - radio) < .001);
  }
  const centro = new Vector3(0, 1.06, .48);
  for (let i = 0; i < 16; i++) {
    const giro = i * Math.PI / 8;
    const direccion = new Vector3(Math.sin(giro), Math.tan(.12), Math.cos(giro)).normalize();
    assert.equal(new Raycaster(centro, direccion, 0, 9).intersectObject(scene).length, 0);
  }
});

test('la cancha enciende sus focos de noche y se desmonta sin retirar el disco ni dejar recursos propios', t => {
  const scene = new Scene(), ground = new Mesh(), grid = new GridHelper(), disco = new Mesh();
  scene.add(ground, grid, disco);
  const azar = Math.random;
  const cancha = montarCancha({ scene, ground, hour: 22 });
  t.after(() => {
    cancha.dispose();
    for (const m of [ground, grid, disco]) { m.geometry.dispose(); m.material.dispose(); }
  });
  assert.equal(Math.random, azar);
  assert.ok(!ground.visible && !grid.visible && disco.visible);
  const gradas = scene.getObjectByName('Gradas y muros');
  const luces = gradas.parent.children.filter(m => m.isSpotLight);
  assert.ok(luces.length > 0 && luces.every(l => l.visible && l.intensity > 0));
  cancha.cambiarHora(13);
  assert.ok(luces.every(l => !l.visible && l.intensity === 0));
  const recursos = [gradas.geometry, gradas.material, gradas.material.map, gradas.material.bumpMap, gradas.material.roughnessMap];
  const liberados = recursos.map(recurso => t.mock.method(recurso, 'dispose'));
  cancha.dispose();
  cancha.dispose();
  assert.ok(liberados.every(fn => fn.mock.callCount() === 1));
  assert.ok(ground.visible && grid.visible && disco.visible);
  assert.deepEqual(scene.children, [ground, grid, disco]);
});
