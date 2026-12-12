import * as THREE from 'three';
import { TILE_SIZE } from '../../utils/constants.js';
import { RINCON } from '../../data/cambuche.js';
import { streetWetness } from '../../character/streetMaterials.js';
import { inLakeTerrain, lakeRadius, onLakeBridge } from './LakePark.js';
import { onCalle72Landing } from './Calle72Landing.js';
import { unit } from './StreetBatch.js';
import { chainSunField } from './SunFieldShader.js';
import { pradoAtlas } from './PradoAtlas.js';

const T = TILE_SIZE, ROW = 7, HIGH = 11, LOW = 7;
// Medio ancho de hoja, inclinación, viento y flexión al pisar, en metros.
const MARGIN = .34;
// Conserva el claro del tendedero y cuenta la semidiagonal del guacal
// y el borde del balde incluso si cambia el ángulo de la entrada.
const PATIO = Math.max(3.12, Math.hypot(RINCON.guacal.x, RINCON.guacal.z) + .29,
  Math.hypot(RINCON.balde.x, RINCON.balde.z) + .15);
const MAX_SIDE = 2 * Math.ceil((HIGH + T / 2) / T) + 1;
const CAPACITY = MAX_SIDE * MAX_SIDE * ROW * ROW + 512;

function geometry() {
  const g = new THREE.InstancedBufferGeometry();
  // Tres abanicos de distinto tamaño. Se abren desde el centro para que,
  // vistos desde arriba, se vea la mata entera y no una cruz.
  const p = [], n = [], uv = [], indices = [];
  for (const [angle, half, height, lean] of [[0, .83, 1, .39], [2.35, .76, .82, .53], [4.06, .68, .71, .61]]) {
    const i = p.length / 3, c = Math.cos(angle), s = Math.sin(angle);
    for (const side of [-1, 1, 1, -1]) {
      const top = p.length >= (i + 2) * 3, along = side * half * (top ? 1 : .68);
      const across = top ? lean : .12;
      p.push(along * c - across * s, top ? height : 0, along * s + across * c);
      n.push(0, 1, 0);
      uv.push(side > 0 ? 1 : 0, top ? 1 : 0);
    }
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  for (const name of ['pradoRoot', 'pradoForm']) {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage));
  }
  g.setIndex(indices);
  g.instanceCount = 0;
  g.boundingBox = new THREE.Box3();
  g.boundingSphere = new THREE.Sphere();
  return g;
}

