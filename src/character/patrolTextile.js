import * as THREE from 'three';
import { PATCH, patrolFabricAtlas, patrolUv } from './patrolFabricAtlas.js';
import { streetWetness } from './streetMaterials.js';
import { chainSunField } from '../world/bogota/SunFieldShader.js';

function glslRect(rect) {
  const [x, y] = patrolUv(rect, 0, 0), [right, top] = patrolUv(rect, 1, 1);
  return `vec4(${[x, y, right - x, top - y].map(n => n.toFixed(6)).join(',')})`;
}

// Metros del cuerpo adulto en reposo. Antes del skinning, la prenda toma volumen
// bajo las sisas, en el pecho y en el borde inferior.
const CUT = /* glsl */ `
float patrolVestEdge(vec3 p) {
  float x = abs(p.x);
  float armhole = mix(.183, .139, smoothstep(1.18, 1.39, p.y));
  float front = smoothstep(-.015, .044, p.z);
  float neck = mix(1.40 + .11 * smoothstep(.04, .13, x), 1.313 + .20 * pow(clamp(x / .14, 0., 1.), 1.5), front);
  vec2 hem = vec2(x - armhole + .021, 1.044 - p.y + .021);
  return max(length(max(hem, 0.)) + min(max(hem.x, hem.y), 0.) - .021, p.y - neck);
}`;

const INK = /* glsl */ `
uniform vec3 uPatrolVest, uPatrolTape;
uniform sampler2D uPatrolFabric;
float patrolFill(float d, float aa) { return 1. - smoothstep(-aa, aa, d); }
vec3 patrolPrint(vec4 rect, vec2 uv) {
  return texture2D(uPatrolFabric, rect.xy + rect.zw * clamp(uv, .002, .998)).rgb;
}
float patrolCheck(vec2 cell) {
  vec2 phase = sin(3.14159 * cell);
  float width = max(fwidth(cell.x), fwidth(cell.y));
  float edge = clamp(width * 2., .02, 1.);
  return mix(smoothstep(-edge, edge, phase.x * phase.y), .5, smoothstep(.5, 1.1, width));
}`;

const SURFACE = /* glsl */ `
vec3 pp = vStreetRest * 1.686;
float px = abs(pp.x), py = pp.y;
float pixel = max(length(dFdx(pp)), length(dFdy(pp)));
float aa = clamp(pixel * .62, .0006, .011);
float front = smoothstep(.025, .085, pp.z), back = 1. - smoothstep(-.085, -.033, pp.z);
float side = 1. - max(front, back);
float edge = patrolVestEdge(pp);
float vest = patrolFill(edge, aa);
float face = step(.003, pp.z);
vec2 chest = vec2(mix(-pp.x, pp.x, face) / .40 + .5, (py - 1.045) / .407);
vec3 print = patrolPrint(mix(${glslRect(PATCH.back)}, ${glslRect(PATCH.front)}, face), chest);
float returnInk = smoothstep(.12, .49, print.g - print.b * .65);
vec3 cloth = mix(print * mix(uPatrolVest / vec3(.02122,.04817,.08866), vec3(1.), returnInk), uPatrolVest * .58, side);
float binding = patrolFill(abs(edge + .004) - .004, aa);
float hemstitch = patrolFill(abs(edge + .012) - .0014, aa);
cloth = mix(cloth, uPatrolVest * .38, binding);
cloth = mix(cloth, uPatrolVest * 1.5, hemstitch * .65);

// La trama ripstop desaparece gradualmente al medir menos de un píxel.
vec2 thread = abs(fract(vec2(pp.x + pp.z * .58, py) * 165.) - .5);
float weave = (1. - smoothstep(.04, .19, min(thread.x, thread.y))) * (1. - smoothstep(.001, .004, pixel));
float folds = dot(diffuseColor.rgb, vec3(.2126,.7152,.0722)) / max(dot(uStreetTop, vec3(.2126,.7152,.0722)), .012);
cloth *= (1. + .09 * weave) * mix(1., clamp(folds, .62, 1.35), .37);
diffuseColor.rgb = mix(diffuseColor.rgb, cloth * (1. - uStreetWet * .28), vest);
float patrolReturn = returnInk * vest * (1. - side);

// Las hombreras pasan por encima del hombro hasta la costura de la manga.
float yokeY = 1.415 - .36 * (px - .065);
float yoke = patrolFill(yokeY - .014 - py, aa) * patrolFill(.071 - px, aa)
  * patrolFill(px - .211, aa) * patrolFill(py - 1.445, aa);
float lowerSeam = patrolFill(abs(py - yokeY + .019) - .0018, aa) * step(.073, px) * step(px, .207);
diffuseColor.rgb = mix(diffuseColor.rgb, uPatrolVest * .44, lowerSeam);
float tab = patrolFill(max(abs(px - .135) - .044, abs(pp.z - .016) - .014), aa);
diffuseColor.rgb = mix(diffuseColor.rgb, mix(uPatrolTape * (.86 + .08 * weave), uPatrolVest * 1.32, tab), yoke);
patrolReturn = max(patrolReturn, yoke * (1. - tab) * .78);

// El parche sigue el eje del húmero hasta cuando el agente levanta el brazo.
vec2 arm = vec2(px, py) - uStreetArm.xy * 1.686;
float along = dot(arm, uStreetArm.zw);
float outside = dot(arm, vec2(-uStreetArm.w, uStreetArm.z));
vec2 cuff = vec2((pp.z - .018) * sign(pp.x), along - .122);
float sleevePatch = patrolFill(max(abs(cuff.x) - .039, abs(cuff.y) - .045), aa) * smoothstep(.015, .038, outside);
vec3 badge = patrolPrint(${glslRect(PATCH.sleeve)}, vec2(.5) - cuff / vec2(.078,.090));
diffuseColor.rgb = mix(diffuseColor.rgb, badge * (1. - uStreetWet * .26), sleevePatch);

float belt = patrolFill(abs(py - .970 + pp.z * .035) - .025, aa) * patrolFill(px - .188, aa);
float buckle = patrolFill(max(px - .025, abs(py - .966) - .015), aa) * front;
diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.014,.019,.025), vec3(.13,.16,.17), buckle), belt);
vec2 cargo = abs(vec2(pp.z - .034, py - .758)) - vec2(.060,.067);
float pocket = max(cargo.x, cargo.y);
float flap = patrolFill(abs(py - .806) - .014, aa);
diffuseColor.rgb *= 1. - smoothstep(.145,.178,px) *
  (.29 * patrolFill(abs(pocket) - .0023, aa) + .19 * patrolFill(pocket, aa) * flap);

// Dos hileras de damero cuentan la vuelta a cada muslo, también al cambiar de LOD.
float legBand = patrolFill(abs(py - .660) - .020, aa);
float angle = atan(pp.z - .025, px - .124);
float checks = patrolCheck(vec2(angle * (12. / 3.14159), (py - .640) / .020));
diffuseColor.rgb = mix(diffuseColor.rgb, mix(uPatrolVest * .35, uPatrolTape, checks), legBand);
patrolReturn = max(patrolReturn, checks * legBand);
streetRoughness = mix(streetRoughness, .88 * (1. - uStreetWet * .17), vest);
streetRoughness = mix(streetRoughness, .59, patrolReturn);
`;

