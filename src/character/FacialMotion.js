import { DynamicDrawUsage, MathUtils } from 'three';

const { clamp, smoothstep, lerp } = MathUtils;
const falloff = (v, inner, outer) => 1 - smoothstep(v, inner, outer);
const shapes = new WeakMap();
const markers = new WeakMap();

// Los seis cuerpos completos conservan los números de vértice originales (_VID),
// incluso cuando el glTF duplica un vértice en la costura de las UV. Estos son
// los bordes de ambos párpados desde el lagrimal. El otro ojo es simétrico.
const TOP = [6886, 6844, 6841, 6838, 6785, 6784, 6790, 6793, 6796, 6799, 6805];
const BOTTOM = [6886, 6837, 6834, 6831, 6828, 6825, 6820, 6817, 6814, 11693, 6805];
const MOUTH = 523, CORNER = 7191;

function heightAt(rim, x) {
  for (let i = 1; i < rim.length; i++) {
    const a = rim[i - 1], b = rim[i];
    if (x < b.x) return lerp(a.y, b.y, clamp((x - a.x) / (b.x - a.x), 0, 1));
  }
  return rim.at(-1).y;
}

function landmarks({ _vid, position }) {
  if (!_vid) return null;
  if (markers.has(_vid)) return markers.get(_vid);
  const points = new Map([...TOP, ...BOTTOM, MOUTH, CORNER].map(id => [id, null]));
  for (let i = 0; i < _vid.count; i++) {
    const id = _vid.getX(i);
    if (points.get(id) === null) points.set(id, { x: position.getX(i), y: position.getY(i), z: position.getZ(i) });
  }
  if ([...points.values()].includes(null)) return null;
  const rim = ids => ids.map(id => points.get(id));
  const face = { top: rim(TOP), bottom: rim(BOTTOM), mouth: points.get(MOUTH), width: points.get(CORNER).x };
  markers.set(_vid, face);
  return face;
}

// Desplazamientos en metros en el espacio de reposo, antes del skinning.
// Se calcula una vez por malla de origen. No se crean materiales ni pasadas.
function faceShape(source, face, kind) {
  if (shapes.has(source)) return shapes.get(source);
  const { top, bottom, mouth, width } = face;
  const pos = source.attributes.position;
  const lids = [], brows = [], jaw = [];
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i)), y = pos.getY(i), z = pos.getZ(i);
    if (kind === 'beard' || (y < mouth.y + .016 && y > mouth.y - .05 && z > mouth.z - .06)) {
      // El maxilar abre más en la punta que en la comisura. Detrás del labio
      // hay otra hilera del propio modelo, que acompaña al labio hacia dentro.
      const dy = y - mouth.y;
      const hinge = falloff(x, width * .32, width * 2.1) * smoothstep(z - mouth.z, -.06, -.009);
      const chin = falloff(-dy, .027, .049);
      // El pliegue del labio no es plano. La normal apunta hacia arriba en
      // el labio de abajo y hacia abajo en el de arriba, incluso al lado de
      // la comisura. Evita que el centro y los extremos se muevan a destiempo.
      const rim = source.attributes.normal.getY(i) * falloff(Math.abs(dy), .0007, .003);
      const lower = falloff(dy - .0017 * rim, -.001, .0013);
      const upper = .18 * falloff(dy, .002, .013) * falloff(x, width * .28, width);
      const weight = hinge * chin * lerp(upper, -1, lower);
      // Las comisuras acompañan el saludo hacia fuera y arriba. El arco de la sonrisa
      // también mueve el extremo de la barba, sin abrir la boca ni arrastrar el mentón.
      const cheek = smoothstep(x, .002, width) * falloff(x, width, width * 1.9)
        * falloff(Math.abs(dy), .002, .016) * smoothstep(z - mouth.z, -.04, -.014);
      if (Math.abs(weight) > .001 || cheek > .001) {
        jaw.push({ i, x: pos.getX(i), y, z, dy: .0058 * weight, dz: .0012 * weight, cheek });
      }
      continue;
    }
    if (z < top[4].z - .017 || x < .009 || x > .064 || Math.abs(y - top[4].y) > .023) continue;
    if (kind !== 'brow' && x >= top[0].x && x <= top.at(-1).x) {
      const hi = heightAt(top, x), lo = heightAt(bottom, x);
      const opening = Math.max(0, hi - lo);
      const upper = y > (hi + lo) / 2;
      const edge = upper ? hi : lo;
      // Tres cuartos del recorrido corresponden al párpado superior. Las
      // pestañas lo acompañan, bajando las puntas al girar sobre la córnea.
      const lash = kind === 'lash';
      const w = lash ? 1 : falloff(Math.abs(y - edge), .001, .0055) * smoothstep(z - top[4].z, -.014, -.005);
      const flap = lash && upper ? clamp(y - hi, 0, .003) * 1.5 : 0;
      if (w * opening > 1e-6) {
        lids.push({ i, y, z, dy: (upper ? -.8 : .29) * opening * w - flap,
          dz: (upper ? -.0007 : .00045) * w * smoothstep(opening, 0, .006) });
        continue;
      }
    }
    if (kind === 'lash') continue;
    const brow = kind === 'brow' ? 1 : falloff(Math.abs(y - top[4].y - .009), .002, .008);
    const rise = brow * falloff(x, .022, .06) * smoothstep(x, .009, .016);
    if (rise > .001) brows.push({ i, y, z, dy: rise * .0029, dz: 0 });
  }
  // La cara ocupa unos pocos tramos del cuerpo. Si la malla se oculta durante varios
  // cuadros, enviar los tres gestos juntos al volver evita perder un cambio de párpado.
  const ranges = [];
  if (kind === 'skin') {
    const indices = [...lids, ...brows, ...jaw].map(v => v.i).sort((a, b) => a - b);
    for (const i of indices) {
      const last = ranges.at(-1), start = 3 * i;
      if (last && start - last.start - last.count < 3 * 820) last.count = start - last.start + 3;
      else ranges.push({ start, count: 3 });
    }
  }
  const shape = { lids, brows, jaw, ranges };
  shapes.set(source, shape);
  return shape;
}

