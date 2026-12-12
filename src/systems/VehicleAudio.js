import { setPan, voicePan } from './voiceVariety.js';
import { PassingTraffic } from './PassingTraffic.js';
import { CarStartAudio } from './CarStartAudio.js';

const MAX_NEARBY_VEHICLES = 6;
// Atenuación por volumen, sin panners: pleno hasta NEAR y silencio en FAR.
const ENGINE_NEAR = 6, CAR_ENGINE_FAR = 40, BUS_ENGINE_FAR = 55;
const HORN_NEAR = 5, HORN_FAR = 30, HORN_VOLUME = .4;
const AMBIENT_HORN_FAR = 25, AMBIENT_HORN_VOLUME = .22, AMBIENT_HORN_GAP = 9;
// Presupuesto global: evita coros de pitos cuando varios carros esperan a la vez.
const MAX_ACTIVE_HORNS = 2, HORN_GAP = 1.5;
// Con más carros a la vista los pitos entre carros se siguen más de cerca, pero la ganancia total no sube.
const AMBIENT_HORN_GAP_MIN = 3.5, AMBIENT_HORN_CROWD_STEP = .6;
// Por encima de esta suma de ganancias los motores se compensan para no saturar.
const ENGINE_CROWD = 2;

export function distanceGain(distance, near, far) {
  const t = Math.max(0, Math.min(1, (far - distance) / (far - near)));
  return t * t;
}

// La variación de la distancia ya incluye el desplazamiento del jugador. Un
// relevo del bus, una recuperación o un salto del reloj no son velocidad radial.
function approach(state, distance, dt, smooth) {
  const radial = (distance - state.lastDistance) / dt;
  state.lastDistance = distance;
  if (!(dt > 0 && dt <= .25 && Math.abs(radial) < 42)) {
    state.doppler = 1;
    state.airReady = false;
    return;
  }
  state.doppler += (343 / (343 + radial) - state.doppler) * smooth;
}

// Howler reconstruye el temporizador del bucle al escribir la velocidad,
// aun si no cambió. En una cola estable no hace falta reescribir nada.
function mixEngine(voice, volume, rate) {
  if (!voice) return;
  if (volume < .0005) volume = 0;
  if (Math.abs(volume - voice.volume) >= .0005 || (!volume && voice.volume)) {
    voice.sound.volume(volume, voice.id);
    voice.volume = volume;
  }
  if (!voice.rate || Math.abs(rate - voice.rate) >= .0015) {
    voice.sound.rate(rate, voice.id);
    voice.rate = rate;
  }
}

/** Buffers compartidos; identificadores, mezcla y claxon independientes por vehículo. */
export class VehicleAudio {
  constructor(sounds, random = Math.random, driverSounds = [], trafficFx = null) {
    this.sounds = sounds;
    this.road = trafficFx ? new PassingTraffic(trafficFx) : null;
    this.starter = trafficFx ? new CarStartAudio() : null;
    this.random = random;
    this.driverSounds = driverSounds;
    this.instances = new Map();
    this.paused = false;
    // Multiplicadores de la mezcla (volumen por categoría y atenuación mientras alguien habla).
    this.levels = { traffic: 1, voices: 1 };
    // Otra voz ajena a los conductores (p. ej. el reclamo por robo) que impide empezar frases.
    this.externalVoiceActive = () => false;
    // Los bancos de frases y sus subtítulos corresponden a la persona que maneja.
    this.vocesPito = null;
    this._hornClock = 0;
    this._lastHornAt = -Infinity;
    this._lastAmbientHornAt = -Infinity;
    this._ambientHorns = [];
    // Vistas reutilizadas: con la flota llena no se reserva memoria por vehículo en cada cuadro.
    this._pool = [];
    this._seen = new Set();
    this._nearby = new Set();
    this._order = [];
    this._byDistance = (a, b) => this._pool[a].voiceDistance - this._pool[b].voiceDistance;
    this._audible = 0;
  }

  _activeHorns() {
    let count = 0;
    for (const state of this.instances.values()) {
      if (state.horn && state.horn.sound.playing(state.horn.id)) count++;
    }
    this._ambientHorns = this._ambientHorns.filter(voice => voice.sound.playing(voice.id));
    return count + this._ambientHorns.length;
  }

