// Forro y cama del modelo terminado en metros locales. El escaneo conserva el
// exterior; los paños se cortan al sesgo de las paredes por la cara de dentro.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { withVisualRandom } from '../../world/bogota/VisualRandom.js';
import { azar } from './maqueta.js';

const LADO = 512;
const ZONAS = {
  cobija: [0, 0, 256, 320], funda: [0, 320, 256, 88],
  almohada: [0, 408, 128, 104], retazo: [128, 408, 128, 104],
  caja: [256, 0, 256, 208], panela: [256, 208, 256, 208],
  tabla: [256, 416, 128, 96], cinta: [384, 416, 64, 96], pita: [448, 416, 64, 96]
};

// Una hoja para los materiales cosidos y los cartones. Quedan márgenes
// entre recortes para que no se mezcle la tinta de dos piezas en perspectiva.
function atlas() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LADO;
  const c = canvas.getContext('2d');
  if (!c) return null;
  const r = azar(0x1874);
  const tinta = (color, x, y, w, h) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  function zona(nombre, color, pintar) {
    const [x, y, w, h] = ZONAS[nombre];
    c.save();
    c.translate(x, y);
    c.beginPath(); c.rect(0, 0, w, h); c.clip();
    tinta(color, 0, 0, w, h);
    pintar(w, h);
    // Fibras y pequeñas diferencias de tinte, no un relieve sobre todo el material.
    for (let i = 0; i < w * h / 29; i++) {
      tinta(r() < .5 ? '#2a191529' : '#fff1c23d', r() * w, r() * h, .7 + r() * 3, .4 + r());
    }
    c.restore();
  }
  function pespunte(w, h, d) {
    for (let i = 0; i < 2; i++) {
      const x = i ? w - d : d, y = i ? h - d : d;
      tinta('#28151477', x, d, 1.8, h - d * 2);
      tinta('#28151477', d, y, w - d * 2, 1.8);
      for (let j = d; j < h - d; j += 5) tinta('#f1ddae', x - .6, j, 1.4, 3);
      for (let j = d; j < w - d; j += 5) tinta('#f1ddae', j, y - .6, 3, 1.4);
    }
  }
  zona('cobija', '#973f34', (w, h) => {
    // Urdimbre de lana con franjas cruzadas azul petróleo, crudo y ocre.
    for (let eje = 0; eje < 2; eje++) {
      const raya = (p, ancho, color) => eje ? tinta(color, 0, p, w, ancho) : tinta(color, p, 0, ancho, h);
      for (let p = -8; p < h; p += 64) {
        raya(p, 23, '#163848b8');
        raya(p + 7, 3, '#171e37ab');
        raya(p + 13, 1.6, '#f8d49bcc');
        raya(p + 25, 1, '#2d17298c');
        raya(p + 28, 6, '#ebb66a99');
        raya(p + 36, 1, '#ffe5b3');
        raya(p + 46, 2, '#541a25bd');
      }
      for (let j = 0; j < h; j += 2) raya(j, .7, '#f5ddb327');
    }
    for (const x of [0, w - 13]) tinta('#673534', x, 0, 13, h);
    for (const y of [0, h - 12]) tinta('#673534', 0, y, w, 12);
    pespunte(w, h, 9);
  });
  zona('funda', '#d1bc99', (w, h) => {
    for (let i = -h; i < w; i += 12) for (let j = 0; j < h; j++) {
      tinta('#8b745e55', i + j, j, 1.3, 1); tinta('#fff2c383', i + h - j, j, 1.4, 1);
    }
    pespunte(w, h, 7);
  });
  zona('almohada', '#e1d6bc', (w, h) => {
    for (let i = 12; i < w; i += 12) {
      tinta('#6b9396', i, 0, 2, h); tinta('#7c918c', i + 4, 0, 1, h);
    }
    tinta('#ead9b3', 12, 0, 12, h);
    pespunte(w, h, 7);
  });
  zona('retazo', '#465e74', (w, h) => {
    for (let i = 0; i < w; i += 3) tinta('#101c3a39', i, 0, 1, h);
    tinta('#bb9453', 0, 16, w, 4); tinta('#cabf9a', 0, 22, w, 8);
    pespunte(w, h, 7);
  });
  for (const tipo of ['caja', 'panela']) zona(tipo, tipo === 'caja' ? '#b08b5d' : '#c7a272', (w, h) => {
    for (let i = 0; i < w; i += 4) tinta('#67482718', i, 0, 1, h);
    for (const j of [46, 153]) {
      tinta('#70462777', 0, j, w, 2.2); tinta('#fae5b785', 0, j + 2, w, 1.7);
    }
    tinta('#69422352', 120, 0, 3.7, h);
    tinta('#fbe3bc64', 124, 0, 2, h);
    tinta('#cea054bb', 112, 1, 22, 62);
    tinta('#f7d9999e', 113, 1, 1.6, 62);
    if (tipo === 'panela') {
      // La misma caja de panela que aparece al armar la pared.
      c.save(); c.translate(174, 112); c.rotate(-.066);
      c.textAlign = 'center'; c.fillStyle = '#76311da8';
      c.font = '900 18px Arial, sans-serif'; c.fillText('PANELA', 0, -3, 78);
      c.font = 'bold 14px Arial, sans-serif'; c.fillText('LA TULIA', 0, 14, 78);
      tinta('#76311da8', -40, -22, 80, 2.5); tinta('#76311da8', -40, 19, 80, 2.5);
      c.restore();
    }
    for (let j = 0; j < 6; j++) {
      const k = 1 - j / 6;
      tinta('#391d121d', 0, j * 3, w, 3); tinta('#351e1429', 0, h - 3 - j * 3, w, 3);
      tinta('#2f17102a', 0, 0, 16 * k, h); tinta('#4d29191f', w - 13 * k, 0, 13 * k, h);
    }
  });
  zona('tabla', '#775337', (w, h) => {
    for (let i = 0; i < 90; i++) tinta(r() > .5 ? '#351d123b' : '#c99b623f', r() * w - 15, r() * h, r() * 60, r() + .3);
  });
  zona('cinta', '#ab9872', (w, h) => {
    for (let i = 0; i < h; i += 3) tinta('#baa98a', 0, i, w, 1);
    tinta('#e5d69a88', 6, 0, 4, h);
  });
  zona('pita', '#ab915f', (w, h) => {
    for (let j = 0; j < h; j += 6) tinta('#54351764', 0, j, w, 2);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.name = 'Cobija y cartón del cambuche';
  return map;
}

// Paños continuos para los pliegues. Se conservan las normales suaves al
// pasar a triángulos sueltos para marcar los tramos de apoyo del personaje.
function geometria() {
  const partes = [];
  const poner = (g, zona, tono = 1, forma = null, invertida = false) => {
    const [x, y, w, h] = ZONAS[zona];
    const { position, uv } = g.attributes;
    const color = new THREE.BufferAttribute(new Float32Array(uv.count * 3), 3);
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = 1 - uv.getY(i);
      let k = tono;
      if (forma) {
        const [px, py, pz, luz = 1] = forma(u, v);
        position.setXYZ(i, px, py, pz);
        k *= luz;
      }
      uv.setXY(i, (x + 4 + u * (w - 8)) / LADO, 1 - (y + 4 + (invertida ? 1 - v : v) * (h - 8)) / LADO);
      color.setXYZ(i, k, k, k);
    }
    if (forma) g.computeVertexNormals();
    g.setAttribute('color', color);
    partes.push(g.toNonIndexed());
    g.dispose();
  };
  const pano = (nu, nv, zona, punto, tono = 1, invertida = false) =>
    poner(new THREE.PlaneGeometry(1, 1, nu, nv), zona, tono, punto, invertida);
  const vertices = () => partes.reduce((n, g) => n + g.attributes.position.count, 0);
  const madera = (x, y, z, w, h, d, tono) => poner(new THREE.BoxGeometry(w, h, d).translate(x, y, z), 'tabla', tono);
  const amarre = (a, b, radio) => {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), centro = p.clone().lerp(q, .5);
    const giro = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize());
    poner(new THREE.CylinderGeometry(radio, radio, p.distanceTo(q), 5, 1, true)
      .applyQuaternion(giro).translate(...centro.toArray()), 'pita');
  };
  const { sin, cos, PI } = Math;
  const curva = t => sin(PI * t);
  const cerca = t => Math.max(0, 1 - Math.abs(t));

  // Cajas abiertas a lo largo del acceso. Los últimos centímetros de la
  // solapa de entrada vuelven al piso del modelo, antes de llegar al patio.
  function suelo(x0, x1, z0, z1, y, sesgo, umbral = false) {
    pano(6, 5, 'caja', (u, v) => {
      const x = x0 + u * (x1 - x0) + v * sesgo;
      const z = z0 + v * (z1 - z0) - u * sesgo;
      const borde = Math.max(0, 1 - 6 * Math.min(u, 1 - u, v, 1 - v));
      const curvaPaso = umbral ? .057 * Math.max(0, v - .6) : 0;
      const h = y + .003 * sin(u * 15 + v * 6) * borde - curvaPaso;
      return [x, h, z, .77 - .33 * borde + .095 * cos(u * 9)];
    }, 1, sesgo > 0);
  }
  suelo(.42, 1.139, -1.012, -.334, .074, .021);
  suelo(.432, 1.134, -.382, .234, .083, -.034);
  suelo(-.638, .15, .127, .564, .073, .013);
  suelo(-.028, 1.102, .172, .647, .092, .026);
  suelo(.018, 1.082, .584, .934, .082, -.019, true);

  // Cubrecolchón a la medida del bulto. El extremo de la cabeza mira a −X.
  const sabana = (u, v) => {
    const x = -1.13 + 1.6 * u, z = -.959 + 1.109 * v;
    const orilla = Math.max(0, 1 - 12 * Math.min(u, 1 - u, v, 1 - v));
    const pliegue = .002 * sin(v * 37 + u * 5) + .001 * cos(u * 57 - v);
    return [x, .311 + pliegue - .019 * orilla, z, .92 - orilla * .18 - .35 * cerca((x + .89) / .3) * cerca((z + .48) / .41)];
  };
  pano(16, 12, 'funda', sabana);
  for (const lado of [0, 1]) pano(10, 2, 'funda', (u, v) => {
    const [x, y, z] = sabana(lado, u);
    return [x, y - .202 * v, z, 1 - v * .68];
  });
  pano(16, 3, 'funda', (u, v) => {
    const [x, y, z] = sabana(u, 1);
    return [x, y - .21 * v, z + .006 * curva(v), 1 - v * .67];
  });

  // La cobija cae por los dos bordes expuestos. Un doblez estrecho en la
  // cabecera deja la zona de apoyo de la cadera y los talones casi plana.
  pano(20, 21, 'cobija', (u, v) => {
    const i = u * 20, j = v * 21;
    const pie = Math.max(0, i - 17) / 3, vuelo = Math.max(0, j - 18) / 3;
    const a = Math.min(1, i / 17), b = Math.min(1, j / 18);
    const x = -.56 + a * 1.036 + .017 * sin(b * 5 + .6) * (1 - a);
    const z = -.958 + 1.119 * b;
    const pliegue = .0025 * sin(u * 32 + v * 7) + .002 * cos(v * 31 + u * 15);
    const caida = Math.max(pie, vuelo), ondula = sin(24 * u + 13 * v);
    const alto = .318 + pliegue + .004 * cerca(i - 1) - caida * (.144 + .023 * ondula);
    const k = .95 + .052 * sin(37 * u - 8 * v) - .24 * caida + .118 * ondula * caida;
    return [x + pie * (.019 + .007 * ondula), alto, z + vuelo * (.033 + .006 * ondula), k];
  });
  const finCama = vertices();

  // Almohada con cuatro puntas, pespunte y el hueco de la nuca. Se comprime
  // en el centro y conserva el relleno a ambos lados de la cara.
  pano(12, 14, 'almohada', (u, v) => {
    const a = u - .5, b = v - .5, lleno = curva(u) * curva(v);
    const x = -.887 + a * .43 + .038 * b, z = -.48 + b * .664 - .024 * a;
    const altura = .309 + .098 * Math.pow(Math.max(0, lleno), .46)
      - .051 * cerca(a / .42) * cerca(b / .28) + .006 * sin(v * 20 + u * 6);
    return [x, altura, z, .88 + .09 * sin(11 * u + v) - .19 * (1 - lleno)];
  });

  // El bastidor tapa la cara del colchón bajo el vuelo corto de la cobija.
  madera(-1.203, .244, -.39, .156, .121, 1.134, .79);
  madera(-.35, .238, -.987, 1.61, .146, .078, .91);
  madera(-.324, .127, .156, 1.638, .111, .031, .78);
  madera(.505, .099, -.391, .112, .067, 1.136, .72);
  madera(.49, .15, -.392, .085, .035, 1.126, .93);
  const finBajo = vertices();

  // Cartones solapados. La pequeña comba y los pliegues siguen cada pared,
  // sin cerrar la entrada ni añadir un cielo raso por debajo de la lona.
  function carton(a, b, altoA, altoB, variante = 0, relieve = .015) {
    const [x0, z0] = a, dx = b[0] - x0, dz = b[1] - z0, l = Math.hypot(dx, dz);
    const nx = -dz / l, nz = dx / l;
    pano(6, 5, variante === 1 ? 'panela' : 'caja', (u, v) => {
      const altura = altoA + u * (altoB - altoA) - .021 * curva(u);
      const k = relieve * (curva(u) * sin(4 * v + variante) - .41 * sin(3 * PI * u));
      return [x0 + dx * u + nx * k, altura * (1 - v) + .08 * v, z0 + dz * u + nz * k,
        .98 - .38 * v * v - .12 * (1 - curva(u)) + .07 * sin(u * 11 + variante)];
    }, variante % 2 ? 1 : .86, variante === 2 || variante === 3);
  }
  // Fondo, cabecera y costado de la cama. Los cortes bajos siguen la pendiente del techo.
  carton([-1.31, -.82], [-.97, -1.002], 1.345, 1.461);
  carton([-1.02, -.985], [-.12, -.998], 1.475, 1.548, 1);
  carton([-.16, -1.012], [.65, -1.018], 1.495, 1.478, 2);
  carton([.609, -.99], [1.099, -.883], 1.479, 1.316, 3);
  carton([-1.275, .343], [-1.296, -.309], 1.347, 1.32, 2);
  carton([-1.271, -.274], [-1.28, -.86], 1.322, 1.353, 3);
  carton([1.091, -.934], [1.143, -.278], 1.306, 1.501, 0);
  carton([1.125, -.31], [1.055, .121], 1.487, 1.694, 3, .008);
  carton([1.052, .081], [1.073, .44], 1.698, 1.757, 2, .008);
  carton([.006, .526], [-.538, .505], 1.226, 1.25, 3);
  carton([-.509, .483], [-1.162, .477], 1.25, 1.251, 2, .008);
  carton([-1.137, .461], [-1.293, .229], 1.247, 1.206, 0);

  // Las tiras de cinta, el cordel y los retazos se apoyan en el reverso del cartón.
  function cinta(x, y, z, dx, dy, dz) {
    pano(1, 3, 'cinta', (u, v) => [x + dx * v + .048 * u, y - v * dy + .013 * u, z + v * dz + .004 * curva(v)]);
  }
  cinta(-1.04, 1.161, -.95, .051, .236, -.01);
  cinta(-.194, 1.236, -.954, .062, .215, -.011);
  cinta(.626, .915, -.949, -.075, .183, -.011);
  cinta(-.477, .876, .466, -.137, .233, .002);
  pano(6, 6, 'retazo', (u, v) => [
    -1.248 + .041 * curva(u) * curva(v) + .006 * sin(8 * u + 2 * v),
    1.048 - .459 * v + .028 * u - .013 * curva(u), .042 - .52 * u - .034 * v
  ]);
  // Bolsillo improvisado de un remiendo y un trapo doblado asomado por arriba.
  pano(6, 4, 'funda', (u, v) => [
    .142 + .175 * u + .039 * v, 1.064 - .15 * v - .033 * u,
    -.962 + .009 * cos(u * 13) + .007 * v
  ]);
  pano(8, 5, 'retazo', (u, v) => [
    .041 + .437 * u + .018 * v, 1.016 - .296 * v - .027 * u - .044 * curva(u) * (1 - v),
    -.985 + .073 * curva(u) * (1 - v) + .006 * sin(u * 16 - v)
  ], .73);
  for (const [x, z, h] of [[-.991, -.982, 1.456], [-.151, -.981, 1.494], [.626, -.948, 1.465], [-1.23, .243, 1.295]]) {
    madera(x, .5 * h + .05, z, .038, h - .1, .039, .91);
    for (let i = 0; i < 3; i++) amarre([x - .028, h - .111 + .011 * i, z + .021],
      [x + .027, h - .096 + .009 * i, z + .021], .006);
  }
  amarre([-.99, 1.366, -.964], [-.54, 1.343, -.952], .0055);
  amarre([-.54, 1.343, -.952], [-.15, 1.402, -.96], .0055);
  amarre([-.15, 1.402, -.96], [.23, 1.352, -.93], .0055);
  amarre([.23, 1.352, -.93], [.63, 1.377, -.928], .0055);
  // Repisa para la vela junto al paño frontal. No pisa la funda ni invade la puerta.
  madera(-.825, .317, .325, .65, .046, .31, 1.18);
  for (const x of [-1.1, -.55]) for (const z of [.205, .43]) madera(x, .179, z, .047, .232, .05, .8);
  for (const y of [.116, .2, .279]) madera(-.511, y, .325, .024, .081, .301, y * 2 + .43);

  const g = mergeGeometries(partes);
  for (const p of partes) p.dispose();
  g.userData.apoyoCambuche = [[0, finCama]];
  g.userData.interiorBajo = [[0, finBajo]];
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function crearInterior() {
  return withVisualRandom(() => {
    const map = atlas();
    const material = new THREE.MeshStandardMaterial({
      map, vertexColors: true, roughness: .94, side: THREE.DoubleSide,
      emissive: map ? '#ffd2a4' : '#000000', emissiveMap: map, emissiveIntensity: .045
    });
    if (map) material.addEventListener('dispose', () => map.dispose());
    const interior = new THREE.Mesh(geometria(), material);
    interior.name = 'Cama y forro del cambuche';
    interior.receiveShadow = true;
    return interior;
  });
}
