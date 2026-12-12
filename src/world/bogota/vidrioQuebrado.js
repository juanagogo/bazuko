import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Triangle, Vector3 } from 'three';
import { rng } from './textures.js';
import { withVisualRandom } from './VisualRandom.js';

// Una fisura se dibuja sobre el vidrio real, incluso en las esquinas curvas del panorámico.
// Guardar coordenadas baricéntricas permite seguir sus triángulos cuando recibe otro golpe.
function enVidrio(geo, frente) {
  const { position, uv } = geo.attributes, indices = geo.index.array;
  const puntos = [], p = new Vector3(), pesos = new Vector3();
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    if (frente * u < .5) continue;
    puntos[i] = new Vector3(Math.sign(position.getZ(i)) * (Math.abs(u) - 1), uv.getY(i), 0);
  }
  return (x, y) => {
    if (y < .015 || y > .98 || Math.abs(x) > .98) return null;
    p.set(x, y, 0);
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (!puntos[a] || !puntos[b] || !puntos[c]) continue;
      if (!Triangle.getBarycoord(p, puntos[a], puntos[b], puntos[c], pesos) ||
        Math.min(pesos.x, pesos.y, pesos.z) < -1e-6) continue;
      return { a, b, c, pesos: pesos.clone() };
    }
    return null;
  };
}

export function quebrarVidrio(vidrio, frente, lado, intensidad) {
  const azar = rng(13061 + Math.round(lado * 137)), mapear = enVidrio(vidrio.geometry, frente);
  const cx = Math.max(-.72, Math.min(.72, lado * .77 + .18)), cy = .20 + .18 * azar();
  const anclas = [], color = [];
  const unir = (a, b, alfa) => {
    if (!a || !b) return;
    anclas.push(a, b);
    color.push(.73, .88, .93, alfa, .73, .88, .93, alfa * .8);
  };
  const anillos = [[], [], []];
  const cantidad = 11 + Math.round(intensidad * 6);
  for (let i = 0; i < cantidad; i++) {
    const angulo = (i + azar() * .68) * 2 * Math.PI / cantidad;
    const escala = (.34 + .66 * azar()) * intensidad;
    let x = cx, y = cy, anterior = mapear(x, y);
    for (let j = 0; j < 11 && anterior; j++) {
      const a = angulo + (azar() - .5) * .6;
      const l = (.013 + j * .011) * (.65 + .75 * azar()) * escala;
      x += Math.cos(a) * l; y += Math.sin(a) * l * 1.26;
      const actual = mapear(x, y);
      if (j < 3) anillos[j].push(actual);
      unir(anterior, actual, .67 - .041 * j);
      if (j > 2 && azar() < .34) {
        const dir = a + (azar() < .5 ? .72 : -.72);
        unir(actual, mapear(x + l * Math.cos(dir), y + l * Math.sin(dir)), .3);
      }
      anterior = actual;
    }
  }
  for (const anillo of anillos) for (let i = 0; i < anillo.length; i++) {
    if (azar() < .74) unir(anillo[i], anillo[(i + 1) % anillo.length], .43);
  }
  if (!anclas.length) return null;
  return withVisualRandom(() => {
    const geo = new BufferGeometry(), pos = new Float32BufferAttribute(anclas.length * 3, 3);
    geo.setAttribute('position', pos);
    geo.setAttribute('color', new Float32BufferAttribute(color, 4));
    const lineas = new LineSegments(geo, new LineBasicMaterial({ transparent: true, depthWrite: false, vertexColors: true }));
    lineas.name = 'Fisuras del vidrio';
    lineas.renderOrder = 1;
    vidrio.add(lineas);
    return {
      opacidad(valor) { lineas.material.opacity = valor; },
      ajustar() {
        const base = vidrio.geometry.attributes.position;
        for (let i = 0; i < anclas.length; i++) {
          const { a, b, c, pesos: w } = anclas[i];
          for (let eje = 0; eje < 3; eje++) {
            pos.array[3 * i + eje] = w.x * base.array[a * 3 + eje] + w.y * base.array[b * 3 + eje] + w.z * base.array[c * 3 + eje];
          }
        }
        pos.needsUpdate = true;
        geo.computeBoundingSphere();
      },
      dispose() {
        lineas.removeFromParent();
        geo.dispose();
        lineas.material.dispose();
      }
    };
  });
}