  _hornAllowed() {
    return this._hornClock - this._lastHornAt >= HORN_GAP && this._activeHorns() < MAX_ACTIVE_HORNS;
  }

  _startHorn(index, volume, rate) {
    const sound = this.sounds[`horn${index + 1}`];
    if (!sound || sound.state() !== 'loaded') return null;
    const id = sound.play('honk');
    // Cada pito que ya suena baja el suyo: el total no crece con la flota.
    const trim = 1 / Math.sqrt(1 + this._activeHorns());
    sound.volume(volume * trim, id);
    sound.rate(rate, id);
    this._lastHornAt = this._hornClock;
    return { sound, id, rate, volume: volume * trim, trim };
  }

  /** Hay una frase de conductor sonando; con except se ignora la del propio carro. */
  remarkPlaying(except = null) {
    for (const state of this.instances.values()) {
      if (state !== except && state.remark && state.remark.sound.playing(state.remark.id)) return true;
    }
    return false;
  }

  _stopRemark(state) {
    const remark = state?.remark;
    if (!remark) return;
    remark.sound.stop(remark.id);
    this.vocesPito?.callar?.(remark.car);
    state.remark = null;
  }

  stopRemark(car) { this._stopRemark(this.instances.get(car)); }

  stopRemarks() {
    for (const state of this.instances.values()) this._stopRemark(state);
  }

  /** Pitada de tráfico entre carros: rara, cercana y sujeta al mismo presupuesto. */
  ambientHonk(x, z, listener) {
    if (this.paused || !listener) return false;
    const distance = Math.hypot(x - listener.x, z - listener.z);
    // Donde hay más motores a la vista los pitos se siguen más de cerca, sin subir el techo de voces ni de ganancia.
    const gap = Math.max(AMBIENT_HORN_GAP_MIN, AMBIENT_HORN_GAP - this._audible * AMBIENT_HORN_CROWD_STEP);
    if (distance >= AMBIENT_HORN_FAR || this._hornClock - this._lastAmbientHornAt < gap || !this._hornAllowed()) return false;
    const voice = this._startHorn(Math.floor(this.random() * 3),
      AMBIENT_HORN_VOLUME * this.levels.traffic * distanceGain(distance, HORN_NEAR, AMBIENT_HORN_FAR), .94 + this.random() * .12);
    if (!voice) return false;
    this._lastAmbientHornAt = this._hornClock;
    this._ambientHorns.push(voice);
    return true;
  }

  // La tecla del conductor tiene su propio intervalo. Comparte el volumen, la pausa y el
  // techo de voces, sin depender de cuánto hace que pitó un carro de ambiente.
  playerHonk(car) {
    if (this.paused || this._activeHorns() >= MAX_ACTIVE_HORNS) return false;
    const index = car.length > 4.5 ? 2 : car.length < 4 ? 0 : 1;
    const voice = this._startHorn(index, HORN_VOLUME * this.levels.traffic, 1);
    if (!voice) return false;
    this._ambientHorns.push(voice);
    return true;
  }

  _stop(state) {
    this._stopRemark(state);
    for (const key of ['idle', 'drive', 'horn']) {
      if (state[key]) state[key].sound.stop(state[key].id);
      state[key] = null;
    }
    state.idleVolume = state.driveVolume = 0;
    state.lastDistance = undefined;
    state.airReady = false;
  }

  clear() {
    this.starter?.stop();
    if (this.starter) this.starter.buffer = null;
    this.road?.stop();
    if (this.road) this.road.buffer = null;
    for (const state of this.instances.values()) this._stop(state);
    this.instances.clear();
    for (const voice of this._ambientHorns) voice.sound.stop(voice.id);
    this._ambientHorns = [];
  }

  setRoadEnabled(enabled) {
    if (!this.road || this.road.enabled === enabled) return;
    this.road.enabled = enabled;
    if (!enabled) {
      this.starter?.stop();
      this.road.stop();
      for (const state of this.instances.values()) state.airReady = false;
    }
  }

