// src/character/melee.js
// Animación procedural de golpes sobre el esqueleto Mixamo del personaje realista.
// Después de la locomoción se compone un giro por hueso para los ataques procedurales;
// el cruzado con clip solo necesita aquí el cierre de los dedos. Los giros usan los ejes del personaje (+X su izquierda,
// +Y arriba, +Z al frente) y se convierten al espacio del padre de cada hueso, así funcionan igual
// con los brazos colgando o en movimiento. Cada personaje tiene su propio estado; no toca los clips.
import * as THREE from 'three';
import { findBone } from './props.js';
import { CHAIN_AT } from '../data/weapons.js';

// Fracción del `windup` que se usa en cargar el golpe; el resto es el latigazo hacia el impacto.
const COCK = 0.6;
const FOLLOW = 30; // rapidez con la que la pose sigue al objetivo (1/s): suaviza empalmes entre golpes

// Ranuras del vector de pose
const TY = 0, TX = 1, RA = 2, RF = 5, LA = 8, LF = 11, SIZE = 14;

// Guardia: puño delante del mentón con el codo cerrado (no a la altura de la cara)
const GUARD_A = [-0.75, -0.4, 0], GUARD_F = [-1.4, -0.2, 0];

// Pose con el atacante a la derecha (a: brazo, f: antebrazo; ga/gf: guardia). `ty` gira el torso sobre Y
// (+ adelanta el hombro derecho), `tx` lo inclina hacia delante. Rotaciones en radianes, ejes del personaje.
const pose = (ty, tx, a, f, ga = GUARD_A, gf = GUARD_F) => ({ ty, tx, a, f, ga, gf });

function flat(p, side) {
  const out = new Float32Array(SIZE);
  const m = side === 'L' ? -1 : 1; // espejo: invierte giro lateral (Y, Z) e intercambia brazos
  out[TY] = p.ty * m; out[TX] = p.tx;
  const put = (at, v) => { out[at] = v[0]; out[at + 1] = v[1] * m; out[at + 2] = v[2] * m; };
  put(side === 'L' ? LA : RA, p.a); put(side === 'L' ? LF : RF, p.f);
  put(side === 'L' ? RA : LA, p.ga); put(side === 'L' ? RF : LF, p.gf);
  return out;
}

const step = (side, cock, strike) => {
  const hit = flat(strike, side);
  const follow = hit.slice();
  // El cuerpo termina el giro después del contacto; el codo empieza a ceder.
  // No se prolonga ni desplaza el alcance físico del ataque.
  follow[TY] += (hit[TY] - flat(cock, side)[TY]) * .12;
  follow[TX] += .025;
  follow[side === 'L' ? LF : RF] -= .14;
  return { side, cock: flat(cock, side), strike: hit, follow,
    guard: flat(pose(0, .025, GUARD_A, GUARD_F), side) };
};

const POSES = {
  // jab (izq.), cruzado (der.), gancho (izq.)
  punos: [
    step('L', pose(-0.15, 0.05, [-0.75, 0.35, 0], [-1.45, 0.2, 0]), pose(0.2, 0.1, [-1.5, 0.3, 0], [-0.1, 0, 0])),
    step('R', pose(-0.35, 0.05, [-0.7, 0.25, 0], [-1.5, 0.2, 0]), pose(0.55, 0.15, [-1.45, 0.3, 0], [-0.1, 0, 0])),
    // El codo abre el arco por la izquierda; el antebrazo cruza hacia el frente del pecho.
    step('L', pose(-.5, .02, [-1.45, -1.2, 0], [-1.45, 1.45, 0]), pose(.6, .1, [-1.5, -.44, 0], [-.18, 1.38, 0]))
  ],
  // tajo horizontal, revés y estocada
  cuchillo: [
    step('R', pose(-0.55, 0.1, [-1.3, -0.8, 0], [-0.7, 0, 0], [-0.6, -0.2, 0], [-1.2, 0, 0]), pose(0.65, 0.15, [-1.35, 0.85, 0], [-0.25, 0, 0], [-0.6, -0.2, 0], [-1.2, 0, 0])),
    step('R', pose(0.5, 0.1, [-1.3, 0.8, 0], [-0.6, 0, 0], [-0.6, -0.2, 0], [-1.2, 0, 0]), pose(-0.6, 0.15, [-1.3, -0.9, 0], [-0.25, 0, 0], [-0.6, -0.2, 0], [-1.2, 0, 0])),
    step('R', pose(-0.3, 0.05, [-0.6, 0.2, 0], [-1.6, 0, 0]), pose(0.4, 0.2, [-1.45, 0.15, 0], [-0.05, 0, 0]))
  ],
  // tajo desde arriba en diagonal y estocada
  botella_picada: [
    step('R', pose(-0.2, -0.1, [-2.7, -0.25, 0], [-0.8, 0, 0]), pose(0.3, 0.4, [-1.3, 0.2, 0], [-0.25, 0, 0])),
    step('R', pose(-0.3, 0.05, [-0.6, 0.2, 0], [-1.6, 0, 0]), pose(0.45, 0.25, [-1.4, 0.2, 0], [-0.1, 0, 0]))
  ]
};
// arma casera: barrido horizontal y, para rematar, garrotazo desde arriba
POSES.arma = [POSES.cuchillo[0], POSES.botella_picada[0]];

