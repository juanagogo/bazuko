import { Matrix4, Quaternion, Vector3 } from 'three';
import { CARJACK } from './CarjackSystem.js';
import { restitucionParqueado } from './EmpujeParqueados.js';
import { contactoCarro, frenarTrafico, impulsoNormal, MIN_ABOLLADURA, UMBRAL_FRENADA } from './impactoCarro.js';
import { alturaPorTrayecto, apoyarCarroAlBajar, huellaRuedas, poseDeApoyo } from './apoyoCarro.js';
import { EntornoCarroFisico, GRUPO_CHASIS, GRUPO_SOLIDO, RAYO_RUEDA } from './EntornoCarroFisico.js';

export const PASO_FISICO = 1 / 60;
export const MAX_PASOS = 6;
const MASA = 1150;
const GRAVEDAD = 9.81;
const ALTURA_MASA = .50;
const ALTO_CHASIS = 1.14;
const SUBIDA_CAJA = .31;
const REPOSO = .27;
const RIGIDEZ = 34;
const AGARRE = 2.4;
// Cerca de la tangencia un solo vértice de la caja redondeada puede recibir
// todo el impulso y torcer un alcance centrado. 2 cm dejan apoyar ambas esquinas.
const CONTACTO_MAXIMO = .02;
const VERTICAL = { x: 0, y: 1, z: 0 };
const CERO = { x: 0, y: 0, z: 0 };
const IDENTIDAD = { x: 0, y: 0, z: 0, w: 1 };
const limitar = (n, min, max) => Math.max(min, Math.min(max, n));
let preparacion;

export function prepararCarroFisico() {
  preparacion ??= import('@dimforge/rapier3d-compat').then(async ({ default: rapier }) => {
    await rapier.init();
    return sistema => new CarroFisico(rapier, sistema);
  });
  return preparacion;
}

class CarroFisico {
  constructor(rapier, sistema) {
    this.sistema = sistema;
    this.carro = sistema.car;
    this.mandos = sistema.mandos;
    this.mundo = new rapier.World({ x: 0, y: -GRAVEDAD, z: 0 });
    this.mundo.timestep = PASO_FISICO;
    this.mundo.maxCcdSubsteps = 4;
    try {
      this.entorno = new EntornoCarroFisico(rapier, this.mundo, sistema);
      this.obstaculos = this.entorno.obstaculos;
      this.suelo = (x, z, y) => this.entorno.altura(x, z, y);
      const { x, y, z } = this.carro.position;
      this.nivel = this.suelo(x, z, y);
      this.entorno.actualizar(x, z, y);
      this.rotacion = new Quaternion().setFromAxisAngle(VERTICAL, this.carro.group.rotation.y);
      this.rotacionAnterior = new Quaternion();
      this.relativa = new Quaternion();
      this.centro = new Vector3();
      this.centroAnterior = new Vector3();
      this.pie = new Vector3();
      this.frente = new Vector3();
      this.lineal = new Vector3();
      this.angular = new Vector3();
      this.angularAnterior = new Vector3();
      this.ejesContacto = new Matrix4();
      this.margenContacto = new Vector3();
      this.solidosProximos = [];
      this.reunirSolido = collider => {
        const entrada = this.entorno.porCollider.get(collider.handle);
        if (entrada && !entrada.isBus) this.solidosProximos.push(collider);
        return true;
      };
      this.ruedas = huellaRuedas(this.carro);
      for (const rueda of this.ruedas) {
        rueda.alturaAnclaje = rueda.radio + REPOSO - GRAVEDAD / (4 * RIGIDEZ);
        rueda.anclaje = new Vector3(rueda.x, rueda.alturaAnclaje - ALTURA_MASA, rueda.z);
      }
      const apoyo = poseDeApoyo(this.carro, this.suelo, this.nivel, this.ruedas);
      this.rotacion.multiply(apoyo.rotacion);
      this.centro.set(0, ALTURA_MASA, 0).applyQuaternion(this.rotacion).add(this.carro.position);
      this.centro.y += apoyo.altura - y;
      this.entorno.actualizarRuedas(this.ruedas, this.centro, this.rotacion, this.mandos.giro);
      // La primera consulta de las ruedas necesita que las superficies ya estén en el índice.
      this.mundo.step();
      this._crearChasis(rapier, sistema.speed);
      this._crearRuedas();
      this.acumulado = 0;
      this.volcado = 0;
      this.inmovil = false;
      this.estado = { velocidad: sistema.speed, lateral: sistema.velocidadLateral, distancia: 0, giro: this.mandos.giro, golpe: 0, agua: false };
    } catch (error) {
      this.mundo.free();
      throw error;
    }
  }

