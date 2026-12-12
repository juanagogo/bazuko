import { BufferGeometry, MathUtils, Vector3 } from 'three';

const adjusted = new WeakMap();
const { smoothstep } = MathUtils;

// La camiseta y el jean de male_casualsuit06 vienen en una sola malla.
// En la costura trasera un vértice sigue al muslo izquierdo y el contiguo
// al derecho. Durante la zancada se abre un pico en mitad del dobladillo.
// Compartir solo ese peso entre ambas piernas conserva el de la pelvis.
function blendThighs(index, weight, i, left, right, point) {
  let l = -1, r = -1, free = -1, total = 0;
  for (let j = 0; j < 4; j++) {
    const bone = index.getComponent(i, j), w = weight.getComponent(i, j);
    if (bone === left) { l = j; total += w; }
    else if (bone === right) { r = j; total += w; }
    else if (w === 0) free = j;
  }
  if (!total || ((l < 0 || r < 0) && free < 0)) return;
  if (l < 0) { l = free; index.setComponent(i, l, left); }
  if (r < 0) { r = free; index.setComponent(i, r, right); }
  const target = total * smoothstep(point.x, -.036, .036);
  const side = MathUtils.lerp(weight.getComponent(i, l), target, smoothstep(point.y, .451, .5));
  weight.setComponent(i, l, side);
  weight.setComponent(i, r, total - side);
}

/** Una copia compartida por cuerpo y detalle. El shader de tela y los UV se mantienen. */
export function fitShirtWaist(mesh, rest) {
  const source = mesh.geometry;
  if (adjusted.has(source)) return adjusted.get(source);
  const { position, streetZone, skinIndex, skinWeight } = source.attributes;
  const left = mesh.skeleton.bones.findIndex(b => b.name.endsWith('LeftUpLeg'));
  const right = mesh.skeleton.bones.findIndex(b => b.name.endsWith('RightUpLeg'));
  if (!streetZone || left < 0 || right < 0) return source;
  const points = position.clone(), indices = skinIndex.clone(), weights = skinWeight.clone();
  const p = new Vector3(), scale = rest.getMaxScaleOnAxis();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(rest);
    if (p.y <= .451 || p.y >= .61 || p.z >= .04) continue;
    const x = Math.abs(p.x);
    if (x < .036 && p.z < -.01) blendThighs(indices, weights, i, left, right, p);
    // El pantalón entra unos milímetros bajo la camiseta por la espalda y
    // los costados. La caída de la pierna y el frente se quedan como estaban.
    if (streetZone.getX(i) < .5) continue;
    const waist = smoothstep(p.y, .468, .519) / scale;
    const back = (1 - smoothstep(x, .03, .096)) * (1 - smoothstep(p.z, -.045, -.01));
    const flank = smoothstep(x, .047, .096) * (1 - smoothstep(p.z, -.03, .04));
    points.setZ(i, position.getZ(i) + .0055 * waist * back);
    points.setX(i, position.getX(i) - Math.sign(p.x) * .007 * waist * flank);
  }
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.setIndex(source.index);
  geometry.setAttribute('position', points);
  geometry.setAttribute('skinIndex', indices);
  geometry.setAttribute('skinWeight', weights);
  adjusted.set(source, geometry);
  return geometry;
}
