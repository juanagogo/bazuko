import { smoothstep } from '../character/jumpMotion.js';

// La cámara puede ir bajo el viaducto o sobre su asfalto. En planta el
// brazo recorre una recta. Entre la entrada y la salida de cada triángulo
// tanto la altura de la losa como la de esa recta son funciones lineales.
const CACHE_RADIUS = 8, APPROACH = 2, STEPS = 10;

// Recorta la proyección del brazo por un semiplano a + b·s >= 0.
function clip(span, a, b) {
  if (b > 0) span.start = Math.max(span.start, -a / b);
  else if (b < 0) span.end = Math.min(span.end, -a / b);
  else return a >= 0;
  return span.start <= span.end;
}

function edge(span, a, b, x, z, dx, dz, sign, pad, spread) {
  const u = (b.x - a.x) * sign, v = (b.z - a.z) * sign;
  const width = Math.abs(u) + Math.abs(v);
  return clip(span, u * (z - a.z) - v * (x - a.x) + width * pad, u * dz - v * dx + width * spread);
}

function project(span, triangle, origin, dx, dz, reach, pad, spread) {
  const { p, q, r, thickness } = triangle, { x, z } = origin;
  const ax = q.x - p.x, az = q.z - p.z, bx = r.x - p.x, bz = r.z - p.z;
  const det = ax * bz - az * bx, sign = Math.sign(det);
  if (Math.abs(det) < 1e-9) return false;
  span.start = 0; span.end = reach;
  // Limitar también por la envolvente evita prolongar en exceso los
  // vértices agudos al reservar sitio para el plano cercano.
  if (!clip(span, x - Math.min(p.x, q.x, r.x) + pad, dx + spread) ||
      !clip(span, Math.max(p.x, q.x, r.x) - x + pad, spread - dx) ||
      !clip(span, z - Math.min(p.z, q.z, r.z) + pad, dz + spread) ||
      !clip(span, Math.max(p.z, q.z, r.z) - z + pad, spread - dz) ||
      !edge(span, p, q, x, z, dx, dz, sign, pad, spread) || !edge(span, q, r, x, z, dx, dz, sign, pad, spread) ||
      !edge(span, r, p, x, z, dx, dz, sign, pad, spread)) return false;
  const gx = ((q.y - p.y) * bz - (r.y - p.y) * az) / det;
  const gz = ((r.y - p.y) * ax - (q.y - p.y) * bx) / det;
  span.height = p.y + (x - p.x) * gx + (z - p.z) * gz - origin.y;
  span.grade = gx * dx + gz * dz;
  span.thickness = thickness;
  return true;
}

export class CameraDeck {
  constructor() {
    this.spans = [];
    this.zones = new WeakMap();
  }

  _project(triangles, origin, dx, dz, reach, pad, spread) {
    let count = 0, first = Infinity;
    for (const triangle of triangles) {
      const span = this.spans[count] ??= {};
      if (!project(span, triangle, origin, dx, dz, reach, pad, spread)) continue;
      if (span.start < first) {
        first = span.start;
        this.entry = first;
        this.height = span.height + first * span.grade;
      }
      count++;
    }
    return count;
  }