function grassMaterial(walker, time) {
  const material = new THREE.MeshStandardMaterial({
    name: 'Prado · hierba corta', map: pradoAtlas(), roughness: .98, side: THREE.DoubleSide, alphaTest: .46,
  });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { pradoWalker: walker, pradoTime: time, pradoWet: streetWetness });
    shader.vertexShader = /* glsl */`
      uniform vec4 pradoWalker;
      uniform float pradoTime;
      uniform float pradoWet;
      attribute vec4 pradoRoot;
      attribute vec4 pradoForm;
      varying float pradoLight;
    ` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
      #include <begin_vertex>
      bool planter = pradoRoot.y > .4;
      float tile = gl_VertexID < (planter ? 8 : 4) ? pradoForm.z : pradoForm.w;
      vMapUv = (vec2(mod(tile, 4.), floor(tile * .25)) + uv * vec2(.94, .89) + vec2(.03, .05)) / vec2(4., 3.);
      vec2 side = pradoForm.xy;
      vec2 outwards = pradoRoot.xz - pradoWalker.xz;
      float dist = length(outwards);
      float reach = planter ? pradoWalker.w + 15. : pradoWalker.w;
      float growth = 1. - smoothstep(reach * (planter ? .74 : .54), reach, dist);
      float press = planter ? 0. : (1. - smoothstep(.08, .55, dist)) * (1. - smoothstep(.2, .65, abs(pradoWalker.y - pradoRoot.y)));
      float pulse = sin(pradoTime * 1.55 + dot(pradoRoot.xz, vec2(.92, 1.37)));
      float sway = (.065 * pulse + .03 * sin(pradoTime * 3.2 + pradoRoot.z * 5.)) * (planter ? .32 : .8 + .2 * pradoWet);
      transformed.xz = pradoRoot.xz + mat2(side, vec2(-side.y, side.x)) * position.xz * growth;
      transformed.xz += position.y * growth * (pradoRoot.w * sway * vec2(1., .54) + .035 * press * outwards / max(dist, .08));
      transformed.y = pradoRoot.y - (pradoRoot.y < .055 ? .022 : .006) + position.y * pradoRoot.w * growth * (1. - .84 * press);
      pradoLight = (.87 + .15 * position.y + .14 * side.x * 4.) * (1. - .26 * pradoWet);
    `);
    shader.fragmentShader = 'varying float pradoLight;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= pradoLight;')
      // La luz alcanza la mata desde arriba, incluso por el reverso de los recortes.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');
  };
  material.customProgramCacheKey = () => 'prado-cercano';
  return chainSunField(material);
}

/** Solo la hoja corta llega al campamento. Quedan despejados el anillo, el patio
 * completo y los sitios donde pueden reaparecer bolsas con el aura encendida. */
function clearGround(x, z, shelter, spawn) {
  const camp = (x - shelter.x) ** 2 + (z - shelter.z) ** 2;
  if (camp < (PATIO + MARGIN) ** 2 || onCalle72Landing(x, z, MARGIN)) return false;
  const gx = Math.round((x - 2 * T) / (3 * T)) * 3 * T + 2 * T;
  const gz = Math.round((z - 2 * T) / (3 * T)) * 3 * T + 2 * T;
  // El aura de la bolsa alcanza 85 cm y pulsa hasta un 15 % más.
  if ((x - gx) ** 2 + (z - gz) ** 2 > (.85 * 1.15 + MARGIN) ** 2) return true;
  return (gx - shelter.x) ** 2 + (gz - shelter.z) ** 2 < 36 || (gx - spawn.x) ** 2 + (gz - spawn.z) ** 2 < 36;
}

// Una sola consulta al entrar en cada tile. La GPU recibe solo las matas cercanas;
// cada posición del mapa sale siempre de la misma semilla aunque se vuelva en bus.
export function buildNearGrass({ map, groundHeight, shelter, spawn, benches, vendors, wear, windTime }) {
  const g = geometry(), walker = { value: new THREE.Vector4() };
  const mesh = new THREE.Mesh(g, grassMaterial(walker, windTime));
  mesh.name = 'Prado · mechones cercanos';
  mesh.userData.noMerge = true;
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  const { pradoRoot: roots, pradoForm: forms } = g.attributes;
  const reserved = [...benches, ...vendors.map(v => v.position)];
  const cache = new Map();
  function tilePatches(tx, tz) {
    const key = tz * map[0].length + tx;
    if (cache.has(key)) return cache.get(key);
    const x0 = tx * T, z0 = tz * T, list = [], shore = inLakeTerrain(x0, z0);
    const flatHeight = shore ? null : groundHeight(x0, z0);
    const seats = reserved.filter(p => Math.abs(x0 - p.x) < 2.6 && Math.abs(z0 - p.z) < 2.6);
    for (let ix = 0; ix < ROW; ix++) for (let iz = 0; iz < ROW; iz++) {
      const a = tx * ROW + ix, b = tz * ROW + iz;
      const x = x0 - T / 2 + (ix + unit(a, b, 1)) * T / ROW;
      const z = z0 - T / 2 + (iz + unit(a, b, 2)) * T / ROW;
      const col = Math.round((x + Math.sign(x - x0) * MARGIN) / T);
      const row = Math.round((z + Math.sign(z - z0) * MARGIN) / T);
      if (map[tz][col] !== 'grass' || map[row]?.[tx] !== 'grass' || map[row][col] !== 'grass') continue;
      if (!clearGround(x, z, shelter, spawn) || seats.some(p => (x - p.x) ** 2 + (z - p.z) ** 2 < 1.35 ** 2)) continue;
      if (onLakeBridge(x - MARGIN - .1, z) || onLakeBridge(x + MARGIN + .1, z)) continue;
      // A mitad de la pendiente aún hay pasto. Más abajo quedan arena y juncos.
      if (shore && lakeRadius(x, z) < 1.045) continue;
      const y = flatHeight ?? groundHeight(x, z);
      if (!Number.isFinite(y) || y < (shore ? -.075 : .056) || y > .064) continue;
      const wearValue = wear ? wear.data[Math.floor(z + T / 2) * wear.width + Math.floor(x + T / 2)] / 255 : 0;
      const worn = THREE.MathUtils.smoothstep(wearValue, .15, .47);
      const patch = .5 + .25 * Math.sin(x * 2.33 + z) + .25 * Math.cos(z * 3.1 - x * 1.37);
      if (unit(a, b, 3) < .06 + .32 * patch + (shore ? .35 : .67) * worn) continue;
      const angle = unit(a, b, 4) * Math.PI * 2, width = .185 + unit(a, b, 5) * .092;
      const height = (.086 + unit(a, b, 6) * .115 + .058 * patch) * (1 - .54 * worn) + (shore ? .055 : 0);
      const roll = unit(a, b, 7);
      const cell = roll < .038 ? (patch > .53 ? 6 : 7) : roll < .19 ? 5 : Math.floor(unit(a, b, 8) * 5);
      list.push(x, y, z, height, Math.cos(angle) * width, Math.sin(angle) * width, cell, Math.floor(unit(a, b, 9) * 5));
    }
    const patches = new Float32Array(list);
    // Cabe el círculo completo más una franja para caminar y volver sobre los pasos.
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(key, patches);
    return patches;
  }

  let lastX, lastZ, lastReach, flowerbeds = [];
  mesh.userData.setPlanters = boxes => {
    // La misma pasada para las materas, con brotes más altos y recogidos
    // dentro de sus 34 cm. Nunca nacen sobre el andén ni bajo las losas.
    flowerbeds = boxes.map(({ x, y, z, c, s, largo, seed }) => {
      const plants = [], count = Math.ceil((largo - .16) / .107), hue = 9 + Math.floor(unit(seed, 1) * 3);
      for (let i = 0; i < count; i++) {
        const offset = (i / (count - 1) - .5) * (largo - .34), turn = unit(seed, i, 30) * Math.PI * 2;
        const side = (i % 2 ? 1 : -1) * (.026 + unit(seed, i, 32) * .016);
        const cell = i % 3 === 1 ? 8 : hue;
        const stem = (cell === 8 ? .17 : .28) + unit(seed, i, 31) * .14;
        plants.push(x + c * offset + s * side, y, z - s * offset + c * side, stem, .119 * Math.cos(turn), .119 * Math.sin(turn), cell, 8);
      }
      return { x, z, plants };
    });
    lastReach = null;
  };
  mesh.userData.update = (player, low) => {
    if (!player) return;
    const reach = low ? LOW : HIGH;
    walker.value.set(player.x, player.y ?? .06, player.z, reach - 1.5);
    const cx = Math.round(player.x / T), cz = Math.round(player.z / T);
    if (cx === lastX && cz === lastZ && reach === lastReach) return;
    lastX = cx; lastZ = cz; lastReach = reach;
    const span = Math.ceil((reach + T / 2) / T);
    let count = 0;
    for (let tz = cz - span; tz <= cz + span; tz++) for (let tx = cx - span; tx <= cx + span; tx++) {
      if (map[tz]?.[tx] !== 'grass') continue;
      const p = tilePatches(tx, tz);
      for (let i = 0; i < p.length; i += 8) {
        if ((p[i] - cx * T) ** 2 + (p[i + 2] - cz * T) ** 2 > reach * reach) continue;
        roots.setXYZW(count, p[i], p[i + 1], p[i + 2], p[i + 3]);
        forms.setXYZW(count, p[i + 4], p[i + 5], p[i + 6], p[i + 7]);
        count++;
      }
    }
    const lawn = count, limit = reach + 16;
    for (const { x, z, plants } of flowerbeds) {
      if ((x - cx * T) ** 2 + (z - cz * T) ** 2 > limit * limit) continue;
      for (let i = 0; i < plants.length && count < CAPACITY; i += 8) {
        roots.setXYZW(count, plants[i], plants[i + 1], plants[i + 2], plants[i + 3]);
        forms.setXYZW(count, plants[i + 4], plants[i + 5], plants[i + 6], plants[i + 7]);
        count++;
      }
    }
    g.instanceCount = count;
    mesh.visible = count > 0;
    if (!count) return;
    for (const attr of [roots, forms]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * 4);
      attr.needsUpdate = true;
    }
    g.boundingSphere.center.set(cx * T, .15, cz * T);
    g.boundingSphere.radius = count > lawn ? limit + 1 : reach + MARGIN;
    g.boundingSphere.getBoundingBox(g.boundingBox);
  };
  mesh.userData.update(spawn, false);
  return mesh;
}
