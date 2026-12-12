// tests/e2e/robo-carro.spec.js
// El robo de carros en el juego de verdad: Y junto a un carro parqueado fuerza la puerta, el jugador camina a la
// puerta, se mete, maneja con W hasta chocar contra el parqueado de delante, frena con Espacio y se baja con Y.
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.clear()); });

async function start(page) {
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#creator-modal')).toBeVisible({ timeout: 120_000 });
  await page.locator('#cr-name').fill('Parcero QA');
  await page.locator('#creator-done').click();
  await expect(page.locator('#loading-screen')).toBeHidden({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click();
}

// Con FOTOS_ROBO_CARRO=<carpeta> guarda capturas de cada paso y una tira de cuadros manejando y bajándose.
const fotos = process.env.FOTOS_ROBO_CARRO;
let cuadro = 0;
async function foto(page, nombre) { if (fotos) await page.screenshot({ path: `${fotos}/${nombre}.png` }); }
async function tira(page, ms) {
  const hasta = Date.now() + ms;
  do {
    if (fotos) await page.screenshot({ path: `${fotos}/tira-${String(cuadro++).padStart(3, '0')}.png` });
    else await page.waitForTimeout(100);
  } while (Date.now() < hasta);
}

test('forzar un parqueado, manejar unos metros, chocar y bajarse', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await start(page);
  // La recta de la Terminal no tiene paradas de bus. En un tramo cualquiera
  // de la calle una buseta podía tapar la manija entre el aviso y la pulsación.
  const salida = await page.evaluate(() => {
    const g = window.__game;
    g.clock.hour = 12;
    g.traffic.alertForTheft = () => false; // la prueba se centra en conducir
    const [a, b] = g.cars.filter(c => c.kind === 'carro' && !c.traffic);
    for (const [car, z] of [[a, -49], [b, -58]]) {
      car.position.set(64, g.world.active.getMovementGroundHeight(64, z, 0), z);
      car.group.rotation.set(0, Math.PI / 2, 0);
      car.group.updateWorldMatrix(true, false);
    }
    g._syncVehicleColliders();
    window.__golpeEntreCarros = 0;
    window.addEventListener('vehicle-impact', ({ detail }) => {
      if (detail.car === a && detail.other === b) window.__golpeEntreCarros = Math.max(window.__golpeEntreCarros, detail.severity);
    });
    window.__robado = a;
    window.__delante = b;
    const door = a.driverDoor();
    g.player.position.set(door.x, door.y, door.z);
    g.player.root.position.copy(g.player.position);
    g.player.velocity?.set(0, 0, 0);
    g.cameraRig.yaw = a.group.rotation.y - Math.PI / 2 + .5;
    // El Chato anda por el inicio y se queda con las teclas: lejos.
    if (g.dog) { g.dog.position.set(door.x + 40, door.y, door.z + 40); g.dog.group?.position.copy(g.dog.position); }
    return { x: a.position.x, z: a.position.z, gap: a.position.distanceTo(b.position) };
  });
  await expect.poll(() => page.evaluate(() => window.__game.carjack.prompt)).toBe('[Y] Forzar la puerta y robarme el carro');
  await expect(page.locator('#interaction-prompt')).toContainText('Forzar la puerta');
  await page.waitForTimeout(400);
  await foto(page, '1-aviso-junto-al-parqueado');
  const buscado = await page.evaluate(() => window.__game.steal.buscado);
  // La mano permanece en la puerta 450 ms. Observar cada cuadro desde antes de pulsar Y.
  await Promise.all([
    page.waitForFunction(() => window.__game.carjack.transition?.phase === 'grab', null, { polling: 'raf', timeout: 5000 }),
    page.keyboard.press('KeyY')
  ]);
  await page.waitForTimeout(150);
  await foto(page, '2-forzando-la-puerta');
  await expect.poll(() => page.evaluate(() => window.__game.carjack.driving && !window.__game.carjack.transition), { timeout: 5000 }).toBe(true);
  const sube = await page.evaluate(b => ({
    visible: window.__game.player.root.visible,
    alVolante: !!window.__robado._playerDriver?.visible,
    velocimetro: !document.getElementById('carjack-hud').hidden,
    fichado: window.__game.steal.buscado - b
  }), buscado);
  expect(sube).toEqual({ visible: false, alVolante: true, velocimetro: true, fichado: 1 });
  await page.waitForTimeout(700);
  await foto(page, '3-al-volante');
  // La cámara de cabina es solo del carro. El modo foto toma prestada la órbita y la devuelve.
  await expect(page.locator('#camera-toggle')).toHaveAttribute('data-target-view', 'driver');
  await page.keyboard.press('KeyV');
  await expect(page.locator('body')).toHaveClass(/en-cabina/);
  await expect(page.locator('.carjack-cabina')).toBeVisible();
  const mirada = () => page.evaluate(() => {
    const { cameraRig: rig, carjack } = window.__game;
    const car = carjack.car, { camera } = rig;
    const direction = camera.getWorldDirection(car.position.clone());
    const yaw = carjack.rumboVisual ?? car.group.rotation.y;
    return Math.cos(yaw) * direction.x - Math.sin(yaw) * direction.z;
  });
  await expect.poll(mirada).toBeGreaterThan(.86);
  await page.keyboard.down('ShiftLeft');
  await expect.poll(mirada).toBeLessThan(-.88);
  await page.keyboard.up('ShiftLeft');
  await expect.poll(mirada).toBeGreaterThan(.86);
  await page.keyboard.press('F2');
  await expect(page.locator('body')).toHaveClass(/is-photo-mode/);
  await expect(page.locator('body')).not.toHaveClass(/en-cabina/);
  await page.keyboard.press('F2');
  await expect(page.locator('body')).toHaveClass(/en-cabina/);
  await expect.poll(mirada).toBeGreaterThan(.86);
  await foto(page, '3b-desde-la-cabina');
  // W hasta chocar con el parqueado de delante: el carro se detiene antes de meterse en él.
  await page.keyboard.down('KeyW');
  await tira(page, 2600);
  await page.keyboard.up('KeyW');
  const choque = await page.evaluate(({ x, z }) => {
    const a = window.__robado, b = window.__delante;
    return { recorrido: Math.hypot(a.position.x - x, a.position.z - z), separacion: a.position.distanceTo(b.position),
      largo: (a.length + b.length) / 2, golpe: window.__golpeEntreCarros };
  }, salida);
  expect(choque.recorrido).toBeGreaterThan(1.5);
  expect(choque.golpe).toBeGreaterThan(0);
  expect(choque.separacion).toBeGreaterThan(choque.largo - .3);
  await page.keyboard.down('Space');
  await expect.poll(() => page.evaluate(() => Math.abs(window.__game.carjack.speed)), { timeout: 6000 }).toBeLessThan(.5);
  await page.keyboard.up('Space');
  await page.keyboard.press('KeyY');
  await tira(page, 1200);
  await expect.poll(() => page.evaluate(() => !window.__game.carjack.driving && !window.__game.carjack.transition), { timeout: 5000 }).toBe(true);
  const baja = await page.evaluate(() => {
    const g = window.__game, a = window.__robado;
    return { visible: g.player.root.visible, conductor: a.driven, parqueado: g.cars.includes(a),
      fuera: g.player.position.distanceTo(a.position) > 1.2, velocimetro: document.getElementById('carjack-hud').hidden };
  });
  expect(baja).toEqual({ visible: true, conductor: false, parqueado: true, fuera: true, velocimetro: true });
  await expect(page.locator('body')).not.toHaveClass(/en-cabina/);
  await expect(page.locator('#camera-toggle')).toHaveAttribute('data-target-view', 'isometric');
  expect(await page.evaluate(() => window.__game.cameraRig.camera.near)).toBeCloseTo(.1);
  expect(errors).toEqual([]);
});

test('puertas de ida y vuelta, GPS de dos tramos y retrovisores bajo la lluvia', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (/GL_INVALID_|WebGL: INVALID_|Shader Error/.test(msg.text())) errors.push(msg.text());
  });
  await start(page);
  // Misma esquina y sedan en cada tirada. No depender de dónde parquee la población.
  await page.evaluate(() => {
    const g = window.__game, p = g.player;
    const x = 130, z = 104, y = g.world.active.getMovementGroundHeight(x, z, 0);
    const car = window.__miCarro = new (g.cars[0].constructor)(g.sceneMgr.scene,
      p.position.clone().set(x, y, z), Math.PI / 2, { kind: 'carro', model: 'sedanPopular', variant: 7 });
    g.cars.push(car);
    g.interaction.register(car);
    g.carjack._owned.add(car);
    p.position.copy(car.driverDoor());
    p.root.position.copy(p.position);
    p.velocity.set(0, 0, 0);
    p.resetGrounding();
    g.cameraRig._snap = true;
    g.weather.setWeather('llovizna', false);
    g.weather.nextChange = Infinity;
    g.setGpsWaypoint({ name: 'Tienda La Esquinita', ...g.shop.gpsWaypoint }, { silent: true });
  });
  await expect.poll(() => page.evaluate(() => window.__game.carjack.prompt)).toBe('[Y] Subirme a mi carro');
  const doorOpens = async () => {
    const wait = page.waitForFunction(() => Math.abs(window.__miCarro.puerta?.pivote.rotation.y) > .8, null,
      { polling: 'raf', timeout: 15_000 });
    await page.keyboard.press('KeyY');
    await wait;
    await page.waitForFunction(() => !window.__game.carjack.transition);
  };
  await doorOpens();
  await expect.poll(() => page.evaluate(() => {
    const { gps } = window.__game;
    return !!(gps.driving && gps.dropOff && gps.route.length > 1 && gps.walkingDistance > 0);
  })).toBe(true);
  await page.keyboard.press('KeyV');
  await expect.poll(() => page.evaluate(() => {
    const { retrovisor, gotasCabina } = window.__game;
    return retrovisor.frames >= 2 && retrovisor.entries[0].face.visible && !!gotasCabina.actual?.malla.visible;
  })).toBe(true);
  await page.keyboard.down('ShiftLeft');
  await expect.poll(() => page.evaluate(() => {
    const { retrovisor, gotasCabina } = window.__game;
    return retrovisor.entries.every(e => !e.face.visible) && !gotasCabina.actual.malla.visible;
  })).toBe(true);
  await page.keyboard.up('ShiftLeft');
  await doorOpens();
  await expect.poll(() => page.evaluate(() => {
    const { carjack, gps, interaction, retrovisor, gotasCabina } = window.__game;
    const car = window.__miCarro;
    return !carjack.driving && !car.puerta && !car.marker.visible && interaction.currentTarget !== car
      && !gps.driving && gps.waypoint?.name === 'Tienda La Esquinita' && gps.route.length > 1
      && !retrovisor.car && !gotasCabina.actual;
  })).toBe(true);
  expect(errors).toEqual([]);
});


