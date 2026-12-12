import { chainSunField } from './SunFieldShader.js';

// La pintura opaca del Portal y el atlas translúcido de la ciudad pierden escamas
// donde aflora la misma grava del asfalto. No se abren huecos en tapas ni en sumideros.
export function finishRoadPaint(material, road) {
  const map = road?.map;
  if (!map) return;
  material.onBeforeCompile = shader => {
    shader.uniforms.uPaintRoad = { value: map };
    shader.uniforms.uPaintScale = { value: 1 / (map.userData.scale ?? 14) };
    shader.fragmentShader = `uniform sampler2D uPaintRoad;
uniform sampler2D uSunCloud;
uniform float uPaintScale;
${shader.fragmentShader}`.replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
  vec2 paintAt = vSunFieldPos.xz;
  vec3 paintBase = texture2D( uPaintRoad, paintAt * uPaintScale ).rgb;
  #ifdef OPAQUE
    // En el Portal todos los carriles corren sobre Z. Los rayones siguen la circulación.
    vec2 paintPattern = paintAt * vec2( .34, .038 );
  #else
    // El atlas del centro ya orienta los rayones de cada marca.
    vec2 paintPattern = paintAt * .21;
  #endif
  float paintWash = texture2D( uSunCloud, paintPattern ).g;
  float paintBright = smoothstep( .19, .37, diffuseColor.r ) * ( 1. - smoothstep( .16, .26, vSunFieldPos.y ) );
  float paintFlakes = smoothstep( .074, .11, paintBase.g + ( paintWash - .5 ) * .044 );
  float paintWear = paintBright * ( .04 + .14 * paintWash + .56 * paintFlakes );
  #ifdef OPAQUE
    diffuseColor.rgb = mix( diffuseColor.rgb, paintBase, paintWear * ( 1. + .24 * paintWash ) );
  #else
    diffuseColor.a *= 1. - paintWear;
  #endif`);
  };
  material.customProgramCacheKey = () => 'pintura-sobre-asfalto';
  chainSunField(material);
}