// La cinta devuelve parte de la luz incidente cuando el frente recibe un farol.
// En un rincón a oscuras conserva la iluminación ambiente de cualquier tela.
const RETURN_LIGHT = /* glsl */ `
reflectedLight.directDiffuse *= 1. + patrolReturn * (.25 + .72 * pow(saturate(dot(normal, normalize(vViewPosition))), 3.));
`;

export function coatPatrolCloth(material, vest, tape) {
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
  const uniforms = { uPatrolVest: { value: new THREE.Color(vest) }, uPatrolTape: { value: new THREE.Color(tape) } };
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms, { uPatrolFabric: { value: patrolFabricAtlas() } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CUT}`)
      .replace('#include <morphtarget_vertex>', `#include <morphtarget_vertex>
        vec3 patrolRest = vStreetRest * 1.686;
        transformed += normal * (.010 * (1. - smoothstep(-.022, .002, patrolVestEdge(patrolRest))));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CUT}\n${INK}`)
      .replace('#include <roughnessmap_fragment>', `${SURFACE}\n#include <roughnessmap_fragment>`)
      .replace('#include <normal_fragment_maps>', `vec3 shirtNormal = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, shirtNormal, .58 * vest));`)
      .replace('#include <aomap_fragment>', `${RETURN_LIGHT}\n#include <aomap_fragment>`);
  };
  material.customProgramCacheKey = () => `${key}|patrulla-urbana`;
  chainSunField(material);
  material.needsUpdate = true;
}

export function createPatrolCapMaterial() {
  const cap = new THREE.MeshStandardMaterial({ roughness: .9, vertexColors: true });
  cap.userData.shared = true;
  cap.onBeforeCompile = shader => {
    shader.uniforms.uStreetWet = streetWetness;
    shader.uniforms.uPatrolFabric = { value: patrolFabricAtlas() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPatrolCapUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPatrolCapUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uStreetWet; uniform sampler2D uPatrolFabric; varying vec2 vPatrolCapUv;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= texture2D(uPatrolFabric, vPatrolCapUv).rgb;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float patrolReturn = smoothstep(.12, .49, diffuseColor.g - diffuseColor.b * .65);
        diffuseColor.rgb *= 1. - uStreetWet * .25;
        roughnessFactor *= mix(1. - uStreetWet * .18, .66, patrolReturn);`)
      .replace('#include <aomap_fragment>', `${RETURN_LIGHT}\n#include <aomap_fragment>`);
  };
  cap.customProgramCacheKey = () => 'gorra-patrulla-urbana';
  return chainSunField(cap);
}
