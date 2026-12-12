import { Color, MathUtils, Matrix4, Vector3 } from 'three';
import { createRealisticCharacter } from '../../character/RealisticCharacter.js';
import { streetSkinColor } from '../../character/streetMaterials.js';
import { prefiereMovimientoReducido } from '../../utils/movimientoReducido.js';
import { reactTrafficDriver } from './trafficDriver.js';
import { withVisualRandom } from './VisualRandom.js';

const QUALITY = {
  baja: { count: 2, enter: 5, interval: 1 / 20 },
  media: { count: 3, enter: 7, interval: 1 / 30 },
  alta: { count: 4, enter: 9, interval: 1 / 60 }
};
const SKIN = { '#e0b08a': 1, '#c68a5e': 2, '#9a6440': 3, '#6e4529': 5 };
const STYLES = ['corto', 'rapado', 'crespo', 'melena'];
const TROUSERS = ['#354966', '#373938', '#4a5362', '#544535'];
const MAX_TRIANGLES = 6800, MAX_MESHES = 5;

// Solo combinaciones de cuerpo, prenda y pelo que ya cargó la gente del barrio.
// Los pies y los accesorios quedan fuera. No se cambia el modelo del peatón.
function outfits(npcs) {
  const choices = new Map();
  for (const npc of npcs) {
    const model = npc.lodChar, real = model?.look?.real;
    if (!real || !model.group || !real.pelo || real.pelo === 'calvo') continue;
    const { sexo, edad, ropa, pelo } = real;
    const key = [sexo, edad, ropa, pelo].join('/');
    if (choices.has(key)) continue;
    let count = 0, proxy = false;
    model.group.traverse(o => {
      if (!o.isSkinnedMesh) return;
      if (/body_lod/i.test(o.name)) proxy = true;
      if (['hair', 'skin', 'eyes', 'fabric'].includes(o.material.userData.streetSurface)) {
        count += o.geometry.index.count / 3;
      }
    });
    if (proxy && count <= MAX_TRIANGLES) choices.set(key, { sexo, edad, ropa, pelo, count });
  }
  if (!choices.size) return [];
  const all = [...choices.values()], chosen = [];
  for (const style of STYLES) {
    let best, score = Infinity;
    for (const item of all) {
      const cost = item.count + (item.pelo === style ? 0 : 2200)
        + (chosen.includes(item) ? 6000 : 0)
        + (chosen.some(o => o.sexo === item.sexo && o.edad === item.edad) ? 1600 : 0);
      if (cost < score) { best = item; score = cost; }
    }
    chosen.push(best);
  }
  return chosen;
}

// Al levantar ambos brazos, dos triángulos largos del cuerpo simplificado
// asoman bajo las mangas de la camiseta holgada. Recoger solo la cara de
// la sisa, dentro de la copia de piel propia, antes de subirla a la GPU.
function fitSleeves(mesh) {
  const { position, normal, skinIndex } = mesh.geometry.attributes;
  const { bones, boneInverses } = mesh.skeleton;
  const center = new Vector3(), p = new Vector3(), n = new Vector3();
  const inverse = mesh.bindMatrix.clone().invert();
  for (let j = 0; j < bones.length; j++) {
    if (!/(Right|Left)Arm$/.test(bones[j].name)) continue;
    center.setFromMatrixPosition(boneInverses[j].clone().invert()).applyMatrix4(inverse);
    center.y -= .055;
    center.z += .046;
    for (let i = 0; i < position.count; i++) {
      if (skinIndex.getX(i) !== j) continue;
      p.fromBufferAttribute(position, i);
      const weight = 1 - MathUtils.smoothstep(p.distanceTo(center), .036, .12);
      if (!weight) continue;
      p.addScaledVector(n.fromBufferAttribute(normal, i), -.025 * weight);
      position.setXYZ(i, p.x, p.y, p.z);
    }
  }
}

