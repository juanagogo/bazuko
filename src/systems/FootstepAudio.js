import { TILE_SIZE } from '../utils/constants.js';
import { bajoCubierta } from './ExposicionLluvia.js';
import { ShuffleBag } from './voiceVariety.js';
import { azarDeVoces } from './voces/azar.js';

// Inicio y duración en ms de cada pisada en Sounds_of_a_steps.opus. La cuarta
// está unos 7 dB por debajo del resto. Compensamos parte de la diferencia.
export const STEP_SPRITES = { step1: [215, 300], step2: [605, 300], step3: [995, 300], step4: [1385, 300],
  step5: [1785, 300], step6: [2185, 300], step7: [2575, 280] };
const NAMES = Object.keys(STEP_SPRITES);
const TRIM = { step1: .94, step2: 1.04, step3: .92, step4: 1.53, step5: .9, step6: 1.1, step7: 1 };
const asphalt = { volume: .4, rate: .96, texture: 'grit', gain: .19 };
const GROUND = {
  road: asphalt, busway: asphalt,
  sidewalk: { volume: .46, rate: 1, texture: 'heel', gain: .15 },
  plaza: { volume: .48, rate: 1.045, texture: 'heel', gain: .13 },
  floor: { volume: .45, rate: 1.03, texture: 'heel', gain: .17 },
  grass: { volume: .22, rate: .84, texture: 'leaves', gain: .24 },
  dirt: { volume: .28, rate: .9, texture: 'grit', gain: .26 }
};
const unit = n => Math.min(1, Math.max(0, n));

function terrain(city, pos, raised) {
  if (raised) return 'road';
  if (!pos) return 'sidewalk';
  // La tabla de baldosas incluye también las filas negativas del Portal.
  if (pos.z < 0 && city?.tileTypeAt) {
    return city.tileTypeAt(Math.round(pos.x / TILE_SIZE), Math.round(pos.z / TILE_SIZE)) ?? 'sidewalk';
  }
  return city?.getGroundTypeAt?.(pos.x, pos.z) ?? 'sidewalk';
}

function support(player, puddles) {
  // Cuando hay charcos visibles, la animación ya muestreó las dos suelas.
  // Se aprovecha la más baja sin volver a recorrer los huesos del personaje.
  const pos = player.position, soles = puddles?.soles;
  if (!soles?.[0]?.valid || !soles[1]?.valid || !puddles.material?.visible || puddles.character !== player.character) return pos;
  const a = soles[0].center, b = soles[1].center;
  const foot = a.y < b.y ? a : b;
  return Math.abs(foot.y - pos.y) < .06 && (foot.x - pos.x) ** 2 + (foot.z - pos.z) ** 2 < .64 ? foot : pos;
}

// Ventana corta, ataque más rápido que la salida. Las curvas llegan a cero
// en ambos extremos para que el búfer pueda sonar sin automatizar el GainNode.
function pulse(x) {
  return x > 0 && x < 1 ? 9.48 * x * (1 - x) ** 3 : 0;
}

/** Ruido filtrado de la suela, dos tomas por textura. Se genera la primera
 * vez que se pisa cada material. Sin osciladores ni filtros vivos por cuadro. */
function texture(ctx, kind, side) {
  const random = azarDeVoces(0x4b052 + side * 131 + kind.charCodeAt(0));
  const rate = Math.min(24000, ctx.sampleRate);
  const buffer = ctx.createBuffer(1, Math.ceil(rate * .19), rate);
  const samples = buffer.getChannelData(0);
  const low = 1 - Math.exp(-2 * Math.PI * 82 / rate);
  const mid = 1 - Math.exp(-2 * Math.PI * 325 / rate);
  const high = 1 - Math.exp(-2 * Math.PI * 2300 / rate);
  const toe = .046 + .02 * random();
  let a = 0, b = 0, c = 0, grain = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate, noise = 2 * random() - 1;
    a += low * (noise - a);
    b += mid * (noise - b);
    c += high * (noise - c);
    const heel = pulse(t / .096), roll = pulse((t - toe) / .118);
    const body = (b - a) * (heel + .42 * roll);
    const rub = c - b, hiss = noise - c;
    grain *= .97;
    if (random() < .009) grain = random();
    switch (kind) {
      case 'heel': samples[i] = body + .11 * rub * roll; break;
      case 'grit': samples[i] = .82 * body + (.11 + .74 * grain) * rub * (heel + roll); break;
      case 'leaves': samples[i] = .52 * body + (.22 * rub + grain * hiss) * pulse(t / .19); break;
      case 'scuff': samples[i] = (rub + .13 * hiss) * (.25 + grain) * pulse(t / .19); break;
      case 'water': samples[i] = (rub * (.32 + .55 * grain) + .13 * hiss) * (heel + .48 * roll); break;
    }
  }
  // Gotas que se separan de la planta. Pulsos desiguales muy breves, cada
  // uno sube de tono al cerrarse la burbuja, sobre el golpe de agua más ancho.
  if (kind === 'water') {
    for (let drop = 0; drop < 13; drop++) {
      const start = Math.floor(rate * (.019 + .137 * random()));
      const length = Math.ceil(rate * (.004 + .011 * random()));
      const phase = 2 * Math.PI * (650 + 1760 * random()) / rate;
      for (let i = 0; i < length; i++) {
        const x = i / length;
        samples[start + i] += .12 * pulse(x) * Math.sin(i * phase * (1 + .14 * x));
      }
    }
  }
  return buffer;
}

