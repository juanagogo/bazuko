import * as THREE from 'three';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { BANDEJA, CUCHARON, caldoSancocho } from './comedorMostrador.js';
import { Piezas } from './puestoPiezas.js';

const { lerp, smoothstep } = THREE.MathUtils;
const DURACION = 3.2, VERTER = 1.17, CORTAR = 1.82;
const TAZA_X = BANDEJA.x + BANDEJA.tazaX, TAZA_Z = BANDEJA.z + BANDEJA.tazaZ;
const FONDO = BANDEJA.y + BANDEJA.tazaY + .018;
const GIRO = 2.46, LABIO_Y = 1.34;
const VX = Math.sin(GIRO), VZ = Math.cos(GIRO);
const LABIO_X = TAZA_X - .043 * VX, LABIO_Z = TAZA_Z - .043 * VZ;
const intervalo = (t, a, b, c, d) => smoothstep(t, a, b) * (1 - smoothstep(t, c, d));

// Secciones del chorro a distinta edad. El líquido conserva la velocidad
// horizontal al salir del labio y se afina a medida que aumenta la vertical.
const TRAMOS = 12, LADOS = 8, GRAVEDAD = 9.81, SALIDA_Y = .59, SALIDA_H = .235;
function chorro(material) {
  const g = new THREE.BufferGeometry();
  const n = (TRAMOS + 1) * LADOS;
  for (const nombre of ['position', 'normal']) {
    g.setAttribute(nombre, new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  }
  const colores = [], indices = [];
  const caldo = new THREE.Color('#dc902d'), claro = new THREE.Color('#ffd978');
  for (let i = 0; i <= TRAMOS; i++) for (let j = 0; j < LADOS; j++) {
    colores.push(...(j === 4 ? claro : caldo).toArray());
    const a = i * LADOS + j, b = i * LADOS + (j + 1) % LADOS;
    if (i < TRAMOS) indices.push(a, b, a + LADOS, b, b + LADOS, a + LADOS);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colores, 3));
  g.setIndex(indices);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(TAZA_X, 1.19, TAZA_Z), .21);
  return new THREE.Mesh(g, material);
}

function verter(malla, t, nivel) {
  const caida = LABIO_Y - nivel + .003;
  const vuelo = (Math.sqrt(SALIDA_Y ** 2 + 2 * GRAVEDAD * caida) - SALIDA_Y) / GRAVEDAD;
  const joven = Math.max(0, t - CORTAR), vieja = Math.min(vuelo, t - VERTER);
  malla.visible = vieja > joven;
  if (!malla.visible) return;
  const { position, normal } = malla.geometry.attributes;
  for (let i = 0; i <= TRAMOS; i++) {
    const edad = lerp(joven, vieja, i / TRAMOS);
    const salida = t - edad;
    const vy = SALIDA_Y + GRAVEDAD * edad, v = Math.hypot(vy, SALIDA_H);
    const avance = SALIDA_H * edad, descenso = edad * (SALIDA_Y + GRAVEDAD * edad / 2);
    const caudal = intervalo(salida, VERTER, VERTER + .09, CORTAR - .16, CORTAR);
    const radio = (.013 + .001 * Math.sin(59 * salida)) * Math.sqrt(caudal * SALIDA_Y / vy);
    for (let j = 0; j < LADOS; j++) {
      const angulo = j * 2 * Math.PI / LADOS;
      const u = Math.cos(angulo), w = Math.sin(angulo) / v;
      const nx = VZ * u + VX * w * vy, ny = SALIDA_H * w, nz = -VX * u + VZ * w * vy;
      const k = i * LADOS + j;
      normal.setXYZ(k, nx, ny, nz);
      position.setXYZ(k, LABIO_X + avance * VX + radio * nx, LABIO_Y - descenso + radio * ny,
        LABIO_Z + avance * VZ + radio * nz);
    }
  }
  position.needsUpdate = normal.needsUpdate = true;
}

