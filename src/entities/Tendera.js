import * as THREE from 'three';
import { createRealisticCharacter } from '../character/RealisticCharacter.js';
import { createCharacter } from '../character/character.js';
import { MeshKit, rgb } from '../world/bogota/MeshKit.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { SHOP_COUNTER, SHOP_FLOOR } from './shopModel.js';
import { ManosTendera } from './manosTendera.js';
import { despensa } from './surtidoEsquinita.js';

const X = -.13, Z = -.70;
const { lerp, smoothstep } = THREE.MathUtils;
const gesto = (t, a, b, c, d) => smoothstep(t, a, b) * (1 - smoothstep(t, c, d));

// El distrito ya precargó los dos niveles de detalle. Aprovechamos los archivos de
// esa edad con un esqueleto, unos tintes y un mezclador propios.
function vestuario(npcs) {
  const vecinas = npcs.filter(n => n.fullChar?.animationProfile && n.lodChar && n.look?.real?.sexo === 'mujer');
  const referencia = vecinas.find(n => n.look.real.edad === 'mayor') ??
    vecinas.find(n => n.look.real.edad === 'adulto') ?? vecinas[0];
  if (!referencia) return null;
  const { edad } = referencia.look.real;
  const prendas = vecinas.map(n => n.look.real).filter(v => v.edad === edad);
  const elegir = (pieza, orden) => orden.find(id => prendas.some(v => v[pieza] === id)) ?? prendas[0][pieza];
  const real = {
    sexo: 'mujer', edad, barba: 'ninguna', pelo: elegir('pelo', ['cola', 'melena', 'corto', 'largo']),
    ropa: elegir('ropa', ['saco', 'blusa', 'sudadera']), calzado: elegir('calzado', ['zapatos', 'tenis']),
    talla: { alto: .97, ancho: .97 },
    tonos: { arriba: '#92354c', abajo: '#29384a', patron: 'franela', patronColor: '#e3b594' }
  };
  return { andar: referencia.andar, look: {
    nombre: 'Doña Rosa', piel: 2, peloColor: edad === 'mayor' ? 5 : 1, ojos: 0, desgaste: 0,
    delantal: 'tinto', acabadoCivil: true, real
  } };
}