// La melena bob02 cae sobre el ojo derecho. Peinar el mechón hacia la sien
// siguiendo su diagonal, con el origen ajustado a la altura de cada cabeza.
function combFringe(mesh) {
  const hair = mesh.geometry.clone(), { position, normal } = hair.attributes;
  hair.computeBoundingBox();
  const top = hair.boundingBox.max, lift = new Vector3(-.021, .034, -.008);
  const slope = new Vector3(), n = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const dx = x + .015, dy = y - top.y + .127 - .9 * dx, dz = z - top.z + .002;
    const width = dx < 0 ? .085 : .05;
    const weight = Math.exp(-((dx / width) ** 2 + (dy / .075) ** 2 + (dz / .072) ** 2));
    position.setXYZ(i, x + lift.x * weight, y + lift.y * weight, z + lift.z * weight);
    // La inversa transpuesta del desplazamiento conserva el suavizado
    // original entre las islas de la textura, incluso bajo el sol lateral.
    const up = dy / .075 ** 2;
    slope.set(dx / width ** 2 - .9 * up, up, dz / .072 ** 2).multiplyScalar(-2 * weight);
    n.fromBufferAttribute(normal, i);
    n.addScaledVector(slope, -lift.dot(n) / (1 + lift.dot(slope))).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  hair.computeBoundingBox();
  hair.computeBoundingSphere();
  mesh.geometry = hair;
  // El material, al igual que este corte, pertenece solo a la conductora.
  mesh.material.addEventListener('dispose', () => hair.dispose());
}

// Reutilizar las islas y los tejidos de la ropa de calle. Al reasignar la
// persona se actualizan los colores incluso si ya se precalentó el programa.
function bindClothes(material, tint) {
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    const u = shader.uniforms;
    u.uStreetTop.value = tint.top;
    u.uStreetBottom.value = tint.bottom;
    u.uStreetPatternColor.value = tint.accent;
    u.uStreetPattern = tint.pattern;
  };
}

async function createDriver({ sexo, edad, ropa, pelo }) {
  const tonos = { arriba: '#ffffff', abajo: TROUSERS[0] };
  const character = await createRealisticCharacter({
    piel: 2, peloColor: 0, ojos: 0, desgaste: .25,
    real: { sexo, edad, ropa, pelo, tonos, barba: 'ninguna', calzado: 'descalzo', cabeza: 'sin-sombrero' }
  }, { lod: true, acabadoCivil: true, poseBicicleta: true, buildVisual: withVisualRandom });
  const tint = { top: new Color(), bottom: new Color(tonos.abajo), accent: new Color(), pattern: { value: 0 } };
  const materials = [];
  let triangles = 0, meshes = 0;
  withVisualRandom(() => character.group.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    meshes++;
    mesh.castShadow = false;
    if (!mesh.skeleton.boneTexture) mesh.skeleton.computeBoneTexture();
    triangles += mesh.geometry.index.count / 3;
    const kind = mesh.material.userData.streetSurface;
    if (kind === 'fabric') bindClothes(mesh.material, tint);
    if (kind === 'skin' && ropa === 'rota') fitSleeves(mesh);
    if (kind === 'hair' && pelo === 'melena' && /bob02/i.test(mesh.name)) combFringe(mesh);
    if (kind === 'skin' || kind === 'hair') materials.push(mesh.material);
  }));
  if (triangles > MAX_TRIANGLES || meshes > MAX_MESHES) { character.dispose(); return null; }
  const bodyId = sexo + '-' + (sexo === 'mujer' && edad === 'adulto' ? 'adulta' : edad);
  return { character, materials, tint, bodyId, triangles, car: null, pose: {}, elapsed: 0 };
}

function assign(slot, car) {
  const look = car._civilDriver.geometry.userData.trafficLook;
  const { tint } = slot;
  tint.top.set(look.shirt);
  tint.bottom.set(TROUSERS[look.style]);
  tint.pattern.value = [1, 0, 2, 0][look.style];
  tint.accent.copy(tint.top).lerp(tint.bottom, .42);
  for (const material of slot.materials) {
    switch (material.userData.streetSurface) {
      case 'skin': streetSkinColor(SKIN[look.skin], slot.bodyId, material.color); break;
      case 'hair': material.color.set(look.hair).addScalar(.012); break;
    }
  }
  slot.car = car;
  slot.elapsed = slot.phase = 0;
  slot.pose.group = car.group;
  slot.pose.vehicle = car.vehicle;
  slot.pose.driverCabin = car.driverCabin;
  slot.pose.steeringWheelTurn = 0;
}

