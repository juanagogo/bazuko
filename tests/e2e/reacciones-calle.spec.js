import { expect, test } from '@playwright/test';

// El reloj avanza a mano para meter la pulsación de U dentro de su ventana, incluso
// en un navegador sin aceleración. Las teclas llegan por la ventana del juego.
test.beforeEach(async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    let semilla = 89123;
    Math.random = () => ((semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0) / 4294967296);
    localStorage.clear();
    localStorage.setItem('bazuko.graphics_quality', 'baja');
  });
  await page.goto('/', { waitUntil: 'commit' });
  await page.locator('#cr-name').fill('Camilo', { timeout: 120_000 });
  await page.locator('#creator-done').click();
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click({ timeout: 120_000 });
  await page.waitForFunction(() => window.__game && !window.__game.paused);
  await page.evaluate(async () => {
    const { LOW_STANCES } = await import('/src/character/archetypes.js');
    const g = window.__game, p = g.player, d = g.world.active;
    g._running = false;
    g.clock.hour = 13;
    g.stats.salud = g.stats.energia = 100;
    g.traffic.alertForTheft = () => false;
    const n = d.npcs.filter(n => n.mind && n.character && n.person && !n.isVendor && !n.fijo &&
      !n.koState && !n._riseLeft && !LOW_STANCES.has(n.stance) && !n.action && !n.person.style?.carry &&
      !n.person.real?.accesorios?.some(item => item.id === 'baston-calle'))
      .sort((a, b) => a.position.distanceToSquared(p.position) - b.position.distanceToSquared(p.position))[0];
    if (!n) throw new Error('Falta un caminante de pie y con las manos libres');
    n.talk?.leave?.();
    n.target = null; n.route = []; n.wait = 12; n.stance = null; n.person.pausa = 0;
    n.defenseResolve = 1; n.carriesKnife = false;
    const ubicar = (quien, x, z, yaw) => {
      quien.position.set(x, d.getMovementGroundHeight(x, z, 0), z);
      quien.root.position.copy(quien.position);
      quien.root.rotation.set(0, yaw, 0);
      if (quien === p) { p.velocity.set(0, 0, 0); p.resetGrounding(); }
    };
    const dt = 1 / 60;
    const avanzar = () => {
      g._actualizarZona(dt);
      g._syncVehicleColliders();
      if (!g._updateCarjack(dt)) g._updatePlayerMovement(dt);
      d.minds.beginFrame(dt, p.position, g.traffic.vehicles, g.carjack);
      // Bogotá desactiva las matrices fuera de cámara. Al mover la prueba a la cancha,
      // la actualización visible debe volver a habilitarlas antes de medir los nudillos.
      n.update(dt, { player: p.position, camera: g.cameraRig.camera, animationBudget: 1, skipHiddenMatrices: true });
      g.input.endFrame();
    };
    window.__ensayo = { g, d, p, n, ubicar, avanzar };
  });
});

test('tras retroceder por un puño el rival acorta la distancia, U a tiempo bloquea y G permite responder', async ({ page }) => {
  await page.evaluate(() => {
    const { p, n, ubicar, avanzar } = window.__ensayo;
    ubicar(p, 112.98, 97.84, Math.PI);
    ubicar(n, 112.98, 96.82, 0);
    p.equipWeapon('punos');
    for (let i = 0; i < 8; i++) avanzar();
  });
  await page.keyboard.press('g');
  const aviso = await page.evaluate(() => {
    const { p, n, avanzar } = window.__ensayo;
    let lejos = 0;
    for (let i = 0; i < 120; i++) {
      avanzar();
      lejos = Math.max(lejos, n.position.distanceTo(p.position));
      if (n._counter?.phase === 'windup' && n._counter.elapsed >= .19) break;
    }
    return { lejos, distancia: n.position.distanceTo(p.position), fase: n._counter?.phase, vida: n.health };
  });
  expect(aviso.vida).toBe(88);
  expect(aviso.lejos).toBeGreaterThan(1.7);
  expect(aviso.distancia).toBeLessThan(1.6);
  expect(aviso.fase).toBe('windup');
  await page.keyboard.down('u');
  const defensa = await page.evaluate(() => {
    const { p, n, avanzar } = window.__ensayo, energia = p.stats.energia;
    let separacion = null;
    for (let i = 0; i < 12; i++) {
      avanzar();
      if (separacion === null && n._counterPose?.phase === 'active') {
        const mano = n.character.anclaGolpe('L', 'punos').getWorldPosition(n.position.clone());
        separacion = mano.distanceTo(n._counterPose.contact);
      }
    }
    return { guardia: p.guardia.active, salud: p.stats.salud, gasto: energia - p.stats.energia,
      contacto: n._counterPose?.phase, listo: p.melee.cooldownRemaining, separacion };
  });
  expect(defensa).toMatchObject({ guardia: true, salud: 100, gasto: 4, contacto: 'active', listo: 0 });
  expect(defensa.separacion).toBeLessThan(.11);
  await page.keyboard.up('u');
  await page.keyboard.press('g');
  expect(await page.evaluate(() => {
    const { p, n, avanzar } = window.__ensayo;
    for (let i = 0; i < 12; i++) avanzar();
    return !p.guardia.active && n.health < 88;
  })).toBe(true);
});

