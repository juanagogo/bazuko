// Patio de maniobras de Bogotá. Frente del carro hacia -Z, calzada libre entre las caras interiores del concreto.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createUrbanTree } from '../world/bogota/UrbanTrees.js';
import { StreetBatch, WireBatch, tint } from '../world/bogota/StreetBatch.js';
import { asphalt, brick, BRICK_TILE, concrete, rng } from '../world/bogota/textures.js';
import { paintAtlas, wornUv, glowTexture } from '../world/bogota/textures-calle.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { PISTA } from './frenadaPrecision.js';

const { control: CONTROL, meta: META, fondo: FRENTE, cierre: ATRAS, espesor } = PISTA;
const MITAD = PISTA.ancho / 2, CENTRO = (FRENTE + ATRAS) / 2, LARGO = ATRAS - FRENTE, LADOS = [-1, 1];
const UV = [0, 0, 1, 1], BLANCO = [1, 1, 1], MARFIL = '#f5f0d9', ORO = '#ffbd14', HIERRO = '#303b40';

// Los rótulos comparten una lámina. Si la fuente sigue cargando, el repintado conserva el mismo desgaste.
function letreros() {
  const c = globalThis.document?.createElement?.('canvas');
  if (c) c.width = c.height = 1024;
  const ctx = c?.getContext?.('2d'), mapa = ctx ? new THREE.CanvasTexture(c) : new THREE.Texture();
  mapa.colorSpace = THREE.SRGBColorSpace;
  mapa.anisotropy = 8;
  const uv = {};
  const pintar = () => {
    const desgaste = rng(610);
    function placa(id, x, y, w, h, fondo, tinta, lineas) {
      uv[id] = [(x + 1) / 1024, 1 - (y + h - 1) / 1024, (x + w - 1) / 1024, 1 - (y + 1) / 1024];
      if (!ctx) return;
      ctx.save(); ctx.translate(x, y);
      ctx.fillStyle = fondo; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = tinta; ctx.lineWidth = Math.max(3, h * .018);
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const [texto, centro, alto, ancho = .88, color = tinta] of lineas) {
        ctx.fillStyle = color;
        ctx.font = '800 ' + Math.round(h * alto) + 'px "Dios Le Pague", sans-serif';
        ctx.fillText(texto, w / 2, h * centro, w * ancho);
      }
      if (id === 'pare') for (const lado of LADOS) {
        ctx.save(); ctx.translate(lado < 0 ? 0 : w, 0); ctx.scale(-lado, 1);
        ctx.lineWidth = 27; ctx.strokeStyle = ORO;
        for (const u of [48, 124]) {
          ctx.beginPath(); ctx.moveTo(u, 46); ctx.lineTo(u + 60, 121); ctx.lineTo(u, 196); ctx.stroke();
        }
        ctx.restore();
      }
      for (let i = 0; i < w * h / 170; i++) {
        ctx.fillStyle = desgaste() < .55 ? 'rgba(38,27,18,.18)' : 'rgba(255,247,220,.18)';
        ctx.fillRect(desgaste() * (w - 4), desgaste() * (h - 2), 4 * desgaste(), 2 * desgaste());
      }
      ctx.fillStyle = '#5f574b';
      for (const u of [18, w - 18]) for (const v of [18, h - 18]) {
        ctx.beginPath(); ctx.arc(u, v, 3.5, 0, 2 * Math.PI); ctx.fill();
      }
      ctx.restore();
    }
    placa('pare', 0, 0, 1024, 244, '#b32218', MARFIL, [['PARE', .37, .76, .55], ['EN LA RAYA, SUMERCÉ', .81, .215, .59]]);
    placa('control', 0, 248, 336, 368, '#075358', MARFIL,
      [['MÍNIMO', .17, .17], [Math.round(PISTA.minima * 3.6), .51, .6], ['km/h', .84, .18]]);
    for (const [i, m] of [40, 30, 20, 10, 5].entries()) {
      // El metraje siempre corresponde a la amarilla. El tablero del carro primero mide hasta la blanca.
      placa(m, 340 + i % 3 * 228, 248 + Math.floor(i / 3) * 118, 224, 114, '#253139', '#ffd14b', [[m + ' m', .52, .69]]);
    }
    placa('patio', 340, 485, 680, 131, '#efb731', '#201b15', [['PATIO 07    BOGOTÁ D. C.', .52, .72]]);
    placa('taller', 0, 620, 510, 150, '#eee1bd', '#8d211b', [['TALLER DE FRENOS', .33, .43], ['DON QUIETO', .71, .44]]);
    placa('montallantas', 514, 620, 510, 150, '#1c4146', MARFIL, [['MONTALLANTAS', .34, .43], ['LA ÚLTIMA VUELTA', .73, .39]]);
    placa('bodega', 0, 774, 510, 150, '#235675', MARFIL, [['BODEGAS DEL SUR', .53, .7]]);
    placa('aviso', 514, 774, 510, 150, '#e6c063', '#2c271f', [['¡PILAS!', .32, .48], ['CARROS EN PRÁCTICA', .72, .37]]);
    mapa.needsUpdate = true;
  };
  pintar();
  let vigente = true;
  mapa.addEventListener('dispose', () => { vigente = false; });
  const fuente = '800 100px "Dios Le Pague"';
  if (ctx && document.fonts && !document.fonts.check(fuente)) {
    document.fonts.load(fuente).then(() => { if (vigente) pintar(); }, () => {});
  }
  return { mapa, uv };
}

