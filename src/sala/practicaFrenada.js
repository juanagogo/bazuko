import { Vector3 } from 'three';
import { Car } from '../entities/Car.js';
import { CarjackSystem } from '../systems/CarjackSystem.js';
import { HuellasFrenada } from '../systems/HuellasFrenada.js';
import { RastrosChoque } from '../systems/RastrosChoque.js';
import { FrenadaPrecision, PISTA, limitesPista } from './frenadaPrecision.js';
import { montarPista } from './pistaFrenado.js';
import './practicaFrenada.css';

const PASOS = {
  salida: ['W', 'Acelere hasta la doble raya', 'Cruce la blanca a 40 km/h o más.'],
  control: ['W', 'Siga acelerando', 'Después de la blanca, frene en la amarilla.'],
  aproximar: ['W', 'Ya pasó la blanca', 'Aliste el freno de mano.'],
  frenar: ['Espacio', '¡Frene!', 'Suelte W y mantenga el freno.'],
  frenando: ['Espacio', 'Frenando', 'Detenga el carro sobre la amarilla.'],
  parando: ['Espacio', 'Mantenga el freno', 'Midiendo el parachoques…'],
  lento: ['N', 'Faltó velocidad', 'Pase la doble raya a 40 km/h o más.'],
  reversa: ['N', 'Hubo reversa', 'Intente parar de una sola vez.'],
  choque: ['N', 'Choque en la pista', 'Use C para mirar el carro y N para repetir.'],
  torcido: ['N', 'Quedó de lado', 'Cuadre el carro de frente a la raya.'],
  acierto: ['N', '¡En la franja!', ''],
  corto: ['N', 'Frenó muy pronto', ''],
  largo: ['N', 'Se pasó de la raya', '']
};
const texto = (n, valor) => { if (n.textContent !== valor) n.textContent = valor; };
const metros = n => (Math.abs(n) < 1 ? Math.round(Math.abs(n) * 100) + ' cm' : Math.abs(n).toFixed(2).replace('.', ',') + ' m');

function marcador() {
  const panel = document.createElement('section');
  panel.id = 'pista';
  panel.innerHTML = `<div class="pista-cabecera carton corte-c">
    <b id="pista-piso"></b><span>Mejor <strong id="pista-mejor"></strong></span>
    </div>
    <div class="pista-tablero carton corte-d">
      <div class="pista-velocidad"><b id="pista-velocidad"></b> km/h</div>
      <div class="pista-objetivo" role="status"><kbd></kbd><div><b id="pista-mensaje"></b><small></small></div></div>
      <div class="pista-faltan"><span></span><b></b></div>
    </div>`;
  document.body.append(panel);
  const buscar = s => panel.querySelector(s);
  const piso = buscar('#pista-piso'), mejor = buscar('#pista-mejor'), velocidad = buscar('#pista-velocidad');
  const tecla = buscar('kbd'), titulo = buscar('#pista-mensaje'), consejo = buscar('small');
  const tipo = buscar('.pista-faltan span'), cifra = buscar('.pista-faltan b');
  return (juez, rapidez) => {
    const { paso, distancia, resultado } = juez;
    texto(velocidad, String(Math.round(rapidez * 3.6)));
    const meta = juez.velocidadControl !== null;
    const falta = distancia - (meta ? 0 : PISTA.control - PISTA.meta);
    texto(tipo, resultado ? 'En la blanca' : meta ? 'Amarilla' : 'Blanca');
    texto(cifra, resultado ? (meta ? Math.round(juez.velocidadControl * 3.6) + ' km/h' : '—')
      : (falta < 0 ? '+' : '') + Math.abs(falta).toFixed(1).replace('.', ',') + ' m');
    if (panel.dataset.paso === paso && panel.dataset.piso === String(juez.mojado)) return;
    panel.dataset.paso = paso;
    panel.dataset.piso = String(juez.mojado);
    texto(piso, juez.mojado ? 'Pista mojada' : 'Pista seca');
    texto(mejor, juez.mejor === undefined ? '—' : metros(juez.mejor));
    const [k, mensaje, ayuda] = PASOS[paso];
    texto(tecla, k);
    texto(titulo, resultado?.record ? '¡Mejor marca!' : mensaje);
    texto(consejo, ayuda || 'A ' + metros(resultado.error) + ' de la línea. Pulse N para repetir.');
  };
}

