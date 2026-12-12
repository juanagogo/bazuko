// Revestimiento fijo del vano. Se anexa al final de la moldura recortada
// para dejar libres los índices del volante, la antena y los pasos de rueda.
import { Vector3 } from 'three';
import { Batch, COLOR, addGrid } from '../world/bogota/carParts.js';
import { ROW } from '../world/bogota/carLoft.js';

const plantillas = new WeakMap();
const arriba = [0, 1, 0];
const atras = [-1, 0, 0];

export function bajoPuerta(body, x) {
  const s = body.spec;
  return Math.max(body.bottom0(x) + (s.sillCut ?? (s.rocker ?? .085) + .025), body.yBottom(x) + .025);
}

function crearMarco(geo, lado) {
  const { body, spec: s, batches: { trim } } = geo;
  const [x0, x1] = s.gaps.doors[0], { interior, axleF, archR } = s;
  const piso = interior.floor - .08, resalto = trim.pisoPedalera && trim.pedalera;
  const b = new Batch(), fuera = [0, 0, lado];
  const apoyos = [];
  // Buscar la junta con el cortafuegos una sola vez por modelo. Si se
  // hunde el panel, su canto y el remate deben terminar en el mismo punto.
  function anclar(x, y, z) {
    const p = [x, y, lado * z];
    for (let i = trim.forro[1]; i < trim.habitaculo[1]; i++) {
      const k = trim.I[i] * 3;
      if (Math.abs(trim.P[k] - x) + Math.abs(trim.P[k + 1] - y) + Math.abs(trim.P[k + 2] - p[2]) < .00001) {
        p.ancla = k;
        break;
      }
    }
    return p;
  }
  function banda(a, c, out, color, metal = 0) {
    const inicio = b.count;
    addGrid(b, a.length - 1, 1, (i, j) => {
      const p = (j ? c : a)[i];
      if (p.ancla !== undefined) apoyos.push((inicio + j * a.length + i) * 3, p.ancla);
      return p;
    }, { color, metal, out, mirror: false });
  }
  // En las esquinas se encuentran pliegues con normales distintas.
  function cara(a, c, d, out, color) {
    const normal = new Vector3().fromArray(c).sub(new Vector3().fromArray(a))
      .cross(new Vector3().fromArray(d).sub(new Vector3().fromArray(a))).normalize();
    if (normal.dot(new Vector3().fromArray(out)) < 0) { normal.negate(); [c, d] = [d, c]; }
    const inicio = b.count;
    for (const p of [a, c, d]) {
      if (p.ancla !== undefined) apoyos.push(b.count * 3, p.ancla);
      b.v(...p, normal.x, normal.y, normal.z, undefined, undefined, ...color);
    }
    b.tri(inicio, inicio + 1, inicio + 2);
  }

  // El umbral sigue las estaciones de la chapa, incluido el arranque
  // del arco delantero en los capós cortos. La goma lleva un labio alto.
  const fondo = resalto ? axleF - archR - .025 :
    Math.max(interior.seat + .31, Math.min(interior.dash - .04, axleF - archR - .04));
  const xs = [x0 - .006, fondo, ...body.X.filter(x => x > x0 && x < x1 && Math.abs(x - fondo) > .003), x1 + .012];
  xs.sort((a, b) => a - b);
  const perfil = xs.map(x => {
    const bajo = bajoPuerta(body, x);
    const h = Math.max(piso + .015, bajo + .019);
    return { x, bajo, h, z: body.sideZ(x, bajo) - .005 };
  });
  const fila = (dy, dz) => perfil.map(({ x, h, z }) => [x, h + dy, lado * (z - dz)]);
  const labio = fila(-.006, 0), pliegue = fila(0, .009), goma = fila(.009, .021);
  const ranura = fila(.002, .037), borde = fila(.002, .094);
  banda(perfil.map(({ x, bajo, z }) => [x, bajo - .012, lado * z]), labio, fuera, COLOR.plasticLight, .21);
  banda(labio, pliegue, arriba, COLOR.gray, .35);
  banda(pliegue, goma, arriba, COLOR.trim);
  banda(goma, ranura, arriba, COLOR.rubber);
  banda(ranura, borde, arriba, COLOR.plasticLight);

  // En el furgón la rueda pasa debajo del tablero. El recubrimiento del
  // arco sube hasta la repisa de la pedalera y vuelve al piso por detrás.
  const pie = resalto ? interior.dash + .078 : fondo;
  const alto = resalto ? resalto.limite.y : piso;
  const apoyo = (x, y) => anclar(x, y, body.sideZ(x, y) - (resalto ? .065 : .015));
  const origen = apoyo(pie, alto);
  if (resalto) {
    const base = apoyo(fondo, piso), esquina = apoyo(fondo, alto);
    const i = xs.indexOf(fondo);
    const arco = perfil.slice(i).map(({ x, bajo, z }) => [x, bajo + .009, lado * (z - .017)]);
    const tapa = arco.map(([x]) => [x, alto, lado * (body.hw(axleF) - .04)]);
    const vuelta = arco.map(([x]) => [x, alto - .008, lado * (body.sideZ(x, alto) - .028)]);
    banda(arco, vuelta, fuera, COLOR.plastic);
    banda(vuelta, tapa, arriba, COLOR.plasticLight);
    banda([esquina, origen], [tapa[0], tapa.at(-1)], arriba, COLOR.trim);
    banda([base, esquina], [arco[0], tapa[0]], atras, COLOR.plastic);
    cara(arco[0], vuelta[0], tapa[0], atras, COLOR.plasticLight);
  }

  // Costado del tablero hasta el pie del parabrisas y canto de la jamba.
  const capota = body.st(s.windshield[1] - (s.windshieldFrit ?? .03));
  const cima = anclar(...body.pos(capota, ROW.T1));
  const y = body.belt(x1) + .011;
  const bisagra = [x1 + .012, y, lado * (body.sideZ(x1, y) - .012)];
  const extremo = [x1 + .012, resalto ? alto - .008 : perfil.at(-1).h, lado * (perfil.at(-1).z - .017)];
  // En el furgón el repetidor lateral queda justo delante del marco. El
  // larguero ancho lo separa de la cabina aun con la esquina comprimida.
  const bordeX = x1 - (resalto ? .099 : .021);
  const fueraPie = [bordeX, extremo[1], extremo[2]];
  const fueraCima = [bordeX, y, bisagra[2]];
  banda([fueraPie, extremo], [fueraCima, bisagra], fuera, COLOR.trim);
  cara(fueraPie, origen, cima, fuera, COLOR.plastic);
  cara(fueraPie, cima, fueraCima, atras, COLOR.dash);
  cara(origen, extremo, fueraPie, arriba, COLOR.trim);
  cara(cima, fueraCima, bisagra, arriba, COLOR.rubber);
  return { b, apoyos };
}

export function agregarMarcos(geo, campos) {
  let par = plantillas.get(geo.body);
  if (!par) {
    par = [crearMarco(geo, -1), crearMarco(geo, 1)];
    plantillas.set(geo.body, par);
  }
  const inicio = campos.find(c => c.nombre === 'position').datos.length / 3;
  const indices = [], puntos = [];
  let offset = inicio;
  for (const { b, apoyos } of par) {
    const atributos = { position: b.P, normal: b.N, uv: b.U, color: b.C };
    for (const { datos, nombre, n } of campos) {
      if (atributos[nombre]) datos.push(...atributos[nombre]);
      else for (let i = 0; i < b.count * n; i++) datos.push(0);
    }
    indices.push(b.I.map(i => offset + i));
    for (let i = 0; i < apoyos.length; i += 2) puntos.push(offset * 3 + apoyos[i], apoyos[i + 1]);
    offset += b.count;
  }
  return { indices, puntos };
}
