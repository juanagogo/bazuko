import { BufferGeometry, CircleGeometry, Color, CylinderGeometry, Float32BufferAttribute, MathUtils,
  PlaneGeometry, Quaternion, SphereGeometry, Vector3 } from 'three';
import { Batch, addGeo, addGrid, tube } from './carParts.js';
import { prefiereMovimientoReducido } from '../../utils/movimientoReducido.js';

// El origen del lote es el punto medio entre los dos agarres. El giro se hace
// sobre el centro real de la dirección para mantener los dedos en el aro.
const GRIP = .32, HALF = .15 * Math.cos(GRIP);
const HAIR = ['#281c15', '#1e1613', '#4c3226', '#554e48'];
const tone = (color, k) => color.map(c => c * k);

function arms(b, cloth, skin) {
  // Una sección común en el codo impide que se abra un hueco entre manga y piel.
  // [x, y, z, inclinación, radio]
  const shoulder = [-.372, -.043, .12, -.65, .06];
  const cuff = [-.313, -.081, .173, -.81, .062];
  const elbow = [-.203, -.183, .206, 0, .041];
  const wrist = [-.055, -.033, .159, .78, .029];
  function vertex([x, y, z, a, r], i) {
    const u = Math.cos(i * Math.PI / 2), w = Math.sin(i * Math.PI / 2);
    const nx = -Math.sin(a) * u, ny = Math.cos(a) * u;
    return [x + r * nx, y + r * ny, z + r * w, nx, ny, w];
  }
  for (const side of [-1, 1]) {
    const tubeSection = (rings, color) => {
      for (let j = 0; j < rings.length; j++) {
        const base = b.count;
        for (let i = 0; i < 4; i++) {
          const [x, y, z, nx, ny, nz] = vertex(rings[j], i);
          const light = rings[j] === wrist ? .83 : .72 + .13 * ny;
          b.v(x, y, z * side, nx, ny, nz * side, undefined, undefined, ...tone(color, light));
          // La cara interior de la manga queda entera dentro del tronco.
          if (j && !(rings[0] === shoulder && i === 2)) {
            const p = base + i, q = base + (i + 1) % 4;
            if (side > 0) b.quad(p - 4, q - 4, q, p);
            else b.quad(q - 4, p - 4, p, q);
          }
        }
      }
    };
    tubeSection([shoulder, cuff], cloth);
    tubeSection([cuff, elbow, wrist], skin);
  }
  // El dorso continúa los cuatro puntos de la muñeca. El aro pasa entre los
  // nudillos y el pulgar, con la misma inclinación que la columna.
  const hand = new CylinderGeometry(1, 1, 1, 4, 2, true);
  const fingers = [[.017, .042, .128], [.036, .016, .169], [.049, -.026, .15], [.036, .002, .123]];
  const palm = [[-.025, .049, .144], [-.012, .015, .186], [.007, -.055, .164], [-.006, -.005, .121]];
  const { position, normal } = hand.attributes;
  for (let i = 0; i < 5; i++) {
    const k = (i + 1) % 4, [x, y, z, nx, ny, nz] = vertex(wrist, k);
    position.setXYZ(i, ...fingers[k]);
    position.setXYZ(5 + i, ...palm[k]);
    position.setXYZ(10 + i, x, y, z);
    normal.setXYZ(i, .85, ny * .6, nz * .6);
    normal.setXYZ(5 + i, -.34 * ny, .94 * ny, nz);
    normal.setXYZ(10 + i, nx, ny, nz);
  }
  hand.setIndex([...hand.index.array, 0, 1, 2, 0, 2, 3]);
  hand.normalizeNormals();
  addGeo(b, hand, { mirror: true, color: tone(skin, .83) });
  addGeo(b, new SphereGeometry(1, 3, 2), { scale: [.033, .017, .018], rotation: [0, 0, .36],
    position: [-.014, .018, HALF - .018], mirror: true, color: tone(skin, .79) });
}