// Velos cortos y anchos, con salidas desfasadas a lo largo de la boca de
// la olla. Los de la taza sólo aparecen con el caldo recién servido.
function vapor() {
  const g = new THREE.BufferGeometry();
  const puntos = [], fases = [], uv = [], indices = [];
  for (let i = 0; i < 8; i++) {
    const taza = i >= 5;
    const x = taza ? TAZA_X + .046 * (i - 6) : -.72 + .091 * (i - 2);
    const z = taza ? TAZA_Z : .34 + .103 * Math.sin(i * 4);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      puntos.push(x, taza ? 1.115 : 1.412, z);
      fases.push(i * .38197, taza ? 1 : 0);
      uv.push(u, v);
    }
    const j = i * 4;
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(puntos, 3));
  g.setAttribute('fase', new THREE.Float32BufferAttribute(fases, 2));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeBoundingSphere();
  g.boundingSphere.radius += .42;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { reloj: { value: 0 }, calor: { value: 0 }, avance: { value: 0 } },
    vertexShader: `
      uniform float reloj, calor, avance;
      attribute vec2 fase;
      varying vec2 borde;
      varying float alpha, ondula;
      void main() {
        float t = fract(reloj * (.68 + .16 * sin(fase.x * 23.)) + fase.x);
        float taza = fase.y;
        borde = uv;
        ondula = t * 5. + fase.x * 31.;
        alpha = smoothstep(.03, .21, t) * (1. - smoothstep(.32, .86, t)) * mix(.38, calor * .41, taza);
        vec3 p = position;
        p.z += taza * avance;
        p.y += t * mix(.33, .25, taza);
        p.x += t * (.074 * sin(ondula) - .051);
        vec4 centro = modelViewMatrix * vec4(p, 1.);
        centro.xy += uv * vec2(1.23, 1.) * (.079 + t * .125) * mix(1., .54, taza);
        gl_Position = projectionMatrix * centro;
      }`,
    fragmentShader: `
      varying vec2 borde;
      varying float alpha, ondula;
      void main() {
        vec2 p = borde;
        p.x += .18 * sin(ondula + 3.4 * p.y);
        p.y += .13 * sin(ondula + 4.2 * p.x);
        float densidad = 1. - smoothstep(.02, .96, length(p));
        gl_FragColor = vec4(1.35, 1.26, 1.16, alpha * densidad * (.64 + .36 * densidad));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const malla = new THREE.Mesh(g, mat);
  malla.raycast = () => {};
  return malla;
}

function preparar(group, bandeja, cucharon) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .39 });
  const disco = new Piezas().disco(1, 24, '#ca8635', [0, 0, 0]);
  const cazo = disco.malla(material, { sombra: false });
  cazo.scale.set(.058, 1, .058);
  const servido = new Piezas();
  caldoSancocho(servido, true);
  const sopa = servido.malla(material, { sombra: false }), flujo = chorro(material), humo = vapor();
  cazo.name = 'Caldo en el cucharón';
  sopa.name = 'Sancocho servido';
  flujo.name = 'Chorro de caldo';
  humo.name = 'Vapor del sancocho';
  cazo.visible = sopa.visible = flujo.visible = humo.visible = false;
  cucharon.add(cazo);
  bandeja.add(sopa);
  group.add(flujo, humo);
  return { cazo, sopa, flujo, humo };
}

/** Una entrega visual. No toca el inventario, el reloj ni los turnos de comida. */
export class ServicioAlmuerzo {
  constructor(group) {
    this.bandeja = group.getObjectByName('Bandeja de almuerzo');
    this.cucharon = group.getObjectByName('Cucharón');
    this.piezas = withVisualRandom(() => preparar(group, this.bandeja, this.cucharon));
    this.pose = {
      right: new THREE.Vector3(), left: new THREE.Vector3(), grip: new THREE.Vector3(),
      focus: new THREE.Vector3(), progress: 0, serving: false, delivered: false, pour: 0, push: 0
    };
    this.reloj = 0;
    this.t = this.recogida = -1;
    this._mover(0, 0, false);
  }

  serve(nuevoTurno = false) {
    if (!this.piezas || (this.t >= 0 && nuevoTurno !== true)) return false;
    // El turno se mide en tiempo real. Al volver de una suspensión puede
    // llegar una ración confirmada con el gesto anterior todavía en pantalla.
    if (nuevoTurno === true) {
      this.reloj = 0;
      this.recogida = -1;
      this.pose.progress = 0;
      this.pose.delivered = false;
      this._mover(0, 0, false);
    }
    this.t = 0;
    this.pose.serving = true;
    return true;
  }

  update(dt, { active = true, open = false, near = false, distance = 0, reduced = false } = {}) {
    if (!this.piezas || (!active && !open)) return this.pose;
    const cerca = open || distance < 12;
    const animar = cerca && !reduced;
    if (this.t < 0 && !animar && !this.piezas.humo.visible) return this.pose;
    this.reloj += dt;
    if (this.t >= 0) {
      this.t += dt;
      if (reduced) this.t = Math.max(this.t, DURACION);
      // Completar siempre el gesto. Aun con el menú abierto se recoge a
      // tiempo para servir otra ración si el jugador espera hasta su turno.
      const recogerEn = DURACION + (open ? 12 : near ? 1.55 : .28);
      if (this.recogida >= 0) this.recogida += dt;
      else if (this.t >= recogerEn) this.recogida = Math.min(dt, this.t - recogerEn);
      if (this.recogida >= .86 || (reduced && this.recogida >= 0)) this.t = this.recogida = -1;
    }
    const pose = this.pose;
    pose.progress = THREE.MathUtils.clamp(this.t / DURACION, 0, 1);
    pose.serving = this.t >= 0 && this.t < DURACION;
    pose.delivered = this.t >= DURACION;
    this._mover(Math.max(0, this.t), smoothstep(this.recogida, 0, .86), animar);
    return pose;
  }

  _mover(t, recoger, animar) {
    const { bandeja, cucharon, pose, reloj } = this;
    const { cazo, sopa, flujo, humo } = this.piezas;
    const c = CUCHARON, b = BANDEJA;
    pose.push = smoothstep(t, 2.22, 3.08) * (1 - recoger);
    bandeja.position.z = b.z + b.avance * pose.push;
    pose.left.set(b.asaX, b.asaY, b.asaZ).add(bandeja.position);

    const traslado = intervalo(t, .31, 1.11, 1.96, 2.84);
    const elevar = intervalo(t, .14, .55, .75, 1.13) + intervalo(t, 1.96, 2.32, 2.61, 3.04);
    const hundir = intervalo(t, 0, .13, .14, .26);
    const remover = animar ? 1 - intervalo(t, 0, .18, 3.03, DURACION) : 0;
    pose.pour = intervalo(t, 1.02, CORTAR, CORTAR, 2.14);
    const giro = lerp(c.giro, GIRO, traslado) + .046 * Math.sin(reloj * 1.81) * remover;
    const angulo = pose.pour * .95, seno = Math.sin(angulo), coseno = Math.cos(angulo);
    // Durante el vertido el cucharón gira alrededor del punto más bajo
    // de su labio. Así el chorro nace en metal incluso al rodar la muñeca.
    const radio = c.alto * seno + c.radio * coseno;
    const altura = LABIO_Y - c.alto * coseno + c.radio * seno;
    cucharon.rotation.set(angulo, giro, 0, 'YXZ');
    cucharon.position.set(
      lerp(c.x + .017 * Math.sin(reloj * 1.36) * remover, LABIO_X - radio * VX, traslado),
      lerp(lerp(c.y, altura, traslado), 1.49, elevar) - .0125 * hundir,
      lerp(c.z + .014 * Math.sin(reloj * 2.12) * remover, LABIO_Z - radio * VZ, traslado)
    );
    pose.right.set(c.agarre, c.altura, 0).applyQuaternion(cucharon.quaternion).add(cucharon.position);
    pose.grip.set(1, 0, 0).applyQuaternion(cucharon.quaternion);
    pose.focus.copy(cucharon.position);
    const mirar = smoothstep(t, .77, 1.19) * (1 - recoger);
    pose.focus.x = lerp(pose.focus.x, TAZA_X, mirar);
    pose.focus.y = lerp(pose.focus.y, 1.11, mirar);
    pose.focus.z = lerp(pose.focus.z, TAZA_Z + b.avance * pose.push, mirar);

    // Intersección entre el plano horizontal del caldo y el interior
    // parabólico del cucharón. El líquido se desplaza hacia el lado bajo.
    cazo.visible = animar && t > .16 && t < CORTAR;
    if (cazo.visible) {
      const tangente = seno / coseno;
      const centro = tangente * .064 ** 2 / (.044 * 2);
      const r = THREE.MathUtils.clamp(.064 - centro, 0, .058);
      cazo.position.set(0, .011 + .044 * (centro ** 2 + r ** 2) / .064 ** 2, centro);
      cazo.rotation.x = -angulo;
      cazo.scale.set(r, 1, r / coseno);
    }
    const llena = smoothstep(t, VERTER + .19, CORTAR + .18) * (1 - recoger);
    const nivel = FONDO + .05 * llena;
    sopa.visible = llena > 0;
    sopa.position.set(b.tazaX, nivel - b.y, b.tazaZ);
    sopa.scale.set(.68 + .32 * llena, llena, .68 + .32 * llena);
    verter(flujo, t, nivel);
    humo.visible = animar;
    if (animar) {
      const u = humo.material.uniforms;
      u.reloj.value = reloj;
      u.calor.value = intervalo(t, 1.38, 1.91, 3.34, 4.32) * llena;
      u.avance.value = b.avance * pose.push;
    }
  }

  dispose() {
    if (!this.piezas) return;
    const { sopa, humo } = this.piezas;
    for (const malla of Object.values(this.piezas)) {
      malla.removeFromParent();
      malla.geometry.dispose();
    }
    sopa.material.dispose();
    humo.material.dispose();
    this.piezas = null;
  }
}
