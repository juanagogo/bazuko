// src/core/Game.js
import * as THREE from 'three';
import { Renderer } from './Renderer.js';
import { SceneManager } from './Scene.js';
import { CameraRig } from './Camera.js';
import { hasCabin } from './DriverCamera.js';
import { CounterCamera } from './CounterCamera.js';
import { SideMirrors } from './SideMirrors.js';
import { TransitRide } from './TransitRide.js';
import { TouchControls } from './TouchControls.js';
import { Clock, DAY_CYCLE_SECONDS } from './Clock.js';
import { Input } from './Input.js';

import { World } from '../world/World.js';
import { Dog, DOG_DEFAULT_LOOK, DOG_GUARD_RANGE, legacyPetLook } from '../entities/Dog.js';
import { CompanionNavigation } from '../systems/CompanionNavigation.js';
import { Minimap, nombreALaVista } from '../ui/Minimap.js';
import { ZonaAviso, zonaDe } from '../ui/ZonaAviso.js';
import { mojarCarton } from '../ui/mojado.js';
import { servicePlaces, needContext, SHOP_PRICES, SHOP_OFFERS } from '../ui/mapServices.js';
import { originEffect } from '../data/origins.js';
import { WaypointBeacon } from '../entities/WaypointBeacon.js';
import { cityMapPlan, cityLandmarks, restoreTransitWaypoint, streetLabels } from '../world/bogota/CityMapRaster.js';
import { MARKET } from '../world/bogota/EastZones.js';
import { TERMINAL } from '../world/bogota/TransitTerminal.js';
import { WeatherSystem } from '../world/WeatherSystem.js';
import { openPauseMenu } from '../ui/PauseMenu.js';
import { Player } from '../entities/Player.js';
import { Pickup } from '../entities/Pickup.js';
import { TrashContainer } from '../entities/TrashContainer.js';
import { SellPoint, RECYCLER_NAME } from '../entities/SellPoint.js';
import { Cambuche } from '../entities/Cambuche.js';
import { Shop, SHOP_NAME } from '../entities/Shop.js';
import { ComedorComunitario, COMEDOR_NAME } from '../entities/ComedorComunitario.js';
import { MecanicaTaller } from '../entities/MecanicaTaller.js';
import { resultadoAlmuerzo, SEGUNDOS_POR_TURNO } from '../data/almuerzo.js';
import { Bicycle } from '../entities/Bicycle.js';
import { BikeFence } from '../entities/BikeFence.js';
import { RandomHallucinationSystem } from '../systems/RandomHallucinationSystem.js';
import { DailyMissionSystem } from '../systems/DailyMissionSystem.js';
import { PlazaFavor, PLAZA_DELIVERY_NAME } from '../systems/PlazaFavor.js';
import { Car } from '../entities/Car.js';
import { AntenasJugador } from '../world/bogota/antenaCarro.js';
import { GotasCabina } from '../world/bogota/GotasCabina.js';
import { DetalleCabina } from '../world/bogota/DetalleCabina.js';
import { TrafficDriverDetail } from '../world/bogota/TrafficDriverDetail.js';
import { parkCar } from '../world/bogota/parkedCars.js';
import { DrugDealer } from '../entities/DrugDealer.js';
import { CraftingStation } from '../entities/CraftingStation.js';
import { Cart } from '../entities/Cart.js';
import { CinematicOverlays } from '../ui/CinematicOverlays.js';
import { Momentos, botonDeMuerte, cuerpoDeMuerte, cuerpoDeRecorte } from '../ui/Momentos.js';
import { PrimeraPlana } from '../ui/PrimeraPlana.js';
import { tomarFoto } from '../ui/fotoDeArresto.js';
import { actualizarFrases } from '../ui/frases.js';
import { TILE_SIZE } from '../utils/constants.js';
import {
  calleCercana, consejoDeMuerte, perdidoAlMorir, perdidoEnArresto, pieDeFoto, recorteDeLimpieza,
  sueltaDeArresto, titularDeArresto, tituloDeMuerte, CONSECUENCIAS_RECORTE,
} from '../ui/momentosTextos.js';

import { StatsSystem, NEEDS } from '../systems/StatsSystem.js';
import { TimeSystem } from '../systems/TimeSystem.js';
import { SaveSystem } from '../systems/SaveSystem.js';
import { CollisionSystem } from '../systems/CollisionSystem.js';
import { TrafficSystem } from '../systems/TrafficSystem.js';
import { DEFAULT_TRAFFIC_DENSITY, trafficDensityId, trafficDensityLabel } from '../systems/trafficDensity.js';
import { distributeShelterLoot, spreadPickupPositions } from '../systems/ShelterLoot.js';
import { InventorySystem } from '../systems/InventorySystem.js';
import { AudioSystem } from '../systems/AudioSystem.js';
import { InteractionSystem } from '../systems/InteractionSystem.js';
import { DiseaseSystem } from '../systems/DiseaseSystem.js';
import { TalentSystem } from '../systems/TalentSystem.js';
import { CraftingSystem } from '../systems/CraftingSystem.js';
import { RadioSystem } from '../systems/RadioSystem.js';
import { PoopSystem } from '../systems/PoopSystem.js';
import { PsychosisSystem } from '../systems/PsychosisSystem.js';
import { RoadRageSystem } from '../systems/RoadRageSystem.js';
import { CARJACK, CarjackSystem } from '../systems/CarjackSystem.js';
import { BenchRest } from '../systems/BenchRest.js';
import { LimpiezaSocialSystem } from '../systems/LimpiezaSocialSystem.js';
import { PoliceFootSystem } from '../systems/PoliceFootSystem.js';
import { SubstanceEffects } from '../systems/SubstanceEffects.js';
import { SUBSTANCE_EFFECTS } from '../data/substanceEffects.js';
import { StealSystem } from '../features/steal.js';
import { WitnessSystem } from '../systems/WitnessSystem.js';
import { JornadaSystem } from '../systems/JornadaSystem.js';
import { StreetLife } from '../systems/StreetLife.js';
import { RebusqueSystem } from '../systems/RebusqueSystem.js';
import { RebusqueVisual } from '../systems/rebusque/RebusqueVisual.js';
import { PilaPublica, HogarDePaso, TransitStop } from '../entities/StreetLifeProps.js';
import { streetLifePlaces, restorePilaWaypoint } from '../world/bogota/streetLifePlaces.js';
import { openRadioModal } from '../ui/RadioModal.js';


import { HUD } from '../ui/HUD.js';
import { InventoryUI } from '../ui/InventoryUI.js';
import { createPanelDock } from '../ui/PanelDock.js';
import { PerformanceHUD } from '../ui/PerformanceHUD.js';
import { PhotoMode } from '../ui/PhotoMode.js';
import { WaterEffects } from '../systems/WaterEffects.js';
import { EstelasLlantas } from '../systems/EstelasLlantas.js';
import { AguaLlantas } from '../systems/AguaLlantas.js';
import { alResguardo, mojarRopa } from '../systems/ExposicionLluvia.js';
import { RastrosChoque } from '../systems/RastrosChoque.js';
import { HuellasFrenada } from '../systems/HuellasFrenada.js';
import { PolvoGolpes } from '../systems/PolvoGolpes.js';
import { SangreGolpes } from '../systems/SangreGolpes.js';
import { LocalLights } from './LocalLights.js';
import { ContactShadows } from './ContactShadows.js';
import { GRAPHICS_PROFILES } from './GraphicsQuality.js';
import { FrameProfiler } from './FrameProfiler.js';
import { registerSectorChildren } from './SectorCulling.js';
import { renderBreakdown } from './RenderBreakdown.js';
import { loadTaskGroups, withLoadTimeout } from './Startup.js';
import { paintLoadingFrame } from '../ui/LoadingScreen.js';
import { el } from '../ui/dom.js';
import { Menu } from '../ui/Menu.js';
import { createCreator } from '../ui/Creator.js';
import { openRecycler, openShop, openCambuche, openComedor } from '../ui/placeMenus.js';
import { openTransit, openHogar } from '../ui/streetMenus.js';
import { openMissionsModal } from '../ui/MissionsModal.js';
import { DEFAULT_LOOK, normalizeLook } from '../character/look.js';
import { streetWetness } from '../character/streetMaterials.js';
import { createClothingMoisture } from '../character/clothingMoisture.js';
import { ITEMS, COSTAL_BONUS, isForSale } from '../data/items.js';
import { SLEEP } from '../data/cambuche.js';
import { dentroDelCambuche } from '../entities/cambuche/vista.js';
import { apoyoCambuche } from '../entities/cambuche/apoyo.js';
import { cop } from '../utils/money.js';
import { makeParkedMotos, MOTO_SIZE } from '../world/bogota/motos.js';
import { prepararDetalleMotos } from '../world/bogota/detalleMotos.js';

import {
  MENTAL_RESTORE_SLEEP, MENTAL_LOW_THRESHOLD,
  INVENTORY_MAX_WEIGHT, WITHDRAWAL
} from '../utils/constants.js';

// Destinos de partidas guardadas antes de que el mapa usara el nombre de cada letrero.
const RENAMED_PLACES = { Recicladora: RECYCLER_NAME, Tienda: SHOP_NAME };

export class Game {
  constructor(canvas, { animaciones = 'default', modeloRealista = false, carroFisico = false, calidad = null } = {}) {
    this.modeloRealista = modeloRealista;
    this.canvas = canvas;
    this.renderer = new Renderer(canvas, calidad);
    this.sceneMgr = new SceneManager();
    // Se ejecuta también en modo foto y capturas directas, antes de proyectar la escena y las sombras.
    this.sceneMgr.scene.onBeforeRender = (_renderer, _scene, camara) => this._detalleMotos?.(camara);
    this.sceneMgr.scene.environment = this.renderer.createEnvironment();
    this.cameraRig = new CameraRig(this.sceneMgr.scene, canvas);
    this.clock = new Clock({ dayLengthSeconds: DAY_CYCLE_SECONDS });
    // La hora cambia cómo responde la calle: la patrulla, el robo y la limosna (ver JornadaSystem).
    this.jornada = new JornadaSystem(this.clock);
    this.input = new Input();

    // Sistemas
    this.collisions = new CollisionSystem();
    this.inventory = new InventorySystem();
    this.audio = new AudioSystem();
    this.transitRide = new TransitRide(this);
    this.stats = new StatsSystem();
    this.time = new TimeSystem();
    this.save = new SaveSystem();
    this.diseases = new DiseaseSystem();
    this.talents = new TalentSystem();
    this.crafting = new CraftingSystem();
    this.radio = new RadioSystem();
    this.radio.setMasterVolume(this.audio.volume, this.audio.muted);
    window.addEventListener('audio-settings-change', ({ detail }) => this.radio.setMasterVolume(detail.volume, detail.muted));
    window.addEventListener('weather-change', ({ detail }) => this.radio.onWeatherChange(detail));

    // Mundo + jugador
    this.world = new World(this.sceneMgr.scene);
    this.cameraRig.world = this.world;
    this.player = new Player(this.sceneMgr.scene, this.input, this.stats, this.audio, {
      animaciones, clothingMoisture: createClothingMoisture()
    });
    this.player.polvoGolpes = new PolvoGolpes(this.sceneMgr.scene);
    this.sangre = new SangreGolpes(this.sceneMgr.scene, this.world, this.player);
    this.waterEffects = new WaterEffects(this.sceneMgr.scene);
    this.estelasLlantas = new EstelasLlantas(this.sceneMgr.scene);
    this.aguaLlantas = new AguaLlantas(this.sceneMgr.scene, CARJACK.maxSpeed);
    this.rastrosChoque = new RastrosChoque(this.sceneMgr.scene);
    this.huellasFrenada = new HuellasFrenada(this.sceneMgr.scene);
    this.contactShadows = new ContactShadows(this.sceneMgr.scene);
    this._contactShadowFrame = {
      player: this.player,
      groundHeight: (x, z, y) => this.world.active?.getMovementGroundHeight?.(x, z, y) ?? 0,
      getWaterInfo: (x, z) => this.world.active?.getWaterInfo?.(x, z)
    };
    this.inventory.onChange(() => this.player.syncWeapon(this.inventory)); // sin el arma en el costal, vuelve a puños
    this.player.game = this;

    // Sistemas de nuevas mecánicas: Popó y Psicosis por abstinencia
    this.poopSystem = new PoopSystem(
      this.sceneMgr.scene, this.audio, this.inventory, this.stats, this.world
    );
    this.psychosis = new PsychosisSystem(
      this.sceneMgr.scene, this.player, this.stats, this.audio, this.world
    );
    // Conductores que se bajan con una varilla al robarles el retrovisor
    this.roadRage = new RoadRageSystem(this.sceneMgr.scene, { player: this.player, stats: this.stats, audio: this.audio });
    this.carjack = new CarjackSystem(this, { fisica: carroFisico });
    this.gotasCabina = new GotasCabina();
    this.detalleCabina = new DetalleCabina();
    this.detalleConductores = new TrafficDriverDetail();
    this.retrovisor = new SideMirrors();
    this.roadRage.onPlayerHurt = () => { if (this.stats.salud <= 0) this._deathCause = 'golpiza'; };
    window.addEventListener('mirror-stolen', (e) => this.roadRage?.trigger(e.detail?.car));
    // De noche, a veces, llega la camioneta negra de la «limpieza social»
    this.limpieza = new LimpiezaSocialSystem(this.sceneMgr.scene, { player: this.player, stats: this.stats, audio: this.audio });
    this.limpieza.onPlayerHurt = () => { if (this.stats.salud <= 0) this._deathCause = 'limpieza'; };
    // Con buena fama entre los parceros, alguien avisa cuando arranca la camioneta.
    const llegaLaCamioneta = this.limpieza.trigger.bind(this.limpieza);
    this.limpieza.trigger = () => {
      const viene = llegaLaCamioneta();
      if (viene) this.street?.onLimpiezaComing();
      return viene;
    };
    // Los agentes de las patrullas se bajan y persiguen a pie
    this.policeFoot = new PoliceFootSystem(this.sceneMgr.scene, { player: this.player, audio: this.audio });
    // Imagen y sonido al consumir pegante, pastilla o hierba
    this.substanceEffects = new SubstanceEffects({ canvas, audio: this.audio });
    // el basuco además trae paranoia: sombras, susurros y mirar a los lados
    window.addEventListener('substance-consumed', (e) => {
      const paranoia = SUBSTANCE_EFFECTS[e.detail?.id]?.paranoia;
      if (paranoia) this.psychosis?.induce(paranoia.seconds, paranoia.severity);
    });
    // Interacción
    this.interaction = new InteractionSystem(
      this.player, this.inventory, this.stats, this.audio,
      this.diseases, this.talents, this.crafting
    );
    this.interaction.getTraffic = () => this.traffic;
    this.interaction.isOwnCar = car => this.carjack._isOwn(car);
    this.bench = new BenchRest(this);
    this.interaction.bench = this.bench;
    this.interaction.jornada = this.jornada;
    this.plazaFavor = new PlazaFavor(this);
    this.interaction.plazaFavor = this.plazaFavor;
    // Caleta, fama, cuidar carros, comida que se daña, armas que se gastan, pila, transporte y hogar de paso.
    this.street = new StreetLife(this);
    this.interaction.street = this.street;

    this.steal = new StealSystem(this);
    // Rebusque en el semáforo: malabares con B frente a los carros en rojo.
    this.rebusque = new RebusqueSystem(this);
    this.interaction.rebusque = this.rebusque;
    this.rebusqueVisual = new RebusqueVisual(this.sceneMgr.scene, this);
    this.interaction.personCloserThan = (distance) => this.steal.personCloserThan(distance);
    // Quien ve un robo o una pelea llama a la Policía, graba o sale corriendo (ver WitnessSystem).
    this.witnesses = new WitnessSystem(this);
    this._escucharSucesosDeCombate();
    this.interaction.onStartMirrorTheft = (car) => {
      this.steal.startMirrorTheft(car, (target) => {
        this.interaction._executeCarTheft(target);
      });
    };

    // HUD, menús y creador de personaje
    this.hud = new HUD();
    this.tactil = new TouchControls(this);
    this.performanceHUD = new PerformanceHUD();
    this.profiler = new FrameProfiler();
    this.localLights = new LocalLights(this.sceneMgr.scene);
    // Antes del primer setGraphicsQuality: _setShadows mueve sombras y luces de punto a la vez.
    this.renderer.pointLights = this.localLights;
    this.renderer.overlayLights = [this.sceneMgr.ambient, this.sceneMgr.sun, ...this.localLights.pool];
    this.menu = new Menu();
    this.minimap = new Minimap();
    this.zonaAviso = new ZonaAviso();
    this.weather = new WeatherSystem(this.sceneMgr.scene);
    this.hud.weather = this.weather;
    window.addEventListener('weather-lightning', ({ detail }) => this.audio.playThunder?.(detail?.distance));
    this.chosenQuality = this.renderer.initialQuality;
    this._applyGraphicsQuality(this.chosenQuality, false, false);
    this.trafficDensity = DEFAULT_TRAFFIC_DENSITY;
    try { this.trafficDensity = trafficDensityId(localStorage.getItem('bazuko.traffic_density')); } catch { /* sin almacenamiento */ }
    this.hud.setMuted(this.audio.isMuted());
    this.creator = createCreator({ audio: null });
    this.inventoryUI = new InventoryUI(this.inventory, this);
    this.panelDock = createPanelDock(this);
    this.cameraRig.canControl = () => this.photoMode?.active || (!this.paused && !this.isSleeping &&
      !this.hud._talentOpen && !this.hud._craftOpen && !this.hud._dealerOpen);
    this.cameraRig.allowPointerLock = () => !this.photoMode?.active;
    this.hud.setCameraMode(this.cameraRig.mode);
    window.addEventListener('open-pause-menu', (e) => openPauseMenu(this, e.detail?.tab));
    window.addEventListener('audio-toggle', () => this.audio.toggleMute());
    window.addEventListener('camera-toggle', () => this._toggleCamera());
    window.addEventListener('open-recycler', () => openRecycler(this));
    window.addEventListener('open-shop', (e) => openShop(this, e.detail?.target));
    window.addEventListener('open-cambuche', () => openCambuche(this));
    window.addEventListener('open-comedor', () => openComedor(this));
    window.addEventListener('open-transit', (e) => openTransit(this, e.detail?.target));
    window.addEventListener('open-hogar', () => openHogar(this));
    window.addEventListener('open-wardrobe', () => this.openWardrobe());
    window.addEventListener('open-mesa', () => { if (!this.hud?._craftOpen) this.hud?.toggleCraftPanel(); });
    window.addEventListener('police-grab', () => this._policeGrab());
    window.addEventListener('police-arrest', () => this._policeArrest());
    window.addEventListener('open-radio-modal', () => openRadioModal(this));
    window.addEventListener('open-missions', () => {
      if (this._missionsModalOpen) this.menu.close();
      else if (!this.paused) openMissionsModal(this);
    });
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.code === 'KeyN' && !this.paused) this.minimap.toggle();
      if (e.code === 'Escape' && !e._panelHandled && !this.paused && !this.isSleeping) openPauseMenu(this);
      if (e.code === 'KeyV') this._toggleCamera();
      if (e.code === 'KeyP' && !this.paused && this.look) this.editLook();
      // La pausa ya abierta atiende M con su propio listener; la marca evita cerrarla en la misma pulsación.
      if (e.code === 'KeyM' && !this.paused && !this.isSleeping) { e._pauseOpened = true; openPauseMenu(this, 'mapa'); }
      if (e.code === 'KeyK' && !this.paused) this._toggleModel();
      if (e.code === 'F3') { e.preventDefault(); this.performanceHUD.toggle(); }
      if ((e.code === 'Equal' || e.code === 'NumpadAdd' || e.key === '+') && !this.paused) this.minimap.zoomStep(1);
      if ((e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-') && !this.paused) this.minimap.zoomStep(-1);
      if (e.code === 'KeyR') {
        if (this._radioModalOpen) this.menu.close();
        else if (!this.paused) openRadioModal(this);
      }
      if (e.code === 'KeyJ' || e.code === 'KeyO') {
        if (this._missionsModalOpen) this.menu.close();
        else if (!this.paused) openMissionsModal(this);
      }
    });

