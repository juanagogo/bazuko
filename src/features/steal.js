// src/features/steal.js
import { ITEMS } from '../data/items.js';
import { cop } from '../utils/money.js';
import { canReachCombatTarget } from '../systems/CombatGeometry.js';
import { modoEntrada, teclaVisible } from '../core/modoEntrada.js';
import { XP_STEAL } from '../utils/constants.js';
import { ROBO_ODDS, ventajaDeRobo, probabilidadDeAviso, avisoDeRobo, botinDe, zonaDeCosquilleo } from './stealOdds.js';
import { tipoDeRaponazo } from '../systems/voces/robo.js';

export const CONFIG = {
  stealDistance: 1.8,
  globalCooldown: 3.0,
  npcCooldown: 30.0,
  markerSpeed: 1.8,
  baseZoneSize: 0.35,
  lootMoneyCosquilleo: [800, 4000],
  lootMoneyDirect: [12000, 45000],
  lootItems: ['pan', 'lataComida', 'cigarrillo', 'tintico', 'moneda', 'reloj'],
  directDamageMin: 6,
  directDamageMax: 16
};

/** Segundos de juego sin robar y sin persecución para que «te tienen fichado» baje un nivel. */
export const WANTED_DECAY_SECONDS = 120;

/** Objetivos con los que la Q ya hace otra cosa. */
const QUIET_Q_TARGETS = new Set(['pickup', 'dealer']);

/** Lo que el robo guarda en la partida: los cosquilleos limpios, que son la práctica de la mano. */
const HISTORIAL_VACIO = () => ({ limpios: 0 });

export class StealSystem {
  // Inicializa el sistema de robo a peatones.
  constructor(game) {
    this.game = game;
    this.cooldown = 0;
    this.buscado = 0;
    this._calma = 0;      // segundos sin robar y sin persecución
    this._nivelVisto = 0; // para notar que subió por cualquier vía: también lo sube pelear con peatones
    this.targetNpc = null;
    this.minigameActive = false;
    this.markerPos = 0;
    this.markerDir = 1;
    this.zoneStart = 0.35;
    this.zoneSize = CONFIG.baseZoneSize;
    this.theftType = null; // 'cosquilleo' | 'mirror'
    this.targetCar = null;
    this.mirrorStep = 1;
    this.mirrorMisses = 0;
    this.markerSpeed = CONFIG.markerSpeed;
    this._onMirrorComplete = null;
    this._spaceOwned = false;
    if (typeof window !== 'undefined') window.addEventListener('keyup', (e) => { if (e.code === 'Space') this._spaceOwned = false; }, true);
    this._dom = null;
    this._ventaja = null;  // cómo se le llegó a quien tiene la barra abierta
    this._ventajaAviso = {}; // la del aviso, que se recalcula cada cuadro sin crear objetos
    this._opcionesVentaja = { playerSpeed: 0, odds: null, out: null };
    this._historial = HISTORIAL_VACIO(); // se guarda en la partida como `robo`
    this._buildUI();
    // En captura, como los paneles: el jugador gasta Espacio antes de que la barra se actualice y Esc abriría la pausa.
    globalThis.window?.addEventListener?.('keydown', (e) => this._onMinigameKey(e), true);
    // El retrovisor se roba en InteractionSystem: también cuenta como robar.
    globalThis.window?.addEventListener?.('steal', () => { this._calma = 0; });
  }

  // Los ajustes del robo (stealOdds.js) y lo que lleva robado; se arman al primer uso si el sistema se armó sin constructor.
  get ajustes() { return this._ajustes ??= structuredClone(ROBO_ODDS); }
  get historial() { return this._historial ??= HISTORIAL_VACIO(); }
  set historial(v) { this._historial = v; }

