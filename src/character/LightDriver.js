import { Color, DynamicDrawUsage, Vector3 } from 'three';
import { driverBatch } from '../world/bogota/VehicleBody.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { DEFAULT_LOOK, PALETTES } from './look.js';
import { addDriverHead } from './LightDriverHead.js';
import { DriverGaze, lightScale, seatPosition } from './DriverPose.js';

const appearance = ['arribaColor', 'arriba', 'piel', 'peloColor', 'pelo', 'cabeza', 'cabezaColor', 'cejas', 'ojos', 'barba'];
const expression = ['yaw', 'pitch', 'eyeYaw', 'eyePitch', 'blink', 'brow'];

// Las secciones de cada dedo siguen el arco de las falanges. El radio se reduce en
// las puntas. Se construyen una vez al vestirse, sin huesos ni objetos por dedo.
function sweep(batch, color, rings, sides = 6, thumb = 0) {
  const dir = new Vector3(), y = new Vector3(), z = new Vector3();
  const nail = thumb ? [] : null;
  for (let i = 0; i < rings.length; i++) {
    const [x0, y0, z0, r, depth, light] = rings[i];
    const a = rings[Math.max(0, i - 1)], b = rings[Math.min(rings.length - 1, i + 1)];
    dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    y.set(-dir.y, dir.x, 0).normalize();
    z.crossVectors(dir, y);
    const base = batch.count;
    for (let j = 0; j < sides; j++) {
      // Un vértice hacia dentro bajo el nudillo mantiene los dedos en el aro.
      const angle = (j * 2 + sides % 2) * Math.PI / sides, c = Math.cos(angle), s = Math.sin(angle);
      const u = r * c, v = depth * s;
      batch.v(x0 + y.x * u + z.x * v, y0 + y.y * u + z.y * v, z0 + y.z * u + z.z * v,
        y.x * c + z.x * s, y.y * c + z.y * s, y.z * c + z.z * s, undefined, undefined,
        color.r * light, color.g * light, color.b * light);
      if (i) {
        const p = base + j, q = base + (j + 1) % sides;
        batch.quad(p - sides, q - sides, q, p);
      }
    }
    // Uña corta apoyada sobre las últimas secciones del pulgar.
    if (thumb && i >= 4 && i <= 6) {
      for (let j = -1; j <= 1; j++) {
        const angle = Math.PI - .31 * thumb + j * (i === 5 ? .59 : .43);
        const c = Math.cos(angle), s = Math.sin(angle);
        const nx = y.x * c + z.x * s, ny = y.y * c + z.y * s, nz = y.z * c + z.z * s;
        nail.push([x0 + nx * (r + .0007), y0 + ny * (r + .0007), z0 + nz * (r + .0007), nx, ny, nz]);
      }
    }
  }
  if (nail) {
    const start = batch.count;
    const tint = color.clone().lerp(new Color('#efc5b1'), .38);
    for (const vertex of nail) batch.v(...vertex, undefined, undefined, tint.r, tint.g, tint.b);
    for (const i of [start, start + 1, start + 3, start + 4]) batch.quad(i, i + 1, i + 4, i + 3);
  }
}

function sleeve(batch, color, rings) {
  sweep(batch, color, rings.map(([t, r, light]) => [t, 0, 0, r, r, light]), 6);
}

