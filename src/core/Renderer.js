import * as THREE from 'three';
import { mapeoDeGrado } from './gradoColor.js';
import { PlayerSilhouette } from './PlayerSilhouette.js';
import { AdaptiveResolution } from './AdaptiveResolution.js';
import { FrustumCulling } from './FrustumCulling.js';
import { paintLoadingFrame } from '../ui/LoadingScreen.js';
import { AutoQuality, GRAPHICS_PROFILES, antialiasFor, effectiveQuality, initialGraphicsQuality } from './GraphicsQuality.js';
import { sunFieldUniforms } from '../world/bogota/SunField.js';

// Bandas verticales del cielo que se refleja: el esmalte necesita un horizonte claro entre un cenit
// más oscuro y una calle negra; un cielo uniforme lo hace ver como plástico mate.
const REFLECTION_SKIES = {
  dia: { zenith: 0x9db3cc, mid: 0xc8d3de, horizon: 0xf6f5f0, street: 0x24272b, ground: 0x34363a, building: 0x2f363f, glow: 0xdfe8ef, glowScale: 1.2 },
  noche: { zenith: 0x05080f, mid: 0x0d1420, horizon: 0x33291f, street: 0x0c0d10, ground: 0x0d0e11, building: 0x090c12, glow: 0xffb873, glowScale: 3.6 }
};

function gradientSky(palette) {
  const geometry = new THREE.SphereGeometry(30, 32, 24);
  const position = geometry.attributes.position, colors = new Float32Array(position.count * 3);
  const zenith = new THREE.Color(palette.zenith), mid = new THREE.Color(palette.mid);
  const horizon = new THREE.Color(palette.horizon), street = new THREE.Color(palette.street);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / 30;
    if (y < 0) color.copy(street);
    else if (y < .14) color.copy(horizon).lerp(mid, y / .14);
    else color.copy(mid).lerp(zenith, Math.pow((y - .14) / .86, .7));
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
}

/** Entorno exterior urbano de Bogotá para reflejos PBR en carros, asfalto, vidrios y charcos */
export class OutdoorUrbanEnvironment extends THREE.Scene {
  constructor(mode = 'dia') {
    super();
    this.name = 'OutdoorUrbanEnvironment';
    const palette = REFLECTION_SKIES[mode] ?? REFLECTION_SKIES.dia;

    // Cielo con horizonte: la franja clara es la que dibuja la línea de luz en la carrocería.
    this.add(gradientSky(palette));

    // Disco del sol o del resplandor urbano: el brillo puntual que le da forma al esmalte.
    const glare = new THREE.Mesh(new THREE.SphereGeometry(mode === 'noche' ? 2.2 : 3.6, 12, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(mode === 'noche' ? 0xffcfa0 : 0xfff6e8).multiplyScalar(mode === 'noche' ? 1.6 : 9) }));
    glare.position.set(-11, 25, 10);
    this.add(glare);

    // Calle oscura: el mundo del juego siempre tiene asfalto debajo del reflejo.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: palette.ground }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.5;
    this.add(ground);

    // El sol también alumbra las manzanas del reflejo: el lado que le da la cara no queda plano.
    const light = new THREE.PointLight(mode === 'noche' ? 0xffcfa0 : 0xfff2df, mode === 'noche' ? 60 : 900);
    light.position.copy(glare.position);
    this.add(light);

