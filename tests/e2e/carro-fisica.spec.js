import { expect, test } from '@playwright/test';
import { CARJACK } from '../../src/systems/CarjackSystem.js';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    let semilla = 89123;
    Math.random = () => ((semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0) / 4294967296);
    localStorage.clear();
    localStorage.setItem('bazuko.graphics_quality', 'baja');
  });
});

async function arrancar(page, fisica) {
  await page.goto(fisica ? '/?carro=fisica' : '/', { waitUntil: 'commit' });
  await expect(page.locator('#creator-modal')).toBeVisible({ timeout: 120_000 });
  await page.locator('#cr-name').fill('Parcero QA');
  await page.locator('#creator-done').click();
  await expect(page.locator('#loading-screen')).toBeHidden({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Continuar jugando', exact: true }).click();
}

function prepararTerminal() {
  const g = window.__game;
  const x = 64, z = -5;
  const barrera = g.collisions.queryStatic(x - 1, -75, x + 1, -71, []).find(({ box }) =>
    box.min.x < x - 3 && box.max.x > x + 3 && box.min.z < -73.5 && box.max.z > -72 && box.max.z < -71.5);
  if (!barrera) throw new Error('Falta la barrera roja y blanca del fondo de la terminal.');
  const particulares = g.cars.filter(c => c.kind === 'carro' && !c.traffic);
  const carro = particulares.find(c => c.vehicle.model === 'sedanNoventero') ?? particulares[0];
  if (!carro) throw new Error('Falta un carro particular parqueado.');
  g.clock.hour = 12;
  g.traffic.alertForTheft = () => false;
  g.renderer.adaptResolution = () => {};
  g.renderer.resolution.setLimit(g.renderer.resolution.max);
  carro.position.set(x, g.world.active.getMovementGroundHeight(x, z, 0), z);
  carro.group.rotation.set(0, Math.PI / 2, 0);
  carro.group.updateWorldMatrix(true, false);
  const puerta = carro.driverDoor();
  g.player.position.copy(puerta);
  g.player.root.position.copy(puerta);
  g.player.velocity.set(0, 0, 0);
  g.cameraRig.yaw = carro.group.rotation.y - Math.PI / 2;
  if (g.dog) {
    g.dog.position.set(puerta.x + 40, puerta.y, puerta.z + 40);
    g.dog.group?.position.copy(g.dog.position);
  }
  g._syncVehicleColliders();
  const impactos = [];
  const original = carro.vehicle.bodyVisual.geometry.attributes.position.array.slice();
  window.addEventListener('vehicle-impact', ({ detail: d }) => {
    if (d.car === carro) {
      const bus = g.world.active.minds.bus;
      impactos.push({ fuerza: d.severity, z: d.z, aviso: bus.kind[bus.slot(bus.count - 1)] });
    }
  });
  window.__pistaCarro = { carro, x, z, barrera: barrera.box.max.z, impactos, original };
}

function conducirAlFondo(tope) {
  const g = window.__game, { carro, x: carril, z: salida, barrera } = window.__pistaCarro;
  const alNorte = Math.PI / 2;
  const angulo = a => Math.atan2(Math.sin(a), Math.cos(a));
  const teclas = new Set();
  function tecla(codigo, pulsada) {
    if (teclas.has(codigo) === pulsada) return;
    if (pulsada) teclas.add(codigo); else teclas.delete(codigo);
    window.dispatchEvent(new KeyboardEvent(pulsada ? 'keydown' : 'keyup', { code: codigo, bubbles: true, cancelable: true }));
  }
  let aviso = false;
  const escucha = e => {
    const cerca = Math.abs(carro.position.x - carril) < 4 && carro.position.z - barrera < carro.length / 2 + 2.5;
    if (e.detail?.text === '¡Me estrellé!' && cerca) aviso = true;
  };
  window.addEventListener('toast', escucha);
  const intervalos = [];
  let fase = 'recta', ultimo, rumboAnterior = alNorte, velocidadAlFrenar = 0;
  let recta = 0, giro = 0, cuadrosConFreno = 0, maxima = 0, antes = 0, despues, rumboAlChocar;
  let margenMinimo = Infinity;
  let apertura = 0, cabeceo = false;

  return new Promise((resolve, reject) => {
    const limite = setTimeout(() => {
      limpiar();
      reject(new Error(`No terminó la maniobra en "${fase}", centro (${carro.position.x}, ${carro.position.z}), velocidad ${g.carjack.speed}.`));
    }, 120_000);
    let solicitud;
    function limpiar() {
      clearTimeout(limite);
      cancelAnimationFrame(solicitud);
      window.removeEventListener('toast', escucha);
      for (const codigo of [...teclas]) tecla(codigo, false);
    }
    function cuadro(ahora) {
      if (ultimo !== undefined && ahora > ultimo) intervalos.push(ahora - ultimo);
      const dt = ultimo === undefined ? 1 / 60 : Math.max(.001, Math.min(.1, (ahora - ultimo) / 1000));
      ultimo = ahora;
      const v = g.carjack.speed, { x, z } = carro.position, h = carro.group.rotation.y;
      const fondo = (Math.abs(Math.sin(h)) * carro.length + Math.abs(Math.cos(h)) * carro.width) / 2;
      const margen = z - fondo - barrera;
      maxima = Math.max(maxima, v);
      apertura = Math.max(apertura, g.cameraRig.camera.fov - g.cameraRig.baseFov);
      if (g.carjack.impulsoVista?.t > 0) cabeceo = true;
      margenMinimo = Math.min(margenMinimo, margen);
      if (margen > 0 && margen < 5) antes = Math.max(antes, v);
      if (fase === 'recta') {
        tecla('KeyW', true);
        if (v >= tope - .1) {
          recta = salida - z;
          tecla('KeyA', true);
          fase = 'curva';
        }
      } else if (fase === 'curva') {
        giro = angulo(h - alNorte);
        if (giro >= .07) {
          velocidadAlFrenar = v;
          tecla('KeyW', false);
          tecla('Space', true);
          fase = 'freno de mano';
        }
      } else if (fase === 'freno de mano') {
        if (g.input.isDown('Space')) cuadrosConFreno++;
        if (velocidadAlFrenar - v > 1 || angulo(h - alNorte) - giro > .12) {
          tecla('Space', false);
          tecla('KeyA', false);
          tecla('KeyW', true);
          fase = 'hacia la barrera';
        }
      } else if (fase === 'hacia la barrera') {
        const destino = Math.atan2(Math.min(12, Math.max(4, z - barrera)), carril - x);
        const velocidadAngular = angulo(h - rumboAnterior) / dt;
        const correccion = angulo(destino - h - .14 * velocidadAngular);
        tecla('KeyA', correccion > .06);
        tecla('KeyD', correccion < -.06);
        if (aviso && margen < 1.5) {
          despues = Math.abs(v);
          rumboAlChocar = Math.abs(angulo(h - alNorte));
          tecla('KeyW', false);
          tecla('KeyA', false);
          tecla('KeyD', false);
          tecla('Space', true);
          fase = 'parar';
        }
      } else if (Math.abs(v) < .45) {
        limpiar();
        resolve({ modelo: carro.vehicle.model, recta, giro, cuadrosConFreno, maxima, antes, despues, rumboAlChocar, margenMinimo,
          recorrido: Math.hypot(x - carril, z - salida), apertura, cabeceo, intervalos });
        return;
      }
      rumboAnterior = h;
      solicitud = requestAnimationFrame(cuadro);
    }
    solicitud = requestAnimationFrame(cuadro);
  });
}

function medirCuadros(intervalos) {
  const ms = intervalos.reduce((suma, t) => suma + t, 0);
  const lentos = [...intervalos].sort((a, b) => b - a).slice(0, Math.ceil(intervalos.length * .01));
  const fps = (n, tiempo) => Number((1000 * n / tiempo).toFixed(2));
  return { cuadros: intervalos.length, fpsMedia: fps(intervalos.length, ms),
    fpsUnoPorCientoMasLento: fps(lentos.length, lentos.reduce((suma, t) => suma + t, 0)) };
}

for (const fisica of [false, true]) {
  const modo = fisica ? 'Rapier' : 'habitual';
  test(`robar un parqueado, girar con el freno de mano y chocar de frente con conducción ${modo}`, async ({ page }) => {
    test.setTimeout(300_000);
    const errores = [];
    page.on('pageerror', error => errores.push(error.message));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await arrancar(page, fisica);
    await page.evaluate(prepararTerminal);
    await expect(page.locator('#interaction-prompt')).toContainText('Forzar la puerta');
    await page.keyboard.press('KeyY');
    await page.waitForFunction(() => window.__game.carjack.car === window.__pistaCarro.carro && !window.__game.carjack.transition);
    const activo = await page.evaluate(async () => {
      const sistema = window.__game.carjack;
      await sistema.fisicaLista;
      return !!sistema.chasis;
    });
    expect(activo).toBe(fisica);
    await expect(page.locator('#carjack-hud')).toBeVisible();
    await expect(page.locator('#carjack-panel')).toBeHidden();
    const ruta = await page.evaluate(conducirAlFondo, CARJACK.maxSpeed);
    expect(ruta.intervalos.length).toBeGreaterThan(20);
    console.log('MEDIDA ' + JSON.stringify({ modo, modelo: ruta.modelo, ...medirCuadros(ruta.intervalos) }));
    expect(ruta.recta).toBeGreaterThan(10);
    expect(ruta.apertura).toBeGreaterThan(2.5);
    expect(ruta.apertura).toBeLessThanOrEqual(4);
    expect(ruta.cabeceo).toBe(true);
    expect(ruta.giro).toBeGreaterThan(.06);
    expect(ruta.cuadrosConFreno).toBeGreaterThan(0);
    expect(ruta.maxima).toBeLessThanOrEqual(CARJACK.maxSpeed + .001);
    expect(ruta.recorrido).toBeGreaterThan(60);
    expect(ruta.margenMinimo).toBeGreaterThan(-.45);
    expect(ruta.antes).toBeGreaterThan(8);
    expect(ruta.despues).toBeLessThan(ruta.antes - 4);
    expect(ruta.rumboAlChocar).toBeLessThan(.36);
    await expect(page.locator('#carjack-panel')).toBeVisible();
    await expect(page.locator('#carjack-panel')).toContainText('Frente');
    if (!fisica) {
      const distancia = page.locator('#carjack-distancia');
      await expect(distancia).toContainText(/Gasolinera a \d+ m/);
      await page.keyboard.press('m');
      const gasolinera = page.locator('.map-view__place', { hasText: 'Gasolinera' });
      await expect(gasolinera).toContainText(/1 chatarra o \$\s?900/);
      await gasolinera.click();
      await page.keyboard.press('Escape');
      await expect(distancia).toHaveText('Taller marcado');
    }
    await page.keyboard.press('KeyY');
    await page.waitForFunction(() => !window.__game.carjack.driving && !window.__game.carjack.transition);
    await expect(page.locator('#carjack-hud')).toBeHidden();
    const estacionado = await page.evaluate(() => {
      const g = window.__game, { carro } = window.__pistaCarro, p = carro.position;
      const inclinacion = objeto => {
        const q = objeto.getWorldQuaternion(objeto.quaternion.clone());
        return Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (q.x * q.x + q.z * q.z))));
      };
      const { impactos, original } = window.__pistaCarro;
      const actual = carro.vehicle.bodyVisual.geometry.attributes.position.array;
      let frente = 0, atras = 0;
      for (let i = 0; i < original.length; i += 3) {
        const delta = Math.hypot(actual[i] - original[i], actual[i + 1] - original[i + 1], actual[i + 2] - original[i + 2]);
        if (original[i] > 0) frente = Math.max(delta, frente);
        else atras = Math.max(delta, atras);
      }
      return { impactos, frente, atras, parqueado: g.cars.includes(carro) && !carro.driven && !carro.traffic,
        fuera: g.player.root.visible && g.player.position.distanceTo(p) > 1.2,
        desnivel: Math.abs(p.y - g.world.active.getMovementGroundHeight(p.x, p.z, p.y)),
        inclinacion: Math.max(inclinacion(carro.group), inclinacion(carro.vehicle.bodyVisual)) };
    });
    expect(estacionado.parqueado && estacionado.fuera).toBe(true);
    expect(estacionado.desnivel).toBeLessThan(.08);
    expect(estacionado.inclinacion).toBeLessThan(.05);
    expect(estacionado.impactos).toHaveLength(1);
    expect(estacionado.impactos[0].aviso).toBe('choque');
    expect(estacionado.impactos[0].fuerza).toBeGreaterThan(.45);
    expect(estacionado.impactos[0].z).toBeLessThan(-71);
    expect(estacionado.frente).toBeGreaterThan(.09);
    expect(estacionado.atras).toBe(0);
    expect(errores).toEqual([]);
  });
}