function release(slot) {
  const car = slot.car;
  if (!car) return;
  slot.character.leaveDriver(car.driver);
  if (!car._disposed && !car._playerDriver?.visible) {
    if (slot.pose.steeringWheelTurn) car.vehicle.girarVolante?.(0);
    const mesh = car._civilDriver;
    mesh.visible = car._detailNear && !car._simple;
    reactTrafficDriver(mesh, car._balanceo);
  }
  slot.car = slot.hit = slot.impact = null;
  slot.pose = {};
}

// El balanceo ya se mide en los ejes del carro. La pose al volante recibe
// la normal del contacto en el mundo, sin comunicar nada al motor físico.
function impact(slot) {
  const car = slot.car, hit = car._balanceo;
  if (hit !== slot.hit) {
    slot.hit = hit;
    slot.impact = null;
    if (hit) {
      const yaw = car.group.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
      const a = hit.cabeceo / .088, b = -hit.ladeo / .12;
      // La amplitud de la pose es proporcional a la raíz de la fuerza.
      // Un roce debe inclinar menos la cabeza que un golpe de frente.
      const amplitude = Math.hypot(a, b), inverse = amplitude ? 1 / amplitude : 0;
      slot.impact = { nx: (a * c + b * s) * inverse, nz: (-a * s + b * c) * inverse,
        fuerza: Math.min(1, amplitude ** 2) };
    }
  }
  if (hit) slot.impact.t = hit.t;
  return hit && prefiereMovimientoReducido() ? null : slot.impact;
}

function move(slot, vehicle, dt, interval, first) {
  const { car, pose } = slot;
  car._civilDriver.visible = false;
  slot.elapsed += dt;
  // Conservar la fracción entre fotogramas. A 75 Hz, perderla reduciría
  // los 60 gestos por segundo de la calidad alta a solo 37.
  slot.phase += dt;
  if (!first && slot.phase + 1e-6 < interval && slot.hit === car._balanceo &&
      slot.impact?.t === car._balanceo?.t) return;
  slot.phase = Math.max(0, (slot.phase + 1e-6) % interval - 1e-6);
  pose._steering = car._steering;
  // Pasar por el centro no debe crear y soltar la moldura por cada pequeña
  // corrección de rumbo. El cero exacto devuelve la geometría común.
  const deadZone = pose.steeringWheelTurn ? .003 : .011;
  const turn = Math.abs(car._steering) < deadZone ? 0 : car._steering * 1.32;
  if (Math.abs(turn - pose.steeringWheelTurn) > .001 || (!turn && pose.steeringWheelTurn)) {
    pose.steeringWheelTurn = turn;
    withVisualRandom(() => car.vehicle.girarVolante?.(turn));
  }
  const posed = slot.character.drivePose(car.driver, pose, slot.elapsed, vehicle.speed, impact(slot));
  slot.elapsed = 0;
  if (!posed) release(slot);
}

/** Reserva acotada para la vista principal. Fuera de ella sigue la figura de
 * 240 triángulos. Ninguna malla ni textura se construye al cambiar de asiento. */
export class TrafficDriverDetail {
  constructor() {
    this.slots = [];
    this.identity = new WeakMap();
    this.project = new Matrix4();
    this.eye = new Vector3();
    this.candidates = [];
    this.scores = [];
  }

  async preload(npcs) {
    this.dispose();
    const token = this.token = {};
    for (const look of outfits(npcs)) {
      let slot;
      try { slot = await createDriver(look); }
      catch (error) {
        console.warn('Se conserva el conductor sencillo del tráfico.', error);
        continue;
      }
      if (!slot) continue;
      if (token !== this.token) { slot.character.dispose(); return; }
      this.slots.push(slot);
    }
  }

