// src/entities/Cambuche.js
// Refugio que se arma por piezas (base, techo, paredes, colchón, fogón, vela).
// Cada pieza es una maqueta de caras planas unida en una sola malla (`cambuche/piezas.js`); alrededor crece el
// patio y, con la estructura completa, el modelo importado recibe encima las capas del techo (`cambuche/patio.js`).
import * as THREE from 'three';
import { CHARACTER_SCALE } from '../utils/constants.js';
import { createImportedModel, disposeImportedInstance } from '../utils/ImportedModels.js';
import { createFlame, fireGlow, stepFlames } from '../world/bogota/flame.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { materialDeMaqueta } from './cambuche/maqueta.js';
import { baseCarton, cartonesSueltos, materialCarton } from './cambuche/carton.js';
import * as piezas from './cambuche/piezas.js';
import { PATIO, TABLA, alturasDelModelo, cubierta, reciclaje, rendijas, resplandor, rincon, tendedero } from './cambuche/patio.js';
import { crearTinta, rotulos } from './cambuche/letreros.js';
import { crearGalibo, espacioBajoTecho } from './cambuche/galibo.js';
import { enlazarObstaculos } from './cambuche/obstaculos.js';
import { actualizarCortina } from './cambuche/cortina.js';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';
import { VistaCambuche } from './cambuche/vista.js';
import { armarInterior } from './cambuche/armarInterior.js';
import { crearInterior } from './cambuche/interior.js';

/** Las piezas que trae el modelo completo: con las cuatro armadas, el modelo las reemplaza. */
export const STRUCTURE = ['base', 'techo', 'paredes', 'cama'];
const PIEZAS = [...STRUCTURE, 'fogon', 'vela'];
const LLAMA = .44;

export class Cambuche {
  constructor(scene, position) {
    this.scene = scene;
    this.kind = 'cambuche';
    this.t = 0;

    this.group = new THREE.Group();
    this.group.position.copy(position);
    this.group.rotation.y = Math.PI * 0.08;
    scene.add(this.group);

    const root = new THREE.Group();
    root.scale.setScalar(CHARACTER_SCALE);
    this.group.add(root);

    // Los materiales de todo lo armado a mano: el de las maquetas (de dos caras y liso donde hay tela, plástico o
    // lata), el de las brasas y el de la luz de noche.
    this._material = materialDeMaqueta();
    this._tela = materialDeMaqueta(THREE.DoubleSide, true);
    this._carton = withVisualRandom(materialCarton);
    this._brasas = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this._luz = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true,
      depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
    this._luz.color.setScalar(0);
    this._tinta = crearTinta();
    this.vista = new VistaCambuche();
    for (const material of [this._tela, this._tinta.material, this._luz]) this.vista.preparar(material);
    const malla = (maqueta, sombra = true, material = this._material) => {
      const mesh = new THREE.Mesh(maqueta.geometria(), material);
      mesh.castShadow = sombra;
      mesh.receiveShadow = true;
      return mesh;
    };
    const deNoche = maqueta => {
      const mesh = new THREE.Mesh(maqueta.geometria(), this._luz);
      mesh.visible = false;
      mesh.renderOrder = 3;
      mesh.userData.soloDeNoche = true;
      return mesh;
    };
    const pintado = lista => {
      const mesh = new THREE.Mesh(rotulos(lista), this._tinta.material);
      mesh.receiveShadow = true;
      return mesh;
    };
    this._malla = malla; this._pintado = pintado;
    const pieces = {};

    // Cartones sueltos que marcan el sitio antes de armar
    const marker = malla(cartonesSueltos(), false, this._carton);
    root.add(marker);

    // Base de cartón aplanado
    pieces.base = malla(baseCarton(), false, this._carton);

    // Techo en capas, alto atrás y bajo adelante: plástico negro, lona azul remendada, piedras, una llanta y cuerdas
    pieces.techo = malla(piezas.techo(), true, this._tela);

    // Paredes de tablas y cartón, con la cobija de cortina; de noche la luz se cuela por las rendijas
    const paredes = new THREE.Group();
    this.rendijas = deNoche(rendijas());
    paredes.add(malla(piezas.paredes(), true, this._tela), pintado([
      { tinta: 'panela', ancho: .56, alto: .56, en: [-1.18, .58, .806] },
      { tinta: 'galletas', ancho: .38, alto: .38, en: [-1.626, .5, -.2], giro: [0, -Math.PI / 2, 0] },
      { tinta: 'galletas', ancho: .6, alto: .6, en: [-.66, .58, -1.176] },
      { tinta: 'panela', ancho: .56, alto: .56, en: [.65, .6, -1.206], giro: [0, Math.PI, 0] },
    ]), this.rendijas);
    pieces.paredes = paredes;

    // Colchón sobre una estiba, con almohada y cobija
    pieces.cama = malla(piezas.cama());

    // Fogón de tres piedras con la olla tiznada, las latas y el fuego
    const fogon = new THREE.Group();
    fogon.add(malla(piezas.fogon(), false), new THREE.Mesh(piezas.brasas().geometria(), this._brasas));
    this.fire = createFlame(0.34, LLAMA);
    this.fire.position.y = 0.03;
    fogon.add(this.fire);
    this.fireLight = new THREE.PointLight(0xff8a2a, 2.5, 5);
    this.fireLight.position.y = 0.4;
    this.fireGlow = fireGlow();
    fogon.add(this.fireLight);
    fogon.position.set(1.0, 0, 1.3);
    fogon.rotation.y = Math.PI / 2;
    pieces.fogon = fogon;

    // Vela y estampa en su cajón, con una matica al lado: adentro, a la vista desde la entrada
    const vela = new THREE.Group();
    this.flame = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc46b').multiplyScalar(5) }));
    this.flame.position.set(...piezas.LLAMA_VELA);
    vela.add(malla(piezas.vela(), false), this.flame);
    this.colocarVela(vela, false);
    pieces.vela = vela;

    Object.values(pieces).forEach((p) => {
      p.visible = false;
      root.add(p);
    });

    // Anillo que marca el sitio
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(1.9, 2.1, 32),
      new THREE.MeshBasicMaterial({ color: 0xf6c400, transparent: true, opacity: 0.5, side: THREE.DoubleSide })
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.y = 0.03;
    this.group.add(this.marker);

    // El patio se va poblando a medida que se arma; lo de encima del modelo llega con él.
    this.patio = { rincon: malla(rincon()), tendedero: malla(tendedero(), true, this._tela), reciclaje: malla(reciclaje()) };
    this.resplandor = deNoche(resplandor());
    this.encima = new THREE.Group();
    this.encima.visible = false;
    for (const part of Object.values(this.patio)) part.visible = false;
    this.group.add(...Object.values(this.patio), this.resplandor, this.encima);

    this.pieces = pieces;
    this.markerPile = marker;
    this.built = {};
    this._noche = null;
    this._esNoche = false;
    this._conLuz = false;
  }