  _crearChasis(rapier, velocidad) {
    const largo = this.carro.length, ancho = this.carro.width, alto = ALTO_CHASIS;
    const inercia = { x: MASA * (ancho ** 2 + alto ** 2) / 12,
      y: MASA * (largo ** 2 + ancho ** 2) / 12, z: MASA * (largo ** 2 + alto ** 2) / 12 };
    const rumbo = this.carro.group.rotation.y;
    const { x, y, z } = this.centro;
    const c = Math.cos(rumbo), s = Math.sin(rumbo), lateral = this.sistema.velocidadLateral;
    const cuerpo = rapier.RigidBodyDesc.dynamic().setTranslation(x, y, z)
      .setRotation(this.rotacion).setLinvel(c * velocidad + s * lateral, 0, -s * velocidad + c * lateral)
      .setAngvel({ x: 0, y: this.sistema.giroChoque, z: 0 })
      .setAdditionalMassProperties(MASA, CERO, inercia, IDENTIDAD).setAngularDamping(.38).setCcdEnabled(true);
    this.chasis = this.mundo.createRigidBody(cuerpo);
    const borde = .065;
    const caja = rapier.ColliderDesc.roundCuboid(largo / 2 - borde, alto / 2 - borde, ancho / 2 - borde, borde)
      .setTranslation(0, SUBIDA_CAJA, 0).setDensity(0).setRestitution(.16).setFriction(.26).setCollisionGroups(GRUPO_CHASIS);
    this.caja = this.mundo.createCollider(caja, this.chasis);
    this.chasis.recomputeMassPropertiesFromColliders();
    this.vehiculo = this.mundo.createVehicleController(this.chasis);
    this.vehiculo.indexUpAxis = 1;
    this.vehiculo.setIndexForwardAxis = 0;
  }

  _crearRuedas() {
    for (let i = 0; i < this.ruedas.length; i++) {
      const { anclaje, radio } = this.ruedas[i];
      this.vehiculo.addWheel(anclaje, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, REPOSO, radio);
      if (i < 2) this.vehiculo.setWheelSteering(i, this.mandos.giro);
      this.vehiculo.setWheelMaxSuspensionTravel(i, .22);
      this.vehiculo.setWheelSuspensionStiffness(i, RIGIDEZ);
      this.vehiculo.setWheelSuspensionCompression(i, 3.2);
      this.vehiculo.setWheelSuspensionRelaxation(i, 4.3);
      this.vehiculo.setWheelMaxSuspensionForce(i, 14500);
      this.vehiculo.setWheelFrictionSlip(i, AGARRE);
      this.vehiculo.setWheelSideFrictionStiffness(i, 1);
      this.ruedas[i].agarre = 1;
      this.ruedas[i].bloqueada = false;
    }
  }

  _leerPose() {
    this.chasis.rotation(this.rotacion);
    this.chasis.translation(this.centro);
    this.pie.set(0, -ALTURA_MASA, 0).applyQuaternion(this.rotacion).add(this.centro);
    this.frente.set(1, 0, 0).applyQuaternion(this.rotacion);
    this.frente.y = 0;
    if (this.frente.lengthSq() > 1e-6) this.frente.normalize();
    else {
      const h = this.carro.group.rotation.y;
      this.frente.set(Math.cos(h), 0, -Math.sin(h));
    }
  }