export class FootstepAudio {
  constructor(sound, fx) {
    this.sound = sound;
    this.fx = fx;
    this.random = azarDeVoces(0x53a1);
    this.bag = new ShuffleBag(this.random);
    this.side = 0;
    this.buffers = new Map();
    this.sources = new Set();
    this.clips = new Map();
    this.soleWater = 0;
  }

  play({ running, groundType, isRaining, player, step, scrape, impact = null }, level) {
    const city = player?.game?.world?.active, weather = player?.game?.weather;
    const raised = player?.groundSurface?.layer === 'viaduct';
    const wading = !!player?.inWater, landing = impact !== null;
    let wet = unit(Math.max(weather?.wetness ?? (isRaining ? .8 : 0), isRaining ? .25 * (weather?.rainIntensity ?? 1) : 0));
    const puddles = wet && !raised && !wading && city?.streetPuddles;
    const pos = puddles && !landing && player.position ? support(player, puddles) : player?.position;
    groundType ??= terrain(city, pos, raised);
    const surface = GROUND[groundType] ?? GROUND.sidewalk;
    const cubierta = wet && pos && bajoCubierta(city, pos, player?.movement?.espacioLibre);
    const puddle = wet && puddles && pos && (!cubierta || puddles.material?.visible)
      && puddles.surfaceAt?.(pos.x, pos.y, pos.z);
    if (cubierta && !puddle) wet = 0;
    // Una película de lluvia sisea. Un charco desplaza agua y deja la suela
    // mojada durante los siguientes dos o tres apoyos, incluso al entrar a cubierto.
    const film = wet * (groundType === 'grass' || groundType === 'dirt' ? .12 : .24);
    const splash = wading ? .52 + .18 * unit(player.waterDepth ?? 0) : puddle ? .46 : Math.max(this.soleWater, film);
    if (step) this.soleWater = wading || puddle ? .22 : this.soleWater * .46;
    const load = unit(player?.load ?? 0);
    const pace = .68 + .32 * unit((player?.speed ?? 3) / 3);
    const weight = (landing ? .92 + .46 * impact : pace * (running ? 1.15 : 1)) * (1 + .12 * load);
    if (step) this.side ^= 1;
    const rate = surface.rate * (1 + (running ? .048 : 0) - .052 * load - (landing ? .05 + .11 * impact : 0)
      + .018 * this.side + .05 * (this.random() - .5));
    if (step && this.sound.state() === 'loaded') {
      const clip = this.bag.draw(NAMES);
      const gain = surface.volume * TRIM[clip] * weight * (.92 + .08 * this.random()) * (wading ? .18 : 1 - .35 * splash);
      for (const id of this.clips.keys()) if (!this.sound.playing(id)) this.clips.delete(id);
      try {
        const id = this.sound.play(clip);
        if (id != null) {
          this.clips.set(id, unit(gain));
          this.sound.volume(unit(gain) * level, id);
          this.sound.rate(rate, id);
        }
      } catch { /* La toma opcional no bloquea el apoyo. */ }
    }
    try {
      const fx = this.fx();
      if (fx?.ctx.createBuffer) {
        const hard = surface.texture === 'heel';
        const pressure = surface.gain * (1 + (hard ? .48 : .22) * load) * weight;
        const thump = landing ? (.16 + .31 * impact) * (hard ? 1 : .28) : 0;
        if (scrape) this._layer(fx, 'scuff', (.13 + .19 * scrape) * (1 - .45 * wet), rate);
        else if (!wading) this._layer(fx, surface.texture, pressure + thump, rate);
        if (splash > .035) this._layer(fx, 'water', splash * weight, rate * (wading ? .82 : 1.13));
      }
    } catch { /* Sin Web Audio queda la toma grabada. */ }
    return groundType;
  }

  _layer({ ctx, out }, kind, volume, rate) {
    const key = kind + this.side;
    if (!this.buffers.has(key)) this.buffers.set(key, texture(ctx, kind, this.side));
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = this.buffers.get(key);
    if (source.playbackRate) source.playbackRate.value = rate;
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(out);
    source.onended = () => {
      source.onended = null;
      source.disconnect();
      gain.disconnect();
      this.sources.delete(source);
    };
    source.start();
    this.sources.add(source);
  }

  setLevel(level) {
    if (!level) return this.stop();
    for (const [id, gain] of this.clips) if (this.sound.playing(id)) this.sound.volume(gain * level, id);
  }

  stop() {
    if (this.clips.size) this.sound.stop();
    this.clips.clear();
    for (const source of this.sources) {
      source.stop();
      source.onended?.();
    }
    this.soleWater = 0;
  }

  dispose() {
    this.stop();
    this.buffers.clear();
  }
}
