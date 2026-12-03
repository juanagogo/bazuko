import * as THREE from 'three';
import { D69_ELEVATIONS as frame, D69_STORE } from './D69Store.js';
import { withVisualRandom } from './VisualRandom.js';

const highQualityScenes = new WeakSet();
const uniforms = { uD69Elevations: { value: null }, uD69Day: { value: -1 } };
let atlas;

export function setD69ReflectionQuality(scene, quality) {
  if (!scene) return;
  if (quality !== 'alta') { highQualityScenes.delete(scene); return; }
  highQualityScenes.add(scene);
  if (atlas || typeof document === 'undefined') return;
  atlas = withVisualRandom(() => new THREE.TextureLoader().load(new URL('./dona-ines-alzados.png', import.meta.url).href));
  atlas.name = 'Doña Inés · alzados de día y de noche';
  atlas.colorSpace = THREE.SRGBColorSpace;
}

/** Los esmaltes se comparten con la sala de pruebas. Allí las dos fachadas no existen. */
export function followD69Reflections(material) {
  const before = material.onBeforeRender;
  material.onBeforeRender = function (renderer, scene, ...args) {
    before.call(this, renderer, scene, ...args);
    const enabled = highQualityScenes.has(scene) && atlas?.image?.width > 0;
    uniforms.uD69Elevations.value = enabled ? atlas : null;
    uniforms.uD69Day.value = enabled ? (scene.userData.environmentDay ?? 1) : -1;
  };
  return material;
}

const gl = value => value.toFixed(3);

// El rayo entra en una esquina por el último de los dos planos que cruza. La máscara del alzado
// recorta el techo, los laterales y el vacío. El filtro proyecta tanto la rugosidad como la huella
// del píxel sobre la fachada; evita que parpadeen las letras vistas por un vidrio en movimiento.
const projection = `
uniform sampler2D uD69Elevations;
uniform float uD69Day;
vec4 d69Reflection( vec3 origin, vec3 ray, float rough ) {
  if ( uD69Day < 0. ) return vec4( 0. );
  vec3 originPixel = fwidth( origin ), rayPixel = fwidth( ray );
  vec2 block = max( abs( origin.xz - vec2( ${gl(frame.north.x)}, ${gl(frame.east.z)} ) ) -
    vec2( ${gl((D69_STORE.x1 - D69_STORE.x0) / 2)}, ${gl((D69_STORE.z1 - D69_STORE.z0) / 2)} ), 0. );
  float reach = 1. - smoothstep( 9., 19., length( block ) );
  if ( reach <= 0. || origin.y > 8. ) return vec4( 0. );
  float dx = origin.x - ${gl(frame.east.x)}, dz = ${gl(frame.north.z)} - origin.z;
  float east = dx > 0. && ray.x < -.015 ? dx / -ray.x : -1.;
  float north = dz > 0. && ray.z > .015 ? dz / ray.z : -1.;
  float t = max( east, north );
  if ( t <= 0. || t >= 24. ) return vec4( 0. );
  bool eastFace = east >= north;
  vec3 hit = origin + t * ray;
  float horizontal = eastFace ? ${gl(frame.east.z)} - hit.z : ${gl(frame.north.x)} - hit.x;
  vec2 uv = vec2( horizontal / ${gl(frame.width)} + .5, ( hit.y - (${gl(frame.bottom)}) ) / ${gl(frame.height)} );
  // Un borde de la celda transparente queda libre en todos los mipmaps que se consultan.
  vec2 border = min( uv, 1. - uv );
  reach *= smoothstep( 0., .045, min( border.x, border.y ) ) * ( 1. - smoothstep( 15., 24., t ) );
  float incidence = eastFace ? -ray.x : ray.z;
  reach *= smoothstep( .02, .16, incidence );
  if ( reach <= 0. ) return vec4( 0. );
  vec3 span = originPixel + t * rayPixel;
  float pixel = max( span.x, max( span.y, span.z ) ) / max( incidence, .12 );
  float cone = .43 * rough * rough * t;
  float lod = clamp( log2( max( 1., max( pixel, cone ) * ${gl(frame.pixelsPerMeter)} ) ), 0., 5. );
  vec2 at = .5 * ( clamp( uv, vec2( .032, .063 ), vec2( .968, .937 ) ) + vec2( 0., eastFace ? 0. : 1. ) );
  vec4 day = vec4( 0. ), night = vec4( 0. );
  if ( uD69Day > 0. ) day = textureLod( uD69Elevations, at, lod );
  if ( uD69Day < 1. ) night = textureLod( uD69Elevations, at + vec2( .5, 0. ), lod );
  vec4 local = mix( night, day, uD69Day );
  local.a *= reach;
  return local;
}
`;

export function installD69Projection(shader) {
  Object.assign(shader.uniforms, uniforms);
  shader.fragmentShader = projection + shader.fragmentShader;
}

/** El árido conserva luz difusa, el agua devuelve el alzado sobre todo a ras de calzada. */
export function d69GroundReflection(coverage) {
  return `{
    vec3 ray = inverseTransformDirection( reflect( -geometryViewDir, geometryNormal ), viewMatrix );
    vec4 market = d69Reflection( vSunFieldPos, ray, material.roughness );
    float grazing = 1. - clamp( dot( geometryViewDir, geometryNormal ), 0., 1. );
    float fresnel = .055 + .90 * grazing * grazing * grazing * grazing;
    vec3 radiance = market.rgb * fresnel * mix( 1.35, .95, max( uD69Day, 0. ) );
    reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, radiance, market.a * (${coverage}) );
  }`;
}