  get position() { return this.group.position; }

  /** Altura útil sobre los pies en el mundo. El patio y la vista previa quedan fuera. */
  espacioLibre(x, y, z) {
    const dx = x - this.position.x, dz = z - this.position.z;
    if (dx * dx + dz * dz > 3.2 ** 2 || this._disposed) return Infinity;
    const terminado = !!this.model?.visible;
    const techo = terminado ? this.model : this.pieces.techo.visible ? this.pieces.techo : null;
    if (!techo) return Infinity;
    if (this._techoGalibo !== techo) {
      this._galibo = crearGalibo(this.group, techo, terminado ? this.encima : null);
      this._techoGalibo = techo;
    }
    const c = Math.cos(this.group.rotation.y), s = Math.sin(this.group.rotation.y);
    return espacioBajoTecho(this._galibo, c * dx - s * dz, y - this.position.y, s * dx + c * dz, terminado);
  }

  /** Apoyo bajo la cadera y sentido de la cabeza. El colchón escaneado va atravesado en el fondo. */
  sleepAnchor() {
    const imported = !!this.model?.visible;
    const mattress = this.pieces.cama.visible;
    const point = new THREE.Vector3();
    if (imported) point.set(-.20, .314, -.48);
    else if (mattress) point.set(-.5, .315, -.2).multiplyScalar(CHARACTER_SCALE);
    else point.set(-.02, .054, .04).multiplyScalar(CHARACTER_SCALE);
    return {
      position: this.group.localToWorld(point),
      headYaw: this.group.rotation.y + (imported ? -Math.PI / 2 : Math.PI),
      covered: imported || this.pieces.techo.visible,
      surface: imported ? 'colchonCorto' : mattress ? 'colchon' : 'carton'
    };
  }

  preloadModel() {
    return this._modelPromise ??= createImportedModel('cambuche', { ownMaterials: true }).then(model => {
      if (this._disposed) { disposeImportedInstance(model); return; }
      this.model = model;
      for (const material of model.userData.ownedMaterials ?? []) this.vista.preparar(material);
      // Ligera separación del suelo para evitar planos superpuestos.
      model.position.y = 0.025;
      this.group.add(model);
      this._retirarInterior = armarInterior(this.group, model);
      const interior = crearInterior();
      this.vista.preparar(interior.material, interior.geometry);
      // Las capas del techo se apoyan en las alturas del propio modelo.
      this.encima.add(this._malla(cubierta(alturasDelModelo(model, this.group)), true, this._tela), this._pintado([
        { tinta: 'nombre', ancho: TABLA.ancho * .92, alto: TABLA.alto * .9, en: [TABLA.en[0], TABLA.en[1], TABLA.en[2] + .014], giro: [0, 0, TABLA.caida] },
      ]), interior);
      this.setBuilt(this.built);
    });
  }

