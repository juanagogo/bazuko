import { BufferGeometry, Float32BufferAttribute, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { rng } from './textures.js';

// Las luces del salón se reflejan en el cristal sin volver a dibujar la ciudad.
// Una banda de brillo en cada cara deja ver el espesor del vidrio laminado.
function reflejos(dia, agua) {
  const material = new ShaderMaterial({
    name: 'Cristal laminado del Metro', transparent: true, depthWrite: false,
    uniforms: { dia, agua },
    vertexShader: `
      varying vec2 punto;
      void main() {
        punto = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 punto;
      uniform float dia, agua;
      float brillo(float d, float radio) {
        return 1. - smoothstep(0., radio, abs(d));
      }
      void main() {
        vec2 p = punto;
        vec2 orilla = min(p, 1. - p);
        float borde = 1. - smoothstep(.012, .15, min(orilla.y, orilla.x * 1.75));
        float arriba = p.y - .896 - p.x * .092;
        float techo = (brillo(arriba, .026) + .31 * brillo(arriba + .022, .009))
          * smoothstep(.04, .32, p.x) * (1. - smoothstep(.7, .92, p.x));
        float junta = brillo(p.x - .91 + .036 * p.y, .018) * smoothstep(.08, .77, p.y);
        float reflejo = (techo * .62 + junta * .28) * (1. - .42 * dia);
        float velo = .024 + .014 * (1. - dia) + borde * borde * (.085 + agua * .106);
        vec3 color = mix(vec3(.055, .119, .144), vec3(.47, .58, .63), agua * borde * .57);
        color = mix(color, vec3(.94, .935, .81), smoothstep(.0, .22, reflejo));
        gl_FragColor = vec4(color, velo + reflejo * .29);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh = new Mesh(new PlaneGeometry(1.73, .96), material);
  mesh.position.set(0, -.025, -1.204);
  mesh.name = material.name;
  mesh.renderOrder = 301;
  return mesh;
}

// Las gotas pequeñas se quedan prendidas al cristal. Las pesadas lo recorren
// hacia abajo y hacia la cola. Cada una ocupa una sola tarjeta de dos triángulos.
function gotas(dia, agua, tiempo, viento) {
  const random = rng(0x72ca1126), p = [], uv = [], info = [], indices = [];
  for (let i = 0; i < 690; i++) {
    const x = (random() - .5) * 1.72, y = (random() - .5) * .94 - .025;
    const radio = .0011 + random() ** 3 * .0046;
    const movil = radio > .0038 && random() > .43 ? .23 + .32 * random() : 0;
    const fase = random(), umbral = random() * .88;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      p.push(x, y, -1.201);
      uv.push(u, v);
      info.push(radio, movil, fase, umbral);
    }
    const n = i * 4;
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(p, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setAttribute('gota', new Float32BufferAttribute(info, 4));
  geometry.setIndex(indices);
  const material = new ShaderMaterial({
    name: 'Lluvia en la ventanilla del Metro', transparent: true, depthWrite: false,
    uniforms: { dia, agua, tiempo, viento },
    vertexShader: `
      attribute vec4 gota;
      uniform float tiempo, viento, agua;
      varying vec2 punto;
      varying float fuerza;
      void main() {
        float mov = step(.01, gota.y);
        float fase = fract(gota.z + tiempo * gota.y);
        float corre = smoothstep(.12, .94, fase);
        float caida = mov * corre * .158;
        vec2 pendiente = vec2(-.76 * viento, -1.);
        vec2 eje = normalize(pendiente);
        float larga = 1. + mov * 2.85 * corre * (1. - corre);
        vec2 esquina = vec2(-eje.y, eje.x) * uv.x - eje * larga * uv.y;
        vec3 pos = position;
        pos.xy += pendiente * caida + esquina * gota.x;
        fuerza = smoothstep(gota.w, gota.w + .12, agua);
        fuerza *= mix(1., smoothstep(.0, .15, fase) * (1. - smoothstep(.8, 1., fase)), mov);
        punto = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.);
      }`,
    fragmentShader: `
      varying vec2 punto;
      varying float fuerza;
      uniform float dia;
      void main() {
        float r = length(punto);
        if (r > 1. || fuerza < .02) discard;
        float cielo = 1. - smoothstep(-.35, .2, punto.y);
        vec3 luz = mix(vec3(.004, .016, .023), vec3(.64, .83, .98) * (.44 + .59 * dia), cielo);
        float destello = 1. - smoothstep(.04, .32, distance(punto, vec2(-.28, .51)));
        float alpha = (.18 + .25 * r + .43 * destello) * (1. - smoothstep(.77, 1., r));
        gl_FragColor = vec4(mix(luz, vec3(1.), destello), alpha * fuerza);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = material.name;
  mesh.renderOrder = 302;
  return mesh;
}

export function cristalMetro(grupo) {
  const dia = { value: 1 }, agua = { value: 0 }, tiempo = { value: 0 }, viento = { value: 0 };
  const lluvia = gotas(dia, agua, tiempo, viento);
  grupo.add(reflejos(dia, agua), lluvia);
  return (t, velocidad, luz, humedad) => {
    dia.value = luz;
    agua.value = humedad;
    tiempo.value = t;
    viento.value = velocidad / 14;
    lluvia.visible = humedad > .01;
  };
}
