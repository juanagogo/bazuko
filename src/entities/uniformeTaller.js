import { Mesh, MeshLambertMaterial, Vector3 } from 'three';
import { MeshKit, rgb, shade } from '../world/bogota/MeshKit.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';

/** Sólo combina prendas que ya tienen ambos niveles de detalle en el barrio. */
export function ropaTaller(npcs = []) {
  const vecinas = npcs.filter(n => n.fullChar?.animationProfile && n.lodChar && n.look?.real?.sexo === 'mujer');
  const modelo = vecinas.find(n => n.look.real.edad === 'adulto') ??
    vecinas.find(n => n.look.real.edad === 'joven') ?? vecinas[0];
  if (!modelo) return null;
  const { edad } = modelo.look.real;
  const prendas = vecinas.map(n => n.look.real).filter(r => r.edad === edad);
  const elegir = (clave, orden, base = prendas[0][clave]) =>
    orden.find(id => prendas.some(r => r[clave] === id)) ?? base;
  return {
    andar: modelo.andar,
    look: {
      nombre: 'Luz', piel: 2, peloColor: 1, ojos: 0, desgaste: 0, acabadoCivil: true,
      real: {
        sexo: 'mujer', edad, barba: 'ninguna', cabeza: 'sin-sombrero',
        pelo: elegir('pelo', ['cola', 'corto', 'melena', 'rapado'], 'calvo'),
        ropa: elegir('ropa', ['saco', 'blusa', 'sudadera']),
        calzado: elegir('calzado', ['botas', 'zapatos', 'tenis']),
        tonos: { arriba: '#21596d', abajo: '#243844', calzado: '#44332c', patron: 'liso' }
      }
    }
  };
}

// Bordado LUZ con trazos en el espacio de la prenda. Se lee en ambas
// calidades, sin un plano que se despegue del pecho ni una textura nueva.
const NOMBRE = /* glsl */ `
float puntada(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0., 1.));
}
float letrasLuz(vec2 p) {
  float l = min(puntada(p, vec2(-1.44, .57), vec2(-1.44, -.57)),
                puntada(p, vec2(-1.44, -.57), vec2(-.84, -.57)));
  float u = abs(length(vec2(p.x + .04, min(p.y + .24, 0.))) - .33);
  u = max(u, p.y - .57);
  float z = min(puntada(p, vec2(.69, -.57), vec2(1.43, .57)),
                puntada(vec2(p.x, abs(p.y)), vec2(.69, .57), vec2(1.43, .57)));
  return min(l, min(u, z));
}
`;

