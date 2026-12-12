import { Group, MathUtils, Mesh, ShaderMaterial } from 'three';
import { MeshKit, canvasTexture, rgb } from './MeshKit.js';
import { cristalB12 } from './CristalB12.js';
import { withVisualRandom } from './VisualRandom.js';

// Metros en los ejes de la cámara. Desde una silla de la fila del pasillo
// el vidrio queda a 1,14 m. El frente del articulado siempre está a la derecha.
const goma = rgb('#1c2024'), negro = rgb('#0f1216'), acero = rgb('#929aa1');
const panel = rgb('#666c70'), amarillo = rgb('#efb414'), oro = rgb('#be7909');
const blanco = rgb('#fff4df'), rojo = rgb('#ce2534');
const frente = [0, 0, 1];
const { clamp } = MathUtils;

function rotulos() {
  return canvasTexture(768, 192, ctx => {
    ctx.textBaseline = 'middle';
    // Nombre de servicio impreso en la placa fija. Vale en ambos sentidos,
    // incluso cuando el pasajero se baja en una estación intermedia.
    ctx.fillStyle = '#eeeadd';
    ctx.fillRect(0, 0, 768, 128);
    ctx.fillStyle = '#ae1c2c';
    ctx.fillRect(0, 0, 182, 128);
    ctx.fillRect(182, 110, 586, 7);
    ctx.fillStyle = '#f7bf2c';
    ctx.fillRect(182, 117, 586, 5);
    ctx.fillStyle = '#fff9ee';
    ctx.font = 'italic 900 82px Arial, sans-serif';
    ctx.fillText('B12', 16, 68, 148);
    ctx.fillStyle = '#171f26';
    ctx.font = 'bold 64px Arial, sans-serif';
    ctx.fillText('Expreso Caracas', 208, 62, 535);
    ctx.fillStyle = '#202429';
    ctx.fillRect(0, 128, 768, 64);
    ctx.fillStyle = '#fff0da';
    ctx.font = 'bold 49px Arial, sans-serif';
    ctx.fillText('PARADA', 8, 163);
  }, { anisotropy: 8 });
}

