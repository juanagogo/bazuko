import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4, Mesh, PointLight, Scene, Vector3 } from 'three';
import { CameraRig } from '../src/core/Camera.js';
import { ContactShadows } from '../src/core/ContactShadows.js';
import { LocalLights } from '../src/core/LocalLights.js';
import { Game } from '../src/core/game.js';
import { Car } from '../src/entities/Car.js';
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

test('al volante la cámara sigue la velocidad sin pisadas ni el empuje de correr con Shift', t => {
  const pista = montar(t), { juego, sistema } = pista, rig = juego.cameraRig;
  subir(pista);
  rig.reducedMotion = false;
  rig._bobAmount = .03;
  const altura = rig.lookOffset.y + juego.player.position.y;
  const seguir = correr => {
    for (let i = 0; i < 90; i++) {
      juego.seguirConCamara(1 / 60, sistema.speed, correr, juego.player.movement);
      assert.ok(Math.abs(rig._look.y - altura) < 1e-7);
    }
    return rig.camera.fov;
  };
  sistema.speed = 3;
  assert.equal(seguir(true), rig.baseFov);
  sistema.speed = 15;
  assert.equal(seguir(false), rig.baseFov + 4);
  assert.equal(seguir(true), rig.baseFov + 4);
  sistema.speed = 0;
  sistema.velocidadLateral = 8;
  const deLado = seguir(false);
  assert.ok(deLado > rig.baseFov && deLado < rig.baseFov + 4);
  rig.reducedMotion = true;
  assert.equal(seguir(true), rig.baseFov);
  rig.reducedMotion = false;
  rig.mode = 'isometric';
  assert.equal(seguir(false), rig.baseFov);
});

test('la cámara distingue el frente y cada costado sin atravesar muros ni dejar deriva', t => {
  const pista = montar(t), { juego, sistema } = pista, rig = juego.cameraRig;
  pista.carro.group.rotation.y = Math.PI / 2; // El centrado automático apunta justo al norte.
  subir(pista);
  rig.reducedMotion = false;
  rig.yaw = 0;
  const mirar = () => {
    juego.seguirConCamara(1 / 60, 0, false, juego.player.movement);
    return rig.camera.quaternion.clone();
  };
  const base = mirar(), pos = rig.camera.position.clone();
  const rebote = (nx, nz) => {
    sistema._golpe(13, { nx, nz, x: 0, y: 0, z: 0, u: 0, v: 0, a: nx, b: nz, ancho: 1 });
    sistema.impulsoVista.t = .06;
    const delta = base.clone().invert().multiply(mirar());
    assert.ok(pos.distanceTo(rig.camera.position) < 1e-8);
    return delta;
  };
  const frente = rebote(0, 1), atras = rebote(0, -1), derecha = rebote(1, 0), izquierda = rebote(-1, 0);
  assert.ok(frente.x < -.005 && atras.x > .005 && Math.abs(frente.z) < 1e-8);
  assert.ok(derecha.z > .004 && izquierda.z < -.004 && Math.abs(derecha.x) < 1e-8);
  rig.reducedMotion = true;
  assert.ok(mirar().angleTo(base) < 1e-6);
  rig.reducedMotion = false;
  for (let i = 0; i < 50; ++i) sistema.update(1 / 60, entrada());
  assert.equal(sistema.impulsoVista, null);
  assert.ok(mirar().angleTo(base) < 1e-6);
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

test('los faros dibujados en movimiento y en pausa recortan el sardinel en su cota', t => {
  const suelo = (x, z) => x + .3 * z > 8 ? .12 : .02;
  const pista = montar(t, { suelo }), { sistema, carro, juego } = pista;
  carro.position.y = suelo(0, 0);
  const haz = carro.vehicle.beam = new Mesh();
  haz.position.x = carro.length / 2 + 4;
  haz.rotation.x = -Math.PI / 2;
  carro.group.add(haz);
  t.after(() => { haz.geometry.dispose(); haz.material.dispose(); });
  subir(pista);
  sistema.speed = 15;
  let triangulos = 0, conCorte = 0, porDebajo = Infinity, porEncima = -Infinity;
  const vertice = new Vector3(), centro = new Vector3();
  juego.renderer.render = scene => {
    scene.updateMatrixWorld();
    const malla = haz.geometry;
    if (malla.userData.cortes.activos) conCorte++;
    for (let i = 0; i < malla.drawRange.count; i += 3) {
      centro.set(0, 0, 0);
      for (let j = 0; j < 3; j++) centro.add(vertice.fromBufferAttribute(malla.attributes.position, malla.index.getX(i + j)));
      centro.multiplyScalar(1 / 3).applyMatrix4(haz.matrixWorld);
      if (Math.abs(centro.x + .3 * centro.z - 8) < .001) continue;
      const distancia = centro.y - suelo(centro.x, centro.z);
      porDebajo = Math.min(porDebajo, distancia);
      porEncima = Math.max(porEncima, distancia);
      triangulos++;
    }
  };
  const mando = entrada(1);
  for (let i = 0; i < 160; i++) {
    sistema.update(1 / 144, mando);
    juego._renderFrame(i * 1000 / 144, true);
    if (i === 75) juego._renderFrame(2000, false);
  }
  assert.ok(triangulos > 0 && conCorte > 0);
  assert.ok(porDebajo > .025 && porEncima < .035, `el haz queda de ${porDebajo} a ${porEncima} m sobre el piso`);
});

test('las ruedas conservan el apoyo al pasar el centro del sedán por un sardinel de 10 cm', t => {
  const suelo = (x, z) => x + .3 * z > 8 ? .12 : .02;
  for (const hz of [75, 144, 240]) {
    for (const rumbo of [0, Math.PI]) {
      const x = rumbo === 0 ? 0 : 16, salida = new Vector3(x, suelo(x, 0), 0);
      const carro = new Car(new Scene(), salida, rumbo, { kind: 'carro', model: 'sedanPopular', variant: 3 });
      const pista = montar(t, { suelo, carro }), { juego, sistema } = pista;
      t.after(() => carro.dispose());
      subir(pista);
      sistema.speed = 15;
      const centro = new Vector3(), v = carro.vehicle, mando = entrada(1);
      let cruces = 0;
      juego.renderer.render = scene => {
        scene.updateMatrixWorld();
        for (const rueda of v.wheels) {
          centro.setFromMatrixPosition(rueda.parent.matrixWorld);
          // Cerca de la arista la banda del caucho puede estar en los dos niveles.
          if (Math.abs(centro.x + .3 * centro.z - 8) < .25) continue;
          const distancia = centro.y - v.wheelRadius - suelo(centro.x, centro.z);
          assert.ok(Math.abs(distancia) < .015, `${hz} Hz, rumbo ${rumbo}, distancia rueda/suelo ${distancia}`);
        }
      };
      for (let i = 0; i < hz; i++) {
        sistema.update(1 / hz, mando);
        if (Math.abs(sistema.posicionVisual.y - carro.position.y) > .02) cruces++;
        const alturaFisica = v.group.position.y;
        juego._renderFrame(i * 1000 / hz, true);
        assert.equal(v.group.position.y, alturaFisica);
      }
      assert.ok(cruces > 0, 'la raíz interpolada pasó por distinta altura que la física');
    }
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