  _limitarVelocidad() {
    this.chasis.linvel(this.lineal);
    const velocidad = this.lineal.dot(this.frente);
    const acotada = limitar(velocidad, -CARJACK.reverseSpeed, CARJACK.maxSpeed);
    if (velocidad !== acotada) {
      this.lineal.addScaledVector(this.frente, acotada - velocidad);
      this.chasis.setLinvel(this.lineal, true);
    }
    return acotada;
  }

  _mandos({ acelerador, direccion, frenoMano }, velocidad) {
    frenoMano ||= this.sistema.pasoPeatones.frenando > 0;
    const mando = this.mandos.actualizar(PASO_FISICO, velocidad, acelerador, direccion, frenoMano);
    this.entorno.actualizarRuedas(this.ruedas, this.centro, this.rotacion, mando.giro);
    const rodadura = this.sistema.rodadura.actualizar(this.sistema, velocidad, this.entorno.contactos);
    const pedal = CARJACK.braking * mando.freno;
    const carga = rodadura.cargaDelantera(velocidad, mando.batalla, pedal);
    const impulso = MASA * PASO_FISICO / 4;
    for (let i = 0; i < 4; i++) {
      const delante = i < 2, bloqueada = !delante && frenoMano;
      const rueda = this.ruedas[i], contacto = rodadura.ruedas[i];
      const { agarre, resistencia } = contacto;
      if (delante) this.vehiculo.setWheelSteering(i, mando.giro);
      // Con fuerza de motor el controlador no aplica el freno. Descontar la
      // resistencia aquí y dejar al freno el resto si supera la tracción.
      const gas = rodadura.empuje(contacto, mando.motor);
      const fuerza = Math.max(0, Math.abs(gas) - resistencia) * Math.sign(gas);
      this.vehiculo.setWheelEngineForce(i, fuerza * MASA / 4);
      const freno = pedal ? pedal * (delante ? carga : 1 - carga) * 2 * agarre : acelerador ? 0 : CARJACK.drag;
      const esfuerzo = bloqueada ? CARJACK.handbrake * 2 * agarre : freno;
      this.vehiculo.setWheelBrake(i, impulso * (esfuerzo + Math.max(0, resistencia - Math.abs(gas))));
      if (agarre !== rueda.agarre || bloqueada !== rueda.bloqueada) {
        // La goma mojada tarda más en corregir el deslizamiento lateral; la trasera bloqueada apenas guía.
        this.vehiculo.setWheelSideFrictionStiffness(i, bloqueada ? .03 * agarre : agarre * agarre);
        this.vehiculo.setWheelFrictionSlip(i, (bloqueada ? 1.65 : AGARRE) * agarre);
        rueda.agarre = agarre;
        rueda.bloqueada = bloqueada;
      }
    }
    // El controlador por rayos carece de fricción estática longitudinal en una pendiente.
    // El freno de estacionamiento retiene X/Z únicamente al detenerse; los muelles siguen libres.
    // Soltar el bloqueo X/Z antes de un impacto. Si solo queda Y libre,
    // un choque lateral puede lanzar el carro verticalmente.
    const reposar = !mando.motor && !this.entorno.puedeRecibirGolpe && Math.hypot(this.lineal.x, this.lineal.z) < .16 &&
      this.vehiculo.wheelIsInContact(0) && this.vehiculo.wheelIsInContact(3);
    if (reposar !== this.inmovil) {
      this.inmovil = reposar;
      if (reposar) this.chasis.setLinvel({ x: 0, y: this.lineal.y, z: 0 }, true);
      this.chasis.setEnabledTranslations(!reposar, true, !reposar, true);
    }
    if (mando.motor) this.chasis.wakeUp();
  }