test('en la gasolinera E usa chatarra, Q paga la reparación y la pausa cancela el cobro', async ({ page }) => {
  await arrancar(page, false);
  await page.evaluate(async () => {
    const { ITEMS } = await import('/src/data/items.js');
    const g = window.__game;
    g.clock.hour = 21;
    g.stats.dinero = 1400;
    g.inventory.clear();
    g.inventory.add(ITEMS.chatarra, 1);
    g.traffic.alertForTheft = () => false;
    const c = window.__taller = g.cars.find(c => c.vehicle.model === 'sedanNoventero' && !c.traffic);
    const { x, z } = g.world.active.gasStation;
    c.position.set(x, g.world.active.getMovementGroundHeight(x, z, 0), z);
    c.group.rotation.set(0, -Math.PI / 2, 0);
    c.group.updateWorldMatrix(true, false);
    const puerta = c.driverDoor();
    g.player.position.copy(puerta); g.player.root.position.copy(puerta); g.player.velocity.set(0, 0, 0);
    g._syncVehicleColliders();
    c.recibirChoque({ u: c.length / 2, v: .62, a: -1, b: 0, ancho: .1 }, 1);
  });
  await page.waitForFunction(() => window.__game.carjack.target?.car === window.__taller);
  await page.keyboard.press('y');
  const taller = page.locator('#carjack-taller');
  await expect(taller).toBeVisible();
  await expect(taller).toContainText('1 chatarra');
  await expect(taller).toContainText('$ 900');
  const luces = () => page.evaluate(() => window.__taller.vehicle.beam.material.userData.lucesActivas.toArray());
  expect(await luces()).toEqual([1, 0, 1, 1]);
  await page.keyboard.down('e');
  await page.waitForFunction(() => window.__game.carjack.taller.avance > .1);
  await page.keyboard.up('e');
  await page.waitForFunction(() => !window.__game.carjack.taller.avance);
  expect(await page.evaluate(() => window.__game.inventory.count('chatarra'))).toBe(1);
  // La Q de cambiar de pestaña en pausa nunca autoriza pagar el arreglo.
  await page.keyboard.down('q');
  await page.waitForFunction(() => window.__game.carjack.taller.avance > .25);
  await page.keyboard.press('Escape');
  await page.keyboard.up('q');
  await expect(page.locator('#carjack-hud')).toBeHidden();
  await page.keyboard.down('q');
  await expect(page.locator('.pause-tab[aria-selected="true"]')).toContainText(/mapa/i);
  await page.keyboard.press('Escape');
  await expect(taller).toBeVisible();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => [window.__game.carjack.taller.avance, window.__game.carjack.taller.tecla])).toEqual([0, null]);
  await page.keyboard.up('q');
  await page.keyboard.down('e');
  await expect(taller).toBeHidden();
  await page.keyboard.up('e');
  await expect(page.locator('#carjack-panel')).toBeHidden();
  await expect(page.locator('#carjack-mandos')).toBeVisible();
  expect(await luces()).toEqual([1, 1, 1, 1]);
  expect(await page.evaluate(() => [window.__game.inventory.count('chatarra'), window.__game.stats.dinero])).toEqual([0, 1400]);
  await page.evaluate(() => {
    const car = window.__taller;
    car.recibirChoque({ u: 0, v: -car.width / 2, a: 0, b: 1, ancho: .45 }, .74);
  });
  await expect(taller).toBeVisible();
  await page.keyboard.down('q');
  await expect(taller).toBeHidden();
  await page.keyboard.up('q');
  expect(await page.evaluate(() => [window.__taller.danos, window.__game.stats.dinero])).toEqual([null, 500]);
});

