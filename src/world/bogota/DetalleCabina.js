import * as THREE from 'three';
import { chainSunField } from './SunFieldShader.js';
import { edadDe } from './carUso.js';
import { atlasCabina, glifo } from './atlasCabina.js';
import { formasCabina } from './formasCabina.js';
import { withVisualRandom } from './VisualRandom.js';

function acabado() {
  const material = new THREE.MeshStandardMaterial({
    name: 'Cuero y salpicadero', vertexColors: true, map: atlasCabina(),
    roughness: .76, metalness: .035, envMapIntensity: .52,
  });
  const uniformes = {
    giroCabina: { value: new THREE.Matrix3() }, centroAro: { value: new THREE.Vector3() },
    colorDial: { value: new THREE.Color() },
    testigos: { value: new THREE.Vector3() }, usoCabina: { value: 0 },
  };
  // Un canal por superficie en el mismo lote. Las manos, el aro de la flota y
  // la funda de cuero comparten eje y ángulo, sin subir otros 500 vértices por cuadro.
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniformes);
    shader.vertexShader = `
      attribute float lamp;
      uniform mat3 giroCabina;
      uniform vec3 centroAro;
      varying float vAcabado;
    ` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        bool enVolante = lamp > 7.5 && lamp < 9.5;
        if (enVolante) objectNormal = giroCabina * objectNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vAcabado = lamp;
        if (enVolante) transformed = centroAro + giroCabina * (transformed - centroAro);`);
    shader.fragmentShader = `
      varying float vAcabado;
      uniform float usoCabina;
      uniform vec3 colorDial;
      uniform vec3 testigos;
    ` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        // La misma transición de sol de Scene y del vidrio, también en seco.
        float nocheCabina = saturate((uSunSkyFloor - .4) / .22);
        int piezaCabina = int(vAcabado + .5);
        vec3 luzCabina = vec3(0.);
        if (piezaCabina == 2) {
          // Los números claros reciben luz por detrás, los fondos siguen negros.
          float tinta = smoothstep(.12, .7, diffuseColor.g);
          luzCabina = colorDial * tinta * mix(.2, .45, nocheCabina);
          luzCabina += vec3(.5, .06, .008) * max(0., diffuseColor.r - diffuseColor.g);
        } else if (piezaCabina == 3) {
          luzCabina = colorDial * diffuseColor.g * mix(.58, .43, nocheCabina);
          diffuseColor.rgb *= colorDial;
        } else if (piezaCabina == 4 || piezaCabina == 5 || piezaCabina == 10) {
          float destello = piezaCabina == 10 ? .58 * testigos.z : (piezaCabina == 4 ? testigos.x : testigos.y);
          luzCabina = vec3(.04, 1., .26) * diffuseColor.g * destello;
          diffuseColor.rgb *= .038;
        } else if (piezaCabina == 6) {
          luzCabina = vec3(.85, .115, .008);
        } else if (piezaCabina == 7) {
          luzCabina = colorDial * smoothstep(.24, .83, diffuseColor.g) * (.06 + .19 * nocheCabina);
          luzCabina += vec3(.55, .03, .008) * max(0., diffuseColor.r - diffuseColor.g);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (piezaCabina == 1) roughnessFactor = .32 + .13 * usoCabina;
        if (piezaCabina == 8) roughnessFactor = .7 - .24 * usoCabina;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        if (piezaCabina == 1) metalnessFactor = .56;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // El mapa de faroles incluye las fachadas y la copa de los árboles,
        // pero no los techos móviles. Se conserva la luz rasante de las ventanas.
        float techo = smoothstep(.12, .9, vSunFieldNormal.y);
        float pasoDirecto = mix(1., .77 - .57 * techo, nocheCabina);
        float pasoCielo = 1. - techo * (.09 + .49 * nocheCabina);
        reflectedLight.directDiffuse *= pasoDirecto;
        reflectedLight.directSpecular *= pasoDirecto;
        reflectedLight.indirectDiffuse *= pasoCielo;
        reflectedLight.indirectSpecular *= pasoCielo;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += luzCabina;`);
  };
  material.customProgramCacheKey = () => 'detalle-cabina';
  chainSunField(material);
  return { material, uniformes, rotacion: new THREE.Matrix4(), eje: new THREE.Vector3() };
}

function montar(coche, recursos) {
  const cabina = coche.driverCabin, { id, wheel } = cabina, uso = edadDe(id, coche.kind);
  const { geometria, pantalla, aguja } = formasCabina(cabina, uso, coche.kind);
  const { material, uniformes, eje } = recursos;
  uniformes.centroAro.value.set(wheel.x, wheel.y, wheel.z);
  eje.set(Math.cos(wheel.tilt), Math.sin(wheel.tilt), 0);
  uniformes.usoCabina.value = uso;
  uniformes.colorDial.value.set(uso > .57 ? 0xffc378 : id === 'sedanDeportivo' ? 0xffb294 : 0x99edee);
  const malla = new THREE.Mesh(geometria, material);
  malla.name = 'Interior del conductor';
  malla.receiveShadow = true;
  coche.vehicle.bodyVisual.add(malla);
  return { coche, malla, pantalla, aguja, lectura: null, giro: null };
}