  _lago(x, z, sentido) {
    const alcance = this.carro.length / 2 * sentido;
    const fx = this.frente.x * alcance, fz = this.frente.z * alcance;
    const apoyo = alturaPorTrayecto(this.suelo, this.pie.x, this.pie.z, this.nivel, fx, fz);
    const profundidad = this.sistema._waterDepth(this.pie.x + fx, this.pie.z + fz, apoyo, apoyo);
    if (profundidad <= CARJACK.maxWade) return false;
    const anterior = alturaPorTrayecto(this.suelo, x, z, this.nivel, fx, fz);
    return profundidad >= this.sistema._waterDepth(x + fx, z + fz, anterior, anterior);
  }

  _enderezar() {
    const h = Math.atan2(-this.frente.z, this.frente.x);
    const x = this.centro.x, z = this.centro.z;
    const apoyo = this.sistema._ground(x, z, this.nivel);
    const y = Number.isFinite(apoyo) ? apoyo : this.centro.y - ALTURA_MASA;
    this.chasis.setRotation(this.relativa.setFromAxisAngle(VERTICAL, h), true);
    this.chasis.setTranslation({ x, y: y + ALTURA_MASA, z }, true);
    this.chasis.setLinvel(CERO, true);
    this.chasis.setAngvel(CERO, true);
    this.volcado = 0;
    this._leerPose();
  }

  // A más de 60 Hz el tráfico puede frenar a cero entre la llegada de
  // los dos frentes y el siguiente paso de Rapier. Conservar la rapidez
  // de cierre solo si los parachoques se alcanzarían dentro de este paso.
  _medirFrontal(dt) {
    const f = this.frente, p = this.carro.position;
    for (const [otro, v] of this.sistema.traficoCercano.porCarro) {
      const opuesto = -(v.x * f.x + v.z * f.z);
      if (opuesto < .1 || opuesto < .98 * Math.hypot(v.x, v.z)) continue;
      const x = otro.position.x - p.x, z = otro.position.z - p.z;
      const hueco = x * f.x + z * f.z - (this.carro.length + otro.length) / 2;
      if (hueco < 0 || hueco > .55 || Math.abs(x * f.z - z * f.x) > Math.min(otro.width, this.carro.width) / 2) continue;
      this.chasis.linvel(this.lineal);
      const avance = this.lineal.dot(f), cierre = avance + opuesto;
      if (avance > 0 && hueco <= cierre * Math.min(dt, PASO_FISICO)) {
        this.frontal = { otro, cierre, pasos: 3 };
      }
    }
  }

