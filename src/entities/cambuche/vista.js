import { BufferAttribute, Vector4 } from 'three';
import { smoothstep } from '../../character/jumpMotion.js';

// En un refugio de dos metros, una cámara de cinco no cabe al lado del
// personaje. Se aparta solo el trozo de pared o de lona que queda delante de
// él. La sombra, la lluvia y los sólidos conservan la pieza entera.
const recorte = `
if (uRefugio.w > .0 && vPano.w < .5) {
  vec3 p = vPano.xyz - uRefugio.xyz;
  vec3 v = uDireccionRefugio.xyz;
  // Proyección de la columna que va de las rodillas a la coronilla
  // sobre un plano perpendicular a la vista.
  vec3 eje = vec3(.0, 1., .0) - v * v.y;
  float h = dot(p, eje) / max(.01, dot(eje, eje));
  float altura = clamp(h, -.48, .49);
  p.y -= altura;
  float hacia = dot(p, v);
  if (hacia > .055 && vPano.y > uDireccionRefugio.w) {
    // Dejar visible el techo y el amarre de la cortina por encima de la
    // coronilla, incluso cuando se mira a lo largo de un alero.
    float r = length(vec2(length(p - hacia * v), (h - altura) * 2.65));
    float ruido = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584))));
    if (r + .065 * ruido < uRefugio.w) discard;
  }
}
`;

/** Se llama antes de posicionar la cámara, también en las vistas sin techo. */
export function dentroDelCambuche(casa, p) {
  if ((!casa?.built?.techo && !casa?.built?.paredes) || !casa.group || !p) return 0;
  const dx = p.x - casa.position.x, dz = p.z - casa.position.z;
  if (dx * dx + dz * dz > 12 || Math.abs(p.y - casa.position.y) > 1.1) return 0;
  const c = Math.cos(casa.group.rotation.y), s = Math.sin(casa.group.rotation.y);
  const x = dx * c - dz * s, z = dx * s + dz * c;
  const acabado = casa.model?.visible;
  const borde = Math.max(Math.abs(x) - (acabado ? 1.38 : 1.79), z - (acabado ? .79 : 1), -z - (acabado ? 1.18 : 1.4));
  return 1 - smoothstep(.08, .96, borde);
}

export class VistaCambuche {
  constructor() {
    this.foco = { value: new Vector4(0, 0, 0, 0) };
    this.direccion = { value: new Vector4() };
  }

  preparar(material, geometria = null) {
    const suelo = geometria?.userData.interiorBajo;
    if (suelo) {
      // La cama y el cartón sostienen los pies y siguen visibles aunque
      // vayan en la misma llamada de dibujo que la pared delantera.
      const indices = new Uint8Array(geometria.attributes.position.count);
      for (const [inicio, fin] of suelo) indices.fill(1, inicio, fin);
      geometria.setAttribute('aSueloCambuche', new BufferAttribute(indices, 1));
    }
    const anterior = material.onBeforeCompile;
    const clave = material.customProgramCacheKey();
    material.customProgramCacheKey = () => clave + (suelo ? '/interior-cambuche' : '/ventana-cambuche');
    material.onBeforeCompile = (programa, renderer) => {
      anterior.call(material, programa, renderer);
      programa.uniforms.uRefugio = this.foco;
      programa.uniforms.uDireccionRefugio = this.direccion;
      const atributo = suelo ? 'attribute float aSueloCambuche;\n' : '';
      programa.vertexShader = atributo + 'varying vec4 vPano;\n' + programa.vertexShader.replace(
        '#include <project_vertex>', '#include <project_vertex>\nvPano = modelMatrix * vec4(transformed, 1.);\nvPano.w = ' +
          (suelo ? 'aSueloCambuche;' : '0.;'));
      programa.fragmentShader = 'varying vec4 vPano;\nuniform vec4 uRefugio;\nuniform vec4 uDireccionRefugio;\n' +
        programa.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + recorte);
    };
  }

  enfocar(casa, camara, jugador) {
    const p = jugador.root.position;
    const peso = dentroDelCambuche(casa, p);
    if (!peso) return;
    const h = Math.min(1.85, jugador.movement?.espacioLibre ?? 1.85);
    const y = p.y + h * .52;
    const cam = camara.position, dx = cam.x - p.x, dy = cam.y - y, dz = cam.z - p.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < .4) return;
    this.direccion.value.set(dx / d, dy / d, dz / d, casa.position.y + .13);
    this.foco.value.set(p.x, y, p.z, (.78 + .32 * Math.abs(dy / d)) * peso);
  }

  cerrar() { this.foco.value.w = 0; }
}
