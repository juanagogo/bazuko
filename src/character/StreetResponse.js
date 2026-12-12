import { MathUtils, Vector3 } from 'three';

const { smoothstep, clamp } = MathUtils;

// El saludo nace en Encounter. El personaje contesta después, con la mirada
// y la mano libres. No se cambian la acción, la dirección del paso ni la cámara.
export class StreetResponse {
  eye = new Vector3();

  update(player, minds) {
    const encounter = minds?.addressingPlayer;
    if (!encounter?.other?.isPlayer || encounter.mind.seenFrame !== minds.frame) return null;
    const elapsed = minds.time - encounter.since;
    const kind = encounter.kind;
    const brief = kind === 'paso' || kind === 'reclamo';
    if (elapsed < .18 || elapsed > (brief ? 1.08 : 2.06) || !encounter.target()) return null;
    const npc = encounter.mind.npc, p = player.position;
    const dx = npc.position.x - p.x, dz = npc.position.z - p.z;
    const distance = Math.hypot(dx, dz);
    if (distance < .38 || distance > 3.6 || Math.abs(p.y - npc.position.y) > .95) return null;
    const angle = Math.atan2(dx, dz) - player.root.rotation.y;
    if (Math.cos(angle) < .1) return null;
    const eye = npc.character?.eyePosition?.(this.eye);
    if (!eye) this.eye.copy(npc.position).y += 1.55;
    this.yaw = clamp(Math.atan2(Math.sin(angle), Math.cos(angle)) * .83, -.94, .94);
    this.pitch = clamp(Math.atan2(p.y + 1.48 - this.eye.y, distance), -.36, .35);
    const familiar = kind === 'reencuentro';
    const phase = (elapsed - (brief ? .29 : familiar ? .49 : .58)) / (brief ? .42 : .51);
    const positive = kind !== 'reclamo';
    this.nod = positive && phase > 0 && phase < 1 ? .235 * Math.sin(phase * Math.PI) ** 2 : 0;
    this.smile = positive && elapsed > .38 && elapsed < 1.65 && (player.stats?.animo ?? 100) > 22;
    const lift = elapsed - (familiar ? .54 : .7);
    this.hand = !brief && kind !== 'ayuda' && !npc._raining && player.speed < .15 &&
      player.load < .84 && Math.abs(this.yaw) < .88 && !player.stats?.isFreezing
      ? smoothstep(lift, 0, .28) * (1 - smoothstep(lift, .45, .86)) : 0;
    this.wrist = Math.sin(lift * 10.7);
    return this;
  }
}