// Marco de la mano: X hacia el tablero, Y hacia fuera del aro, Z a lo largo del aro.
function hand(batch, skin, side) {
  sweep(batch, skin, [
    [-.091, .031, -.014 * side, .021, .027, .72],
    [-.068, .032, -.010 * side, .024, .033, .87],
    [-.039, .033, -.003 * side, .020, .041, .9],
    [-.012, .030, 0, .017, .044, .96],
    [ .005, .025, 0, .011, .038, .88],
  ], 8);
  // Índice, corazón, anular y meñique, con el pliegue interior a la sombra.
  for (let i = 0; i < 4; i++) {
    const t = side * (.029 - i * .019), width = [.0103, .0108, .0102, .0088][i];
    const length = [1, 1.08, 1, .83][i];
    const curve = [-.42, .39, 1.27, 2.1, 3.02, 3.55].map((angle, j) => {
      // El nacimiento queda dentro de la palma para que no asome un borde abierto en los giros.
      if (!j) return [-.017, .029, t, .006, .007, .91];
      const r = width * (j === 5 ? .10 : j === 4 ? .87 : 1);
      return [.025 * length * Math.sin(angle), .024 * Math.cos(angle) - .001, t, r, r, [.88, 1, .94, .76, .63, .68][j]];
    });
    sweep(batch, skin, curve, 5);
  }
  // El pulgar cruza la palma por el lado del conductor y apoya la yema por dentro.
  sweep(batch, skin, [
    [-.071, .033, -.004 * side, .006, .008, .87],
    [-.054, .026, .011 * side, .015, .017, .91],
    [-.041, .010, .024 * side, .016, .016, .93],
    [-.032, -.006, .030 * side, .013, .014, .82],
    [-.028, -.014, .035 * side, .0125, .0125, .94],
    [-.024, -.021, .039 * side, .012, .012, 1],
    [-.019, -.027, .042 * side, .011, .011, .97],
    [-.014, -.030, .045 * side, .007, .007, .92],
    [-.012, -.032, .046 * side, .001, .001, .83],
  ], 8, side);
}

/** Una malla y el material de molduras que ya tenía el conductor sencillo. Solo
 * el jugador necesita su propio búfer, y únicamente mientras conduce en modo ligero. */