  setPaused(paused) {
    if (this.paused === paused) return;
    this.paused = paused;
    for (const state of this.instances.values()) {
      state.lastDistance = undefined;
      for (const key of ['idle', 'drive']) {
        const voice = state[key];
        if (voice) paused ? voice.sound.pause(voice.id) : voice.sound.play(voice.id);
      }
      // Un claxon interrumpido por un menú no se repite al volver.
      if (paused && state.horn) { state.horn.sound.stop(state.horn.id); state.horn = null; }
      if (paused) this._stopRemark(state);
    }
    if (paused) {
      this.starter?.stop();
      this.road?.stop();
      for (const voice of this._ambientHorns) voice.sound.stop(voice.id);
      this._ambientHorns = [];
    }
  }

  _loop(state, key, sound) {
    if (!state[key] && sound.state() === 'loaded') {
      const id = sound.play();
      state[key] = { sound, id, volume: 0 };
      sound.volume(0, id);
      // Howler puede marcar HTML5 como listo antes de conocer su duración.
      const duration = sound.duration();
      const offset = state.phase * duration;
      if (duration > 0 && Number.isFinite(offset)) sound.seek(offset, id);
    }
    return state[key];
  }

  /** Mete un vehículo en las voces del cuadro si se alcanza a oír. Devuelve el nuevo tope de la lista. */
  _offer(count, source, car, position, isBus) {
    if (car.driven) {
      const start = this.starter?.current;
      if (start?.car === car && start.ctx.currentTime < start.fireAt) return count;
    }
    const dx = car.position.x - position.x, dz = car.position.z - position.z;
    const voiceDistance = Math.hypot(dx, (car.position.y ?? 0) - (position.y ?? 0), dz);
    if (voiceDistance > (isBus ? BUS_ENGINE_FAR : CAR_ENGINE_FAR)) return count;
    const entry = this._pool[count] ??= { source: null, car: null, bus: false, voiceDistance: 0, gain: 0 };
    entry.source = source; entry.car = car; entry.bus = isBus;
    entry.voiceDistance = voiceDistance;
    this._seen.add(car);
    return count + 1;
  }