test('un carro estacionado pegado al lado del conductor permite usar la otra puerta', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const g = window.__game, p = g.player;
    const [car, vecino] = g.cars.filter(c => c.kind === 'carro' && !c.traffic);
    // La hilera deja 14 cm entre los dos, insuficientes para bajarse del lado izquierdo.
    for (const [c, x] of [[car, 64], [vecino, 64 - (car.width + vecino.width) / 2 - .14]]) {
      c.position.set(x, g.world.active.getMovementGroundHeight(x, -48, 0), -48);
      c.group.rotation.set(0, Math.PI / 2, 0);
      c.group.updateWorldMatrix(true, false);
    }
    g._syncVehicleColliders();
    g.carjack._owned.add(car);
    p.position.copy(car.driverDoor(p.position.clone(), 1));
    p.root.position.copy(p.position);
    p.velocity.set(0, 0, 0);
    p.resetGrounding();
    g.cameraRig._snap = true;
    window.__derecha = { car, cierres: [], arranques: 0 };
    const original = g.audio.playCarDoor.bind(g.audio);
    g.audio.playCarDoor = (carro, tipo) => {
      if (carro === car) window.__derecha.cierres.push([tipo, carro.puerta?.lado]);
      return original(carro, tipo);
    };
    const arrancar = g.audio.playCarStart.bind(g.audio);
    g.audio.playCarStart = carro => {
      if (carro === car) window.__derecha.arranques++;
      return arrancar(carro);
    };
  });
  await expect(page.locator('#interaction-prompt')).toContainText('lado del pasajero');
  const cruce = kind => page.waitForFunction(kind => {
    const g = window.__game, tr = g.carjack.transition, { car } = window.__derecha;
    return tr?.kind === kind && tr.cruce > .12 && tr.cruce < .88 &&
      g.player.root.visible && car.puerta?.lado === 1 && Math.abs(car.puerta.pivote.rotation.y) < .001;
  }, kind, { timeout: 5500 });
  await Promise.all([cruce('enter'), page.keyboard.press('KeyY')]);
  await expect.poll(() => page.evaluate(() => {
    const g = window.__game;
    return g.carjack.car === window.__derecha.car && !g.carjack.transition && !g.player.root.visible;
  })).toBe(true);
  await Promise.all([cruce('exit'), page.keyboard.press('KeyY')]);
  await expect.poll(() => page.evaluate(() => !window.__game.carjack.transition)).toBe(true);
  expect(await page.evaluate(() => {
    const g = window.__game, { car, arranques, cierres } = window.__derecha;
    return { arranques, cierres, aPie: !g.carjack.driving && g.player.root.visible,
      ladoLibre: g.player.position.x > car.position.x + car.width / 2, cerrado: !car.puerta };
  })).toEqual({ arranques: 1, cierres: [['open', 1], ['close', 1], ['open', 1], ['close', 1]],
    aPie: true, ladoLibre: true, cerrado: true });
});