function cambiarLectura(actual, modo, a, b, c, d, e) {
  const uv = actual.malla.geometry.attributes.uv, i = actual.pantalla;
  glifo(uv, i, modo);
  glifo(uv, i + 4, a);
  glifo(uv, i + 8, b);
  glifo(uv, i + 12, c);
  glifo(uv, i + 16, d);
  glifo(uv, i + 20, e);
  if (!uv.updateRanges.length) uv.addUpdateRange(i * 2, 48);
  uv.needsUpdate = true;
}

function sintonizar(actual, { radio, clock }) {
  const fm = radio?.frequency < 150;
  const on = radio?.isOn && Number.isFinite(radio.frequency) && radio.frequency > 0;
  // Positivo para la frecuencia en décimas, negativo para los minutos de Bogotá.
  const lectura = on ? Math.round(radio.frequency * 10) : -Math.floor((clock?.hour ?? 0) * 60);
  if (actual.lectura === lectura) return;
  actual.lectura = lectura;
  if (!on) {
    const hh = Math.floor(-lectura / 60) % 24, mm = -lectura % 60;
    cambiarLectura(actual, 14, Math.floor(hh / 10), hh % 10, 10, Math.floor(mm / 10), mm % 10);
    return;
  }
  const f = Math.floor(lectura / 10), d = Math.floor(f / 10) % 10, c = Math.floor(f / 100) % 10;
  if (fm) cambiarLectura(actual, 12, f >= 100 ? c : 15, d, f % 10, 11, lectura % 10);
  else cambiarLectura(actual, 13, 15, f >= 1000 ? Math.floor(f / 1000) % 10 : 15, c, d, f % 10);
}

function copiarAguja({ malla, aguja }, v) {
  const p = v.trimMesh.geometry.attributes.position, q = malla.geometry.attributes.position;
  const { primera, origen } = aguja;
  if (q.getY(primera + 2) === p.getY(origen + 2) && q.getZ(primera + 2) === p.getZ(origen + 2)) return;
  for (let k = 0; k < 4; k++) {
    const i = origen + k;
    q.setXYZ(primera + k, p.getX(i) - .00045, p.getY(i), p.getZ(i));
  }
  if (!q.updateRanges.length) q.addUpdateRange(primera * 3, 12);
  q.needsUpdate = true;
}

/** Solo la cabina desde la que se mira. Ningún recurso nuevo en la flota ni
 * escrituras en el material, los índices de las puertas o las piezas dañadas. */
export class DetalleCabina {
  constructor() {
    this.actual = null;
    this.recursos = null;
  }

  update(juego) {
    const { cameraRig, carjack } = juego;
    const coche = carjack?.car, v = coche?.vehicle;
    const ocupado = carjack?.driving && !carjack.transition && !coche?._disposed && !coche?.puerta &&
      v?.bodyVisual && v.trimMesh?.geometry && coche.driverCabin;
    if (this.actual && (!ocupado || this.actual.coche !== coche)) this._soltar();
    if (!ocupado) return;
    if (cameraRig?.mode !== 'driver' || cameraRig._driver?.rear || juego.photoMode?.active) {
      if (this.actual) this.actual.malla.visible = false;
      return;
    }
    if (!this.actual) {
      this.actual = withVisualRandom(() => montar(coche, this.recursos ??= acabado()));
    }
    const { actual, recursos } = this;
    const { rotacion, eje, uniformes } = recursos;
    actual.malla.visible = true;
    const giro = coche.steeringWheelTurn ?? 0;
    if (actual.giro !== giro) {
      actual.giro = giro;
      uniformes.giroCabina.value.setFromMatrix4(rotacion.makeRotationAxis(eje, -giro));
    }
    uniformes.testigos.value.set(v.signalMaterials?.left?.emissiveIntensity > 1 ? 1 : 0,
      v.signalMaterials?.right?.emissiveIntensity > 1 ? 1 : 0, v.headlightMaterial?.emissiveIntensity > .1 ? 1 : 0);
    sintonizar(actual, juego);
    copiarAguja(actual, v);
  }

  _soltar() {
    this.actual.malla.removeFromParent();
    this.actual.malla.geometry.dispose();
    this.actual = null;
  }

  dispose() {
    if (this.actual) this._soltar();
    if (this.recursos) {
      this.recursos.material.map.dispose();
      this.recursos.material.dispose();
      this.recursos = null;
    }
  }
}