  update(dt, position, vehicles = [], bus = null) {
    const pool = this._pool, seen = this._seen;
    seen.clear();
    let count = 0;
    // Más allá del alcance del motor no hay voz ni claxon que mantener: la flota lejana no cuesta nada.
    for (const vehicle of vehicles) count = this._offer(count, vehicle, vehicle.car, position, false);
    if (bus) {
      if (Array.isArray(bus)) for (const vehicle of bus) count = this._offer(count, vehicle, vehicle, position, true);
      else count = this._offer(count, bus, bus, position, true);
    }
    // Sin entrada se calla y se olvida: el banco de voces sigue al tráfico que se oye, no a la flota entera.
    for (const [car, state] of this.instances) if (!seen.has(car)) {
      this._stop(state); this.instances.delete(car);
    }
    this._audible = count;
    if (this.paused) return;
    this._hornClock += dt;
    // La visibilidad del render no determina si un vehículo se puede oír.
    const nearby = this._nearby, order = this._order;
    nearby.clear();
    order.length = 0;
    for (let index = 0; index < count; index++) order.push(index);
    order.sort(this._byDistance);
    for (let index = 0; index < order.length && index < MAX_NEARBY_VEHICLES; index++) nearby.add(pool[order[index]].car);
    let crowd = 0;
    for (let index = 0; index < count; index++) {
      const entry = pool[index];
      entry.gain = distanceGain(entry.voiceDistance, ENGINE_NEAR, entry.bus ? BUS_ENGINE_FAR : CAR_ENGINE_FAR);
      if (nearby.has(entry.car)) crowd += entry.gain;
    }
    const crowdScale = crowd > ENGINE_CROWD ? Math.sqrt(ENGINE_CROWD / crowd) : 1;
    const smoothing = 1 - Math.exp(-dt * 7);
    const pitchSmoothing = 1 - Math.exp(-dt * 16);
    const road = this.road?.enabled && !this.road.unavailable ? this.road : null;
    road?.begin();
    for (let index = 0; index < count; index++) {
      const entry = pool[index];
      let state = this.instances.get(entry.car);
      if (!state) {
        state = { phase: this.random(), pitch: .96 + this.random() * .08,
          hornIndex: Math.floor(this.random() * 3), patience: .7 + this.random() * .8,
          blockedFor: 0, cooldown: 0, idleVolume: 0, driveVolume: 0 };
        this.instances.set(entry.car, state);
      }
      state.cooldown = Math.max(0, state.cooldown - dt);
      state.blockedFor = entry.source.personBlocked ? state.blockedFor + dt : 0;
      if (!nearby.has(entry.car)) { this._stop(state); continue; }
      const passing = !entry.source.police && !entry.car.driven;
      if (passing) {
        approach(state, entry.voiceDistance, dt, pitchSmoothing);
        road?.offer(entry, state, position);
      } else state.lastDistance = undefined;
      const idle = this._loop(state, 'idle', this.sounds[entry.bus ? 'busIdle' : 'carIdle']);
      const drive = this._loop(state, 'drive', this.sounds[entry.bus ? 'busDrive' : 'carDrive']);
      const speed = Math.max(0, entry.source.speed);
      const mix = Math.min(1, speed / 2.5);
      const level = entry.gain * crowdScale * this.levels.traffic;
      state.idleVolume += ((1 - mix) * (entry.bus ? .38 : .34) * level - state.idleVolume) * smoothing;
      state.driveVolume += (mix * (entry.bus ? .42 : .40) * level - state.driveVolume) * smoothing;
      const pitch = passing ? state.pitch * state.doppler : state.pitch;
      const revs = .85 + .065 * Math.min(speed, 5) + (passing ? .012 * Math.min(9, Math.max(0, speed - 5)) : 0);
      mixEngine(idle, state.idleVolume, pitch);
      mixEngine(drive, state.driveVolume, pitch * revs);
      // Fuera del alcance del claxon el conductor espera sin pitar; sigue pudiendo hacerlo al acercarse.
      if (state.blockedFor >= state.patience && state.cooldown === 0 && entry.voiceDistance < HORN_FAR && this._hornAllowed()) {
        if (state.horn) state.horn.sound.stop(state.horn.id);
        const horn = this._startHorn(state.hornIndex, HORN_VOLUME * this.levels.traffic * distanceGain(entry.voiceDistance, HORN_NEAR, HORN_FAR), pitch);
        if (horn) {
          state.horn = horn;
          // Una sola voz a la vez: si otro conductor o el reclamo por robo ya hablan, solo pita.
          if (!entry.bus && !entry.source.police && entry.car.driverInside !== false && !entry.car.driverDead && entry.voiceDistance < 8
            && !this.remarkPlaying(state) && !this.externalVoiceActive()) {
            const originales = this.vocesPito?.banco?.(entry.car) ?? this.driverSounds;
            const total = originales.length + (this.vocesPito?.listas(entry.car) ?? 0);
            const pick = Math.min(total - 1, Math.floor(this.random() * total));
            const remark = originales[pick];
            if (pick >= originales.length) {
              this.vocesPito?.decir(entry.car);
            } else if (remark?.state() === 'loaded') {
              this._stopRemark(state);
              state.remark = { sound: remark, id: remark.play(), car: entry.car };
              this.vocesPito?.subtitular?.(entry.car, remark);
            }
          }
          state.cooldown = 6 + this.random() * 5;
        }
      }
      // Al apartarse del paso, el pito en curso se aleja con el carro.
      if (state.horn?.sound.playing(state.horn.id)) {
        const level = HORN_VOLUME * this.levels.traffic * distanceGain(entry.voiceDistance, HORN_NEAR, HORN_FAR);
        mixEngine(state.horn, level * state.horn.trim, pitch);
      }
      if (state.remark) {
        const { sound, id } = state.remark;
        if (entry.car.driverDead || entry.car.driverInside === false || !sound.playing(id)) this._stopRemark(state);
        else {
          sound.volume(.7 * this.levels.voices * Math.max(0, Math.min(1, (8 - entry.voiceDistance) / 6)), id);
          setPan(sound, voicePan(position, this.camera, entry.car.position), id);
        }
      }
    }
    road?.mix(this.camera, crowdScale);
  }
}
