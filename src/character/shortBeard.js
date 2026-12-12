import * as THREE from 'three';

const fitted = new WeakMap();
const { smoothstep } = THREE.MathUtils;

// Límites de la patilla y el maxilar en reposo, relativos a los ojos.
// Entre el mentón y los labios sólo queda el vello corto pintado sobre la cara.
function growth(x, y, z) {
  x = Math.abs(x);
  if (x > .044 || y > -.009 || y < -.073 || z < -.041 || z > .0135) return 0;
  const cheek = -.055 + smoothstep(x, .008, .046) * .039;
  return (1 - smoothstep(y, cheek - .005, cheek + .003)) *
    smoothstep(y, -.073, -.063) * smoothstep(z, -.041, -.021);
}

/**
 * La barba descuidada original son puntas gruesas idénticas. Conserva material,
 * textura y esqueleto. Reparte mechones finos por área sobre la mandíbula del
 * propio cuerpo, con el mismo presupuesto de vértices y una sola pieza por LOD.
 */
export function fitShortBeard(source, body, restMatrix, eyes) {
  if (!body?.index || !source?.attributes.position) return source;
  if (fitted.has(source)) return fitted.get(source);
  const { position, normal, skinIndex, skinWeight } = body.attributes;
  if (!position || !normal || !skinIndex || !skinWeight) return source;
  const density = new Float32Array(position.count);
  const root = new THREE.Vector3();
  for (let i = 0; i < density.length; i++) {
    root.fromBufferAttribute(position, i).applyMatrix4(restMatrix);
    density[i] = growth(root.x - eyes.x, root.y - eyes.y, root.z - eyes.z);
  }
  const triangle = new THREE.Triangle(), patches = [];
  const index = body.index.array;
  let area = 0;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    const weight = (density[a] + density[b] + density[c]) / 3;
    if (weight < .04) continue;
    triangle.setFromAttributeAndIndices(position, a, b, c);
    area += weight * triangle.getArea();
    patches.push({ a, b, c, area });
  }
  if (!area) return source;

  let state = 8191;
  const random = () => ((state = Math.imul(1664525, state) + 1013904223 | 0) >>> 0) / 4294967296;
  const count = Math.floor(source.attributes.position.count / 3);
  const vertices = new Float32Array(9 * count), normals = new Float32Array(vertices.length);
  const uv = new Float32Array(6 * count), joints = new Uint16Array(12 * count), weights = new Float32Array(12 * count);
  const n = new THREE.Vector3(), helper = new THREE.Vector3(), across = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0), tip = new THREE.Vector3();
  // Muestreo estratificado para no dejar huecos en la patilla con pocos triángulos.
  let patch = 0;
  for (let k = 0; k < count; k++) {
    const target = (k + random()) / count * area;
    while (patch + 1 < patches.length && patches[patch].area < target) patch++;
    const { a, b, c } = patches[patch];
    const u = Math.sqrt(random()), v = u * random();
    const sample = (out, attr) => out.fromBufferAttribute(attr, a).multiplyScalar(1 - u)
      .addScaledVector(helper.fromBufferAttribute(attr, b), u - v).addScaledVector(helper.fromBufferAttribute(attr, c), v);
    sample(root, position);
    sample(n, normal).normalize();
    const anchor = 1 - u > Math.max(v, u - v) ? a : u - v > v ? b : c;
    const length = .003 + random() * .0048;
    const halfWidth = .00055 + random() * .00095;
    across.crossVectors(n, down);
    if (across.lengthSq() < .01) across.set(1, 0, 0);
    across.normalize();
    root.addScaledVector(n, -.00042);
    tip.copy(root).addScaledVector(down, length).addScaledVector(n, length * (.18 + random() * .54))
      .addScaledVector(across, (random() - .5) * .0027);
    helper.copy(root).addScaledVector(across, -halfWidth).toArray(vertices, k * 9);
    helper.copy(root).addScaledVector(across, halfWidth).toArray(vertices, k * 9 + 3);
    tip.toArray(vertices, k * 9 + 6);
    uv.set([.065, .27, .49, .27, .28, .96], k * 6);
    for (let j = k * 3; j < k * 3 + 3; j++) {
      n.toArray(normals, j * 3);
      for (let d = 0; d < 4; d++) {
        joints[4 * j + d] = skinIndex.getComponent(anchor, d);
        weights[4 * j + d] = skinWeight.getComponent(anchor, d);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  geometry.setIndex(new THREE.BufferAttribute(Uint16Array.from({ length: count * 3 }, (_, i) => i), 1));
  fitted.set(source, geometry);
  return geometry;
}