    // Manzanas alrededor, más bajas que el horizonte claro: cortan el cielo como en una calle real.
    const buildingMat = new THREE.MeshLambertMaterial({ color: palette.building, emissive: palette.building, emissiveIntensity: .75 });
    const shopGeo = new THREE.PlaneGeometry(3.2, 2.4);
    const windowGeo = new THREE.PlaneGeometry(2.4, 1.1);
    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.glow).multiplyScalar(palette.glowScale), side: THREE.DoubleSide
    });
    const blocks = 12;
    for (let i = 0; i < blocks; i++) {
      const angle = i / blocks * Math.PI * 2 + .13, radius = 15 + (i * 7 % 5);
      const height = 6 + (i * 5 % 7);
      const box = new THREE.BoxGeometry(5.5, height, 5.5);
      const b = new THREE.Mesh(box, buildingMat);
      const x = Math.sin(angle) * radius, z = Math.cos(angle) * radius;
      b.position.set(x, height / 2 - .5, z);
      b.rotation.y = angle;
      this.add(b);
      // Comercios y ventanas: de noche son los reflejos cálidos sobre los charcos.
      const inner = radius - 2.9;
      const shop = new THREE.Mesh(shopGeo, glowMat);
      shop.position.set(Math.sin(angle) * inner, 1.2, Math.cos(angle) * inner);
      shop.rotation.y = angle;
      this.add(shop);
      if (i % 2 === 0) {
        const lit = new THREE.Mesh(windowGeo, glowMat);
        lit.position.set(Math.sin(angle + .05) * inner, Math.min(height - 1.5, 4.5), Math.cos(angle + .05) * inner);
        lit.rotation.y = angle;
        this.add(lit);
      }
    }
  }

  dispose() {
    const geometries = new Set(), materials = new Set();
    this.traverse(o => {
      if (o.geometry) geometries.add(o.geometry);
      for (const material of [o.material].flat()) if (material) materials.add(material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }
}

// Si los programas no terminan de compilar en este tiempo (contexto perdido, por ejemplo) el cambio de
// calidad se aplica igual: lo peor que pasa es lo de antes, que el primer cuadro espere a la GPU.
const VARIANT_WAIT_MS = 15000;
// Los primeros cuadros tras cambiar las sombras pagan el cambio, con varios tirones la primera vez:
// no dicen nada del equipo y no cuentan para la resolución ni para la calidad automática.
const SETTLE_FRAMES = 20;

// Solo se vuelven a mezclar los cubos al amanecer y al atardecer, unas pocas veces por segundo.
const ENVIRONMENT_STEP = 1 / 128;

// La matriz con que se pintó la sombra del sol, guardada mientras el descarte la mueve.
const PAINTED_SHADOW = new THREE.Matrix4();

// Más rápido que esto, en m/s, la sombra de la imagen anterior se nota en lo que se mueve: un carro a 90 km/h
// con la cámara detrás se oscurece la parte de atrás una imagen sí y otra no. A pie, aun corriendo (6 m/s), no.
const SHADOW_SKIP_SPEED = 9;
// Una pausa o una imagen lenta no hacen pasar un salto por movimiento lento: la imagen cuenta hasta 1/20 s.
const SHADOW_SKIP_STEP = 1 / 20;

/**
 * Un solo mapa de entorno que se funde entre el de día y el de noche. Three alumbra con él todo material
 * PBR, no solo sus reflejos: cambiarlo de golpe hacía saltar el brillo del piso de un cuadro a otro.
 * La textura es siempre la misma y del mismo tamaño, así que ningún material vuelve a buscar su programa.
 */
export class EnvironmentMix {
  constructor(renderer, day, night) {
    this.renderer = renderer;
    const source = day.texture;
    this.target = new THREE.WebGLCubeRenderTarget(day.width, {
      type: source.type, format: source.format, colorSpace: source.colorSpace,
      magFilter: source.magFilter, minFilter: source.minFilter, generateMipmaps: false, depthBuffer: false
    });
    // Three r187 lee la cantidad de niveles de aquí para convertir la rugosidad en un LOD.
    // El último contiene la irradiancia difusa y puede medir más de un texel por lado.
    this.texture.mipmaps = source.mipmaps.map(({ width, height }) => ({ width, height }));
    this.texture.isPMREMTexture = true;
    this.texture.name = 'Reflejos de Bogotá';
    this.material = new THREE.ShaderMaterial({
      name: 'Mezcla de mapas de entorno',
      uniforms: { dayMap: { value: null }, nightMap: { value: null }, dayAmount: { value: 1 }, sourceLod: { value: 0 } },
      side: THREE.BackSide,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, fog: false,
      vertexShader: THREE.ShaderChunk.cube_vert,
      fragmentShader: `
        uniform samplerCube dayMap;
        uniform samplerCube nightMap;
        uniform float dayAmount;
        uniform float sourceLod;
        varying vec3 vWorldDirection;
        void main() {
          vec3 direction = normalize(vWorldDirection);
          gl_FragColor = mix(textureLod(nightMap, direction, sourceLod), textureLod(dayMap, direction, sourceLod), dayAmount);
        }`
    });
    this.box = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5), this.material);
    this.camera = new THREE.CubeCamera(1, 10, this.target);
    this.camera.coordinateSystem = THREE.WebGLCoordinateSystem;
    this.camera.updateCoordinateSystem();
    this.setMaps(day, night);
  }

  get texture() { return this.target.texture; }

  /** Mapas nuevos tras recuperar un contexto perdido: la próxima mezcla se dibuja aunque la hora no cambie. */
  setMaps(day, night) {
    this.day?.dispose();
    this.night?.dispose();
    this.day = day;
    this.night = night;
    this.material.uniforms.dayMap.value = day.texture;
    this.material.uniforms.nightMap.value = night.texture;
    this.amount = null;
  }

  /** `amount` es 1 de día y 0 de noche; solo dibuja si el cambio ya se notaría o si llega a un extremo. */
  update(amount) {
    if (!this.day || amount === this.amount) return false;
    const atEnd = amount === 0 || amount === 1;
    if (this.amount !== null && !atEnd && Math.abs(amount - this.amount) < ENVIRONMENT_STEP) return false;
    // Si falla una pasada, un reintento debe repintar también las caras que sí alcanzaron a cambiar.
    this.amount = null;
    this.material.uniforms.dayAmount.value = amount;
    const gl = this.renderer, previous = gl.getRenderTarget(), face = gl.getActiveCubeFace(), mip = gl.getActiveMipmapLevel();
    try {
      for (const [level, { width, height }] of this.texture.mipmaps.entries()) {
        // WebGLRenderer usa el viewport del destino tal cual, incluso al seleccionar un mip menor.
        this.target.viewport.set(0, 0, width, height);
        this.material.uniforms.sourceLod.value = level;
        for (const [side, camera] of this.camera.children.entries()) {
          gl.setRenderTarget(this.target, side, level);
          gl.render(this.box, camera);
        }
      }
    } finally {
      this.target.viewport.set(0, 0, this.target.width, this.target.height);
      gl.setRenderTarget(previous, face, mip);
    }
    this.amount = amount;
    return true;
  }

  dispose() {
    if (!this.day) return;
    this.day.dispose();
    this.night.dispose();
    this.day = null;
    this.night = null;
    this.material.uniforms.dayMap.value = null;
    this.material.uniforms.nightMap.value = null;
    this.target.dispose();
    this.box.geometry.dispose();
    this.material.dispose();
  }
}

