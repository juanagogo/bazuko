import { AnimationClip, Euler, Quaternion, Vector3 } from 'three';

// El clip de pie cuelga las manos con los dedos bastante cerrados. Según el
// ancho del hombro y del pantalón entran hasta la palma al cargar el peso
// sobre una pierna. Se reparte la apertura entre hombro, codo y muñeca y
// se sueltan un poco los dedos. Se mide con la ropa de ambos niveles.
const variants = new WeakMap();
const relaxed = new WeakMap();
const across = new Vector3(0, 0, 1);

// Radianes laterales de hombro en los dos bancos de marcha. En el paso
// firme ya hay apertura a la derecha. Al encorvarse se invierte el lado
// que más se acerca a la pierna. Los codos conservan su flexión del clip.
const OPENING = {
  firme: { Right: -.04, Left: .009 },
  normal: { Right: .023, Left: .09 },
  cansado: { Right: .117, Left: .051 },
  run: { Right: .033, Left: .008 }
};

function lateralAngle(gait, side, joint, woman, loaded) {
  if (!gait) {
    if (joint === 'Arm') return (woman ? .099 : .078) + (loaded ? .047 : 0);
    if (joint === 'ForeArm') return woman ? .045 : .025;
    return woman ? .095 : .065;
  }
  if (joint !== 'Arm') return joint === 'ForeArm' ? .03 : .11;
  const reach = OPENING[gait] ?? OPENING.normal;
  const counterweight = loaded === 'Right' ? .06 : loaded === 'Left' ? .01 : 0;
  return reach[side] + counterweight + (woman ? .033 : 0);
}

// La muñeca pasa al lado del muslo dos veces por vuelta. Al correr se
// aparta justo al pasar, sin ensanchar el arco en sus dos extremos.
function runOpening(phase, right) {
  const crossing = Math.cos(2 * Math.PI * (phase - (right ? .74 : .24)));
  return crossing ** 4 * (crossing > 0 ? .16 : .116);
}

// La mano libre recibe la misma relajación con o sin carga en la opuesta.
function relaxFingers(track, bone, woman) {
  if (relaxed.has(track)) return relaxed.get(track);
  const copy = track.clone(), q = new Quaternion();
  for (let i = 0; i < copy.values.length; i += 4) {
    q.fromArray(copy.values, i).slerp(bone.quaternion, woman ? .36 : .3).toArray(copy.values, i);
  }
  relaxed.set(track, copy);
  return copy;
}

// Al cargar el peso o girar el pecho, la mano del lado que baja queda
// sobre el pantalón. Solo los tres gestos con el brazo colgando reciben
// esa compensación. Se mezclan con el mismo peso que el resto del gesto.
function keepArmFree(stances, name, boneName, axis, angle, idle) {
  const stance = stances.get(name);
  if (!stance || stance.entries.some(entry => entry.boneName === boneName)) return;
  const quaternion = new Quaternion().setFromAxisAngle(axis, angle).multiply(idle);
  const entries = [...stance.entries, { boneName, quaternion, peso: 1, dedo: false }];
  stances.set(name, { ...stance, entries });
}

// Mantener la carga fuera del muslo. El giro del brazo se devuelve en la
// muñeca para que el bastón y las asas sigan orientados hacia el suelo.
function carryRoom(stances, bones, first, woman, loaded, fist) {
  const cane = loaded === 'Right';
  const stance = stances.get(cane ? 'cargar-derecha' : 'cargar-izquierda');
  if (!stance) return;
  const pose = new Map(first);
  for (const entry of stance.entries) pose.set(entry.boneName, entry.quaternion);
  const turn = cane ? new Quaternion().setFromEuler(new Euler(-.18, 0, woman ? -.235 : -.203))
    : new Quaternion().setFromAxisAngle(across, woman ? .224 : .2);
  const entries = stance.entries.map(entry => {
    if (cane && entry.dedo) {
      const closed = fist?.find(item => item.name === entry.boneName);
      if (closed) {
        const amount = /Thumb/.test(entry.boneName) ? .32 : .2;
        return { ...entry, quaternion: entry.quaternion.clone().slerp(closed.rotation, amount) };
      }
    }
    if (!entry.boneName.endsWith(loaded + 'Arm') && !entry.boneName.endsWith(loaded + 'Hand')) return entry;
    const parent = new Quaternion();
    for (let p = bones.get(entry.boneName)?.parent; p?.isBone; p = p.parent) {
      parent.premultiply(pose.get(p.name) ?? p.quaternion);
    }
    const q = /Hand$/.test(entry.boneName) ? turn.clone().invert() : turn;
    const quaternion = parent.clone().invert().multiply(q).multiply(parent).multiply(entry.quaternion);
    return { ...entry, quaternion };
  });
  stances.set(stance.name, { ...stance, entries });
}

