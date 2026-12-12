// Primera fila tras las rejas del Portal. Las coordenadas son las reservas que dibuja
// Bogota._buildBorder, en metros. El resto de la corona conserva su perfil de fondo.
import { reserveLot } from './BackdropFacades.js';

const ARCILLA = [.538, .247, .143], ROJO = [.39, .145, .093], TIERRA = [.455, .216, .152];
const ARENA = [.723, .566, .384], HUESO = [.769, .717, .613], CAL = [.674, .66, .598];
const PETROLEO = [.154, .273, .291], PIZARRA = [.142, .168, .184], ACERO = [.092, .112, .123];
const OLIVA = [.407, .475, .375], MOSTAZA = [.794, .49, .14], VINO = [.47, .087, .091];

// El orden de reserva importa en las dos esquinas. Se respeta la torre de occidente
// y el edificio bajo de la salida oriental, recortando sólo el vecino que los invadía.
export function lotesDelPortal(blocks, excluded) {
  const result = new Map(), occupied = [];
  const zone = excluded.find(r => r.x0 === 22 && r.x1 === 128 && r.z0 === -106 && r.z1 === 3);
  if (!zone) return result;
  const mid = (zone.x0 + zone.x1) / 2;
  const rows = { oeste: [], salida: [], este: [], norte: [] };
  for (const b of blocks) {
    if (b.closedOnly || b.y !== undefined || b.rotation !== undefined || b.z >= 0
        || b.x <= zone.x0 || b.x >= zone.x1 || b.z <= zone.z0) continue;
    if (b.x - b.w / 2 === zone.x0) rows.oeste.push(b);
    else if (b.x + b.w / 2 === zone.x1) rows.este.push(b);
    else if (b.z - b.d / 2 === zone.z0) rows.norte.push(b);
    else if (b.z + b.d / 2 > 0 && Math.abs(b.x - mid) > 20) rows.salida.push(b);
  }
  for (const [side, row] of Object.entries(rows)) {
    row.sort((a, b) => side === 'oeste' || side === 'este' ? a.z - b.z : a.x - b.x);
    row.forEach((entry, i) => {
      const lot = reserveLot(entry, occupied);
      if (lot) result.set(entry, { ...lot, h: entry.h, side, i, attic: 0 });
    });
  }
  return result;
}

