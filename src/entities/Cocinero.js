import { Group, MathUtils, Vector3 } from 'three';
import { createRealisticCharacter } from '../character/RealisticCharacter.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { BANDEJA, CUCHARON } from './comedorMostrador.js';
import { ManosCocinero, medidasCocinero } from './manosCocinero.js';
import { cocineroLiviano, vestirCocinero } from './uniformeCocinero.js';

const X = -.14, Z = -.33, PISO = .15;
const { smoothstep } = MathUtils;
const pulso = (t, inicio, cima, fin) => smoothstep(t, inicio, cima) * (1 - smoothstep(t, cima, fin));
const mango = new Vector3(Math.cos(CUCHARON.giro), 0, -Math.sin(CUCHARON.giro));
const reposo = {
  right: new Vector3(CUCHARON.x, CUCHARON.y + CUCHARON.altura, CUCHARON.z).addScaledVector(mango, CUCHARON.agarre),
  left: new Vector3(BANDEJA.x + BANDEJA.asaX, BANDEJA.y + BANDEJA.asaY, BANDEJA.z + BANDEJA.asaZ),
  grip: mango, focus: new Vector3(CUCHARON.x, CUCHARON.y, CUCHARON.z)
};

// Sólo se escogen piezas para las que ya existen los dos niveles en el
// distrito. Pelo y barba pueden omitirse sin descargar archivos.
function uniforme(npcs) {
  const vecinos = npcs.filter(n => n.fullChar?.animationProfile && n.lodChar && n.look?.real?.sexo === 'hombre');
  const modelo = vecinos.find(n => n.look.real.edad === 'mayor') ??
    vecinos.find(n => n.look.real.edad === 'adulto') ?? vecinos[0];
  if (!modelo) return null;
  const { edad } = modelo.look.real;
  const prendas = vecinos.map(n => n.look.real).filter(r => r.edad === edad);
  const pieza = (tipo, opciones, defecto = prendas[0][tipo]) =>
    opciones.find(id => prendas.some(r => r[tipo] === id)) ?? defecto;
  return {
    andar: modelo.andar,
    look: {
      nombre: 'Don Álvaro', piel: 2, peloColor: 5, ojos: 0, desgaste: 0, acabadoCivil: true, delantal: 'fritanga',
      real: {
        sexo: 'hombre', edad, pelo: pieza('pelo', ['rapado', 'corto'], 'calvo'),
        barba: pieza('barba', ['bigote', 'candado'], 'ninguna'),
        ropa: pieza('ropa', ['camisa', 'saco', 'camiseta', 'sudadera']),
        calzado: pieza('calzado', ['zapatos', 'tenis', 'botas']),
        tonos: { arriba: '#28685e', abajo: '#293237', patron: 'liso' }
      }
    }
  };
}

/** Don Álvaro recibe al cliente y trabaja en el espacio local del comedor. */
export class Cocinero {
  constructor(group) {
    this.group = group;
    this.root = withVisualRandom(() => new Group());
    this.root.name = 'Don Álvaro';
    this.root.visible = false;
    this.group.add(this.root);
    this.time = this.acc = this.atencion = 0;
    this.saludo = this.pedido = this.entrega = Infinity;
    this.pose = { conversationEye: new Vector3(), movement: { reply: { hand: 0, wrist: 0 } } };
  }

  preparar(npcs = []) {
    return this.ready ??= this._vestir(uniforme(npcs));
  }

  async _vestir(ropa) {
    if (this.disposed) return;
    if (ropa) {
      let medidas, cuerpo;
      try {
        for (const lod of [false, true]) {
          cuerpo = await createRealisticCharacter(ropa.look, { andar: ropa.andar, lod, buildVisual: withVisualRandom });
          if (this.disposed) return cuerpo.dispose();
          withVisualRandom(() => {
            medidas ??= medidasCocinero(cuerpo.group);
            this._ubicar(cuerpo, medidas);
          });
          if (lod) this.lod = cuerpo;
          else this.full = cuerpo;
          cuerpo = null;
        }
      } catch (error) {
        cuerpo?.dispose();
        console.warn('Modelo alternativo para el comedor.', error);
      }
    }
    if (!this.lod && !this.disposed) {
      this.lod = withVisualRandom(() => this._ubicar(cocineroLiviano()));
    }
  }