// Bolsa de papel con fuelles, doblez, cinta de la tienda y tirilla de la cuenta.
function paquete() {
  const k = new MeshKit(), papel = rgb('#c99966'), cinta = rgb('#843932');
  k.frustum(0, 0, 0, .108, .172, .121, .185, .129, papel, { bottom: .62, skipTop: true });
  k.frustum(0, 0, .108, .147, .185, .129, .176, .016, rgb('#deb788'));
  k.box(0, .142, .012, .18, .024, .012, rgb('#ac784b'), { rotation: [-.66, 0, 0] });
  k.box(0, .059, .063, .024, .107, .004, cinta, { rotation: [.038, 0, 0] });
  k.box(0, .128, .038, .024, .065, .004, cinta, { rotation: [-.96, 0, 0] });
  const tinta = rgb('#786859');
  k.box(.042, .083, .067, .049, .07, .002, rgb('#f2e8cd'), { rotation: [-.055, 0, .07] });
  for (const [y, ancho] of [[.102, .03], [.091, .032], [.086, .028], [.078, .029], [.066, .018]]) {
    k.box(.042, y, .069 - (y - .083) * .055, ancho, .0023, .001, tinta, { rotation: [0, 0, .07] });
  }
  k.box(-.057, .044, .064, .041, .004, .002, rgb('#935945'));
  k.box(-.057, .037, .064, .03, .003, .002, rgb('#935945'));
  k.box(0, .001, 0, .172, .002, .121, rgb('#98734f'));
  const mesh = new THREE.Mesh(k.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'Encargo de La Esquinita';
  return mesh;
}

function sombraPaquete() {
  const k = new MeshKit({ alpha: true });
  const centro = [0, 0, 0, .48], borde = [0, 0, 0, 0];
  const punto = (x, z, escala) => [.132 * x * escala, 0, .089 * z * escala];
  const esquinas = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  k.quad(...esquinas.map(([x, z]) => punto(x, z, .56)), centro, { facing: [0, 1, 0] });
  for (let i = 0; i < 4; i++) {
    const [a, b] = esquinas[i], [c, d] = esquinas[(i + 1) % 4];
    k.quad(punto(a, b, .56), punto(c, d, .56), punto(c, d, 1), punto(a, b, 1),
      [centro, centro, borde, borde], { facing: [0, 1, 0] });
  }
  return new THREE.Mesh(k.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
}

function lapiz() {
  const k = new MeshKit();
  k.tube([[0, 0, 0], [0, .004, 0]], .0013, 5, rgb('#2e2d2f'));
  k.frustum(0, 0, .004, .014, .002, .002, .008, .008, rgb('#d1ad89'));
  k.tube([[0, .014, 0], [0, .131, 0]], .0045, 6, rgb('#ae3534'), { flat: true });
  k.tube([[0, .131, 0], [0, .139, 0]], .0047, 6, rgb('#bcbab0'));
  k.tube([[0, .139, 0], [0, .147, 0]], .0044, 6, rgb('#d19992'));
  return new THREE.Mesh(k.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
}

function ubicar(body) {
  body.group.position.set(X, SHOP_FLOOR, Z);
  body.group.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = false;
    if (o.material.userData.streetSurface === 'shoes') o.visible = false;
  });
  return body;
}

/** Persona del mostrador. No circula, no ocupa un cupo de peatón ni toma decisiones del juego. */
export class Tendera {
  constructor(shop, npcs, surtido) {
    this.shop = shop;
    this.root = new THREE.Group();
    this.root.name = 'Doña Rosa';
    this.root.visible = false;
    this.bag = paquete();
    this.pen = lapiz();
    this.shadow = sombraPaquete();
    this.surtido = surtido;
    this.root.add(this.bag, this.pen, this.shadow);
    shop.add(this.root);
    this.time = 0;
    this.sale = this.greeting = this.question = Infinity;
    this.attention = 0;
    this.acc = 0;
    this.contact = { left: new THREE.Vector3(), right: new THREE.Vector3(), yaw: 0, lean: 0, weight: 1, basket: true };
    this.pose = { conversationEye: new THREE.Vector3(), movement: { reply: { smile: false } } };
    this.ready = this._vestir(vestuario(npcs));
  }

  async _vestir(ropa) {
    if (ropa) {
      const crear = lod => createRealisticCharacter(ropa.look, {
        lod, andar: ropa.andar, poseBicicleta: lod, buildVisual: withVisualRandom
      });
      let cerca;
      try {
        // Solo se montan recursos en caché. No mantener el generador visual durante una espera.
        const primero = await crear(true);
        if (this.disposed) return primero.dispose();
        this.lod = ubicar(primero);
        cerca = await crear(false);
        if (this.disposed) return cerca.dispose();
        this.manos = withVisualRandom(() => new ManosTendera(cerca.group));
        this.full = ubicar(cerca);
      } catch (error) {
        cerca?.dispose();
        console.warn('La Esquinita usa la tendera ligera.', error);
      }
    }
    if (!this.lod && !this.disposed) {
      // En un barrio sin vecinas no hay ninguna pieza femenina precargada.
      this.lod = ubicar(withVisualRandom(() => createCharacter({
        nombre: 'Doña Rosa', cuerpo: 'b', piel: 2, pelo: 'cola', peloColor: 5, barba: 'ninguna',
        arriba: 'rayas', arribaColor: 8, cabeza: 'nada', desgaste: 0, estatura: 1.08
      })));
    }
  }

  entregar() {
    // Varios artículos seguidos se empacan en la misma bolsa sin reiniciar el gesto a medio recorrido.
    if (this.sale > 1.62) this.sale = 0;
    else this.otro = true;
  }

  update(elapsed, player, camera, distance2, open) {
    if (!this.lod) return;
    const dt = THREE.MathUtils.clamp(elapsed, 0, .12);
    this.acc += dt;
    const near = open || distance2 < (this.detalle?.visible ? 81 : 49);
    if (near && !this.detalle) {
      this.detalle = withVisualRandom(() => despensa(this.surtido));
      this.root.add(this.detalle);
    }
    if (this.detalle) this.detalle.visible = near;
    this.pen.visible = this.shadow.visible = near;
    const body = near && this.full ? this.full : this.lod;
    const change = body !== this.body;
    if (!change && this.root.visible && !near && this.acc < .125) return;
    if (change) {
      const motion = this.body?.motionState?.();
      this.body?.group.removeFromParent();
      if (motion) body.applyMotion(motion);
      this.root.add(body.group);
      this.body = body;
    }
    if (!this.root.parent) this.shop.add(this.root);
    this.root.visible = true;
    this.time += this.acc;
    this._atender(this.acc, player, camera, open);
    this.acc = 0;
  }

  _atender(dt, player, camera, open) {
    const { time, bag, pen, body, pose, contact } = this;
    const at = this.shop.position;
    const dx = player.x - at.x - X, dz = player.z - at.z;
    const here = open || (dz > .1 && dx * dx + dz * dz < (this.here ? 18 : 12));
    if (here && !this.here) this.greeting = 0;
    if (open && !this.open) this.question = 0;
    this.open = open;
    this.here = here;
    this.attention += ((here ? 1 : 0) - this.attention) * -Math.expm1(-dt * 5);
    this.greeting += dt;
    this.question += dt;
    this.sale += dt;
    if (this.otro && this.sale > 1.62) { this.sale = 0; this.otro = false; }

    const preparar = gesto(this.sale, 0, .26, 1.33, 1.62);
    const alzar = gesto(this.sale, .25, .53, 1.06, 1.36);
    const ofrecer = gesto(this.sale, .32, .72, .95, 1.34);
    const saludo = gesto(this.greeting, .18, .45, .64, 1.06);
    const pedido = gesto(this.question, .07, .34, .55, .94);
    const giro = Math.max(saludo, pedido) * (1 - preparar);
    const repasar = Math.sin(time * 4.3) * .024 + Math.sin(time * 20.8) * .003;
    const anotar = gesto(time % 5.8, .25, .68, 2.85, 3.38) * (1 - this.attention);
    const escribir = (1 - smoothstep(this.attention, .06, .88)) * (1 - preparar);
    pen.position.set(lerp(-.297, -.233 + repasar, escribir), SHOP_COUNTER + .023 - .005 * escribir,
      lerp(-.22, -.293 + .035 * Math.sin(time * 2.6), escribir));
    pen.rotation.set(lerp(-Math.PI / 2, -.29, escribir), 0, .41 * escribir);

    // Los dedos sujetan el papel por los costados. La sombra queda en el mostrador al levantarlo.
    bag.position.set(-.102 - .02 * ofrecer, SHOP_COUNTER + .11 * alzar, -.235 + .18 * ofrecer);
    this.shadow.position.set(bag.position.x, SHOP_COUNTER + .001, bag.position.z);
    this.shadow.material.opacity = 1 - .65 * alzar;
    contact.lean = .043 + .077 * anotar + .22 * ofrecer;
    contact.right.set(-.29, 1.312 + .003 * Math.sin(time * 1.8), -.315);
    contact.right.x = lerp(contact.right.x, pen.position.x - .023, escribir);
    contact.right.y = lerp(contact.right.y, pen.position.y + .05, escribir);
    contact.right.z = lerp(contact.right.z, pen.position.z - .015, escribir);
    contact.left.set(.077 - .031 * giro, 1.302 + .237 * giro + .003 * Math.cos(time * 2), -.30 + .04 * giro);
    for (const hand of [contact.left, contact.right]) {
      hand.x = lerp(hand.x, bag.position.x + (hand === contact.left ? .113 : -.113), preparar);
      hand.y = lerp(hand.y, bag.position.y + .069, preparar);
      hand.z = lerp(hand.z, bag.position.z, preparar);
      hand.add(at);
    }

    // Al sumar la cuenta baja los ojos. Al atender vuelve a mirar al cliente y asiente.
    const mirar = this.attention * (1 - .94 * gesto(this.sale, .02, .18, .34, .64));
    pose.conversationEye.set(at.x - .17 - .13 * anotar, at.y + 1.29, at.z - .2);
    const destino = open ? camera.position : player;
    pose.conversationEye.x = lerp(pose.conversationEye.x, destino.x, mirar);
    pose.conversationEye.y = lerp(pose.conversationEye.y, destino.y + (open ? 0 : 1.57), mirar);
    pose.conversationEye.z = lerp(pose.conversationEye.z, destino.z, mirar);
    pose.conversationNod = .14 * saludo - .12 * pedido + .17 * gesto(this.sale, .63, .81, .85, 1.12) - contact.lean;
    pose.movement.reply.smile = giro > .26 || ofrecer > .5;
    pose.speaking = pedido > .38 && !preparar;
    if (body === this.full) this.manos.restaurar();
    else body.clearHandContact();
    if (body.animationProfile) body.update(dt, pose);
    else withVisualRandom(() => body.update(dt, pose));
    if (body === this.full) {
      bag.position.z -= this.manos.aplicar(contact, giro, escribir, preparar);
      this.shadow.position.z = bag.position.z;
    } else body.fitHandContact(contact);
  }

  dispose() {
    this.disposed = true;
    this.root.removeFromParent();
    this.lod?.dispose();
    this.full?.dispose();
    this.detalle?.geometry.dispose();
    this.detalle?.material.map.dispose();
    this.detalle?.material.dispose();
    for (const mesh of [this.bag, this.pen, this.shadow]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
