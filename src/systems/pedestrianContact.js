// Barrido horizontal de un peatón de 1,6 m de altura. En planta su radio dibuja
// caras paralelas a las del obstáculo y un cuarto de círculo en cada esquina.
const HEIGHT = 1.6;
const EPS = 1e-8;
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));

function setContact(out, time, nx, nz, depth = 0) {
  out.time = time;
  out.nx = nx;
  out.nz = nz;
  out.depth = depth;
  return true;
}

// Círculo contra una caja vertical, en los ejes X/Z de la caja. La normal apunta hacia el círculo.
export function circleBoxContact(x, z, dx, dz, hx, hz, radius, out) {
  const gapX = x - clamp(x, -hx, hx), gapZ = z - clamp(z, -hz, hz);
  const gap = Math.hypot(gapX, gapZ);
  if (gap <= radius + EPS) {
    if (gap > EPS) return setContact(out, 0, gapX / gap, gapZ / gap, Math.max(0, radius - gap));
    const faceX = hx - Math.abs(x), faceZ = hz - Math.abs(z);
    if (faceX < faceZ) return setContact(out, 0, Math.sign(x || dx || 1), 0, radius + faceX);
    return setContact(out, 0, 0, Math.sign(z || dz || 1), radius + faceZ);
  }

  // Entrada en la envolvente ancha. Si cae junto a una cara, coincide con el contacto real.
  const ex = hx + radius, ez = hz + radius;
  if ((dx === 0 && Math.abs(x) > ex) || (dz === 0 && Math.abs(z) > ez)) return false;
  const tx = dx === 0 ? -Infinity : (-Math.sign(dx) * ex - x) / dx;
  const tz = dz === 0 ? -Infinity : (-Math.sign(dz) * ez - z) / dz;
  const near = Math.max(0, tx, tz);
  if (near > 1) return false;
  const px = x + dx * near, pz = z + dz * near;
  if (Math.abs(px) > ex + EPS || Math.abs(pz) > ez + EPS) return false;
  if (Math.abs(pz) <= hz && tx >= 0) return setContact(out, near, -Math.sign(dx), 0);
  if (Math.abs(px) <= hx && tz >= 0) return setContact(out, near, 0, -Math.sign(dz));

  // La esquina de la envolvente está vacía. Solo cuenta alcanzar el arco de radio real.
  const cx = x - Math.sign(px) * hx, cz = z - Math.sign(pz) * hz;
  const a = dx * dx + dz * dz, b = cx * dx + cz * dz;
  const discriminant = b * b - a * (cx * cx + cz * cz - radius * radius);
  if (a === 0 || b >= 0 || discriminant <= 0) return false;
  const time = (-b - Math.sqrt(discriminant)) / a;
  if (time < -EPS || time > 1) return false;
  const nx = cx + dx * time, nz = cz + dz * time, length = Math.hypot(nx, nz);
  return setContact(out, Math.max(0, time), nx / length, nz / length);
}

// Para los buses y las barandas en rampa también importa su eje vertical inclinado.
// Un barrido por sus tres pares de caras conserva el gálibo al pasar por debajo.
function tiltedBox(pos, dx, dz, radius, obb, out) {
  const x = pos.x - obb.center.x, y = pos.y + HEIGHT / 2 - obb.center.y, z = pos.z - obb.center.z;
  let near = -Infinity, far = Infinity, nearX = 0, nearZ = 0;
  let depth = Infinity, outX = 0, outZ = 0;
  for (let i = 0; i < 3; i++) {
    const axis = obb.axes[i], horizontal = Math.hypot(axis.x, axis.z);
    const half = obb.halfSize.getComponent(i) + radius * horizontal + HEIGHT / 2 * Math.abs(axis.y);
    const local = x * axis.x + y * axis.y + z * axis.z;
    const delta = dx * axis.x + dz * axis.z;
    const gap = half - Math.abs(local);
    if (horizontal > EPS && gap / horizontal < depth) {
      depth = gap / horizontal;
      const sign = Math.sign(local || delta || 1);
      outX = sign * axis.x / horizontal;
      outZ = sign * axis.z / horizontal;
    }
    if (Math.abs(delta) < EPS) {
      if (gap < -EPS) return false;
      continue;
    }
    const side = -Math.sign(delta), a = (side * half - local) / delta, b = (-side * half - local) / delta;
    if (a > near) {
      near = a; nearX = side * axis.x / horizontal; nearZ = side * axis.z / horizontal;
    }
    far = Math.min(far, b);
    if (near > far) return false;
  }
  if (depth >= -EPS) return setContact(out, 0, outX, outZ, Math.max(0, depth));
  if (near < 0 || near > 1 || far <= 0) return false;
  return setContact(out, near, nearX, nearZ);
}

/** Primer contacto del desplazamiento. depth solo es positivo cuando ya comienza solapado. */
export function pedestrianContact(pos, dx, dz, radius, entry, out) {
  const { box, obb } = entry;
  if ((entry.layered || entry.vehicle || entry.contactRadius) && (pos.y > box.max.y || pos.y + HEIGHT < box.min.y)) return false;
  if (Math.min(pos.x, pos.x + dx) > box.max.x + radius || Math.max(pos.x, pos.x + dx) < box.min.x - radius ||
      Math.min(pos.z, pos.z + dz) > box.max.z + radius || Math.max(pos.z, pos.z + dz) < box.min.z - radius) return false;
  if (entry.contactRadius) {
    const x = pos.x - (box.min.x + box.max.x) / 2, z = pos.z - (box.min.z + box.max.z) / 2;
    return circleBoxContact(x, z, dx, dz, 0, 0, radius + entry.contactRadius, out);
  }
  if (!obb) {
    const hx = (box.max.x - box.min.x) / 2, hz = (box.max.z - box.min.z) / 2;
    return circleBoxContact(pos.x - box.min.x - hx, pos.z - box.min.z - hz, dx, dz, hx, hz, radius, out);
  }
  if (Math.abs(obb.axes[1].y - 1) > EPS) return tiltedBox(pos, dx, dz, radius, obb, out);
  const ax = obb.axes[0], az = obb.axes[2];
  const x = pos.x - obb.center.x, z = pos.z - obb.center.z;
  if (!circleBoxContact(x * ax.x + z * ax.z, x * az.x + z * az.z, dx * ax.x + dz * ax.z,
      dx * az.x + dz * az.z, obb.halfSize.x, obb.halfSize.z, radius, out)) return false;
  const nx = out.nx, nz = out.nz;
  out.nx = ax.x * nx + az.x * nz;
  out.nz = ax.z * nx + az.z * nz;
  return true;
}
