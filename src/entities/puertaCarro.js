import * as THREE from 'three';
import { getCarGeometry } from '../world/bogota/VehicleBody.js';
import { Batch, COLOR, bar, box } from '../world/bogota/carParts.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { hojasDeCarro } from './hojasPuerta.js';

const GIRO = 1.215, BURLETE = .027;
const remates = new WeakMap();

// La chapa es una superficie. Solo al abrirla se ven el canto de goma, el apoyabrazos
// y el tirador por dentro. El forro con textura sale junto al resto de la moldura.
function remate(body, lado) {
  let par = remates.get(body);
  if (!par) remates.set(body, par = {});
  if (par[lado]) return par[lado];
  const b = new Batch(), s = body.spec;
  const [atrás, frente] = s.gaps.doors[0], largo = frente - atrás;
  const z = (x, y, menos) => lado * (body.sideZ(x, y) - menos);
  const marco = (x, y) => [x, y, z(x, y, .018)];
  const bajo = x => Math.max(body.bottom0(x) + (s.sillCut ?? (s.rocker ?? .085) + .025), body.yBottom(x) + .025);
  const puntos = [marco(atrás + .012, bajo(atrás)), marco(atrás + .012, body.belt(atrás))];
  for (let i = 0; i <= 9; i++) {
    const x = atrás + .012 + (largo - .024) * i / 9;
    const arriba = x + (body.pillarSweep?.(x) ?? 0);
    puntos.push(marco(arriba, body.edge(arriba) - .032));
  }
  puntos.push(marco(frente - .012, body.belt(frente)));
  for (let i = 9; i >= 0; i--) {
    const x = atrás + .012 + (largo - .024) * i / 9;
    puntos.push(marco(x, bajo(x) + .006));
  }
  for (let i = 1; i < puntos.length; i++) bar(b, puntos[i - 1], puntos[i], .018, .044, { color: COLOR.rubber });
  const x = atrás + largo * .45, y = body.belt(x) - .181;
  box(b, [largo * .62, .06, .079], [x, y, z(x, y, .057)], { color: COLOR.plasticLight });
  const gancho = x + .12;
  box(b, [.148, .058, .038], [gancho, y + .09, z(gancho, y + .09, .043)], { color: COLOR.pocket });
  box(b, [.106, .014, .014], [gancho, y + .096, z(gancho, y + .09, .065)], { color: COLOR.silver, metal: .62 });
  return par[lado] = b.toGeometry('Canto y tirador de la puerta');
}

// Comprueba el arco completo en el mundo, incluidas la inclinación del sardinel y las demás carrocerías.
function anguloLibre(cuerpo, eje, lado, largo, bloquea) {
  if (!bloquea) return GIRO;
  cuerpo.updateWorldMatrix(true, false);
  const p = new THREE.Vector3(), pasos = Math.ceil(largo * GIRO / .14), radios = Math.ceil(largo / .24);
  for (let i = 1; i <= pasos; i++) {
    const angulo = GIRO * i / pasos;
    for (let j = radios; j > 0; j--) {
      const r = j * largo / radios;
      p.set(eje.x - r * Math.cos(angulo), 0, eje.z + lado * r * Math.sin(angulo)).applyMatrix4(cuerpo.matrixWorld);
      if (bloquea(p.x, p.z, p.y)) return GIRO * (i - 1) / pasos;
    }
  }
  return GIRO;
}

export function prepararPuerta(car, lado, bloquea) {
  const v = car.vehicle;
  if (!v.driverHandle || !v.glassMesh || car.kind === 'police') return null;
  const geo = getCarGeometry(v.model, car.kind);
  const cuerpo = v.bodyVisual, { spec, body } = geo, [x0, x1] = spec.gaps.doors[0];
  const eje = new THREE.Vector3(x1, 0, lado * body.sideZ(x1, body.belt(x1) - .12));
  const giro = anguloLibre(cuerpo, eje, lado, x1 - x0, bloquea);
  if (!giro) return null;
  return withVisualRandom(() => {
    const pivote = new THREE.Group();
    pivote.name = lado < 0 ? 'Puerta del conductor' : 'Puerta del acompañante';
    pivote.position.copy(eje);
    const hojas = [];
    const montar = (malla, geometria) => {
      const pieza = new THREE.Mesh(geometria, malla.material);
      pieza.position.copy(eje).negate();
      pieza.castShadow = malla.castShadow;
      pieza.receiveShadow = malla.receiveShadow;
      pivote.add(pieza);
      return pieza;
    };
    const separar = (malla, molde) => {
      const hoja = hojasDeCarro(malla, geo, molde, lado, BURLETE);
      hojas.push(hoja);
      return montar(malla, hoja.geometria);
    };
    separar(cuerpo, geo.paint);
    separar(v.trimMesh, v.trimMesh.geometry.attributes.position.count > geo.trim.attributes.position.count ? geo.parkedTrim : geo.trim);
    separar(v.glassMesh, geo.glass);
    const espejo = separar(car._mirrorMesh, geo.mirror);
    montar(v.trimMesh, remate(body, lado));
    cuerpo.add(pivote);
    return {
      lado, giro, pivote, borde: x0,
      mover(fraccion) {
        pivote.rotation.y = lado * giro * THREE.MathUtils.clamp(fraccion, 0, 1);
        espejo.visible = car._mirrorMesh.visible && car.mirrors[0].visible;
      },
      manija(destino) {
        return pivote.localToWorld(destino.sub(eje));
      },
      tirador(destino) {
        const x = x0 + (x1 - x0) * .45, y = body.belt(x) - .181;
        // La referencia de la mano es la muñeca, no la yema de los dedos.
        const alcance = car.danos ? .181 : .166;
        return pivote.localToWorld(destino.set(x, y, lado * (body.sideZ(x, y) - alcance)).sub(eje));
      },
      cerrar() {
        pivote.removeFromParent();
        for (const hoja of hojas) hoja.restaurar();
        hojas.length = 0;
      },
    };
  });
}
