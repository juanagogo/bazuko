// src/character/weathering.js
// addHairTone: el pelo toma el color elegido aunque su textura sea casi negra (las canas se ven).
// Usa la luminancia de la textura solo como detalle de los mechones. El resto del desgaste de piel y
// ropa está en streetMaterials.js.

/** Luminancia lineal promedio de píxeles RGBA en sRGB, ignorando los transparentes. */
export function averageLinearLuminance(data) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  let sum = 0, count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    sum += 0.299 * lin(data[i] / 255) + 0.587 * lin(data[i + 1] / 255) + 0.114 * lin(data[i + 2] / 255);
    count++;
  }
  return count ? sum / count : 0;
}

const FALLBACK_LUMINANCE = 0.02;
const luminanceCache = new WeakMap();
function textureLuminance(texture) {
  const image = texture?.image;
  if (!image) return FALLBACK_LUMINANCE;
  if (luminanceCache.has(image)) return luminanceCache.get(image);
  let value = FALLBACK_LUMINANCE;
  try {
    const size = 32;
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, size, size);
    value = averageLinearLuminance(ctx.getImageData(0, 0, size, size).data) || FALLBACK_LUMINANCE;
  } catch { /* sin canvas: se usa el valor típico de las texturas de pelo */ }
  luminanceCache.set(image, value);
  return value;
}

/**
 * El pelo toma `material.color` como tono real y conserva el detalle de los mechones. `contrast` baja ese
 * detalle en las texturas con parches grandes, que en las canas se verían como camuflado.
 */
export function addHairTone(material, contrast = 1) {
  if (!material.map) return;
  const average = Math.max(0.005, textureLuminance(material.map));
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms.uHairAverage = { value: average };
    shader.uniforms.uHairContrast = { value: contrast };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uHairAverage;\nuniform float uHairContrast;')
      .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
  float strandValue = dot(sampledDiffuseColor.rgb, vec3(.299, .587, .114)) / uHairAverage;
  // Compresión gradual de los reflejos. Las mechas intermedias no se recortan
  // al mismo valor que un brillo blanco, sobre todo en pelo negro.
  diffuseColor.rgb = diffuse * mix(1.0, .32 + 2.08 * strandValue / (2.06 + strandValue), uHairContrast);
#endif`);
  };
  const key = material.customProgramCacheKey?.() ?? '';
  material.customProgramCacheKey = () => `${key}|hair`;
  material.needsUpdate = true;
}

export const HAIR_FINISH = /* glsl */ `
    float pixel = max(length(dFdx(p)), length(dFdy(p)));
    float dark = 1. - smoothstep(.016, .21, diffuse.r);
    float crown = smoothstep(uStreetEyes.y - .014, uStreetEyes.y + .057, p.y);
    float detail = 1. - smoothstep(.0015, .0055, pixel);
    float strand = .5;
    #ifdef USE_MAP
      strand = clamp(dot(sampledDiffuseColor.rgb, vec3(.299, .587, .114)) * 11., 0., 1.);
    #endif
    diffuseColor.rgb *= (1. + dark * .68) * (.77 + surfaceNoise * .36 + .24 * crown);
    float locks = .5;
    if (uStreetCurl > .5) {
      // Dos escalas de rizo. El relieve pequeño se desvanece primero con la distancia.
      vec3 q = p * 288. + uStreetSeed;
      float coarse = streetNoise(q.xy + q.z * vec2(.69, -.51));
      float fine = streetNoise(q.yz * 2.15 - q.x * 1.42 + 9.);
      locks = .4 * coarse + .6 * (1. - abs(coarse * 1.54 + fine * .46 - 1.));
      float group = smoothstep(.22, .78, surfaceNoise) - .5;
      float curl = mix(.5, fine, 1. - smoothstep(.0009, .0034, pixel));
      float cluster = group * crown * uStreetCurlRelief;
      diffuseColor.rgb *= 1. + (locks - .57) * detail * 1.72 + (curl - .5) * .51 + cluster * .66;
      streetRoughness = .81 - cluster * .17 - (locks - .5) * detail * .15;
      streetHeight = detail * ((locks - .5) * .00087 + (curl - .5) * .00042);
    } else {
      // Mechones que siguen el giro de la coronilla. La textura decide dónde
      // se abre cada grupo y la orientación del hilo varía hacia las sienes.
      float sweep = (p.y - uStreetEyes.y) * (.18 + p.x * 5.2);
      vec2 q = vec2(p.x + p.z * .58 + sweep, p.y - p.z * .76);
      locks = mix(.5, streetNoise(q * vec2(684., 113.) + uStreetSeed), detail);
      diffuseColor.rgb *= .65 + .73 * locks + strand * .19;
      streetRoughness = .71 + (surfaceNoise - .5) * .13 - strand * .14 - (locks - .5) * .17;
      streetHeight = detail * ((locks - .5) * .00043 + (strand - .5) * .00022);
    }
    if (vStreetRoot > .001) {
      // Pelos cortos salpicados de piel junto al nacimiento, sin transparencias
      // ordenadas por la cámara. A distancia queda la transición de pigmento.
      vec2 direction = vec2(p.x + p.z * .83 + .21 * p.y, p.y - .23 * p.x);
      float wisps = streetNoise(direction * vec2(2480., 514.) + uStreetSeed);
      wisps = mix(wisps, .5, smoothstep(.00018, .00089, pixel));
      float thin = smoothstep(.07, .99, vStreetRoot + (wisps - .5) * .73);
      diffuseColor.rgb = mix(diffuseColor.rgb, uStreetScalp * .77, thin * .84);
      diffuseColor.a *= 1. - smoothstep(.78, .997, thin);
      streetHeight *= 1. - thin;
      streetRoughness = mix(streetRoughness, .76, thin);
    }
    diffuseColor.rgb *= 1. - uStreetWet * (.21 + .19 * (1. - locks));
    streetRoughness = max(.38, streetRoughness * (1. - uStreetWet * .23));
`;

export const BEARD_FINISH = /* glsl */ `
    float pixel = max(length(dFdx(p)), length(dFdy(p)));
    float detail = 1. - smoothstep(.00047, .0022, pixel);
    vec3 q = p - uStreetEyes.xyz;
    float jawU = streetCheekU(q);
    float bristle = mix(.5, streetNoise(vec2(jawU + q.y * q.x * 5., q.y * .39) * 730. + uStreetSeed), detail);
    float dark = 1. - smoothstep(.016, .21, diffuse.r);
    diffuseColor.rgb *= (.69 + surfaceNoise * .39 + dark * .58) * (.5 + bristle);
    streetRoughness = .75 - (bristle - .5) * .23;
    streetHeight = (bristle - .5) * .00042;
    #ifdef USE_MAP
      if (uStreetScruff > .5) {
        // Las puntas dejan ver la siguiente capa de pelo y la piel de fondo.
        float taper = 1. - smoothstep(.53, .99, vMapUv.y);
        diffuseColor.a *= (.37 + .54 * bristle) * (.26 + .74 * taper) * smoothstep(.25, .49, vMapUv.y);
      }
    #endif
    diffuseColor.rgb *= 1. - uStreetWet * .26;
    streetRoughness *= 1. - uStreetWet * .19;
`;
