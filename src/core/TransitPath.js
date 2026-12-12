import { MathUtils } from 'three';
import { busPathX } from '../world/bogota/Colpatria.js';
import { viaductHeight } from '../world/bogota/ColpatriaViaduct.js';
import { METRO } from '../world/bogota/MetroBogota.js';

export const TRIP_SECONDS = 5.4;
const BRAKE = 1.65, CRUISE = TRIP_SECONDS - BRAKE;
const NORMAL = TRIP_SECONDS - .24 * BRAKE;
const METRO_CUT = 2.64;
const NORTH = 116.8, SOUTH = 184.6;
const { clamp, smoothstep } = MathUtils;

// Tres recorridos en ambos sentidos. Se muestra una parte del trayecto, sin
// alterar las rutas, poses o relojes de los vehículos que quedan en el mundo.
export function transitPath(from, to) {
  const portal = from.id === 'portal' || to.id === 'portal';
  const short = from.id === 'metro72' || to.id === 'metro72';
  const direction = to.z > from.z ? 1 : -1;
  if (!portal) return { kind: 'metro', direction, speed: 11.6 };
  return {
    kind: 'b12', direction, lane: direction === 1 ? 71.5 : 78.5,
    start: short ? (direction === 1 ? 39 : 96) : (direction === 1 ? 142 : 210),
    speed: (short ? 55 : 52) / NORMAL
  };
}

export function rideFrame(path, seconds, frame = {}) {
  const t = clamp(seconds, 0, TRIP_SECONDS);
  const u = clamp((t - CRUISE) / BRAKE, 0, 1);
  // Integral de la misma frenada suave que oyen el motor y el traqueteo.
  const progress = t - .48 * BRAKE * u * u * u * (1 - .5 * u);
  const speed = path.speed * (1 - .48 * u * u * (3 - 2 * u));
  const dir = path.direction, metro = path.kind === 'metro';
  const s = dir * progress * path.speed;
  let x, y, z, bend = 0;
  let opacity = Math.max(1 - smoothstep(t, 0, .32), smoothstep(t, TRIP_SECONDS - .28, TRIP_SECONDS));
  if (metro) {
    // El tramo de Colpatria sigue en obra. Entre los dos andenes se corta a
    // negro al pasar una columna. Nunca se pasa por el interior de la torre.
    const end = dir > 0 ? SOUTH : NORTH;
    const start = dir > 0 ? NORTH : SOUTH;
    z = (t < METRO_CUT ? start : end) + s - dir * METRO_CUT * path.speed;
    x = METRO.x + dir * 2.15;
    y = METRO.trackHeight + 2.11;
    opacity = Math.max(opacity, 1 - smoothstep(Math.abs(t - METRO_CUT), .04, .205));
  } else {
    z = path.start + s;
    x = busPathX(z, path.lane);
    y = viaductHeight(z) + 2.1;
    bend = Math.atan2(busPathX(z + .5, path.lane) - busPathX(z - .5, path.lane), 1);
  }
  const wheel = metro ? .004 : .012;
  const joins = Math.sin(8.7 * t) + .32 * Math.sin(17.1 * t);
  frame.x = x;
  frame.y = y + wheel * joins;
  frame.z = z;
  frame.yaw = -dir * Math.PI / 2 + bend * .9 - .08;
  frame.pitch = -.035 + wheel * .42 * Math.cos(6.4 * t);
  frame.roll = wheel * .37 * Math.sin(5.3 * t + .1);
  frame.opacity = opacity;
  frame.speed = speed;
  return frame;
}