function displace(pos, points, weight) {
  for (const v of points) {
    pos.setY(v.i, v.y + weight * v.dy);
    pos.setZ(v.i, v.z + weight * v.dz);
  }
}

export function blinkWeight(seconds) {
  if (seconds < 0 || seconds > .19) return 0;
  return smoothstep(seconds, 0, .064) * falloff(seconds, .084, .19);
}

/** Gestos del rostro sobre el modelo completo. No altera el azar ni el reloj del mundo. */
export class FacialMotion {
  constructor(seed = 0, iris) {
    this.iris = iris;
    this.time = 0;
    this.phase = seed;
    this.nextBlink = 1.4 + (seed % 1) * 2.7;
    this.lids = this.brows = this.jaw = this.smile = this.speech = this.rest = 0;
    this.parts = [];
  }

  static create(root, body, source, owned, seed, iris) {
    const face = source && landmarks(source.attributes);
    if (!face || !body || source === body.geometry) return null;
    const motion = new FacialMotion(seed, iris);
    // El cuerpo ya tiene su copia para ocultar la piel cubierta. Las pestañas,
    // cejas y barba suelen compartir malla con otros peatones y necesitan la suya.
    motion._part(body.geometry, faceShape(source, face, 'skin'));
    root.traverse(mesh => {
      if (!mesh.isSkinnedMesh || mesh === body) return;
      const kind = /eyelash/i.test(mesh.name) ? 'lash' : /eyebrow/i.test(mesh.name) ? 'brow'
        : /scruffy_beard/i.test(mesh.name) ? 'beard' : null;
      if (!kind) return;
      const shape = faceShape(mesh.geometry, face, kind);
      mesh.geometry = mesh.geometry.clone();
      owned.push(mesh.geometry);
      motion._part(mesh.geometry, shape);
    });
    return motion;
  }

  _part(geometry, shape) {
    this.parts.push({ pos: geometry.attributes.position.setUsage(DynamicDrawUsage), ...shape });
  }

