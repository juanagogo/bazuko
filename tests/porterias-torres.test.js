import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Bogota } from '../src/world/districts/Bogota.js';
import { BuildingVisibility } from '../src/world/bogota/BuildingVisibility.js';
import { buildUrbanBuilding, planUrbanBuildings, URBAN_DESIGNS } from '../src/world/bogota/UrbanBuildings.js';
import { buildSmallBuilding, SMALL_BUILDING } from '../src/world/bogota/SmallBuilding.js';
import { BALDOSA } from '../src/world/bogota/fachadaTorres.js';

const material = () => new THREE.MeshStandardMaterial();
const paleta = () => ({
  facades: URBAN_DESIGNS.map(material),
  ...Object.fromEntries(['roof', 'interior', 'concrete', 'trim', 'rail', 'glass'].map(key => [key, material()]))
});

test('desde la acera se ve el fondo de la portería entre las dos hojas y por encima del zócalo', () => {
  const solares = planUrbanBuildings(new Bogota()._layout()), base = paleta(), acabados = new Set();
  for (const solar of solares) {
    const edificio = buildUrbanBuilding(solar, base);
    edificio.root.updateMatrixWorld(true);
    for (const [cara, dx, dz] of [[0, 1, 0], [1, -1, 0], [4, 0, 1], [5, 0, -1]]) {
      const pared = edificio.walls.get(cara);
      const ver = (u, y) => {
        const x = solar.x + dx * (solar.width / 2 + 2) + dz * u;
        const z = solar.z + dz * (solar.depth / 2 + 2) - dx * u;
        const rayo = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(-dx, 0, -dz));
        return rayo.intersectObject(pared, true)[0];
      };
      const fondo = ver(.42, 1.87), manija = ver(.12, 1.25);
      assert.ok(fondo.distance > 3.1 && fondo.distance <= 4.01, 'el fondo se retranquea entre 1,1 y 2 m');
      assert.ok(manija.distance < 1.95 && manija.distance > 1.9, 'el tirador sobresale menos de diez centímetros');
      assert.equal(fondo.object, manija.object, 'el interior y la carpintería forman un solo lote');
      assert.equal(ver(.42, .43).object.name, 'Entrada');
      assert.ok(fondo.object.userData.visualOnly && fondo.object.geometry.index);
      acabados.add(fondo.object.material);
    }
  }
  assert.equal(acabados.size, 1);
});

test('la portería comparte la luz de la fachada, conserva su color al agrupar y se atenúa con la pared', () => {
  const anterior = globalThis.document;
  const contexto = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) }, {
    get: (obj, key) => obj[key] ?? (() => {})
  });
  globalThis.document = { createElement: () => ({ getContext: () => contexto }) };
  try {
    const solar = planUrbanBuildings(new Bogota()._layout()).find(p => p.design === 'esquina-acristalada');
    const shell = buildUrbanBuilding(solar, paleta()), visibilidad = new BuildingVisibility();
    const pieza = shell.walls.get(5).children.find(m => m.name.startsWith('Portería'));
    const edificio = visibilidad.register(shell), cerrada = visibilidad.buildClosedView();
    const m = pieza.material, lote = cerrada.children.find(o => o.material.map === m.map);
    assert.ok(m.map?.isTexture && m.emissiveMap?.isTexture);
    assert.equal(m.emissiveMap, lote.material.emissiveMap);
    assert.equal(lote.geometry.attributes.color.count, lote.geometry.attributes.position.count);
    assert.equal(lote.geometry.attributes.vidrio.count, lote.geometry.attributes.position.count);
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    lote.material.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /vVidrio = vidrio/);
    assert.match(shader.fragmentShader, /getIBLRadiance\(geometryViewDir, nCristal/);
    assert.ok(shader.uniforms.uSunField);
    const ciudad = { props: [], facadeMats: [m], buildingVisibility: visibilidad };
    Bogota.prototype.setNightMode.call(ciudad, true);
    assert.ok(m.emissiveIntensity > 0);
    assert.equal(lote.material.emissiveIntensity, m.emissiveIntensity);
    Bogota.prototype.setNightMode.call(ciudad, false);
    assert.equal(m.emissiveIntensity, 0);
    const frente = edificio.wallParts.find(p => p.object === shell.walls.get(5));
    visibilidad._fade(frente, true, 1);
    assert.equal(m.opacity, 0);
    assert.equal(lote.material.opacity, 1);
  } finally {
    if (anterior === undefined) delete globalThis.document;
    else globalThis.document = anterior;
  }
});

test('los vanos del solar de ocho metros llegan enteros a la esquina y siguen el ritmo de sus marcos', () => {
  const solar = planUrbanBuildings(new Bogota()._layout()).find(p => p.width === 8 && p.design === 'marcos-verticales');
  const shell = buildUrbanBuilding(solar, paleta());
  const esquinas = new Set();
  for (const [cara, pared] of shell.walls) {
    const uv = pared.children[0].geometry.attributes.uv;
    const vanos = (uv.getX(1) - uv.getX(0)) * BALDOSA.vanos;
    assert.ok(Math.abs(vanos - 3) < 1e-5);
    const eje = cara < 2 ? 'z' : 'x';
    const marcos = pared.children.filter(o => o.name === 'Marco vertical');
    assert.equal(marcos.length, 2);
    for (const marco of marcos) assert.ok(Math.abs(Math.abs(marco.position[eje]) - 4 / 3) < 1e-6);
    const { x, z } = pared.getObjectByName('Pilar de esquina').position;
    assert.ok(Math.abs(x) > 3.9 && Math.abs(z) > 3.9);
    esquinas.add([Math.sign(x), Math.sign(z)].join(','));
    const vidrio = pared.getObjectByName('Entrada').material;
    assert.ok(pared.children.some(o => o.userData.buildingDetails && o.material === vidrio),
      'la entrada y los vidrios de los pisos altos se agrupan con el mismo material');
  }
  assert.equal(esquinas.size, 4, 'cada esquina tiene un pilar');
});

test('los balcones del separador vuelan sólo hacia el césped y se agrupan en los mismos cinco acabados', () => {
  const edificio = buildSmallBuilding(), { x, z, width, depth } = SMALL_BUILDING;
  const ciudad = new Bogota();
  ciudad.group.add(edificio);
  ciudad._mergeStatic();
  const lotes = ciudad.group.children.filter(o => o.isMesh);
  assert.equal(new Set(lotes.map(o => o.material)).size, 5);
  assert.ok(lotes.reduce((sum, o) => sum + o.geometry.index.count / 3, 0) < 6000);
  let salientes = 0;
  for (const lote of lotes) {
    const { position, color } = lote.geometry.attributes;
    if (lote.material.vertexColors) assert.equal(color.count, position.count);
    for (let j = 0; j < position.count; j++) {
      assert.ok(Math.abs(position.getX(j) - x) < width / 2 + .24, 'ningún balcón sale hacia los carriles');
      if (Math.abs(position.getZ(j) - z) > depth / 2 + .4) {
        assert.ok(position.getY(j) >= 2.6, 'queda paso libre bajo la marquesina');
        salientes++;
      }
    }
  }
  assert.ok(salientes > 0);
});