// Marco vertical. El ángulo cero mira al conductor que llega desde +Z.
function panel(lote, x, y, z, w, h, angulo, uv, color = BLANCO) {
  const c = Math.cos(angulo), s = Math.sin(angulo), a = c * w / 2, b = s * w / 2;
  lote.quad([x - a, y, z + b], [x + a, y, z - b], [x + a, y + h, z - b], [x - a, y + h, z + b],
    [s, 0, c], uv, color);
}

function demarcar({ piso, pintura, uv, azar }) {
  const calzada = (x, ancho, tono) => piso.decal(x, 0, CENTRO, ancho, LARGO, 0,
    [(x - ancho / 2) / 9, 0, (x + ancho / 2) / 9, LARGO / 9], tint(tono));
  calzada(0, 6.2, '#eeeae3');
  const raya = (x, z, largo, ancho, tono, alfa, giro = 0) => pintura.decal(x, .004, z, largo, ancho,
    giro, wornUv(largo, ancho, azar(), azar()), [...tint(tono), alfa]);
  for (const s of LADOS) {
    calzada(s * (3.1 + MITAD) / 2, MITAD - 3.1, '#dcd6c7');
    for (let z = -26; z <= 29; z += 8) raya(s * 3.1, z, 7.97, .14, MARFIL, .86, Math.PI / 2);
    // La regla de la orilla mide desde la línea amarilla, incluso antes del control.
    for (let m = 2; m <= 54; m++) {
      const z = META + m;
      if (Math.abs(z - CONTROL) < 1) continue;
      const ancho = m % 5 ? .32 : .98;
      raya(s * (3.21 + ancho / 2), z, ancho, m % 5 ? .07 : .135, MARFIL, .78);
    }
    for (let z = -29; z <= 36; z += 3) {
      if (Math.abs(z - CONTROL) < 1.7 || Math.abs(z - META) < 2.8) continue;
      raya(s * 5.65, z, 2.05, .18, MARFIL, .43, s * .74);
    }
    for (let z = -27; z <= 35; z += 9) pintura.decal(s * 6.54, .005, z, .94, .42, Math.PI / 2, uv.grate, BLANCO);
    for (let i = 0; i < 18; i++) {
      const tipo = ['oil', 'patch', 'crack', 'crack2'][i % 4];
      pintura.decal(s * (1.4 + azar() * 4.7), .002, azar() * 62 - 28, .9 + azar() * 2.4,
        i % 4 < 2 ? 1.4 : .48, azar() * Math.PI, uv[tipo], [1, 1, 1, .68]);
    }
    for (const z of [25, 14, 3]) pintura.decal(s * 2.32, .004, z, .78, 2.24, 0, uv.arrow, [...tint(MARFIL), .84]);
    for (const z of [CONTROL - .23, CONTROL + .23]) raya(s * MITAD / 2, z, MITAD, .24, '#ffffff', 1);
    raya(s * MITAD / 2, META, MITAD, 2 * PISTA.margen, '#e39319', .28);
    for (let i = 0; i < 6; i++) raya(s * (3.61 + i * .5), META, 2.4, .19, ORO, .65, -s * 1.21);
    raya(s * MITAD / 2, META, MITAD, .22, '#ffca0e', 1);
  }
}

