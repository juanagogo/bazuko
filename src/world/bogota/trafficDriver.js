import { CircleGeometry, Color, MathUtils, PlaneGeometry, SphereGeometry } from 'three';
import { Batch, addGeo, addGrid, tube } from './carParts.js';
import { prefiereMovimientoReducido } from '../../utils/movimientoReducido.js';

// El origen del lote es el punto medio entre los dos agarres. Al inclinar al
// conductor alrededor de esa recta, las manos no se despegan de la dirección.
const GRIP = .32, HALF = .15 * Math.cos(GRIP);
const tone = (color, k) => color.map(c => c * k);

function arms(b, cloth, skin) {
  // Una sección común en el codo impide que se abra un hueco entre manga y piel.
  // [x, y, z, inclinación, radio]
  const shoulder = [-.371, -.042, .134, -.76, .063];
  const cuff = [-.321, -.083, .191, -.79, .062];
  const elbow = [-.215, -.197, .212, 0, .046];
  const wrist = [-.03, -.017, .158, .79, .031];
  for (const side of [-1, 1]) {
    const tubeSection = (rings, color) => {
      for (let j = 0; j < rings.length; j++) {
        const [x, y, z, a, r] = rings[j], base = b.count;
        for (let i = 0; i < 4; i++) {
          const u = Math.cos(i * Math.PI / 2), w = Math.sin(i * Math.PI / 2);
          const nx = -Math.sin(a) * u, ny = Math.cos(a) * u;
          b.v(x + r * nx, y + r * ny, z * side + r * w, nx, ny, w,
            undefined, undefined, ...tone(color, .72 + .13 * ny));
          if (j) {
            const p = base + i, q = base + (i + 1) % 4;
            b.quad(p - 4, q - 4, q, p);
          }
        }
      }
    };
    tubeSection([shoulder, cuff], cloth);
    tubeSection([cuff, elbow, wrist], skin);
  }
  // Nudillos hacia el vidrio, base del pulgar hacia el centro del volante.
  addGeo(b, new SphereGeometry(1, 4, 3), { scale: [.047, .055, .039],
    position: [-.003, 0, HALF + .007], mirror: true, color: tone(skin, .88) });
  addGeo(b, new SphereGeometry(1, 3, 2), { scale: [.034, .016, .021], rotation: [0, 0, .44],
    position: [-.007, .016, HALF - .022], mirror: true, color: tone(skin, .76) });
}