// La manga se mide desde la costura del hombro y sigue la dirección del
// brazo del modelo. Los puños, la cremallera y el bolsillo quedan cosidos
// a la misma superficie que las cintas, también al girar la muñeca.
const CHAQUETA = /* glsl */ `
{
  vec3 p = vStreetRest - vec3(0., uStreetArm.y, 0.);
  float pixel = max(.0004, max(length(dFdx(p)), length(dFdy(p))) * .64);
  if (vStreetZone < .5) {
    float x = abs(p.x);
    float brazo = dot(vec2(x - uStreetArm.x, p.y), uStreetArm.zw);
    float manga = smoothstep(.003, .015, x - uStreetArm.x);
    float frente = smoothstep(.012, .045, p.z) * (1. - manga);
    float centro = 1. - smoothstep(.003, .004 + pixel, x);
    float costura = p.y + .008 + .009 * smoothstep(.025, .10, x);
    float banda = mix(abs(costura), abs(brazo - .072), manga);
    float recorte = 1. - centro * frente;
    float panel = mix(smoothstep(-.003, .003, costura), 1. - smoothstep(.068, .078, brazo), manga);
    vec3 azul = vec3(.009, .025, .047);
    float luzTela = clamp(dot(diffuseColor.rgb, vec3(.21, .72, .07)) * 11., .52, 1.29);
    vec3 ambar = vec3(.95, .465, .019) * luzTela;
    diffuseColor.rgb = mix(diffuseColor.rgb, azul * luzTela, .81 * panel);
    float cinta = 1. - smoothstep(.006 - pixel, .006 + pixel, banda);
    float reflejo = 1. - smoothstep(.002 - pixel, .002 + pixel, banda);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(ambar, vec3(.84, .82, .58), reflejo * .84), cinta * recorte);
    streetRoughness = mix(streetRoughness, .44, cinta * reflejo);
    float cierre = centro * frente;
    diffuseColor.rgb = mix(diffuseColor.rgb, azul * .42, cierre);
    diffuseColor.rgb += .18 * cierre * (1. - smoothstep(.0003, .0008 + pixel, x));

    vec2 bolsillo = vec2(x - .044, p.y + .074);
    float canto = max(abs(bolsillo.x) - .028, abs(bolsillo.y) - .022);
    float tapa = 1. - smoothstep(.004, .005 + pixel, abs(bolsillo.y - .017));
    float tela = frente * (1. - smoothstep(-pixel, pixel, canto));
    diffuseColor.rgb *= 1. - tela * (.14 + .22 * tapa + .24 * smoothstep(-.002, 0., canto));
    float broche = 1. - smoothstep(.0015, .002 + pixel, length(bolsillo - vec2(0., .016)));
    diffuseColor.rgb += vec3(.27, .27, .24) * broche * frente;

    vec2 placa = (p.xy - vec2(.043, -.035)) / .014;
    float borde = max(abs(placa.x) - 2.05, abs(placa.y) - .97);
    float aa = pixel / .014;
    if (borde < aa && frente > .01) {
      float tinta = 1. - smoothstep(.14 - aa, .14 + aa, letrasLuz(placa));
      vec3 parche = mix(vec3(.91, .79, .52) * luzTela, azul, tinta);
      parche = mix(parche, azul, smoothstep(-.15 - aa, -.15 + aa, borde));
      diffuseColor.rgb = mix(diffuseColor.rgb, parche, frente * (1. - smoothstep(-aa, aa, borde)));
    }
    // Grasa en un puño, roce del antebrazo y dos arrastres cerca del bolsillo.
    float grasa = streetSpot(p, uStreetRightHand - vec3(0., uStreetArm.y, 0.), vec3(.08, .06, .085));
    grasa += .7 * streetSpot(p, vec3(.202, -.114, .045), vec3(.044, .039, .052));
    vec2 roce = vec2(p.x + .054, p.y + .082 + .49 * (p.x + .054));
    grasa += frente * (1. - smoothstep(.5, 1., length(roce / vec2(.033, .014))));
    grasa += frente * .84 * streetSpot(p, vec3(.032, -.126, .08), vec3(.024, .037, .048));
    float mancha = min(grasa, 1.) * smoothstep(.22, .71, streetNoise(137. * p.xy + 43. * p.z));
    diffuseColor.rgb *= 1. - mancha * vec3(.43, .67, .75);
    streetRoughness *= 1. - .32 * mancha;
  }
}
`;

// Los tubos del techo quedan encima de la mecánica y el canto de aluminio
// devuelve parte de esa luz a los ojos y al mentón. Usa las normales de la
// pose ya calculadas para el sol, sin luces dinámicas ni otra pasada.
const REBOTE = /* glsl */ `
{
  vec3 nTaller = normalize(vSunFieldNormal);
  float tubo = max(0., dot(nTaller, vec3(-.46, .72, -.52)));
  float mesa = max(0., dot(nTaller, vec3(.19, -.47, -.86)));
  float zona = smoothstep(.65, 1.44, vSunFieldPos.y);
  vec3 reflejoTaller = vec3(1., .942, .84) * (.077 + .36 * tubo + .176 * mesa);
  reflectedLight.directDiffuse += diffuseColor.rgb * reflejoTaller * zona;
}
`;

function acabado(material, uniforme = false) {
  const previo = material.onBeforeCompile;
  const clave = material.customProgramCacheKey;
  const programa = clave.call(material) + (uniforme ? '|taller:luz' : '|taller:rebote');
  material.onBeforeCompile = function(shader, renderer) {
    previo.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + REBOTE);
    if (uniforme) shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOMBRE)
      .replace('#include <roughnessmap_fragment>', CHAQUETA + '\n#include <roughnessmap_fragment>');
  };
  material.customProgramCacheKey = () => programa;
  material.needsUpdate = true;
  return () => {
    material.onBeforeCompile = previo;
    material.customProgramCacheKey = clave;
    material.needsUpdate = true;
  };
}

const marino = rgb('#15354d'), azul = rgb('#21596d'), hilo = rgb('#ffb72d');
let gorra;