function barreras({ muro, piezas, rotulos, letras, pintura, azar }) {
  // Dejar detrás del concreto espacio para ambas cámaras, incluso al tocar el tope.
  const parada = FRENTE - 4.6, entrada = ATRAS + 7.8;
  function aviso(id, x, y, z, w, h, giro = 0) {
    piezas.box(x, y, z, w + .08, h, .13, giro, UV, tint(HIERRO));
    panel(rotulos, x + Math.sin(giro) * .07, y, z + Math.cos(giro) * .07, w, h, giro, letras[id]);
  }
  const ancho = PISTA.ancho + 2 * espesor;
  for (const z of [FRENTE - espesor / 2, ATRAS + espesor / 2]) {
    muro.box(0, 0, z, ancho, 1, espesor, 0, [0, 0, ancho / 3, .36], BLANCO, .44);
  }
  for (const s of LADOS) {
    const x = s * (MITAD + espesor / 2);
    muro.box(x, 0, CENTRO, LARGO, 1, espesor, Math.PI / 2, [0, 0, LARGO / 3, .36], BLANCO, .44);
    for (let z = FRENTE + 3; z < ATRAS; z += 3) {
      panel(pintura, s * (MITAD - .005), .01, z, .03, .98, -s * Math.PI / 2, wornUv(.03, 1, .2, .3), [.05, .05, .05, .8]);
      piezas.box(x, 1, z, .22, .055, .09, 0, UV, tint('#c48726'));
      panel(pintura, s * (MITAD - .007), .6, z - .4, .55, .18, -s * Math.PI / 2,
        wornUv(.55, .18, azar(), azar()), [...tint(MARFIL), .82]);
    }
    for (const m of [40, 30, 20, 10, 5]) {
      const z = META + m, base = m === 5 ? 2.12 : 1.14;
      piezas.box(s * 7.96, 0, z, .09, base + .51, .09, 0, UV, tint(HIERRO));
      aviso(m, s * 7.96, base, z, 1.65, .84, -s * .37);
    }
    for (const dx of [-.87, .87]) piezas.box(s * 8.69 + dx, 0, CONTROL + dx * s * .21,
      .13, 4.24, .13, 0, UV, tint('#757b73'));
    aviso('control', s * 8.69, 1.95, CONTROL, 2.87, 3.14, -s * .21);
    for (const [z, tono, largo] of [[CONTROL, '#29827e', 1.35], [META, ORO, 2 * PISTA.margen]]) {
      panel(pintura, s * (MITAD - .009), .14, z, largo, .83, -s * Math.PI / 2,
        wornUv(largo, .83, azar(), azar()), tint(tono));
      piezas.box(x, 1, z, .145, 1.82, .14, 0, UV, tint(tono));
      for (let i = 0; i < 4; i++) piezas.box(x, 1.08 + i * .42, z, .16, .15, .16, 0, UV, tint(HIERRO));
    }
    piezas.box(s * 3.4, 0, parada - .1, .19, 3.13, .2, 0, UV, tint(HIERRO));
    piezas.box(s * 2.9, 0, entrada + .1, .16, 2.61, .16, 0, UV, tint(HIERRO));
  }
  aviso('pare', 0, 1.25, parada, 9.65, 2.3);
  aviso('patio', 0, 1.37, entrada, 8.24, 1.59, Math.PI);
  // Franjas inclinadas sobre el tope de fondo. La lámina queda al ras de su cara interior.
  panel(pintura, 0, .08, FRENTE + .006, PISTA.ancho, .84, 0, wornUv(10, .84, .1, .5), tint('#211f20'));
  for (const s of LADOS) for (let i = 0; i < 8; i++) {
    const x = s * (.75 + i * .81), z = FRENTE + .009;
    pintura.quad([x - .22, .08, z], [x + .22, .08, z], [x + .22 - s * .49, .92, z],
      [x - .22 - s * .49, .92, z], [0, 0, 1], wornUv(.46, .85, azar(), azar()), tint(ORO));
  }
}