function face(b, skin, style) {
  const x = -.352, y = .178;
  const hair = new Color(['#281c15', '#1e1613', '#4c3226', '#554e48'][style]).toArray();
  const brow = tone(hair, .72);
  // Secciones desde la mandíbula hasta el nacimiento del pelo. Los lados de
  // la cara dejan una superficie plana para los ojos y las cejas.
  const rows = [
    [-.108, .078, .049, .041, .055, -.067],
    [-.042, .092, .077, .053, .075, -.09],
    [ .012, .094, .080, .055, .079, -.102],
    [ .065, .082, .067, .052, .069, -.085],
  ];
  addGrid(b, 4, 3, (i, j) => {
    const [h, front, cheek, width, side, back] = rows[j];
    return [x + [front, cheek, -.005, back * .74, back][i], y + h,
      [0, width, side, side * .75, 0][i]];
  }, { out: [0, 0, 1], color: (u, v) => {
    if (style === 1 && !v) return tone(hair, 1.3);
    return tone(skin, v === 0 ? .64 : .94 - .13 * u);
  } });
  addGeo(b, new SphereGeometry(1, 4, 2), { scale: [.019, .033, .016],
    position: [x - .013, y - .011, .077], color: tone(skin, .76), mirror: true });
  // Frente y nuca terminan a distinta altura. Cambian la entrada, el volumen y la raya.
  const cap = new SphereGeometry(1, 8, 2, 0, 2 * Math.PI, 0, Math.PI / 2);
  const p = cap.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getY(i), w = p.getZ(i);
    const low = -.009 + .058 * u + (style === 3 ? .017 * u : 0);
    const lift = style === 2 ? .024 + .034 * w : style === 0 ? .012 : 0;
    p.setXYZ(i, u * .108 - .008, v * (.124 + lift) + low * (1 - v), w * (style === 2 ? .099 : .089));
  }
  addGeo(b, cap, { position: [x, y, 0], color: hair });

  // Los ojos se apoyan sobre los pómulos. Evitar el blanco puro, que resalta
  // bajo el vidrio tintado incluso de noche.
  const eye = (shape, dx, color) => addGeo(b, shape, { position: [x + dx, y + .001, .032],
    rotation: [0, 1.315, 0], mirror: true, color });
  eye(new PlaneGeometry(.032, .009), .0865, [.55, .49, .41]);
  eye(new CircleGeometry(.0074, 4), .0875, [.014, .009, .007]);
  addGrid(b, 1, 1, (i, j) => [x + .09 - .012 * i,
    y + .015 + .005 * i + (style === 1 ? .009 : .006) * j, .012 + .042 * i],
  { out: [1, 0, 0], color: brow });
  addGrid(b, 1, 2, (i, j) => [x + (i ? .087 : [.092, .115, .094][j]),
    y + [-.038, -.029, .012][j], i * [.015, .014, .006][j]],
  { out: [1, 0, 0], color: (_, v) => tone(skin, v ? 1 : .53) });
  addGrid(b, 1, 1, (i, j) => [x + .091 - .01 * i,
    y - .059 - .002 * i + j * (.006 - .002 * i), .025 * i],
  { out: [1, 0, 0], color: [skin[0] * .38, skin[1] * .2, skin[2] * .26] });
}

/** Un lote por combinación de ropa y piel. Los mismos siete sólidos de Three
 * y un BufferGeometry conservan el coste de UUID de la figura original. */
export function trafficDriverBatch(shirt, complexion) {
  const b = new Batch(), cloth = new Color(shirt), skin = new Color(complexion);
  const style = (cloth.getHex() ^ (skin.getHex() >> 8)) & 3;
  const s = cloth.toArray(), k = skin.toArray();
  const trunk = [[-.4, -.325, .113, .18], [-.074, -.372, .11, .223], [.01, -.354, .06, .073]];
  addGrid(b, 3, 2, (i, j) => {
    const [h, x, rx, rz] = trunk[j], a = Math.PI * i / 3;
    return [x + rx * Math.cos(a), h, rz * Math.sin(a)];
  }, { color: (u, v) => tone(s, .43 + .46 * v), out: [0, 0, 1] });
  arms(b, s, k);
  tube(b, [-.357, -.019, 0], [-.364, .128, 0], .051, 4, { color: tone(k, .67), open: true });
  face(b, k, style);
  return b;
}

/** Se ajusta una vez, incluso en la buseta con la columna más hacia la izquierda. */
export function seatTrafficDriver(body, { wheel, driver }) {
  const rise = wheel.radius * Math.sin(GRIP);
  body.position.set(wheel.x - driver.x - Math.sin(wheel.tilt) * rise,
    wheel.y + Math.cos(wheel.tilt) * rise, wheel.z - driver.z);
  body.scale.z = wheel.radius * Math.cos(GRIP) / HALF;
}

export function reactTrafficDriver(body, hit) {
  const t = hit?.t ?? 1;
  const rest = t >= .74 || prefiereMovimientoReducido();
  const kick = rest ? 0 : Math.sin(17 * t) * Math.exp(-6 * t);
  const back = kick * MathUtils.clamp(hit?.cabeceo ?? 0, -.088, .088);
  const side = kick * MathUtils.clamp(hit?.ladeo ?? 0, -.12, .12);
  body.rotation.set(side * 2.25, 0, back * 1.48);
  body.scale.x = 1 + back;
  body.scale.y = 1 + Math.min(0, back) * 1.55;
}
