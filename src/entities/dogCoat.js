import { MathUtils, Vector3 } from 'three';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { chainSunField } from '../world/bogota/SunFieldShader.js';

// El GLB separa los vértices que comparten posición en los cambios de tono
// y de normal. Se conserva la separación y se atenúa el salto al iluminar.
const finishes = new WeakMap();
function finishGeometry(source, coat) {
  if (finishes.has(source)) return finishes.get(source);
  const geometry = withVisualRandom(() => source.clone());
  const { position, normal, color } = geometry.attributes;
  const n = new Vector3(), points = new Map();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const key = [x, y, z].map(v => Math.round(v * 1e5)).join();
    if (!points.has(key)) points.set(key, { ids: [], axis: new Vector3(), tone: 0 });
    const point = points.get(key);
    point.axis.add(n.fromBufferAttribute(normal, i));
    point.tone += color.getX(i);
    point.ids.push(i);
    // Ensanchar el metacarpo y curvar la punta con respecto al apoyo,
    // sin separar los vértices blancos que comparte con el pelaje.
    if (y < .05) {
      const side = Math.sign(x) * .081, center = z > 0 ? .205 : -.238;
      const sole = y < .01, toe = MathUtils.smoothstep(Math.abs(z - center), .03, .058);
      const edge = sole ? (z > center ? .006 : .011) : (z > center ? -.01 : .003);
      position.setXYZ(i, side + (x - side) * (sole ? 1.08 : 1.1), y + edge * toe,
        center + (z - center) * (sole ? .92 : 1.06));
    } else if (coat && z > -.13 && z < -.08 && y > .34 && y < .42 && Math.abs(x) < .06) {
      // Continuidad del vientre entre la cadera y el tórax. La anilla
      // central quedaba más alta que ambas al plegar los muslos.
      position.setY(i, y - .047);
    } else if (coat && y < .22 && z > .11 && z < .18) {
      // Volumen tras el antebrazo entre el codo y la muñeca.
      const pad = 1 - MathUtils.smoothstep(z, .145, .18);
      position.setZ(i, z - pad * (y < .1 ? .011 : .019));
    } else if (!coat && z > .42 && y > .665) {
      const center = Math.sign(x) * .054;
      position.setXYZ(i, center + .86 * (x - center), .695 + .81 * (y - .695), .444 + .79 * (z - .446));
    } else if (coat && z > .411 && z < .445 && y > .715 && Math.abs(x) > .02) {
      position.setXYZ(i, x, y - .003, z - .009); // ceja pegada al arco del ojo
    } else if (coat && z > .447 && y < .68) {
      position.setXYZ(i, x * 1.035, .623 + (y - .623) * 1.065, z - .95 * x * x);
    }
  }
  const curve = new Vector3();
  for (const { ids, axis, tone } of points.values()) {
    axis.normalize();
    for (const i of ids) {
      n.fromBufferAttribute(normal, i);
      if (n.dot(axis) > .15) n.lerp(axis, .83).normalize();
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      if (y < .05) {
        const center = z > 0 ? .205 : -.238;
        curve.set(x - Math.sign(x) * .081, 1.7 * (y - .019), .76 * (z - center)).normalize();
        n.lerp(curve, .67).normalize();
      } else if (coat && z > .441 && y < .68) {
        curve.set(x, 1.83 * (y - .623), z - .445).normalize();
        n.lerp(curve, .82).normalize();
      }
      normal.setXYZ(i, n.x, n.y, n.z);
      if (coat) {
        const value = MathUtils.lerp(color.getX(i), tone / ids.length, .76);
        const chest = MathUtils.smoothstep(z, .1, .3) * (1 - MathUtils.smoothstep(y, .36, .57));
        const shade = Math.min(1, (.05 + .95 * value ** .77) * (.88 + .12 * n.y + .1 * chest));
        color.setXYZ(i, shade, shade * (.96 + .04 * chest), shade * (.94 + .06 * chest));
      } else if (y < .05) {
        const shade = .34 + .51 * MathUtils.smoothstep(y, 0, .04);
        color.setXYZ(i, shade, shade * .92, shade * .8);
      }
    }
  }
  finishes.set(source, geometry);
  return geometry;
}