const poseFor = (attack) => {
  const list = POSES[attack.weapon] ?? POSES.punos;
  return list[Math.min(attack.step ?? 0, list.length - 1)];
};

/** Lado ('L' | 'R') del brazo que golpea en este ataque. */
export const attackSide = (attack) => (attack ? poseFor(attack).side : 'R');

const smooth = (x) => x * x * (3 - 2 * x);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const COCK_AMOUNT = -0.35;

// Metros de recorrido del nudillo y giro extra del tronco tras el cuadro de contacto.
// El bloqueo desvía el brazo, el roce lo deja seguir de lado y un fallo arrastra el hombro.
export const SALIDA_PUNO = {
  golpe:    { avance: -.036, lado: .012, baja: .008, giro:  .02, carga: -.022, codo: -.10 },
  roce:     { avance: -.018, lado: .142, baja: .048, giro:  .15, carga:  .035, codo: -.03 },
  justo:    { avance: -.188, lado: .158, baja: .010, giro: -.13, carga: -.095, codo: -.36 },
  cubierto: { avance: -.119, lado: .078, baja: .024, giro: -.07, carga: -.056, codo: -.25 },
  pared:    { avance: -.146, lado:    0, baja: .061, giro: -.04, carga: -.084, codo: -.31 },
  interrumpido: { avance: -.10, lado: .04, baja: .083, giro: -.06, carga: -.07, codo: -.38 },
  esquiva:  { avance:  .079, lado: .057, baja: .113, giro:  .17, carga:  .104, codo:  .04 },
  aire:     { avance:  .049, lado: .038, baja: .058, giro:  .08, carga:  .054, codo:  .02 }
};

export function pesoSalida(attack) {
  if (attack.phase === 'active') return smooth(clamp01((attack.progress - .23) / .77));
  if (attack.phase === 'recovery') return 1 - smooth(clamp01(attack.progress / CHAIN_AT));
  return 0;
}

/**
 * Qué tan extendido está el golpe: de -0.35 (cargado hacia atrás) a 1 (impacto), 0 en reposo.
 * Sirve para el cuerpo procedural, que no tiene huesos Mixamo.
 */
export function attackExtension(attack) {
  if (!attack) return 0;
  const p = clamp01(attack.progress ?? 0);
  if (attack.phase === 'windup') {
    if (p < COCK) return COCK_AMOUNT * smooth(p / COCK);
    return COCK_AMOUNT + (1 - COCK_AMOUNT) * smooth((p - COCK) / (1 - COCK));
  }
  if (attack.phase === 'active') return 1 - .1 * smooth(p);
  return .9 * (1 - smooth(p));
}

// Cuánto del giro del torso toma cada vértebra
const TORSO = [['Spine', 0.25], ['Spine1', 0.35], ['Spine2', 0.4]];
const ARMS = [['RightArm', RA], ['RightForeArm', RF], ['LeftArm', LA], ['LeftForeArm', LF]];

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _f = new THREE.Quaternion();
const _p = new THREE.Quaternion();

/**
 * Gira `bone` por (x, y, z) en ejes de `frame` (el personaje), sumándolo a la pose actual:
 * q_local = rel⁻¹ · R · rel, con rel = frame⁻¹ · padre.
 */
export function rotateInFrame(frame, bone, x, y, z) {
  if (!x && !y && !z) return;
  frame.getWorldQuaternion(_f).invert();
  bone.parent.getWorldQuaternion(_p);
  _p.premultiply(_f);
  _q.setFromEuler(_e.set(x, y, z, 'YXZ'));
  _q.premultiply(_f.copy(_p).invert()).multiply(_p);
  bone.quaternion.premultiply(_q);
}

/**
 * Superposición de ataque para un esqueleto. `frame` es el objeto cuyos ejes definen el espacio del
 * personaje (la raíz de la instancia). Restaurar los dedos antes de evaluar el mezclador y aplicar el golpe después.
 */