// Un solo horneado por cuerpo, familia y lado ocupado. Comparten las pistas
// de piernas, espalda, cabeza y toda mano a la que se le asignó un objeto.
export function streetRest(clips, bones, real, library) {
  const clip = clips.idle;
  if (clip?.userData?.source !== 'familia' || !library) return null;
  const woman = real.sexo === 'mujer';
  const carryLeft = real.accesorios?.some(item => item.id === 'bolsa' || item.id === 'maletin');
  // Con pantalón cargo y asas, roomForBag ya ajusta ambos brazos al paso.
  if (woman && real.ropa === 'saco' && carryLeft) return null;
  const loaded = carryLeft ? 'Left' : real.accesorios?.some(item => item.id === 'baston-calle') ? 'Right' : '';
  let byHand = variants.get(clip);
  if (!byHand) variants.set(clip, byHand = new Map());
  if (byHand.has(loaded)) return byHand.get(loaded);

  // El eje vertical de los huesos cambia entre cuerpos y entre ambos
  // brazos. Llevar el giro lateral del modelo al padre de cada hueso.
  const first = new Map();
  for (const track of clip.tracks) {
    if (track.name.endsWith('.quaternion')) first.set(track.name.slice(0, -11), new Quaternion().fromArray(track.values));
  }
  const q = new Quaternion(), stances = new Map(library.stances);
  if (loaded) carryRoom(stances, bones, first, woman, loaded, library.fists?.R);
  const neutral = new Map();
  const slow = ['lento', 'cansado'].includes(clips.walk?.userData.gait);
  function spread(track, gait) {
    const match = /(Left|Right)(Arm|ForeArm|Hand(?:(Index|Middle|Ring|Pinky)\d)?)\.quaternion$/.exec(track.name);
    if (!match || match[1] === loaded) return track;
    const bone = bones.get(track.name.slice(0, -11));
    if (!bone) return track;
    const [, side, joint, finger] = match;
    if (finger) return relaxFingers(track, bone, woman);
    const right = side === 'Right', sign = right ? -1 : 1;
    const copy = track.clone();
    const parent = new Quaternion();
    for (let p = bone.parent; p?.isBone; p = p.parent) parent.premultiply(first.get(p.name) ?? p.quaternion);
    const axis = across.clone().applyQuaternion(parent.invert());
    const angle = lateralAngle(gait, side, joint, woman, loaded);
    const turn = new Quaternion().setFromAxisAngle(axis, sign * angle);
    if (!gait && joint !== 'Hand') {
      const idle = first.get(bone.name).clone().premultiply(turn);
      if (joint === 'Arm') {
        if (right) keepArmFree(stances, 'cambiar-peso', bone.name, axis, woman ? -.04 : -.058, idle);
        const yaw = right && !woman && real.edad === 'mayor' ? .038 : .021;
        keepArmFree(stances, right ? 'mirar-izquierda' : 'mirar-derecha', bone.name, axis, right ? -yaw : yaw, idle);
        // BodyLanguage reduce el braceo hacia esta referencia. Mantener
        // sitio para la mano aunque el paso vaya muy cansado.
        const offset = slow ? (right ? -.155 : .115) : (right ? -.025 : 0);
        idle.premultiply(q.setFromAxisAngle(axis, offset));
      }
      neutral.set(bone.name, idle);
    }
    for (let i = 0; i < copy.values.length; i += 4) {
      if (gait === 'run' && joint === 'Arm') {
        const phase = copy.times[i / 4] / clips.run.duration;
        turn.setFromAxisAngle(axis, sign * (angle + runOpening(phase, right)));
      }
      q.fromArray(copy.values, i).premultiply(turn).toArray(copy.values, i);
    }
    return copy;
  }
  function free(source, gait) {
    const tracks = source.tracks.map(track => spread(track, gait));
    const result = new AnimationClip(source.name, source.duration, tracks, source.blendMode);
    result.userData = source.userData;
    return result;
  }
  const idle = free(clip, null);
  const walk = clips.walk && free(clips.walk, slow ? 'cansado' : clips.walk.userData.gait);
  const run = clips.run && free(clips.run, 'run');
  const arms = library.style.arms.map(item => neutral.has(item.boneName)
    ? { ...item, quaternion: neutral.get(item.boneName) } : item);
  const result = { idle, walk, run, library: { ...library, stances, style: { ...library.style, arms } } };
  byHand.set(loaded, result);
  return result;
}
