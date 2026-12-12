import { BackSide, BufferGeometry, DataTexture, Float32BufferAttribute, LinearFilter, Mesh, RedFormat,
  ShaderMaterial, Vector2, Vector3, MathUtils } from 'three';
import { rng } from './textures.js';
import { withVisualRandom } from './VisualRandom.js';

const W = 1024, H = 576;
const GOTAS = 2304, RASTROS = 3072;
const { clamp, smoothstep } = MathUtils;

// Una sola altura por texel. La pendiente da el reflejo frío del cielo, un filo
// oscuro y el destello en la panza de la gota, sin otra pasada por la ciudad.
function pelicula(datos) {
  const mapa = new DataTexture(datos, W, H, RedFormat);
  mapa.name = 'Relieve de lluvia en el panorámico';
  mapa.magFilter = mapa.minFilter = LinearFilter;
  return new ShaderMaterial({
    name: 'Gotas vistas desde la cabina',
    side: BackSide, transparent: true, depthWrite: false,
    uniforms: {
      agua: { value: mapa }, paso: { value: new Vector2(1 / W, 1 / H) },
      humedad: { value: 0 }, dia: { value: 1 },
    },
    vertexShader: `
      attribute vec2 lamina;
      varying vec2 vLamina, vMarco;
      void main() {
        vLamina = lamina;
        vMarco = vec2(2. - uv.x, uv.y);
        vec4 vista = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * vista;
        // La goma recta cruza el arco del cristal. Probar su profundidad 9 cm
        // más allá sobre el mismo rayo deja el agua debajo de la goma sin
        // mover la huella sobre la pantalla ni escribir en el búfer de fondo.
        gl_Position.z -= projectionMatrix[3][2] * (.09 / (.09 + length(vista.xyz)));
      }
    `,
    fragmentShader: `
      uniform sampler2D agua;
      uniform vec2 paso;
      uniform float humedad, dia;
      varying vec2 vLamina, vMarco;
      void main() {
        float h = texture2D(agua, vLamina).r;
        float borde = min(vMarco.x, min(vMarco.y, 1. - vMarco.y));
        float vaho = 1. - smoothstep(0., .135, borde);
        float a = vaho * vaho * .082;
        if (h < .018 && a < .002) discard;
        vec3 color = mix(vec3(.13,.18,.23), vec3(.66,.77,.82), dia);
        if (h >= .018) {
          vec2 n = vec2(
            texture2D(agua, vLamina - vec2(paso.x, 0.)).r - texture2D(agua, vLamina + vec2(paso.x, 0.)).r,
            texture2D(agua, vLamina - vec2(0., paso.y)).r - texture2D(agua, vLamina + vec2(0., paso.y)).r);
          float filo = smoothstep(.024, .34, length(n));
          // La lente invierte el horizonte. Arriba queda la silueta oscura de la
          // calle y abajo se recoge un punto del cielo, más frío de noche.
          float cielo = smoothstep(-.18, .24, -n.y);
          float brillo = smoothstep(.24, .68, dot(n, vec2(-.36, -.93)));
          vec3 lente = mix(vec3(.006,.011,.018), color, cielo * filo);
          lente = mix(lente, vec3(.9,.98,1.08) * (.53 + .76 * dia), brillo);
          color = mix(color, lente, smoothstep(.015, .105, h));
          a += smoothstep(.016, .19, h) * (.054 + .285 * filo + .22 * brillo);
        }
        gl_FragColor = vec4(color, a * humedad);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// Solo los triángulos delanteros. Los laterales, la luneta y la sombra de
// contacto comparten la malla original, pero solo el panorámico tiene U >= 1.
function panoramico(origen) {
  const { position, uv } = origen.attributes ?? {}, indices = origen.index;
  if (!indices || !position || !uv) return null;
  const vertices = [], caras = [], ids = new Map();
  const copiar = i => {
    if (!ids.has(i)) { ids.set(i, vertices.length); vertices.push(i); }
    return ids.get(i);
  };
  for (let i = 0; i < indices.count; i += 3) {
    const a = indices.getX(i), b = indices.getX(i + 1), c = indices.getX(i + 2);
    if (Math.min(uv.getX(a), uv.getX(b), uv.getX(c)) >= 1) caras.push(copiar(a), copiar(b), copiar(c));
  }
  if (!caras.length) return null;
  // Coordenadas métricas de la lámina: Z hacia la derecha y la cuerda central
  // del vidrio hacia arriba. En la buseta esa cuerda es casi vertical.
  let base = -1, techo = -1;
  for (const i of vertices) {
    if (uv.getX(i) !== 1) continue;
    if (base < 0 || uv.getY(i) < uv.getY(base)) base = i;
    if (techo < 0 || uv.getY(i) > uv.getY(techo)) techo = i;
  }
  if (base < 0 || base === techo) return null;
  let dx = position.getX(techo) - position.getX(base), dy = position.getY(techo) - position.getY(base);
  const alto = Math.hypot(dx, dy);
  if (!(alto > .1)) return null;
  dx /= alto; dy /= alto;
  const n = vertices.length, perfil = new Float32BufferAttribute(n * 2, 2);
  const lamina = new Float32BufferAttribute(n * 2, 2);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let j = 0; j < n; j++) {
    const i = vertices[j], x = position.getZ(i), y = dx * position.getX(i) + dy * position.getY(i);
    x0 = Math.min(x, x0); x1 = Math.max(x, x1);
    y0 = Math.min(y, y0); y1 = Math.max(y, y1);
    perfil.copyAt(j, uv, i);
    lamina.setXY(j, x, y);
  }
  const ancho = x1 - x0, largo = y1 - y0;
  if (!(ancho > .1 && largo > .1)) return null;
  for (let j = 0; j < n; j++) lamina.setXY(j, (lamina.getX(j) - x0) / ancho, (lamina.getY(j) - y0) / largo);
  const geometria = new BufferGeometry();
  geometria.setIndex(caras);
  geometria.setAttribute('position', new Float32BufferAttribute(n * 3, 3));
  geometria.setAttribute('uv', perfil);
  geometria.setAttribute('lamina', lamina);
  const centro = new Vector3().fromBufferAttribute(position, base).lerp(new Vector3().fromBufferAttribute(position, techo), .5);
  return { geometria, vertices, centro, dx, dy, x0, y0, ancho, largo };
}

// La goma es la segunda pieza, más larga y elevada que el brazo. Tomar los
// extremos de su propia cara exterior evita borrar desde el tornillo del eje.
function plumilla(pivote, vidrio) {
  const marco = pivote?.parent, g = pivote?.children?.[0]?.geometry, p = g?.attributes?.position;
  if (!marco || !p || !g.boundingBox) return null;
  let inicio = Infinity, fin = 0;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) < g.boundingBox.max.z - .0001) continue;
    inicio = Math.min(inicio, p.getY(i));
    fin = Math.max(fin, p.getY(i));
  }
  if (!(fin > inicio)) return null;
  // Inversa de la proyección de los dos ejes de giro sobre el plano de lluvia.
  // De este modo, la prueba de barrido usa el ángulo real incluso en el bus.
  marco.updateMatrix();
  const m = marco.matrix.elements, { dx, dy } = vidrio;
  const a = m[2], b = m[6], c = dx * m[0] + dy * m[1], d = dx * m[4] + dy * m[5];
  const det = a * d - b * c;
  if (Math.abs(det) < .01) return null;
  const pie = new Vector3(0, 0, g.boundingBox.max.z).add(pivote.position).applyMatrix4(marco.matrix);
  return {
    pivote, anterior: pivote.rotation.z,
    a, b, c, d, fin, carga: 0, movimiento: 0,
    x: pie.z - vidrio.x0, y: pie.x * dx + pie.y * dy - vidrio.y0,
    xx: d / det, xy: -b / det, yx: -c / det, yy: a / det,
    minimo: (inicio - .004) ** 2, maximo: (fin + .004) ** 2,
  };
}

function barrido(p, fase, previa) {
  const angulo = p.pivote.rotation.z;
  let menor = Math.min(p.anterior, angulo), mayor = Math.max(p.anterior, angulo);
  // Puede haber un cambio de sentido entre cuadros.
  const { restAngle, sweepAngle } = p.pivote.userData;
  if (fase < previa && Number.isFinite(restAngle)) menor = restAngle;
  if (previa < .5 && fase >= .5 && Number.isFinite(restAngle + sweepAngle)) mayor = restAngle + sweepAngle;
  p.c0 = Math.cos(menor); p.s0 = Math.sin(menor);
  p.c1 = Math.cos(mayor); p.s1 = Math.sin(mayor);
  p.movimiento = angulo - p.anterior;
  p.anterior = angulo;
}

function limpia(p, x, y) {
  const u = x - p.x, v = y - p.y;
  const a = p.xx * u + p.xy * v, b = p.yx * u + p.yy * v;
  const r = a * a + b * b;
  return r >= p.minimo && r <= p.maximo && p.c0 * a + p.s0 * b <= .007 && p.c1 * a + p.s1 * b >= -.007;
}

// Casquetes redondeados, muestreados a nivel subpíxel. El máximo une dos
// gotas contiguas sin que el borde se oscurezca dos veces por transparencia.
function estampar(s, x, y, radio, altura, estiramiento = 1) {
  const cx = x * s.sx - .5, cy = y * s.sy - .5;
  const rx = radio * s.sx + .57, ry = radio * s.sy * estiramiento + .57;
  const x0 = Math.max(0, Math.ceil(cx - rx)), x1 = Math.min(W - 1, cx + rx);
  const y0 = Math.max(0, Math.ceil(cy - ry)), y1 = Math.min(H - 1, cy + ry);
  const ix = 1 / (rx * rx), iy = 1 / (ry * ry), datos = s.datos;
  for (let j = y0; j <= y1; j++) {
    const rem = 1 - (j - cy) * (j - cy) * iy;
    for (let i = x0; i <= x1; i++) {
      const valor = altura * (rem - (i - cx) * (i - cx) * ix), k = j * W + i;
      if (valor > datos[k]) datos[k] = valor;
    }
  }
}

function siguienteGota(s) {
  const gota = s.gotas[s.siguiente];
  s.siguiente = (s.siguiente + 1) % GOTAS;
  return gota;
}

function gotasNuevas(s, cantidad) {
  const { azar, vidrio } = s;
  for (let i = 0; i < cantidad; i++) {
    const gota = siguienteGota(s);
    gota.x = azar() * vidrio.ancho; gota.y = azar() * vidrio.largo;
    const grande = azar() < .085;
    gota.r = grande ? .003 + .00155 * azar() : .00086 + .00212 * azar() ** 2;
    gota.vida = (grande ? .8 : 1.7) + azar() * 2.4;
    gota.fase = azar() * Math.PI * 2;
  }
}

// Una fracción del agua recogida se desprende por la punta. Solo queda ese
// cordón irregular donde la goma pasó por gotas reales, sin arcos pintados.
function soltarAgua(s, p) {
  if (p.carga < .000058 || Math.abs(p.movimiento) < .002) return;
  p.carga -= .000058;
  const distancia = p.fin + .007 + .012 * s.azar();
  const a = -Math.sin(p.anterior) * distancia, b = Math.cos(p.anterior) * distancia;
  const g = siguienteGota(s);
  g.x = p.x + p.a * a + p.b * b;
  g.y = p.y + p.c * a + p.d * b;
  g.r = .0026 + .0021 * s.azar();
  g.vida = .45 + .7 * s.azar();
  g.fase = s.azar() * Math.PI * 2;
}

// Una gota grande vence la tensión superficial y arrastra un hilo cada vez
// más fino. Los dos anillos se reutilizan incluso durante una tormenta larga.
function escurrir(s, dt, vx, vy) {
  const { izquierda, derecha, vidrio } = s;
  s.datos.fill(0);
  for (let i = 0; i < GOTAS; i++) {
    const g = s.gotas[i];
    if (g.vida <= 0) continue;
    g.vida -= dt;
    if (g.vida <= 0) continue;
    const x = g.x, y = g.y;
    const goma = limpia(izquierda, x, y) ? izquierda : limpia(derecha, x, y) ? derecha : null;
    if (goma) {
      if (goma.movimiento) goma.carga = Math.min(.00018, goma.carga + g.r * g.r);
      g.vida = 0;
      continue;
    }
    const corre = smoothstep(g.r, .00255, .00485);
    if (corre > 0) {
      const onda = Math.sin(g.fase + 24 * g.vida);
      const paso = dt * corre * (.86 + .28 * Math.sin(g.fase + 9 * g.vida));
      const dx = (vx + .015 * onda) * paso, dy = vy * paso;
      g.x += dx; g.y += dy;
      if (g.x < 0 || g.y < 0 || g.x > vidrio.ancho || g.y > vidrio.largo ||
          limpia(izquierda, g.x, g.y) || limpia(derecha, g.x, g.y)) { g.vida = 0; continue; }
      const n = Math.ceil(Math.hypot(dx, dy) / .00145);
      for (let j = 0; j < n; j++) {
        const m = s.rastros[s.cola];
        s.cola = (s.cola + 1) % RASTROS;
        m.x = x + dx * j / n; m.y = y + dy * j / n;
        m.r = g.r * (.32 + onda * .06);
        m.vida = .66;
      }
    }
    const fuerza = Math.min(1, g.vida * 3);
    estampar(s, g.x, g.y, g.r * fuerza, (132 + 122 * Math.min(1, g.r / .0028)) * fuerza, 1.07 + .34 * corre);
  }
  for (let i = 0; i < RASTROS; i++) {
    const m = s.rastros[i];
    if (m.vida <= 0) continue;
    m.vida -= dt;
    if (m.vida <= 0) continue;
    if (limpia(izquierda, m.x, m.y) || limpia(derecha, m.x, m.y)) { m.vida = 0; continue; }
    estampar(s, m.x, m.y, m.r * (.5 + .85 * m.vida), 174 * m.vida);
  }
  soltarAgua(s, izquierda);
  soltarAgua(s, derecha);
  s.malla.material.uniforms.agua.value.needsUpdate = true;
}

const nueva = () => ({ x: 0, y: 0, r: 0, fase: 0, vida: 0 });

function montar(vehiculo) {
  const soporte = vehiculo.glassMesh;
  const vidrio = panoramico(soporte.geometry);
  if (!vidrio) return null;
  const izquierda = plumilla(vehiculo.wipers[0], vidrio), derecha = plumilla(vehiculo.wipers[1], vidrio);
  if (!izquierda || !derecha) { vidrio.geometria.dispose(); return null; }
  const datos = new Uint8Array(W * H);
  const malla = new Mesh(vidrio.geometria, pelicula(datos));
  malla.name = 'Lluvia en el parabrisas';
  malla.renderOrder = 4;
  malla.frustumCulled = false;
  soporte.add(malla);
  return {
    vidrio, izquierda, derecha, datos, malla, soporte, centro: new Vector3(),
    sx: W / vidrio.ancho, sy: H / vidrio.largo,
    azar: rng(0x6142c9), gotas: Array.from({ length: GOTAS }, nueva), rastros: Array.from({ length: RASTROS }, nueva),
    siguiente: 0, cola: 0, emitir: 0, humedad: 0, fase: 0, acumulado: 0,
    posicion: null, version: -1,
  };
}

// Los impactos pueden sustituir el buffer o animarlo. La lámina conserva su
// propia UV y solo copia las posiciones movidas, sin apropiarse de la malla.
function ajustar(s) {
  const p = s.soporte.geometry.attributes.position;
  if (p === s.posicion && p.version === s.version) return;
  const { geometria, vertices } = s.vidrio, dest = geometria.attributes.position;
  for (let j = 0; j < vertices.length; j++) dest.copyAt(j, p, vertices[j]);
  dest.needsUpdate = true;
  s.posicion = p;
  s.version = p.version;
}

/** Una lámina para el carro que se mira desde dentro. Actualizar justo antes
 * de dibujar, ya en la pose visual de la suspensión y de la cámara. */
export class GotasCabina {
  constructor() {
    this.actual = null;
    this.sinPanoramico = null;
  }

  update(dt, juego) {
    const { cameraRig, carjack, weather } = juego;
    const coche = carjack?.car, v = coche?.vehicle;
    const enCabina = cameraRig?.mode === 'driver' && !juego.photoMode?.active && carjack?.driving &&
      !carjack.transition && !coche?._disposed && v?.glassMesh?.visible && v.glassMesh.geometry &&
      v.wipers?.length === 2 && v.wipers[0]?.visible && v.wipers[1]?.visible;
    let s = this.actual;
    if (s && (!enCabina || s.soporte !== v.glassMesh || s.izquierda.pivote !== v.wipers[0] ||
        s.derecha.pivote !== v.wipers[1])) {
      this.dispose();
      s = null;
    }
    if (!enCabina) { this.sinPanoramico = null; return; }
    if (cameraRig._driver?.rear) {
      if (s && !weather?.isRaining) this.dispose();
      else if (s) s.malla.visible = false;
      return;
    }
    let lluvia = weather?.isRaining ? clamp(weather.rainIntensity ?? 1, 0, 1) : 0;
    if (!lluvia && !s) return;
    const nuevo = !s;
    if (nuevo) {
      if (this.sinPanoramico === v.glassMesh.geometry) return;
      s = withVisualRandom(() => montar(v));
      if (!s) { this.sinPanoramico = v.glassMesh.geometry; return; }
      this.sinPanoramico = null;
    }
    const { vidrio, soporte, malla } = s;
    soporte.updateWorldMatrix(true, false);
    const centro = s.centro.copy(vidrio.centro).applyMatrix4(soporte.matrixWorld);
    const techo = juego.world?.active?.rainCover?.heightAt?.(centro.x, centro.z);
    if (techo != null && techo > centro.y + .04) lluvia = 0;
    if (nuevo) {
      this.actual = s;
      s.humedad = Math.sqrt(lluvia);
      s.fase = coche._wiperPhase;
    }
    malla.visible = s.humedad > 0;
    ajustar(s);
    // La pausa congela tanto las gotas como la vida de sus rastros.
    const paso = clamp(dt, 0, .1);
    s.acumulado += paso;
    if (!nuevo && s.acumulado < 1 / 60 - 1e-6) return;
    const h = s.acumulado;
    s.acumulado = 0;
    const mojado = Math.sqrt(lluvia);
    const estabaMojado = s.humedad > 0;
    s.humedad = mojado > s.humedad ? Math.min(mojado, s.humedad + 1.7 * h) : Math.max(mojado, s.humedad - .27 * h);
    malla.visible = s.humedad > 0;
    if (!malla.visible) {
      if (!weather?.isRaining) this.dispose();
      else if (estabaMojado) {
        // Bajo una cubierta se sigue en el mismo carro. Vaciar una sola vez
        // evita que al salir reaparezcan las gotas anteriores al secado.
        for (let i = 0; i < GOTAS; i++) s.gotas[i].vida = 0;
        for (let i = 0; i < RASTROS; i++) s.rastros[i].vida = 0;
        s.izquierda.carga = s.derecha.carga = s.emitir = 0;
      }
      return;
    }

    const uniforms = malla.material.uniforms;
    const noche = weather?.rainParticles?.material?.uniforms?.uLampNight?.value ?? (juego.clock?.isNight ? 1 : 0);
    uniforms.dia.value = 1 - noche + (weather?.flash ?? 0) * .35;
    uniforms.humedad.value = s.humedad;
    if (!estabaMojado) {
      s.izquierda.anterior = s.izquierda.pivote.rotation.z;
      s.derecha.anterior = s.derecha.pivote.rotation.z;
      s.fase = coche._wiperPhase;
    }
    barrido(s.izquierda, coche._wiperPhase, s.fase);
    barrido(s.derecha, coche._wiperPhase, s.fase);
    s.fase = coche._wiperPhase;

    // Gravedad y viento relativo en las dos direcciones del parabrisas. La
    // pendiente cambia con la rampa y el balanceo inclina también los surcos.
    const matriz = soporte.matrixWorld.elements;
    const wx = weather?.wind?.x ?? 0, wz = weather?.wind?.y ?? 0;
    const deFrente = (carjack.speed ?? 0) - wx * matriz[0] - wz * matriz[2];
    const lateral = wx * matriz[8] + wz * matriz[10] - (carjack.velocidadLateral ?? 0);
    const vx = -.17 * matriz[9] + .0048 * lateral;
    const vy = -.17 * (vidrio.dx * matriz[1] + vidrio.dy * matriz[5]) - .0048 * deFrente * vidrio.dx;
    const flujo = lluvia * (1 + .028 * clamp(deFrente, 0, 24));
    const densidad = Math.min(1.33, vidrio.ancho * vidrio.largo);
    s.emitir += (nuevo ? 1150 : h * 1030) * flujo * densidad;
    const cantidad = Math.floor(s.emitir);
    s.emitir -= cantidad;
    gotasNuevas(s, cantidad);
    escurrir(s, nuevo ? .075 : h, vx, vy);
  }

  dispose() {
    this.sinPanoramico = null;
    if (!this.actual) return;
    const { malla } = this.actual;
    this.actual = null;
    malla.removeFromParent();
    malla.geometry.dispose();
    malla.material.uniforms.agua.value.dispose();
    malla.material.dispose();
  }
}