function bodega({ fachadas, piezas, rotulos, letras, ventanas, azar }, x, z, giro, w, h, aviso) {
  const c = Math.cos(giro), s = Math.sin(giro);
  const punto = (u, n) => [x + u * c + n * s, z - u * s + n * c];
  function pieza(u, y, n, ancho, alto, fondo, color) {
    const [px, pz] = punto(u, n);
    piezas.box(px, y, pz, ancho, alto, fondo, giro, UV, tint(color));
  }
  const [cx, cz] = punto(0, -5), matiz = azar() > .5 ? '#ecd5bf' : '#c7bab3';
  fachadas.box(cx, 0, cz, w, h, 10, giro, [0, 0, w / BRICK_TILE.w, h / BRICK_TILE.h], tint(matiz));
  pieza(0, h, -4.86, w + .55, .25, 10.96, HIERRO);
  pieza(0, .02, .03, w, .84, .1, '#847d70');
  for (let i = -2; i <= 2; i++) pieza(i * (w - .32) / 4, 0, .04, .29, h, .23, '#b2aca1');
  const color = ['#6d8580', '#7c4436', '#637483', '#3e6366'][Math.floor(azar() * 4)];
  for (const lado of LADOS) {
    const u = lado * w / 8;
    pieza(u, 0, .10, w * .225, 3.45, .13, color);
    for (let i = 1; i < 17; i++) pieza(u, .2 * i, .17, w * .22, .032, .04, HIERRO);
    pieza(u, 3.47, .38, w * .24, .14, .9, '#455353');
  }
  // Ventanería industrial corrida bajo el alero, con algunos paños encendidos al cerrar el día.
  const hueco = (w - .84) / 20;
  pieza(0, h - 1.77, .13, w - .5, 1.38, .1, HIERRO);
  for (let i = 0; i < 20; i++) {
    const [px, pz] = punto((i - 9.5) * hueco, .19);
    const encendido = azar() < .33;
    panel(encendido ? ventanas : piezas, px, h - 1.7, pz, hueco - .075, 1.23, giro, UV,
      encendido ? tint('#ffd494', .55 + .45 * azar()) : tint('#7d9295', .4 + azar() * .55));
  }
  pieza(0, h - 1.13, .215, w - .4, .07, .055, HIERRO);
  if (aviso) {
    const [px, pz] = punto(0, .24);
    panel(rotulos, px, 3.82, pz, 5.88, 1.72, giro, letras[aviso]);
  }
  const [tx, tz] = punto(w * .29, -2.2);
  piezas.cylinder(tx, h + .25, tz, .89, .8, 1.36, 12, UV, tint('#324752'));
  piezas.cylinder(tx, h + 1.61, tz, .86, .58, .18, 12, UV, tint(HIERRO));
  pieza(-w * .3, h + .25, -2.3, 3, .86, 1.68, '#a4a399');
}

