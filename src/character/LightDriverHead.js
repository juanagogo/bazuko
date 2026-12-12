import { CircleGeometry, Color, CylinderGeometry, PlaneGeometry, SphereGeometry } from 'three';
import { addGeo } from '../world/bogota/carParts.js';
import { PALETTES } from './look.js';

// Versión de pocos polígonos de la cabeza de character.js. Las dimensiones son
// locales al personaje, con el frente en +X para incorporarla al lote del carro.
export function addDriverHead(batch, seat, scale, look, skin, hair) {
  const cx = seat.x - .032 * scale, cy = seat.y + .72 * scale;
  const eyes = [];
  const hat = new Color(PALETTES.ropa[look.cabezaColor]).multiplyScalar(.78).toArray();
  const eye = new Color(PALETTES.ojos[look.ojos]).toArray();
  const dark = [.009, .007, .006];
  const piece = (shape, color, x, y, z) => {
    shape.translate(x, y, z).scale(scale, scale, scale);
    addGeo(batch, shape, { color, position: [cx, cy, seat.z] });
  };
  const oval = (color, x, y, z, a, b, c, cols = 4, rows = 2) =>
    piece(new SphereGeometry(1, cols, rows).scale(a, b, c), color, x, y, z);
  const patch = (color, x, y, z, w, h, tilt = 0) =>
    piece(new PlaneGeometry(w, h).rotateY(Math.PI / 2).rotateX(tilt), color, x, y, z);

  oval(skin, 0, 0, 0, .256, .256, .27, 10, 5);
  for (const side of [-1, 1]) {
    oval(skin, 0, -.02, .27 * side, .061, .061, .061);
    const z = .10 * side;
    const white = batch.count;
    oval([1, 1, 1], .235, 0, z, .023, .057, .05, 6, 3);
    const iris = batch.count;
    piece(new CircleGeometry(.033, 7).rotateY(Math.PI / 2), eye, .257, 0, z);
    piece(new CircleGeometry(.019, 5).rotateY(Math.PI / 2), dark, .259, 0, z);
    const brow = batch.count;
    patch(hair, .247, .085, z, .09, look.cejas === 'gruesas' ? .03 : .015, side * .12);
    eyes.push({ white, iris, brow, end: batch.count });
  }
  oval(skin, .255, -.045, 0, .035, .035, .035);
  patch([.10, .018, .025], .25, -.115, 0, .08, .018);
  if (look.barba !== 'ninguna') patch(hair, .25, -.085, 0, .13, .03);
  if (look.barba === 'candado') patch(hair, .221, -.17, 0, .08, .07);
  if (look.barba === 'completa') {
    piece(new SphereGeometry(.265, 8, 2, 0, Math.PI * 2, 1.85, 1.29), hair, 0, -.018, 0);
  }

  const style = look.pelo;
  if (look.cabeza === 'sombrero') {
    oval(hat, 0, .13, 0, .45, .018, .45, 10);
    piece(new CylinderGeometry(.22, .269, .22, 8, 1, true), hat, 0, .25, 0);
    piece(new CircleGeometry(.22, 8).rotateX(-Math.PI / 2), hat, 0, .36, 0);
  } else if (look.cabeza !== 'nada') {
    const cap = look.cabeza !== 'panoleta', sign = look.cabeza === 'gorra-atras' ? -1 : 1;
    piece(new SphereGeometry(.286, 10, 3, 0, Math.PI * 2, 0, cap ? 1.42 : 1.33), hat, 0, .05, 0);
    if (cap) oval(hat, .268 * sign, .11, 0, .123, .018, .165, 6);
    else oval(hat, -.28, .06, 0, .06, .06, .06);
  } else if (style === 'mohicano') {
    oval(hair, 0, .24, 0, .19, .10, .035, 6);
  } else if (style !== 'calvo') {
    const curl = style === 'crespo';
    const shape = new SphereGeometry(1, 10, 3, 0, Math.PI * 2, 0, Math.PI / 2);
    shape.scale(curl ? .295 : .27, curl ? .35 : style === 'rapado' ? .225 : .26, curl ? .32 : .28);
    piece(shape, hair, -.015, curl ? .075 : .02, 0);
  }
  if (style === 'largo') oval(hair, -.18, -.05, 0, .116, .27, .255, 6);
  if (style === 'cola') oval(hair, -.275, .04, 0, .073, .16, .073);
  return { cx, cy, cz: seat.z, eyes };
}
