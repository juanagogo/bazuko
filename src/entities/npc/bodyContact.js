import { LOW_STANCES } from '../../character/archetypes.js';
import { AVOID } from './steering.js';
import { PLAYER_RADIUS } from '../../utils/constants.js';

export const STANDING_HEIGHT = 1.6;

/** Altura del cuerpo sobre sus pies para las consultas de contacto de la calle. */
export function pedestrianHeight(npc) {
  if (npc?.stance === 'dormido' || npc?.isDead || npc?.koState) return .4;
  return LOW_STANCES.has(npc?.stance) ? 1.05 : STANDING_HEIGHT;
}

export function atBodyHeight(npc, otherY, otherHeight = STANDING_HEIGHT) {
  const y = npc.position.y;
  return y < otherY + otherHeight && otherY < y + pedestrianHeight(npc);
}

const TOUCH = 1e-8;

/** Tras la esquiva lateral aún falta el paso hacia el destino. Si el jugador
 * cerró el hueco, quitar solo lo que avanzaría dentro de su cápsula. */
export function slidePastPlayer(npc, player, next) {
  if (!player || !atBodyHeight(npc, player.y)) return;
  const p = npc.position, rx = player.x - p.x, rz = player.z - p.z;
  const toward = rx * (next.x - p.x) + rz * (next.z - p.z);
  if (toward <= TOUCH) return;
  const d2 = rx * rx + rz * rz;
  const room = Math.max(0, d2 - Math.sqrt(d2) * (PLAYER_RADIUS + AVOID.body));
  if (toward <= room) return;
  const blocked = (toward - room) / d2;
  next.x -= rx * blocked;
  next.z -= rz * blocked;
  return true;
}

/** Compite con la primera pared o vehículo que encontró CollisionSystem en este tramo. */
export function firstResidentContact(from, dx, dz, radius, people, first) {
  const reach = radius + AVOID.body;
  const lengthSq = dx * dx + dz * dz;
  let neighbor = null;
  for (const npc of people) {
    if (!npc?.person || !npc.position || npc._disposed || npc.koState || npc.isDead) continue;
    const p = npc.position, rx = from.x - p.x, rz = from.z - p.z;
    if (Math.abs(rx) > reach + Math.abs(dx) || Math.abs(rz) > reach + Math.abs(dz) ||
        !atBodyHeight(npc, from.y)) continue;
    const toward = rx * dx + rz * dz;
    if (toward >= -TOUCH) continue; // Sale de un solape previo o roza de lado: nunca lo proyecta hacia afuera.
    const gap = rx * rx + rz * rz - reach * reach;
    const discriminant = toward * toward - lengthSq * gap;
    if (discriminant <= 0) continue;
    const t = gap <= 0 ? 0 : gap / (-toward + Math.sqrt(discriminant));
    if (t > 1 || t >= first.time) continue;
    const nx = rx + t * dx, nz = rz + t * dz, length = Math.hypot(nx, nz);
    first.time = t;
    first.nx = nx / length; first.nz = nz / length;
    first.entry = null;
    neighbor = npc;
  }
  return neighbor;
}