    // Entidades
    this.pickups = [];
    this.sellPoint = null;
    this.cambuche = null;
    this.shop = null;
    this.comedor = null;
    this.lastComedorHour = null;
    this.lastComedorTimestamp = null;
    this.ultimaSiesta = null; // hora de juego (totalGameHours) en que terminó la última siesta
    this.dailyMissions = new DailyMissionSystem(this);
    this._missionsModalOpen = false;
    this.cars = [];
    this.bicycles = [];
    this.bikeFence = null;
    this.randomHallucinations = new RandomHallucinationSystem(
      this.sceneMgr.scene, this.player, this.stats, this.audio, this.world
    );
    this.traffic = null;
    this._onVehicleImpact = this._onVehicleImpact.bind(this);
    this.dealer = null;
    this.craftingStation = null;
    this.dog = null;
    this.cart = null;
    this.overlays = new CinematicOverlays();
    this.momentos = new Momentos();

    // Estado
    this.look = null;       // apariencia + nombre + origen (creador)
    this.built = {};        // piezas del cambuche
    this.costal = false;    // costal grande comprado
    this.isSleeping = false;
    this.deathCount = 0;
    this._deathPending = false;
    this._arrestPending = false;
    // 'arresto' o 'muerte' mientras su cartón está abierto. Va en la partida: recargar en ese momento no se lo salta.
    this._castigoPendiente = null;
    this._wasNight = null;

    this._lastTime = performance.now();
    this._running = false;
    this._loading = true;

    this.photoMode = new PhotoMode(this);