// Pelo y frente comparten la misma línea. Dos anillos de ocho puntos cierran
// en una sola coronilla. Solo se levanta el interior para dar volumen.
function hairShape(hairline, style) {
  const lift = [.005, -.008, .019, 0][style];
  const band = [[.078, .098, 0], [.054, .091, .057], [-.01, .077, .078],
    [-.077, .061, .058], [-.105, .048, 0]];
  const points = [-.012, .121 + lift, 0], faces = [];
  for (let i = 0; i < 8; i++) {
    const k = Math.min(i, 8 - i), side = i < 4 ? 1 : -1;
    const [x, y, z] = band[k], [u, v, w] = hairline[k];
    const wave = style === 2 && z ? side * .012 : 0;
    points.push(x, y + lift + wave, z * side, u, v, w * side);
    const a = 1 + i * 2, b = 1 + ((i + 1) % 8) * 2;
    faces.push(0, b, a, a, b, b + 1, a, b + 1, a + 1);
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(points, 3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  return shape;
}

function face(b, skin, style) {
  const x = -.352, y = .16;
  const hair = new Color(HAIR[style]).toArray();
  const brow = tone(hair, .72);
  // Secciones desde la mandíbula hasta el nacimiento del pelo. Los lados de
  // la cara dejan una superficie plana para los ojos y las cejas.
  const entry = style === 3 ? .014 : 0;
  const hairline = [[.086, .054 + entry, 0], [.069, .047 + entry, .053],
    [-.005, .016, .081], [-.075, -.006, .06], [-.102, -.034, 0]];
  const rows = [
    [[.078, -.108, 0], [.049, -.099, .04], [-.005, -.079, .056], [-.052, -.076, .039], [-.067, -.079, 0]],
    [[.092, -.042, 0], [.077, -.042, .053], [-.005, -.042, .075], [-.064, -.049, .055], [-.087, -.059, 0]],
    [[.094, .012, 0], [.08, .012, .055], [-.005, 0, .08], [-.073, -.024, .059], [-.098, -.046, 0]],
    hairline,
  ];
  const start = b.count;
  addGrid(b, 4, 3, (i, j) => {
    const [dx, dy, z] = rows[j][i];
    return [x + dx, y + dy, z];
  }, { out: [0, 0, 1], color: (u, v) => {
    if (style === 1 && !v) return tone(hair, 1.3);
    return tone(skin, v === 0 ? .64 : .94 - .13 * u);
  } });
  // Cerrar el mentón hacia la nuca con la primera fila de cada mitad.
  const opposite = start + rows.length * rows[0].length;
  for (let i = 0; i < 4; i++) {
    if (i > 0) b.tri(start + i, start + i + 1, opposite + i);
    if (i < 3) b.tri(start + i + 1, opposite + i + 1, opposite + i);
  }
  const ear = new CircleGeometry(1, 4);
  ear.attributes.position.setZ(0, 1);
  ear.computeVertexNormals();
  addGeo(b, ear, { scale: [.021, .03, .016],
    position: [x - .014, y - .014, .073], color: tone(skin, .78), mirror: true });
  addGeo(b, hairShape(hairline, style), { position: [x, y, 0], color: hair });

  // Los ojos se apoyan sobre los pómulos. Evitar el blanco puro, que resalta
  // bajo el vidrio tintado incluso de noche.
  const eye = (shape, dx, color) => addGeo(b, shape, { position: [x + dx, y + .001, .032],
    rotation: [0, 1.315, 0], mirror: true, color });
  eye(new PlaneGeometry(.032, .009), .0865, [.55, .49, .41]);
  eye(new CircleGeometry(.0071, 6), .0875, [.014, .009, .007]);
  addGrid(b, 1, 1, (i, j) => [x + .09 - .012 * i,
    y + .015 + .005 * i + (style === 1 ? .009 : .006) * j, .012 + .042 * i],
  { out: [1, 0, 0], color: brow });
  const nose = (u, v, z, nx, ny, nz, shade) =>
    b.v(x + u, y + v, z, nx, ny, nz, undefined, undefined, ...tone(skin, shade));
  const base = nose(.092, -.038, 0, .44, -.9, 0, .51);
  const tip = nose(.114, -.029, 0, 1, 0, 0, .98);
  const bridge = nose(.094, .012, 0, 1, 0, 0, .94);
  for (const side of [-1, 1]) {
    const wing = nose(.088, -.034, side * .015, .65, -.35, side * .67, .69);
    const cheek = nose(.088, .008, side * .007, .8, .12, side * .58, .87);
    if (side > 0) { b.tri(base, tip, wing); b.quad(wing, tip, bridge, cheek); }
    else { b.tri(base, wing, tip); b.quad(wing, cheek, bridge, tip); }
  }
  addGrid(b, 1, 1, (i, j) => [x + .092 - .008 * i,
    y - .059 - .002 * i + j * (.006 - .002 * i), .025 * i],
  { out: [1, 0, 0], color: [skin[0] * .38, skin[1] * .2, skin[2] * .26] });
}

/** Un lote por combinación de ropa y piel. Los mismos siete sólidos de Three
 * y un BufferGeometry conservan el coste de UUID de la figura original. */
export function trafficDriverBatch(shirt, complexion) {
  const b = new Batch(), cloth = new Color(shirt), skin = new Color(complexion);
  const style = (cloth.getHex() ^ (skin.getHex() >> 8)) & 3;
  b.trafficLook = { shirt, skin: complexion, hair: HAIR[style], style };
  const s = cloth.toArray(), k = skin.toArray();
  const trunk = [[-.4, -.325, .113, .18], [-.054, -.372, .11, .223], [.031, -.36, .038, .036]];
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
  body.pivot = new Vector3(Math.sin(wheel.tilt) * rise, -Math.cos(wheel.tilt) * rise, 0);
  body.position.set(wheel.x - driver.x, wheel.y, wheel.z - driver.z).sub(body.pivot);
  body.scale.z = wheel.radius * Math.cos(GRIP) / HALF;
}

const axis = new Vector3(), tilt = new Quaternion();

export function reactTrafficDriver(body, hit) {
  const t = hit?.t ?? 1;
  const rest = t >= .74 || prefiereMovimientoReducido();
  const kick = rest ? 0 : Math.sin(17 * t) * Math.exp(-6 * t);
  const back = kick * MathUtils.clamp(hit?.cabeceo ?? 0, -.088, .088);
  const side = kick * MathUtils.clamp(hit?.ladeo ?? 0, -.12, .12);
  body.rotation.set(0, 0, back * 1.48);
  // Con un golpe lateral los dedos resbalan un poco sobre el arco, en el
  // plano inclinado del volante. No hay que recalcular ninguna malla.
  if (side) {
    axis.set(-body.pivot.y, body.pivot.x, 0).normalize();
    body.quaternion.premultiply(tilt.setFromAxisAngle(axis, side * 1.8));
  }
  body.scale.x = 1 + back;
  body.scale.y = 1 + Math.min(0, back) * 1.55;
}