  // Construye la interfaz HTML para el minijuego de cosquilleo.
  _buildUI() {
    if (typeof document === 'undefined') return;
    const box = document.createElement('div');
    box.id = 'steal-minigame';
    box.className = 'carton corte-d';
    box.hidden = true;
    box.innerHTML = `
      <div id="steal-track"><i id="steal-zone"></i><i id="steal-marker"></i></div>
      <p id="steal-ayuda"></p>
    `;
    document.body.appendChild(box);
    this._dom = {
      box,
      zone: box.querySelector('#steal-zone'),
      marker: box.querySelector('#steal-marker'),
      ayuda: box.querySelector('#steal-ayuda')
    };
  }

  // Actualiza tiempos, detección de peatones y el minijuego de cosquilleo.
  update(dt) {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    this._enfriarFichado(dt);
    const npcs = this.game?.world?.active?.npcs ?? [];
    for (const n of npcs) {
      if (n._robadoTimer > 0) n._robadoTimer = Math.max(0, n._robadoTimer - dt);
    }
    if (this.minigameActive) {
      // Tirado por un carro no se le mete la mano a nadie.
      if (this.game.player?.isStunned || this.targetNpc?.isDead || this.targetNpc?._disposed) this._endMinigame(false, 'cancel');
      else this._updateMinigame(dt);
      return;
    }
    this._checkProximity(npcs);
  }

  // «Te tienen fichado» baja solo con el tiempo, y mientras dura alarga lo que ve una patrulla (ver TrafficSystem).
  _enfriarFichado(dt) {
    const traffic = this.game?.traffic;
    if (this.buscado > this._nivelVisto || this.buscado <= 0 || traffic?.inPursuit) this._calma = 0;
    else if ((this._calma += dt) >= WANTED_DECAY_SECONDS) {
      this._calma = 0;
      this.buscado--;
    }
    this._nivelVisto = this.buscado;
    if (traffic) traffic.wantedLevel = this.buscado;
  }

  _closest(npcs, minD) {
    const playerPos = this.game.player.position;
    let nearest = null;
    for (const n of npcs) {
      // Ni al desmayado ni a quien atiende un puesto: su aviso es la tienda.
      if (!n?.position || (n._robadoTimer ?? 0) > 0 || n.koState || n.isVendor) continue;
      const d = playerPos.distanceTo(n.position);
      if (d < minD && this._canReach(n)) {
        minD = d;
        nearest = n;
      }
    }
    return nearest;
  }

  // Al decidir el aviso aún no está calculado targetNpc para este cuadro.
  // El vecino que ocupa el otro asiento sigue dejando libre la E de la banca.
  facingPersonWithin(distance) {
    if (this.cooldown > 0 || this.minigameActive) return false;
    const { world, player } = this.game;
    const n = this._closest(world.active.npcs ?? [], Math.min(distance, CONFIG.stealDistance));
    if (!n || n.stance === 'banca' || n.fijo?.stance === 'banca') return false;
    const dx = n.position.x - player.position.x, dz = n.position.z - player.position.z;
    const yaw = player.root.rotation.y;
    return dx * Math.sin(yaw) + dz * Math.cos(yaw) > .72 * Math.hypot(dx, dz);
  }

  // Encuentra el NPC más cercano y procesa las teclas de interacción E y Q.
  _checkProximity(npcs) {
    if (!this.game?.player?.position || this.game.paused || this.game.player?.isStunned || this.game.interaction?.currentTargetType === 'bench') {
      this.targetNpc = null;
      return;
    }
    const nearest = this._closest(npcs, CONFIG.stealDistance);
    this.targetNpc = nearest;
    // Con alguien a tiro se pide lo que gritaría con su voz si le roban: una vez por persona, no cada cuadro.
    if (nearest !== this._vozPedida) {
      this._vozPedida = nearest;
      if (nearest) this.game.audio?.voces?.prepararRobo?.(nearest);
    }
    if (!nearest || this.cooldown > 0) return;
    if (this.game.interaction) {
      // El aviso dice cómo está la cosa: de espaldas, de frente o distraída.
      this.game.interaction.stealPrompt = avisoDeRobo(this._ventajaCon(nearest, this._ventajaAviso));
    }
    if (this.game.input.consumePress('KeyE')) this.startCosquilleo(nearest);
    // Junto a basura o al dealer, Q ya tiene otro uso: no se le roba al que justo va pasando.
    else if (!QUIET_Q_TARGETS.has(this.game.interaction?.currentTargetType) && this.game.input.consumePress('KeyQ')) this.executeRoboDirecto(nearest);
  }