    window.__game = this;
  }

  start(loading) {
    return this._startPromise ??= this._initialize(loading);
  }

  async _initialize(loading) {
    await loading.stage('Construyendo la ciudad…', 1);
    const partida = this._leerPartida();
    this.world.loadDistrict('Bogota', this.collisions, partida?.population);
    this._spawnEntities();
    this._setupGps();

    const district = this.world.active;
    const hasSave = this._loadIfSave(partida);
    // Al iniciar una partida nueva, comenzamos al amanecer (6:00 AM) para apreciar la luz matutina de Bogotá
    if (!hasSave) {
      this.clock.hour = 6;
      if (this.weather) {
        this.weather.setWeather('soleado', false);
        this.weather.timer = 0;
        this.weather.wetness = 0;
      }
    }
    // Cada entrada a la partida comienza delante del cambuche, incluso si
    // la partida guardada conserva una ubicación anterior de exploración.
    if (district?.reserved) {
      this.player.position.set(
        district.reserved.spawn.x,
        district.getGroundHeight?.(district.reserved.spawn.x, district.reserved.spawn.z) ?? 0,
        district.reserved.spawn.z
      );
      this.player.root.position.copy(this.player.position);
    }

    this.weather?.update(0, this.player.position, this.renderer.quality === 'baja' ? null : district, this.clock);
    streetWetness.value = this.weather?.wetness ?? 0;

    if (!this.look) {
      await loading.intro?.fin;
      await this._createCharacter(loading);
    }
    await loading.stage('Cargando personajes, vehículos y ciudad…', 2);
    let modelo = null;
    try { modelo = localStorage.getItem('bazuko.modelo'); } catch { /* sin almacenamiento */ }
    // La vista explícita de animaciones requiere el rig realista. La preferencia
    // guardada sigue disponible cuando se abre el juego con su URL habitual.
    if (this.player.realisticAnimationProfile === 'mixamo-game-preview' || this.modeloRealista) modelo = 'realista';
    const importedEntities = [
      ...(this.cars ?? []),
      ...(this.traffic?.vehicles ?? []).map(vehicle => vehicle.car),
      ...(district?.busServices ?? [district?.busService]), this.cambuche, this.dog, ...(this.pickups ?? [])
    ].filter(Boolean);
    let lastPaint = performance.now();
    await withLoadTimeout(loadTaskGroups([
      [() => modelo !== 'procedural' ? this.player.setModel('realista') : Promise.resolve(),
        () => this.audio.ready],
      [...(district?.npcs ?? []), ...(this.roadRage?.preloadables ?? []), ...(this.limpieza?.preloadables ?? []), ...(this.policeFoot?.preloadables ?? [])].map(npc => () => npc.preload()),
      importedEntities.map(entity => () => entity.preloadModel()),
      [() => district?.preloadDetails?.()]
    ], (done, total) => {
      const text = `Cargando recursos… ${done} de ${total}`;
      const progress = 2 + 1.8 * done / total;
      // Repintar por presupuesto temporal, no dos fotogramas por cada instancia.
      if (performance.now() - lastPaint >= 50) {
        lastPaint = performance.now();
        return loading.stage(text, progress);
      }
      loading.update?.(text, progress);
    }), 'La carga de los recursos de la ciudad tardó demasiado.');
    if (this.traffic) {
      this.traffic.signals = district?.signals;
      await this.detalleConductores?.preload(district?.npcs ?? []);
    }
    this.traffic?.setBus?.(district?.busServices ?? district?.busService);
    if (this.cambuche) this.cambuche.group.position.y = district?.getGroundHeightUnder?.(this.cambuche.group)
      ?? district?.getGroundHeight?.(this.cambuche.position.x, this.cambuche.position.z) ?? 0;
    this.cambuche?.refreshRainCover?.();
    this.cambuche?.bindCollisions?.(this.collisions);
    // Calcular los límites después de preparar los modelos y sus piezas móviles.
    this._registerRenderGroups();

    if (this.cameraRig.mode === 'third-person') this.player.root.rotation.y = this.cameraRig.yaw + Math.PI;
    this.cart?.placeWithCarrier(this.player);
    this.player.updateCartPose(this.cart);
    this.cameraRig.follow(this.player.position, 0, this.collisions);
    this.sceneMgr.setTimeOfDay(this.clock.hour, this.weather, this.clock.day);
    this.sceneMgr.followTarget(this.player.position);
    this._wasNight = this.clock.isNight;
    this._wasLights = this.clock.lightsOn;
    district?.setNightMode?.(this._wasLights);
    this.cambuche?.setNight(this._wasLights);
    for (const car of [...(this.cars ?? []), ...(this.traffic?.vehicles ?? []).map(vehicle => vehicle.car)]) {
      car.setNight?.(this._wasLights, this.weather?.isRaining ?? false, this.weather?.weather === 'niebla');
    }
    this.dealer?.setNight(this._wasNight);
    this.world.update(0, this.player.position, this.cameraRig.camera);
    this.localLights.update(0, this.player.position, (x, z) => district?.getGroundHeight?.(x, z) ?? 0, this.cameraRig.camera);
    await loading.stage('Preparando texturas, luces y shaders…', 4);
    const extraModels = [...(district?.npcs ?? []), ...(this.roadRage?.preloadables ?? []), ...(this.limpieza?.preloadables ?? []), ...(this.policeFoot?.preloadables ?? [])].flatMap(npc => [npc.lodChar?.group, npc.fullChar?.group]).filter(Boolean);
    if (this.detalleConductores) extraModels.push(...this.detalleConductores.models);
    const rain = this.weather?.rainParticles;
    if (rain) rain.visible = true;
    try {
      await withLoadTimeout(this.renderer.prepare(this.sceneMgr.scene, this.cameraRig.camera, extraModels), 'La preparación gráfica tardó demasiado.');
    } finally { if (rain) rain.visible = this.weather.isRaining; }
    await loading.stage('Preparando el primer fotograma…', 4.8);
    // Estas pasadas preparan sombras, geometría y silueta sin simular ni medir FPS.
    for (let frame = 0; frame < 3; frame++) {
      this.renderer.render(this.sceneMgr.scene, this.cameraRig.camera, this.player.root, [this.sceneMgr.sun]);
      await paintLoadingFrame();
    }
    await this.renderer.waitForGPU();
    await loading.stage('Todo listo', 5);
    await loading.intro?.fin;
    this.performanceHUD.metrics.reset();
    this.performanceHUD.nextPaint = 0;
    this.renderer.resolution.resetWindow();
    this.input.keys = {};
    this.input.endFrame();
    this._lastTime = performance.now();
    this._lastRenderTime = undefined;
    this._loading = false;
    if (this.save?.fueApartada?.()) window.dispatchEvent(new CustomEvent('toast', { detail: { text: 'La partida estaba dañada: quedó aparte y se empieza de nuevo.', type: 'warn' } }));
    this._running = true;
    loading.finish();
    this.audio.startAmbient();
    requestAnimationFrame(this._loop);
  }

  /** Primera vez: abre el creador antes de jugar */
  async _createCharacter(loading = null) {
    const look = await this.creator.open(DEFAULT_LOOK, {
      doneLabel: 'Empezar', onReady: () => loading?.forCreator()
    });
    await this._applyLook(look ?? { ...DEFAULT_LOOK, nombre: 'Parcero' });
    this._save();
  }

  /** Tecla P: cambiar apariencia en cualquier momento */
  async editLook() {
    const look = await this.creator.open(this.look, { doneLabel: 'Guardar' });
    if (look) {
      await this._applyLook(look);
      this._save();
    }
  }

  _applyLook(look) {
    this.look = normalizeLook({ ...look, v: 2 });
    const ready = this.player.setLook(this.look);
    this.interaction.originId = this.look.origen;
    window.dispatchEvent(new CustomEvent('look-changed', { detail: { look: this.look } }));
    return ready;
  }

  /** Cambio de ropa: abre directamente la sección de ropa */
  async openWardrobe() {
    const look = await this.creator.open(this.look, { initialTab: 'ropa', doneLabel: 'Vestirme' });
    if (look) {
      await this._applyLook(look);
      this._save();
      window.dispatchEvent(new CustomEvent('toast', { detail: { text: 'Me cambié de ropa', type: 'info' } }));
      this.audio?.play?.('pickup');
    }
  }

  get totalGameHours() {
    return ((this.clock?.day ?? 1) - 1) * 24 + (this.clock?.hour ?? 0);
  }

  getComedorRemainingSeconds() {
    if (this.lastComedorTimestamp != null) {
      const elapsed = (Date.now() - this.lastComedorTimestamp) / 1000;
      return Math.max(0, Math.ceil(SEGUNDOS_POR_TURNO - elapsed));
    }
    // Las partidas viejas medían dos horas de juego. En pausa se conserva
    // ese reloj hasta que se sirva la primera comida con la regla actual.
    if (this.lastComedorHour == null) return 0;
    const diff = this.totalGameHours - this.lastComedorHour;
    return Math.max(0, Math.ceil((1 - diff / 2) * SEGUNDOS_POR_TURNO));
  }

  isComedorAvailable() { return this.getComedorRemainingSeconds() === 0; }

  getComedorRemainingMinutes() { return Math.ceil(this.getComedorRemainingSeconds() / 60); }

  getComedorRemainingHours() {
    if (this.isComedorAvailable()) return 0;
    const min = this.getComedorRemainingMinutes();
    return Math.max(0, Math.ceil(min / 60));
  }

  serveComedor() {
    if (!this.isComedorAvailable()) return false;
    this.lastComedorHour = this.totalGameHours;
    this.lastComedorTimestamp = Date.now();
    this._poiCache = null;
    if (this.stats) {
      Object.assign(this.stats, resultadoAlmuerzo(this.stats));
      this.stats.addXP?.(30, this.talents);
    }
    this.comedor?.serve?.();
    if (this.menu?.isOpen) this.audio?.setPaused?.(true);
    this.audio?.playLunch?.();
    window.dispatchEvent(new CustomEvent('comedor-served', {
      detail: { hour: this.clock?.hour, day: this.clock?.day }
    }));
    this._save();
    return true;
  }

  /**
   * Por qué no hay siesta ahora, o null si la hay. De noche se duerme hasta las 6:00 sin este límite.
   * Sin él, una siesta tras otra pasa el día en segundos: cura, calma el vicio y trae el comedor y las misiones.
   */
  motivoSinSiesta() {
    if (this.clock.isNight) return null;
    const despierto = Number.isFinite(this.ultimaSiesta) ? this.totalGameHours - this.ultimaSiesta : Infinity;
    if (despierto >= 0 && despierto < SLEEP.siestaEspera) return { reason: 'descansado', horas: Math.ceil(SLEEP.siestaEspera - despierto) };
    if (this.stats.energia > SLEEP.siestaEnergiaMax) return { reason: 'descansado' };
    return null;
  }

  /** GPS a pie y en carro, plano del radar y haz del destino en distritos con red de navegación. */
  _setupGps() {
    const district = this.world.active;
    if (!district?.createGpsNavigation) return;
    this.gps = district.createGpsNavigation();
    this.gps.setVehicleSource?.(district, () => this.carjack?.car ?? null, () => this.cars ?? []);
    this.mapPlan = cityMapPlan(district);
    this.minimap?.setRaster(this.mapPlan);
    this.gpsBeacon = new WaypointBeacon(this.sceneMgr.scene);
    try { this.showGpsBeacon = localStorage.getItem('bazuko.gps_beacon') !== 'false'; } catch { this.showGpsBeacon = true; }
  }

  /** Marca un destino y calcula la ruta desde el jugador. */
  setGpsWaypoint(waypoint, { silent = false } = {}) {
    if (!this.gps) return false;
    // También resuelve las coordenadas viejas al retomar un destino guardado.
    const services = { [SHOP_NAME]: this.shop, [RECYCLER_NAME]: this.sellPoint, [COMEDOR_NAME]: this.comedor, [PLAZA_DELIVERY_NAME]: this.comedor };
    waypoint = restoreTransitWaypoint(waypoint, this.street?.stops);
    const transitStop = this.street?.stops?.find(stop => stop.title === waypoint?.name);
    const stall = this.plazaFavor?.stall;
    const service = (stall && stall.title === waypoint?.name ? stall : services[waypoint?.name]) ?? transitStop;
    const counter = service?.gpsWaypoint;
    // En La Esquinita la coordenada anterior podía quedar en la baldosa atrás de la caseta.
    const oldShopZ = service && service === this.shop ? Math.floor(service.position.z / TILE_SIZE) * TILE_SIZE : null;
    const namedCounter = counter && waypoint.x === counter.x && [counter.z, service.position.z, oldShopZ].includes(waypoint.z);
    const target = namedCounter ? { ...waypoint, ...counter } : waypoint;
    if (namedCounter && service.acceptsGpsArrival) {
      target.acceptsArrival = position => service.acceptsGpsArrival(position, this.interaction?.currentTarget)
        && (waypoint.name !== PLAZA_DELIVERY_NAME || (this.plazaFavor?.receiving && service.canReceiveBasket(position)));
    }
    const ok = this.gps.setWaypoint(target, this.player.position);
    this._syncGpsBeacon();
    if (!silent) {
      const { name } = this.gps.waypoint ?? waypoint;
      window.dispatchEvent(new CustomEvent('toast', { detail: {
        text: ok ? `Ruta marcada: ${nombreALaVista(name ?? 'destino')}` :
          this.gps.driving ? 'Destino marcado, pero no hay ruta en carro' : 'Destino marcado, pero no hay ruta a pie', type: 'info'
      } }));
    }
    return ok;
  }

  clearGpsWaypoint() {
    this.gps?.clear();
    this._syncGpsBeacon();
  }

  setGpsBeaconVisible(visible) {
    this.showGpsBeacon = !!visible;
    try { localStorage.setItem('bazuko.gps_beacon', String(this.showGpsBeacon)); } catch { /* sin almacenamiento */ }
    this._syncGpsBeacon();
  }

  _syncGpsBeacon() {
    // Al taller se entra al volante. En los demás casos se señala la bajada.
    const gps = this.gps;
    const stop = gps?.toWorkshop ? gps.route.at(-1) : gps?.dropOff;
    const wp = this.showGpsBeacon === false ? null : gps?.driving ? stop : gps?.waypoint;
    this.gpsBeacon?.set(wp, wp ? this.world.active?.getGroundHeight?.(wp.x, wp.z) ?? 0 : 0, this.player?.position);
  }

  /** Yaw de la cámara a partir de su matriz real; sirve en vista isométrica y de tercera persona. */
  _cameraYaw() {
    const e = this.cameraRig.camera.matrixWorld.elements;
    return Math.atan2(e[8], e[10]);
  }

  /** Tecla K: alterna personaje realista / procedural (liviano) y lo recuerda */
  async _toggleModel() {
    const current = this.player.pendingModel?.kind ?? this.player.modelKind;
    const next = current === 'realista' ? 'procedural' : 'realista';
    const change = this._modelChange = this.player.setModel(next);
    let applied = false;
    try { await change; applied = true; } catch { /* el cuerpo anterior sigue en escena */ }
    if (this._modelChange !== change) return;
    this._modelChange = null;
    if (applied && this.player.modelKind !== next) return;
    const name = next === 'realista' ? 'realista' : 'liviano';
    let text = `No se pudo cargar el personaje ${name}. Vuelva a intentarlo.`;
    if (applied) {
      try { localStorage.setItem('bazuko.modelo', next); } catch { /* sin almacenamiento */ }
      text = next === 'realista' ? 'Personaje realista' : 'Personaje liviano (para equipos lentos)';
    }
    window.dispatchEvent(new CustomEvent('toast', { detail: { text, type: applied ? 'info' : 'warn' } }));
  }

  _toggleCamera() {
    if (!this.cameraRig.canControl()) return;
    const rumboCarro = this.carjack?.rumboVisual;
    const available = !this.photoMode?.active && hasCabin(this.carjack);
    const mode = this.cameraRig.toggle(rumboCarro == null ? this.player.root.rotation.y : rumboCarro + Math.PI / 2, available);
    this.seguirConCamara(0);
    this.hud.setCameraMode(mode, available);
  }

  seguirConCamara(dt, speed, isRunning, motion) {
    const foco = this.carjack?.posicionVisual ?? this.player.position;
    const manejo = this.carjack?.driving && !this.carjack.transition && !this.photoMode?.active ? this.carjack : null;
    if (motion) motion.cambuche = !manejo && !this.carjack?.transition ? dentroDelCambuche(this.cambuche, foco) : 0;
    this.cameraRig.follow(foco, dt, this.collisions, speed, isRunning, motion, manejo);
    const available = hasCabin(manejo);
    if (available !== !!this._hadCabin) {
      this._hadCabin = available;
      this.hud?.setCameraMode?.(this.cameraRig.mode, available);
    }
  }

  /** El mundo se congela mientras hay un menú o el creador abierto */
  get paused() {
    return this._loading || this._traveling || this.transitRide?.active || this._deathPending || this._arrestPending || !!this.photoMode?.active || this.menu.isOpen || this.creator.isOpen || !!this.inventoryUI?.isOpen || !!this.hud?._talentOpen || !!this.hud?._craftOpen || !!this.hud?._dealerOpen;
  }

  _spawnEntities() {
    this.mecanica?.dispose();
    this.mecanica = null;
    this.dog?.destroy();
    this.estelasLlantas?.reset();
    this.aguaLlantas?.reset();
    this.rastrosChoque?.reset();
    this.huellasFrenada?.reset();
    this.audio?.actualizarDerrape?.(0);
    this.audio.vehicles?.clear();
    this.detalleConductores?.dispose();
    this.traffic?.dispose();
    this.traffic = null;
    this.pickups.forEach((p) => p.dispose());
    this.pickups = [];
    this.gotasCabina?.dispose();
    this.detalleCabina?.dispose();
    this.retrovisor?.dispose();
    this.cars.forEach((c) => c.dispose());
    this.cars = [];
    this.bicycles.forEach((b) => b.dispose());
    this.bicycles = [];
    this.bikeFence?.dispose();
    this.bikeFence = null;
    this.interaction.targets = [];

    const district = this.world.active;
    if (!district || !district.isWalkableAt) {
      console.warn('[Game] Distrito sin isWalkableAt');
      return;
    }

    const findValidSpawn = (exclude = null, minDist = 4) => {
      const TILE_SIZE = 2;
      const mapWidth = district.width ?? district.size ?? 32;
      const mapHeight = district.height ?? district.size ?? 32;
      for (let attempt = 0; attempt < 200; attempt++) {
        const tx = 3 + Math.floor(Math.random() * (mapWidth - 6));
        const tz = 3 + Math.floor(Math.random() * (mapHeight - 6));
        const x = tx * TILE_SIZE;
        const z = tz * TILE_SIZE;
        if (!district.isWalkableAt(x, z)) continue;
        if (district.isNearReserved?.(x, z)) continue;
        let tooClose = false;
        for (const other of [...this.pickups, ...this.cars]) {
          if (other === exclude) continue;
          if (other.position.distanceTo(new THREE.Vector3(x, 0, z)) < minDist) {
            tooClose = true; break;
          }
        }
        if (tooClose) continue;
        return new THREE.Vector3(x, 0, z);
      }
      return new THREE.Vector3(district.reserved?.spawn.x ?? 32, 0, district.reserved?.spawn.z ?? 32);
    };

    // ===== Basura =====
    const grid = district.getSpawnGrid ? district.getSpawnGrid() : [];
    for (let i = grid.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [grid[i], grid[j]] = [grid[j], grid[i]];
    }
    const desired = Math.round(14 * (district.populationScale ?? 1));
    const spawnPositions = spreadPickupPositions(grid, (district.width ?? district.size ?? 32) * 2, (district.height ?? district.size ?? 32) * 2);
    const pickupGround = district.getMovementGroundHeight?.bind(district) ?? district.getGroundHeight?.bind(district);
    const usedPositions = [];
    for (let i = 0; i < desired; i++) {
      let pos;
      if (usedPositions.length < grid.length) {
        pos = spawnPositions[usedPositions.length];
        usedPositions.push(pos);
      } else {
        pos = findValidSpawn();
      }
      const p = new Pickup(this.sceneMgr.scene, pos, { groundHeight: pickupGround });
      p.onRespawn = (pickup) => {
        // Reutilizar zonas de basura transitables; evita interiores de edificios.
        const available = grid.filter(point => [...this.pickups, ...this.cars].every(other =>
          other === pickup || point.distanceTo(other.position) >= 4));
        pickup.relocate(available.length ? available[Math.floor(Math.random() * available.length)] : pickup.position);
      };
      this.pickups.push(p);
      this.interaction.register(p);
    }

    distributeShelterLoot(this.pickups);
    // Canecas permanentes en puntos de basura separados de las bolsas y lugares reservados.
    const containerSpots = spawnPositions.filter(point => this.pickups.every(pickup => point.distanceTo(pickup.position) >= 4));
    for (const point of containerSpots.slice(0, 12)) {
      const position = point.clone();
      position.y = district.getGroundHeight?.(position.x, position.z) ?? 0;
      const container = new TrashContainer(this.sceneMgr.scene, position);
      this.pickups.push(container);
      this.interaction.register(container);
    }

    // ===== Autos (robar retrovisores) =====
    const carCount = Math.round(5 * (district.populationScale ?? 1));
    // parqueados junto al andén y alineados con la calle si el distrito lo sabe; si no, donde se pueda
    const parking = district.getParkingSpots?.() ?? [];
    for (let i = parking.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [parking[i], parking[j]] = [parking[j], parking[i]];
    }
    const placed = [];
    for (let i = 0; i < carCount; i++) {
      let spot = parking.find((p) => placed.every((q) => Math.hypot(p.x - q.x, p.z - q.z) > 8));
      if (spot) placed.push(spot);
      const pos = spot ? new THREE.Vector3(spot.x, 0, spot.z) : findValidSpawn(null, 6);
      const rot = spot ? spot.rot : Math.random() * Math.PI * 2;
      const car = new Car(this.sceneMgr.scene, pos, rot);
      // Cada modelo tiene su ancho: se aparta del andén lo que permita el paso de la buseta por el carril.
      if (spot) parkCar(car, spot);
      this.cars.push(car);
      this.interaction.register(car);
    }
    // Motos en batería contra el andén, solo donde no alcanzan el carril: la cola al andén y la trompa algo sesgada.
    this.parkedMotos?.removeFromParent();
    this.parkedMotos?.dispose();
    if (this._motoColliders) {
      const old = this._motoColliders;
      this.collisions.colliders = this.collisions.colliders.filter(entry => !old.has(entry));
      this.collisions.invalidateStaticIndex();
    }
    this._motoColliders = new Set();
    const lanes = [], lanePoint = new THREE.Vector3(), laneDirection = new THREE.Vector3();
    const motoRoutes = district.getTrafficRoutes?.() ?? [];
    for (const route of [...motoRoutes, ...(motoRoutes.alternatives ?? [])]) {
      for (let d = 0; d < route.length; d += 2) { route.sample(d, lanePoint, laneDirection); lanes.push(lanePoint.x, lanePoint.z); }
    }
    const clearOfLanes = (x, z, radius) => {
      for (let i = 0; i < lanes.length; i += 2) if ((lanes[i] - x) ** 2 + (lanes[i + 1] - z) ** 2 < radius * radius) return false;
      return true;
    };
    const motos = [], clusters = [];
    for (const spot of parking) {
      if (clusters.length >= 10) break;
      if (placed.some(q => Math.hypot(spot.x - q.x, spot.z - q.z) < 6) || clusters.some(q => Math.hypot(spot.x - q.x, spot.z - q.z) < 12)) continue;
      const alongZ = Math.abs(spot.rot - Math.PI / 2) < .01, side = Math.sign(alongZ ? spot.x - Math.round(spot.x / 2) * 2 : spot.z - Math.round(spot.z / 2) * 2);
      const curb = .6 - MOTO_SIZE.length / 2 - .12;
      if (!clearOfLanes(alongZ ? spot.x + side * curb : spot.x, alongZ ? spot.z : spot.z + side * curb, 2.2)) continue;
      clusters.push(spot);
      const count = 1 + (clusters.length * 7) % 3;
      for (let i = 0; i < count; i++) {
        const along = (i - (count - 1) / 2) * .95;
        const x = alongZ ? spot.x + side * curb : spot.x + along, z = alongZ ? spot.z + along : spot.z + side * curb;
        const tailToCurb = alongZ ? (side > 0 ? Math.PI : 0) : (side > 0 ? Math.PI / 2 : -Math.PI / 2);
        motos.push({ x, z, rot: tailToCurb + .22, seed: motos.length * 3 + clusters.length, group: clusters.length });
        const holder = new THREE.Object3D();
        holder.position.set(x, 0, z);
        this.collisions.add(holder, new THREE.Vector3(alongZ ? MOTO_SIZE.length * .8 : MOTO_SIZE.width, MOTO_SIZE.height, alongZ ? MOTO_SIZE.width : MOTO_SIZE.length * .8));
        this._motoColliders.add(this.collisions.colliders.at(-1));
      }
    }
    this.parkedMotos = motos.length ? makeParkedMotos(motos) : null;
    this._detalleMotos = this.parkedMotos ? prepararDetalleMotos(this.parkedMotos) : null;
    if (this.parkedMotos) this.sceneMgr.scene.add(this.parkedMotos);
    if (district.getTrafficRoutes) {
      this.traffic = new TrafficSystem(this.sceneMgr.scene, district.getTrafficRoutes(), { policeCount: 2 });
      this.traffic.jornada = this.jornada;
      this.traffic.setDensity(this.trafficDensity);
      // La flota diaria entra y sale con el reloj: el juego le da de alta el carro nuevo y de baja el que se va.
      this.traffic.onVehicleAdded = (car) => {
        this.interaction.register(car);
        this._contactVehicles?.push(car);
        car.setNight?.(this.clock.lightsOn, this.weather?.isRaining ?? false, this.weather?.weather === 'niebla');
      };
      this.traffic.onVehicleRemoved = (car) => {
        this.interaction.unregister(car);
        this.renderer.culling.unregister(car.group);
        const index = this._contactVehicles?.indexOf(car) ?? -1;
        if (index >= 0) this._contactVehicles.splice(index, 1);
      };
      this.traffic.setParkedCars(this.cars);
      this.traffic.setEnvironment({
        collisions: this.collisions,
        getGroundHeight: (x, z, y) => district.getMovementGroundHeight?.(x, z, y) ?? district.getGroundHeight?.(x, z) ?? 0,
        getWaterInfo: (x, z) => district.getWaterInfo?.(x, z)
      });
      for (const { car } of this.traffic.vehicles) this.interaction.register(car);
    }

    // ===== Puesto de venta =====
    this.sellPoint = new SellPoint(
      this.sceneMgr.scene,
      new THREE.Vector3(
        district.reserved?.sell.x ?? 44, 0,
        district.reserved?.sell.z ?? 16
      )
    );
    this.interaction.register(this.sellPoint);

    // ===== Dealer de sustancias =====
    this.dealer = new DrugDealer(
      this.sceneMgr.scene,
      new THREE.Vector3(
        district.reserved?.dealer?.x ?? 56, 0,
        district.reserved?.dealer?.z ?? 56
      )
    );
    this.interaction.register(this.dealer);
    // De noche le susurra a quien pasa cerca (voces/VocesDelMundo.js).
    if (this.audio?.vocesMundo) this.audio.vocesMundo.jibaro = this.dealer;

    // ===== La mesa =====
    this.craftingStation = new CraftingStation(
      this.sceneMgr.scene,
      new THREE.Vector3(
        district.reserved?.craft?.x ?? 8, 0,
        district.reserved?.craft?.z ?? 8
      )
    );
    this.interaction.register(this.craftingStation);

    // ===== Puesto de compras de bicicletas robadas =====
    if (district.reserved?.bikeFence) {
      const fencePos = new THREE.Vector3(district.reserved.bikeFence.x, 0, district.reserved.bikeFence.z);
      this.bikeFence = new BikeFence(this.sceneMgr.scene, fencePos);
      this.bikeFence.group.position.y = district.getGroundHeightUnder?.(this.bikeFence.group)
        ?? district.getGroundHeight?.(fencePos.x, fencePos.z) ?? 0;
      this.interaction.register(this.bikeFence);
    }

    // ===== Bicicletas en la ciudad =====
    const bikeCoords = [
      { x: (district.reserved?.comedor?.x ?? 60) + 2, z: (district.reserved?.comedor?.z ?? 66) - 3, r: 0 },
      { x: (district.reserved?.shop?.x ?? 68) + 3, z: (district.reserved?.shop?.z ?? 58) - 1, r: Math.PI / 2 },
      { x: (district.reserved?.sell?.x ?? 29) + 4, z: (district.reserved?.sell?.z ?? 68) - 2, r: -0.4 },
      { x: 50, z: 62, r: 0.8 },
      { x: 76, z: 46, r: -Math.PI / 2 }
    ];
    const vehicleGroundHeight = (x, z, y) => district.getMovementGroundHeight?.(x, z, y) ?? district.getGroundHeight?.(x, z);
    for (const b of bikeCoords) {
      const bPos = new THREE.Vector3(b.x, 0, b.z);
      const bike = new Bicycle(this.sceneMgr.scene, bPos, b.r, { locked: true, groundHeight: vehicleGroundHeight });
      this.bicycles.push(bike);
      this.interaction.register(bike);
    }

    // ===== Carreta de balineras de reciclaje =====
    this.cart = new Cart(this.sceneMgr.scene, new THREE.Vector3(25, 0, 31), { groundHeight: vehicleGroundHeight, collisions: this.collisions });
    this.interaction.register(this.cart);


    // ===== Cambuche (refugio por piezas) =====
    const bedX = district.reserved?.bed.x ?? 16;
    const bedZ = district.reserved?.bed.z ?? 44;
    this.cambuche = new Cambuche(
      this.sceneMgr.scene,
      new THREE.Vector3(bedX, 0, bedZ)
    );
    this.cambuche.group.position.y = district.getGroundHeightUnder?.(this.cambuche.group)
      ?? district.getGroundHeight?.(bedX, bedZ) ?? 0;
    this.cambuche.setBuilt(this.built);
    district.bindRainShelter?.(this.cambuche);
    this.cambuche.bindCollisions(this.collisions);
    this.interaction.register(this.cambuche);
    this.dog = new Dog(this.sceneMgr.scene, new THREE.Vector3(bedX + 2, 0, bedZ + 3));
    this.dog.cambuche = this.cambuche;
    this.dog.navigation = new CompanionNavigation(district, this.collisions);
    this.dog.resetNear(this.dog.position);
    this.interaction.register(this.dog);
    district.trafficPedestrians = [...(district.npcs ?? []), this.dog];
    // Pedir limosna requiere personas cerca; El Chato no cuenta.
    this.interaction.setPedestrians(district.npcs ?? []);
    if (this.traffic) this.roadRage?.setup(district, this.traffic, district.trafficPedestrians, { collisions: this.collisions });
    if (this.traffic) this.limpieza?.setup(district, this.traffic.routes, district.trafficPedestrians, { collisions: this.collisions });
    if (this.traffic) this.policeFoot?.setup(district, this.traffic, district.trafficPedestrians, { collisions: this.collisions });

    // ===== Tienda La Esquinita =====
    this.shop = new Shop(
      this.sceneMgr.scene,
      new THREE.Vector3(
        district.reserved?.shop?.x ?? 24, 0,
        district.reserved?.shop?.z ?? 28
      ),
      district.npcs
    );
    this.interaction.register(this.shop);

    // ===== Vendedores ambulantes del distrito (chazas, fritanga) y fogatas de El Cartucho =====
    for (const v of district.vendors ?? []) this.interaction.register(v);
    for (const fb of district.fireBarrels ?? []) this.interaction.register(fb);
    this.collisions.add(
      this.shop.group,
      new THREE.Vector3(2.4, 2, 1.5),
      new THREE.Vector3(0, 1, -0.7)
    );

    if (district.gasStation) this.mecanica = new MecanicaTaller(this.sceneMgr.scene, district.npcs);

    // ===== Comedor Comunitario =====
    if (district.reserved?.comedor) {
      const comPos = district.reserved.comedor;
      this.comedor = new ComedorComunitario(
        this.sceneMgr.scene,
        new THREE.Vector3(comPos.x, 0, comPos.z),
        district.npcs
      );
      this.comedor.group.position.y = district.getGroundHeightUnder?.(this.comedor.group)
        ?? district.getGroundHeight?.(comPos.x, comPos.z) ?? 0;
      this.interaction.register(this.comedor);
      this.collisions.add(
        this.comedor.group,
        new THREE.Vector3(3.2, 2.2, 2.2),
        new THREE.Vector3(0, 1.1, 0)
      );
    }
    district.bindRainCanopies?.(this.comedor, this.shop, this.sellPoint);
    this.plazaFavor?.bind(district.favorStall, this.comedor);
    if (district.favorStall && this.comedor) this.interaction.register(district.favorStall);
    this._spawnStreetLife(district);
  }

  /** Pilas públicas, hogar de paso y entradas al transporte: siempre en los mismos sitios. */
  _spawnStreetLife(district) {
    for (const prop of this._streetProps ?? []) prop.dispose();
    this._streetProps = [];
    const street = this.street;
    if (!street || !district?.tileTypeAt) return;
    const parks = (district.pigeonFlocks ?? []).map((flock) => flock.bounds).filter(Boolean);
    const places = streetLifePlaces(district, this.collisions, { parks });
    const ground = (x, z) => district.getGroundHeight?.(x, z) ?? 0;
    const add = (prop) => { this._streetProps.push(prop); this.interaction.register(prop); return prop; };
    street.pilas = places.pilas.map(({ x, z, previous }) => {
      const pila = add(new PilaPublica(this.sceneMgr.scene, new THREE.Vector3(x, ground(x, z), z)));
      pila.previous = previous;
      this.collisions.add(pila.group, pila.collider.size, pila.collider.offset);
      return pila;
    });
    street.hogar = places.hogar
      ? add(new HogarDePaso(this.sceneMgr.scene, new THREE.Vector3(places.hogar.x, ground(places.hogar.x, places.hogar.z), places.hogar.z), places.hogar.rot))
      : null;
    street.stops = places.transit.map((stop) => add(new TransitStop(this.sceneMgr.scene, new THREE.Vector3(stop.x, ground(stop.x, stop.z), stop.z), stop)));
    this._landmarks = null;
    this._poiCache = null;
  }

  /**
   * Lleva al jugador a otro sitio de la ciudad (el transporte): fundido a negro, reloj adelantado y El Chato
   * detrás, salvo que se haya quedado cuidando el cambuche. `to` trae x y z en metros.
   */
  relocatePlayer(to, { minutes = 0, fade = true, trip = null } = {}) {
    const district = this.world.active;
    this.player.melee?.terminarPausaImpacto();
    this.player.polvoGolpes?.limpiar();
    this.sangre?.limpiar();
    this.witnesses?.reset(); // quien llamaba o grababa se queda atrás
    const mover = () => {
      this.bench?.reset();
      // Un viaje interrumpido al subir o bajar no debe arrastrar al jugador ni a El Chato de vuelta al carro.
      if (this.carjack?.car || this.carjack?.transition) this.carjack.reset();
      const y = district?.getMovementGroundHeight?.(to.x, to.z, 0) ?? district?.getGroundHeight?.(to.x, to.z) ?? 0;
      this.player.position.set(to.x, y, to.z);
      this.player.root.position.copy(this.player.position);
      this.player.clearVehicleImpact?.();
      this.player.resetGrounding?.();
      if (minutes > 0) {
        this.clock.hour += minutes / 60;
        while (this.clock.hour >= 24) { this.clock.hour -= 24; this.clock.day += 1; }
      }
      if (this.dog?.isFriend && !this.dog.guarding) this.dog.resetNear(this.player.position);
      this.cameraRig._snap = true;
      this.cameraRig.follow(this.player.position, 0, this.collisions);
      this.interaction.currentTarget = null;
      this.interaction.currentTargetType = null;
      this.input.keys = {};
      this.input.endFrame();
      if (this.gps?.waypoint) this.setGpsWaypoint(this.gps.waypoint, { silent: true });
    };
    const veil = fade && typeof document !== 'undefined' ? document.getElementById('viaje-fundido') : null;
    if (trip) {
      // El pasaje y la llegada se aplican juntos. Omitir el trayecto o cerrar
      // la ventana durante la animación no cobra dos veces ni deshace el viaje.
      mover();
      if (veil && this.transitRide) this.transitRide.begin(trip, veil);
      else trip.onArrival();
      return;
    }
    if (!veil) { mover(); return; }
    veil.hidden = false;
    // Un cuadro después: de oculto a visible no hay transición.
    requestAnimationFrame(() => veil.classList.add('is-on'));
    this._traveling = true;
    setTimeout(() => {
      mover();
      veil.classList.remove('is-on');
      setTimeout(() => { veil.hidden = true; this._traveling = false; }, 500);
    }, 650);
  }

  _leerPartida() {
    try {
      return this.save?.load() ?? null;
    } catch (error) {
      console.warn('[Partida] No se pudo acceder al guardado.', error);
      return null;
    }
  }

  /** La población y el inventario se reconstruyen desde la misma lectura. */
  _loadIfSave(data = this._leerPartida()) {
    try {
      this._aplicarPartida(data);
      return Boolean(data);
    } catch (error) {
      console.warn('[Partida] Dañada: queda aparte y se empieza sin ella.', error);
      this.save.apartar();
      // Lo que alcanzó a aplicarse no sirve: se vuelve a cargar, ya sin ella.
      globalThis.location?.reload?.();
      return false;
    }
  }

  _aplicarPartida(data) {
    if (data) {
      this.stats.deserialize(data.stats);
      this.clock.deserialize(data.clock);
      this.jornada?.sincronizar(); // al cargar, la franja se toma tal cual, sin aviso
      this.inventory.deserialize(data.inventory ?? {});
      this.talents.deserialize(data.talents ?? {});
      this.diseases.deserialize(data.diseases ?? {});
      // Se recargó con el cartón del arresto o de la muerte abierto: lo que cuesta se paga aquí, una vez.
      if (data.castigo) this._aplicarCastigo(data.castigo);
      if (data.player) {
        // partidas de otro mapa: si la posición guardada no es transitable, vuelve al inicio
        const district = this.world.active;
        const position = district?.migrateSavedPosition?.(data.player.pos, data.worldLayoutVersion) ?? data.player.pos;
        const [px, , pz] = position;
        if (!district?.isWalkableAt || district.isWalkableAt(px, pz)) this.player.position.set(...position);
      }
      this.built = data.built ?? {};
      this.costal = !!data.costal;
      if (data.weapon && this.inventory.count(data.weapon) > 0) this.player.equipWeapon(data.weapon);
      this.cambuche?.setBuilt(this.built);
      if (data.look) this._applyLook(data.look);
      if (data.radio) {
        if (typeof data.radio.freq === 'number') this.radio.setFrequency(data.radio.freq);
        if (typeof data.radio.battery === 'number') this.radio.battery = data.radio.battery;
      }
      if (data.dog?.isFriend && this.dog) {
        this.dog.befriend();
        if (data.dog.cuida && this.built.base) this.dog.guard();
      }
      // La apariencia de la antigua mascota personalizable se conserva si la partida aún no tiene una.
      this.dog?.setLook(data.dog?.look ?? legacyPetLook() ?? DOG_DEFAULT_LOOK);
      if (data.cart && this.cart) {
        this.cart.loadState(data.cart, this.player, this.inventory);
      }
      if (data.gps && this.gps) {
        const waypoint = restorePilaWaypoint(data.gps, this.street?.pilas);
        this.setGpsWaypoint({ ...waypoint, name: RENAMED_PLACES[waypoint.name] ?? waypoint.name }, { silent: true });
      }
      if (data.lastComedorHour !== undefined) this.lastComedorHour = data.lastComedorHour;
      this.lastComedorTimestamp = Number.isFinite(data.lastComedorTimestamp) ? data.lastComedorTimestamp : null;
      this.ultimaSiesta = Number.isFinite(data.ultimaSiesta) ? data.ultimaSiesta : null; // las partidas viejas no lo traen
      this.street?.deserialize(data.street);
      this.limpieza?.loadSaveData?.(data.limpieza);
      this.policeFoot?.restoreRoster?.(data.policeRoster);
      this.roadRage?.restoreRoster?.(data.roadRageRoster);
      this.steal?.deserialize?.(data.robo); // la mano del robo; una partida vieja empieza de cero
      if (data.dailyMissions) this.dailyMissions?.deserialize(data.dailyMissions);
      else this.dailyMissions?.init(this.clock?.day ?? 1);
    } else {
      this.dailyMissions?.init(this.clock?.day ?? 1);
    }
    this.plazaFavor?.deserialize(data?.plazaFavor);
  }

  _escucharSucesosDeCombate() {
    this._eventosCombate = new AbortController();
    const opciones = { signal: this._eventosCombate.signal };
    const guardar = () => this._guardarTrasCombate();
    window.addEventListener('street-fight', ({ detail }) => {
      const otro = detail?.hits?.[0] ?? detail?.results?.[0]?.target;
      if (otro) this.dog?.watchFight?.(detail.attacker, otro);
      if (detail?.attacker === this.player && detail.results?.some(hit => hit.damage > 0)) guardar();
    }, opciones);
    window.addEventListener('npc-player-hit', ({ detail }) => {
      if (detail?.attacker) this.dog?.watchFight?.(detail.victim, detail.attacker);
      if (detail?.victim === this.player && detail.damage > 0 && detail.health > 0) guardar();
    }, opciones);
    window.addEventListener('vehicle-impact', ({ detail }) => this.dog?.watchCrash?.(detail), opciones);
    window.addEventListener('npc-death', ({ detail }) => {
      this.world.active?.recordNpcDeath?.(detail.victim);
      guardar();
    }, opciones);
    window.addEventListener('npc-emergency-call', ({ detail }) => {
      this.traffic?.respondToEmergency?.(detail);
      guardar();
    }, opciones);
    window.addEventListener('limpieza-outcome', guardar, opciones);
    window.addEventListener('population-changed', guardar, opciones);
    window.addEventListener('police-release', () => this._releaseGrab(), opciones);
  }

  _guardarTrasCombate() {
    if (this._loading || this._guardadoCombatePendiente) return;
    this._guardadoCombatePendiente = true;
    // El mismo impacto puede resolver una muerte, la reputación y el encuentro en llamadas sucesivas.
    queueMicrotask(() => {
      if (!this._guardadoCombatePendiente) return;
      this._guardadoCombatePendiente = false;
      this._save();
    });
  }

  _save() {
    this.save.save({
      stats: this.stats.serialize(),
      clock: this.clock.serialize(),
      inventory: this.inventory.serialize(),
      talents: this.talents.serialize(),
      diseases: this.diseases.serialize(),
      player: { pos: this.player.position.toArray() },
      worldLayoutVersion: this.world.active?.layoutVersion ?? 0,
      population: this.world.getPopulationSaveData?.() ?? this.world.active?.getPopulationSaveData?.(),
      limpieza: this.limpieza?.getSaveData?.(),
      policeRoster: this.policeFoot?.serializeRoster?.(),
      roadRageRoster: this.roadRage?.serializeRoster?.(),
      look: this.look,
      built: this.built,
      costal: this.costal,
      weapon: this.player.equippedWeapon,
      radio: this.radio ? { isOn: this.radio.isOn, freq: this.radio.frequency, battery: this.radio.battery } : null,
      dog: { isFriend: !!this.dog?.isFriend, look: this.dog?.look ?? null, cuida: !!this.dog?.guarding },
      cart: this.cart ? this.cart.saveState() : null,
      gps: this.gps?.serialize() ?? null,
      lastComedorHour: this.lastComedorHour,
      lastComedorTimestamp: this.lastComedorTimestamp,
      ultimaSiesta: this.ultimaSiesta,
      castigo: this._castigoPendiente ?? null,
      dailyMissions: this.dailyMissions?.serialize(),
      plazaFavor: this.plazaFavor?.serialize(),
      street: this.street?.serialize(),
      robo: this.steal?.serialize?.()
    });
  }

  /**
   * Dormir en el cambuche (requiere la base). De noche hasta las 6:00; de día, siesta de 3 h.
   * Con `hogar` se duerme en el hogar de paso: hasta las 6:00, sin robos y con lo que da una noche bajo techo.
   */
  sleep({ hogar = null } = {}) {
    if (this.isSleeping) return;
    // Con la tomba encima no se duerme, ni en el cambuche ni en el hogar: el menú lo dice con el botón apagado.
    if (this.traffic?.inPursuit) {
      window.dispatchEvent(new CustomEvent('sleep-fail', { detail: { reason: 'persecucion' } }));
      return;
    }
    if (!hogar && !this.built.base) {
      window.dispatchEvent(new CustomEvent('sleep-fail', { detail: { reason: 'nobase' } }));
      return;
    }
    const sinSiesta = hogar ? null : this.motivoSinSiesta();
    if (sinSiesta) {
      window.dispatchEvent(new CustomEvent('sleep-fail', { detail: sinSiesta }));
      return;
    }

    this.isSleeping = true;
    // Los que ya desistieron y vuelven caminando (o una patrulla que se devuelve) no quedan afuera: todos a su ronda.
    if (this.traffic?.vehicles?.some(vehicle => vehicle.police && vehicle.state === 'chase') || this.policeFoot?.active) this.traffic.endPursuit();
    if (this.steal?.minigameActive) this.steal._endMinigame(false, 'cancel');
    this.witnesses?.reset();
    this.substanceEffects?.end();
    this.psychosis?.clearInduced?.();
    this.rebusque?.cancelar();
    const night = this.clock.isNight || !!hogar;
    const hours = night
      ? (this.clock.hour >= 6 ? 24 - this.clock.hour + 6 : 6 - this.clock.hour)
      : 3;
    // En el hogar se duerme adentro: afuera, frente a la puerta, no queda nadie acostado.
    if (hogar) this.player.root.visible = false;
    window.dispatchEvent(new CustomEvent('sleep-start', { detail: { despierta: this.clock.hour + hours } }));
    this.dog?.restAt(this.player.position);
    this.player.stopSmoking?.();
    this.player.stopBasuco?.();
    this.player.settleForSleep?.(hogar ? null : this.cambuche?.sleepAnchor?.());
    this.player.playAction('dormir', 1.6);

    const factor = Math.min(1, hours / 8); // una siesta rinde menos
    this.clock.hour += hours;
    while (this.clock.hour >= 24) { this.clock.hour -= 24; this.clock.day += 1; }
    if (!night) this.ultimaSiesta = this.totalGameHours;

    const b = this.built;
    const st = this.stats;
    if (hogar) {
      this.street?.wakeAtHogar();
      this._save();
      setTimeout(() => {
        this.isSleeping = false;
        this.player.root.visible = true;
        if (this.player.action === 'dormir') {
          this.player.action = null;
          this.player.actionTimer = this.player.actionProgress = 0;
        }
        this.dog?.wake();
        window.dispatchEvent(new CustomEvent('sleep-end', { detail: { hours: Math.round(hours), hogar: true } }));
      }, 1200);
      return;
    }
    st.energia = Math.min(100, st.energia + (SLEEP.energia + (b.cama ? SLEEP.energiaCama : 0)) * factor);
    st.salud = Math.min(100, st.salud + (SLEEP.salud + (b.techo ? SLEEP.saludTecho : 0)) * factor);
    st.saludMental = Math.min(100, st.saludMental + (MENTAL_RESTORE_SLEEP + (b.fogon ? SLEEP.animoFogon : 0)) * factor);
    // El Chato y la vela rinden como el resto del sueño: una siesta da una parte.
    if (this.dog?.isFriend) st.saludMental = Math.min(100, st.saludMental + 15 * factor);
    st.vicio = b.vela
      ? Math.min(100, st.vicio + SLEEP.vicioVela * factor)
      : Math.max(0, st.vicio - WITHDRAWAL.vicioDormir * factor);
    if (!b.fogon) st.hambre = Math.max(0, st.hambre - SLEEP.hambreFogon * factor);

    // Sin paredes te pueden robar si duermes de noche; El Chato al lado, o cuidando el cambuche, espanta al ladrón.
    let robbed = null, caletaRobada = [];
    const cuidado = !!this.dog?.isFriend && (!!this.dog.guarding || this.dog.position.distanceTo(this.player.position) < 6);
    const intento = night && !b.paredes && Math.random() < SLEEP.roboProb;
    const espantado = intento && cuidado;
    if (intento && !cuidado) {
      const lost = Math.floor(st.dinero * SLEEP.roboDinero);
      st.dinero -= lost;
      for (const it of [...this.inventory.items]) {
        if (isForSale(ITEMS[it.id] ?? it, this.player.equippedWeapon)) this.inventory.remove(it.id, Math.ceil(it.qty * SLEEP.roboMaterial));
      }
      robbed = lost;
      // Sin paredes, a veces también dan con la caleta.
      caletaRobada = this.street?.caleta.robOnSleep() ?? [];
    }

    // Dormir sucio en un colchón de la calle puede pegar sarna.
    const sarna = this.diseases?.tryInfectWhileSleeping?.(st.higiene, this.interaction?.diseaseResistance?.() ?? 1);

    this._save();

    setTimeout(() => {
      this.isSleeping = false;
      this.player.finishShelterRest?.();
      // Despierta y se levanta: lo que quedaba de la acción no debe tenerlo acostado con el juego en marcha.
      if (this.player.action === 'dormir') {
        this.player.action = null;
        this.player.actionTimer = this.player.actionProgress = 0;
      }
      this.dog?.wake();
      window.dispatchEvent(new CustomEvent('sleep-end', { detail: { hours: Math.round(hours) } }));
      if (espantado) {
        window.dispatchEvent(new CustomEvent('toast', {
          detail: { text: 'El Chato espantó a un ladrón mientras dormía.', type: 'rare' }
        }));
      }
      if (robbed !== null) {
        window.dispatchEvent(new CustomEvent('toast', {
          detail: { text: `Me robaron mientras dormía (${cop(robbed)} y material). Unas paredes ayudarían.`, type: 'death' }
        }));
        if (caletaRobada.length) window.dispatchEvent(new CustomEvent('toast', {
          detail: { text: `También encontraron la caleta: se llevaron ${caletaRobada.map((l) => `${ITEMS[l.id]?.name ?? l.id} ×${l.qty}`).join(', ')}.`, type: 'death' }
        }));
      }
      if (sarna) {
        window.dispatchEvent(new CustomEvent('toast', {
          detail: { text: 'Dormí sucio y me pegó la sarna. La pomada la quita.', type: 'warn' }
        }));
      }
    }, 1200);
  }

  /** ¿Está el jugador a menos de `radius` m del cambuche? */
  _nearCambuche(radius) {
    const c = this.cambuche?.position;
    return !!c && Math.hypot(this.player.position.x - c.x, this.player.position.z - c.z) < radius;
  }

  /** Temblor leve, proporcional al daño recibido en un cuadro; el desgaste lento (hambre, frío) no alcanza el umbral. */
  _shakeOnDamage() {
    const salud = this.stats?.salud;
    if (!Number.isFinite(salud)) return 0;
    const lost = (this._saludVista ?? salud) - salud;
    this._saludVista = salud;
    if (lost < 2) return 0;
    // El mismo choque ya inclinó la cámara en la dirección de la colisión.
    if (this.carjack?.impulsoVista && (this.cameraRig?.mode === 'third-person' || this.cameraRig?.mode === 'driver')) return 0;
    // Un puño (~10) da ~0,4° y un atropello (~20), ~1°; el tope (~1,1°) sacude sin marear.
    const amount = Math.min(.5, .15 + lost / 60);
    this.cameraRig?.addTrauma?.(amount);
    return amount;
  }

  _onVehicleImpact({ speed, direction }) {
    // Dentro del carro robado los choques los resuelve CarjackSystem.
    if (this.carjack?.driving) return;
    if (this._deathPending || this.stats.salud <= 0 || (this._vehicleImpactCooldown ?? 0) > 0) return;
    const damage = Math.min(100, Math.max(4, Math.round(.6 * speed ** 2 + 1.5 * speed)));
    this.stats.salud = Math.max(0, this.stats.salud - damage);
    this.stats.energia = Math.max(0, this.stats.energia - damage * .25);
    this._vehicleImpactCooldown = 1.5;
    // Un atropello mortal corta el bucle antes del paso de temblor: se aplica aquí mismo.
    this._shakeOnDamage();
    this._syncVehicleColliders();
    const p = this.player.position;
    if (p) this.world?.active?.minds?.emit('choque', p.x, p.z, 20, Math.min(1, .45 + speed / 16), null, p.y);
    this.player.receiveVehicleImpact(direction, speed, { collisions: this.collisions });
    if (this.stats.salud === 0) this._deathCause = 'atropello';
    window.dispatchEvent(new CustomEvent('toast', {
      detail: { text: `Me atropelló un carro: −${damage} de salud.`, type: 'death' }
    }));
  }

  /**
   * La muerte se debe desde que la salud llega a 0, aunque el cartón espere (el cuerpo aún en el aire, el costal
   * abierto): la marca se guarda una sola vez. Si algo lo levanta antes del cartón, la partida deja de deberla.
   */
  _marcarMuerte() {
    if (this._deathPending || this._arrestPending) return;
    const muerto = this.stats.salud <= 0;
    if (muerto === (this._castigoPendiente === 'muerte')) return;
    this._castigoPendiente = muerto ? 'muerte' : null;
    this._save();
  }

  _handleDeath() {
    if (this._deathPending || this._arrestPending) return true;
    this._marcarMuerte();
    if (this.stats.salud > 0) return false;
    this.bench?.reset();
    this.player.melee?.cancel();
    if (this.carjack?.fisica && this.carjack.driving) this.carjack.reset();
    if (this.player.isRagdollActive) return false;

    this._deathPending = true;
    this.rebusque?.cancelar();
    if (this.steal?.minigameActive) this.steal._endMinigame(false, 'cancel');
    this.substanceEffects?.end();
    this.psychosis?.clearInduced?.();
    this.deathCount++;
    this.input.keys = {};
    this.input.endFrame();
    this.audio.updateSteps(false, false);
    this.audio.setPaused?.(true);
    if (this.interaction.boostActive) this.interaction._endBoost();
    const causa = this._deathCause ?? this.stats.danoPor;
    const salir = () => this._respawn();
    if (causa === 'limpieza') {
      const texto = recorteDeLimpieza(this.look, this._calleCercana());
      this.menu.open({
        title: tituloDeMuerte(causa, this.stats), ic: 'heart', dismissible: false, momento: 'recorte',
        render: () => ({
          body: cuerpoDeRecorte(texto),
          foot: [el('p', { class: 'momento__consecuencias', text: CONSECUENCIAS_RECORTE }), botonDeMuerte(salir)],
        }),
      });
    } else {
      const perdido = perdidoAlMorir(this.inventory?.items, ITEMS);
      this.menu.open({
        title: tituloDeMuerte(causa, this.stats), ic: 'heart', dismissible: false, momento: 'muerte',
        render: () => ({
          body: cuerpoDeMuerte({ perdido, consejo: consejoDeMuerte(causa, this.stats) }),
          foot: [botonDeMuerte(salir)],
        }),
      });
    }
    window.dispatchEvent(new CustomEvent('death'));
    return true;
  }

  /**
   * Un agente lo agarró del hombro: el jugador deja de responder al teclado y frena con su inercia mientras el agente lo
   * sostiene; el arresto llega enseguida. Por si no llega, se suelta solo.
   */
  _policeGrab() {
    if (this._arrestPending || this._deathPending || this.input.locked) return;
    this.input.locked = true;
    this._grabLock = setTimeout(() => this._releaseGrab(), 1000);
  }

  _releaseGrab() {
    if (!this._grabLock) return;
    clearTimeout(this._grabLock);
    this._grabLock = null;
    this.input.locked = false;
  }

  _policeArrest() {
    this._releaseGrab();
    if (this._arrestPending || this._deathPending || this.stats.salud <= 0) return;
    this._arrestPending = true;
    this.bench?.reset();
    this.player?.melee?.cancel();
    this.rebusque?.cancelar();
    this.carjack?.reset({ perdido: true });
    if (this.steal?.minigameActive) this.steal._endMinigame(false, 'cancel');
    this.input.keys = {};
    this.input.endFrame();
    this.audio.updateSteps(false, false);
    this.audio.setPaused?.(true);
    if (this.interaction.boostActive) this.interaction._endBoost();
    const titular = titularDeArresto(this.look, this._calleCercana());
    const perdido = perdidoEnArresto(this.stats.dinero, this.inventory?.items, ITEMS);
    let plana = null;
    this.menu.open({
      title: 'Te atrapó la Policía', ic: 'alert', dismissible: false, momento: 'plana',
      onClose: () => plana?.soltar(),
      render: () => {
        plana ??= new PrimeraPlana({
          titular, perdido, pie: pieDeFoto(this.look), suelta: sueltaDeArresto(this.look),
        });
        return {
          body: plana.nodo,
          foot: [plana.cuenta, el('button', { type: 'button', class: 'cinta cinta--verbo', onclick: () => this._finishArrest() }, 'Continuar')],
        };
      },
    });
    plana?.puesta();
    // El último cuadro, una sola vez: se copia justo después de dibujarlo.
    this._trasRender = () => {
      const foto = tomarFoto({ renderer: this.renderer, scene: this.sceneMgr.scene, jugador: this.player, collisions: this.collisions });
      plana?.capturar(foto?.calle ?? this.canvas, foto?.camara ?? this.cameraRig?.camera, this.player, foto?.figura);
    };
    this._nextPausedRender = 0;
    this._castigoPendiente = 'arresto';
    this._save();
  }

  /** La vía más cercana donde está el jugador, como se dice en la calle. */
  _calleCercana() {
    const district = this.world?.active;
    const { x, z } = this.player?.position ?? { x: 0, z: 0 };
    const esCalzada = district?.tileTypeAt
      ? (px, pz) => district.tileTypeAt(Math.round(px / TILE_SIZE), Math.round(pz / TILE_SIZE)) === 'road'
      : null;
    return calleCercana(x, z, streetLabels(TILE_SIZE), esCalzada);
  }

  _randomWalkablePosition() {
    const district = this.world.active;
    const fallback = district?.reserved?.respawn ?? district?.reserved?.spawn ?? { x: 32, z: 32 };
    // Andenes, plazas y parques lejos de los sitios reservados del barrio.
    const grid = district?.getSpawnGrid?.() ?? [];
    const spot = grid.length ? grid[Math.floor(Math.random() * grid.length)] : fallback;
    const y = district?.getMovementGroundHeight?.(spot.x, spot.z, 0)
      ?? district?.getGroundHeight?.(spot.x, spot.z) ?? 0;
    return new THREE.Vector3(spot.x, y, spot.z);
  }

  /** Muerte y arresto comparten la limpieza de acciones, agua y persecuciones. */
  _resetAfterRelocation() {
    this.bench?.reset();
    if (this.hud?._dealerOpen) this.hud.toggleDealerPanel();
    this.player.stopSmoking?.();
    this.player.stopBasuco?.();
    this.player.polvoGolpes?.limpiar();
    this.sangre?.limpiar();
    this.player.clearVehicleImpact?.();
    this.player.resetGrounding?.();
    this.player.action = null;
    this.player.actionTimer = this.player.actionProgress = 0;
    this.waterEffects?.reset();
    this.player.clothingMoisture?.reset();
    this.player._nextSplash = 0;
    this.estelasLlantas?.reset();
    this.aguaLlantas?.reset();
    this.rastrosChoque?.reset();
    this.huellasFrenada?.reset();
    this.audio?.actualizarDerrape?.(0);
    this._swimSoundTimer = 0;
    this.traffic?.endPursuit?.();
    this.carjack?.reset();
    this.roadRage?.reset();
    this.limpieza?.reset();
    this.momentos?.reset();
    this.street?.reset();
    this.witnesses?.reset();
    this.substanceEffects?.end();
    this.psychosis?.clearInduced?.();
    if (this.steal) {
      this.steal._endMinigame?.(false, 'cancel');
      this.steal.targetNpc = null;
      this.steal.buscado = 0;
    }
    this._vehicleImpactCooldown = 1.5;
  }

  /**
   * Lo que cuesta caer preso (el costal y la plata) o morir (la mitad de las filas del costal; vuelve con las
   * necesidades en 60 y sin enfermedades). Al seguir desde el cartón, o al cargar una partida guardada con él abierto.
   */
  _aplicarCastigo(castigo) {
    if (castigo === 'arresto') {
      this.inventory.clear();
      this.stats.dinero = 0;
    } else if (castigo === 'muerte') {
      const half = Math.floor(this.inventory.items.length / 2);
      for (let i = 0; i < half; i++) {
        const it = this.inventory.items[0];
        if (it) this.inventory.remove(it.id, it.qty);
      }
      // Recuperar todas las necesidades evita seguir recibiendo daño al reaparecer.
      for (const need of NEEDS) this.stats[need] = Math.max(60, this.stats[need]);
      this.diseases.cureAll();
    }
  }

  _finishArrest() {
    if (!this._arrestPending) return;
    this._aplicarCastigo('arresto');
    const pos = this._randomWalkablePosition();
    this.player.position.copy(pos);
    this.player.root.position.copy(this.player.position);
    this._resetAfterRelocation();
    if (this.dog?.isFriend && !this.dog.guarding) { this.dog.wake(); this.dog.resetNear(this.player.position); }
    this.cameraRig._snap = true;
    this.cameraRig.follow(this.player.position, 0, this.collisions);
    this.interaction.currentTarget = null;
    this.interaction.currentTargetType = null;
    this.input.keys = {};
    this.input.endFrame();
    this._arrestPending = false;
    this.menu.close();
    this._castigoPendiente = null;
    this._save();
  }

  _respawn() {
    if (!this._deathPending) return;
    this._aplicarCastigo('muerte');
    this.psychosis?.dispose?.();
    this.poopSystem?.activeProjectiles?.forEach?.(p => p.dispose?.());
    if (this.poopSystem) this.poopSystem.activeProjectiles = [];

    const district = this.world.active;
    if (district?.reserved) {
      const spawn = district.reserved.respawn ?? { x: district.reserved.bed.x, z: district.reserved.bed.z + 2 };
      const y = district.getMovementGroundHeight?.(spawn.x, spawn.z, 0)
        ?? district.getGroundHeight?.(spawn.x, spawn.z) ?? 0;
      this.player.position.set(spawn.x, y, spawn.z);
    }
    this.player.root.position.copy(this.player.position);
    this._resetAfterRelocation();
    if (this.dog?.isFriend && !this.dog.guarding) { this.dog.wake(); this.dog.resetNear(this.player.position); }
    this._vehicleImpactCooldown = 1.5;
    if (this._deathCause === 'limpieza') this.momentos?.guardarConsejoDeCamioneta();
    this._deathCause = null;
    this.stats.danoPor = null;
    this.cameraRig._snap = true;
    this.cameraRig.follow(this.player.position, 0, this.collisions);
    this.interaction.currentTarget = null;
    this.interaction.currentTargetType = null;
    this.input.keys = {};
    this.input.endFrame();
    this._deathPending = false;
    this.menu.close();
    this._castigoPendiente = null;
    this._save();
  }

  _syncVehicleColliders() {
    if (!this.collisions?.setVehicles) return;
    const cars = [...(this.cars ?? [])];
    for (const vehicle of this.traffic?.vehicles ?? []) cars.push(vehicle.car);
    this.collisions.setVehicles(cars, this.world.active?.busServices ?? this.world.active?.busService);
  }

  _conversationContextFor(playerOnFoot) {
    const context = this._conversationContext ??= {
      sitioCerca: (place, { x, y, z }) => {
        if (place === 'paradero') return x >= TERMINAL.x0 && x <= TERMINAL.x1 && z >= TERMINAL.z0 && z <= TERMINAL.z1 + 8;
        if (place === 'mercado') {
          const reach = 8;
          return x >= MARKET.x0 * TILE_SIZE - reach && x <= MARKET.x1 * TILE_SIZE + reach
            && z >= MARKET.z0 * TILE_SIZE - reach && z <= MARKET.z1 * TILE_SIZE + reach;
        }
        if (place === 'parque' || place === 'cartucho') return zonaDe(this.world.active, x, z) === place;
        const dog = this.dog?.position;
        return place === 'perro' && !!dog && Math.hypot(x - dog.x, y - dog.y, z - dog.z) <= 8;
      }
    };
    context.lluvia = !!this.weather?.isRaining;
    context.noche = this.clock.isNight;
    context.jugador = playerOnFoot;
    return context;
  }

  _pasoDeSimulacion(intervalo) {
    const dt = Math.min(intervalo, .1);
    const taller = this.carjack?.taller;
    if (taller?.tecla && (this.input?.focusLostThisFrame || this.isSleeping || globalThis.document?.hidden || this.paused)) taller.cancelar();
    const combate = this.player?.melee;
    if (combate?.active && (this.isSleeping || globalThis.document?.hidden || this.paused)) {
      combate.terminarPausaImpacto();
    } else if (combate?.pausaImpacto > 0) {
      const fueraDeSimulacion = intervalo - dt;
      if (fueraDeSimulacion >= combate.pausaImpacto) combate.terminarPausaImpacto();
      else if (fueraDeSimulacion > 0) combate.descontarPausa(fueraDeSimulacion, this.player);
    }
    return dt;
  }

  _actualizarZona(dt) {
    const { position, polvoGolpes } = this.player;
    if (this.zonaAviso?.update(dt, this.world.active, position.x, position.z)) {
      polvoGolpes?.limpiar();
    }
    polvoGolpes?.update(dt);
    this.sangre?.update(dt);
  }

  _loop = (stamp) => {
    if (!this._running) return;
    requestAnimationFrame(this._loop);

    const now = performance.now();
    // El intervalo entre cuadros se mide con el sello de rAF: el reloj al entrar aquí oscila y cuenta como lentitud lo que no lo es.
    this._frameStamp = stamp ?? now;
    const dt = this._pasoDeSimulacion((now - this._lastTime) / 1000);
    this._lastTime = now;

    this.radio?.setPaused(!!(this.isSleeping || globalThis.document?.hidden || (this.paused && !this._radioModalOpen)));
    if (this.photoMode?.active && !globalThis.document?.hidden) {
      this.audio.setPaused(true);
      this.audio.updateSteps(false, false);
      this.performanceHUD.metrics.sample(now, false);
      this.renderer.resolution.resetWindow();
      this.photoMode.update(dt);
      this._renderFrame(now, false);
      this.input.endFrame();
      return;
    }
    if (this.isSleeping || this.paused || globalThis.document?.hidden) {
      // La tienda del Dealer pausa la simulación, así que InteractionSystem ya no oye Q ni E.
      if (this.hud._dealerOpen && (this.input.consumePress('KeyE') || this.input.consumePress('KeyQ'))) this.hud.toggleDealerPanel();
      this.cameraRig.releaseControls();
      this.audio.setPaused(true);
      this.audio.updateSteps(false, false);
      // El mundo inmóvil detrás de un panel no necesita renderizar a la frecuencia
      // del monitor. Una pestaña oculta no envía trabajo a la GPU.
      this.performanceHUD.metrics.sample(now, false);
      this.renderer.resolution.resetWindow();
      if (this.transitRide?.active) {
        this.transitRide.update(dt);
        this.input.endFrame();
        return;
      }
      // Dormir sí se ve: el cuerpo se acuesta aunque la simulación esté quieta.
      if (this.isSleeping && !globalThis.document?.hidden) this.player.updateSleepPose?.(dt);
      // Detrás de una página entera no hay nada que ver.
      const tapado = this.menu?.opaco && !this._trasRender;
      if (!globalThis.document?.hidden && !tapado && (this.isSleeping || now >= (this._nextPausedRender ?? 0))) {
        const serving = this.comedor?.serving && this.menu?.counter === this.comedor;
        this._nextPausedRender = now + 1000 / (serving ? 30 : 15);
        this._renderFrame(now, false);
      }
      this.input.endFrame();
      return;
    }
    // Los mandos del primer cuadro tras cerrar un panel ya pueden producir
    // sonido. Esperar al final del cuadro se comía el primer pito o golpe.
    if (!this.audio.vocesMundo?.jibaroAbierto) this.audio.setPaused?.(false);
    this.momentos?.update(dt, this.player, this.stats, this.clock);
    this._actualizarZona(dt);
    // Deja ver el lanzamiento y la caída antes de abrir la recuperación fatal.
    if (this.stats.salud <= 0 && this.player.isRagdollActive) {
      if (this.steal?.minigameActive) this.steal._endMinigame(false, 'cancel');
      this._syncVehicleColliders();
      this.player.update(dt, this.cameraRig.camera, this.collisions);
      this.world.update(dt, this.player.position, this.cameraRig.camera, this.traffic?.vehicles ?? []);
      this.traffic?.update(dt, { pedestrians: this.world.active?.trafficPedestrians ?? this.world.active?.npcs ?? [], camera: this.cameraRig.camera, hour: this.clock.hour });
      this.cameraRig.follow(this.player.position, dt, this.collisions);
      this.audio.updateSteps(false, false);
      this.audio.updateWorld(dt, this.player.position, this.cameraRig.camera, this.traffic?.vehicles ?? [], this.world.active?.busServices ?? this.world.active?.busService, this.world.active?.npcs ?? [], this._conversationContextFor(false));
      this.audio.setRaining(!!this.weather?.isRaining);
      this._handleDeath();
      this._renderFrame(now, false); this.input.endFrame();
      return;
    }
    if (this._handleDeath()) return;

    this.profiler?.beginFrame();
    // 1. Tiempo
    this._vehicleImpactCooldown = Math.max(0, (this._vehicleImpactCooldown ?? 0) - dt);
    this.clock.update(dt);
    this.jornada?.update();
    this.time.update(dt, this.clock);
    this.dailyMissions?.update(dt, this.clock);

    // 2. Día/noche: sol, luna, nubes y clima de Bogotá; la luz sigue al jugador (sombras nítidas)
    this.sceneMgr.setTimeOfDay(this.clock.hour, this.weather, this.clock.day);
    this.sceneMgr.followTarget(this.player.position, this.clock.hour);
    this.sceneMgr.update(dt);
    const isNight = this.clock.isNight;
    const isRainingNow = this.weather?.isRaining ?? false;
    const lights = this.clock.lightsOn, foggy = this.weather?.weather === 'niebla';
    if (this._wasNight !== isNight || this._wasRaining !== isRainingNow || this._wasLights !== lights || this._wasFoggy !== foggy) {
      this._wasNight = isNight;
      this._wasRaining = isRainingNow;
      this._wasLights = lights;
      this._wasFoggy = foggy;
      this.world.active?.setNightMode?.(lights);
      this.cambuche?.setNight(lights);
      this.dealer?.setNight(isNight);
      for (const car of this.cars) car.setNight?.(lights, isRainingNow, foggy);
      if (this.traffic) {
        for (const v of this.traffic.vehicles) v.car?.setNight?.(lights, isRainingNow, foggy);
      }
      if (typeof document !== 'undefined') {
        document.body?.classList?.toggle('night-mode', isNight);
      }
    }

    // 3. Jugador
    this.cameraRig.updateControls(dt, this.input);
    // Actualiza el rumbo antes de calcular WASD en relación con la cámara.
    this.cameraRig.prepareMovement();
    const previousX = this.player.position.x, previousZ = this.player.position.z;
    const wasOnFoot = this.player.isGrounded && !this.player.ridingBike && !this.player.inWater;
    this._syncVehicleColliders?.();
    // Robo de carros: mientras maneja, el carro reemplaza el movimiento a pie.
    const driving = this._updateCarjack(dt);
    const seating = !driving && this.bench?.update(dt);
    if (!driving && !seating) this._updatePlayerMovement(dt);
    else if (this.player.melee?.active) this.player.melee.cancel();
    this.waterEffects?.update(dt, this.player, driving ? null : this.player.waterFrame);
    this._swimSoundTimer = Math.max(0, (this._swimSoundTimer ?? 0) - dt);
    const entrada = this.player.waterFrame?.entered;
    if (!driving && (entrada || (this.player.isSwimming && this.player.speed > .3 && this._swimSoundTimer === 0))) {
      this.audio.playWaterSplash?.(entrada ? this.player.waterFrame.entryIntensity : .16);
      this._swimSoundTimer = this.input.isRunning ? .65 : .95;
    }
    this.profiler?.mark?.('jugadorCamaraColisiones');

    // 4. Stats
    const aCubierto = !!this.weather?.isRaining && alResguardo(this.player, this.world.active);
    mojarRopa(dt, this.player, this.weather, aCubierto);
    this.stats.update(dt, this.player, this.diseases, this.clock, this.talents, this.weather, aCubierto);
    this.radio?.update(dt, this.stats, this.dog);
    if (this._handleDeath()) return;

    // 4b. Aplicar bono de peso por talentos
    const maxWeightBonus = this.talents.getEffect('maxWeightBonus', 0);
    const cartBonus = (this.cart?.isAttached) ? this.cart.capacityBonus : 0;
    this.inventory.maxWeight = INVENTORY_MAX_WEIGHT + maxWeightBonus + (this.costal ? COSTAL_BONUS : 0) + cartBonus;
    this.player.load = this.inventory.totalWeight / this.inventory.maxWeight;

    // 5. Debuff por salud mental baja (el desgaste se calcula en StatsSystem).
    if (this.stats.saludMental < MENTAL_LOW_THRESHOLD) {
      this.player.speedMult = 0.6;
    } else {
      this.player.speedMult = 1;
    }

    // 6. Enfermedades
    this.diseases.update(dt);

    // 7. Interacción (basura, autos, recicladora, tienda, cambuche, dealer)
    if (!this.player.isStunned && !driving) {
      // Los temporizadores y la selección de basura terminan normalmente al entrar;
      // nadar no permite comerciar ni iniciar acciones terrestres bajo el agua.
      const controls = this.player.isSwimming
        ? (this._waterInput ??= { consumePress: () => false, isDown: () => false }) : this.input;
      this.interaction.update(dt, controls, this.clock);
      if (this.player.isSwimming) this.interaction.currentTarget = this.interaction.currentTargetType = null;
    }
    this.street?.update(dt);
    this.witnesses?.update(dt);
    this.rebusque?.update(dt);
    // Al volante no sale el aviso del rebusque, como ningún otro aviso de a pie.
    const inSeat = seating || this.bench?.active;
    this.interaction.rebusquePrompt = driving || inSeat ? null : this.rebusque?.prompt ?? null;
    this.rebusqueVisual?.update();
    if (!this.player.isSwimming && !driving) this.steal?.update(dt);
    else if (this.steal?.minigameActive) this.steal._endMinigame(false, 'cancel');
    this.interaction.carjackPrompt = driving || inSeat ? null : this.carjack?.prompt ?? null;
    // Al volante no queda ningún aviso de a pie (el retrovisor, el bolsillo) colgando de antes de subirse.
    if (driving) this.interaction.currentTarget = this.interaction.currentTargetType = this.interaction.stealPrompt = null;
    if (this._handleDeath()) return;

    // 7b. Mecánica de popó y lanzamiento a peatones
    if (!this.player.isStunned && !this.player.isSwimming && !driving && !inSeat && this.input.consumePress('KeyX')) {
      const hasPoop = this.inventory.count('popo') > 0;
      if (hasPoop) {
        this.poopSystem.throwPoop(this.player, this.cameraRig);
      } else {
        this.poopSystem.poop(this.player);
      }
    }
    if (!this.player.isStunned && !this.player.isSwimming && !driving && !inSeat && this.input.consumePress('KeyZ')) {
      this.poopSystem.poop(this.player);
    }
    this.poopSystem.update(dt);

    // 7c. Sistema de abstinencia, alucinaciones y psicosis inducida

    // 8. Mundo
    // La visibilidad de edificios usa la cámara del mismo cuadro.
    this.seguirConCamara(dt, this.player.speed, this.input.isRunning, this.player.movement);
    this.psychosis.update(dt, this.cameraRig);
    this.randomHallucinations?.update(dt, this.player, this.cameraRig, this.clock, this.stats);
    this.substanceEffects?.update(dt);
    this.profiler?.mark('sistemas');
    // Los peatones se tapan la nariz si el jugador huele mal.
    if (this.world.active) {
      const district = this.world.active;
      district.playerHygiene = this.stats.higiene;
      district.playerFeet = this.bench?.feet ?? null;
      district.playerBench = this.bench?.seat ??
        (this.interaction?.currentTargetType === 'bench' ? this.bench?.offered : null);
    }
    this.world.update(dt, this.player.position, this.cameraRig.camera, this.traffic?.vehicles ?? [], this.carjack);
    actualizarFrases(this.cameraRig.camera, this.player.position, now);
    this.profiler?.mark('mundoNPC');
    this.traffic?.update(dt, { player: this.player.position, pedestrians: this.world.active?.trafficPedestrians ?? this.world.active?.npcs ?? [], onPlayerHit: this._onVehicleImpact, camera: this.cameraRig.camera, hour: this.clock.hour });
    this.policeFoot?.update(dt, { camera: this.cameraRig.camera });
    this.roadRage?.update(dt, { camera: this.cameraRig.camera });
    this.limpieza?.update(dt, {
      isNight: this.clock.isNight,
      canChase: !this.isSleeping,
      // en el cambuche no llegan: es lo único que el jugador tiene seguro
      allowSpawn: !this.isSleeping && !this._nearCambuche(15),
      camera: this.cameraRig.camera
    });
    this.profiler?.mark('trafico');
    if (this._handleDeath()) return;

    this.weather?.update(dt, this.player.position, this.world.active, this.clock);
    this.estelasLlantas?.update(dt, this);
    this.aguaLlantas?.update(dt, this);
    this.rastrosChoque?.update(dt, this.world.active, this.weather?.wind);
    const derrape = this.huellasFrenada?.update(dt, this.carjack) ?? 0;
    this.audio.actualizarDerrape?.(derrape);
    this.world.active?.streetPuddles?.updateFootfalls(this.player, wasOnFoot && !driving);
    streetWetness.value = this.weather?.wetness ?? 0;
    mojarCarton(streetWetness.value);
    this.audio.setRainLevel?.(this.weather?.isRaining ? this.weather.rainIntensity : 0, this.weather?.wetness ?? 0,
      aCubierto ? (this.player.atWheel ? 1 : .65) : 0, dt);

    // 9. Entidades
    this._updatePickups(dt);
    // Los contornos del suelo anuncian acciones a pie. Un choque al volante
    // no debe encender el aviso de los estacionados alrededor.
    for (const c of this.cars) c.update(dt, driving || this.carjack._isOwn(c) ? null : this.player.position);
    for (const b of this.bicycles) b.update(dt, this.player, this.audio);
    this.player.updateBicyclePose();
    for (const { car } of this.traffic?.vehicles ?? []) car.update(dt);
    this.cambuche?.update(dt, this.player);
    this.dealer?.update(dt);
    if (this.dog) this.dog.cambucheCerca = !!this.built.base && this._nearCambuche(DOG_GUARD_RANGE);
    this.dog?.update(dt, this.player.position, this.pickups, this.world.active?.npcs ?? [],
      { patrols: this.traffic?.vehicles ?? [], wanted: this.steal?.buscado ?? 0, carjack: this.carjack,
        bench: this.bench?.resting ? this.bench.seat : null });
    this.cart?.update(dt, this.player, this.audio);
    this.player.updateCartPose(this.cart);

    // 10. Audio
    const moving = !this.player.isStunned && !driving && (inSeat ? this.player.speed > .25 :
      this.input.axis.x !== 0 || this.input.axis.z !== 0 || Math.hypot(this.player.position.x - previousX, this.player.position.z - previousZ) > .001);
    const isRaining = !!this.weather?.isRaining;
    // El carro robado suena como uno más del tráfico mientras se maneja.
    let audibles = this.traffic?.vehicles ?? [];
    if (this.carjack?.audioEntry) {
      const list = this._audibles ??= [];
      list.length = 0;
      for (const vehicle of audibles) list.push(vehicle);
      list.push(this.carjack.audioEntry);
      audibles = list;
    }
    this.audio.updateWorld?.(dt, this.player.position, this.cameraRig.camera, audibles, this.world.active?.busServices ?? this.world.active?.busService, this.world.active?.npcs ?? [], this._conversationContextFor(!driving && !this.player.isSwimming));
    this.audio.setRaining?.(isRaining);
    // Al vadear se pisa el fondo. Al nadar, en bicicleta y en el aire no caen pasos.
    const travelled = driving || this.player.isGrounded === false || this.player.isSwimming || this.player.ridingBike
      ? 0 : Math.hypot(this.player.position.x - previousX, this.player.position.z - previousZ);
    this.audio.updateSteps(moving, this.player.state === 'run', undefined, isRaining, travelled, dt, this.player);
    this.audio.updateBoost(this.interaction.boostActive);
    this.overlays?.update?.(dt, this.weather, this.stats, this.psychosis);
    this.profiler?.mark?.('entidadesClimaAudio');

    // 12. Render
    this._renderFrame(now, true);
    this.profiler?.mark('envioRenderLucesCulling');

    const routeChange = this.gps?.update(this.player.position, now);
    if (routeChange === 'replanned' || routeChange === 'arrived') this._syncGpsBeacon();
    if (routeChange === 'arrived') {
      const { name } = this.gps.lastArrival;
      window.dispatchEvent(new CustomEvent('toast', { detail: { text: `Llegué a ${nombreALaVista(name)}`, type: 'info' } }));
    }
    this.gpsBeacon?.update(dt, this.player.position);
    this.minimap?.update(this.player.position, this._cameraYaw(), this._getPOIs(now), now,
      { gps: this.gps, needs: this._needs, running: this.input.isRunning && (this.input.axis.x !== 0 || this.input.axis.z !== 0) });

    // 12b. La cámara acusa cada golpe que baja la salud de una vez (atropellos, puños, varillas).
    this._shakeOnDamage();

    // 13. UI
    this.hud.setMovementState?.(this.player);
    this.hud.update(
      this.stats, this.clock, this.interaction, this.inventory,
      this.diseases, this.talents, this.crafting, dt
    );

    // 15. Fin de frame
    this.input.endFrame();
    this.profiler?.mark('interfaz');
    this.profiler?.endFrame();
  };

  getPerformanceReport() {
    return {
      cpu: this.profiler.report(), frames: this.performanceHUD.metrics.recentStats(),
      graphics: { selected: this.renderer.quality, effective: this.renderer.effectiveQuality,
        pixelRatio: this.renderer.instance.getPixelRatio(), ...this.renderer.instance.info.render },
      breakdown: renderBreakdown(this)
    };
  }

  /** Las bolsas siguen funcionando lejos; el límite de dibujo solo existe en calidad baja. */
  _updatePickups(dt) {
    const farDetail = this.world.active?.farDetailDistance ?? Infinity;
    for (const p of this.pickups) { p.update(dt); p.limitDrawDistance(this.player.position, farDetail); }
  }

  _renderFrame(now, active) {
    const quality = this.renderer.effectiveQuality;
    if (this._effectiveQuality !== quality) {
      this._effectiveQuality = quality;
      this.sceneMgr.setQuality(quality);
      this.weather?.setQuality(quality);
      this.cameraRig.setQuality?.(quality);
      if (this.world.active) {
        this.world.active.animationBudget = GRAPHICS_PROFILES[quality].animationBudget;
        this.world.active.farDetailFog = GRAPHICS_PROFILES[quality].farDetailFog ?? 0;
        this.world.active.graphicsQuality = quality;
      }
      this.world.active?.setWetness?.(this.weather?.wetness ?? 0);
    }
    const elapsed = this._lastRenderTime === undefined ? 0 : (now - this._lastRenderTime) / 1000;
    this._lastRenderTime = now;
    const visual = this.carjack?.posicionVisual, carro = this.carjack?.car;
    const rumboVisual = this.carjack?.rumboVisual;
    if (visual && (!visual.equals(carro.position) || rumboVisual !== carro.group.rotation.y)) {
      // Las luces, la sombra y todas las piezas del carro se dibujan en la pose que sigue la cámara.
      const { x, y, z } = carro.position, rumbo = carro.group.rotation.y;
      const modelo = carro.vehicle?.group, alturaModelo = modelo?.position.y, alturaVisual = this.carjack.alturaVisualModelo;
      try {
        carro.position.copy(visual);
        carro.group.rotation.y = rumboVisual;
        if (alturaVisual != null) modelo.position.y = alturaVisual;
        this._dibujarEscena(elapsed, quality, active, visual);
      } finally {
        carro.position.set(x, y, z);
        carro.group.rotation.y = rumbo;
        if (alturaVisual != null) modelo.position.y = alturaModelo;
        carro.group.updateMatrixWorld?.();
      }
    } else {
      this._dibujarEscena(elapsed, quality, active, this.player.position);
    }
    if (this._trasRender) { const copiar = this._trasRender; this._trasRender = null; copiar(); }
    this.substanceEffects?.afterRender(this.cameraRig.camera);
    if (this.performanceHUD.update(this._frameStamp ?? now, this.player.position, this.renderer, active, this.localLights)) {
      this.renderer.adaptResolution(this.performanceHUD.metrics.frameMs, performance.now() - now);
    } else this.renderer.resolution.resetWindow();
  }

  _dibujarEscena(elapsed, quality, active, foco) {
    const carro = this.carjack?.car ?? this.carjack?.transition?.car;
    (this._antenasJugador ??= new AntenasJugador()).actualizar(carro, this.world.active);
    this.gotasCabina?.update(active ? elapsed : 0, this);
    this.detalleCabina?.update(this);
    const mirrors = this.retrovisor?.update(active ? elapsed : 0, this.carjack, this.cameraRig);
    let camera = this.cameraRig.camera;
    const counter = this.menu?.counter;
    if (counter && (counter === this.shop || counter === this.comedor)) {
      const panel = this.menu.panel?.getBoundingClientRect();
      const occupied = panel && panel.right / window.innerWidth;
      if (occupied > 0 && occupied <= .6) {
        camera = (this._counterCamera ??= new CounterCamera()).shot(counter.position, camera.aspect, occupied, counter.kind);
      }
    }
    this.shop?.update?.(elapsed, this.player.position, camera, active, this.menu);
    this.comedor?.update?.(elapsed, this.player.position, camera, active, this.menu);
    this.mecanica?.update(elapsed, this.player.position, this.carjack, camera, active);
    if (this.traffic) this.detalleConductores?.update(camera, this.traffic.vehicles, quality, active ? elapsed : 0);
    this.localLights.update(elapsed, foco, (x, z) => this.world.active?.getGroundHeight?.(x, z) ?? 0, camera);
    if (this.contactShadows) {
      const frame = this._contactShadowFrame;
      frame.npcs = this.world.active?.trafficPedestrians ?? this.world.active?.npcs ?? [];
      frame.dog = this.dog;
      frame.vehicles = this._contactVehicles;
      frame.quality = quality;
      frame.camera = camera;
      this.contactShadows.update(frame);
    }
    // La puerta y el estribo deben tapar las piernas al subir, incluso en la calidad con silueta.
    const showSilhouette = GRAPHICS_PROFILES[quality].silhouette && !this.carjack?.transition?.puerta &&
      (this.collisions.mayOccludePlayer?.(this.cameraRig.camera.position, foco) ?? true);
    // El efecto de consumo mueve la cámara solo durante este render y captura su estela al terminar.
    this.substanceEffects?.beforeRender(this.cameraRig.camera, { quality, paused: !active });
    // De espaldas a una pared la cámara queda dentro del cuerpo y lo único que se vería es su interior.
    const insideBody = (camera !== this.cameraRig.camera || this.cameraRig.insideBody) && this.player.root.visible;
    if (insideBody) this.player.root.visible = false;
    const vista = !insideBody && !this.photoMode?.active && !this.carjack?.car && this.cambuche?.vista;
    try {
      if (vista) vista.enfocar(this.cambuche, camera, this.player);
      this.renderer.render(this.sceneMgr.scene, camera, this.player.root, [this.sceneMgr.sun], showSilhouette && !insideBody, mirrors);
    } finally {
      if (vista) vista.cerrar();
      if (insideBody) this.player.root.visible = true;
    }
  }

  _getPOIs(now = performance.now()) {
    const friend = !!this.dog?.isFriend;
    if (!this._poiCache || now - this._poiCacheTime >= 350 || this._poiDogFriend !== friend) {
      const district = this.world?.active;
      const reserved = district?.reserved ?? {};
      // Puestos y fogatas van primero para que los lugares fijos queden encima.
      const services = district?.vendors ? (this._services ??= servicePlaces(district)) : [];
      // El comedor sigue en el mapa mientras espera su siguiente turno.
      // Durante esos minutos no resuelve una necesidad de agua ni de comida.
      const espera = this.getComedorRemainingMinutes?.() ?? 0;
      const servicio = espera ? { espera } : { prices: { comida: 0, agua: 0 } };
      this._poiCache = [...services, ...[[this.cambuche, reserved.bed, 'Cambuche', '⛺', '#ffd166'],
        [this.sellPoint, reserved.sell, RECYCLER_NAME, '♻️', '#2ab7ca', { prices: { vender: 0 }, ...this.sellPoint?.gpsWaypoint }],
        [this.shop, reserved.shop, SHOP_NAME, '🏪', '#2ecc71', { prices: SHOP_PRICES, offers: SHOP_OFFERS, ...this.shop?.gpsWaypoint }],
        [this.comedor, reserved.comedor, COMEDOR_NAME, '🍲', '#27ae60', { ...servicio, ...this.comedor?.gpsWaypoint }],
        [this.craftingStation, reserved.craft, 'Crafteo', '🔨', '#e67e22'],
        [this.dealer, reserved.dealer, 'Dealer', '💀', '#9b59b6', { dealer: true }]]
        .flatMap(([entity, fallback, name, icon, color, extra]) => {
          const pos = entity?.position ?? fallback;
          return pos ? [{ name, icon, color, x: pos.x, z: pos.z, fijo: true, ...extra }] : [];
        })];
      if (district?.tileTypeAt) this._poiCache.push(...(this._landmarks ??= cityLandmarks(TILE_SIZE, this.street?.stops)));
      for (const pila of this.street?.pilas ?? []) this._poiCache.push({ name: 'Pila pública', icon: '💧', color: '#5dade2', x: pila.approach.x, z: pila.approach.z, fijo: true });
      if (this.street?.hogar) this._poiCache.push({ name: 'Hogar de paso', icon: '🛏', color: '#3b6ea5', x: this.street.hogar.position.x, z: this.street.hogar.position.z, fijo: true });
      if (this.cart) this._poiCache.push({ name: 'Carreta', icon: '🛒', x: this.cart.position.x, z: this.cart.position.z, color: '#f39c12' });
      this._dogPOI = friend ? { name: 'El Chato', icon: '🐕', color: '#e6b566' } : null;
      if (this._dogPOI) this._poiCache.push(this._dogPOI);
      this._needs = needContext({
        stats: this.stats, inventory: this.inventory, load: this.player?.load, night: this.clock?.isNight,
        sellMult: originEffect(this.look?.origen, 'sellMult'), substanceMult: this.talents?.getEffect?.('substancePriceMult', 1),
        equippedWeapon: this.player?.equippedWeapon,
      });
      this._poiCacheTime = now;
      this._poiDogFriend = friend;
    }
    if (this._dogPOI) Object.assign(this._dogPOI, { x: this.dog.position.x, z: this.dog.position.z });
    return this._poiCache;
  }

  /** Densidad de tráfico elegida: escala toda la curva diaria y se aplica en vivo, sin recargar. */
  setTrafficDensity(level = DEFAULT_TRAFFIC_DENSITY) {
    const id = trafficDensityId(level);
    this.trafficDensity = id;
    try { localStorage.setItem('bazuko.traffic_density', id); } catch { /* sin almacenamiento */ }
    this.traffic?.setDensity(id);
    window.dispatchEvent(new CustomEvent('toast', {
      detail: { text: 'Densidad de tráfico: ' + trafficDensityLabel(id), type: 'info' }
    }));
  }

  setGraphicsQuality(level, notify = true) {
    const quality = ['baja', 'media', 'alta'].includes(level) ? level : 'alta';
    const shadows = quality !== 'baja', renderer = this.renderer;
    this.chosenQuality = quality;
    // Prender o apagar las sombras cambia el programa de todos los materiales: se compila sin bloquear
    // y se aplica al terminar. Lo elegido vale desde ya: se guarda ahora y Ajustes lo muestra.
    if (renderer._lastFrame && renderer.instance.shadowMap.enabled !== shadows) {
      renderer.rememberQuality(quality);
      const ticket = this._qualityTicket = {};
      renderer.prepareVariant(shadows).then(() => {
        if (this._qualityTicket !== ticket) return;
        this._applyGraphicsQuality(quality, notify);
        // Ajustes pudo quedar pintado con la calidad de antes; no se repinta bajo un control que se está arrastrando.
        if (this.menu?.isOpen && !globalThis.document?.querySelector?.('input[type="range"]:active')) this.menu.refresh();
      });
      return;
    }
    this._qualityTicket = null;
    this._applyGraphicsQuality(quality, notify);
  }

  _applyGraphicsQuality(quality, notify, remember = true) {
    this.renderer.setQuality(quality, remember);
    this.sceneMgr.setQuality(quality);
    this.cameraRig.setQuality?.(quality);
    this._effectiveQuality = null;
    if (this.world?.active) this.world.active.graphicsQuality = quality;
    this.world?.active?.setWetness?.(this.weather?.wetness ?? 0);
    if (notify) window.dispatchEvent(new CustomEvent('toast', { detail: { text: 'Calidad gráfica: ' + quality, type: 'info' } }));
  }

  /** Avanza el robo de carros; true mientras maneja. Al volante un golpe no lo baja: el carro sigue a cargo. */
  _updateCarjack(dt) {
    const inCar = !!(this.carjack?.car || this.carjack?.transition);
    if (this.player.isSwimming || (!inCar && this.player.isStunned)) return false;
    const manejando = this.carjack?.update(dt, this.input);
    // Al iniciar la bajada ya no hay conductor, pero el cuerpo todavía es
    // de la transición. El freno de mano no debe convertirse en un salto.
    return !!(manejando || this.carjack?.transition);
  }

  _updatePlayerMovement(dt) {
    const district = this.world.active;
    this.player.update(dt, this.cameraRig.camera, this.collisions, (x, z, context) => {
      const surface = district?.getPlayerGroundSurface?.(x, z, context)
        ?? district?.getMovementGroundHeight?.(x, z, context.from.y)
        ?? district?.getGroundHeight?.(x, z) ?? 0;
      return this.player.ridingBike || this.player.hasCart ? surface : apoyoCambuche(this.cambuche, x, z, surface);
    }, district?.trafficPedestrians ?? district?.npcs ?? [], (x, z) => district?.getWaterInfo?.(x, z) ?? null);
  }

  _registerRenderGroups() {
    // Las fuentes de la ciudad y del fogón no cambian de posición; sí de intensidad/visibilidad.
    this.localLights.refreshSources({ static: true });
    const culling = this.renderer.culling, district = this.world.active;
    this._contactVehicles = [...(this.cars ?? []), ...(this.traffic?.vehicles ?? []).map(({ car }) => car),
      ...(district?.busServices ?? []).map(vehicle => ({ vehicle, forwardAxis: 'z' })),
      this.limpieza?.suv].filter(Boolean);
    this.renderer.dynamicWorldRoots = [
      ...(district?.animated ?? []),
      ...(district?.busServices ?? [district?.busService].filter(Boolean)).map(bus => bus.group)
    ];
    culling.clear();
    if (this.dog) culling.register(this.dog.group, { dynamic: true, margin: 1 });
    for (const flock of district?.pigeonFlocks ?? []) culling.register(flock.group);
    for (const sector of district?.renderSectors ?? []) culling.register(sector);
    registerSectorChildren(culling, district?.renderSectors ?? []);
    if (district?.signals) culling.register(district.signals.group);
    for (const pickup of this.pickups) culling.register(pickup.group, { dynamic: true, margin: .2 });
    for (const object of district?.animated ?? []) culling.register(object, { dynamic: object.userData.dynamicBounds === true, margin: 1 });
    for (const bus of district?.busServices ?? [district?.busService].filter(Boolean)) culling.register(bus.group, { dynamic: true, margin: .5 });
    for (const car of this.cars) culling.register(car.group, { dynamic: true, margin: .5 });
    for (const { car } of this.traffic?.vehicles ?? []) culling.register(car.group, { dynamic: true, margin: .5 });
    for (const motos of this.parkedMotos?.children ?? []) culling.register(motos);
  }

  stop() {
    if (this._stopped) return;
    this._stopped = true;
    this._running = false;
    this.transitRide?.end(false);
    this._antenasJugador?.liberar();
    this.detalleConductores?.dispose();
    this.gotasCabina?.dispose();
    this.detalleCabina?.dispose();
    this.retrovisor?.dispose();
    this._eventosCombate?.abort();
    if (this._guardadoCombatePendiente) {
      this._guardadoCombatePendiente = false;
      this._save();
    }
    this.carjack?.dispose?.();
    this.world?.active?.minds?.dispose?.();
    this.player?.melee?.cancel();
    this.player?.polvoGolpes?.dispose();
    this.sangre?.dispose();
    this.waterEffects?.dispose();
    this.estelasLlantas?.dispose();
    this.aguaLlantas?.dispose();
    this.rastrosChoque?.dispose();
    this.huellasFrenada?.dispose();
    this.renderer?.disposeEnvironment?.();
    this.contactShadows?.dispose();
    this.gpsBeacon?.dispose();
    this.rebusqueVisual?.dispose();
    this.plazaFavor?.dispose();
    this.shop?.dispose?.();
    this.comedor?.dispose?.();
    this.mecanica?.dispose();
    this.psychosis?.dispose?.();
    this.substanceEffects?.dispose?.();
    this.poopSystem?.dispose?.();
    this.roadRage?.dispose?.();
    this.rebusque?.dispose();
    this.limpieza?.dispose?.();
    this.randomHallucinations?.dispose?.();
    this.bicycles?.forEach((b) => b.dispose?.());
    this.bikeFence?.dispose?.();
    this.policeFoot?.dispose?.();
    this.radio?.destroy?.();
    this.witnesses?.dispose();
    this.audio?.dispose?.();
  }
}
