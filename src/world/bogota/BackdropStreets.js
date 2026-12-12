import * as THREE from 'three';
import { sinGastarAzar } from './concretoViaducto.js';
import { SUN_FIELD_SIDEWAYS } from './SunFieldShader.js';

const WIDTH = 768, HEIGHT = 640, CELL = 1.5;
const REACH = 6, MAX_HEIGHT = 64;

/**
 * Un único plano de dos canales para todo el suelo exterior. R guarda la distancia hasta
 * la fachada y G la altura del obstáculo. El andén abraza el retiro real de cada vecino.
 */
export function backdropStreetPlan(entries, cx, cz) {
  const left = cx - WIDTH * CELL / 2, top = cz - HEIGHT * CELL / 2;
  const data = new Uint8Array(WIDTH * HEIGHT * 2);
  for (let i = 0; i < data.length; i += 2) data[i] = 255;
  for (const block of entries) {
    if (block.closedOnly || block.settlement || block.frontage?.[0] === 4) continue;
    if (block.y > 0 && !(block.frontage?.[0] < 0)) continue;
    const turned = Math.abs(Math.sin(block.rotation ?? 0)) > .5;
    const x = block.x - left, z = block.z - top;
    const hw = (turned ? block.d : block.w) / 2, hd = (turned ? block.w : block.d) / 2;
    const x0 = Math.max(0, Math.floor((x - hw - REACH) / CELL)), x1 = Math.min(WIDTH, Math.ceil((x + hw + REACH) / CELL));
    const z0 = Math.max(0, Math.floor((z - hd - REACH) / CELL)), z1 = Math.min(HEIGHT, Math.ceil((z + hd + REACH) / CELL));
    const height = Math.min(255, Math.round(255 * (block.h + (block.y ?? 0)) / MAX_HEIGHT));
    for (let j = z0; j < z1; j++) {
      const dz = Math.max(0, Math.abs((j + .5) * CELL - z) - hd);
      for (let i = x0; i < x1; i++) {
        const dx = Math.max(0, Math.abs((i + .5) * CELL - x) - hw);
        const at = (j * WIDTH + i) * 2;
        const distance = Math.sqrt(dx * dx + dz * dz);
        if (distance === 0) data[at + 1] = Math.max(data[at + 1], height);
        data[at] = Math.min(data[at], Math.round(255 * distance / REACH));
      }
    }
  }
  const texture = sinGastarAzar(0x738db, () => new THREE.DataTexture(data, WIDTH, HEIGHT, THREE.RGFormat));
  texture.name = 'Distancia y altura de manzanas de fondo';
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Alamedas al fondo de las calles. Los grupos caben en claros de la retícula, lejos
 * del jugador y de las prolongaciones de calle. Troncos y copas usan los lotes existentes. */
export function backdropTrees(texture, foot, corridors, excluded, hash) {
  const { cx, cz, hx, hzNorth, hzSouth } = foot;
  const { data } = texture.image;
  const trees = [];
  const open = (x, z, walk) => {
    const outer = Math.hypot((x - cx) / hx, (z - cz) / (z < cz ? hzNorth : hzSouth));
    if (outer > .97) return false;
    const inside = (rect, pad) => x > rect.x0 - pad && x < rect.x1 + pad && z > rect.z0 - pad && z < rect.z1 + pad;
    if (corridors.some(r => inside(r, walk ? 0 : 2)) || excluded.some(r => inside(r, 2))) return false;
    const i = Math.floor((x - cx) / CELL + WIDTH / 2), j = Math.floor((z - cz) / CELL + HEIGHT / 2);
    const dist = data[(j * WIDTH + i) * 2] * REACH / 255;
    return dist >= (walk ? 1.1 : 2.78) && dist < 5.94;
  };
  for (let side = 0; side < 4; side++) {
    const alongX = side % 2 === 0, sign = side < 2 ? 1 : -1;
    const length = 2 * (alongX ? cx : cz);
    for (let i = 0; i < Math.ceil(length / 58); i++) {
      const pick = salt => hash(i + 73, side, 181 + salt);
      // Si los edificios se cierran por completo sobre la cuadra, las copas estrechas
      // caben en los tres metros de andén de las calles que continúan tras el cierre.
      const road = corridors.find(c => c.alongX !== alongX && c.outward === sign
        && Math.floor((alongX ? c.x0 + c.x1 : c.z0 + c.z1) / (2 * 58)) === i);
      for (let j = 0; j < (road ? 48 : 36); j++) {
        const walk = j >= 36;
        const across = 34 + pick(2 * j + 1) * 52;
        const along = !walk ? (i + pick(2 * j)) * 58 : pick(2 * j) < .5
          ? (alongX ? road.x0 : road.z0) - 1.14 : (alongX ? road.x1 : road.z1) + 1.14;
        const tx = alongX ? along : cx + sign * (cx + across);
        const tz = alongX ? cz + sign * (cz + across) : along;
        const dx = (walk ? alongX : pick(73) < .5) ? 0 : 6, dz = dx ? 0 : 6;
        if (!open(tx, tz, walk) || !open(tx + dx, tz + dz, walk)) continue;
        for (const k of [0, 1]) {
          const x = tx + dx * k, z = tz + dz * k;
          const h = 11.65 + pick(75 + k) * 6.4, w = walk ? 3.7 : 4.65 + pick(78 + k) * 2.15;
          const tone = pick(81 + k);
          const color = [.125 + .119 * tone, .238 + .088 * tone, .108 + .034 * tone];
          trees.push({ x, z, w: .33, d: .33, h: h * .57, color: [.26, .193, .145], frontage: [0, 0, 0, 1] });
          trees.push({ x, z, y: h * .315, w, d: w, h: h * .685, color, frontage: [5, .39 + .27 * pick(84 + k), 0, tone] });
          if (!walk && pick(88 + k) < .55) {
            trees.push({ x: x + (k ? -1.52 : 1.52), z: z - 1.08, y: h * .35, w: w * .71, d: w * .71,
              h: h * .47, color, frontage: [5, .55, 0, 1. - tone] });
          }
        }
        break;
      }
    }
  }
  return trees;
}

export const BACKDROP_STREET_GLSL = /* glsl */`
  uniform sampler2D uBackdropStreet;
  uniform vec2 uSunFieldSun;
  uniform float uSunLitFloor;
  varying vec2 vStreetOffset;
  vec3 distantStreet(vec3 base, float light, float night, float overcast) {
    const vec2 scale = 1. / vec2(${(WIDTH * CELL).toFixed(1)}, ${(HEIGHT * CELL).toFixed(1)});
    vec2 uv = .5 + vStreetOffset * scale;
    float dist = texture2D(uBackdropStreet, uv).r * ${REACH.toFixed(1)};
    float sidewalk = 1. - smoothstep(1.85, 2.37, dist);
    float curb = 1. - smoothstep(.09, .31, abs(dist - 2.04));
    float contact = .59 + .41 * smoothstep(0., 1.46, dist);
    vec2 ray = uSunFieldSun / ${SUN_FIELD_SIDEWAYS.toFixed(2)};
    float up = sqrt(max(0., 1. - dot(ray, ray)));
    // Dos lecturas hacia el sol, sin construir una cámara de sombra para la periferia.
    float wall = texture2D(uBackdropStreet, uv + 6. * ray * scale).g * ${MAX_HEIGHT.toFixed(1)};
    float next = texture2D(uBackdropStreet, uv + 15. * ray * scale).g * ${MAX_HEIGHT.toFixed(1)};
    float shade = max(smoothstep(-.2, 1.8, wall - 6. * up), smoothstep(-.1, 3., next - 15. * up));
    vec3 paving = mix(base * 1.26, vec3(.46, .436, .394), sidewalk);
    paving = mix(paving, vec3(.64, .61, .55), curb * .86);
    paving *= 1. - shade * (1. - uSunLitFloor) * (1. - overcast * .84) * .44;
    // El reflejo de las vitrinas y farolas deja manchas de sodio junto al sardinel.
    vec2 p = mod(vStreetOffset, vec2(22., 27.)) - vec2(11., 13.5);
    float pool = (1. - smoothstep(2., 7., length(p))) * (1. - smoothstep(2.4, 5.8, dist));
    return contact * (paving * light + vec3(.228, .128, .047) * pool * night);
  }
`;
