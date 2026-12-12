// Extiende la bruma de la calle al fondo comprimido, donde la distancia de recorte ya no describe el aire atravesado.
const BACKDROP_MIST = /* glsl */ `
#ifdef USE_FOG
  float backdropMist(float aerial, float apron) {
    float eye = max(cameraPosition.y, 0.);
    float surface = max(cameraPosition.y + vSkyFogRay.y, 0.);
    float rise = abs(surface - eye) * skyFogLayer.x;
    // Promedio de la densidad exponencial entre la cámara y la superficie, incluso para un rayo horizontal.
    float meanDensity = exp(-min(surface, eye) * skyFogLayer.x) *
      (rise > .01 ? (1. - exp(-rise)) / rise : 1. - .5 * rise);
    float reach = max(length(vSkyFogRay) - fogNear, 0.) / max(fogFar - fogNear, 1.);
    float wet = max(skyFogLayer.w, skyFogCloud.w * .60);
    float mist = smoothstep(.08, .74, wet);
    // En despejado domina la perspectiva aérea. Con neblina se acumula el espesor de aire húmedo.
    float dryVeil = .48 * meanDensity * (1. - exp(-1.75 * reach));
    float wetVeil = .95 * (1. - exp(-2.4 * reach * meanDensity));
    // El aire bajo se abre por encima de las manzanas y deja profundidad en las crestas y azoteas.
    float clearance = 1. - .53 * smoothstep(24., 118., surface);
    float lowMist = mix(dryVeil, wetVeil, mist) * clearance;
    float haze = mix(aerial, 1., lowMist);
    if (apron > 0. && eye > 23.) {
      float closing = smoothstep(4.22, 5.3, vFogDepth * skyFogLayer.z);
      float overhead = smoothstep(23., 70., eye) * smoothstep(.01, .18, -normalize(vSkyFogRay).y);
      haze = mix(haze, 1., overhead * closing * apron * exp(-surface * .034));
    }
    return haze;
  }
  // Las torres curvas ocupan la zona jugable. A través del banco se ve la cresta,
  // pero a sus pies la niebla se funde con la calle aunque se prolongue tras el corte.
  float backdropMist(float aerial) {
    return backdropMist(aerial, 1.);
  }
  // El banco se abre gradualmente en las siguientes manzanas y deja libres los cerros.
  float backdropEdgeMist(float aerial, vec2 halfSize) {
    vec3 point = cameraPosition + vSkyFogRay;
    vec2 edge = abs(point.xz - halfSize) - halfSize;
    float apron = 1. - smoothstep(0., 123., max(edge.x, edge.y));
    return backdropMist(aerial, apron);
  }
#endif
`;

export function patchBackdropMist(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <fog_pars_fragment>',
    `#include <fog_pars_fragment>\n${BACKDROP_MIST}`);
}
