import assert from 'node:assert/strict';
import { test } from 'node:test';
import { caja, carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

const cadencias = [[30], [60], [120], [144], [144, 55, 90, 30, 240]];

function haciaEsquina(t, desfase, rapidez) {
  const salida = rapidez ? 20 : 0;
  const carro = carroDePrueba({ x: salida + desfase, z: -salida, rumbo: Math.PI / 4 });
  const muros = [caja(24, -100, 24.12, 40), caja(-30, -24.12, 100, -24)];
  const escena = escenario(t, { carro, estaticas: muros, opciones: { fisica: false } });
  subir(escena);
  escena.sistema.speed = rapidez;
  return escena;
}

function golpes(escena, cadencia) {
  let salud = escena.juego.stats.salud;
  const descuentos = [], mando = entrada(1);
  let tiempo = 0;
  for (let cuadro = 0; tiempo < 6; cuadro++) {
    const dt = Math.min(6 - tiempo, 1 / cadencia[cuadro % cadencia.length]);
    escena.sistema.update(dt, mando);
    tiempo += dt;
    const actual = escena.juego.stats.salud;
    if (actual < salud) descuentos.push(salud - actual);
    salud = actual;
  }
  const avisos = escena.avisos.filter(aviso => aviso === '¡Me estrellé!').length;
  return { descuentos, avisos };
}

function llegarAPrimeraCara(escena) {
  const mando = entrada(1);
  for (let i = 0; i < 120 && Math.abs(escena.sistema.velocidadLateral) < 1; i++) escena.sistema.update(1 / 120, mando);
  assert.ok(Math.abs(escena.sistema.velocidadLateral) > 1, 'ya tocó la primera cara');
}

test('llegar descentrado a una esquina causa un solo golpe a distintas frecuencias y con cuadros irregulares', t => {
  for (const cadencia of cadencias) {
    for (const rapidez of [0, 15]) {
      for (const desfase of [-.1, .1, .325]) {
        const escena = haciaEsquina(t, desfase, rapidez);
        assert.deepEqual(golpes(escena, cadencia), { descuentos: [5], avisos: 1 },
          `${cadencia} Hz, salida a ${rapidez} m/s, desfase ${desfase} m`);
      }
    }
  }
});

test('si el sedán alcanza el segundo muro tras salir del primero, cada impacto conserva su daño y su aviso', t => {
  for (const cadencia of cadencias) {
    for (const [desfase, rapidez] of [[.55, 15], [2, 0]]) {
      const escena = haciaEsquina(t, desfase, rapidez);
      assert.deepEqual(golpes(escena, cadencia), { descuentos: [4, 3], avisos: 2 }, `${cadencia} Hz`);
    }
  }
});

test('si un obstáculo móvil se retira entre ambas caras solo cuenta el contacto que ocurrió', t => {
  const escena = haciaEsquina(t, .1, 15);
  const colisiones = escena.juego.collisions;
  const [muro, movil] = colisiones.colliders;
  colisiones.colliders = [muro];
  colisiones.dynamicColliders = [movil];
  llegarAPrimeraCara(escena);
  colisiones.dynamicColliders = [];
  manejar(escena, .2, entrada(1), 120);
  assert.equal(escena.juego.stats.salud, 96);
  assert.equal(escena.avisos.filter(aviso => aviso === '¡Me estrellé!').length, 1);
});

test('la muerte durante un choque conserva la salud en cero y la reaparición empieza con la salud recuperada', t => {
  for (const reaparece of [false, true]) {
    const escena = haciaEsquina(t, .1, 15);
    llegarAPrimeraCara(escena);
    escena.juego.stats.salud = reaparece ? 60 : 0;
    escena.juego._deathPending = reaparece;
    escena.sistema.reset();
    assert.equal(escena.juego.stats.salud, reaparece ? 60 : 0);
    assert.equal(escena.avisos.filter(aviso => aviso === '¡Me estrellé!').length, 0);
  }
});