export function createMeleeOverlay(bones, frame, fists = null) {
  const torso = TORSO.map(([name, share]) => ({ bone: findBone(bones, name), share })).filter((t) => t.bone);
  const torsoShare = torso.reduce((sum, part) => sum + part.share, 0);
  for (const part of torso) part.share /= torsoShare;
  const arms = ARMS.map(([name, at]) => ({ bone: findBone(bones, name), at })).filter((a) => a.bone);
  const cur = new Float32Array(SIZE);
  const goal = new Float32Array(SIZE);
  const initial = new Float32Array(SIZE);
  const head = findBone(bones, 'Head');
  const neck = findBone(bones, 'Neck');
  const fingers = {};
  for (const [side, pose] of Object.entries(fists ?? {})) {
    fingers[side] = pose.filter(joint => bones.has(joint.name))
      .map(joint => ({ bone: bones.get(joint.name), closed: joint.rotation, saved: new THREE.Quaternion() }));
  }
  let curled = null;
  let attackKey = null;

  function target(attack) {
    if (!attack) { goal.fill(0); attackKey = null; return; }
    const key = attack.id ?? `${attack.weapon}:${attack.step ?? 0}`;
    if (key !== attackKey) { initial.set(cur); attackKey = key; }
    const { cock, strike, follow, guard } = poseFor(attack);
    const p = clamp01(attack.progress ?? 0);
    let from, to, k;
    if (attack.phase === 'windup') {
      if (p < COCK) { from = initial; to = cock; k = smooth(p / COCK); }
      else { from = cock; to = strike; k = smooth((p - COCK) / (1 - COCK)); }
    } else if (attack.phase === 'active') { from = strike; to = follow; k = smooth(p); }
    else {
      // Las manos regresan a guardia antes de que el torso termine de recuperarse.
      const retract = smooth(clamp01(p / .6));
      const release = 1 - smooth(clamp01((p - .35) / .65));
      for (let i = 0; i < SIZE; i++) {
        goal[i] = i < RA ? follow[i] * (1 - smooth(p))
          : (follow[i] + (guard[i] - follow[i]) * retract) * release;
      }
      return;
    }
    for (let i = 0; i < SIZE; i++) {
      const a = from ? from[i] : 0, b = to ? to[i] : 0;
      goal[i] = a + (b - a) * k;
    }
  }

  const rotate = (bone, x, y, z) => rotateInFrame(frame, bone, x, y, z);

  const overlay = {
    active: false,
    restoreFingers() {
      if (curled) for (const joint of curled) joint.bone.quaternion.copy(joint.saved);
      curled = null;
    },
    reset() { cur.fill(0); goal.fill(0); initial.fill(0); attackKey = null; overlay.active = false; },
    apply(dt, attack, clipPunch = false) {
      target(attack);
      const salida = attack?.weapon === 'punos' && SALIDA_PUNO[attack.resultado];
      if (salida) {
        const peso = pesoSalida(attack);
        goal[TX] += salida.carga * peso;
        goal[TY] += salida.giro * (attack.desvio || 1) * peso;
        goal[attackSide(attack) === 'L' ? LF : RF] += salida.codo * peso;
      }
      // La curva de fase ya suaviza el gesto. Filtrarla otra vez retrasaba el puño
      // y obligaba a saltar a la extensión al comenzar el intervalo de daño.
      const k = attack ? 1 : 1 - Math.exp(-FOLLOW * Math.max(0, dt));
      let energy = 0;
      for (let i = 0; i < SIZE; i++) {
        cur[i] += (goal[i] - cur[i]) * k;
        energy += Math.abs(cur[i]);
      }
      overlay.active = !!attack || energy > 0.002;
      if (!overlay.active) { cur.fill(0); return; }
      if (!clipPunch) {
        for (const t of torso) rotate(t.bone, cur[TX] * t.share, cur[TY] * t.share, 0);
        for (const a of arms) rotate(a.bone, cur[a.at], cur[a.at + 1], cur[a.at + 2]);
        // Mantener la mirada en el objetivo mientras los hombros giran.
        if (neck) rotate(neck, -cur[TX] * .2, -cur[TY] * .25, 0);
        if (head) rotate(head, -cur[TX] * .35, -cur[TY] * (neck ? .4 : .65), 0);
      }
      if (attack?.weapon === 'punos') {
        const p = clamp01(attack.progress ?? 0);
        const weight = attack.phase === 'windup' ? smooth(clamp01(p / COCK))
          : attack.phase === 'active' ? 1 : 1 - smooth(clamp01(p / CHAIN_AT));
        if (weight > 0) {
          curled = fingers[attackSide(attack)];
          if (curled) for (const joint of curled) {
            joint.saved.copy(joint.bone.quaternion);
            joint.bone.quaternion.slerp(joint.closed, weight);
          }
        }
      }
    }
  };
  return overlay;
}
