// La distancia manda en la cadencia. Los hombros pueden señalar una esquiva o una mirada
// sin desviar los pies de su ruta. Esta muestra pertenece a la persona, también al cambiar de malla.
import { LOW_STANCES } from '../../character/archetypes.js';
import { criticalSpring, snapSpring, spring } from '../../character/springs.js';

const clamp = x => Math.max(-1, Math.min(1, x));
const ramp = x => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};

// Hasta 12 rad/s al pivotar. Ante una media vuelta, el primer cuadro de la carrera
// sigue siendo un paso de apoyo aunque el juego vaya a 20 Hz.
export function pivot(angle, dt) {
  const step = angle * -Math.expm1(-dt * 14);
  return Math.max(-12 * dt, Math.min(12 * dt, step));
}

export class StreetMotion {
  constructor() {
    this.balance = spring();
    this.clear();
    this._neutral();
  }

  clear(reset = false) {
    this.dx = this.dz = this.distance = this.elapsed = this.angle = 0;
    this.reset = reset;
  }

  _neutral() {
    this.yaw = this.pitch = this.roll = this.jog = this.shorten = this.umbrellaTilt = 0;
    this.side = snapSpring(this.balance);
    this.shuffle = this.across = this.along = this.sideRate = this.cadence = 0;
    this.lead = 0;
    this.ground = this.origin = null;
    this.footprints = null;
    this.groundWeight = this.sin = this.cos = 0;
    this.pose = this.reverse = this.aside = false;
  }

  add(dx, dz, turn, dt) {
    this.dx += dx; this.dz += dz;
    this.distance += Math.sqrt(dx * dx + dz * dz);
    this.angle += turn;
    this.elapsed += dt;
  }

  // Con el pie en el aire se consulta dónde aterrizará. Subirlo antes de llegar al
  // borde evita que la puntera corte el escalón. Al bajar se conserva el apoyo alto
  // hasta haberlo pasado. La altura de salida sigue al peatón al cambiar de malla.
  support(sign, x, z, edgeX, edgeZ, step) {
    const { origin, cos, sin } = this;
    const foot = this.footprints[sign > 0 ? 0 : 1];
    const wx = origin.x + x * cos + z * sin, wz = origin.z - x * sin + z * cos;
    const dx = edgeX * cos + edgeZ * sin, dz = -edgeX * sin + edgeZ * cos;
    // Un zapato plantado mantiene su cota. En un andén toma el borde más alto
    // de la suela, en una rampa reparte el apoyo entre ambos extremos.
    if (foot.hit == null || Math.abs(foot.hit - origin.y) > .2 || Math.abs(foot.x - wx) + Math.abs(foot.z - wz) > .006 ||
        Math.abs(foot.dx - dx) + Math.abs(foot.dz - dz) > .012) {
      const front = this.ground(wx + dx, wz + dz, origin.y);
      const back = this.ground(wx - dx, wz - dz, origin.y);
      // Una grada del atrio mide 18 cm. Un piso distinto o la cubierta del puente no son apoyo.
      const a = Number.isFinite(front) && Math.abs(front - origin.y) <= .2 ? front : origin.y;
      const b = Number.isFinite(back) && Math.abs(back - origin.y) <= .2 ? back : origin.y;
      foot.edge = Math.abs(a - b) > .045 ? Math.sign(a - b) : 0;
      foot.hit = foot.edge ? Math.max(a, b) : (a + b) / 2;
      foot.x = wx; foot.z = wz; foot.dx = dx; foot.dz = dz;
    }
    const hit = foot.hit;
    if (!step || foot.start == null || Math.abs(foot.start - origin.y) > .2) {
      foot.start = hit;
      foot.startEdge = foot.edge;
    }
    const rise = hit - foot.start;
    foot.rise = rise;
    const mix = rise >= 0 ? ramp(step / .45) : ramp((step - .55) / .45);
    const aim = foot.start + rise * mix;
    const limit = 2.1 * this.elapsed;
    foot.height = foot.height == null || Math.abs(aim - foot.height) > .2 ? aim :
      Math.max(foot.height - limit, Math.min(foot.height + limit, aim));
    foot.floor = (foot.height - origin.y) * this.groundWeight;
    return foot;
  }

