import * as THREE from 'three';
import { chainSunField } from '../world/bogota/SunFieldShader.js';

// Los doce glTF usan brown_eye.webp: los dos iris ocupan círculos de radio 118 px
// en el atlas de 1024. El color elegido sustituye el pigmento, no el dibujo radial.
const EYE_COLOR = /* glsl */ `
  #ifdef USE_MAP
    vec2 eyeUv = irisUv - center;
    float radius = length(eyeUv);
    float footprint = max(length(dFdx(irisUv)), length(dFdy(irisUv)));
    float aa = clamp(.52 * footprint, .002, .032);
    float cornea = 1. - smoothstep(.109 - aa, .119 + aa, radius);
    float pigment = smoothstep(.036 - aa, .042 + aa, radius) * cornea;
    float luma = dot(sampledDiffuseColor.rgb, vec3(.2126, .7152, .0722));
    float fibers = clamp(luma / .019, .31, 2.05);
    float limbus = smoothstep(.092 - aa, .116 + aa, radius);
    // La paleta sirve para la interfaz. Comprimir la reflectancia en lineal
    // conserva el relieve en los iris claros y separa el café de la pupila.
    float peak = max(max(uStreetIris.r, uStreetIris.g), uStreetIris.b);
    vec3 pigmentColor = mix(uStreetIris, vec3(dot(uStreetIris, vec3(.2126, .7152, .0722))), .12);
    pigmentColor *= 2.1 / (.78 + 10. * peak);
    float ring = smoothstep(.037, .061, radius) * (1. - smoothstep(.082, .109, radius));
    vec3 tintedIris = pigmentColor * (.56 + fibers * .39 + ring * .16) * (1. - limbus * .76);
    // A distancia de calle, el mip ya mezcla pupila, iris y blanco; no volver a teñirlo.
    float closeEye = 1. - smoothstep(.057, .19, footprint);
    diffuseColor.rgb = mix(diffuseColor.rgb, tintedIris, pigment * closeEye);
    vec2 lens = vMapUv - center;
    float lid = 1. - smoothstep(-.088, .017, lens.y);
    diffuseColor.rgb *= 1. - (.1 + .32 * lid) * closeEye;
    // Reflejo del cielo sobre la córnea. Permanece sobre el ojo al mover la pupila.
    float spot = length((lens + vec2(.036, .028)) * vec2(.84, 1.14));
    float glint = (1. - smoothstep(.006, .014 + aa, spot)) * (1. - smoothstep(.009, .043, footprint));
  #endif
`;

/** El brillo depende de la luz de la escena. Córnea más lisa que la esclerótica. */
export function finishEyes(material, iris, gaze) {
  if (!material.map || !iris) return;
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
  const pigment = new THREE.Color(iris);
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.uStreetIris = { value: pigment };
    shader.uniforms.uMiradaIris = gaze ?? { value: new THREE.Vector2() };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uStreetIris;\nuniform vec2 uMiradaIris;')
      .replace('#include <map_fragment>', `#ifdef USE_MAP
          vec2 irisUv = vMapUv + uMiradaIris;
          vec2 center = mix(vec2(.291, .710), vec2(.705, .298), step(irisUv.y, irisUv.x));
          // Menor diámetro aparente del iris sin estrechar la pupila ni
          // desplazar el lagrimal. Volver al UV original en la esclerótica.
          float r = length(irisUv - center);
          irisUv += (irisUv - center) * (.21 * smoothstep(.04, .098, r) * (1. - smoothstep(.10, .26, r)));
        #endif
        ${THREE.ShaderChunk.map_fragment.replace('vMapUv', 'irisUv')}
        ${EYE_COLOR}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        #ifdef USE_MAP
          roughnessFactor = mix(.34, .17, cornea);
        #endif`)
      .replace('#include <aomap_fragment>', `#if defined(USE_MAP) && defined(RE_IndirectDiffuse)
          // La sombra de la cuenca se duplica con la del párpado. Recuperar
          // solo luz ambiental ya presente en la parte pigmentada del ojo.
          vec3 irisLight = reflectedLight.indirectDiffuse + reflectedLight.directDiffuse;
          float irisShadow = 1. - smoothstep(.004, .065, dot(irisLight, vec3(.2126, .7152, .0722)));
          reflectedLight.indirectDiffuse *= 1. + (1.04 + .52 * ring) * irisShadow * pigment * closeEye;
          reflectedLight.indirectSpecular += (irradiance + iblIrradiance) * (RECIPROCAL_PI * glint);
        #endif
        #include <aomap_fragment>`);
  };
  material.customProgramCacheKey = () => `${key}|street:iris`;
  chainSunField(material);
  material.needsUpdate = true;
}