export class LightDriver {
  constructor(mesh, model) {
    const { wheel, driver } = model;
    this.seat = seatPosition(model, new Vector3(), true);
    this.scale = lightScale(model);
    this.seat.sub(new Vector3(driver.x, driver.h, driver.z));
    this.mesh = mesh;
    this.original = mesh.geometry;
    this.wheel = wheel;
    this.center = new Vector3(wheel.x - driver.x, wheel.y - driver.h, wheel.z - driver.z);
    this.normal = new Vector3(Math.cos(wheel.tilt), Math.sin(wheel.tilt), 0);
    this.radial = new Vector3();
    this.tangent = new Vector3();
    this.grip = new Vector3();
    this.wrist = new Vector3();
    this.elbow = new Vector3();
    this.axis = new Vector3();
    this.y = new Vector3();
    this.z = new Vector3();
    this.look = {};
    this.gaze = new DriverGaze();
    // En primera persona la visera no debe tapar el parabrisas. Se omite
    // solo el último tramo del índice de la misma malla para esa cámara.
    const eye = new Vector3(.128, Math.min(-.14, this.center.y + (this.center.x - .128) * 1.40), 0);
    const a = new Vector3(), b = new Vector3();
    this.before = mesh.onBeforeRender;
    this.after = mesh.onAfterRender;
    mesh.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      this.before.call(mesh, renderer, scene, camera, geometry, material, group);
      a.copy(eye).applyMatrix4(mesh.matrixWorld);
      b.setFromMatrixPosition(camera.matrixWorld);
      if (geometry === this.geometry && a.distanceToSquared(b) < .10 ** 2) geometry.setDrawRange(0, this.headIndex);
    };
    mesh.onAfterRender = (renderer, scene, camera, geometry, material, group) => {
      if (geometry === this.geometry) geometry.setDrawRange(0, Infinity);
      this.after.call(mesh, renderer, scene, camera, geometry, material, group);
    };
  }

  build() {
    const shirt = PALETTES.ropa[this.look.arribaColor] ?? PALETTES.ropa[DEFAULT_LOOK.arribaColor];
    const skin = PALETTES.piel[this.look.piel] ?? PALETTES.piel[DEFAULT_LOOK.piel];
    const hair = PALETTES.pelo[this.look.peloColor] ?? PALETTES.pelo[DEFAULT_LOOK.peloColor];
    const short = this.look.arriba === 'camiseta';
    const batch = driverBatch(shirt, skin, hair, null, false, { customHead: true });
    // La cabeza y los hombros siguen a la misma pelvis que al subirse. El
    // cuerpo estándar del tráfico tiene el hombro a (-.05, -.5, ±.19).
    const { seat, scale } = this;
    const shoulderX = seat.x - .032 * scale - .027, shoulderY = seat.y + .36 * scale + .022;
    for (let i = 0; i < batch.P.length; i += 3) {
      batch.P[i] += shoulderX + .05;
      batch.P[i + 1] += shoulderY + .5;
      batch.P[i + 2] += seat.z;
    }
    const cloth = new Color(shirt), flesh = new Color(skin);
    this.start = batch.count;
    this.arms = [1, -1].map(side => {
      const upper = batch.count;
      sleeve(batch, cloth, [[-.08, .046, .72], [.13, .058, .84], [.61, .052, .68], [1.04, .046, .59]]);
      const lower = batch.count;
      sleeve(batch, short ? flesh : cloth, [
        [-.14, .020, .48], [-.08, .040, .59], [.17, .049, .74],
        [.81, .041, .71], [.84, .037, .6], [1, .035, .69], [1.01, .019, .43],
      ]);
      const palm = batch.count;
      hand(batch, flesh, side);
      return { side, shoulder: new Vector3(shoulderX, shoulderY, seat.z - .19 * side), upper, lower, palm, end: batch.count };
    });
    this.end = batch.count;
    this.headIndex = batch.I.length;
    this.face = addDriverHead(batch, seat, scale, this.look, flesh.multiplyScalar(.84).toArray(), new Color(hair).toArray());
    for (const key of expression) this.face[key] = 0;
    this.positions = new Float32Array(batch.P);
    this.normals = new Float32Array(batch.N);
    this.geometry?.dispose();
    this.geometry = this.mesh.geometry = batch.toGeometry('Conductor ligero al volante');
    for (const name of ['position', 'normal']) this.geometry.attributes[name].setUsage(DynamicDrawUsage);
    // Cota conservadora de las manos en los dos topes. No se recalcula en cada curva.
    this.geometry.boundingSphere.center.set(.15, -.48, 0);
    this.geometry.boundingSphere.radius = .8;
    this.geometry.boundingSphere.getBoundingBox(this.geometry.boundingBox);
    this.turn = Infinity;
  }

  update(turn, look, dt = 0, car, speed = 0, impact = null) {
    let changed = false;
    for (const key of appearance) {
      const value = look?.[key] ?? DEFAULT_LOOK[key];
      if (this.look[key] !== value) {
        this.look[key] = value;
        changed = true;
      }
    }
    if (changed) withVisualRandom(() => this.build());
    if (car) this.gaze.update(Math.max(0, Math.min(dt, .1)), car, speed, impact);
    const arms = Math.abs(this.turn - turn) >= .0001;
    let face = false;
    for (const key of expression) if (Math.abs(this.face[key] - this.gaze[key]) > .0005) {
      face = true;
      break;
    }
    if (!arms && !face) return;
    if (arms) this.moveArms(turn);
    if (face) this.moveHead();
    const { position, normal } = this.geometry.attributes;
    for (const attribute of [position, normal]) {
      // Si la malla está fuera de cámara también se conserva la actualización anterior.
      const first = 3 * (arms ? this.start : this.end), last = 3 * (face ? attribute.count : this.end);
      const previous = attribute.updateRanges[0];
      if (!previous) attribute.addUpdateRange(first, last - first);
      else {
        const end = Math.max(previous.start + previous.count, last);
        previous.start = Math.min(previous.start, first);
        previous.count = end - previous.start;
      }
      attribute.needsUpdate = true;
    }
  }

  moveArms(turn) {
    this.turn = turn;
    for (const { side, shoulder, upper, lower, palm, end } of this.arms) {
      const a = side * .28 - turn, s = side * Math.sin(a), c = side * Math.cos(a);
      const { normal, radial, tangent, grip, wrist, elbow, axis, y } = this;
      radial.set(-normal.y * s, normal.x * s, -c);
      tangent.crossVectors(normal, radial);
      grip.copy(this.center).addScaledVector(radial, this.wheel.radius);
      wrist.copy(grip).addScaledVector(normal, -.077).addScaledVector(radial, .031).addScaledVector(tangent, -.012 * side);
      // El codo elige la solución inferior, un poco hacia fuera para librar el torso.
      axis.subVectors(wrist, shoulder);
      const bend = Math.sqrt(Math.max(.002, .235 ** 2 - .25 * axis.lengthSq()));
      axis.normalize();
      y.set(0, -1, -.26 * side);
      y.addScaledVector(axis, -axis.dot(y)).normalize();
      elbow.lerpVectors(shoulder, wrist, .5).addScaledVector(y, bend);
      this.segment(upper, lower, shoulder, elbow);
      this.segment(lower, palm, elbow, wrist);
      this.place(palm, end, grip, normal, radial, tangent, 1);
    }
  }

  moveHead() {
    const { face, gaze, scale, positions: p, normals: n } = this;
    const { position, normal } = this.geometry.attributes;
    for (const key of expression) face[key] = gaze[key];
    const { cx, cy, cz, eyes } = face;
    const c = Math.cos(gaze.yaw), s = Math.sin(gaze.yaw);
    const cp = Math.cos(gaze.pitch), sp = Math.sin(gaze.pitch);
    let eye = eyes[0];
    for (let i = this.end; i < position.count; i++) {
      const k = 3 * i;
      let x = p[k] - cx, y = p[k + 1] - cy, z = p[k + 2] - cz;
      if (i === eyes[1].white) eye = eyes[1];
      if (i >= eye.white && i < eye.end) {
        if (i >= eye.brow) y += .022 * scale * gaze.brow;
        else {
          if (i >= eye.iris) {
            z -= .052 * scale * gaze.eyeYaw;
            y -= .052 * scale * gaze.eyePitch;
          } else {
            // La esclerótica se recoge dentro de la cara y queda una línea
            // oscura al cerrarse el ojo, incluso al verlo de perfil.
            x -= .078 * scale * gaze.blink;
            z *= 1 - .15 * gaze.blink;
          }
          y *= 1 - .92 * gaze.blink;
        }
      }
      // En la cabina el frente es +X. Girar sobre el centro del cráneo
      // mantiene fija la base del cuello, incluso al comprobar el espejo.
      const f = cp * x + sp * y;
      position.setXYZ(i, cx + c * f + s * z, cy + cp * y - sp * x, cz + c * z - s * f);
      const a = cp * n[k] + sp * n[k + 1];
      normal.setXYZ(i, c * a + s * n[k + 2], cp * n[k + 1] - sp * n[k], c * n[k + 2] - s * a);
    }
  }

  segment(start, end, a, b) {
    const { axis, y, z } = this;
    const length = axis.subVectors(b, a).length();
    axis.normalize();
    y.set(-axis.y, axis.x, 0).normalize();
    z.crossVectors(axis, y);
    this.place(start, end, a, axis, y, z, length);
  }

  place(start, end, origin, x, y, z, length) {
    const { position, normal } = this.geometry.attributes;
    const p = this.positions, n = this.normals;
    for (let i = start; i < end; i++) {
      const k = i * 3, u = p[k] * length, v = p[k + 1], w = p[k + 2];
      position.setXYZ(i, origin.x + u * x.x + v * y.x + w * z.x,
        origin.y + u * x.y + v * y.y + w * z.y, origin.z + u * x.z + v * y.z + w * z.z);
      const a = n[k], b = n[k + 1], c = n[k + 2];
      normal.setXYZ(i, a * x.x + b * y.x + c * z.x, a * x.y + b * y.y + c * z.y, a * x.z + b * y.z + c * z.z);
    }
  }

  dispose() {
    this.mesh.onBeforeRender = this.before;
    this.mesh.onAfterRender = this.after;
    this.mesh.geometry = this.original;
    this.geometry?.dispose();
    this.geometry = null;
  }
}
