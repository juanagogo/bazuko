import { Matrix4, Vector2, Vector3 } from 'three';
import { bridgeCenter } from './Colpatria.js';
import { VIADUCT, viaductHeight, viaductSurface } from './ColpatriaViaduct.js';

const depth = VIADUCT.pavementDepth + VIADUCT.thickness;
const lowRamps = [[VIADUCT.start, VIADUCT.crestStart], [VIADUCT.end, VIADUCT.crestEnd]].map(([foot, crest]) => {
  const direction = Math.sign(crest - foot), sections = [foot];
  for (let z = direction > 0 ? Math.floor(foot) + 1 : Math.ceil(foot) - 1; direction * (crest - z) > 0; z += direction) sections.push(z);
  sections.push(crest);
  return { foot, crest, direction, sections, heights: sections.map(viaductHeight),
    left: bridgeCenter(foot) - VIADUCT.width / 2, right: bridgeCenter(foot) + VIADUCT.width / 2 };
});

// Las juntas tienen las cotas de la malla. Entre ellas la superficie dibujada es plana.
function stationAtHeight(ramp, height) {
  const { sections, heights } = ramp;
  let lo = 0, hi = sections.length - 1;
  if (height <= heights[lo]) return sections[lo];
  if (height >= heights[hi]) return sections[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (heights[mid] < height) lo = mid; else hi = mid;
  }
  return sections[lo] + (sections[hi] - sections[lo]) * (height - heights[lo]) / (heights[hi] - heights[lo]);
}

const local = new Vector3(), modelPose = new Matrix4(), spanNormal = new Vector3();
const projected = [], sorted = [], hull = [];
const fallbackRoof = { spans: [[0, 4]], points: [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => ({ x, y: 1, z })) };

/** Penetración horizontal de la carrocería bajo una rampa, en metros. La normal señala la salida. */
export function viaductVehicleDepth(car, body, bounds, supportY, normal) {
  const ramp = lowRamps.find(r => bounds.max.z >= Math.min(r.foot, r.crest) && bounds.min.z <= Math.max(r.foot, r.crest));
  if (!ramp || bounds.max.x <= ramp.left || bounds.min.x >= ramp.right) return 0;
  const { center, axes } = body, { direction, left, right } = ramp;
  // El acceso desde el extremo bajo y el descenso ya tienen el tablero como apoyo de las ruedas.
  const sampleZ = Math.max(Math.min(ramp.foot, ramp.crest), Math.min(Math.max(ramp.foot, ramp.crest), center.z));
  const centerHeight = viaductSurface((left + right) / 2, sampleZ);
  if (supportY >= centerHeight - .03) return 0;

  const vehicle = car.vehicle, height = vehicle?.height ?? 1.5;
  const near = direction > 0 ? bounds.min.z : bounds.max.z;
  // Descarte amplio antes de leer el perfil. Incluye el recorrido de la suspensión y el ladeo del modelo.
  if (direction * (near - stationAtHeight(ramp, supportY + height + depth + .35)) > 0) return 0;
  const profile = vehicle?.clearanceProfile ?? fallbackRoof;
  modelPose.identity();
  if (profile !== fallbackRoof && vehicle?.group) {
    vehicle.group.updateMatrix();
    modelPose.copy(vehicle.group.matrix);
    if (vehicle.bodyVisual) {
      vehicle.bodyVisual.updateMatrix();
      modelPose.multiply(vehicle.bodyVisual.matrix);
    }
  }
  const atEdge = bounds.min.x <= left || bounds.max.x >= right;
  let minMargin = Infinity;
  for (let i = 0; i < profile.points.length; i++) {
    local.copy(profile.points[i]);
    if (profile === fallbackRoof) local.set(local.x * car.length / 2, height, local.z * car.width / 2);
    local.applyMatrix4(modelPose);
    const z = center.z + local.x * axes[0].z + local.z * axes[2].z;
    // A esta altura, lo que queda hacia el pie de la rampa ya no cabe bajo el concreto.
    // El balanceo visual continúa después del subpaso del choque. Reservar un centímetro vertical.
    const margin = direction * (z - stationAtHeight(ramp, supportY + local.y + depth + .01));
    minMargin = Math.min(minMargin, margin);
    if (atEdge) {
      const x = center.x + local.x * axes[0].x + local.z * axes[2].x;
      (projected[i] ??= new Vector2()).set(x, margin);
    }
  }
  if (minMargin >= -1e-7) return 0;
  if (!atEdge) { normal?.set(0, 0, direction); return -minMargin; }
  let deepest = 0;
  for (const [start, end] of profile.spans) {
    const overlap = spanDepth(start, end, ramp, normal && spanNormal);
    if (overlap > deepest) { deepest = overlap; normal?.copy(spanNormal); }
  }
  return deepest;
}

// En (X, margen) el concreto ocupa la franja entre los bordes por debajo de cero. Solo se unen
// secciones consecutivas de la chapa: el hueco sobre el capó sigue libre cuando entra de costado.
function spanDepth(start, end, { left, right, direction }, normal) {
  let minMargin = Infinity, minX = Infinity, maxX = -Infinity;
  sorted.length = 0;
  for (let i = start; i < end; i++) {
    const p = projected[i];
    sorted.push(p);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minMargin = Math.min(minMargin, p.y);
  }
  if (minMargin >= -1e-7 || maxX <= left || minX >= right) return 0;
  let penetration = -minMargin;
  normal?.set(0, 0, direction);
  if (maxX - left < penetration) { penetration = maxX - left; normal?.set(-1, 0, 0); }
  if (right - minX < penetration) { penetration = right - minX; normal?.set(1, 0, 0); }

  // Los ejes oblicuos separan el parabrisas que está por fuera de la esquina del concreto.
  sorted.sort((a, b) => a.x - b.x || a.y - b.y);
  hull.length = 0;
  for (const p of sorted) {
    while (hull.length >= 2) {
      const a = hull[hull.length - 2], b = hull[hull.length - 1];
      if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
      hull.pop();
    }
    hull.push(p);
  }
  for (let i = 1; i < hull.length; i++) {
    const a = hull[i - 1], b = hull[i], nx = a.y - b.y, nz = b.x - a.x;
    if (nz <= 1e-7) continue;
    const length = Math.hypot(nx, nz);
    const overlap = (nx * ((nx > 0 ? right : left) - a.x) - nz * a.y) / length;
    if (overlap <= 1e-7) return 0;
    if (overlap < penetration) { penetration = overlap; normal?.set(nx / length, 0, direction * nz / length); }
  }
  return penetration;
}