  // Rapier expresa la normal en el orden interno del par. Se escoge la cara que
  // sostuvo el mayor impulso, no la última que visitó el índice de colisiones.
  _contacto(perdida, rumboEntrada, vx, vz) {
    const anterior = this.estado.contacto;
    let mayor = -1;
    this.mundo.contactPairsWith(this.caja, otro => {
      if (otro.collisionGroups() !== GRUPO_SOLIDO) return;
      this.mundo.contactPair(this.caja, otro, (cara, invertida) => {
        let fuerza = 0;
        for (let i = 0; i < cara.numContacts(); i++) fuerza += cara.contactImpulse(i);
        if (fuerza <= 0 || fuerza <= mayor) return;
        const n = cara.normal(), horizontal = Math.hypot(n.x, n.z);
        if (horizontal < .5) return;
        const k = (invertida ? 1 : -1) / horizontal;
        const entrada = this.entorno.porCollider.get(otro.handle);
        const v = entrada?.vehicle && this.sistema.traficoCercano.enPaso(entrada, this.entorno.instante, PASO_FISICO);
        let impacto = v ? ((v.x - vx) * n.x + (v.z - vz) * n.z) * k : perdida;
        // Solo el impulso real en ese mismo frente confirma el golpe.
        if (this.frontal && entrada?.vehicle === this.frontal.otro &&
            (n.x * this.frente.x + n.z * this.frente.z) * k < -.97) {
          if (!v) impacto = Math.max(impacto, this.frontal.cierre);
          this.frontal = null;
        }
        if (impacto <= this.estado.golpe) return;
        mayor = fuerza;
        this.estado.golpe = impacto;
        if (impacto < MIN_ABOLLADURA) return;
        const { x, y, z } = this.pie;
        this.estado.contacto = contactoCarro(this.carro, v?.ahora ?? entrada,
          x, y, z, rumboEntrada, n.x * k, n.z * k);
      });
    });
    const { contacto, golpe } = this.estado;
    if (contacto === anterior || !contacto?.otro) return;
    const { nx, nz } = contacto;
    const restitucion = restitucionParqueado(this.sistema, contacto.otro);
    if (restitucion !== null) {
      // El estacionado es un sólido fijo durante este paso. Quitar solo el
      // exceso de rebote en la normal conserva el roce, el giro y los muelles.
      const entrada = -(vx * nx + vz * nz);
      if (entrada <= 0) return;
      const limite = impulsoNormal(entrada, Math.hypot(vx, vz), 0, restitucion);
      const exceso = (this.lineal.x - vx) * nx + (this.lineal.z - vz) * nz - limite;
      if (exceso > 0) {
        this.lineal.x -= nx * exceso;
        this.lineal.z -= nz * exceso;
        this.chasis.setLinvel(this.lineal, true);
      }
      return;
    }
    if (golpe < UMBRAL_FRENADA) return;
    const vecino = this.sistema.traficoCercano.porCarro.get(contacto.otro);
    if (!vecino) return;
    const avance = vecino.x * nx + vecino.z * nz;
    // Rapier trata al tráfico cinemático como una pared de masa infinita.
    // Al recibir un alcance, limitar el empujón y su par sin frenar la tangente.
    if (avance > 0) {
      const recibido = (this.lineal.x - vx) * nx + (this.lineal.z - vz) * nz;
      const limite = impulsoNormal(golpe, Math.hypot(vecino.x - vx, vecino.z - vz), avance);
      if (recibido > limite) {
        this.lineal.x -= (recibido - limite) * nx;
        this.lineal.z -= (recibido - limite) * nz;
        this.chasis.setLinvel(this.lineal, true);
        this.chasis.angvel(this.angular);
        this.chasis.setAngvel(this.angular.lerp(this.angularAnterior, 1 - limite / recibido), true);
      }
    }
    frenarTrafico(this.sistema, contacto, golpe);
  }

  // A 54 km/h caben 25 cm entre dos consultas del solver. El CCD evita
  // atravesar el muro, pero puede publicar ese último avance dentro de él.
  // Recortar solo ese avance. El siguiente paso conserva las velocidades,
  // el giro y el impulso con que Rapier calcula el daño y el deslizamiento.
  _limitarEntrada() {
    const p = this.centro, dx = p.x - this.centroAnterior.x, dz = p.z - this.centroAnterior.z;
    const distancia2 = dx * dx + dz * dz;
    if (distancia2 < .03 ** 2 || !this.entorno.porCollider.size) return;
    // La envolvente orientada con el chasis evita consultas a los postes
    // del andén y sigue cubriendo las esquinas en pendiente y en curva.
    const m = this.ejesContacto.makeRotationFromQuaternion(this.rotacion).elements;
    const a = this.carro.length / 2, b = ALTO_CHASIS / 2 + SUBIDA_CAJA, c = this.carro.width / 2;
    this.margenContacto.set(
      a * Math.abs(m[0]) + b * Math.abs(m[4]) + c * Math.abs(m[8]),
      a * Math.abs(m[1]) + b * Math.abs(m[5]) + c * Math.abs(m[9]),
      a * Math.abs(m[2]) + b * Math.abs(m[6]) + c * Math.abs(m[10]));
    const cerca = this.solidosProximos;
    this.mundo.collidersWithAabbIntersectingAabb(p, this.margenContacto, this.reunirSolido);
    if (!cerca.length) return;
    let quitar = 0;
    for (const otro of cerca) {
      const contacto = otro.contactCollider(this.caja, 0);
      if (!contacto || contacto.distance >= -CONTACTO_MAXIMO || Math.abs(contacto.normal1.y) > .17) continue;
      // Tras cruzar una esquina la normal ya puede ser la de la puerta.
      // Buscar cuándo tocó el parachoques, manteniendo el apoyo y el giro
      // de este paso. Un tiempo cero es un roce previo que debe poder salir.
      const actor = this.entorno.porCollider.get(otro.handle)?.vehicle;
      const v = actor && this.sistema.traficoCercano.porCarro.get(actor);
      const rx = dx - (v?.x ?? 0) * PASO_FISICO, rz = dz - (v?.z ?? 0) * PASO_FISICO;
      const distancia = Math.hypot(rx, rz);
      if (distancia < .03) continue;
      const inicio = this.caja.translation();
      inicio.x -= rx; inicio.z -= rz;
      const choque = otro.castShape(CERO, this.caja.shape, inicio, this.rotacion, { x: rx, y: 0, z: rz }, 0, 1, true);
      if (!(choque?.time_of_impact > 0)) continue;
      let parte = 1 - choque.time_of_impact - CONTACTO_MAXIMO / distancia;
      if (v) {
        // Barrido relativo a la posición final del vecino. Solo se puede
        // recortar el avance propio, nunca arrastrar a quien recibe por detrás.
        const n = new Vector3().copy(choque.normal1).applyQuaternion(otro.rotation());
        const propio = -(dx * n.x + dz * n.z), relativo = -(rx * n.x + rz * n.z);
        if (propio < .01 || relativo < .01) continue;
        parte *= relativo / propio;
      }
      quitar = Math.max(quitar, Math.min(1, parte));
    }
    cerca.length = 0;
    if (quitar <= 0) return;
    p.x -= dx * quitar; p.z -= dz * quitar;
    this.pie.x -= dx * quitar; this.pie.z -= dz * quitar;
    this.chasis.setTranslation(p, true);
    this.mundo.propagateModifiedBodyPositionsToColliders();
  }