export class Renderer {
  constructor(canvas, requestedQuality = null) {
    let saved = null;
    try { saved = localStorage.getItem('bazuko.graphics_quality'); } catch { saved = 'sin almacenamiento'; }
    this.initialQuality = initialGraphicsQuality(saved, requestedQuality);
    this.instance = new THREE.WebGLRenderer({ canvas, antialias: antialiasFor(this.initialQuality), powerPreference: 'high-performance' });
    this._screenDensity = window.devicePixelRatio || 1;
    this.resolution = new AdaptiveResolution(this._screenDensity);
    this.resolution.setLimit(this._resolutionCap(this.initialQuality));
    this.autoQuality = new AutoQuality(saved === null && !Object.hasOwn(GRAPHICS_PROFILES, requestedQuality));
    this.instance.setPixelRatio(this.resolution.ratio);
    this._pixelRatio = this.resolution.ratio;
    this.instance.setSize(window.innerWidth, window.innerHeight);
    this.instance.shadowMap.enabled = true;
    this.instance.shadowMap.type = THREE.PCFShadowMap;

    // Look realista: curva fílmica con el grado de color propio (gradoColor.js)
    this.instance.toneMapping = mapeoDeGrado();
    this.instance.toneMappingExposure = 1.05;
    this.instance.outputColorSpace = THREE.SRGBColorSpace;
    this.silhouette = new PlayerSilhouette();
    this.culling = new FrustumCulling();
    this.composer = null;
    this.bloomPass = null;
    // El contador incluye las tres pasadas, no solo la última del personaje.
    this.instance.info.autoReset = false;

    window.addEventListener('resize', () => this._onResize());
    document.addEventListener('visibilitychange', () => this.resolution.resetWindow());
  }

