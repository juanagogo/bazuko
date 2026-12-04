import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4, PointLight, Scene, Vector3 } from 'three';
import { CameraRig } from '../src/core/Camera.js';
import { ContactShadows } from '../src/core/ContactShadows.js';
import { LocalLights } from '../src/core/LocalLights.js';
import { Game } from '../src/core/game.js';
import { PhotoMode } from '../src/ui/PhotoMode.js';
import { alVolante, caja, completarTransicion, entrada, escenario, subir } from './helpers/carjack-fisica.js';

function montar(t, ajustes = {}) {
  const pista = escenario(t, { opciones: { fisica: false }, ...ajustes });
  const { juego, carro } = pista, ciudad = new Scene(), vistas = [];
  Object.setPrototypeOf(juego, Game.prototype);
  Object.assign(window, { innerWidth: 1280, innerHeight: 720 });
  ciudad.add(carro.group, juego.player.root);
  const faro = new PointLight(0xffffff, 2, 15);
  faro.position.set(1, .6, .2);
  carro.group.add(faro);
  Object.assign(juego, {
    sceneMgr: { scene: ciudad }, cameraRig: new CameraRig(ciudad, new EventTarget()),
    localLights: new LocalLights(ciudad, 1), contactShadows: new ContactShadows(ciudad),
    _contactVehicles: [carro], _contactShadowFrame: { player: juego.player, groundHeight: juego.world.active.getMovementGroundHeight },
    _effectiveQuality: 'alta', performanceHUD: { update: () => false },
    renderer: { effectiveQuality: 'alta', resolution: { resetWindow() {} }, render(scene) {
      scene.updateMatrixWorld();
      vistas.push({ posicion: new Vector3().setFromMatrixPosition(carro.group.matrixWorld), rumbo: carro.group.rotation.y });
    } }
  });
  t.after(() => { juego.localLights.dispose(); juego.contactShadows.dispose(); });
  return { ...pista, faro, vistas };
}

function dibujar(pista, dt, activo = true) {
  const { juego, vistas } = pista;
  juego.seguirConCamara(dt, juego.player.speed, false, juego.player.movement);
  juego._renderFrame(vistas.length * 1000 * dt, activo);
  return vistas.at(-1);
}

test('el carro, la cámara, la luz y la sombra avanzan juntos a 75, 144 y 240 Hz sobre una rampa', t => {
  for (const hz of [75, 144, 240]) {
    const pista = montar(t, { suelo: x => .08 * x });
    const { sistema, carro, juego, faro } = pista, mando = entrada(1);
    subir(pista);
    sistema.speed = 15;
    let anterior;
    for (let i = 0; i < hz; i++) {
      sistema.update(1 / hz, mando);
      const fisica = carro.position.clone(), vista = dibujar(pista, 1 / hz).posicion;
      if (i > 3) assert.ok(Math.abs(vista.x - anterior.x - 15 / hz) < 1e-8, `${hz} Hz, cuadro ${i}`);
      anterior = vista;
      assert.ok(vista.distanceTo(sistema.posicionVisual) < 1e-9);
      assert.ok(Math.abs(vista.y - .08 * vista.x) < 1e-8);
      assert.ok(Math.abs(juego.cameraRig._look.x - vista.x) < 1e-9);
      assert.ok(juego.localLights.pool[0].position.distanceTo(vista.clone().add(faro.position)) < 1e-9);
      const sombra = new Matrix4();
      assert.equal(juego.contactShadows.vehicles.count, 1);
      juego.contactShadows.vehicles.getMatrixAt(0, sombra);
      assert.ok(Math.abs(sombra.elements[12] - vista.x) < 1e-5);
      assert.ok(Math.abs(sombra.elements[13] - vista.y - .02) < 1e-5);
      assert.equal(juego.contactShadows.actors.count, 0, 'el conductor oculto no proyecta la sombra del peatón');
      assert.ok(carro.position.equals(fisica));
      assert.ok(juego.player.position.equals(fisica) && juego.player.root.position.equals(fisica));
    }
  }
});

test('la pose dibujada se detiene en el muro y queda congelada durante la pausa y la foto', t => {
  const pista = montar(t, { estaticas: [caja(3.1, -5, 3.3, 5)] });
  const { sistema, carro, juego, avisos } = pista, mando = entrada(1);
  subir(pista);
  sistema.speed = 15;
  for (let i = 0; i < 80; i++) {
    sistema.update(1 / 240, mando);
    const vista = dibujar(pista, 1 / 240);
    assert.ok(vista.posicion.x + carro.length / 2 <= 3.1 + 1e-8);
    assert.ok(carro.position.x + carro.length / 2 <= 3.1 + 1e-8);
  }
  assert.equal(avisos.filter(aviso => aviso === '¡Me estrellé!').length, 1);
  const fisica = carro.position.clone(), visual = sistema.posicionVisual.clone();
  const foto = Object.assign(Object.create(PhotoMode.prototype), { game: juego, _syncCameraView() {} });
  juego.input = entrada();
  for (let i = 0; i < 10; i++) {
    foto.update(1 / 60);
    juego._renderFrame(1000 + i * 17, false);
    assert.ok(pista.vistas.at(-1).posicion.equals(visual));
    assert.ok(Math.abs(juego.cameraRig._look.x - visual.x) < 1e-9);
    assert.ok(carro.position.equals(fisica));
  }
});

test('la cámara acompaña al peatón al subir y bajar, y en Rapier sigue la pose de su chasis', async t => {
  const pista = montar(t), { sistema, carro, juego } = pista;
  sistema.enter({ car: carro });
  for (const fase of ['enter', 'exit']) {
    assert.equal(sistema.transition.kind, fase);
    assert.ok(dibujar(pista, 1 / 60).posicion.equals(carro.position));
    assert.equal(juego.cameraRig._look.z, juego.player.position.z);
    assert.notEqual(juego.cameraRig._look.z, carro.position.z);
    completarTransicion(pista);
    if (fase === 'enter') {
      sistema.update(1 / 60, entrada(1));
      sistema.update(1 / 60, entrada(0, 0, false, true));
    }
  }
  const rapier = montar(t, { opciones: { fisica: true } });
  await alVolante(rapier);
  for (let i = 0; i < 30; i++) {
    rapier.sistema.update(1 / 144, entrada(1));
    const vista = dibujar(rapier, 1 / 144);
    assert.ok(vista.posicion.equals(rapier.carro.position));
    assert.equal(rapier.juego.cameraRig._look.x, rapier.carro.position.x);
  }
});

test('un fallo al dibujar restaura posición, rumbo y matrices de la carrocería', t => {
  const pista = montar(t), { sistema, carro, juego, faro } = pista;
  subir(pista);
  sistema.speed = 12;
  sistema.update(1 / 30, entrada(1, 1));
  const fisica = carro.position.clone(), rumbo = carro.group.rotation.y;
  const luzFisica = faro.getWorldPosition(new Vector3());
  assert.notEqual(sistema.rumboVisual, rumbo);
  juego.renderer.render = ciudad => {
    ciudad.updateMatrixWorld();
    assert.equal(carro.group.rotation.y, sistema.rumboVisual);
    assert.ok(carro.position.equals(sistema.posicionVisual));
    assert.ok(juego.player.position.equals(fisica));
    throw new Error('render interrumpido');
  };
  assert.throws(() => dibujar(pista, 1 / 30), /render interrumpido/);
  assert.ok(carro.position.equals(fisica));
  assert.equal(carro.group.rotation.y, rumbo);
  assert.ok(new Vector3().setFromMatrixPosition(faro.matrixWorld).distanceTo(luzFisica) < 1e-9);
});