  get models() { return this.slots.map(slot => slot.character.group); }

  update(camera, vehicles, quality, dt = 0) {
    if (!this.slots.length) return;
    const { count, enter, interval } = QUALITY[quality] ?? QUALITY.baja;
    const { project, eye, candidates, scores } = this;
    camera.updateWorldMatrix(true, false);
    project.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const focal = MathUtils.clamp(camera.projectionMatrix.elements[5] / 1.92, .8, 1.6);
    const range = enter * focal, limit = Math.min(count, this.slots.length);
    const origin = camera.position;
    candidates.length = scores.length = 0;
    for (const v of vehicles) {
      const car = v.car;
      if (!car._civilDriver || car._disposed || !car.driver.visible || !car.group.visible ||
          !car._detailNear || car._simple || car.driven || car._playerDriver?.visible) continue;
      if (car.position.distanceToSquared(origin) > (range + 5) ** 2) continue;
      const slot = this.identity.get(car), owned = slot?.car === car;
      car.driver.localToWorld(eye.set(0, car.driverCabin.wheel.y + .2, 0));
      const distance = eye.distanceToSquared(origin);
      if (distance > (range + (owned ? 1.5 : 0)) ** 2) continue;
      const yaw = car.group.rotation.y;
      const front = ((origin.x - eye.x) * Math.cos(yaw) - (origin.z - eye.z) * Math.sin(yaw)) /
        Math.max(.1, Math.sqrt(distance));
      eye.applyMatrix4(project);
      if (eye.z > 1 || eye.z < -1 || Math.abs(eye.x) > 1.14 || Math.abs(eye.y) > 1.16) continue;
      // Priorizar las caras por el panorámico, en especial las del taxi.
      // Un margen para quien ya va sentado evita alternar entre dos vecinos.
      const score = distance * (1 + .45 * (eye.x ** 2 + eye.y ** 2)) * (1 - .33 * front)
        * (owned ? .68 : 1) * (car.kind === 'taxi' ? .79 : 1);
      // Dos coches que se vieron por separado pueden volver a coincidir.
      // Conservar la persona del más visible y dejar hueco para el siguiente.
      if (slot) {
        const same = candidates.findIndex(other => this.identity.get(other.car) === slot);
        if (same >= 0) {
          if (scores[same] <= score) continue;
          candidates.splice(same, 1);
          scores.splice(same, 1);
        }
      }
      let i = candidates.length;
      while (i && score < scores[i - 1]) i--;
      if (i === limit) continue;
      for (let j = Math.min(limit - 1, candidates.length); j > i; j--) {
        candidates[j] = candidates[j - 1];
        scores[j] = scores[j - 1];
      }
      candidates[i] = v;
      scores[i] = score;
    }
    for (const slot of this.slots) {
      if (slot.car && !candidates.some(v => v.car === slot.car)) release(slot);
    }
    // Reservar primero los rostros ya conocidos, aunque un vehículo nuevo
    // y con el mismo peinado esté algo más cerca de la cámara.
    for (const vehicle of candidates) {
      const slot = this.identity.get(vehicle.car);
      if (!slot) continue;
      const first = !slot.car;
      if (first) assign(slot, vehicle.car);
      move(slot, vehicle, dt, interval, first);
    }
    for (const vehicle of candidates) {
      const { car } = vehicle;
      if (this.identity.has(car)) continue;
      const preferred = this.slots[car._civilDriver.geometry.userData.trafficLook.style];
      const slot = preferred && !preferred.car ? preferred : this.slots.find(s => !s.car);
      if (!slot) continue;
      this.identity.set(car, slot);
      assign(slot, car);
      move(slot, vehicle, dt, interval, true);
    }
  }

  dispose() {
    this.token = null;
    for (const slot of this.slots) {
      release(slot);
      slot.character.dispose();
    }
    this.candidates.length = this.slots.length = 0;
    this.identity = new WeakMap();
  }
}
