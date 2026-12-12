import { Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { MeshKit, canvasTexture } from './MeshKit.js';
import { rng } from './textures.js';

// El reflejo pertenece al salón, no al paisaje que corre al otro lado.
// Las dos hileras de tubos, el tapizado y las luminarias van desenfocados.
function reflejo() {
  return canvasTexture(768, 432, (ctx, w, h) => {
    ctx.filter = 'blur(4px)';
    ctx.lineCap = 'round';
    function trazo(x, y, x1, y1, ancho, tono) {
      ctx.strokeStyle = tono;
      ctx.lineWidth = ancho;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    for (const x of [32, 134, 613, 753]) {
      trazo(x, -5, x - 17, h, 12, '#171e3066');
      trazo(x, -5, x - 17, h, 5, '#ffcc5abb');
      trazo(x + 4, -5, x - 13, h, 1.4, '#fff7dc');
    }
    for (let i = 0; i < 6; i++) {
      const x = -18 + i * 139;
      trazo(x, 397, x + 101, 396, 67, '#1a354dba');
      trazo(x, 362, x + 101, 361, 6, '#879dbca6');
    }
    trazo(-9, 98, w, 43, 6, '#f4c8628c');
    trazo(45, 17, 518, 70, 9, '#f0f8ff');
    trazo(45, 26, 518, 79, 2, '#f4e6d9ae');
    trazo(555, 74, w, 97, 10, '#f0f8ff');
    ctx.filter = 'none';
    const azar = rng(4821);
    for (let i = 0; i < 1700; i++) {
      ctx.fillStyle = azar() > .35 ? '#e0dfc86c' : '#211c1988';
      ctx.fillRect(azar() * w, azar() * h, azar() + .4, azar() + .4);
    }
  });
}

function vidrio(uniforms) {
  const material = new ShaderMaterial({
    name: 'Vidrio lateral B12', transparent: true, depthWrite: false,
    uniforms: { ...uniforms, interior: { value: reflejo() } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D interior;
      uniform float dia, humedad, tiempo;
      varying vec2 vUv;
      void main() {
        vec2 borde = min(vUv, 1. - vUv) * vec2(1.8, 1.);
        float orilla = 1. - smoothstep(.01, .127, min(borde.x, borde.y));
        vec4 reflejo = texture2D(interior, vUv + vec2(.004*sin(tiempo*2.), .002*cos(tiempo*3.)));
        float velo = .027 + orilla*orilla*(.107 + .15*humedad);
        float luz = reflejo.a * mix(.195, .072, dia);
        vec3 tinte = mix(vec3(.019, .052, .073), vec3(.50, .61, .65), humedad*orilla*.78);
        gl_FragColor = vec4(mix(tinte, reflejo.rgb, luz / (velo + luz)), velo + luz);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const malla = new Mesh(new PlaneGeometry(1.768, .978), material);
  malla.position.set(0, .045, -1.146);
  malla.renderOrder = 301;
  return malla;
}

// Cada gota es una tarjeta. Las más pesadas resbalan hacia la cola del bus,
// se aceleran con la gravedad y dejan un hilo de agua fino contra el viento.
function gotas(uniforms) {
  const azar = rng(0xb124821), lote = new MeshKit();
  for (let i = 0; i < 610; i++) {
    const movil = i < 62;
    const x = (azar() - .5) * 1.75, y = movil ? .57 : azar() * .957 - .433;
    const radio = movil ? .0039 + .0033 * azar() : .0015 + .0035 * azar() ** 2;
    const alto = movil ? 8 : 1;
    const p = (a, b) => [x + radio * a, y + radio * b, -1.143];
    const datos = [azar(), movil ? .28 + .49 * azar() : 0, azar() * .86];
    lote.quad(p(-1, -1), p(1, -1), p(1, alto), p(-1, alto), datos,
      { uv: [[-1, -1], [1, -1], [1, alto], [-1, alto]] });
  }
  const material = new ShaderMaterial({
    name: 'Gotas en el vidrio del B12', transparent: true, depthWrite: false, vertexColors: true,
    uniforms,
    vertexShader: `
      uniform float tiempo, humedad, marcha;
      varying vec2 vUv;
      varying float presencia;
      void main() {
        vec3 p = position;
        float fase = fract(tiempo * color.g + color.r);
        float avance = fase * (.42 + .58 * fase);
        presencia = smoothstep(color.b, color.b + .14, humedad);
        if (color.g > 0.) {
          p.y -= 1.1 * avance;
          p.x -= marcha * (.195 * avance - .003 * sin(29. * fase));
          p.x += .00095 * marcha * uv.y;
          presencia *= 1. - smoothstep(.827, .877, abs(p.x));
        }
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      uniform float dia;
      varying vec2 vUv;
      varying float presencia;
      void main() {
        vec2 p = vUv;
        float r = length(p);
        float hilo = (1. - smoothstep(.0, .37, abs(p.x))) * smoothstep(.6, 1., p.y) * (1. - smoothstep(1., 8., p.y));
        float gota = 1. - smoothstep(.75, 1., r);
        if (presencia * (hilo + gota) < .014) discard;
        float claro = 1. - smoothstep(-.51, .18, p.y);
        float destello = 1. - smoothstep(.09, .38, distance(p, vec2(-.28,.47)));
        vec3 luz = mix(vec3(.004,.009,.019), vec3(.54,.69,.84) * (.38 + .7*dia), claro);
        gl_FragColor = vec4(mix(luz, vec3(.89,.96,1.), destello),
          presencia * (gota * (.44 + .41*destello) + .175*hilo));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const malla = new Mesh(lote.geometry(), material);
  malla.renderOrder = 302;
  return malla;
}

export function cristalB12(uniforms) {
  const cristal = vidrio(uniforms), lluvia = gotas(uniforms);
  cristal.name = cristal.material.name;
  lluvia.name = lluvia.material.name;
  return { cristal, lluvia };
}