// El frente local mira hacia -Z. u recorre la fachada y v es el retiro desde
// la línea del predio. Aleros, antepechos y balcones también caben en esa huella.
export function fachadaPortal(lot) {
  const { x, z, w, d, h, side, i, attic } = lot;
  const north = side === 'norte', west = side === 'oeste', east = side === 'este';
  const street = north || (side === 'salida' && (i === 0 || i === 3));
  const rotation = street ? Math.PI : west || (side === 'salida' && i === 1) ? -Math.PI / 2 : Math.PI / 2;
  const tx = Math.cos(rotation), tz = -Math.sin(rotation);
  const span = street ? w : d, deep = street ? d : w;
  const parts = [];
  function add(u, v, y, width, depth, height, color, type = -10, levels = 0, bays = 0, brick = 0) {
    const a = u + (width - span) / 2, b = v + (depth - deep) / 2;
    parts.push({ x: x + tx * a - tz * b, z: z + tz * a + tx * b, rotation, sectorOrigin: lot,
      w: width, d: depth, h: height, y: y - .05, color, frontage: [type, levels, bays, brick] });
  }
  // Dintel, sotabanco y losa de cada cuerpo. El hueco de planta baja sigue el ritmo
  // de la vivienda, pero lleva reja de local o cristal de portería hasta el suelo.
  function wing(u, width, height, setback, color, type = -6, bays = Math.round(width / 3.25)) {
    const levels = Math.round(height / 3.28), step = (height - .28) / levels;
    const brick = Number([ARCILLA, ROJO, TIERRA].includes(color));
    add(u, setback, 0, width, deep - setback, height, color, type, levels, Math.max(1, bays), brick);
    const lip = Math.min(setback, type === -8 ? 1.3 : .18);
    add(u, setback - lip, height - .28, width, lip, .28, type === -7 ? PIZARRA : CAL);
    if (type === -8) {
      // Balcones incrustados entre muros. Cambia de lado la jardinera y entre
      // apartamentos se alternan antepechos de lámina opaca y vidrio ahumado.
      for (let floor = 1; floor < levels; floor++) {
        const y = floor * step, glass = (i + floor) % 4 !== 0;
        add(u, setback - 1.3, y - .135, width, 1.3, .21, CAL);
        add(u + .05, setback - 1.22, y + .075, width - .1, .072, .99, glass ? PETROLEO : PIZARRA, -11, +glass);
        add(u + .05, setback - 1.245, y + 1.065, width - .1, .12, .058, ACERO);
        for (const a of [u + .05, u + width - .12]) add(a, setback - 1.148, y + .075, .07, 1.148, 1.03, PETROLEO, -11, 1);
        if ((floor + i) % 3 !== 1) {
          const a = u + (floor % 2 ? .35 : width - 1.48);
          add(a, setback - 1.38, y + .811, 1.12, .29, .233, TIERRA);
          add(a + .03, setback - 1.39, y + 1.044, 1.06, .3, .2 + floor % 3 * .075, [.19, .307, .115], -13);
        }
      }
    }
    return step;
  }
  function canopy(u, width, step, setback, color) {
    add(u, .11, step - .44, width, setback - .11, .155, color);
    add(u, .02, step - .6, width, .09, .315, color, -10, 0, 1);
  }
  function oficinas(width, core, finish) {
    const step = wing(0, width, h - .64, .82, PETROLEO, -7, Math.round(width / 2.45));
    wing(width, span - width, h, .23, core, -9, 1);
    const count = Math.round((h - .64) / 3.28);
    for (let floor = 1; floor < count; floor++) {
      add(0, .42, step * floor - .12, width, .4, .28, finish);
    }
    // Los montantes cruzan por delante del alero sólo desde el primer piso.
    for (let p = 0; p <= 2; p++) add(.05 + (width - .33) * p / 2, .24, step - .285, .23, .18, h - .355 - step, finish);
    canopy(.04, width - .08, step, .82, PIZARRA);
  }
  if (east && h >= 25) {
    // Torres del costado de los cerros, con los balcones entre dos alas de ladrillo.
    const a = span * .315, b = span * .55, c = span * .724;
    const step = wing(0, a, h - .42, 1.04, ARCILLA);
    wing(a, b - a, h - .42, 1.64, TIERRA, -8, 2);
    wing(b, c - b, h, .24, ROJO, -9, 1);
    wing(c, span - c, h - .42, .51, ARCILLA);
    canopy(0, b, step, 1.04, VINO);
    add(a, 1.04, step - .44, b - a, .6, .155, VINO);
  } else if ((west && h >= 25) || (east && i === 1) || (north && i === 0)) {
    oficinas(span * (west ? .72 : .78), west ? TIERRA : ARENA, west ? HUESO : CAL);
  } else if (h < 12 && span > 14) {
    // Dos casas-taller con predios independientes, culata expuesta y viseras de lona.
    const a = span * (east ? .423 : .565);
    const step = wing(0, a, h - 1.58, .81, west ? TIERRA : OLIVA);
    const upper = wing(a, span - a, h, 1.09, east ? ROJO : ARENA);
    canopy(.13, a - .26, step, .81, west ? PETROLEO : MOSTAZA);
    canopy(a + .15, span - a - .3, upper, 1.09, east ? PETROLEO : VINO);
  } else if (side === 'salida' || north || west && i === 1) {
    const a = span * (north ? .67 : i % 2 ? .61 : .525);
    const step = wing(0, a, h, .87, [TIERRA, ARCILLA, ARENA, ROJO][i]);
    wing(a, span - a, h, 1.52, i % 2 ? HUESO : TIERRA, -8);
    canopy(.1, a - .2, step, .87, i % 2 ? PETROLEO : VINO);
  } else {
    const a = span * .325;
    wing(0, a, h, .23, east ? ROJO : PIZARRA, -9, 1);
    const step = wing(a, span - a, h - .55, .94, east ? HUESO : ARCILLA);
    canopy(a, span - a, step, .94, PIZARRA);
  }
  if (attic) {
    // Dentro de la altura reservada al antiguo cuarto de máquinas. Tres gajos
    // trapezoidales forman el depósito de agua con relieve en los costados.
    const u = span * .33, v = deep * .49;
    // El ala que sostiene el tanque puede tener una cornisa más baja.
    const roof = Math.min(...parts.filter(p => p.frontage[1] > 1).map(p => p.h));
    add(u, v, roof - .05, 2.9, 2.22, h + attic - roof - .1, i % 2 ? TIERRA : CAL, -10, 1);
    add(u - .11, v - .11, h + attic - .15, 3.12, 2.44, .15, PIZARRA, -10, 1);
    const base = h + attic - 1.32;
    if (base > roof) add(u + .45, v - 1.95, roof, 1.62, 1.83, base - roof, PIZARRA, -10, 1);
    for (const j of [-1, 0, 1]) {
      const offset = j < 0 ? 0 : j === 0 ? .41 : .99;
      add(u + .56, v - 1.84 + offset, base, 1.4, j ? .41 : .58, 1.24, [.09, .142, .194], -12, j);
    }
    add(u + .82, v - 1.58, base + 1.24, .88, .88, .08, ACERO, -10, 1);
  }
  return parts;
}

