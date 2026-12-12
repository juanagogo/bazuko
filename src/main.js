import { LoadingScreen } from './ui/LoadingScreen.js';
import { letraLista } from './ui/letra.js';
import { startControlsHelp } from './ui/ControlsHelp.js';
import { openDeveloperNote } from './ui/DeveloperNote.js';
import { iniciarIntro } from './ui/Intro.js';

const loading = new LoadingScreen();
const opciones = new URLSearchParams(location.search);
try {
  loading.intro = iniciarIntro(opciones.get('intro') ?? import.meta.env.VITE_INTRO_INICIAL);
  await loading.stage('Preparando el juego…', 0);
  // Nada que dependa de la letra se crea antes de tenerla: ni el radar ni sus dibujos.
  await letraLista();
  const { Game } = await import('./core/game.js');
  await loading.intro?.entrada;
  const animaciones = opciones.get('animaciones') === 'mixamo-preview'
    ? 'mixamo-game-preview' : 'default';
  // Los materiales de calle ya son los de todos: ?aspecto=realista queda para no caer en el modelo liviano guardado.
  const modeloRealista = opciones.get('aspecto') === 'realista';
  const carroFisico = opciones.get('carro') === 'fisica';
  const game = new Game(document.getElementById('game-canvas'), {
    animaciones, modeloRealista, carroFisico, calidad: opciones.get('calidad')
  });
  await game.start(loading);
  startControlsHelp();
  openDeveloperNote(game);
} catch (error) {
  loading.intro?.cerrar();
  loading.error(error);
}
