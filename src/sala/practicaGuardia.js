import { CanvasTexture, CircleGeometry, Mesh, MeshStandardMaterial, SRGBColorSpace, Vector3 } from 'three';
import { Npc, NPC_COMBAT, randomStreetLook } from '../entities/Npc.js';
import { seededRandom } from '../entities/npc/mind.js';
import { PolvoGolpes } from '../systems/PolvoGolpes.js';
import { limitesPatio } from './limitesPatio.js';

const PASOS = {
  inicio: ['G', 'Empezar con un puño', 'Espere la señal para cubrirse.'],
  esperar: ['…', 'Atento al rival', 'Ya viene la respuesta.'],
  aviso: ['U', '¡Cubrirme ahora!', 'Mantenga la tecla hasta el contacto.'],
  justo: ['G', '¡Bloqueo a tiempo!', 'Suelte U y responda con G.'],
  respuesta: ['N', '¡Bloqueo y respuesta!', 'Otra ronda'],
  cubierto: ['N', 'Defensa parcial', 'Espere un poco más antes de pulsar U.'],
  fuera: ['N', 'Fuera de alcance', 'El golpe pasó de largo.'],
  golpe: ['N', 'Entró el golpe', 'Mire de frente y mantenga U al ver la señal.'],
  interrumpido: ['N', 'El rival se retiró', 'Para practicar la guardia, empiece con un solo puño.'],
  final: ['N', '¡Bloqueo a tiempo!', 'Otra ronda']
};

// La raya permite comparar el retroceso y el paso de vuelta. Una sola
// superficie para toda la sesión, también cuando se repite el ejercicio.
function pintarPiso(sala) {
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = 1024;
  const ctx = lienzo.getContext('2d'), azar = seededRandom(730);
  ctx.fillStyle = '#335452';
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.fillStyle = '#3e6260';
  ctx.beginPath(); ctx.arc(512, 512, 453, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#d4cbb4';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(512, 512, 480, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#d4cbb4';
  ctx.fillRect(59, 510, 906, 4);
  for (const y of [443, 581]) ctx.fillRect(441, y - 5, 142, 10);
  // Pintura gastada, sin consumir el azar del juego.
  for (let i = 0; i < 21000; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(26,39,36,.12)' : 'rgba(228,223,207,.06)';
    ctx.fillRect(azar() * 1024, azar() * 1024, 1 + azar() * 7, 1 + azar() * 2);
  }
  const map = new CanvasTexture(lienzo);
  map.colorSpace = SRGBColorSpace;
  const piso = new Mesh(new CircleGeometry(2.85, 96), new MeshStandardMaterial({ map, roughness: .95 }));
  piso.position.set(0, .004, .51);
  piso.rotation.x = -Math.PI / 2;
  piso.receiveShadow = true;
  sala.scene.add(piso);
  window.addEventListener('pagehide', e => {
    if (e.persisted) return;
    piso.removeFromParent();
    piso.geometry.dispose(); piso.material.dispose(); map.dispose();
  });
}

// Un solo intercambio por ronda. La sala usa los mismos cuerpos, tiempos,
// energía y prueba de contacto de la ciudad. El cartel solo lee el resultado.
export async function practicaGuardia(sala) {
  const { player, cameraRig, stats } = sala;
  const [{ montarCancha }, look] = await Promise.all([
    import('./canchaBarrio.js'), randomStreetLook({ random: seededRandom(104) })
  ]);
  const cancha = montarCancha(sala);
  sala.collisions = limitesPatio(cancha.limites, 3);
  player.polvoGolpes = new PolvoGolpes(sala.scene);
  window.addEventListener('pagehide', e => {
    if (!e.persisted) { player.polvoGolpes.dispose(); cancha.dispose(); }
  });
  pintarPiso(sala);
  const contexto = { player: player.position, camera: cameraRig.camera };
  const cartel = document.createElement('div');
  cartel.id = 'sala-guardia';
  cartel.className = 'carton corte-d';
  cartel.setAttribute('role', 'status');
  cartel.innerHTML = '<kbd></kbd><div><b></b><small></small></div><span>A tiempo<strong>0 / 0</strong></span>';
  document.body.appendChild(cartel);
  document.getElementById('sala-ayuda').textContent = 'G empezar y responder · U cubrirme · N repetir · Esc pausa · Arrastrar para girar la cámara';
  const marcador = cartel.querySelector('strong');
  const tecla = cartel.querySelector('kbd'), titulo = cartel.querySelector('b'), ayuda = cartel.querySelector('small');
  let rival, paso, contacto, aciertos = 0, intentos = 0;
  function anunciar(nuevo) {
    if (paso === nuevo) return;
    paso = cartel.dataset.paso = nuevo;
    const [key, mensaje, detalle] = PASOS[nuevo];
    tecla.textContent = key;
    titulo.textContent = mensaje;
    ayuda.textContent = detalle;
  }

  function repetir() {
    rival?.dispose();
    sala.npcs.length = 0;
    document.getElementById('sala-toasts')?.replaceChildren();
    sala.resetPlayer();
    player.clearVehicleImpact();
    player.resetGrounding();
    player.polvoGolpes.limpiar();
    player.melee.cooldownRemaining = 0;
    player.root.rotation.set(0, 0, 0);
    stats.salud = stats.energia = 100;
    sala.steal.buscado = 0;
    cameraRig.yaw = 1.94;
    cameraRig.trauma = 0;
    cameraRig.pitch = .12;
    cameraRig.distance = 3.5;
    cameraRig.lookOffset.set(0, 1.06, .48);
    rival = new Npc(sala.scene, new Vector3(0, 0, 1.02), {
      look, facing: Math.PI, wander: 0, defenseResolve: 1, carriesKnife: false, collisions: sala.collisions
    });
    rival.looted = true;
    sala.npcs.push(rival);
    contacto = null;
    anunciar('inicio');
  }
  repetir();
  await rival.preload();
  sala.silhouetteTest = () => false;
  sala.updaters.add(dt => {
    const andando = player.isGrounded && player.speed > .25 && !player.isStunned;
    sala.audio.updateSteps(andando, player.state === 'run', 'floor', false, player.speed * dt, dt);
    // A velocidad alta el contacto y la salida de la recuperación pueden
    // ocurrir en un mismo cuadro. Conservar el gesto que se está evaluando.
    const gesto = rival._counter;
    rival.update(dt, contexto);
    if (contacto) {
      if (paso === 'justo') {
        if (rival.health < contacto.salud) anunciar('respuesta');
        else if ((contacto.espera -= dt) <= 0) anunciar('final');
      }
      return;
    }
    if (gesto?.resultado) {
      intentos++;
      if (gesto.resultado === 'justo') aciertos++;
      marcador.textContent = `${aciertos} / ${intentos}`;
      contacto = { salud: rival.health, espera: .95 };
      anunciar(gesto.resultado);
    } else if (gesto) {
      const falta = NPC_COMBAT.counterWindup - gesto.elapsed;
      anunciar(gesto.phase === 'windup' && falta <= .31 ? 'aviso' : 'esperar');
    } else if (rival.health < rival.maxHealth) anunciar('interrumpido');
  });
  return {
    repetir, alCambiarHora: cancha.cambiarHora,
    estado: () => `Bloqueos a tiempo · ${aciertos} de ${intentos}\nSalud ${Math.round(stats.salud)} · Energía ${Math.round(stats.energia)}`
  };
}