  _canReach(npc) {
    const player = this.game.player;
    return !!npc?.position && !npc.isDead && !npc._disposed && canReachCombatTarget({ from: player.position, to: npc.position,
      maxDistance: CONFIG.stealDistance, collisions: this.game.collisions ?? player._lastCollisions,
      fromInWater: !!player.isSwimming });
  }

  /** `out` reutiliza un objeto: el aviso se calcula cada cuadro que hay alguien cerca (las opciones también se reusan). */
  _ventajaCon(npc, out = undefined) {
    const player = this.game.player, o = this._opcionesVentaja;
    o.playerSpeed = player?.speed ?? 0;
    o.odds = this.ajustes;
    o.out = out ?? {};
    return ventajaDeRobo(player?.position, npc, o);
  }

  // Dice si hay a quién hacerle cosquilleo a menos de esa distancia: un carro más lejano le cede el aviso y la tecla.
  personCloserThan(distance) {
    if (!this.targetNpc || this.targetNpc.isDead || this.targetNpc._disposed || this.cooldown > 0) return false;
    return this.game.player.position.distanceTo(this.targetNpc.position) < distance;
  }

  // Inicia el minijuego de timing para el cosquilleo.
  startCosquilleo(npc) {
    if (npc?.isDead || npc?._disposed) return;
    this.minigameActive = true;
    this.theftType = 'cosquilleo';
    this.targetNpc = npc;
    this.targetCar = null;
    npc.alerta ??= 0.35 + Math.random() * 0.4;
    // De espaldas o a uno distraído la zona crece; de frente o llegando a la carrera, se achica. La práctica la agranda.
    const ventaja = this._ventaja = this._ventajaCon(npc);
    this.zoneSize = zonaDeCosquilleo(Math.max(0.18, CONFIG.baseZoneSize * (1.1 - npc.alerta * 0.4)), ventaja, this.historial.limpios, this.ajustes);
    this.zoneStart = 0.15 + Math.random() * (0.85 - this.zoneSize - 0.15);
    this.markerPos = 0;
    this.markerDir = 1;
    this.markerSpeed = CONFIG.markerSpeed * (1 + (npc?.alerta ?? 0.3) * 0.5) * ventaja.marcadorMult;
    if (this._dom) {
      this._dom.zone.style.left = `${this.zoneStart * 100}%`;
      this._dom.zone.style.width = `${this.zoneSize * 100}%`;
      // Lo que se dice, según con qué se esté jugando: la letra va abajo, a marcador, y nunca cruza la barra.
      this._dom.ayuda.innerHTML = modoEntrada() === 'tactil'
        ? 'Toque la barra en lo negro'
        : `<kbd>${teclaVisible('Espacio')}</kbd> Detener <kbd>${teclaVisible('Esc')}</kbd> Cancelar`;
      this._dom.box.hidden = false;
    }
  }

  // Inicia el minijuego para arrancar el retrovisor de un carro (palanquear y arrancar).
  startMirrorTheft(car, onComplete = null) {
    if (!car || car.stealable === false) return;
    this.minigameActive = true;
    this.theftType = 'mirror';
    this.targetCar = car;
    this.targetNpc = null;
    this.mirrorStep = 1;
    this.mirrorMisses = 0;
    this._onMirrorComplete = onComplete;
    this.markerSpeed = car.traffic ? 2.4 : 1.8;
    this.zoneSize = car.traffic ? 0.28 : 0.34;
    this.zoneStart = 0.18 + Math.random() * (0.82 - this.zoneSize - 0.18);
    this.markerPos = 0;
    this.markerDir = 1;
    if (this._dom) {
      this._dom.zone.style.left = `${this.zoneStart * 100}%`;
      this._dom.zone.style.width = `${this.zoneSize * 100}%`;
      this._dom.ayuda.innerHTML = modoEntrada() === 'tactil'
        ? '🪞 1/2 Palanquear - Toque la barra en lo negro'
        : `🪞 <b>Paso 1/2: Palanquear soporte</b> <kbd>${teclaVisible('Espacio')}</kbd> Halar <kbd>${teclaVisible('Esc')}</kbd> Cancelar`;
      this._dom.box.hidden = false;
    }
  }