function ciudad(lotes, raiz) {
  const { piezas, fondo, ventanas, azar, cables } = lotes;
  const avisos = ['taller', 'montallantas', 'bodega', 'aviso'];
  for (const s of LADOS) {
    for (let i = 0; i < 3; i++) bodega(lotes, s * (15 + azar() * 3), -26 + 28 * i,
      -s * Math.PI / 2, 21 + azar() * 4, 7.6 + azar() * 2, avisos[i + (s > 0 ? 1 : 0)]);
    bodega(lotes, s * 19, -44 - azar() * 4, 0, 23, 8.7, s > 0 ? 'taller' : 'bodega');
    bodega(lotes, s * 14, 49, Math.PI, 26, 7.9, null);
    // Malla de cerramiento, portones y acometidas eléctricas más allá del muro de seguridad.
    const x = s * 10.95;
    for (let z = -36; z <= 44; z += 4) {
      piezas.cylinder(x, 0, z, .06, .06, 2.86, 6, UV, tint('#626b69'));
      if (z === 44 || z === -28 || z === 0 || z === 28) continue;
      for (const y of [.14, 2.75]) piezas.box(x, y, z + 2, .065, .065, 4, 0, UV, tint(HIERRO));
      for (let i = 1; i < 16; i++) piezas.box(x, .18, z + i / 4, .028, 2.58, .028, 0, UV, tint(HIERRO));
    }
    for (let z = -34; z <= 38; z += 18) {
      piezas.cylinder(x, 0, z, .15, .087, 8.45, 8, UV, tint('#aaa592'));
      piezas.box(x, 8.02, z, 1.92, .12, .12, 0, UV, tint(HIERRO));
      for (const d of [-.8, .43, .8]) {
        piezas.cylinder(x + d, 8.13, z, .08, .1, .21, 6, UV, tint('#b6b19b'));
        if (z < 38) cables.span([x + d, 8.34, z], [x + d, 8.34, z + 18], .58 + azar() * .7);
      }
    }
  }
  // En las bocacalles se ve la segunda fila de edificios y, encima, la silueta de los cerros.
  for (let i = 0; i < 40; i++) {
    const angulo = i * Math.PI / 20, c = Math.cos(angulo), s = Math.sin(angulo), r = 76 + azar() * 22;
    const x = -r * s, z = -r * c, h = 6 + azar() ** 2 * 24, w = 8 + azar() * 8;
    fondo.box(x, 0, z, w, h, 10, angulo, UV, tint(i % 3 ? '#927568' : '#869091', .6 + azar() * .4));
    fondo.box(x, h, z, w * .42, 1.7, 4, angulo, UV, tint('#818482'));
    for (let y = 2; y < h - 1.6; y += 3) for (let a = -2; a <= 2; a++) {
      const u = a * w * .18, luz = azar() < .23;
      panel(luz ? ventanas : fondo, x + u * c + s * 5.05, y, z - u * s + c * 5.05, w * .114, 1.44, angulo,
        UV, luz ? tint('#ffcb8b', .35 + azar() * .55) : tint('#394853'));
    }
  }
  let anterior, primero;
  for (let i = 0; i <= 144; i++) {
    const a = i * Math.PI / 72, c = Math.cos(a), s = Math.sin(a);
    const h = 18 + Math.cos(3 * a + .2) * 6 + Math.sin(7 * a) * 3 + azar() * 2;
    const bajo = [-95 * s, -.2, -95 * c], alto = i === 144 ? primero : [-125 * s, h, -125 * c];
    primero ??= alto;
    if (anterior) fondo.quad(bajo, anterior.bajo, anterior.alto, alto, [s, .7, c], UV,
      [tint('#43545b'), tint('#43545b'), tint('#68796d'), tint('#68796d')]);
    anterior = { bajo, alto };
  }
  // Troncos y follaje comparten los materiales del barrio. Solo las dos geometrías resultantes son del patio.
  const arboles = new Map();
  for (const [x, z] of [[12.8, 17], [-13.2, 9], [13, -16], [-13, -21], [8, -38], [-9, -39], [-7, 44]]) {
    const arbol = createUrbanTree(1.2 + azar() * .48, { seed: 21 * x + z, species: x > 0 ? 'urapan' : 'eucalipto' });
    arbol.position.set(x, 0, z);
    arbol.updateMatrixWorld();
    arbol.traverse(m => {
      if (!m.isMesh) return;
      if (!arboles.has(m.material)) arboles.set(m.material, { base: m, geos: [] });
      arboles.get(m.material).geos.push(m.geometry.applyMatrix4(m.matrixWorld));
    });
  }
  for (const [material, { base, geos }] of arboles) {
    const m = new THREE.Mesh(mergeGeometries(geos), material);
    m.name = base.name; m.customDepthMaterial = base.customDepthMaterial;
    m.castShadow = m.receiveShadow = true;
    raiz.add(m);
    for (const g of geos) g.dispose();
  }
}

function reflectores({ piezas, focos, resplandor }, raiz) {
  const luces = [];
  for (const [s, z] of [[-1, 25], [1, 11], [-1, -8.7], [1, -22]]) {
    const x = s * 8.33, frente = s * 7.43;
    piezas.cylinder(x, 0, z, .16, .095, 8.6, 9, UV, tint('#89867b'));
    piezas.box(x, 0, z, .5, .61, .5, 0, UV, tint('#a9a393'));
    piezas.box(s * 7.9, 8.48, z, 1.06, .16, .16, 0, UV, tint(HIERRO));
    piezas.box(frente, 8.35, z, .16, .15, 2.1, 0, UV, tint(HIERRO));
    const color = s < 0 ? '#ffe0a5' : '#e0f2ff';
    for (const d of [-.73, 0, .73]) {
      piezas.box(frente, 8.04, z + d, .37, .57, .66, 0, UV, tint('#303739'));
      panel(focos, frente - s * .19, 8.08, z + d, .56, .43, -s * Math.PI / 2, UV, tint(color));
    }
    panel(resplandor, frente - s * .23, 6.68, z, 4.8, 3.3, -s * Math.PI / 2, UV, tint(color));
    const foco = new THREE.SpotLight(color, 0, 25, .9, .82);
    foco.position.set(frente - s * .23, 8.16, z);
    foco.target.position.set(-s * .5, 0, z - 1.4);
    raiz.add(foco, foco.target);
    luces.push(foco);
  }
  return luces;
}

