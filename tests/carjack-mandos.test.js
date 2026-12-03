import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alVolante, carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

async function preparar(t, fisica, carro = carroDePrueba()) {
  const escena = escenario(t, { carro, opciones: { fisica } });
  if (fisica) await alVolante(escena);
  else subir(escena);
  const ruedas = { giro: 0, frenando: false };
  carro.animateDrive = (_, frenando, { steering }) => { ruedas.giro = steering; ruedas.frenando = frenando; };
  return { ...escena, ruedas };
}

for (const fisica of [false, true]) {
  const modo = fisica ? 'Rapier' : 'habitual';

  test(`al corregir el carril a 54 km/h, A y D pasan por el centro con el manejo ${modo}`, async t => {
    const recorridos = [];
    for (const hz of [30, 60, 120]) {
      const e = await preparar(t, fisica), rumbo = () => e.carro.group.rotation.y;
      manejar(e, 4, entrada(1), hz);
      const recta = rumbo();
      manejar(e, .10, entrada(1, 1), hz);
      const toque = rumbo() - recta, giroToque = e.ruedas.giro;
      assert.ok(toque > .004 && toque < .024, `rumbo con un toque de 100 ms: ${toque} rad`);
      manejar(e, .5, entrada(1, 1), hz);
      const curva = rumbo() - recta, giroSostenido = e.ruedas.giro;
      assert.ok(curva > .19 && curva < .42, `rumbo con 600 ms: ${curva} rad`);
      assert.ok(giroToque > 0 && giroToque < giroSostenido / 2);
      assert.ok(giroSostenido > .07 && giroSostenido < .16);
      recorridos.push([toque, curva, e.carro.position.z]);

      manejar(e, 1 / 30, entrada(1, -1), hz);
      assert.ok(e.ruedas.giro > 0 && e.ruedas.giro < giroSostenido, 'al cambiar de A a D el eje primero se endereza');
      manejar(e, .7, entrada(1, -1), hz);
      assert.ok(e.ruedas.giro < -.07);
      manejar(e, .3, entrada(1), hz);
      assert.equal(e.ruedas.giro, 0, 'al soltar se centra por completo');
    }
    for (const [toque, curva, lateral] of recorridos.slice(1)) {
      assert.ok(Math.abs(toque - recorridos[0][0]) < .003 && Math.abs(curva - recorridos[0][1]) < .005);
      assert.ok(Math.abs(lateral - recorridos[0][2]) < .07, 'la maniobra lleva al mismo carril a distintas frecuencias');
    }
  });

  test(`al parquear con manejo ${modo} las ruedas giran en el sitio y el compacto necesita menos radio que la pickup`, async t => {
    const curvaturas = [];
    for (const [largo, ancho, batalla] of [[3.64, 1.60, 2.38], [5.30, 1.85, 3.08]]) {
      const carro = carroDePrueba({ largo, ancho });
      carro.vehicle.wheelbase = batalla;
      const e = await preparar(t, fisica, carro);
      manejar(e, .5, entrada(0, 1));
      assert.ok(Math.abs(carro.group.rotation.y) < .001 && Math.hypot(carro.position.x, carro.position.z) < .005);
      assert.ok(e.ruedas.giro > .48, 'el volante permite un giro cerrado desde el puesto');
      let distancia = 0, x = carro.position.x, z = carro.position.z;
      manejar(e, .65, entrada(1, 1), 60, () => {
        distancia += Math.hypot(carro.position.x - x, carro.position.z - z);
        x = carro.position.x;
        z = carro.position.z;
      });
      assert.ok(distancia > 1);
      curvaturas.push(carro.group.rotation.y / distancia);
    }
    assert.ok(curvaturas[0] > curvaturas[1] * 1.12, `curvaturas con batalla corta y larga: ${curvaturas}`);
  });

  test(`el cambio de sentido ${modo} enciende stops, detiene el carro y solo después entrega potencia`, async t => {
    for (const hz of [30, 60, 120]) {
      const e = await preparar(t, fisica);
      manejar(e, 4, entrada(1), hz);
      for (const sentido of [-1, 1]) {
        let tiempoQuieto = 0, frenoEnMarcha = false, inicioMarcha = false;
        const anterior = -sentido;
        manejar(e, 3, entrada(sentido), hz, () => {
          const v = e.sistema.speed;
          if (v * anterior > .2 && e.ruedas.frenando) frenoEnMarcha = true;
          if (Math.abs(v) < .025) {
            assert.ok(e.ruedas.frenando, 'mantiene la luz de freno mientras espera el cambio');
            tiempoQuieto += 1 / hz;
          }
          if (v * sentido > .3) {
            if (!inicioMarcha) assert.ok(frenoEnMarcha && tiempoQuieto >= .18 && tiempoQuieto <= .28,
              `parada antes de cambiar: ${tiempoQuieto} s a ${hz} Hz`);
            assert.equal(e.ruedas.frenando, false);
            inicioMarcha = true;
          }
        });
        assert.ok(inicioMarcha, 'mantener la tecla permite arrancar en el nuevo sentido');
      }
    }
  });
}
