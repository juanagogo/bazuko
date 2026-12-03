import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bogota } from '../src/world/districts/Bogota.js';
import { buildColpatriaViaduct } from '../src/world/bogota/ColpatriaViaduct.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { OrientedBox } from '../src/utils/OrientedBox.js';
import { prepararCarroFisico } from '../src/systems/CarroFisico.js';
import { alVolante, caja, carroDePrueba, entrada, escenario, manejar, subir } from './helpers/carjack-fisica.js';

const ciudad = new Bogota(), calles = new CollisionSystem();
ciudad.map = ciudad._layout();
ciudad._buildCollisions(ciudad.map, calles);
buildColpatriaViaduct(ciudad.map, { collisions: calles });

function frenteNormal(carro, cara) {
  const angulo = carro.group.rotation.y - cara;
  return (carro.length * Math.abs(Math.sin(angulo)) + carro.width * Math.abs(Math.cos(angulo))) / 2;
}

// Todos llegan con la misma carrera. El muro tiene 14 cm de grosor y está girado respecto al mundo.
function contraMuro(t, grados, sentido, opciones) {
  const cara = .64, angulo = grados * Math.PI / 180, rumbo = cara + angulo;
  const c = Math.cos(cara), s = Math.sin(cara), grosor = .07;
  const carro = carroDePrueba({ rumbo });
  const carrera = sentido < 0 ? 9 : 25;
  const u = -sentido * Math.cos(angulo) * carrera;
  const n = grosor + frenteNormal(carro, cara) + sentido * Math.sin(angulo) * carrera;
  carro.position.set(u * c + n * s, 0, -u * s + n * c);
  const pared = caja(0, 0, 0, 0);
  pared.obb = new OrientedBox();
  pared.obb.center.set(0, 1, 0);
  pared.obb.halfSize.set(80, 1, grosor);
  pared.obb.setYaw(cara);
  pared.obb.getBounds(pared.box);
  const escena = escenario(t, { carro, estaticas: [pared], opciones });
  const tangencial = () => carro.position.x * c - carro.position.z * s;
  const separacion = () => carro.position.x * s + carro.position.z * c - frenteNormal(carro, cara) - grosor;
  return { ...escena, tangencial, separacion, rumbo };
}

