import { PerspectiveCamera } from 'three';
import { prefiereMovimientoReducido } from '../utils/movimientoReducido.js';
import { METRO_TRAIN_NAME } from '../world/bogota/MetroTrain.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';
import { TransitAudio } from '../systems/TransitAudio.js';
import { rideFrame, transitPath, TRIP_SECONDS } from './TransitPath.js';

async function interior(kind) {
  if (kind === 'metro') {
    const [window, platform] = await Promise.all([
      import('../world/bogota/VentanillaMetro.js'),
      import('../world/bogota/AndenMetro.js')
    ]);
    return { view: window.crearVentanillaMetro, platform: platform.crearAndenMetro };
  }
  return { view: (await import('../world/bogota/VentanillaB12.js')).crearVentanillaB12 };
}

// El viaje ya quedó pagado y el reloj y los pasajeros están en el destino.
// La vista es temporal y no avanza la simulación por debajo de la película.
export class TransitRide {
  constructor(game) {
    this.game = game;
    this.audio = new TransitAudio(game.audio);
    this.active = false;
    this.pose = {};
  }

  begin(trip, veil) {
    if (this.active) this.end();
    const panel = document.getElementById('viaje-abordo');
    if (!panel || prefiereMovimientoReducido()) { trip.onArrival(); return; }
    this.active = true;
    this.trip = trip;
    this.path = transitPath(trip.from, trip.to);
    this.veil = veil;
    this.panel = panel;
    this.time = this.waiting = 0;
    this.skip = false;
    this.overlay = null;
    this.previousLock = this.game.input.locked;
    this.game.input.locked = true;
    this.events = new AbortController();
    const signal = this.events.signal;
    const button = panel.querySelector('button');
    const service = this.path.kind === 'metro' ? 'Metro de Bogotá' : 'TransMilenio B12';
    panel.querySelector('strong').textContent = trip.to.name.replace(/^Metro, Estación /, '');
    panel.querySelector('small').textContent = service + ' hacia';
    button.addEventListener('click', () => { this.skip = true; }, { signal });
    window.addEventListener('keydown', event => {
      if (event.metaKey || event.altKey || event.ctrlKey) return;
      // Las teclas del viaje no llegan a los otros paneles, la cámara ni el salto.
      event.stopImmediatePropagation();
      event.preventDefault();
      if (!event.repeat && ['Escape', 'KeyE', 'Space', 'Enter', 'NumpadEnter'].includes(event.code)) this.skip = true;
    }, { capture: true, signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.audio.stop(true);
    }, { signal });
    document.body.classList.add('en-viaje');
    veil.style.opacity = '1';
    veil.hidden = panel.hidden = false;
    button.focus({ preventScroll: true });
    this._prepare(signal);
  }

  async _prepare(signal) {
    try {
      const { view, platform } = await interior(this.path.kind);
      if (signal.aborted) return;
      const g = this.game, district = g.world.active;
      this.camera = withVisualRandom(() => new PerspectiveCamera(58, g.cameraRig.camera.aspect, .03, 500));
      this.overlay = withVisualRandom(view);
      this.camera.add(this.overlay.group);
      g.sceneMgr.scene.add(this.camera);
      if (platform) {
        this.platform = platform(g, this.path.direction);
        g.sceneMgr.scene.add(this.platform.group);
        this.platform.ready.catch(error => {
          if (!signal.aborted) console.warn('[Transporte] No cargaron todos los pasajeros.', error);
        });
      }
      // El vehículo de la misma vía puede coincidir con nuestro asiento. El
      // del sentido contrario sí se ve pasar. No mover ninguno de los dos.
      this.vehicle = this.path.kind === 'metro'
        ? district.animated?.find(o => o.name === METRO_TRAIN_NAME)
        : district.busServices?.find(bus => bus.direction === this.path.direction)?.group;
      if (this.vehicle) {
        this.previousVisibility = this.vehicle.visible;
        this.vehicle.visible = false;
      }
      // La lluvia de la calle está centrada en el jugador, ya en el destino.
      // Si la cámara pasa por esa zona sus trazos atravesarían el vagón.
      this.rain = g.weather?.rainParticles;
      if (this.rain) {
        this.previousRain = this.rain.visible;
        this.rain.visible = false;
      }
      g.sceneMgr.setTimeOfDay(g.clock.hour, g.weather, g.clock.day);
    } catch (error) {
      if (!signal.aborted) this._failed(error);
    }
  }

  _failed(error) {
    console.warn('[Transporte] Se omitió la vista del trayecto.', error);
    this.skip = true;
  }

  update(dt) {
    if (!this.active) return;
    if (this.skip || this.time >= TRIP_SECONDS || prefiereMovimientoReducido()) return this.end();
    if (document.hidden) return;
    // Una carga fallida o lenta nunca deja la partida atrapada en el fundido.
    if (!this.overlay) {
      this.waiting += dt;
      if (this.waiting > 2) this.end();
      return;
    }
    const { camera, game: g, path, time } = this;
    const { sceneMgr: world, weather } = g;
    const frame = rideFrame(path, time, this.pose);
    if (camera.aspect !== g.cameraRig.camera.aspect) {
      camera.aspect = g.cameraRig.camera.aspect;
      camera.updateProjectionMatrix();
    }
    camera.position.set(frame.x, frame.y, frame.z);
    camera.rotation.set(frame.pitch, frame.yaw, frame.roll, 'YXZ');
    camera.updateMatrixWorld();
    this.veil.style.opacity = String(frame.opacity);
    this.panel.style.setProperty('--trayecto', String(time / TRIP_SECONDS));
    try {
      const wetness = weather.isRaining ? weather.rainIntensity : 0;
      const light = world.scene.userData.environmentDay ?? 1;
      this.overlay.update(time, frame.speed, light, wetness, path.direction);
      this.platform?.update(time, frame.speed, light, wetness);
      this.audio.update(path.kind, time, frame.speed, wetness);
      world.followTarget(camera.position, g.clock.hour);
      g.localLights.update(dt, camera.position, (x, z) => g.world.active.getGroundHeight(x, z), camera);
      g.renderer.render(world.scene, camera, null, [world.sun], false);
    } catch (error) {
      this._failed(error);
    }
    this.time += dt;
  }

  end(notify = true) {
    if (!this.active) return;
    this.active = false;
    const { game: g, trip } = this;
    this.events.abort();
    this.audio.stop(!notify);
    if (this.vehicle) this.vehicle.visible = this.previousVisibility;
    if (this.rain) this.rain.visible = this.previousRain;
    this.camera?.removeFromParent();
    this.overlay?.dispose();
    this.platform?.dispose();
    this.platform = null;
    this.overlay = this.vehicle = this.camera = this.trip = this.rain = null;
    this.panel.hidden = this.veil.hidden = true;
    this.panel.style.removeProperty('--trayecto');
    this.veil.style.removeProperty('opacity');
    document.body.classList.remove('en-viaje');
    g.input.locked = this.previousLock;
    g.input.keys = {};
    g.input.endFrame();
    g.sceneMgr.followTarget(g.player.position, g.clock.hour);
    g._lastRenderTime = undefined;
    g._nextPausedRender = 0;
    if (notify) trip.onArrival();
  }
}
