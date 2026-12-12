import { Vector3 } from 'three';
import { canReachCombatTarget, resolveCombatWalk } from './CombatGeometry.js';
import { AVOID } from '../entities/npc/steering.js';

const vecinos = new Int32Array(48);
const destino = new Vector3(), apoyo = new Vector3();
const ancho = AVOID.body * 2;

// La rejilla incluye al jugador como un agente con la misma posición. No debe taparse a sí mismo.
// Al caminar se barre el ancho de los dos cuerpos. A la altura del pecho basta el del que se interpone.
export function tramoSinVecinos(npc, jugador, desde, hasta, caminando = false) {
  const grid = npc.mind?.system?.grid;
  if (!grid) return 1;
  const dx = hasta.x - desde.x, dz = hasta.z - desde.z, d2 = dx * dx + dz * dz;
  if (d2 < 1e-8) return 1;
  const r = caminando ? ancho : AVOID.body;
  const n = grid.query(desde.x, desde.z, Math.sqrt(d2) + r, vecinos);
  let libre = 1;
  for (let j = 0; j < n; j++) {
    const i = vecinos[j], otro = grid.agents[i], p = otro?.position;
    if (!p || i === grid.pinned || otro === npc || otro === jugador || p === jugador?.position ||
      otro._disposed || otro.isDead || otro.isKnockedOut || otro.isSwimming) continue;
    const x = p.x - desde.x, z = p.z - desde.z, t = (x * dx + z * dz) / d2;
    // Si ya están apretados siempre pueden separarse. Pasado el jugador tampoco se interpone.
    if (t <= 0 || (!caminando && t >= 1)) continue;
    const k = Math.min(t, 1);
    if (Math.abs(p.y - (desde.y + (hasta.y - desde.y) * k)) > .85) continue;
    // Distancia perpendicular a la recta. El centro puede quedar más allá del
    // destino y aun así invadir el final del paso con el borde del cuerpo.
    const sobra = r * r - (x * dz - z * dx) ** 2 / d2;
    if (sobra <= 0) continue;
    // Primera entrada en el cuerpo, no el centro. Si se cruza tarde todavía se recoge el brazo.
    libre = Math.min(libre, Math.max(0, t - Math.sqrt(sobra / d2)));
  }
  return libre;
}

export function seInterponeAlguien(npc, jugador, desde = npc.position) {
  return tramoSinVecinos(npc, jugador, desde, jugador.position) < 1;
}

// Se comprueba el recorrido de los pies, el suelo al llegar y el espacio del gesto final.
function cabePaso(npc, jugador, sx, sz, largo, alcance, minimo) {
  const desde = npc.position, hasta = jugador.position;
  const { isWalkable, getWaterInfo, groundHeight } = npc;
  const collisions = npc.collisions ?? jugador._lastCollisions;
  destino.set(desde.x + sx * largo, desde.y, desde.z + sz * largo);
  resolveCombatWalk({ from: desde, to: destino, isWalkable, getWaterInfo, groundHeight, collisions }, apoyo);
  if (Math.hypot(destino.x - apoyo.x, destino.z - apoyo.z) > .01) return false;
  if (tramoSinVecinos(npc, jugador, desde, apoyo, true) < 1) return false;
  if (Math.hypot(hasta.x - apoyo.x, hasta.z - apoyo.z) < minimo || seInterponeAlguien(npc, jugador, apoyo)) return false;
  return canReachCombatTarget({ from: apoyo, to: hasta, physicalContact: true, collisions, getWaterInfo,
    maxDistance: alcance });
}

// Demasiado cerca para alzar ambos brazos. Cede hacia atrás o se abre si hay una esquina.
// Se permite un paso más corto en un hueco pequeño, sin apurar el movimiento por salir de ahí.
const salidas = [0, .68, -.68, 1.18, -1.18, Math.PI / 2, -Math.PI / 2];
const espacio = .87;
function cederSitio(npc, jugador, x, z, d, alcance, paso) {
  for (const parte of [1, .55]) for (const giro of salidas) {
    const a = -Math.cos(giro), b = Math.sin(giro);
    const sx = x * a + z * b, sz = z * a - x * b;
    // Intersección del paso con el círculo de espacio alrededor del jugador.
    const largo = parte * Math.min(paso, d * a + Math.sqrt(espacio * espacio - (d * b) ** 2));
    if (!cabePaso(npc, jugador, sx, sz, largo, alcance, d + .07)) continue;
    return { t: 0, x: sx, z: sz, length: largo, lateral: b, retirada: espacio };
  }
  return null;
}

// Elige una sola vez, antes del aviso. Un rival que queda detrás de otra persona busca un
// hueco en diagonal. No cambia de lado a medio paso ni sigue al jugador cuando este se aparta.
const giros = [.76, -.76, 1.16, -1.16, Math.PI / 2, -Math.PI / 2];
export function pasoDeRespuesta(npc, jugador, alcance, paso) {
  const desde = npc.position, hasta = jugador.position;
  const dx = hasta.x - desde.x, dz = hasta.z - desde.z;
  const d = Math.hypot(dx, dz);
  if (d > alcance + paso) return null;
  const x = d > .001 ? dx / d : Math.sin(npc.root.rotation.y);
  const z = d > .001 ? dz / d : Math.cos(npc.root.rotation.y);
  if (d < .7) return cederSitio(npc, jugador, x, z, d, alcance, paso);
  const largo = Math.min(d - 1.12, paso);
  if (!seInterponeAlguien(npc, jugador)) {
    return largo > 0 ? { t: 0, x, z, length: largo } : null;
  }
  for (const giro of giros) {
    const a = Math.cos(giro), b = Math.sin(giro);
    const sx = x * a + z * b, sz = z * a - x * b;
    if (!cabePaso(npc, jugador, sx, sz, paso, alcance, 1.08)) continue;
    return { t: 0, x: sx, z: sz, length: paso, lateral: b };
  }
  return null;
}
