import * as THREE from 'three';

const fitted = new WeakMap();

// El último tramo de la V quedaba abierto encima de triángulos de cuerpo
// ocultos. Cruzar los dos bordes de la camisa en torno al primer botón. La
// posición cambia una vez por talla y LOD. Índices, UV y pesos no cambian.
export function closeJacketShirt(source, restMatrix) {
  if (fitted.has(source)) return fitted.get(source);
  const { position, uv } = source.attributes;
  if (!position || !uv) return source;
  const shift = .0057 / restMatrix.getMaxScaleOnAxis();
  const tailored = position.clone();
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const a = Math.hypot(u - .948, v - .320), b = Math.hypot(u - .589, v - .079);
    const fold = THREE.MathUtils.smoothstep(b, .004, .018) - THREE.MathUtils.smoothstep(a, .004, .018);
    if (fold) tailored.setX(i, position.getX(i) + shift * fold);
  }
  const geometry = new THREE.BufferGeometry();
  for (const [key, attr] of Object.entries(source.attributes)) geometry.setAttribute(key, key === 'position' ? tailored : attr);
  geometry.setIndex(source.index);
  fitted.set(source, geometry);
  return geometry;
}

// Chaqueta de lona. Los recortes siguen las islas de male_casualsuit05, comunes
// a las tres tallas y a sus LOD. La camisa, el cuello y los bolsillos comparten
// atlas con el exterior. Las piezas de debajo deben conservar su propio color.
export const JACKET_FINISH = /* glsl */ `
    #ifdef USE_MAP
    if (uStreetJacket > .5 && vStreetZone < .5) {
      vec2 tex = vMapUv;
      float x = abs(p.x);
      float aa = clamp(clothPixel * .75, .00045, .009);
      float closeSeam = 1. - smoothstep(.002, .007, clothPixel);
      bool back = tex.x < .232 && tex.y > .229;
      bool front = tex.x > .6 && tex.y > .658;
      bool sleeve = tex.x > .308 && tex.x < .833 && tex.y > .294 && tex.y < .55;
      bool topFlap = tex.x > .833 && tex.y > .135 && tex.y < .24;
      bool bottomFlap = tex.x > .24 && tex.x < .305 && tex.y > .34;
      bool lapel = tex.y < .295 && ((tex.x > .3 && tex.x < .402) || (tex.x > .705 && tex.x < .8));
      float facing = 0., seam = 0., thread = 0., snap = 0.;
      if (back || front || sleeve) {
        // Canesú tostado y doble pespunte de hilo crudo. La costura trasera
        // corresponde a la hendidura ya horneada en el mapa de normales.
        float border = back ? (.323 - tex.y) * 1.14 : p.y - .766 - x * .084;
        if (sleeve) border = p.y - .777 - (x - .118) * .54;
        facing = smoothstep(-aa, aa, border);
        float hemline = abs(p.y - .503 - .002 * sin(x * 31.));
        float binding = sleeve ? abs(border) : min(abs(border), hemline);
        if (back && border < .0) {
          float panel = .049 + .019 * smoothstep(.342, .461, tex.y);
          binding = min(binding, abs(abs(tex.x - .119) - panel));
        }
        seam = 1. - smoothstep(.0014, .003 + aa, binding);
        thread = (1. - smoothstep(.00046, .00086 + aa, abs(binding - .0034))) * closeSeam;
        if (sleeve) {
          vec3 delta = p - mix(uStreetRightElbow, uStreetLeftElbow, step(0., p.x));
          vec2 arm = vec2(delta.x * sign(p.x), delta.y);
          vec2 patchUv = vec2(dot(arm, uStreetArm.zw), dot(arm, vec2(-uStreetArm.w, uStreetArm.z)));
          float edge = length(patchUv * vec2(.67, 1.)) - .034;
          float rear = 1. - smoothstep(-.016, .003, delta.z);
          float reinforcement = (1. - smoothstep(-aa, aa, edge)) * rear;
          facing = max(facing, reinforcement * (.67 + .16 * surfaceNoise));
          seam = max(seam, (1. - smoothstep(.0011, .002 + aa, abs(edge))) * rear);
          thread = max(thread, (1. - smoothstep(.0005, .0008 + aa, abs(edge + .0034))) * rear * closeSeam);
        }
        diffuseColor.rgb *= mix(vec3(1.), vec3(1.33, 1.43, 1.19), 1. - uStreetTint);
      } else if (topFlap || bottomFlap) {
        // Solapas y broches metálicos en los cuatro bolsillos, en su propio UV.
        vec2 center = topFlap ? vec2(.8825, tex.y < .19 ? .163 : .218)
                              : vec2(.2685, tex.y < .445 ? .3915 : .498);
        vec2 flap = abs(tex - center);
        if (bottomFlap) flap = flap.yx;
        float edge = min(.0295 - flap.x, .0088 - flap.y);
        seam = 1. - smoothstep(.0008, .0014 + aa, abs(edge));
        thread = (1. - smoothstep(.0003, .00075 + aa, abs(edge - .002))) * closeSeam;
        facing = .74;
        snap = 1. - smoothstep(.0028, .0041 + aa, length(flap));
      } else if (lapel) {
        facing = .48;
        diffuseColor.rgb *= .84 + .21 * surfaceNoise;
      }
      // Si se eligió otro tinte, el refuerzo es del mismo tejido en un tono más oscuro.
      vec3 panelTint = mix(vec3(2.89, 1.48, .92), vec3(.68, .69, .71), uStreetTint);
      diffuseColor.rgb *= mix(vec3(1.), panelTint * (.92 + .18 * surfaceNoise), facing);
      diffuseColor.rgb *= 1. - seam * .38;
      float stitch = .76 + .24 * sin((tex.x + tex.y) * 1330.) * (1. - smoothstep(.001, .0024, clothPixel));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .247, .145), thread * stitch * .48);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.31, .194, .089), snap * .9);
      streetHeight += (.0012 * facing - .00085 * seam + .00032 * thread + snap * .002) * closeSeam;
      streetRoughness = mix(streetRoughness + facing * .075, .39, snap);
    }
    #endif
`;