test('la sala prueba cuatro choques, vuelve al modelo limpio y usa audio de impacto proporcional a la fuerza', async ({ page }) => {
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.goto('/sala.html?prueba=vehiculos&vehiculo=sedanNoventero');
  const boton = nombre => page.getByRole('button', { name: nombre, exact: true });
  await expect(boton('Choque frontal')).toBeVisible({ timeout: 120_000 });
  const noche = page.getByRole('button', { name: /Noche/ });
  await expect(noche).toHaveCount(1);
  await noche.click();
  const iluminado = () => page.evaluate(() => window.__flota.cars.find(c => c.id === 'sedanNoventero').car.vehicle.beam.visible);
  expect(await iluminado()).toBe(true);
  await page.getByRole('button', { name: /Día/ }).click();
  expect(await iluminado()).toBe(false);
  const revision = () => page.evaluate(() => {
    const car = window.__flota.cars.find(c => c.id === 'sedanNoventero').car;
    return car.danos?.ultimo ?? null;
  });
  const fragmentos = () => page.evaluate(() => !!window.__sala.scene.getObjectByName('Fragmentos del choque')?.visible);
  await boton('Pausar').click();
  await page.evaluate(() => {
    const car = window.__flota.cars.find(c => c.id === 'sedanNoventero').car;
    const chapa = () => car.vehicle.bodyVisual.geometry.attributes.position.array;
    const inicio = chapa().slice();
    window.__pliegue = () => {
      const puntos = chapa();
      let fondo = 0;
      for (let i = 0; i < puntos.length; i += 3) fondo = Math.max(fondo, inicio[i] - puntos[i]);
      return fondo;
    };
  });
  const pliegue = () => page.evaluate(() => window.__pliegue());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await boton('Choque frontal').click();
  expect(await revision()).toBe('frente');
  const asentado = await pliegue();
  expect(asentado).toBeGreaterThan(.18);
  expect(await fragmentos()).toBe(false);
  await boton('Reparar').click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.keyboard.press('1');
  await expect.poll(revision).toBe('frente');
  expect(await pliegue()).toBeLessThan(.001);
  await boton('Un fotograma').click();
  await expect.poll(pliegue).toBeGreaterThan(.01);
  expect(await pliegue()).toBeLessThan(asentado * .65);
  await page.keyboard.press('n');
  await expect.poll(revision).toBe(null);
  await boton('Un fotograma').click();
  expect(await pliegue()).toBe(0);
  expect(await fragmentos()).toBe(false);
  await boton('Continuar').click();
  for (const [texto, zona] of [['Poste en la esquina', 'frente'], ['Golpe de lado', 'derecha'],
    ['Golpe atrás', 'atras'], ['Choque frontal', 'frente']]) {
    await boton(texto).click();
    expect(await revision()).toBe(zona);
    expect(await fragmentos()).toBe(true);
    await boton('Reparar').click();
    expect(await revision()).toBe(null);
    expect(await fragmentos()).toBe(false);
  }
  // Medir muestras del sintetizador en búfer, independientemente de los parlantes del equipo.
  const tonos = await page.evaluate(async () => {
    const { AudioSystem } = await import('/src/systems/AudioSystem.js');
    const sintetizar = async (fuerza, entreCarros = false) => {
      const ctx = new OfflineAudioContext(1, 33075, 44100);
      const sonido = Object.create(AudioSystem.prototype);
      sonido._fx = () => ({ ctx, out: ctx.destination });
      sonido.playCarImpact(fuerza, entreCarros);
      const datos = (await ctx.startRendering()).getChannelData(0);
      let energia = 0, pico = 0, final = 0;
      for (let i = 0; i < datos.length; i++) {
        energia += datos[i] ** 2;
        pico = Math.max(pico, Math.abs(datos[i]));
        if (Math.abs(datos[i]) > .001) final = i;
      }
      return { energia, pico, final };
    };
    return [await sintetizar(.21), await sintetizar(1), await sintetizar(1, true), await sintetizar(0)];
  });
  const [leve, fuerte, metal, silencio] = tonos;
  expect(leve.energia).toBeGreaterThan(0);
  expect(fuerte.energia).toBeGreaterThan(leve.energia * 3);
  expect(fuerte.final).toBeGreaterThan(leve.final);
  expect(metal.energia).not.toBe(fuerte.energia);
  expect(Math.max(fuerte.pico, metal.pico)).toBeLessThan(1);
  expect(silencio.energia).toBe(0);
  await boton('Silenciar').click();
  expect(await page.evaluate(() => [window.__sala.audio.isMuted(), localStorage.getItem('bazuko.audio_muted')])).toEqual([true, null]);
  await boton('Activar sonido').click();
  await page.evaluate(() => {
    const a = window.__sala.audio;
    const golpe = a.playCarImpact.bind(a);
    window.fuerzas = [];
    a.playCarImpact = f => { window.fuerzas.push(f); golpe(f); };
  });
  for (const [tecla, zona] of [['1', 'frente'], ['2', 'frente'], ['3', 'derecha'], ['4', 'atras']]) {
    await page.keyboard.press(tecla);
    await expect.poll(revision).toBe(zona);
    await page.keyboard.press('n');
    await expect.poll(revision).toBe(null);
  }
  expect(await page.evaluate(() => window.fuerzas)).toEqual([1, .97, .77, .82]);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#sala-estado')).not.toContainText('sedanNoventero');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#sala-estado')).toContainText('sedanNoventero');
  expect(errores).toEqual([]);
});

