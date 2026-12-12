import * as THREE from 'three';
import { TILE_SIZE } from '../../utils/constants.js';
import { streetWetness } from '../../character/streetMaterials.js';

/** El mismo acabado en el prado por tiles y los paños de césped de la ribera. */
export const GRASS_FINISH_GLSL = /* glsl */`
uniform sampler2D uGroundWear;
uniform vec2 uGroundWearScale;
uniform float uGrassWet;
vec3 grassFinish( vec3 color, vec2 groundAt ) {
  // El verde de fondo cambia por sectores y la hierba seca crece en rodales
  // de 20 a 80 cm, independientes de la repetición de la textura.
  vec2 field = texture2D( uSunCloud, groundAt * .031 ).rg;
  vec2 meadow = texture2D( uSunCloud, groundAt.yx * .102 + .37 ).rg;
  vec2 tufts = texture2D( uSunCloud, groundAt * .33 + meadow * .065 ).rg;
  float dry = smoothstep( .35, .73, field.x * .29 + field.y * .28 + meadow.y * .29 + tufts.y * .14 );
  color *= mix( vec3( .55, .86, 1.27 ), vec3( .96, 1.1, 1.09 ), dry );
  color *= ( .78 + .27 * tufts.x + .17 * tufts.y ) * ( 1. - .2 * uGrassWet );
  // Se desplaza la lectura de la máscara de un metro para desdibujar su
  // cuadrícula sin perder la dirección real de las trochas.
  vec2 scuff = (meadow - .5) * .91 + (tufts.yx - .5) * .28;
  float groundWear = texture2D( uGroundWear, ( groundAt + scuff + ${(TILE_SIZE / 2).toFixed(1)} ) * uGroundWearScale ).r;
  if ( groundWear <= .06 ) return color;
  vec2 grit = texture2D( uSunCloud, groundAt * 1.81 + tufts * .11 ).rg;
  float grain = .32 * (field.y - .5) + .25 * (tufts.y - .5) + .14 * (grit.y - .5);
  float groundTrod = groundWear + smoothstep( .06, .34, groundWear ) * grain;
  vec3 soil = vec3( .094, .069, .046 ) * ( .65 + .36 * grit.x + .34 * grit.y );
  soil *= ( .81 + .38 * meadow.x ) * ( 1. - .42 * uGrassWet );
  return mix( color, soil, smoothstep( .23, .55, groundTrod ) );
}
`;

export function grassWearUniforms(wearTexture) {
  const { width, depth } = wearTexture.userData;
  return {
    uGrassWet: streetWetness,
    uGroundWear: { value: wearTexture },
    uGroundWearScale: { value: new THREE.Vector2(1 / width, 1 / depth) }
  };
}