  // Maneja la pulsación durante el minijuego de robar retrovisor
  _handleMirrorKey(success) {
    if (success) {
      if (this.mirrorStep === 1) {
        this.mirrorStep = 2;
        this.game?.audio?.play?.('pickup');
        this._toast('¡Clac! Soporte aflojado. ¡Hale duro para arrancarlo!', 'info');
        this.markerSpeed = (this.targetCar?.traffic ? 3.0 : 2.3);
        this.zoneSize = (this.targetCar?.traffic ? 0.20 : 0.24);
        this.zoneStart = 0.15 + Math.random() * (0.85 - this.zoneSize - 0.15);
        this.markerPos = 0;
        this.markerDir = 1;
        if (this._dom) {
          this._dom.zone.style.left = `${this.zoneStart * 100}%`;
          this._dom.zone.style.width = `${this.zoneSize * 100}%`;
          this._dom.ayuda.innerHTML = modoEntrada() === 'tactil'
            ? '🪞 2/2 ¡Arrancar! - Toque la barra en lo negro'
            : `🪞 <b>Paso 2/2: ¡Arrancar cables y espejo!</b> <kbd>${teclaVisible('Espacio')}</kbd> Halar con fuerza`;
        }
        return;
      }
      this._endMinigame(true, 'play');
    } else {
      this.mirrorMisses++;
      this.game?.audio?.play?.('empty');
      if (this.mirrorMisses >= 2) {
        this._endMinigame(false, 'play');
      } else {
        this._toast('¡Se resbaló! El espejo sigue trabado (último intento).', 'warn');
        if (this.targetCar?.traffic) {
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            try {
              window.dispatchEvent(new CustomEvent('car-honk', { detail: { x: this.targetCar.position.x, z: this.targetCar.position.z } }));
            } catch {}
          }
        }
      }
    }
  }

  // Mientras dura la barra, Espacio la detiene sin saltar y Esc la cancela sin abrir la pausa.
  _onMinigameKey(e) {
    // El Espacio que detuvo la barra sigue siendo suyo hasta soltarlo: su repetición no es un salto.
    if (this._spaceOwned && e.code === 'Space' && e.repeat) {
      e.preventDefault?.();
      e.stopImmediatePropagation();
      return;
    }
    if (!this.minigameActive || this.game?.paused) return;
    if (e.code === 'Escape') {
      e._panelHandled = true;
      this._endMinigame(false, 'cancel');
    } else if (e.code === 'Space') {
      e.preventDefault?.();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      this._spaceOwned = true;
      const success = this.markerPos >= this.zoneStart && this.markerPos <= (this.zoneStart + this.zoneSize);
      if (this.theftType === 'mirror') {
        this._handleMirrorKey(success);
      } else {
        this._endMinigame(success, 'play');
      }
    }
  }

  // Actualiza la oscilación del marcador; si el jugador y la persona se separan, ya no hay a quién robarle.
  _updateMinigame(dt) {
    if (this.theftType === 'mirror') {
      const car = this.targetCar, player = this.game?.player?.position;
      if (car?.position && player && player.distanceTo(car.position) > 4.5) {
        this._endMinigame(false, 'cancel');
        return;
      }
      const speed = this.markerSpeed ?? 2.0;
      this.markerPos += this.markerDir * speed * dt;
      if (this.markerPos >= 1) {
        this.markerPos = 1;
        this.markerDir = -1;
      } else if (this.markerPos <= 0) {
        this.markerPos = 0;
        this.markerDir = 1;
      }
      if (this._dom) {
        this._dom.marker.style.left = `${this.markerPos * 100}%`;
      }
      return;
    }

    const npc = this.targetNpc, player = this.game?.player?.position;
    if (npc?.position && player && player.distanceTo(npc.position) > CONFIG.stealDistance * 2) {
      this._endMinigame(false, 'cancel');
      return;
    }
    const speed = this.markerSpeed ?? (CONFIG.markerSpeed * (1 + (this.targetNpc?.alerta ?? 0.3) * 0.5));
    this.markerPos += this.markerDir * speed * dt;
    if (this.markerPos >= 1) {
      this.markerPos = 1;
      this.markerDir = -1;
    } else if (this.markerPos <= 0) {
      this.markerPos = 0;
      this.markerDir = 1;
    }
    if (this._dom) {
      this._dom.marker.style.left = `${this.markerPos * 100}%`;
    }
  }

  // Concluye el minijuego aplicando botín o alertando al peatón.
  _endMinigame(success, reason) {
    this.minigameActive = false;
    if (this._dom) this._dom.box.hidden = true;

    if (this.theftType === 'mirror') {
      const car = this.targetCar;
      const cb = this._onMirrorComplete;
      this.theftType = null;
      this.targetCar = null;
      this._onMirrorComplete = null;
      if (reason === 'cancel') return;
      if (success && car) {
        this._toast('¡CRACK! ¡Retrovisor arrancado!', 'rare');
        if (typeof cb === 'function') cb(car);
        else this.game?.interaction?._executeCarTheft?.(car);
      } else if (car) {
        this._toast('¡Fallé al arrancar el retrovisor y sonó la alarma!', 'death');
        if (car.traffic) {
          this.game?.audio?.playMovingTheft?.(car);
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            try {
              window.dispatchEvent(new CustomEvent('mirror-stolen', { detail: { car } }));
            } catch {}
          }
        } else {
          this.game?.audio?.playCarAlarm?.(car);
        }
        this._alertPolice();
      }
      return;
    }

    const npc = this.targetNpc;
    if (npc?.isDead || npc?._disposed) { this.targetNpc = null; return; }
    if (reason === 'cancel') return;
    this.cooldown = CONFIG.globalCooldown;
    this._calma = 0;
    if (npc) npc._robadoTimer = CONFIG.npcCooldown;
    if (success) {
      const botin = botinDe(npc, CONFIG.lootItems);
      this._giveLoot(this._rango(CONFIG.lootMoneyCosquilleo, botin.plata), true, botin.objetos);
      this.game.audio?.play?.('pickup');
      this.game.stats?.addXP?.(XP_STEAL, this.game.talents);
      this.historial.limpios++;
      this._toast(this._ventaja?.posicion === 'espalda' ? 'Por la espalda, limpio: ni lo sintió.' : 'Cosquilleo limpio: nadie se dio cuenta.', 'rare');
      this._robbed(npc, false);
    } else {
      const bonus = this.game?.dog?.distractionBonus?.(this.game.player?.position) ?? 0;
      // «Mano suave» disimula mejor el fallo; de espaldas se nota menos y de frente más.
      const noticeChance = probabilidadDeAviso({
        alerta: npc?.alerta ?? 0.5, perro: bonus, ventaja: this._ventaja,
        talento: this.game?.talents?.getEffect?.('stealCaughtMult', 1) ?? 1, odds: this.ajustes
      });
      if (Math.random() < noticeChance) {
        this._alarmar(npc, 'pillado');
        this._toast('¡Me pillaron con las manos en la masa! El peatón gritó.', 'death');
        this._robbed(npc, true);
        this.game.witnesses?.report?.('robo', npc);
        // De último: los avisos caen uno encima del otro y este es el que hay que alcanzar a leer.
        this._alertPolice();
      } else {
        this._toast('Fallé el cosquilleo, pero disimulé.', 'warn');
      }
    }
  }

  // Ejecuta un robo directo agresivo con mayor botín y consecuencias.
  executeRoboDirecto(npc) {
    if (!this._canReach(npc)) return;
    this.cooldown = CONFIG.globalCooldown;
    npc._robadoTimer = CONFIG.npcCooldown;
    this._calma = 0;
    this.buscado = Math.min(3, this.buscado + 1);
    this._giveLoot(this._rango(CONFIG.lootMoneyDirect, botinDe(npc).plata), false);
    this._robbed(npc, true);
    this.game.witnesses?.report?.('robo', npc);
    this._alarmar(npc, tipoDeRaponazo(npc));
    const damage = CONFIG.directDamageMin + Math.random() * (CONFIG.directDamageMax - CONFIG.directDamageMin);
    if (!npc.defendAgainstTheft?.(this.game.player, damage, this.game.jornada?.franja?.golpe ?? 1))
      this._toast('¡Raponazo! El peatón se asustó.', 'warn');
    this._alertPolice();
  }

  /**
   * La víctima se entera y huye. Si tiene lista una frase grabada que cuadre con el robo ('pillado', 'raponazo' o
   * 'raponazo-sin-bolso'), la grita con su voz y su burbuja (AudioSystem.voces); si no, su grito de siempre.
   */
  _alarmar(npc, tipo) {
    const conVoz = !!npc && this.game.audio?.voces?.decirRobo?.(npc, tipo) === true;
    npc?.alarmedByTheft?.(this.game.player.position, conVoz);
  }

  /** El rango de plata según lo que carga cada quien, en cientos. */
  _rango([min, max], factor = 1) {
    const f = Number.isFinite(factor) ? factor : 1;
    return [Math.max(100, Math.round(min * f / 100) * 100), Math.max(100, Math.round(max * f / 100) * 100)];
  }

  /** Para guardar: los cosquilleos limpios, que son la mano que tiene. «Te tienen fichado» no se guarda. */
  serialize() { return { historial: { ...this.historial } }; }

  /** Una partida sin `robo` (anterior a esto) o con basura empieza de cero. Una cuenta enorme no da más que el tope (manoMult). */
  deserialize(data) {
    this.historial = HISTORIAL_VACIO();
    const limpios = data?.historial?.limpios;
    if (Number.isSafeInteger(limpios) && limpios > 0) this.historial.limpios = limpios;
  }

  // Robarle a alguien se sabe en la calle: la fama lo escucha (ver systems/StreetLife.js).
  _robbed(npc, noticed) {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    window.dispatchEvent(new CustomEvent('pedestrian-robbed', { detail: { npc, noticed } }));
  }

  // Una patrulla que lo ve lo persigue, igual que por un retrovisor robado.
  _alertPolice() {
    if (this.game.traffic) this.game.traffic.wantedLevel = this.buscado; // el robo de ahora ya cuenta
    if (this.game.traffic?.alertForTheft?.(this.game.player.position) && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('police-chase', {}));
    }
  }

  // Otorga botín aleatorio entre dinero e ítems al inventario del jugador.
  _giveLoot(moneyRange, includeItemChance, itemPool = CONFIG.lootItems) {
    // De noche y de madrugada la gente que queda en la calle carga más plata (JornadaSystem).
    const botin = this.game?.jornada?.franja?.botin ?? 1;
    const money = Math.round((moneyRange[0] + Math.random() * (moneyRange[1] - moneyRange[0])) * botin / 100) * 100;
    if (this.game.stats) this.game.stats.dinero += money;
    this._toast(`+${cop(money)}`, 'sell');
    if (includeItemChance && Math.random() < 0.4 && this.game.inventory) {
      const pool = itemPool?.length ? itemPool : CONFIG.lootItems;
      const itemId = pool[Math.floor(Math.random() * pool.length)];
      if (ITEMS[itemId]) {
        if (this.game.inventory.add(ITEMS[itemId], 1)) this._toast(`Robé: ${ITEMS[itemId].name}`, 'info');
        else this._toast(`No me cabe más en el costal: dejé ${ITEMS[itemId].name}.`, 'warn');
      }
    }
  }

  // Dispara una notificación toast en pantalla.
  _toast(text, type = 'info') {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('toast', { detail: { text, type } }));
    }
  }
}