// Todo se calcula sobre las coordenadas de reposo en metros, antes de mover
// los huesos. La veta queda pegada al cuerpo, incluso al girar las orejas.
const surface = /* glsl */ `
varying vec3 vDogPoint;
uniform bool uDogCoat;
uniform float uDogBlink;
uniform float uDogWary;
float dogHash(vec2 p) {
  vec3 p3 = fract(p.xyx * vec3(.1031,.1030,.0973));
  p3 += dot(p3,p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float dogHair(vec2 p) {
  float seed = dogHash(floor(p));
  vec2 q = fract(p) - .5;
  float line = abs(q.y + (seed - .5) * q.x);
  return (seed - .43) * (1. - smoothstep(.06, .39, line)) * (1. - 2. * abs(q.x));
}
vec3 dogSurface(vec3 color, vec3 p) {
  float pixel = max(length(dFdx(p)), length(dFdy(p)));
  float x = abs(p.x);
  if (uDogCoat) {
    // Mechones a lo largo del lomo y hacia abajo en las patas y la cara.
    float fine = 1. - smoothstep(.001, .006, pixel);
    if (fine > 0.) {
      float body = smoothstep(.18, .34, p.y) * (1. - smoothstep(.47, .64, p.y));
      vec2 strand = mix(vec2(p.y+.25*p.z, p.x-.37*p.z), vec2(p.z, p.y+.22*p.z-.51*x), body);
      color *= 1. + fine * (.72 * dogHair(strand * vec2(62., 301.)) +
        1.24 * dogHair(strand * vec2(109., 682.) + 17.));
    }
    if (p.z > .437 && p.y > .55 && p.y < .67) {
      float lip = abs(p.y - .591 - mix(5.1, .45, uDogWary)*x*x);
      float muzzle = smoothstep(.437, .464, p.z);
      float fleck = min(length(vec2(x-.031,p.y-.638)),length(vec2(x-.043,p.y-.643)));
      float groove = (1.-smoothstep(.0,.0025+pixel,x))*smoothstep(.59,.615,p.y);
      color *= 1. - muzzle * (.69 * (1. - smoothstep(.001, .004+pixel, lip)) +
        .52 * (1. - smoothstep(.001, .003+pixel, fleck)) + .37 * groove);
    }
  } else if (p.z > .42 && p.y > .665) {
    // El eje de cada ojo se abre hacia el costado. El iris, la pupila y el
    // reflejo conservan su centro al inclinar la cabeza.
    vec2 eye = vec2(x-.053, p.y-.695) - (p.z-.444)*vec2(.14,.12);
    float r = length(eye);
    float light = 1. - smoothstep(.001, .003+pixel, length(eye-vec2(sign(p.x)*.004,.006)));
    float iris = smoothstep(.006, .0095, r) * (1.-smoothstep(.012,.018,r));
    color = vec3(.006,.004,.003) + iris * vec3(.15,.059,.013) * (.68 - 22.*eye.y);
    color = mix(color, vec3(.86), light * (1.-uDogBlink));
  } else if (p.z > .503 && p.y > .62) {
    vec2 nostril = vec2((x-.015)*.63, p.y-.643-.19*(x-.015));
    color = vec3(.024,.018,.016) * (.18 + smoothstep(.002, .005+pixel, length(nostril)));
  } else if (p.z > .49 && p.y < .60) {
    color *= .67 + .33 * smoothstep(.0, .003, x);
  } else if (p.y < .05) {
    float front = smoothstep(.205,.235, p.z + (p.z < 0. ? .443 : 0.));
    float crease = abs(abs(x-.081)-.014+.16*p.y);
    float toes = 1.-smoothstep(.001,.005+pixel,crease);
    color *= 1. - front * (1.-smoothstep(.011,.036,p.y)) * (.62*toes + .18*(1.-smoothstep(.003,.013,crease)));
  }
  return color;
}
`;

// Un solo programa para los dos materiales, sin más texturas ni pasadas.
export function finishDogMesh(mesh, blink, wary) {
  const mat = mesh.material;
  const coat = mat.name === 'pelaje';
  mesh.geometry = finishGeometry(mesh.geometry, coat);
  mat.roughness = coat ? .81 : .42;
  mat.customProgramCacheKey = () => 'chato-pelaje-v3';
  mat.onBeforeCompile = shader => {
    shader.uniforms.uDogBlink = blink;
    shader.uniforms.uDogWary = wary;
    shader.uniforms.uDogCoat = { value: coat };
    shader.vertexShader = /* glsl */ `
      varying vec3 vDogPoint;
      uniform bool uDogCoat;
      uniform float uDogBlink;
      uniform float uDogWary;
    ` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      vDogPoint = position;
      if (!uDogCoat && position.z > .42 && position.y > .665) {
        transformed.y = mix(transformed.y, .695, .92 * uDogBlink);
        transformed.z -= .013 * uDogBlink;
      } else if (!uDogCoat && position.z > .49 && position.y < .60) {
        // Al sobresaltarse cierra el hocico y recoge la punta de la lengua.
        transformed.yz += vec2(.013, -.043) * uDogWary;
      }
    `);
    shader.fragmentShader = surface + shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\ndiffuseColor.rgb = dogSurface(diffuseColor.rgb, vDogPoint);');
  };
  chainSunField(mat);
}
