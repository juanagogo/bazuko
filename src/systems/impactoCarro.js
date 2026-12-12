// Un mismo contacto para la respuesta de la carrocería, las piezas sueltas, el sonido y los testigos.
// +X local es el frente, +Z el lado del pasajero. La normal apunta del obstáculo al carro.
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';

const limitar = (n, max) => Math.max(-max, Math.min(max, n));
export const MIN_ABOLLADURA = 1.8; // m/s de entrada normal. Apoyarse contra una pared no cuenta.
export const UMBRAL_FRENADA = 4;

// Un roce conserva la velocidad tangente. El otro conductor también frena:
// como máximo absorbe su mitad del impulso, de modo que un alcance por detrás
// nunca reste velocidad al carro de adelante.
export function impulsoNormal(entrada, relativa, avance, restitucion = .2) {
  if (!(relativa > 1e-8)) return 0;
  const impulso = entrada * (1 + restitucion * Math.min(1, entrada / relativa));
  const cedido = entrada >= UMBRAL_FRENADA ? Math.min(Math.max(0, avance), impulso / 2) : 0;
  return impulso - cedido;
}

// Tramo de apoyo de una caja proyectado en la tangente. Con las caras casi paralelas lo va
// cerrando hacia la esquina: una diferencia de un milímetro no debe mover el golpe un metro.
function apoyo(cx, cz, hx, hz, c, s, nx, nz, signo) {
  const a = c * nx - s * nz, b = s * nx + c * nz;
  const fx = limitar(signo * a * hx / .065, 1), fz = limitar(signo * b * hz / .065, 1);
  const centro = cz * nx - cx * nz - b * hx * fx + a * hz * fz;
  const radio = Math.abs(b) * hx * (1 - Math.abs(fx)) + Math.abs(a) * hz * (1 - Math.abs(fz));
  return { min: centro - radio, max: centro + radio };
}

/** Centro del contacto entre los dos bordes. Una columna cilíndrica apoya sobre su eje en la tangente. */
export function contactoCarro(car, entry, x, y, z, yaw, nx, nz) {
  const c = Math.cos(yaw), s = Math.sin(yaw), hx = car.length / 2, hz = car.width / 2;
  const a = c * nx - s * nz, b = s * nx + c * nz;
  const propio = apoyo(0, 0, hx, hz, c, s, nx, nz, -1);
  let { min, max } = propio;
  if (entry?.box) {
    const { box, obb } = entry;
    const dx = (obb?.center.x ?? (box.min.x + box.max.x) / 2) - x;
    const dz = (obb?.center.z ?? (box.min.z + box.max.z) / 2) - z;
    const otro = entry.contactRadius > 0
      ? { min: dz * nx - dx * nz, max: dz * nx - dx * nz }
      : apoyo(dx, dz, obb?.halfSize.x ?? (box.max.x - box.min.x) / 2,
        obb?.halfSize.z ?? (box.max.z - box.min.z) / 2, obb?.axes[0].x ?? 1, -(obb?.axes[0].z ?? 0), nx, nz, 1);
    min = Math.max(min, otro.min);
    max = Math.min(max, otro.max);
  }
  const t = Math.max(propio.min, Math.min(propio.max, (min + max) / 2));
  const d = Math.abs(a) * hx + Math.abs(b) * hz;
  const u = limitar(-d * a - t * b, hx), v = limitar(-d * b + t * a, hz);
  const punto = { x: x + c * u + s * v, y, z: z - s * u + c * v, nx, nz, u, v, a, b,
    ancho: Math.max(0, max - min), otro: entry?.vehicle ?? null };
  // Entre el impacto y el cierre del golpe el otro carro puede avanzar
  // medio metro. La marca debe quedarse sobre el panel que recibió el toque.
  if (punto.otro?.recibirChoque) punto.opuesto = inverso(punto.otro, punto, entry.obb?.center);
  return punto;
}

function inverso(otro, punto, centro = otro.position) {
  const yaw = otro.group.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
  const dx = punto.x - centro.x, dz = punto.z - centro.z;
  const a = -c * punto.nx + s * punto.nz, b = -s * punto.nx - c * punto.nz;
  return {
    u: limitar(c * dx - s * dz, otro.length / 2), v: limitar(s * dx + c * dz, otro.width / 2),
    a, b, ancho: punto.ancho
  };
}