  update(n, stance, look, startle) {
    const m = n.mind, dt = this.elapsed;
    if (this.reset) this._neutral();
    if (!m?.crossing || !m.aware || !dt || n.action || n._counter || n._standingUp || n._riseLeft > 0 || n._bench ||
        n._witness || n.talk || n.poseParams || n.fijo && !n.fijo.out || LOW_STANCES.has(stance)) {
      this._neutral();
      return;
    }
    const c = m.crossing, a = m.aware;
    const speed = this.distance / dt, fleeing = n.fleeTimer > 0 || !!m.escapeSpeed;
    const hurry = c.hurry || a._exiting, backing = a.backing, pivoting = a.launching || m.escapeSide;
    const loaded = !!n.style?.carry || stance === 'paraguas' || stance === 'cubrirse';
    const slow = n.andar === 'lento';
    // El paso corto del mayor y la carrera con bastón conservan su animación propia.
    // Una mano ocupada reduce el braceo, incluso con la misma velocidad de cruce.
    const brisk = a.watching && !a.watchFar && !a.watchPass && n.target ||
      n._raining && n.person?.paraguas === null && n.person.correr > 1;
    const effort = slow ? 0 : ramp((speed - 1.25) / .52);
    this.jog = effort * (loaded ? .62 : 1) * (fleeing ? .68 : hurry ? .52 : brisk ? .39 : 0);

    let yaw = 0, pitch = 0, roll = 0;
    let lateral = 0, longitudinal = 0;
    this.lead = 0;
    this.reverse = false;
    const evading = m.stepping || m.asideLeft > 0 || this.aside || backing || m.backOff;
    this.aside = m.asideLeft > 0;
    if (evading || this.side || pivoting) {
      const angle = n.root.rotation.y;
      // Desplazamiento real en el eje de los hombros. Contra un muro no se ladea por un
      // paso que solo intentó dar. Al ponerse de frente al peligro sigue mirándolo.
      const cos = Math.cos(angle), sin = Math.sin(angle);
      this.cos = cos;
      this.sin = sin;
      if (evading || pivoting) lateral = (this.dx * cos - this.dz * sin) / dt;
      const forward = this.dx * sin + this.dz * cos;
      longitudinal = forward / dt;
      if (m.asideLeft > 0 && m.asideRate && !this.distance && !this.side) {
        // Cuando acaba de elegir un lado aún no ha movido el cuerpo. Descarga ese pie.
        lateral = (m.asideX * cos - m.asideZ * sin) * m.asideRate;
        longitudinal = (m.asideX * sin + m.asideZ * cos) * m.asideRate;
        if (Math.abs(lateral) > 2 * Math.abs(longitudinal)) this.lead = Math.sign(lateral);
      }
      // El ruido pudo venir de atrás. Mientras gira, el primer paso aún puede ser de frente.
      this.reverse = !!(evading || pivoting) && this.distance > 0 &&
        (backing ? forward <= .2 * this.distance : forward < -.25 * this.distance);
      if (this.reverse) this.jog = 0;
      const side = clamp(lateral / Math.max(.8, speed));
      yaw += side * (backing ? .18 : .38);
      roll -= side * .12;
    }
    pitch += this.jog * .145;
    if (backing) {
      const t = (m.system.time - a.reactionAt) / (a.reactionUntil - a.reactionAt);
      // Primero descarga el pie delantero, luego carga el de atrás para salir de allí.
      const push = ramp((t - .58) / .42);
      pitch += -.1 * Math.sin(t * Math.PI) + .15 * push;
    }
    if (m.carAlert || pivoting || c.approach || c.state || a.threatKind === 'choque' && m.system.time - a.threatAt < 1.25) {
      yaw += clamp(look || 0) * .22;
      pitch += (m.carAlert ?? 0) * .1;
    }
    // Con las manos ocupadas el susto llega al pecho sin levantar la carga ni el paraguas.
    const recoil = startle > 0 ? Math.sin(Math.PI * startle) : 0;
    if (loaded) { yaw *= .44; roll *= .36; pitch *= .55; }
    pitch += recoil * (loaded ? .095 : .042);
    if (slow) { yaw *= .55; pitch *= .5; roll *= .5; }
    const k = -Math.expm1(-dt * 13);
    // El paso lateral necesita un apoyo más corto que el avance. Una carrera que está
    // girando conserva su zancada propia. El bastón también conserva su apoyo.
    const transverse = Math.abs(lateral);
    const strength = slow && loaded || pivoting ? 0 : ramp((transverse - .05) / .38) * ramp((2.35 - speed) / .4);
    if (strength || this.side) {
      const first = this.side === 0;
      this.side = Math.max(0, Math.min(1, criticalSpring(this.balance, strength, strength > this.side ? 32 : 21, dt)));
      if (strength > 0 || Math.abs(longitudinal) > .2 && !pivoting) {
        const weight = first ? 1 : -Math.expm1(-dt * 29);
        this.across += (lateral - this.across) * weight;
        this.along += (longitudinal - this.along) * weight;
        // El último avance de una baldosa puede medir pocos milímetros. Calcula
        // la dirección con la velocidad filtrada para no abrir entonces ambos pies.
        const ratio = Math.abs(this.across) / Math.max(.1, Math.sqrt(this.across ** 2 + this.along ** 2));
        this.shuffle += (ramp((ratio - .32) / .62) - this.shuffle) * weight;
      }
      if (this.side < .002) this.side = this.across = this.along = this.shuffle = this.cadence = snapSpring(this.balance);
      // Cuando los hombros siguen de frente, se recoge el segundo pie antes.
      // En una diagonal la zancada hacia delante sigue marcando el compás.
      const reach = .67 - .135 * this.shuffle;
      this.sideRate = Math.min(1.95 + .49 * this.shuffle, Math.max(.98 * this.shuffle, Math.abs(this.across) / reach));
      // Solo al dibujar una esquiva cercana se consulta el terreno. El modelo
      // liviano conserva el mismo apoyo al cambiar de detalle, luego se retira poco a poco.
      this.groundWeight = this.side * ramp((16 - (n._playerDist ?? 0)) / 4);
      this.ground = this.groundWeight > .02 && n.position ? n.groundHeight : null;
      this.origin = this.ground ? n.position : null;
      if (this.ground) this.footprints ??= [{}, {}];
      else this.footprints = null;
    }
    // Al trotar acorta el paso y mueve más rápido los pies. Al correr a fondo recupera el alcance.
    const shorten = Math.min(.3, this.jog * (.58 - .39 * ramp((speed - 1.7) / 1.8)));
    this.shorten += (shorten - this.shorten) * k;
    this.yaw += (clamp(yaw / .42) * .42 - this.yaw) * k;
    this.roll += (roll - this.roll) * k;
    this.pitch += (pitch - this.pitch) * k;
    if (stance === 'paraguas' && !fleeing && !pivoting && !backing && (n._playerDist ?? 0) < 16) {
      // La esquiva ya eligió a quién se le abre paso. No buscamos vecinos ni
      // consultamos el mobiliario otra vez para inclinar el paraguas.
      const other = m.headOnWith || m.sideLockAgent;
      let tilt = 0;
      if (other?.umbrellaOpen && other.mind && !other._disposed && Math.abs(other.position.y - n.position.y) < 1.2 &&
        m._segX * other.mind._segX + m._segZ * other.mind._segZ < -.5) {
        const dx = other.position.x - n.position.x, dz = other.position.z - n.position.z;
        const ahead = dx * m._segX + dz * m._segZ;
        const side = dx * m._segZ - dz * m._segX;
        const close = ramp((2.85 - Math.abs(ahead - .3)) / 1.38);
        // Al pasar por el lado contrario, limitar el giro hacia la cara.
        const apart = Math.min(1, Math.max(0, (1.56 - Math.abs(side)) / .77));
        tilt = close * (side < 0 ? -Math.min(.77, apart) : apart) * ramp((16 - (n._playerDist ?? 0)) / 4);
      }
      // Al quedar espalda con espalda la esquiva ya libera al otro. La mano
      // vuelve un poco más despacio para no barrer la copa que queda atrás.
      if (tilt || this.umbrellaTilt) {
        this.umbrellaTilt += (tilt - this.umbrellaTilt) * (tilt ? k : -Math.expm1(-dt * 5.5));
        if (Math.abs(this.umbrellaTilt) < .002) this.umbrellaTilt = 0;
      }
    } else if (this.umbrellaTilt) this.umbrellaTilt = 0;
    this.pose = !!this.umbrellaTilt || Math.abs(this.yaw) + Math.abs(this.roll) + Math.abs(this.pitch) + this.shorten + this.side > .002;
  }
}