  /** Sombras y luces de punto van juntas: solo baja las apaga, y las dos deciden el programa del material. */
  _setShadows(on) {
    this.instance.shadowMap.enabled = on;
    this.pointLights?.setEnabled(on);
  }

  /** Tope de resolución de una calidad: lo que pide el equipo, con el límite de su perfil. */
  _resolutionCap(quality) {
    return Math.min(globalThis.window?.devicePixelRatio || 1, GRAPHICS_PROFILES[quality].pixelRatio);
  }

  setQuality(level = 'alta', remember = true) {
    this.quality = ['baja', 'media', 'alta'].includes(level) ? level : 'alta';
    this.resolution.setLimit(this._resolutionCap(this.quality));
    this._setShadows(this.effectiveQuality !== 'baja');
    this.instance.shadowMap.type = THREE.PCFShadowMap;
    this.instance.shadowMap.needsUpdate = true;
    this._settleFrames = SETTLE_FRAMES;
    // El primer llamado es el arranque con la calidad por defecto: no es una elección y no se guarda.
    const auto = this.autoQuality;
    if (auto?.eligible && !auto.started) { auto.started = true; return; }
    if (remember) this.rememberQuality(this.quality);
    this._setShadows(this.effectiveQuality !== 'baja');
  }

  /** El jugador eligió: la calidad ya no cambia sola y su elección queda guardada, aunque aún no se aplique. */
  rememberQuality(quality) {
    this.autoQuality?.cancel();
    try { localStorage.setItem('bazuko.graphics_quality', quality); } catch { /* sin almacenamiento */ }
  }

  get effectiveQuality() { return effectiveQuality(this.quality ?? this.initialQuality, this.resolution?.pressure ?? 0, this.autoQuality?.tier ?? 0); }

  /**
   * Compila de antemano las variantes con sombra, sin bloquear: el juego no se congela esperándolas,
   * aunque su primer dibujo siga dando un tirón. Si algo falla, se queda en baja por el resto de la sesión.
   */
  async _raiseAutoQuality() {
    const auto = this.autoQuality, frame = this._lastFrame, sun = frame?.shadowLights?.[0], gl = this.instance;
    if (!auto || !frame || !sun || !gl.compileAsync) { auto?.cancel(); return false; }
    const enabled = gl.shadowMap.enabled, cast = sun.castShadow;
    let ready;
    try {
      this._setShadows(true); sun.castShadow = true;
      ready = gl.compileAsync(frame.scene, frame.camera);
    } catch { auto.cancel(); return false; } finally {
      this._setShadows(enabled); sun.castShadow = cast;
    }
    try { await ready; } catch { auto.cancel(); return false; }
    // Mientras compilaba el jugador pudo elegir calidad: su decisión manda.
    if (!auto.eligible || auto.blocked) return false;
    auto.preparing = false;
    auto.tier = 1;
    auto.reset();
    this._setShadows(true);
    // La efectiva ya es media: el lienzo recupera su tope y no queda recortado como el de baja.
    this.resolution.setLimit(this._resolutionCap(this.effectiveQuality));
    gl.shadowMap.needsUpdate = true;
    this._settleFrames = SETTLE_FRAMES;
    return true;
  }

  /**
   * Compila sin bloquear la variante con o sin sombras: cambiarla después no congela el juego.
   * Su promesa nunca falla ni se queda sin terminar, para que un error no deje atascada la calidad.
   */
  prepareVariant(shadows) {
    const frame = this._lastFrame, sun = frame?.shadowLights?.[0], gl = this.instance;
    if (!sun || !gl.compileAsync || gl.shadowMap.enabled === shadows) return Promise.resolve();
    const enabled = gl.shadowMap.enabled, cast = sun.castShadow;
    let ready;
    try {
      this._setShadows(shadows); sun.castShadow = shadows;
      ready = gl.compileAsync(frame.scene, frame.camera);
    } catch { return Promise.resolve(); } finally {
      this._setShadows(enabled); sun.castShadow = cast;
    }
    return new Promise(resolve => {
      const limit = setTimeout(resolve, VARIANT_WAIT_MS);
      const done = () => { clearTimeout(limit); resolve(); };
      ready.then(done, done);
    });
  }