  limit(district, origin, dx, dz, reach, pitch, pad) {
    this.pitch = pitch;
    if (!district?.getFallDeckTriangles) return reach;
    // Reutilizar incluso una consulta vacía, sin crear un Set por cuadro.
    // La clave débil deja libre el distrito al viajar, también en isométrica.
    const radius = reach + pad + APPROACH;
    let zone = this.zones.get(district);
    const { x, z } = origin;
    if (!zone || Math.abs(x - zone.x) + radius > zone.range || Math.abs(z - zone.z) + radius > zone.range) {
      const range = CACHE_RADIUS + radius;
      zone = { x, z, range, triangles: district.getFallDeckTriangles(x - range, z - range, x + range, z + range) };
      this.zones.set(district, zone);
    }
    const { triangles } = zone;
    if (!triangles?.size && !triangles?.length) return reach;
    let distance = reach, tilt = pitch;
    // Reservar sitio para girar al rozar el canto. Cada abertura más estrecha
    // pesa más. La última vuelve a comprobar el rayo real sin interpolación.
    for (let i = STEPS; i >= 0; i--) {
      let width = i / STEPS;
      let count = this._project(triangles, origin, dx, dz, reach, pad, width * APPROACH / reach);
      const last = !count;
      if (last) {
        if (i === STEPS) break;
        let lo = width, hi = (i + 1) / STEPS;
        for (let j = 0; j < 4; j++) {
          const mid = (lo + hi) / 2;
          if (this._project(triangles, origin, dx, dz, reach, pad, mid * APPROACH / reach)) hi = mid;
          else lo = mid;
        }
        width = hi;
        count = this._project(triangles, origin, dx, dz, reach, pad, hi * APPROACH / reach);
      }
      const length = this._fit(count, reach, i ? pitch : tilt, pad);
      if (!i && !last) return Math.min(distance, length);
      const weight = 1 - smoothstep(0, 1, width);
      distance = Math.min(distance, reach + (length - reach) * weight);
      tilt = Math.min(tilt, pitch + (this.pitch - pitch) * weight);
      if (last) break;
    }
    this.pitch = tilt;
    return distance;
  }

  _fit(count, reach, pitch, pad) {
    this.pitch = pitch;
    const above = this.height <= 0, full = reach;
    let exit = 0, headroom = Infinity;
    // Mantener el lado elegido durante todo el trayecto. Primero variar el
    // ángulo en vez de acercarse a la nuca del jugador o entrar en el carro.
    for (let i = 0; i < count; i++) {
      const span = this.spans[i];
      span.height += above ? pad : -span.thickness - pad;
      const { height, grade, start, end } = span;
      if (end > exit) {
        exit = end;
        headroom = height + grade * end;
      }
      // La pendiente necesaria es grade + height / s, monótona en el tramo.
      const s = (height > 0) === above ? start : end;
      const limit = Math.atan2(height + grade * s, s);
      this.pitch = above ? Math.max(this.pitch, Math.min(.65, limit)) : Math.min(this.pitch, Math.max(0, limit));
    }
    // Al cruzar de lado con muy poco gálibo, dejar la cámara bajo el
    // concreto en lugar de encuadrar su canto justo delante del objetivo.
    if (!above && this.entry === 0 && exit < full && headroom > 0) {
      const cover = smoothstep(.4, .8, exit / full) * smoothstep(0, .85, full - exit) *
        (1 - smoothstep(.25, .6, headroom));
      reach -= (full - exit + 1.1) * cover;
    }
    if (above && -this.height < pad + .55) {
      // Mirar el canto al nivel de los ojos: llegar al borde antes de
      // pasar de la cara superior a la inferior al girar.
      this.pitch *= smoothstep(0, pad, -this.height);
      const stop = this.entry / Math.cos(this.pitch);
      reach = Math.min(reach, stop + (full - stop) * smoothstep(pad, pad + .55, -this.height));
    }
    const slope = Math.tan(this.pitch), horizontal = Math.cos(this.pitch), sign = above ? 1 : -1;
    for (let i = 0; i < count; i++) {
      const { height, grade, start, end } = this.spans[i];
      const relative = slope - grade;
      // Una rampa puede cerrar el hueco aunque la cámara esté horizontal.
      // En ese caso detenerla en el canto o justo antes del cruce de alturas.
      if (sign * (relative * start - height) < -1e-7) reach = Math.min(reach, start / horizontal);
      else if (sign * (relative * end - height) < -1e-7) reach = Math.min(reach, height / relative / horizontal);
      if (!above && grade * height < 0) {
        // Al girar hacia el canto, el punto donde se agota el gálibo puede
        // entrar de golpe a mitad del brazo. Acercarse según la holgura que
        // aún quedaría con la cámara horizontal.
        const clearance = height + grade * (grade > 0 ? start : end);
        const cross = grade < 0 ? height / Math.hypot(grade, height / full) : -height / grade;
        const stop = Math.max(start, cross) / horizontal;
        if (clearance < .45 && stop < reach) reach = Math.min(reach, stop + (full - stop) * smoothstep(0, .45, clearance));
      }
    }
    return reach;
  }
}