  /**
   * Qué se ve con esas piezas armadas, como pares [objeto, visible]. Lo usan el cambuche y su vista previa,
   * así las dos muestran lo mismo.
   */
  visibles(built, withModel = !!this.model) {
    // El modelo completo trae techo, paredes y colchón: sale solo cuando las cuatro piezas de la estructura están
    // armadas. Antes se ve cada pieza por separado, así que cada una que se arma cambia lo que se ve.
    const assembled = withModel && STRUCTURE.every((id) => built[id]);
    const count = PIEZAS.filter((id) => built[id]).length;
    const list = Object.entries(this.pieces).map(([id, obj]) => [obj, !!built[id] && !(assembled && STRUCTURE.includes(id))]);
    list.push([this.markerPile, !built.base], [this.encima, assembled]);
    for (const [id, obj] of Object.entries(this.patio)) list.push([obj, count >= PATIO[id]]);
    if (this.model) list.push([this.model, assembled]);
    return list;
  }

  /** El cajón va al lado de la estiba mientras se construye. En el modelo
   * completo y en su foto se apoya sobre la repisa del frente. */
  colocarVela(vela, completo) {
    if (completo) vela.position.set(-.75, .34, .37).divideScalar(CHARACTER_SCALE);
    else vela.position.set(-1.26, .045, .12);
    vela.rotation.y = completo ? Math.PI : Math.PI / 2;
    vela.scale.setScalar(completo ? .69 : 1);
  }

  /** Muestra las piezas construidas: { base: true, techo: true, ... } */
  setBuilt(built) {
    this.built = { ...built };
    for (const [obj, visible] of this.visibles(this.built)) obj.visible = visible;
    // La luz de adentro es la de la vela, y solo se nota si hay paredes que la encierren.
    const assembled = !!this.model && STRUCTURE.every((id) => built[id]);
    this.colocarVela(this.pieces.vela, assembled);
    this._conLuz = !!built.vela && (assembled || !!built.paredes);
    this.marker.visible = !built.base;
    this.refreshRainCover();
    if (this._collisions) this.bindCollisions(this._collisions);
  }

  /** La vista previa no registra paredes. En el parque el modelo completo
   * tiene una planta distinta, así que sustituye los apoyos de la maqueta. */
  bindCollisions(collisions) {
    this._retirarParedes?.();
    this._collisions = collisions;
    this._retirarParedes = collisions ? enlazarObstaculos(this, collisions) : null;
  }

  /** Solo el cambuche del mundo se conecta a la lluvia, nunca su vista previa. */
  bindRainCover(cover) {
    this._releaseRain?.();
    this._releaseRain = null;
    this._rainRoof = null;
    this._rainCover = cover;
    this.refreshRainCover();
  }

  refreshRainCover() {
    if (!this._rainCover) return;
    const imported = !!this.model?.visible;
    const roof = imported ? this.model : this.pieces.techo.visible ? this.pieces.techo : null;
    if (roof) this.group.updateWorldMatrix(true, false);
    if (roof === this._rainRoof && (!roof || this._rainMatrix.equals(this.group.matrixWorld))) return;
    this._releaseRain?.();
    this._rainRoof = roof;
    if (roof) (this._rainMatrix ??= new THREE.Matrix4()).copy(this.group.matrixWorld);
    // El GLB es una sola malla. La franja baja trae el piso, los bultos y
    // la cama. Del modelo solo proyectamos la parte alta y el alero añadido.
    this._releaseRain = imported
      ? this._rainCover.attach([this.encima], this.model, this.group.matrixWorld.elements[13] + 1.1)
      : roof ? this._rainCover.attach([roof]) : null;
  }

  update(dt, jugador = null) {
    actualizarCortina(this, dt, jugador, jugador?.game?.cameraRig?.reducedMotion ?? prefiereMovimientoReducido());
    this.t += dt;
    const t = this.t;
    stepFlames(t);
    this.fire.scale.y = LLAMA * (1 + Math.sin(t * 1.9) * 0.05);
    this.fireLight.intensity = (2.85 + Math.sin(t * 2.4) * 0.2) * this.fireGlow.step(dt);
    this.flame.scale.setScalar(0.9 + Math.sin(t * 2.7) * 0.1);
    this.marker.material.opacity = 0.35 + Math.sin(t * 2) * 0.15;
    this._brasas.color.setScalar(1.7 + Math.sin(t * 1.3) * 0.4);
    // De noche sale luz cálida por la entrada y las rendijas; sube y baja de a poco, como el fuego.
    this._noche ??= this._esNoche ? 1 : 0;
    this._noche += ((this._esNoche ? 1 : 0) - this._noche) * Math.min(1, dt * 0.8);
    const luz = this._conLuz ? this._noche * (1 + Math.sin(t * 1.1) * 0.06) : 0;
    this._luz.color.setScalar(luz);
    this.resplandor.visible = this.rendijas.visible = luz > 0.02;
  }

  setNight(isNight) {
    this.fireGlow.setNight(isNight);
    this._esNoche = !!isNight;
  }

  dispose() {
    this._disposed = true;
    this._galibo = this._techoGalibo = null;
    this.bindCollisions(null);
    this.bindRainCover(null);
    this._retirarInterior?.();
    if (this.model) disposeImportedInstance(this.model);
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      o.geometry?.dispose?.();
      o.material?.dispose?.();
    });
    this._tinta.texture.dispose();
    this._carton.map?.dispose();
  }
}