export function practicaFrenada(sala) {
  const pista = montarPista(sala), mostrar = marcador(), juez = new FrenadaPrecision();
  const { scene, cameraRig, input } = sala;
  const car = new Car(scene, new Vector3(0, 0, PISTA.salida), Math.PI / 2, { kind: 'carro', model: 'sedanNoventero', variant: 4 });
  const huellas = new HuellasFrenada(scene);
  sala.rastrosChoque = new RastrosChoque(scene);
  sala.collisions = limitesPista();
  sala.weather = { wetness: 0 };
  sala.clock = { get lightsOn() { return sala.hour < 6 || sala.hour >= 20; } };
  const manejo = sala.carjack = new CarjackSystem(sala, { tablero: false });
  sala.silhouetteTest = () => false;
  const motores = [];
  let frontal = false;
  function repetir(mojado = juez.mojado) {
    manejo.reset();
    sala.rastrosChoque.reset();
    huellas.reset();
    sala.audio.actualizarDerrape(0);
    document.getElementById('sala-toasts').replaceChildren();
    juez.reiniciar(mojado);
    sala.weather.wetness = mojado ? 1 : 0;
    pista.mojar(mojado);
    car.reparar();
    car.position.set(0, 0, PISTA.salida);
    car.group.rotation.set(0, Math.PI / 2, 0);
    sala.stats.salud = 100;
    manejo.enter({ car, alVolante: true });
    frontal = false;
    cameraRig.trauma = 0;
    cameraRig.pitch = .26;
    cameraRig.lookOffset.set(0, 1.1, 0);
    cameraRig._snap = true;
    juez.medir(1 / 120, manejo);
    mostrar(juez, 0);
  }
  const alternarPiso = () => repetir(!juez.mojado);
  const mirar = () => { frontal = !frontal; cameraRig._snap = true; };
  const hora = () => {
    pista.cambiarHora(sala.hour);
    car.setNight(sala.clock.lightsOn);
  };
  repetir();
  hora();
  document.getElementById('sala-ayuda').textContent =
    'W acelerar · A y D girar · S reversa · Espacio frenar · C cámara · M cambiar piso · N repetir · Esc pausa';

  sala.updaters.add(dt => {
    manejo.update(dt, input);
    car.update(dt);
    sala.rastrosChoque.update(dt, sala.world.active);
    sala.audio.actualizarDerrape(huellas.update(dt, manejo));
    motores[0] = manejo.audioEntry;
    sala.audio.vehicles.update(dt, car.position, motores);
    juez.medir(dt, manejo);
    mostrar(juez, Math.hypot(manejo.speed, manejo.velocidadLateral));
  });

  // La cámara y las ruedas comparten pose interpolada. El siguiente paso
  // del motor parte siempre de la posición física que acaba de resolver.
  const posicion = new Vector3();
  let angulo;
  sala.beforeRender.add(camera => {
    posicion.copy(car.position);
    angulo = car.group.rotation.y;
    if (manejo.posicionVisual) {
      car.position.copy(manejo.posicionVisual);
      car.group.rotation.y = manejo.rumboVisual;
    }
    if (frontal) {
      const { x, z } = car.position, h = car.group.rotation.y;
      const s = Math.sin(h), c = Math.cos(h);
      camera.position.set(x + 4.1 * c - 3.25 * s, 2.55, z - 4.1 * s - 3.25 * c);
      camera.lookAt(x + .45 * c, .78, z - .45 * s);
      camera.updateMatrixWorld(true);
    }
  });
  sala.afterRender.add(() => {
    car.position.copy(posicion);
    car.group.rotation.y = angulo;
    car.group.updateMatrixWorld();
  });
  window.addEventListener('pagehide', e => {
    if (e.persisted) return;
    manejo.dispose(); car.dispose(); huellas.dispose();
    sala.rastrosChoque.dispose(); pista.dispose();
  });
  return {
    alCambiarHora: hora, repetir: () => repetir(),
    atajos(teclas) {
      if (teclas.consumePress('KeyM')) alternarPiso();
      if (teclas.consumePress('KeyC')) mirar();
      teclas.consumePress('KeyY'); // En la pista siempre se está al volante.
    },
    acciones: [{ texto: 'Cambiar piso', hacer: alternarPiso }, { texto: 'Cambiar cámara', hacer: mirar }],
    estado: () => 'Mejor en seco · ' + (juez.marcas.has(false) ? metros(juez.marcas.get(false)) : '—') +
      '\nMejor en mojado · ' + (juez.marcas.has(true) ? metros(juez.marcas.get(true)) : '—')
  };
}