// instanceFrontage almacena oficio de la pieza, pisos, vanos y acabado. Las juntas y
// perfiles se filtran por la huella del píxel. No se consulta un atlas por apartamento.
export const PORTAL_GLSL = /* glsl */`
  vec3 portalFront(vec3 wall, vec3 n, float night, out vec3 glow) {
    glow = vec3(0.);
    float part = -vBlockFrontage.x;
    vec2 m = abs(n.x) > .5 ? vBlockMeters.zy : vBlockMeters.xy;
    float width = abs(n.x) > .5 ? vBlockSize.y : vBlockSize.x;
    float edge = min(m.x, width - m.x);
    vec2 aa = max(vec2(.001), .6 * fwidth(m));
    if (part > 9.5) {
      if (part < 10.5) {
        // Canto de concreto o de lámina. La cara inferior toma el rebote del suelo.
        float bevel = smoothstep(vBlockHeight - .055 - aa.y, vBlockHeight + aa.y, m.y);
        if (vBlockFrontage.z > .5) wall = mix(wall, vec3(.77, .72, .61), facadeBand(m.y, .027, .085, aa.y));
        return wall * (.83 + .16 * bevel + .39 * min(0., n.y));
      }
      if (part < 11.5) {
        float x = m.x * max(1., floor(width / .92)) / width;
        float bar = 1. - smoothstep(.014, .032 + aa.x, min(fract(x), 1. - fract(x)));
        float shine = .64 + .51 * m.y + .22 * vBlockFrontage.y * smoothstep(.1, .7, fract(x + m.y * .25));
        return mix(wall * shine, vec3(.063, .079, .077), bar + (1. - bar) * step(.91, m.y));
      }
      if (part < 12.5) {
        float band = facadeBand(fract(m.y * 3.2), .21, .37, aa.y * 3.2);
        return wall * (.88 + .21 * n.y - .41 * band);
      }
      return wall * (.67 + .45 * m.y + .59 * blockHash(floor(m * 13.)));
    }

    float office = float(abs(part - 7.) < .5);
    // El cuerpo llega hasta la cubierta para cerrar el fondo y la cornisa se
    // prolonga hacia la calle con el intradós visible desde el andén.
    if (vBlockHeight - m.y < .28) return mix(vec3(.674, .66, .598), vec3(.142, .168, .184), office);
    float gallery = float(abs(part - 8.) < .5 && n.z < -.5);
    float stairs = float(part > 8.5 && n.z < -.5);
    float bays = abs(n.x) > .5 ? max(1., floor(width / 3.54 + .5)) : vBlockFrontage.z;
    vec2 freq = vec2(bays / width, vBlockFrontage.y / (vBlockHeight - .28));
    vec2 cell = m * freq, f = fract(cell), id = floor(cell), dd = aa * freq;
    float nearDetail = 1. - smoothstep(.046, .213, max(dd.x, dd.y));
    float seed = vBlockSeed * 67. + n.x * 12.;
    float room = blockHash(id + seed), shade = blockHash(id + seed + 11.41);
    float ground = 1. - step(.5, id.y);
    float plaster = float(part < 6.5 && vBlockFrontage.w < .5) * (1. - ground);
    float patio = max(gallery, ground);
    float opening = mix(mix(.304 + .049 * plaster, .482, office), .407, patio) - stairs * .151;
    float top = mix(.802, .864, office) - .052 * ground;
    float sill = mix(.298 - office * .124 - stairs * .161 + plaster * .04, .065, patio);
    float dx = abs(f.x - .5);
    float paneX = 1. - smoothstep(opening - dd.x, opening + dd.x, dx);
    float pane = paneX * facadeBand(f.y, sill, top, dd.y);
    float reveal = (1. - smoothstep(opening + .03 - dd.x, opening + .03 + dd.x, dx))
      * facadeBand(f.y, sill - .038, top + .032, dd.y);
    float ledge = facadeBand(f.y, sill - .071, sill - .036, dd.y) * paneX;
    float shadow = 1. - smoothstep(.0, .11 + dd.y, sill - .055 - f.y);

    vec3 masonry = wall;
    if (vBlockFrontage.w > .5) {
      vec2 units = m * vec2(3.52, 9.03);
      units.x += .5 * mod(floor(units.y), 2.);
      vec2 mortar = min(fract(units), 1. - fract(units));
      vec2 joint = 1. - smoothstep(vec2(.01), vec2(.039, .074) + aa * vec2(3.52, 9.03), mortar);
      float bond = 1. - smoothstep(.021, .079, aa.y);
      float rough = blockHash(floor(units));
      masonry *= 1. + (rough - .5) * .29 * bond;
      masonry += vec3(.128, .147, .122) * max(joint.x, joint.y) * bond;
    }
    // Oclusión de jambas, vuelo del balcón y visera de la tienda.
    float lintelShade = smoothstep(.78 - .29 * max(patio, stairs), 1., f.y);
    masonry *= 1. - (.18 * paneX * shadow + .4 * lintelShade + .23 * gallery) * nearDetail;
    masonry = mix(masonry, vec3(.679, .619, .535), ledge * .92 * nearDetail);
    vec3 trim = mix(vec3(.133, .139, .144), vec3(.611, .608, .57), plaster);
    masonry = mix(masonry, trim, reveal);

    // Paños corredizos de los apartamentos, carpintería de tres hojas sobre el
    // pañete y vidrio repartido de los descansos. Los perfiles siguen al edificio.
    vec2 uv = vec2(.5 + (f.x - .5) / (opening * 2.), (f.y - sill) / (top - sill));
    float rail = facadeBand(uv.y, .732, .764, dd.y * 1.85) * (1. - max(plaster, gallery));
    rail = max(rail, stairs * facadeBand(uv.y, .345, .378, dd.y * 1.5));
    float post = .175 * opening * plaster * 2.;
    float mullion = facadeBand(dx, post - .011, post + .011, dd.x) * (1. - stairs);
    float frame = max(rail, mullion) * nearDetail;
    // El reflejo gana cielo en pisos altos. Las dos hojas de cada cortina se
    // abren a distinto ancho, con independencia de si hay alguien en casa.
    float elevation = min(1., m.y * .051);
    float reflection = smoothstep(.15, .87, uv.y + .09 * uv.x + .41 * elevation + .28 * shade - .37);
    vec3 glass = mix(vec3(.127, .16, .176), vec3(.305, .39, .443), reflection);
    glass *= .68 + .42 * room + .15 * office;
    glass = mix(glass, vec3(.314, .394, .395), stairs * .45);
    float draw = fract(room * 3.71 + shade);
    float gap = .034 + .56 * draw;
    float drape = smoothstep(gap - .025, gap + .025, abs(uv.x - (.391 + .22 * shade)));
    float blinds = smoothstep(.98 - draw * .84, 1.02 - draw * .84, uv.y);
    float slats = max(office, step(.72, shade));
    float closed = mix(drape, blinds, slats) * (1. - max(ground, stairs));
    float fold = sin(mix(m.x, m.y, max(slats, ground)) * 41.) * (1. - smoothstep(.015, .055, max(aa.x, aa.y)));
    vec3 linen = mix(vec3(.507, .396, .291), vec3(.791, .768, .718), shade);
    glass = mix(glass, linen * (.85 + .16 * fold), closed * .84);
    float open = ground * max(stairs, step(.38, room));
    float shutter = ground - open;
    // La cortina metálica enrollable baja por delante del parteluz del local.
    glass = mix(glass, vec3(.384, .387, .371) * (.87 + .16 * fold), shutter);
    frame *= 1. - shutter;
    glass *= .64 + .36 * smoothstep(.0, .1, min(1. - uv.y, uv.x));
    glass = mix(glass, trim * .9, frame);
    float cover = mix(.32, pane, nearDetail);
    vec3 color = mix(masonry, glass, cover);
    color = mix(vec3(.142, .168, .184), color, smoothstep(.43 - aa.y, .43 + aa.y, m.y));
    color *= (.73 + .27 * smoothstep(.01, .56, edge)) * (.66 + .34 * smoothstep(.12, 4.1, m.y));

    float occupied = max(open, step(.607 + .135 * office, room)) * (1. - shutter);
    vec3 bulb = mix(vec3(1., .563, .246), vec3(.92, .872, .665), max(max(office, stairs), step(.738, shade)));
    float lamp = (.51 + .38 * shade) * (1. - frame) * (.96 - closed * (.41 + .09 * fold));
    glow = bulb * (night * occupied * lamp * cover * (.68 + .38 * smoothstep(.07, .8, uv.y)));
    return color;
  }
`;