  _dropAutoQuality() {
    // Vuelve exactamente a como estaba baja: sin presión acumulada ni resolución recortada.
    this.resolution.setLimit(this._resolutionCap(this.effectiveQuality));
    this._setShadows(this.effectiveQuality !== 'baja');
    this.instance.shadowMap.needsUpdate = true;
  }

  setupPostprocessing(scene, camera) {
    // Postprocesado seguro sin romper buffer de profundidad de siluetas
  }

  /**
   * Mapas de entorno de día y de noche, y la textura que los mezcla, que es la que usa la escena.
   * SceneManager pide la mezcla según la hora en `scene.userData.environmentDay`.
   */
  createEnvironment() {
    if (this.environmentMix) return this.environmentMix.texture;
    const { day, night } = this._bakeEnvironment();
    this.environmentMix = new EnvironmentMix(this.instance, day, night);
    // Lista desde ya: compila aquí y no en el primer atardecer.
    try { this.environmentMix.update(1); }
    catch (error) {
      this.environmentMix.dispose();
      this.environmentMix = null;
      throw error;
    }
    // Los listeners de Three deben soltar los framebuffer y buffers mientras pertenecen al contexto perdido.
    // El destino, la geometría y el material conservan su identidad y Three los sube al volver.
    this._onEnvironmentLost = () => {
      this._environmentNeedsBake = false;
      this.environmentMix.dispose();
    };
    // También vacía la sombra del sol, que en media no se pinta en todas las imágenes: se pide en la siguiente.
    this._onEnvironmentRestored = () => {
      this._environmentNeedsBake = true; this._settleFrames = SETTLE_FRAMES; this.instance.shadowMap.needsUpdate = true;
    };
    this.instance.domElement.addEventListener('webglcontextlost', this._onEnvironmentLost);
    this.instance.domElement.addEventListener('webglcontextrestored', this._onEnvironmentRestored);
    return this.environmentMix.texture;
  }

  disposeEnvironment() {
    if (!this.environmentMix) return;
    this.instance.domElement.removeEventListener('webglcontextlost', this._onEnvironmentLost);
    this.instance.domElement.removeEventListener('webglcontextrestored', this._onEnvironmentRestored);
    this.environmentMix.dispose();
    this.environmentMix = null;
    this._environmentNeedsBake = false;
  }

