import * as THREE from 'three';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { rng } from '../world/bogota/textures.js';
import { perfilSalpicadura } from './perfilSalpicadura.js';

const CAPACIDAD = 24;
const AGUA = new THREE.Color('#ccdee3');

// Una instancia por golpe de rueda. Primero la lámina que se abre en abanico,
// luego los jirones de espuma, los hilos y las gotas, todos en el mismo dibujo.
function geometria() {
  const xyz = [], claves = [], formas = [], indices = [];
  const azar = rng(0x62ea3fc4), byte = () => Math.floor(azar() * 256);
  const columnas = 28, filas = 10;
  for (let j = 0; j <= filas; j++) {
    for (let i = 0; i <= columnas; i++) {
      const k = xyz.length / 3, siguiente = k + columnas + 1;
      xyz.push(2 * i / columnas - 1, j / filas, 0);
      claves.push(0, 0, 0, 0);
      formas.push(0, 0, 0, 0);
      if (i < columnas && j < filas) indices.push(k, k + 1, siguiente, siguiente, k + 1, siguiente + 1);
    }
  }
  function particulas(tipo, cantidad) {
    for (let i = 0; i < cantidad; i++) {
      const k = xyz.length / 3;
      xyz.push(-1, -1, tipo, 1, -1, tipo, 1, 1, tipo, -1, 1, tipo);
      // La dirección y el vuelo son independientes del tamaño y el brillo.
      // Cada gota conserva sus ocho valores en las cuatro esquinas.
      const clave = [byte(), byte(), byte(), byte()];
      const forma = [byte(), byte(), byte(), byte()];
      for (let j = 0; j < 4; j++) {
        claves.push(...clave);
        formas.push(...forma);
      }
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  particulas(1, 34);
  particulas(2, 44);
  particulas(3, 240);
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('aClave', new THREE.Uint8BufferAttribute(claves, 4, true));
  g.setAttribute('aForma', new THREE.Uint8BufferAttribute(formas, 4, true));
  for (const [nombre, n] of [['aOrigen', 3], ['aLado', 3], ['aChorro', 4]]) {
    g.setAttribute(nombre, new THREE.InstancedBufferAttribute(new Float32Array(CAPACIDAD * n), n).setUsage(THREE.DynamicDrawUsage));
  }
  g.instanceCount = 0;
  return g;
}

const vertexShader = /* glsl */ `
  attribute vec3 aOrigen, aLado;
  attribute vec4 aChorro;
  attribute vec4 aClave, aForma;
  uniform vec2 uViento;
  varying vec2 vUv;
  varying float vTipo, vEdad, vAlfa, vLuz, vFase;
  void main() {
    float tipo = position.z, edad = aChorro.x, semilla = aChorro.w;
    vec2 fuera = aLado.xy;
    vec2 frente = vec2(fuera.y, -fuera.x) * aLado.z;
    float lado, radio, salida, ascenso, demora;
    vec4 azar = fract(aClave + semilla * vec4(5.7, 8.1, 3.1, 4.2));
    vec4 forma = fract(aForma + semilla * vec4(2.4, 5.1, 1.3, 6.7));
    float fuerza = clamp((aChorro.y - 1.95) / 2.8, 0., 1.);
    // Inversa de perfilSalpicadura. La raíz de la lámina sigue a la rueda;
    // en cuanto se desprende una gota solo conserva su impulso y la deriva.
    float marcha = 15. - 10.5 * sqrt(1. - fuerza);
    if (tipo < .5) {
      lado = position.x;
      radio = position.y;
      float rizo = sin(10. * lado + semilla * 32.) + .44 * sin(27. * lado + semilla * 17.);
      float cresta = 1. - .23 * lado * lado + rizo * .086;
      salida = mix(.19, .96, radio) * cresta;
      ascenso = mix(.26, .94, radio) * (cresta + .079 * sin(radio * 13. + 5. * lado));
      demora = .131 * (1. - radio);
    } else {
      lado = 2. * azar.x - 1.;
      radio = azar.y;
      float cresta = 1. - .16 * lado * lado;
      salida = (.54 + .55 * radio) * cresta;
      ascenso = (.62 + .47 * azar.z) * cresta;
      demora = .066 * (1. - radio) + .024 * azar.w;
      if (tipo < 1.5) {
        salida *= .45 + .46 * azar.z;
        ascenso *= .68;
        demora = .15 * azar.w;
      } else if (tipo < 2.5) {
        demora = .109 * (1. - radio) + .025 * azar.w;
      }
    }
    float t = max(0., edad - demora);
    float lateral = aChorro.y * salida;
    float arriba = aChorro.z * ascenso;
    float altura = .04 + t * (arriba - 4.905 * t);
    float avance = .16 * lado + demora * marcha - .04;
    vec2 velocidad = fuera * lateral + frente * ((.25 * lado - .033) * lateral);
    vec2 recorrido = frente * avance + fuera * .068 + velocidad * t + uViento * t * t * step(2.5, tipo) * .046;
    vec3 centro = aOrigen + vec3(recorrido.x, max(0., altura), recorrido.y);
    vec4 vista = viewMatrix * vec4(centro, 1.);
    float vida = t * 4.905 / arriba;
    float alfa = smoothstep(0., .011, t) * (1. - smoothstep(.86, 1.04, vida));
    vLuz = forma.z;
    if (tipo < .5) {
      alfa *= 1. - smoothstep(.13, .38, edad);
    } else {
      vec3 paso = mat3(viewMatrix) * vec3(velocidad.x, arriba - 9.81 * t, velocidad.y);
      vec2 eje = paso.xy / max(.01, length(paso.xy));
      float minimo = clamp(-vista.z * .00092, .0015, .005);
      float ancho = max(minimo, .0017 + .0043 * forma.x * forma.x);
      // Las gotas grandes conservan el impulso hasta el borde del abanico.
      // Su reflejo se distingue cuando la lámina se ha disuelto.
      float punta = step(2.5, tipo) * smoothstep(.72, .98, radio) * smoothstep(.18, .36, t);
      ancho *= 1. + .48 * punta;
      vLuz += (1. - vLuz) * .53 * punta;
      float largo = ancho + length(paso.xy) * (.0009 + .0023 * forma.y);
      if (tipo < 1.5) {
        ancho = .034 + .054 * forma.x + .17 * t;
        largo = ancho * (1.2 + .88 * forma.y);
        alfa *= 1. - smoothstep(.13, .35, t);
      } else if (tipo < 2.5) {
        ancho = .003 + .007 * forma.x;
        largo = mix(.026 + .050 * forma.y, .010, smoothstep(.08, .28, t));
        alfa *= 1. - smoothstep(.13, .36, t);
      }
      vista.xy += eje * position.x * largo + vec2(-eje.y, eje.x) * position.y * ancho;
    }
    vAlfa = alfa * (.68 + .32 * fuerza) * (1. - smoothstep(21., 48., -vista.z));
    vTipo = tipo;
    vFase = semilla * 31. + forma.w * 9.;
    vUv = position.xy;
    vEdad = edad;
    gl_Position = projectionMatrix * vista;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uAgua;
  varying vec2 vUv;
  varying float vTipo, vEdad, vAlfa, vLuz, vFase;
  float azar(vec2 p) {
    vec3 h = fract(p.xyx * .1031);
    h += dot(h, h.yzx + 33.33);
    return fract((h.x + h.y) * h.z);
  }
  float espuma(vec2 p) {
    vec2 c = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(azar(c), azar(c + vec2(1., 0.)), f.x),
      mix(azar(c + vec2(0., 1.)), azar(c + 1.), f.x), f.y);
  }
  void main() {
    if (vAlfa < .003) discard;
    float alfa = vAlfa, luz;
    if (vTipo < .5) {
      // Franja oscura de la calzada y destellos de cielo en los pliegues.
      // El filo se desgarra antes que la base, aún alimentada por la rueda.
      vec2 p = vUv * vec2(14., 5.) + vec2(vFase, -vEdad * 3.);
      float pliegue = espuma(p * .43);
      p.x += 1.35 * pliegue;
      float n = espuma(p) * .56 + espuma(p * 3.7) * .44;
      float borde = (1. - smoothstep(.71, 1., abs(vUv.x))) * smoothstep(0., .08, vUv.y);
      float corte = smoothstep(.11, .36, vEdad) * .51 + .08 + .22 * vUv.y;
      float brillo = smoothstep(.63, .94, .58 * n + .49 * pliegue);
      alfa *= borde * smoothstep(corte, corte + .23, n) * (.29 + .25 * brillo);
      luz = .105 + .29 * n + .90 * brillo;
    } else {
      float r = dot(vUv, vUv);
      if (r >= 1.) discard;
      if (vTipo < 1.5) {
        float n = espuma(vUv * 4. + vFase);
        alfa *= .32 * (1. - smoothstep(.01, 1., r)) * smoothstep(.10, .69, n);
        luz = .38 + n * .63;
      } else {
        float reflejo = smoothstep(.21, .67, vUv.y + .26 * vUv.x);
        float brillo = smoothstep(.61, .95, vLuz);
        float filo = 1. - smoothstep(.11, 1., r);
        alfa *= filo * (.26 + .39 * vLuz + reflejo * .16);
        luz = .22 + .31 * vLuz + brillo * .48 + reflejo * .51;
      }
    }
    if (alfa < .003) discard;
    gl_FragColor = vec4(uAgua * luz, alfa);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function crearMalla() {
  const material = new THREE.ShaderMaterial({
    name: 'Espuma y gotas de las ruedas',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    uniforms: { uAgua: { value: AGUA.clone() }, uViento: { value: new THREE.Vector2() } },
    vertexShader, fragmentShader,
  });
  const malla = new THREE.Mesh(geometria(), material);
  malla.name = 'Salpicaduras de las llantas';
  malla.frustumCulled = false;
  malla.renderOrder = 5;
  malla.visible = false;
  return malla;
}

export class SalpicadurasLlantas {
  constructor(scene) {
    this.malla = withVisualRandom(crearMalla);
    scene.add(this.malla);
    this.reset();
  }

  reset() {
    this.secuencia = 0;
    this.malla.geometry.instanceCount = 0;
    this.malla.visible = false;
  }

  // Lado = signo de la posición transversal de la rueda por el sentido de marcha.
  spray(x, y, z, intensidad, pushX, pushZ, lado = 1) {
    const magnitud = Math.hypot(pushX, pushZ);
    if (this.liberada || !Number.isFinite(x + y + z + intensidad + magnitud + lado) || magnitud < .001) return false;
    const g = this.malla.geometry, i = g.instanceCount;
    if (i >= CAPACIDAD) return false;
    const { lateral, vertical } = perfilSalpicadura(intensidad);
    const { aOrigen, aLado, aChorro } = g.attributes;
    aOrigen.setXYZ(i, x, y, z);
    aLado.setXYZ(i, pushX / magnitud, pushZ / magnitud, lado < 0 ? -1 : 1);
    this.secuencia = (this.secuencia + .618033989) % 1;
    aChorro.setXYZW(i, 0, lateral, vertical, this.secuencia);
    g.instanceCount++;
    aOrigen.needsUpdate = aLado.needsUpdate = aChorro.needsUpdate = true;
    this.malla.visible = true;
    return true;
  }

  update(dt, game) {
    if (this.liberada || !this.malla.visible || !Number.isFinite(dt) || dt <= 0) return;
    const g = this.malla.geometry, { aOrigen, aLado, aChorro } = g.attributes;
    let vivos = 0;
    for (let i = 0; i < g.instanceCount; i++) {
      const edad = aChorro.getX(i) + dt;
      // La espuma sigue a la rueda 150 ms. Las gotas de mayor alcance se
      // sueltan antes de los 90 ms y suben hasta un 9 % más rápido.
      if (edad >= .12 + 2 * 1.09 * aChorro.getZ(i) / 9.81) continue;
      if (vivos !== i) {
        aOrigen.copyAt(vivos, aOrigen, i);
        aLado.copyAt(vivos, aLado, i);
        aChorro.copyAt(vivos, aChorro, i);
      }
      aChorro.setX(vivos++, edad);
    }
    if (vivos !== g.instanceCount) aOrigen.needsUpdate = aLado.needsUpdate = true;
    g.instanceCount = vivos;
    this.malla.visible = vivos > 0;
    if (!vivos) return;
    aChorro.needsUpdate = true;
    const escena = this.malla.parent, u = this.malla.material.uniforms;
    const viento = game?.weather?.wind, dia = escena.userData.environmentDay ?? 1;
    u.uViento.value.set(viento?.x ?? 0, viento?.y ?? 0);
    u.uAgua.value.copy(escena.fog?.color ?? AGUA).lerp(AGUA, .09 + .49 * dia);
  }

  dispose() {
    if (this.liberada) return;
    this.liberada = true;
    this.reset();
    this.malla.removeFromParent();
    this.malla.geometry.dispose();
    this.malla.material.dispose();
  }
}
