import { DataTexture, LinearMipmapLinearFilter, LinearFilter, RepeatWrapping, Uint8BufferAttribute } from 'three';
import { rng } from './textures.js';
import { withVisualRandom } from './VisualRandom.js';

// Una muestra compartida para toda la flota. Los canales separan polvo
// oscuro, pintura ajena y metal descubierto. Los mipmaps apagan las hebras
// finas al alejar la cámara.
let textura;
function crearMuestra() {
  const ancho = 512, alto = 128, datos = new Uint8Array(ancho * alto * 4);
  const azar = rng(483391);
  for (let grupo = 0; grupo < 15; grupo++) {
    const x = azar() * ancho, y = azar() * alto, pendiente = (azar() - .5) * .15;
    const largo = 32 + 155 * azar();
    for (let i = 0; i < 20; i++) {
      const canal = i < 6 ? 0 : i < 15 ? 1 : 2;
      const inicio = Math.floor(x + (azar() - .5) * largo);
      const base = y + (azar() - .5) * 21;
      const pasos = Math.floor(largo * (.32 + .76 * azar()));
      const grosor = canal === 0 ? 2 + 3 * azar() : canal === 1 ? .5 + 1.1 * azar() : .62;
      const giro = pendiente + (azar() - .5) * .055;
      for (let j = 0; j < pasos; j++) {
        const centro = base + j * giro + .6 * Math.sin(j * .055);
        const intensidad = Math.sin(Math.PI * j / pasos) ** .55;
        const radio = grosor * intensidad;
        for (let k = Math.floor(centro - radio); k <= centro + radio + 1; k++) {
          const perfil = Math.min(1, radio + .6 - Math.abs(k - centro));
          if (perfil <= 0) continue;
          const punto = 4 * (((inicio + j) & (ancho - 1)) + (k & (alto - 1)) * ancho) + canal;
          const opacidad = intensidad * perfil * (.38 + .62 * azar());
          datos[punto] = Math.max(datos[punto], Math.round(255 * opacidad));
        }
      }
    }
  }
  const mapa = new DataTexture(datos, ancho, alto);
  mapa.name = 'Arrastre de pintura';
  mapa.wrapS = mapa.wrapT = RepeatWrapping;
  mapa.generateMipmaps = true;
  mapa.minFilter = LinearMipmapLinearFilter;
  mapa.magFilter = LinearFilter;
  mapa.needsUpdate = true;
  return mapa;
}

// Cuatro bytes por vértice solo en la copia dañada. El atributo por
// defecto del material deja las geometrías sanas sin marcas.
export function rocesDe(geo) {
  if (!geo.attributes.roce) {
    geo.setAttribute('roce', new Uint8BufferAttribute(geo.attributes.position.count * 4, 4, true));
  }
  return geo.attributes.roce;
}

export function leerRoces(shader, plastico = false) {
  shader.uniforms.uRoces = { value: textura ??= withVisualRandom(crearMuestra) };
  shader.vertexShader = `attribute vec4 roce;
    varying vec4 vRoce;
    varying vec2 vUvRoce;
    ${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      vRoce = roce;
      vUvRoce = vec2(.51 * position.x - .41 * position.z + .41,
        1.83 * position.y + .12 * position.x + .058 * position.z);`);
  shader.fragmentShader = `uniform sampler2D uRoces;
    varying vec4 vRoce;
    varying vec2 vUvRoce;
    ${shader.fragmentShader}`.replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
      float desgaste = 0.;
      if (vRoce.a > .025) {
        vec3 marca = texture2D(uRoces, vUvRoce).rgb * smoothstep(.025, .7, vRoce.a);
        diffuseColor.rgb *= 1. - .74 * marca.r;
        diffuseColor.rgb = mix(diffuseColor.rgb, vRoce.rgb, ${plastico ? '.42' : '.74'} * marca.g);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${plastico ? '.14, .15, .16' : '.49, .51, .52'}), marca.b);
        desgaste = max(marca.g, marca.r);
      }`).replace('#include <lights_physical_fragment>', `roughnessFactor = mix(roughnessFactor, .82, desgaste);
      #include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
        material.clearcoat *= 1. - desgaste;
      #endif`);
}
