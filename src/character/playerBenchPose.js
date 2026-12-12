import { Ray, Vector3 } from 'three';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { PoseRig } from './poseRig.js';
import { posePlayerBench } from './stances.js';

// La talla cambia la distancia de la cadera al tablón y la inclinación de
// las canillas cambia dónde apoya la suela. Medir sobre la copia de horneado
// evita modificar al personaje o recorrer las mallas durante el movimiento.
function supports(inst, rig, scale) {
  const left = [], right = [], cloth = [], triangles = [], hands = [], p = new Vector3();
  inst.root.traverseVisible(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const type = mesh.material.userData.streetSurface;
    if (type !== 'fabric' && type !== 'shoes' && type !== 'skin') return;
    const probe = mesh.clone(false);
    probe.bindMatrixInverse.identity();
    probe.skeleton = {
      bones: mesh.skeleton.bones.map(bone => rig.bones.get(bone.name)),
      boneInverses: mesh.skeleton.boneInverses
    };
    const { attributes: { position, skinIndex }, index } = mesh.geometry, points = [], sole = new Map();
    const isHand = mesh.skeleton.bones.map(b => /Hand/.test(b.name));
    for (const i of new Set(index.array)) {
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
      if (type === 'skin' && isHand[skinIndex.getX(i)]) {
        if (i % 8 === 0) hands.push([probe, i]);
      } else if (p.y < .055 && type !== 'fabric') {
        // Solo el borde inferior de cada zona de la suela puede apoyar.
        const cell = Math.floor(p.x * 60) * 100 + Math.floor(p.z * 60);
        if (!sole.has(cell) || p.y < sole.get(cell).height) sole.set(cell, { side: p.x > 0 ? left : right, height: p.y, i });
      } else if (type === 'fabric' || type === 'skin') {
        if (Math.abs(p.x) < .24 && p.y > .42 && p.y < 1.04) {
          points[i] = new Vector3();
          cloth.push([probe, i, points[i]]);
        }
      }
    }
    for (const { side, i } of sole.values()) side.push([probe, i]);
    for (let k = 0; k < index.count; k += 3) {
      const a = points[index.array[k]], b = points[index.array[k + 1]], c = points[index.array[k + 2]];
      if (a && b && c) triangles.push(a, b, c);
    }
  });
  // Las piernas cortas se apoyan un poco más cerca del canto para que la
  // pantorrilla quede vertical sin despegar la suela ni forzar la rodilla.
  const short = 1.08 - scale.y;
  return {
    height: .469 / scale.y + .15, hipZ: inst.real.sexo === 'mujer' ? .023 + short : -.06 + .65 * short, scale,
    palms: { left: 0, right: 0 }, lift: { left: 0, right: 0 },
    feet: { left: rig.where('leftFoot'), right: rig.where('rightFoot') },
    correction(side) {
      let min = Infinity;
      for (const [mesh, index] of side === 'left' ? left : right) min = Math.min(min, mesh.getVertexPosition(index, p).y);
      return Number.isFinite(min) ? .003 / scale.y - min : 0;
    },
    fitHands() {
      const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
      const gap = { left: Infinity, right: Infinity };
      for (const [mesh, i] of hands) {
        const origin = mesh.getVertexPosition(i, ray.origin).multiply(scale);
        const side = origin.x > 0 ? 'left' : 'right', y = origin.y;
        origin.y += .055;
        origin.z += .1;
        for (let k = 0; k < triangles.length; k += 3) {
          const a = triangles[k], b = triangles[k + 1], c = triangles[k + 2];
          if (origin.x < Math.min(a.x, b.x, c.x) || origin.x > Math.max(a.x, b.x, c.x)
            || origin.z < Math.min(a.z, b.z, c.z) || origin.z > Math.max(a.z, b.z, c.z)) continue;
          if (ray.intersectTriangle(a, b, c, false, p)) gap[side] = Math.min(gap[side], y - p.y);
        }
      }
      for (const side of ['left', 'right']) if (Number.isFinite(gap[side])) {
        // Reservar margen al relieve de la tela y al vaivén respiratorio.
        this.palms[side] = Math.max(-.03, Math.min(.03, (.016 - gap[side]) / scale.y));
      }
    },
    gap() {
      let gap = Infinity;
      for (const [mesh, index, point] of cloth) {
        mesh.getVertexPosition(index, point).multiply(scale);
        point.z += .10;
        if (point.z < -.239 || point.z > .244 || point.y < .3) continue;
        gap = Math.min(gap, point.y - (point.z > .131 ? .463 : .469));
      }
      // Los triángulos grandes del pantalón pueden cruzar el canto aunque
      // todos sus vértices estén fuera o por encima del último listón.
      for (let k = 0; k < triangles.length; k += 3) for (let j = 0; j < 3; j++) {
        const a = triangles[k + j], b = triangles[k + (j + 1) % 3];
        if ((a.z < .244) !== (b.z < .244)) gap = Math.min(gap, a.y + (b.y - a.y) * (.244 - a.z) / (b.z - a.z) - .463);
      }
      return Number.isFinite(gap) ? gap : 0;
    }
  };
}

/** Solo se solicita en la primera sentada del jugador con este conjunto. */
export function bakePlayerSeat(inst, scale) {
  return withVisualRandom(() => {
    const rig = new PoseRig(inst.bodySource);
    rig.applyClip(inst.actions.idle.getClip()).remember();
    const fit = supports(inst, rig, scale);
    for (let pass = 0; pass < 4; pass++) {
      posePlayerBench(rig.reset(), fit, 0);
      const delta = .002 - fit.gap();
      if (Math.abs(delta) < .0005) break;
      fit.height += 1.1 * delta / scale.y;
    }
    fit.fitHands();
    // Ambas clavículas deben seguir a sus manos, incluso si el conjunto
    // compartido de posturas deja una de ellas al clip de respiración.
    const bones = [...inst.bodyLanguage.library.knockout.bones];
    for (const { name } of [rig.joints.leftShoulder, rig.joints.rightShoulder]) {
      if (!bones.some(item => item.boneName === name)) bones.push({ boneName: name });
    }
    const path = [], keys = {};
    for (let i = 0; i < 16; i++) {
      const t = i / 16, key = 'sentarse-' + i;
      posePlayerBench(rig.reset(), fit, t);
      keys[key] = { hip: rig.hips.position.clone(), q: bones.map(({ boneName }) => rig.bones.get(boneName).quaternion.clone()) };
      path.push([key, t]);
    }
    path.push([null, 1]);
    return { path, bones, keys };
  });
}