test('el freno de mano deja caucho en la vía y una sola voz de fricción hasta recuperar el agarre', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await arrancar(page, false);
  await page.evaluate(prepararTerminal);
  await page.waitForFunction(() => window.__game.carjack.target?.car === window.__pistaCarro.carro);
  await page.keyboard.press('y');
  await page.waitForFunction(() => window.__game.carjack.car && !window.__game.carjack.transition);
  await page.evaluate(() => {
    const g = window.__game;
    window.__frenada = { sonidos: new Set(), huboMarca: false };
    const anterior = g.audio.actualizarDerrape.bind(g.audio);
    g.audio.actualizarDerrape = fuerza => {
      anterior(fuerza);
      if (g.audio._derrape) window.__frenada.sonidos.add(g.audio._derrape.fuente);
      if (g.huellasFrenada.malla?.visible) window.__frenada.huboMarca = true;
    };
  });
  await page.keyboard.down('w');
  await page.keyboard.down('Shift');
  await page.waitForFunction(() => window.__game.carjack.speed > 12);
  expect(await page.evaluate(() => {
    const rig = window.__game.cameraRig;
    return [rig.camera.fov - rig.baseFov, rig._bobAmount];
  })).toEqual([0, 0]);
  await page.keyboard.up('Shift');
  await page.keyboard.up('w');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => Math.abs(window.__game.carjack.speed) < .4);
  await page.keyboard.up('Space');
  const resultado = await page.evaluate(() => {
    const { audio, huellasFrenada: huellas, carjack } = window.__game;
    const { huboMarca, sonidos } = window.__frenada;
    const respuesta = { huboMarca, tramos: huellas.cantidad, voces: sonidos.size, apagado: !audio._derrape };
    for (let i = 0; i < 1800; i++) huellas.update(1 / 60, carjack);
    return { ...respuesta, desaparece: !huellas.malla?.visible };
  });
  expect(resultado.tramos).toBeGreaterThan(4);
  expect(resultado).toMatchObject({ huboMarca: true, voces: 1, apagado: true, desaparece: true });
});