  _paso(mandos, instante) {
    if (this.frontal && --this.frontal.pasos < 0) this.frontal = null;
    this._leerPose();
    this.centroAnterior.copy(this.centro);
    this.rotacionAnterior.copy(this.rotacion);
    const { x, z } = this.pie;
    this.nivel = this.suelo(x, z, this.nivel);
    this.entorno.actualizar(x, z, this.nivel, instante);
    this._mandos(mandos, this._limitarVelocidad());
    if (!this.chasis.isSleeping()) this.vehiculo.updateVehicle(PASO_FISICO, undefined, RAYO_RUEDA);
    this._limitarVelocidad();
    const vx = this.lineal.x, vz = this.lineal.z;
    const rapidez = Math.hypot(vx, vz);
    // La normal de Rapier corresponde a la orientación al entrar en el contacto.
    // Usar el giro del rebote desplazaría una marca de esquina hacia el centro.
    const fx = this.frente.x, fz = this.frente.z;
    if (this.sistema.traficoCercano.porCarro.size) this.chasis.angvel(this.angularAnterior);
    this.mundo.step();
    this._leerPose();
    this._limitarEntrada();
    const peatones = this.sistema.pasoPeatones;
    const parte = peatones.cerca.length ? peatones.limite(x, z, fx, -fz,
      this.pie.x, this.pie.z, this.frente.x, -this.frente.z, PASO_FISICO) : 1;
    if (parte < 1) {
      this.chasis.setTranslation(this.centro.lerp(this.centroAnterior, 1 - parte), true);
      this.chasis.setRotation(this.rotacion.slerp(this.rotacionAnterior, 1 - parte), true);
      this.chasis.setLinvel({ x: 0, y: this.lineal.y, z: 0 }, true);
      this.chasis.setAngvel(CERO, true);
      this._leerPose();
    }
    let velocidad = this._limitarVelocidad();
    const dx = this.pie.x - x, dz = this.pie.z - z;
    const distancia = dx * this.frente.x + dz * this.frente.z;
    if (dx * dx + dz * dz > 1e-10 && this._lago(x, z, Math.sign(distancia) || 1)) {
      this.chasis.setTranslation(this.centroAnterior, true);
      this.chasis.setRotation(this.rotacionAnterior, true);
      this.chasis.setLinvel({ x: 0, y: this.lineal.y, z: 0 }, true);
      this.lineal.x = this.lineal.z = 0;
      this.chasis.setAngvel(CERO, true);
      this._leerPose();
      this.estado.agua = true;
      velocidad = 0;
    } else {
      this.estado.distancia += distancia;
      const perdida = rapidez - Math.hypot(this.lineal.x, this.lineal.z);
      // Un carro que viene de frente puede incluso aumentar la rapidez
      // absoluta al empujarnos. También hay que mirar el cambio de dirección.
      const empuje = this.sistema.traficoCercano.porCarro.size &&
        (Math.abs(this.lineal.x - vx) > .3 || Math.abs(this.lineal.z - vz) > .3);
      if (parte === 1 && (empuje || perdida > this.estado.golpe && perdida > .1)) {
        this._contacto(perdida, Math.atan2(-fz, fx), vx, vz);
        velocidad = this._limitarVelocidad();
      }
    }
    const vertical = 1 - 2 * (this.rotacion.x ** 2 + this.rotacion.z ** 2);
    this.volcado = vertical < .42 ? this.volcado + PASO_FISICO : 0;
    if (this.volcado > .65) { this._enderezar(); velocidad = 0; this.lineal.set(0, 0, 0); }
    this.estado.velocidad = velocidad;
    this.estado.lateral = -this.frente.z * this.lineal.x + this.frente.x * this.lineal.z;
    this.estado.giro = this.mandos.giro;
  }