/** Se llama solo desde la sala de frenada. La hora del cielo y el sol la fija Sala.setHour. */
export function montarPista(sala) {
  return withVisualRandom(() => {
    const raiz = new THREE.Group(), lotes = [], propios = new Set();
    raiz.name = 'Patio 07 · Práctica de frenada';
    // El patio completo cabe en un sector. No se repiten las llamadas a ambos lados del origen.
    function lote(name, opciones, extra = {}) {
      const material = opciones.isMaterial ? opciones : new THREE.MeshStandardMaterial({ vertexColors: true, ...opciones });
      const grupo = new StreetBatch({ name, material, chunkSize: Infinity, ...extra });
      lotes.push(grupo);
      return grupo;
    }
    function superficie(mapas) {
      for (const t of Object.values(mapas)) propios.add(t);
      return mapas;
    }
    const { texture: atlas, uv } = paintAtlas(), { mapa, uv: letras } = letreros();
    propios.add(mapa);
    const piso = lote('Asfalto de la pista', { ...superficie(asphalt(219, 768)), bumpScale: .028 });
    const pintura = lote('Marcas de frenada', { map: atlas, transparent: true, depthWrite: false, roughness: .88,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, { alpha: true, renderOrder: -3 });
    const muro = lote('Barreras del patio', { ...superficie(concrete(42)), bumpScale: .022 }, { castShadow: true });
    const piezas = lote('Portones, postes y herrajes', { roughness: .76 }, { castShadow: true });
    const fachadas = lote('Bodegas de ladrillo', { ...superficie(brick(53)), bumpScale: .03 }, { castShadow: true });
    const rotulos = lote('Señales de entrenamiento', { map: mapa, emissiveMap: mapa, emissive: '#ffffff' });
    const ventanas = lote('Ventanas de las bodegas', new THREE.MeshBasicMaterial({ vertexColors: true }));
    const focos = lote('Lentes de los reflectores', new THREE.MeshBasicMaterial({ vertexColors: true }));
    const resplandor = lote('Resplandor del patio', new THREE.MeshBasicMaterial({ vertexColors: true, map: glowTexture(),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), { renderOrder: 2 });
    const fondo = lote('Cerros y edificios del barrio', { roughness: 1 }, { receiveShadow: false });
    const cables = new WireBatch(new THREE.LineBasicMaterial({ vertexColors: true }), 'Red eléctrica', Infinity);
    const partes = { piso, pintura, muro, fachadas, piezas, rotulos, fondo, focos, resplandor, ventanas,
      cables, letras, uv, azar: rng(130520) };
    muro.decal(0, -.034, 0, 350, 350, 0, [0, 0, 60, 60], tint('#b2aa97'));
    demarcar(partes);
    barreras(partes);
    ciudad(partes, raiz);
    const luces = reflectores(partes, raiz);
    lotes.push(cables);
    for (const grupo of lotes) grupo.finish(raiz);
    const ocultos = sala.scene.children.filter(obj => obj.visible && (obj === sala.ground || obj instanceof THREE.GridHelper));
    for (const obj of ocultos) obj.visible = false;
    sala.scene.add(raiz);

    let noche, mojada, cerrada = false;
    function mojar(mojado) {
      mojada = !!mojado;
      const asfalto = piso.material;
      asfalto.color.set(mojada ? '#b9bfc1' : '#ffffff');
      asfalto.roughness = mojada ? .38 : .93;
      asfalto.envMapIntensity = (mojada ? 1.32 : .5) * (noche ? .47 : 1);
      pintura.material.roughness = mojada ? .52 : .88;
      pintura.material.color.set(mojada ? '#dddeda' : '#ffffff');
    }
    function cambiarHora(hora) {
      noche = hora < 6 || hora >= 20;
      ventanas.material.color.set(noche ? '#fff6e4' : '#808990');
      focos.material.color.setScalar(noche ? 3.2 : .36);
      resplandor.material.visible = noche;
      resplandor.material.opacity = .38;
      rotulos.material.emissiveIntensity = noche ? .34 : .025;
      for (const luz of luces) {
        luz.visible = noche;
        luz.intensity = noche ? 370 : 0;
      }
      mojar(mojada);
    }
    function dispose() {
      if (cerrada) return;
      cerrada = true;
      raiz.removeFromParent();
      for (const obj of ocultos) obj.visible = true;
      raiz.traverse(m => m.geometry?.dispose());
      for (const grupo of lotes) grupo.material.dispose();
      for (const t of propios) t.dispose();
      for (const luz of luces) luz.dispose();
    }
    cambiarHora(sala.hour ?? 13);
    return { cambiarHora, mojar, dispose };
  });
}