// Iluminación local del salón. La luz entra por la ventanilla y de noche
// queda la tira fría que corre sobre las ventanas de la carrocería del B12.
// UV negativas guardan brillo de la superficie y luz propia en el mismo lote.
function acabado(uniforms) {
  return new ShaderMaterial({
    name: 'Salón del B12', vertexColors: true, uniforms: { ...uniforms, atlas: { value: rotulos() } },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 tinta, n, ojo, punto;
      void main() {
        tinta = color;
        vUv = uv;
        n = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        ojo = -p.xyz;
        punto = position;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float dia, humedad, sentido;
      uniform sampler2D atlas;
      varying vec2 vUv;
      varying vec3 tinta, n, ojo, punto;
      void main() {
        vec3 N = normalize(n), V = normalize(ojo);
        vec3 base = tinta;
        float brillo = max(.05, -vUv.x);
        float luz = max(0., vUv.y);
        if (vUv.x > 0.) {
          base = texture2D(atlas, vUv).rgb;
          luz = .19;
        }
        // Grano de plástico inyectado y tela tejida en el respaldo.
        vec3 q = fract(floor(punto * 480.) * vec3(.1031, .1030, .0973));
        q += dot(q, q.yzx + 33.33);
        float grano = fract((q.x + q.y) * q.z) - .5;
        base *= 1. + grano * (vUv.y < 0. ? .17 : .054);
        vec3 ventana = normalize(vec3(.41 * sentido, .58, -.71));
        vec3 tubo = normalize(vec3(-.37, .74, .6));
        float sol = dia * (1. - .35 * humedad);
        float arriba = max(0., dot(N, tubo));
        float exterior = max(0., dot(N, ventana));
        float filo = pow(1. - clamp(dot(N,V), 0., 1.), 3.);
        float especular = pow(max(0., dot(N, normalize(V+tubo))), 44.);
        especular += pow(max(0., dot(N, normalize(V+ventana))), 28.) * sol;
        vec3 ambiente = mix(vec3(.105,.135,.22), vec3(.61,.64,.68), sol);
        vec3 fria = vec3(.74,.87,1.) * (.36 + .035 * (1. - dia));
        vec3 luzDia = vec3(1., .88, .65) * sol;
        vec3 colorFinal = base * (ambiente + fria * arriba + luzDia * exterior + luz);
        // El reflejo largo de la fila de ventanas opuesta recorre el esmalte.
        vec3 rebote = reflect(-V, N);
        float banda = smoothstep(.92, .998, dot(normalize(rebote.xz + vec2(.0001)), vec2(-.6,.8)));
        banda *= (1. - abs(N.y)) * step(.28, brillo);
        colorFinal += brillo * (.17 * filo + .53 * especular + .31 * banda) * (.37 + .63 * sol);
        gl_FragColor = vec4(colorFinal, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

function superficie(lote, brillo, luz = 0) {
  const uv = [-brillo, luz];
  lote.uvOf = () => uv;
}

// Secciones redondeadas sucesivas para los perfiles de la junta y de la
// botonera. La misma curva une los tramos rectos con los cuatro radios.
function perfil(lote, cx, cy, filas, tapa = false) {
  let anterior;
  for (const [a, b, r, z, color] of filas) {
    const puntos = [];
    for (let q = 0; q < 4; q++) {
      const x = cx + (q === 0 || q === 3 ? 1 : -1) * (a - r);
      const y = cy + (q < 2 ? 1 : -1) * (b - r);
      for (let j = 0; j <= 8; j++) {
        const giro = (q + j / 8) * Math.PI / 2;
        puntos.push([x + r * Math.cos(giro), y + r * Math.sin(giro), z]);
      }
    }
    if (anterior) for (let i = 0; i < puntos.length; i++) {
      const j = (i + 1) % puntos.length;
      lote.quad(anterior[i], puntos[i], puntos[j], anterior[j], color, { facing: frente });
    }
    anterior = puntos;
  }
  if (!tapa) return;
  const [, , , z, color] = filas.at(-1);
  const centro = lote.vertex([cx, cy, z], frente, color, [0, 0]);
  for (const p of anterior) lote.vertex(p, frente, color, [0, 0]);
  for (let i = 0; i < anterior.length; i++) {
    lote.indices.push(centro, centro + 1 + i, centro + 1 + (i + 1) % anterior.length);
  }
}

function tornillo(lote, x, y, z, r) {
  lote.disc([x, y, z], frente, r, 12, acero, { rim: negro, edge: panel });
  lote.box(x, y, z + .0004, r * 1.51, .0014, .0007, negro, { rotation: [0, 0, x * 16 + y * 7] });
}

function marco() {
  const lote = new MeshKit();
  superficie(lote, .24);
  const moldura = [
    [0, -1.14, negro], [.006, -1.132, goma], [.013, -1.126, rgb('#34393b')],
    [.017, -1.128, negro], [.024, -1.119, goma], [.029, -1.117, rgb('#3a3d41')],
    [.033, -1.115, negro], [.038, -1.109, acero], [.044, -1.09, rgb('#454c50')],
    [.047, -1.082, acero], [.05, -1.081, goma], [.055, -1.076, panel],
    [.24, -1.075, rgb('#555e64')]
  ];
  perfil(lote, 0, .045, moldura.map(([d, z, color]) => [.872 + d, .478 + d, .098 + d, z, color]));
  // Canal del aire con lama de aluminio, difusor opal y topes de caucho.
  lote.box(0, .592, -1.068, 1.84, .039, .018, negro);
  for (const y of [.582, .595]) lote.box(0, y, -1.054, 1.825, .005, .014, panel);
  for (let i = -10; i <= 10; i++) lote.box(i * .087, .59, -1.05, .007, .027, .013, goma);
  superficie(lote, .17, .8);
  lote.box(0, .572, -1.066, 1.58, .009, .008, rgb('#dce9ee'));
  superficie(lote, .22);
  for (const lado of [-1, 1]) {
    lote.box(.939 * lado, 0, -1.066, .008, 1.24, .012, goma);
    for (const y of [-.336, .028, .393]) tornillo(lote, .915 * lado, y, -1.088, .005);
  }
  return lote;
}

function impreso(lote, ancho, alto, y, z, u, v0, v1) {
  const x = ancho / 2, a = y - alto / 2, b = y + alto / 2;
  lote.quad([-x, a, z], [x, a, z], [x, b, z], [-x, b, z], blanco,
    { uv: [[.002, v0], [u, v0], [u, v1], [.002, v1]] });
}

function placa() {
  const lote = new MeshKit();
  superficie(lote, .27);
  perfil(lote, 0, 0, [
    [.24, .039, .006, -.016, goma], [.239, .038, .006, -.005, negro],
    [.236, .035, .004, -.001, acero], [.234, .034, .004, 0, rgb('#cbc9c0')]
  ], true);
  impreso(lote, .414, .064, 0, .0008, .998, .339, .995);
  for (const x of [-.22, .22]) tornillo(lote, x, 0, .001, .005);
  return lote;
}

function parante() {
  const lote = new MeshKit();
  const aro = (y, largo, radio, color) =>
    lote.tube([[0, y - largo / 2, 0], [0, y + largo / 2, 0]], radio, 24, color);
  superficie(lote, .44);
  aro(0, 1.24, .0225, amarillo);
  for (const y of [.41, -.425]) {
    aro(y, .059, .031, goma);
    for (const lado of [-1, 1]) aro(y + lado * .032, .006, .029, acero);
    lote.tube([[0, y, -.018], [.065, y, -.139], [.16, y, -.23], [.18, y, -.293]], .019, 16, panel);
    lote.tube([[.172, y, -.269], [.18, y, -.293]], .037, 20, goma);
    tornillo(lote, 0, y, .031, .006);
  }
  // Timbre de parada. La caja abraza el tubo y deja la tecla roja
  // ligeramente hundida en un aro negro para que se vea de perfil.
  const y = -.112;
  for (const lado of [-1, 1]) {
    aro(y + lado * .093, .041, .027, goma);
    aro(y + lado * .116, .005, .026, oro);
  }
  superficie(lote, .28);
  perfil(lote, 0, y, [
    [.054, .101, .034, -.023, oro], [.053, .1, .035, .019, oro],
    [.051, .098, .032, .036, amarillo], [.046, .092, .03, .043, amarillo],
    [.043, .088, .026, .044, goma], [.041, .084, .024, .045, goma]
  ], true);
  impreso(lote, .073, .021, y + .052, .046, .293, .01, .325);
  lote.disc([0, y - .004, .048], frente, .037, 36, negro, { rim: panel });
  superficie(lote, .33, .33);
  lote.tube([[0, y - .004, .047], [0, y - .004, .055]], .0335, 32, rojo);
  lote.disc([0, y - .004, .056], frente, .0335, 32, rgb('#f43a32'), { edge: rojo });
  superficie(lote, .09, .84);
  const campana = [[-.016, -.012], [-.012, -.006], [-.011, .002], [-.009, .008], [-.005, .012], [0, .013],
    [.005, .012], [.009, .008], [.011, .002], [.012, -.006], [.016, -.012]];
  lote.tube(campana.map(([x, dy]) => [x, y + dy, .057]), .0017, 7, blanco);
  lote.box(0, y - .012, .057, .035, .0034, .002, blanco);
  for (const dy of [-.018, .016]) lote.disc([0, y + dy, .058], frente, .003, 12, blanco);
  for (let i = -1; i <= 1; i++) for (const dy of [-.052, -.06]) {
    lote.disc([i * .009, y + dy, .046], frente, .0022, 8, acero);
  }
  for (const x of [-.026, .026]) tornillo(lote, x, y - .066, .046, .0036);
  return lote;
}

function respaldo() {
  const lote = new MeshKit();
  superficie(lote, .36);
  // Asidero solidario al respaldo de la silla de adelante.
  const guia = [[-.17, .105], [.049, .105], [.082, .102], [.108, .091], [.13, .07],
    [.146, .043], [.151, .011], [.151, -.05]];
  lote.tube(guia.map(([x, y]) => [x, y, -.025]), .014, 16, amarillo);
  lote.tube([[.151, -.035, -.025], [.151, .004, -.025]], .019, 16, goma);
  superficie(lote, .2);
  perfil(lote, 0, -.181, [
    [.201, .207, .07, -.058, goma], [.199, .205, .068, -.02, panel],
    [.197, .202, .067, -.008, acero], [.19, .197, .061, .002, goma],
    [.182, .19, .058, .004, negro]
  ]);
  superficie(lote, .08, -1);
  perfil(lote, 0, -.181, [
    [.183, .191, .059, .003, negro], [.176, .188, .056, .008, rgb('#182e49')],
    [.165, .18, .051, .015, rgb('#274c72')], [.156, .17, .048, .019, rgb('#4473a4')],
    [.153, .167, .046, .017, rgb('#18304f')], [.149, .163, .042, .021, rgb('#315e8d')]
  ], true);
  return lote;
}

function correa() {
  const lote = new MeshKit();
  superficie(lote, .08, -1);
  for (const z of [-.012, .012]) {
    lote.box(0, -.057, z, .031, .118, .005, goma);
    for (const x of [-.012, .012]) lote.box(x, -.057, z + .0026, .0013, .112, .001, panel);
  }
  superficie(lote, .36);
  lote.box(0, -.105, 0, .049, .032, .036, negro);
  lote.tube([[-.028, -.119, 0], [.028, -.119, 0]], .014, 16, goma);
  for (const x of [-.011, .011]) tornillo(lote, x, -.105, .0183, .0035);
  const curva = [[-.009, -.103], [-.023, -.128], [-.06, -.18], [-.065, -.191],
    [-.065, -.202], [-.06, -.211], [-.052, -.217], [-.043, -.219]];
  const asa = [...curva, ...curva.slice().reverse().map(([x, y]) => [-x, y])];
  lote.tube(asa.map(([x, y]) => [x, y, 0]), .011, 16, amarillo);
  lote.tube([[-.043, -.219, 0], [.043, -.219, 0]], .0122, 16, oro);
  for (let i = -6; i <= 6; i++) {
    lote.tube([[i * .006 - .001, -.219, 0], [i * .006 + .001, -.219, 0]], .0127, 12, amarillo, { caps: false });
  }
  return lote;
}

function anclaje() {
  const lote = new MeshKit();
  superficie(lote, .45);
  lote.tube([[-.36, 0, 0], [.08, 0, 0], [.117, .005, 0], [.147, .023, 0], [.173, .051, 0],
    [.188, .086, 0], [.19, .16, 0]], .018, 20, amarillo);
  lote.tube([[-.027, 0, 0], [.027, 0, 0]], .024, 20, goma);
  for (const x of [-.026, .026]) {
    lote.tube([[x - .003, 0, 0], [x + .003, 0, 0]], .025, 20, acero);
  }
  return lote;
}

// Péndulo amortiguado. Usar el cambio de velocidad mantiene la inercia
// cuando el bus arranca y cuando frena, sin depender de la tasa de cuadros.
function vaiven(asa) {
  let anterior = -1, marcha = 0, angulo = 0, velocidad = 0;
  return (t, speed) => {
    const dt = t - anterior;
    if (anterior < 0 || t === 0 || dt < 0 || dt > .4) {
      angulo = -.09 * speed / 12;
      velocidad = 0;
    } else if (dt > 0) {
      const pasos = Math.ceil(dt * 120), h = dt / pasos;
      const a = clamp((speed - marcha) / dt, -2.2, 2.2);
      for (let i = 0; i < pasos; i++) {
        const fase = t - dt + h * i;
        const vibracion = (.28 * Math.sin(fase * 6.3) + .12 * Math.sin(fase * 12.4)) * speed / 12;
        velocidad -= h * (5 * (9.81 * Math.sin(angulo) + a + vibracion) + 2.1 * velocidad);
        angulo += h * velocidad;
      }
    }
    anterior = t;
    marcha = speed;
    asa.rotation.z = clamp(angulo, -.23, .23);
    asa.rotation.y = .12 + .085 * Math.sin(t * 3.1) * speed / 12;
  };
}

function crear() {
  const group = new Group();
  group.name = 'Ventanilla del B12';
  group.userData.noMerge = true;
  const uniforms = {
    tiempo: { value: 0 }, marcha: { value: 0 }, dia: { value: 1 }, humedad: { value: 0 }, sentido: { value: -1 }
  };
  const material = acabado(uniforms);
  const pieza = (nombre, lote) => {
    const malla = new Mesh(lote.geometry(), material);
    malla.name = nombre;
    group.add(malla);
    return malla;
  };
  const ventana = pieza('Marco y ventila', marco());
  const aviso = pieza('Placa de ruta B12', placa());
  const tubo = pieza('Timbre de parada', parante());
  const silla = pieza('Respaldo azul', respaldo());
  const barra = pieza('Barra de techo', anclaje());
  const asa = pieza('Manija colgante', correa());
  const moverAsa = vaiven(asa);
  const { cristal, lluvia } = cristalB12(uniforms);
  group.add(cristal, lluvia);
  tubo.rotation.y = -.49;
  silla.rotation.y = .39;
  aviso.rotation.z = -.005;
  let cerrado = false;
  function update(t, speed, daylight, wetness, direction) {
    const marcha = clamp(Math.abs(speed), 0, 16);
    uniforms.tiempo.value = t;
    uniforms.marcha.value = marcha / 12;
    uniforms.dia.value = clamp(daylight, 0, 1);
    uniforms.humedad.value = clamp(wetness, 0, 1);
    uniforms.sentido.value = direction > 0 ? 1 : -1;
    lluvia.visible = uniforms.humedad.value > .005;
    // El ancho de la luna sigue el encuadre. La tecla y los tubos conservan
    // su diámetro en 4:3 y los rótulos no se estiran en monitores anchos.
    const ancho = (group.parent?.aspect ?? 1.6) / 1.6;
    ventana.scale.x = cristal.scale.x = lluvia.scale.x = ancho;
    tubo.position.set(.65 * ancho, 0, -.91);
    silla.position.set(-.593 * ancho, -.29, -.67);
    barra.position.set(-.552 * ancho, .426, -.82);
    asa.position.copy(barra.position);
    aviso.position.set(.085 * ancho, -.517, -1.057);
    moverAsa(t, marcha);
    const pulso = marcha / 12;
    group.rotation.y = .021 + .005 * Math.cos(t * 2.9);
    group.rotation.z = .0035 * Math.sin(t * 3.41) * pulso;
    group.position.x = .018 + .007 * Math.sin(t * 2.21) * pulso;
    group.position.y = (.003 * Math.cos(t * 6.72) + .001 * Math.sin(t * 20.3)) * pulso;
  }
  function dispose() {
    if (cerrado) return;
    cerrado = true;
    group.removeFromParent();
    for (const pieza of group.children) pieza.geometry.dispose();
    material.uniforms.atlas.value.dispose();
    cristal.material.uniforms.interior.value.dispose();
    material.dispose();
    cristal.material.dispose();
    lluvia.material.dispose();
    group.clear();
  }
  update(0, 0, 1, 0, -1);
  return { group, update, dispose };
}

export function crearVentanillaB12() {
  return withVisualRandom(crear);
}