  _mostrar() {
    const carro = this.carro;
    const rumbo = Math.atan2(-this.frente.z, this.frente.x);
    carro.position.copy(this.pie);
    carro.group.rotation.y = rumbo;
    const modelo = carro.vehicle;
    if (modelo?.group) {
      this.relativa.setFromAxisAngle(VERTICAL, -rumbo).multiply(this.rotacion);
      modelo.group.quaternion.copy(this.relativa);
      // La raíz ya lleva la altura de los muelles. El apoyo de la entrada no se suma de nuevo.
      modelo.group.position.y = carro._puesto?.liftFlat ?? 0;
    }
    for (let i = 0; i < (modelo?.wheels?.length ?? 0) && i < 4; i++) {
      const pivote = modelo.wheels[i].parent;
      if (pivote) pivote.position.y = this.ruedas[i].alturaAnclaje - this.vehiculo.wheelSuspensionLength(i);
    }
  }

  avanzar(dt, mandos) {
    const estado = this.estado;
    estado.distancia = 0; estado.golpe = 0; estado.agua = false; estado.contacto = null;
    if (!(dt > 0) || !this.mundo) return estado;
    // Un cuadro de 100 ms puede seguir a otro que dejó una fracción de paso.
    // Limitar solo el tiempo nuevo conserva el mismo origen para ambos carros.
    dt = Math.min(dt, PASO_FISICO * MAX_PASOS);
    if (this.sistema.traficoCercano.porCarro.size) this._medirFrontal(dt);
    this.acumulado += dt;
    let pasos = 0;
    while (this.acumulado + 1e-10 >= PASO_FISICO && pasos < MAX_PASOS) {
      this._paso(mandos, dt - this.acumulado);
      this.acumulado = Math.max(0, this.acumulado - PASO_FISICO);
      pasos++;
    }
    if (pasos) this._mostrar();
    return estado;
  }

  liberar() {
    if (!this.mundo) return;
    const carro = this.carro;
    apoyarCarroAlBajar(carro, this.suelo, this.nivel);
    const modelo = carro.vehicle;
    for (const rueda of modelo?.wheels ?? []) {
      if (rueda.parent) rueda.parent.position.y = rueda.userData.radius ?? modelo.wheelRadius ?? .32;
    }
    this.mundo.free();
    this.obstaculos.clear();
    this.vehiculo = this.chasis = this.caja = this.entorno = this.mundo = null;
  }
}
