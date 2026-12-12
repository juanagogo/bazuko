import * as THREE from 'three';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { wetsWithRain } from '../world/bogota/StreetPuddles.js';
import { huellaRuedas } from './apoyoCarro.js';

const CAPACIDAD = 512, VIDA = .76, GOTAS = 15;
const PERFIL = {
  baja: { radio: 34, carros: 5, paso: .64, gotas: 8 },
  media: { radio: 44, carros: 7, paso: .56, gotas: 12 },
  alta: { radio: 52, carros: 9, paso: .5, gotas: GOTAS }
};
const AGUA = new THREE.Color(0xc2d2d8);

// Una instancia reúne la bruma y las gotas de una rueda en un punto de la calzada.
// El aire arrastra la nube; los hilos gruesos siguen arcos más cortos y vuelven al piso.
function crearMalla() {
  const posiciones = [], gotas = [], indices = [];
  for (let i = 0; i <= GOTAS; i++) {
    const base = i * 4;
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      posiciones.push(x, y, 0);
      gotas.push(i);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(posiciones, 3));
  g.setAttribute('aGota', new THREE.Float32BufferAttribute(gotas, 1));
  for (const [nombre, n] of [['aOrigen', 3], ['aSalida', 3], ['aAgua', 3]]) {
    g.setAttribute(nombre, new THREE.InstancedBufferAttribute(new Float32Array(CAPACIDAD * n), n).setUsage(THREE.DynamicDrawUsage));
  }
  g.instanceCount = 0;
  const m = new THREE.ShaderMaterial({
    name: 'Agua pulverizada por las llantas', transparent: true, depthWrite: false,
    uniforms: { uTiempo: { value: 0 }, uViento: { value: new THREE.Vector2() }, uTinte: { value: AGUA.clone() } },
    vertexShader: /* glsl */ `
      attribute vec3 aOrigen, aSalida, aAgua;
      attribute float aGota;
      uniform float uTiempo;
      uniform vec2 uViento;
      varying vec2 vUv;
      varying float vAlfa, vGota, vSemilla;
      void main() {
        float edad = max(0., uTiempo - aAgua.x), t = edad / ${VIDA};
        float fuerza = aAgua.y, semilla = aAgua.z, gota = step(.5, aGota);
        // Desfasar el tamaño y la salida. Si todas nacen a la vez se ven estrellas
        // blancas a intervalos regulares entre la rueda y la bruma.
        vec3 azar = fract((aGota + semilla * 37.) * vec3(.1031, .11369, .13787));
        azar += dot(azar, azar.yxz + 19.19);
        azar = fract((azar.xxy + azar.yzz) * azar.zyx);
        vec2 atras = aSalida.xy, fuera = vec2(-atras.y, atras.x) * aSalida.z;
        float apertura = mix(.76, .12 + azar.y * 1.9, gota);
        vec2 velocidad = (atras * (1. + azar.x * 2.2) + fuera * apertura) * (.5 + fuerza * .94);
        float ascenso = mix(.32 + fuerza * .5, .96 + azar.z * 1.51, gota);
        float gravedad = mix(1.4, 9.81, gota);
        float demora = gota * .039 * azar.y;
        float vuelo = max(0., edad - demora);
        vec2 deriva = velocidad * vuelo + uViento * vuelo * vuelo * mix(.27, .05, gota);
        deriva -= atras * demora * (2. + 8. * fuerza);
        float altura = .065 + vuelo * (ascenso - .5 * gravedad * vuelo);
        vec3 centro = aOrigen + vec3(deriva.x, max(.035, altura), deriva.y);
        vec4 vista = viewMatrix * vec4(centro, 1.);
        vec3 trayectoria = mat3(viewMatrix) * vec3(velocidad.x, ascenso - gravedad * vuelo, velocidad.y);
        vec2 eje = trayectoria.xy / max(.001, length(trayectoria.xy));
        vec2 normal = vec2(-eje.y, eje.x);
        float ancho = mix(.115 + edad * (.58 + fuerza * .55), .003 + .0055 * azar.y, gota);
        float largo = mix(.3 + edad * (.68 + fuerza * .7), ancho + length(trayectoria.xy) * (.002 + .0025 * azar.x), gota);
        vista.xy += eje * position.x * largo + normal * position.y * ancho;
        gl_Position = projectionMatrix * vista;
        vUv = position.xy; vGota = gota; vSemilla = semilla;
        float brillo = (.22 + .31 * azar.z) * smoothstep(0., .018, vuelo) * smoothstep(0., .06, altura);
        vAlfa = fuerza * (1. - smoothstep(.27, 1., t)) * mix(.43, brillo, gota);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTinte;
      varying vec2 vUv;
      varying float vAlfa, vGota, vSemilla;
      void main() {
        float radio = dot(vUv, vUv);
        float cobertura = 1. - smoothstep(.015, 1., radio);
        if (vGota < .5) {
          vec2 p = vUv * vec2(3.4, 5.1) + vSemilla * 8.;
          float hebras = sin(p.y + sin(p.x * 1.6)) * sin(p.x - .65 * p.y) + .5 * sin(2.5 * p.y + p.x);
          cobertura *= cobertura * (.47 + .19 * hebras);
        }
        float alfa = cobertura * vAlfa;
        if (alfa < .003) discard;
        gl_FragColor = vec4(uTinte * mix(1., 1.16, vGota), alfa);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const malla = new THREE.Mesh(g, m);
  malla.name = 'Estelas de agua de las llantas';
  malla.visible = false; malla.frustumCulled = false; malla.renderOrder = 4;
  return malla;
}

function hayAgua(barrio, x, y, z) {
  const techo = barrio.rainCover?.heightAt(x, z) ?? -Infinity;
  if (techo > y + .4) return !!barrio.streetPuddles?.surfaceAt(x, y, z);
  // En lo alto del tablero importa el piso de la rueda; la baldosa del mapa describe lo que hay bajo él.
  return Math.abs(techo - y) <= .4 || wetsWithRain(barrio.getGroundTypeAt?.(x, z) ?? 'road');
}

export class EstelasLlantas {
  constructor(escena) {
    this.malla = withVisualRandom(crearMalla);
    escena.add(this.malla);
    this.contacto = new THREE.Vector3();
    this.cercanos = [];
    const a = this.malla.geometry.attributes;
    this.atributos = [a.aOrigen, a.aSalida, a.aAgua];
    this.reset();
  }

  reset() {
    this.tiempo = this.cuadro = this.secuencia = 0;
    this.rastros = new WeakMap();
    this.cercanos.length = 0;
    this.malla.geometry.instanceCount = 0;
    this.malla.visible = false;
  }

  _soltar(x, y, z, coseno, seno, lado, sentido, fuerza) {
    const g = this.malla.geometry, i = g.instanceCount;
    if (i === CAPACIDAD) return;
    const a = g.attributes;
    a.aOrigen.setXYZ(i, x, y, z);
    a.aSalida.setXYZ(i, -coseno * sentido, seno * sentido, -lado * sentido);
    this.secuencia = (this.secuencia + .618033989) % 1;
    a.aAgua.setXYZ(i, this.tiempo, fuerza, this.secuencia);
    g.instanceCount++;
  }

  _emitir(carro, velocidad, juego, perfil, dt, fisica = null) {
    const p = carro.position, rumbo = carro.group.rotation.y;
    let r = this.rastros.get(carro);
    if (!r) {
      r = { ruedas: huellaRuedas(carro), anterior: -1 };
      this.rastros.set(carro, r);
    }
    const dx = p.x - r.x, dz = p.z - r.z, distancia = Math.hypot(dx, dz);
    const sentido = Math.sign(velocidad), rapidez = Math.abs(velocidad), barrio = juego.world.active;
    const maxPaso = .35 + Math.max(rapidez, r.rapidez ?? 0) * Math.min(dt, .25) * 1.6;
    const continuo = r.anterior === this.cuadro - 1 && distancia <= maxPaso && r.sentido === sentido;
    // Cada eje mantiene su posición en el mundo tras el paso del vehículo, incluso en curva o reversa.
    if (continuo && rapidez > 2 && distancia > 0) {
      const fuerza = Math.sqrt(juego.weather.wetness) * THREE.MathUtils.smoothstep(rapidez, 2, 11);
      const giro = Math.atan2(Math.sin(rumbo - r.rumbo), Math.cos(rumbo - r.rumbo));
      const eje = sentido > 0 ? 2 : 0;
      for (let i = eje; i < eje + 2; i++) {
        const rueda = r.ruedas[i];
        const apoyo = fisica && fisica.wheelIsInContact(i) && fisica.wheelContactPoint(i, this.contacto);
        if (fisica && !apoyo) continue;
        for (let d = (1 - r.fase) * perfil.paso; d <= distancia + 1e-8; d += perfil.paso) {
          const f = Math.min(1, d / distancia), angulo = r.rumbo + giro * f, c = Math.cos(angulo), s = Math.sin(angulo);
          const x = apoyo ? apoyo.x - dx * (1 - f) : r.x + dx * f + rueda.x * c + rueda.z * s;
          const z = apoyo ? apoyo.z - dz * (1 - f) : r.z + dz * f - rueda.x * s + rueda.z * c;
          const y = apoyo?.y ?? barrio.getMovementGroundHeight?.(x, z, p.y) ?? p.y;
          if (hayAgua(barrio, x, y, z)) this._soltar(x, y, z, c, s, Math.sign(rueda.z), sentido, fuerza);
        }
      }
      const tramos = r.fase + distancia / perfil.paso;
      r.fase = Math.max(0, tramos - Math.floor(tramos + 1e-8));
    } else if (!continuo || rapidez <= 2) r.fase = 0;
    r.x = p.x; r.z = p.z; r.rumbo = rumbo; r.anterior = this.cuadro; r.sentido = sentido; r.rapidez = rapidez;
  }

  update(dt, juego) {
    if (!(dt > 0) || this.liberada) return;
    const g = this.malla.geometry, a = g.attributes, u = this.malla.material.uniforms;
    this.tiempo = g.instanceCount ? this.tiempo + dt : 0;
    this.cuadro++;
    const antes = g.instanceCount;
    let vencidas = 0;
    while (vencidas < antes && this.tiempo - a.aAgua.getX(vencidas) >= VIDA) vencidas++;
    if (vencidas) {
      for (const atributo of this.atributos) atributo.array.copyWithin(0, vencidas * 3, antes * 3);
      g.instanceCount -= vencidas;
    }
    const perfil = PERFIL[juego.renderer?.effectiveQuality] ?? PERFIL.alta;
    if (juego.weather?.wetness > .025 && juego.world?.active) {
      const alVolante = juego.carjack?.car, foco = juego.player.position;
      if (alVolante) this._emitir(alVolante, juego.carjack.speed, juego, perfil, dt, juego.carjack.chasis?.vehiculo);
      const cerca = this.cercanos;
      cerca.length = 0;
      for (const v of juego.traffic?.vehicles ?? []) {
        if (v.car !== alVolante && v.car.group.visible && v.speed > 2 && foco.distanceToSquared(v.car.position) < perfil.radio ** 2) cerca.push(v);
      }
      if (cerca.length > perfil.carros) cerca.sort((a, b) => foco.distanceToSquared(a.car.position) - foco.distanceToSquared(b.car.position));
      for (let i = 0; i < Math.min(cerca.length, perfil.carros); i++) this._emitir(cerca[i].car, cerca[i].speed, juego, perfil, dt);
    }
    this.malla.visible = g.instanceCount > 0;
    if (!this.malla.visible) return;
    if (vencidas || antes !== g.instanceCount) {
      for (const atributo of this.atributos) atributo.needsUpdate = true;
    }
    g.setDrawRange(0, (1 + perfil.gotas) * 6);
    u.uTiempo.value = this.tiempo;
    const viento = juego.weather?.wind;
    u.uViento.value.set(viento?.x ?? 0, viento?.y ?? 0);
    const cielo = this.malla.parent.fog?.color ?? AGUA;
    u.uTinte.value.copy(cielo).lerp(AGUA, .44);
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