  _ubicar(cuerpo, medidas) {
    cuerpo.manos = new ManosCocinero(cuerpo, medidas);
    vestirCocinero(cuerpo, cuerpo.manos);
    cuerpo.group.position.set(X, PISO, Z);
    return cuerpo;
  }

  update(dt, { active, open, near, distance, viewer, pose = reposo }) {
    if (this.disposed || !(this.lod || this.full)) return;
    if (!open && distance > 24) {
      this.root.visible = false;
      this.root.removeFromParent();
      this.aqui = false;
      return;
    }
    if (!active && !open && this.root.visible) return;
    const cerca = open || near || distance < (this.body === this.full ? 9 : 7);
    const cuerpo = cerca && this.full ? this.full : this.lod ?? this.full;
    this.acc += MathUtils.clamp(dt, 0, .12);
    if (this.body !== cuerpo) {
      const estado = this.body?.motionState?.();
      this.body?.group.removeFromParent();
      if (estado) cuerpo.applyMotion?.(estado);
      this.root.add(cuerpo.group);
      this.body = cuerpo;
    } else if (!cerca && this.root.visible && this.acc < .125) return;
    if (!this.root.parent) this.group.add(this.root);
    this.root.visible = true;
    this._atender(this.acc, open, near, viewer, pose);
    this.acc = 0;
  }

  _atender(dt, open, near, viewer, servicio) {
    const { body, pose } = this;
    const aqui = near || open;
    if (aqui && !this.aqui) this.saludo = 0;
    if (open && !this.open) this.pedido = 0;
    if (servicio.delivered && !this.entregado) this.entrega = 0;
    this.aqui = aqui;
    this.open = open;
    this.entregado = servicio.delivered;
    this.time += dt;
    this.saludo += dt;
    this.pedido += dt;
    this.entrega += dt;
    this.atencion += ((aqui ? 1 : 0) - this.atencion) * -Math.expm1(-dt * 6);

    // Saluda con la cabeza. Al servir mira el cucharón y la taza, y al
    // acercar la bandeja vuelve a buscar los ojos de quien la recibe.
    const servir = servicio.serving;
    const ofrecer = servir ? 1 - smoothstep(servicio.progress, 0, .09) + smoothstep(servicio.progress, .69, .89) : 1;
    const mirar = this.atencion * ofrecer;
    const saludo = pulso(this.saludo, .11, .43, .74);
    const pedido = pulso(this.pedido, .02, .27, .66);
    const entrega = pulso(this.entrega, .03, .28, .74);
    const ojo = pose.conversationEye.copy(servicio.focus ?? reposo.focus);
    if (viewer) ojo.lerp(viewer, mirar);
    const respuesta = pose.movement.reply;
    respuesta.yaw = MathUtils.clamp(Math.atan2(ojo.x - X, ojo.z - Z), -.88, .88);
    respuesta.pitch = MathUtils.clamp(Math.atan2(1.78 - ojo.y, Math.hypot(ojo.x - X, ojo.z - Z)), -.4, .4);
    respuesta.nod = pose.conversationNod = .114 * saludo - .08 * pedido + .122 * entrega - .039;
    respuesta.smile = (aqui && this.saludo < 1.18 || this.pedido < 1 || this.entrega < 1.2 || servir) && ofrecer > .41;
    pose.speaking = ofrecer > .75 && (this.pedido < .71 || this.entrega < .55);
    this.root.localToWorld(ojo);
    body.manos.restaurar();
    body.update(dt, pose);
    body.manos.aplicar(this.root, servicio, .113 + .013 * Math.sin(2.12 * this.time), mirar);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.root.removeFromParent();
    this.full?.dispose();
    this.lod?.dispose();
  }
}