  _bakeEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.instance);
    const bake = mode => {
      const environment = new OutdoorUrbanEnvironment(mode);
      try { return pmrem.fromScene(environment, 0.03, .1, 100, { size: 256 }); }
      finally { environment.dispose(); }
    };
    let day;
    try { day = bake('dia'); return { day, night: bake('noche') }; }
    catch (error) { day?.dispose(); throw error; }
    finally { pmrem.dispose(); }
  }

  _syncScreenDensity() {
    const density = globalThis.window?.devicePixelRatio || 1;
    if (this._screenDensity === undefined || density === this._screenDensity) return;
    this._screenDensity = density;
    const cap = this._resolutionCap(this.quality ?? this.initialQuality);
    if (cap !== this.resolution.max) this.resolution.setLimit(cap);
  }

  _onResize() {
    this._syncScreenDensity();
    this.instance.setSize(window.innerWidth, window.innerHeight);
    if (this.composer) {
      this.composer.setSize(window.innerWidth, window.innerHeight);
    }
  }

  async prepare(scene, camera, extraModels = []) {
    const textures = new Set();
    for (const root of [scene, ...extraModels]) root.traverse(object => {
      for (const material of [object.material].flat().filter(Boolean)) {
        for (const value of Object.values(material)) {
          if (value?.isTexture && !value.isRenderTargetTexture) textures.add(value);
        }
      }
    });
    let uploadStart = performance.now();
    for (const texture of textures) {
      this.instance.initTexture(texture);
      if (performance.now() - uploadStart >= 8) {
        await paintLoadingFrame();
        uploadStart = performance.now();
      }
    }
    await this.instance.compileAsync(scene, camera);
    // Referencias temporales: no cambia los padres ni el LOD visible de cada NPC.
    const models = new THREE.Group();
    models.children = extraModels;
    try { await this.instance.compileAsync(models, camera, scene); }
    finally { models.children = []; }
  }

  async waitForGPU() {
    const gl = this.instance.getContext();
    if (gl.isContextLost()) throw new Error('Se perdió el contexto gráfico.');
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) throw new Error('No se pudo comprobar la preparación gráfica.');
    gl.flush();
    const deadline = performance.now() + 30000;
    try {
      while (true) {
        const result = gl.clientWaitSync(fence, 0, 0);
        if (result === gl.ALREADY_SIGNALED || result === gl.CONDITION_SATISFIED) return;
        if (result === gl.WAIT_FAILED || gl.isContextLost() || performance.now() > deadline) {
          throw new Error('No se pudo completar la preparación gráfica.');
        }
        await paintLoadingFrame();
      }
    } finally { gl.deleteSync(fence); }
  }

  /** Si el sol se alejó de donde se pintó su sombra más rápido que `SHADOW_SKIP_SPEED`. Cuelga de la escena. */
  _sunOutran(sun, now) {
    if (!sun || !this._shadowSun) return false;
    const seconds = Math.min((now - this._shadowTime) / 1000, SHADOW_SKIP_STEP);
    return sun.position.distanceTo(this._shadowSun) > SHADOW_SKIP_SPEED * seconds;
  }

  render(scene, camera, playerRoot = null, shadowLights = [], showSilhouette = true, mirrors = null) {
    this.instance.info.reset();
    // Pasar la ventana a otro monitor no siempre cambia sus medidas CSS ni dispara resize.
    this._syncScreenDensity();
    // Cambiar la resolución borra el lienzo: se hace justo antes de dibujar, o se ve un cuadro negro.
    const ratio = this.resolution?.ratio;
    if (ratio !== undefined && ratio !== this._pixelRatio) {
      this._pixelRatio = ratio;
      this.instance.setPixelRatio(ratio);
    }
    const exposure = scene.userData?.toneMappingExposure;
    this.instance.toneMappingExposure = Number.isFinite(exposure) ? THREE.MathUtils.clamp(exposure, .8, 1.3) : 1.05;
    let environmentDay = scene.userData?.environmentDay;
    if (this._environmentNeedsBake) {
      if (!Number.isFinite(environmentDay)) environmentDay = this.environmentMix.amount ?? 1;
      const { day, night } = this._bakeEnvironment();
      this.environmentMix.setMaps(day, night);
      this._environmentNeedsBake = false;
    }
    if (this.environmentMix && Number.isFinite(environmentDay)) this.environmentMix.update(environmentDay);
    const autoUpdate = scene.matrixWorldAutoUpdate;
    // En media la sombra del sol se pinta una imagen sí y otra no: lo quieto no cambia y lo que va a pie
    // la renueva 30 veces por segundo. Lo que pide pintarla (cambiar de calidad, un mapa nuevo o de otro
    // tamaño) la pinta en la siguiente, y quien ya la congeló para su propio dibujo, como la foto del
    // arresto, la deja como está. También se pinta si el sol corrió más de 9 m/s desde la última pasada:
    // va con el jugador y gira con la hora, así que lo mueven el jugador cuando va rápido (como irá en un
    // carro) o un salto de lugar o de hora, y girar la cámara no.
    const shadowMap = this.instance.shadowMap, shadowEvery = GRAPHICS_PROFILES[this.effectiveQuality].shadowEvery;
    const spaced = shadowMap.autoUpdate === true && shadowEvery > 1, sun = shadowLights[0], sunShadow = sun?.shadow;
    if (spaced) {
      shadowMap.autoUpdate = false;
      const now = performance.now(), fresh = sunShadow && (!sunShadow.map || sunShadow.needsUpdate);
      if (shadowMap.needsUpdate || fresh || !this._shadowWait || this._sunOutran(sun, now)) {
        shadowMap.needsUpdate = true;
        this._shadowWait = shadowEvery - 1;
        if (sun) { (this._shadowSun ??= new THREE.Vector3()).copy(sun.position); this._shadowTime = now; }
      } else this._shadowWait--;
    }
    try {
      // Los inmuebles ya tienen matrices mundiales fijas. El recorrido automático
      // de Scene aún visitaba sus miles de nodos, incluso con matrices congeladas.
      if (autoUpdate && this.dynamicWorldRoots && !scene.parent) {
        if (scene.matrixAutoUpdate) scene.updateMatrix();
        scene.matrixWorld.copy(scene.matrix);
        scene.matrixWorldNeedsUpdate = false;
        for (const root of scene.children) if (root.matrixWorldAutoUpdate !== false) root.updateMatrixWorld();
        for (const root of this.dynamicWorldRoots) root.updateMatrixWorld();
        scene.matrixWorldAutoUpdate = false;
      }
      sunFieldUniforms.uSunFieldOn.value = 1;
      mirrors?.paint(this.instance, this.culling, scene, camera, this.effectiveQuality);
      // Sin pasada de sombra el mapa es el de la imagen anterior y se lee con la matriz con que se pintó:
      // el descarte la acerca al jugador y, sin devolverla, hasta la sombra de lo quieto temblaría al andar.
      const skipped = spaced && !shadowMap.needsUpdate, kept = skipped ? sunShadow : null;
      if (kept) PAINTED_SHADOW.copy(kept.matrix);
      this.culling.apply(camera, this.instance.shadowMap.enabled ? shadowLights : []);
      if (kept) kept.matrix.copy(PAINTED_SHADOW);
      // Three pone al día huesos, instancias y geometría una vez por número de imagen, y la pasada de sombra de la
      // imagen anterior ya usó el de esta: sin pasada, el jugador y la gente saldrían con la pose de la anterior.
      if (skipped) this.instance.info.render.frame++;
      // Lo que hay que compilar si cambian las sombras. El objeto se reutiliza: se escribe en cada cuadro.
      const frame = this._lastFrame ??= {};
      frame.scene = scene; frame.camera = camera; frame.shadowLights = shadowLights;
      this.instance.render(scene, camera);
      if (playerRoot && showSilhouette && GRAPHICS_PROFILES[this.effectiveQuality].silhouette) {
        this.silhouette.render(this.instance, scene, camera, playerRoot, this.overlayLights);
      }
    } finally {
      if (spaced) shadowMap.autoUpdate = true;
      sunFieldUniforms.uSunFieldOn.value = 0;
      scene.matrixWorldAutoUpdate = autoUpdate;
      this.culling.restore();
    }
  }

  adaptResolution(frameMs, workMs = 0) {
    // Alta conserva el detalle elegido aunque el equipo tarde más en dibujar una escena compleja.
    if (this.quality === 'alta') return;
    // Los tirones de compilar la subida tampoco dicen nada del equipo: no pueden bajar la resolución.
    if (this._settleFrames > 0 || this.autoQuality?.preparing) {
      if (this._settleFrames > 0) this._settleFrames--;
      this.resolution.resetWindow();
      return;
    }
    const action = this.autoQuality?.sample(frameMs, workMs, {
      pressure: this.resolution.pressure, atMaxRatio: this.resolution.ratio >= this.resolution.max
    });
    if (action === 'subir') this._raiseAutoQuality();
    else if (action === 'bajar') { this._dropAutoQuality(); return; }
    if (this.resolution.sample(frameMs, workMs)) {
      // Ya no queda resolución que bajar: lo siguiente es apagar las sombras, y se deja compilado desde ya.
      // Quien partió de baja ya compiló esa variante al cargar.
      if (this.resolution.ratio <= this.resolution.min && this.quality !== 'baja' && !this._shadowlessReady) {
        this._shadowlessReady = true;
        this.prepareVariant(false);
      }
      const shadows = this.effectiveQuality !== 'baja';
      if (this.instance.shadowMap.enabled !== shadows) {
        this._setShadows(shadows);
        this.instance.shadowMap.needsUpdate = true;
        this._settleFrames = SETTLE_FRAMES;
      }
    }
  }
}