// El vecino debe frenar antes del subpaso siguiente, incluso si falta dibujar
// el cuadro que le comunicará el golpe al conductor.
export function frenarTrafico(sistema, punto, rapidez) {
  const { otro, nx, nz } = punto;
  if (!(rapidez >= MIN_ABOLLADURA) || !otro || otro === sistema.car || otro._disposed || punto.frenado) return;
  const conductor = sistema.game.traffic?.vehicles?.find(v => v.car === otro);
  if (!conductor) return;
  punto.frenado = true;
  const h = otro.group.rotation.y;
  const deFrente = nx * Math.cos(h) - nz * Math.sin(h);
  // La normal hacia el jugador apunta hacia atrás en un alcance. Descontar
  // la chapa y proyectar sobre el carril. Como en los parqueados, el área
  // en planta estima la relación de masas. El tráfico decide si hay espacio.
  if (deFrente < -.25 && otro.traffic && conductor.route && !conductor.police && !conductor.hold &&
      otro.driverInside !== false && !conductor.rejoinTarget && conductor.state === 'patrol' &&
      !conductor.impactStop && !conductor.empujeAlcance && (otro.kind === 'carro' || otro.kind === 'taxi')) {
    const masas = otro.length * otro.width / (sistema.car.length * sistema.car.width);
    const extra = .64 * (rapidez - 1) * deFrente ** 2 / (1 + masas);
    if (extra > .1) conductor.empujeAlcance = { velocidad: Math.min(3, extra), aplicada: 0 };
  }
  if (rapidez < UMBRAL_FRENADA) return;
  conductor.impactStop = true;
  conductor.impactWait = Math.max(conductor.impactWait ?? 0, .65 + Math.min(1, rapidez / 13) * 1.4);
  if (deFrente > 0 && conductor.speed > 0) {
    conductor.empujeAlcance = null;
    const resto = Math.max(0, 1 - deFrente * deFrente);
    conductor.speed *= resto;
    const v = sistema.traficoCercano?.porCarro.get(otro);
    if (v) { v.x *= resto; v.z *= resto; }
  }
}

// Solo hay trabajo mientras vibra un panel. Cada partida conserva su propio
// conjunto y la carrocería se retira al asentarse, repararse o descargarse.
export function actualizarCompresion(sistema, dt) {
  if (!(dt > 0) || !sistema._panelesActivos?.size) return;
  for (const chapa of sistema._panelesActivos) chapa.animar(dt, true);
}

/** La sala de choques y la calle comparten los dos paneles y su reloj. */
export function comprimirPaneles(sistema, car, punto, rapidez, severity) {
  const { otro } = punto;
  const compresion = { activas: sistema._panelesActivos ??= new Set(), recorrido: 0, rebote: .36 + .18 * severity };
  const vecino = otro && otro !== car && !otro._disposed;
  const opuesto = vecino && otro.recibirChoque ? { ...(punto.opuesto ?? inverso(otro, punto)), compresion } : null;
  car?.recibirChoque?.({ ...punto, opuesto, compresion }, severity);
  if (opuesto) otro.recibirChoque(opuesto, severity);
  // Frenada normal hasta cero sobre la suma de lo que cedieron las dos chapas.
  // Ambos lados llegan a la compresión máxima en el mismo instante.
  compresion.duracion = Math.min(.095, Math.max(.065, 2 * compresion.recorrido / rapidez));
  if (prefiereMovimientoReducido()) actualizarCompresion(sistema, Infinity);
}

/** Reparte un solo choque aunque la esquina tenga dos caras. No hay daño nuevo por cada paso del motor. */
export function registrarImpacto(sistema, punto, rapidez) {
  if (!punto || rapidez < MIN_ABOLLADURA || !Number.isFinite(rapidez)) return;
  const { game, car } = sistema, { x, y, z, nx, nz, otro } = punto;
  const severity = Math.min(1, rapidez / 13);
  // La vista rebota una vez junto con la carrocería. Guardar la normal del
  // mundo permite mirar el golpe desde atrás, de lado o de frente.
  sistema.impulsoVista = { nx, nz, t: 0, fuerza: severity * severity };
  comprimirPaneles(sistema, car, punto, rapidez, severity);
  frenarTrafico(sistema, punto, rapidez);
  game.rastrosChoque?.emitir(car, punto, severity);
  game.audio?.playCarImpact?.(severity, !!otro);
  sistema._emit('vehicle-impact', { x, y, z, nx, nz, severity, speed: rapidez, car, other: otro });
}
