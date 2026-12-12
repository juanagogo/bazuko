import * as THREE from 'three';
import { patchSunFieldShader } from './SunFieldShader.js';

/**
 * Una sola pasada para el vidrio de los portales, las láminas pintadas y los escaparates.
 * El atributo ocupa cuatro bytes por vértice. RGB contiene el tinte sRGB. En el cuarto
 * canal, 128 deja el atlas intacto, por debajo está el lustre y por encima la luz interior.
 */
export function acabado(uv, color, brillo = 0) {
  return { uv, pintura: [color >> 16, (color >> 8) & 255, color & 255, 128 + Math.round(brillo * 127)] };
}

export function vestirLote(geometry, pinturas = []) {
  const datos = new Uint8Array(geometry.attributes.position.count * 4).fill(255);
  for (let i = 3; i < datos.length; i += 4) datos[i] = 128;
  for (const [base, pintura, n = 4] of pinturas) for (let i = 0; i < n; i++) datos.set(pintura, (base + i) * 4);
  geometry.setAttribute('acabado', new THREE.BufferAttribute(datos, 4, true));
}

export function recorte([u, v, x, y], izquierda, abajo, derecha, arriba) {
  return [u + (x - u) * izquierda, v + (y - v) * abajo, u + (x - u) * derecha, v + (y - v) * arriba];
}

export function placaDireccion(uv, seed) {
  const puerta = [uv.door, uv.door2, uv.door3, uv.door4][seed & 3];
  return recorte(puerta, .383, .863, .617, .948);
}

export class AcabadoFachada extends THREE.MeshStandardMaterial {
  onBeforeCompile(shader) {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 acabado; varying vec4 vAcabado;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vAcabado = vec4(acabado.rgb * acabado.rgb, (acabado.a * 255. - 128.) / 127.);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vAcabado;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= vAcabado.rgb;
        float lustre = max(0., -vAcabado.a);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .17, lustre);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = .28 * lustre;')
      .replace('#include <emissivemap_fragment>', `
        vec3 luzLocal = totalEmissiveRadiance;
        #include <emissivemap_fragment>
        totalEmissiveRadiance *= vAcabado.rgb;
        totalEmissiveRadiance += (.12 + 1.42 * luzLocal) * diffuseColor.rgb * max(0., vAcabado.a);`);
    patchSunFieldShader(shader);
  }
}