// Copa por paneles, con la parte de atrás abierta para la coleta.
function hacerGorra() {
  const k = new MeshKit();
  const perfil = [[.102, .68], [.102, 1], [.109, 1.01], [.113, 1.01],
    [.148, .993], [.176, .895], [.197, .67], [.208, .39], [.213, 0]];
  const punto = (fila, i) => {
    const [y, r] = perfil[fila], a = (i - .5) * Math.PI / 16, c = Math.cos(a);
    const coleta = .051 * Math.max(0, -c) ** 15 * Math.max(0, (.18 - y) / .078);
    return [.086 * r * Math.sin(a), y + .012 * c * r + coleta, .02 + .109 * r * c];
  };
  for (let j = 0; j < perfil.length - 1; j++) for (let i = 0; i < 32; i++) {
    const base = j === 0 ? shade(marino, .42) : j === 2 ? hilo : i < 5 || i > 27 ? azul : marino;
    k.quad(punto(j, i), punto(j, i + 1), punto(j + 1, i + 1), punto(j + 1, i), base);
  }
  // Engranaje bordado sobre los dos paneles frontales.
  const rueda = (i, interior) => {
    const a = i * Math.PI / 16;
    const r = interior ? .006 : i % 4 === 1 || i % 4 === 2 ? .019 : .014;
    const x = r * Math.cos(a), y = .155 + r * Math.sin(a);
    const radio = .993 + (.160 - y) * (y < .160 ? .48 : 3.68);
    return [x, y, .0214 + .109 * Math.sqrt(radio * radio - (x / .086) ** 2)];
  };
  for (let i = 0; i < 32; i++) {
    k.quad(rueda(i, true), rueda(i, false), rueda(i + 1, false), rueda(i + 1, true), hilo);
  }
  // Visera curvada: dorso de lona, envés más oscuro y vivo de color al canto.
  const visera = (i, fondo, bajo) => {
    const t = (i - 8) / 8;
    const c = Math.sqrt(1 - (.079 * t / .086) ** 2);
    const salida = fondo * Math.sqrt(1 - t * t);
    return [.079 * t, .106 + .012 * c - .009 * salida - .009 * t * t - .005 * bajo,
      .016 + .109 * c + .062 * salida];
  };
  for (let i = 0; i < 16; i++) {
    for (const b of [0, 1]) k.quad(visera(i, 0, b), visera(i + 1, 0, b), visera(i + 1, 1, b), visera(i, 1, b),
      b ? shade(marino, .5) : marino, { facing: [0, b ? -1 : 1, 0] });
    k.quad(visera(i, 1, 1), visera(i + 1, 1, 1), visera(i + 1, 1, 0), visera(i, 1, 0), hilo);
  }
  k.ellipsoid([0, .213, .02], [.009, .004, .009], marino, { rows: 3, cols: 8 });
  const material = new MeshLambertMaterial({ vertexColors: true });
  acabado(material);
  material.userData.shared = true;
  return { geometry: k.geometry(), material };
}

/** La prenda sigue los huesos originales. La gorra es la única malla extra. */
export function vestirTaller(cuerpo) {
  const { group, look } = cuerpo;
  const cabeza = group.getObjectByName('mixamorigHead');
  const quitar = [], sombras = [], acabados = new Set();
  group.traverse(m => {
    if (!m.isMesh) return;
    // Está bajo techo. Evita redibujar todo el esqueleto en el mapa de sombras.
    if (m.castShadow) sombras.push(m);
    m.castShadow = false;
    const tipo = m.material?.userData?.streetSurface;
    if (tipo === 'skin' || tipo === 'eyes' || (tipo === 'fabric' && !/pants/i.test(m.name))) acabados.add(m.material);
  });
  for (const m of acabados) quitar.push(acabado(m, m.userData.streetSurface === 'fabric'));
  if (cabeza) withVisualRandom(() => {
    gorra ??= hacerGorra();
    const pieza = new Mesh(gorra.geometry, gorra.material);
    pieza.name = 'Gorra de Luz';
    pieza.receiveShadow = true;
    if (look.real.pelo === 'corto' || look.real.pelo === 'melena') pieza.scale.set(1.09, 1.025, 1.05);
    group.add(pieza);
    pieza.position.copy(group.worldToLocal(cabeza.getWorldPosition(new Vector3())));
    cabeza.attach(pieza);
    quitar.push(() => pieza.removeFromParent());
  });
  return () => {
    for (const m of sombras) m.castShadow = true;
    for (const limpiar of quitar) limpiar();
    sombras.length = quitar.length = 0;
  };
}