for (const fisica of [false, true]) {
  const modo = fisica ? 'Rapier' : 'habitual';
  test(`el sedán roza la fachada de Colpatria a 54 km/h y sigue a lo largo de ella con conducción ${modo}`, async t => {
    const avances = [];
    for (const hz of [30, 60, 120]) {
      const x = 63.9, z = 134, rumbo = -Math.PI / 2 + .16;
      const suelo = ciudad.getMovementGroundHeight.bind(ciudad);
      const carro = carroDePrueba({ x, z, y: suelo(x, z, 0), rumbo });
      const e = escenario(t, { carro, suelo, estaticas: calles.colliders, opciones: { fisica } });
      if (fisica) await alVolante(e); else subir(e);
      manejar(e, 2.8, entrada(1), hz);
      const alLlegar = carro.position.z;
      assert.ok(carro.position.x > 67.5 && alLlegar > 157 && alLlegar < 161, 'alcanza la fachada oeste');
      manejar(e, .8, entrada(1), hz, () => {
        const frente = carro.position.x + frenteNormal(carro, -Math.PI / 2);
        assert.ok(frente <= 69 + (fisica ? .06 : .0001), 'la carrocería no pasa al otro lado de la fachada');
        assert.ok(e.sistema.speed > 10, 'el roce conserva la marcha');
      });
      avances.push(carro.position.z - alLlegar);
      assert.equal(e.juego.stats.salud, 100);
      assert.ok(!e.avisos.includes('¡Me estrellé!'));
    }
    assert.ok(Math.min(...avances) > 10 && Math.max(...avances) - Math.min(...avances) < .35, String(avances));
  });

  test(`un muro diagonal separa el roce en ambos sentidos, el golpe oblicuo y el frontal con conducción ${modo}`, async t => {
    for (const hz of [30, 60, 120]) {
      const danos = [];
      for (const [grados, sentido] of [[-9, -1], [9, 1], [52, 1], [90, 1]]) {
        const e = contraMuro(t, grados, sentido, { fisica });
        if (fisica) await alVolante(e); else subir(e);
        let desde, cuadros = 0, rapidezPrevia = 0, retrocedio = false;
        const mando = entrada(sentido);
        for (let i = 0; i < 8 * hz; i++) {
          e.sistema.update(1 / hz, mando);
          const margen = e.separacion();
          assert.ok(margen > (fisica ? -.09 : -.0001), `margen ${margen} con ${grados}° a ${hz} Hz`);
          if (margen > .5) rapidezPrevia = Math.max(rapidezPrevia, sentido * e.sistema.speed);
          if (margen < .16) desde ??= e.tangencial();
          if (desde !== undefined) {
            retrocedio ||= e.sistema.speed < -.1;
            if (++cuadros >= .8 * hz) break;
          }
        }
        assert.ok(rapidezPrevia > (sentido < 0 ? 4.98 : 14.98) && cuadros >= .8 * hz);
        const avance = (e.tangencial() - desde) * sentido, giro = Math.abs(e.carro.group.rotation.y - e.rumbo);
        const dano = 100 - e.juego.stats.salud;
        danos.push(dano);
        assert.equal(e.avisos.filter(texto => texto === '¡Me estrellé!').length, dano ? 1 : 0);
        if (Math.abs(grados) < 10) assert.ok(dano === 0 && avance > (sentido < 0 ? 3 : 9) && giro < .35);
        if (grados === 52) assert.ok(avance > 1.5 && giro < 1);
        if (grados === 90) assert.ok(retrocedio && Math.abs(avance) < .12 && giro < .06, 'rebote frontal sin trompo');
      }
      assert.ok(danos[2] > 0 && danos[2] < danos[3], `daños por ángulo: ${danos}`);
    }
  });

  test(`al encarar una esquina simétrica con conducción ${modo} ambas paredes detienen el carro sin hacerlo girar`, async t => {
    for (const hz of [30, 60, 120]) {
      for (const contrario of [false, true]) {
        const rumbo = Math.PI / 4, carro = carroDePrueba({ rumbo });
        const muros = [caja(24, -100, 24.12, 40), caja(-30, -24.12, 100, -24)];
        const e = escenario(t, { carro, opciones: { fisica }, estaticas: contrario ? muros.reverse() : muros });
        if (fisica) await alVolante(e); else subir(e);
        let previa = 0;
        manejar(e, 6, entrada(1), hz, () => {
          const limite = fisica ? 24.10 : 24;
          assert.ok(carro.position.x + frenteNormal(carro, -Math.PI / 2) <= limite);
          assert.ok(-carro.position.z + frenteNormal(carro, 0) <= limite);
          assert.ok(Math.abs(carro.group.rotation.y - rumbo) < .015, 'los dos contactos equilibran sus pares de giro');
          previa = Math.max(previa, e.sistema.speed);
        });
        assert.ok(previa > 14.98 && Math.abs(e.sistema.speed) < .15);
        assert.ok(Math.abs(carro.position.x + carro.position.z) < .025, 'se detiene sobre la bisectriz');
        assert.equal(e.avisos.filter(aviso => aviso === '¡Me estrellé!').length, 1);
      }
    }
  });
}

test('un choque que deja el carro cruzado conserva su deslizamiento al cargar Rapier y exige frenar antes de bajarse', async t => {
  const carga = Promise.withResolvers();
  const e = contraMuro(t, 68, 1, { fisica: true, cargarFisica: () => carga.promise });
  subir(e);
  for (let i = 0; i < 360 && Math.abs(e.sistema.velocidadLateral) < 3; i++) e.sistema.update(1 / 60, entrada(1));
  const v = e.sistema.speed, lateral = e.sistema.velocidadLateral, angular = e.sistema.giroChoque;
  assert.ok(Math.abs(v) < 2 && Math.abs(lateral) > 3 && Math.abs(angular) > .5);
  e.sistema.update(0, entrada(0, 0, false, true));
  assert.ok(e.sistema.driving && e.avisos.includes('Tengo que frenar antes de bajarme.'));
  carga.resolve(await prepararCarroFisico());
  const { chasis } = await e.sistema.fisicaLista;
  const mundo = chasis.linvel(), h = e.carro.group.rotation.y;
  assert.ok(Math.abs(mundo.x * Math.cos(h) - mundo.z * Math.sin(h) - v) < .001);
  assert.ok(Math.abs(mundo.x * Math.sin(h) + mundo.z * Math.cos(h) - lateral) < .001);
  assert.ok(Math.abs(chasis.angvel().y - angular) < .001);
});