test('al aire libre, avanzar con W y encadenar clics permite seguir el retroceso del rival', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    const { g, p, n, ubicar, avanzar } = window.__ensayo;
    ubicar(p, 112.98, 97.84, Math.PI);
    ubicar(n, 112.98, 96.82, 0);
    n.defenseResolve = 0;
    g.cameraRig.yaw = 0;
    g.cameraRig.follow(p.position, 0, null);
    p.equipWeapon('punos');
    for (let i = 0; i < 12; i++) avanzar();
  });
  for (const vida of [88, 76, 58]) {
    if (vida === 76) await page.keyboard.down('w');
    await page.mouse.click(640, 300);
    const paso = await page.evaluate(() => {
      const { p, n, avanzar } = window.__ensayo;
      const inicial = n.health;
      for (let i = 0; i < 40 && n.health === inicial; i++) avanzar();
      const mano = p.character.anclaGolpe(p.attack?.step === 1 ? 'R' : 'L', 'punos');
      return { vida: n.health, z: p.position.z, distancia: p.position.distanceTo(n.position),
        error: p.attack?.contact ? mano.getWorldPosition(p.position.clone()).distanceTo(p.attack.contact) : null };
    });
    expect(paso.vida).toBe(vida);
    expect(paso.distancia).toBeGreaterThan(.65);
    expect(paso.error).toBeLessThan(.11);
    if (vida === 58) expect(paso.z).toBeLessThan(96.45);
  }
  await page.keyboard.up('w');
});

test('en la cebra de La Caracas el caminante oye el pito y deja pasar todo el carro antes de volver a andar', async ({ page }) => {
  await page.evaluate(() => {
    const e = window.__ensayo, { g, d, p, n, ubicar, avanzar } = e;
    const car = e.car = g.cars.find(c => c.vehicle.model === 'sedanNoventero' && !c.traffic);
    car.position.set(60, d.getMovementGroundHeight(60, 39, 0), 39);
    car.group.rotation.set(0, Math.PI / 2, 0);
    car.group.updateWorldMatrix(true, false);
    const puerta = car.driverDoor();
    ubicar(p, puerta.x, puerta.z, 0);
    ubicar(n, 60, 23, Math.PI / 2);
    e.pitos = 0;
    window.addEventListener('car-honk', ev => { if (ev.detail.driver === car) e.pitos++; });
    avanzar();
  });
  await page.keyboard.press('y');
  const listo = await page.evaluate(() => {
    const { g, d, car, n, avanzar } = window.__ensayo;
    for (let i = 0; i < 150 && (!g.carjack.car || g.carjack.transition); i++) avanzar();
    const nav = d.pedestrianNavigation;
    if (g.carjack.car !== car || g.carjack.transition || !nav.nodes[nav.nodeAt(n.position.x, n.position.z)]?.crossing) return false;
    g.carjack.speed = 10;
    const meta = n.position.clone(); meta.x = 66;
    n.target = meta; n.route = [meta]; n.routeIndex = 0; n.wait = 0;
    return true;
  });
  expect(listo).toBe(true);
  await page.keyboard.press('g');
  await page.keyboard.down('w');
  const paso = await page.evaluate(() => {
    const e = window.__ensayo, { n, car, avanzar } = e;
    let minimo = Infinity, despejo = false, distanciaAlOir = 0, volvio = false, corrio = false;
    for (let i = 0; i < 130; i++) {
      avanzar();
      if (n.mind.escapeSide && !distanciaAlOir) distanciaAlOir = car.position.z - n.position.z;
      if (n.mind.escapeSpeed > 2) corrio = true;
      if (Math.abs(n.position.z - car.position.z) <= car.length / 2) {
        minimo = Math.min(minimo, Math.abs(n.position.x - car.position.x) - car.width / 2);
        despejo = true;
      }
      if (despejo && !n.mind.escapeSide && n.moving) volvio = true;
    }
    return { pitos: e.pitos, distanciaAlOir, corrio, minimo, despejo, volvio, salud: n.health };
  });
  await page.keyboard.up('w');
  expect(paso.pitos).toBe(1);
  expect(paso.distanciaAlOir).toBeGreaterThan(14);
  expect(paso).toMatchObject({ corrio: true, despejo: true, volvio: true });
  expect(paso.minimo).toBeGreaterThan(.3);
  expect(paso.salud).toBe(100);
});