  pose(lids, brows, jaw, smile = 0) {
    if (this.lids === lids && this.brows === brows && this.jaw === jaw && this.smile === smile) return;
    for (const part of this.parts) {
      const { pos } = part;
      let changed = false;
      if (part.lids.length && this.lids !== lids) { displace(pos, part.lids, lids); changed = true; }
      if (part.brows.length && this.brows !== brows) { displace(pos, part.brows, brows); changed = true; }
      if (part.jaw.length && (this.jaw !== jaw || this.smile !== smile)) {
        for (const v of part.jaw) {
          const lift = smile * v.cheek;
          pos.setXYZ(v.i, v.x + Math.sign(v.x) * .0022 * lift,
            v.y + v.dy * jaw + .0033 * lift, v.z + v.dz * jaw - .0014 * lift);
        }
        changed = true;
      }
      if (changed) {
        if (part.ranges.length) {
          pos.clearUpdateRanges();
          for (const range of part.ranges) pos.updateRanges.push(range);
        }
        pos.needsUpdate = true;
      }
    }
    this.lids = lids;
    this.brows = brows;
    this.jaw = jaw;
    this.smile = smile;
  }

  update(dt, gaze, glance = 0, sleeping = false, startle = 0, hurt = false, talking = false, running = false, greeting = false) {
    this.time += dt;
    const t = this.time;
    if (t > this.nextBlink + .19) this.nextBlink += 2.1 + 2.7 * (.5 + .5 * Math.sin(13 * this.nextBlink + this.phase));
    // El cierre reflejo ya humedeció los ojos. Espaciar el próximo parpadeo
    // espontáneo si se iba a superponer con la recuperación de la mirada.
    if (gaze?.blink > .3 && this.nextBlink < t + .9) this.nextBlink = t + 2.1 + this.phase % 1;
    const following = gaze?.active;
    // La vista toma la delantera al giro de cabeza, se estabiliza y, en reposo,
    // alterna fijaciones pequeñas. Los dos ojos usan el mismo desplazamiento.
    const fixation = Math.floor((t + this.phase) * 1.18);
    const focus = following || running || sleeping || Math.abs(glance) > .01;
    const h = following ? gaze.eyeYaw : glance * .18;
    const v = following ? gaze.eyePitch : 0;
    const u = clamp(-.22 * h + (focus ? 0 : .012 * Math.sin(fixation * 4.35)), -.061, .061);
    const w = clamp(-.22 * v + (focus ? 0 : .006 * Math.sin(fixation * 2.3)), -.038, .036);
    const iris = this.iris?.value;
    if (iris) {
      iris.x = lerp(iris.x, u, -Math.expm1(-37 * dt));
      iris.y = lerp(iris.y, w, -Math.expm1(-37 * dt));
    }
    this.rest = lerp(this.rest, sleeping ? 1 : 0, -Math.expm1(-17 * dt));
    if (this.rest < .002) this.rest = 0;
    if (this.rest > .998) this.rest = 1;
    const close = Math.max(this.rest, blinkWeight(t - this.nextBlink), hurt ? .9 : 0, gaze?.blink ?? 0);
    const speaking = talking && !sleeping && !hurt;
    this.speech = speaking ? this.speech + dt : 0;
    // Ritmo de sílabas con pausas breves. Al callar se cierra la boca con
    // amortiguación, sin congelarla en la última vocal.
    const phrase = this.speech;
    const syllable = .5 + .5 * Math.sin(phrase * 26 + .85 * Math.sin(phrase * 12));
    const vowel = syllable * falloff(Math.sin(phrase * 6.8 + this.phase), .61, .98);
    const opening = speaking ? .09 + .91 * vowel : running && !sleeping ? .28 : 0;
    const jaw = lerp(this.jaw, opening, -Math.expm1(-32 * dt));
    const brow = lerp(this.brows, hurt ? -.66 : sleeping ? 0
      : gaze?.brow ?? Math.max(startle, speaking ? .16 + .18 * Math.sin(phrase * 8) : 0), -Math.expm1(-18 * dt));
    const friendly = greeting && !hurt && !sleeping && !startle;
    const smile = lerp(this.smile, friendly ? 1 : 0, -Math.expm1(-(friendly ? 12 : hurt || startle ? 42 : 9) * dt));
    this.pose(close, Math.abs(brow) < .001 ? 0 : brow, Math.abs(jaw - opening) < .001 ? opening : jaw,
      smile < .001 ? 0 : smile > .999 ? 1 : smile);
  }
}
