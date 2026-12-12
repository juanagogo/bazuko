import * as THREE from 'three';
import { createRealisticCharacter } from '../character/RealisticCharacter.js';
import { createClothingMoisture } from '../character/clothingMoisture.js';
import { el } from './dom.js';
import { icon, setIcon } from './icons.js';

/** La sombra del personaje, a marcador: rayas dentro de un óvalo, sobre el cartón. No se mueve, no cuesta luces. */
function sombraDibujada() {
  const lienzo = document.createElement('canvas');
  lienzo.width = 512; lienzo.height = 256;
  const c = lienzo.getContext('2d');
  c.strokeStyle = '#14110C';
  c.lineCap = 'round';
  c.lineWidth = 9;
  c.beginPath();
  for (let x = -120, i = 0; x < 640; x += 24, i++) {
    const dentro = (y) => Math.max(0, 1 - ((x + (128 - y) * .55 - 256) / 236) ** 2 - ((y - 128) / 116) ** 2);
    let ini = null, fin = null;
    for (let y = 8; y <= 248; y += 4) if (dentro(y) > 0) { ini ??= y; fin = y; }
    if (ini === null) continue;
    const corre = (i * 37 % 11) - 5; // la mano no empareja las puntas
    c.moveTo(x + (128 - ini - corre) * .55, ini + corre);
    c.lineTo(x + (128 - fin + corre) * .55, fin - corre);
  }
  c.stroke();
  const textura = new THREE.CanvasTexture(lienzo);
  textura.colorSpace = THREE.SRGBColorSpace;
  const sombra = new THREE.Mesh(new THREE.PlaneGeometry(1.5, .75), new THREE.MeshBasicMaterial({ map: textura, transparent: true, opacity: .82, toneMapped: false, depthWrite: false }));
  sombra.rotation.x = -Math.PI / 2;
  sombra.position.set(.12, .002, .02);
  return sombra;
}

const VIEWS = { body: 'Entero', face: 'Cara', feet: 'Pies' };
export const PREVIEW_FOV = 27;
const FRUSTUM = 2 * Math.tan(PREVIEW_FOV * Math.PI / 360);

// Altura de los ojos ya en el mundo. Cubre tanto las seis estaturas como una talla guardada.
export function previewFrame(view, eyeHeight, aspect) {
  if (view === 'face') return { y: eyeHeight - .047, z: .15 + Math.max(.49, .43 / aspect) / FRUSTUM };
  if (view === 'feet') return { y: .24, z: .21 + Math.max(.66, .79 / aspect) / FRUSTUM };
  const top = eyeHeight + .28;
  return { y: (top - .14) / 2, z: Math.max(top + .14, 1.28 / aspect) / FRUSTUM };
}

export function createCreatorPreview(root, resizeName) {
  const canvas = root.querySelector('#creator-canvas');
  const espera = root.querySelector('#creator-wait');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const eye = new THREE.Vector3();
  const target = new THREE.Vector3();
  const position = new THREE.Vector3();
  let renderer, camera, scene, char, shadow, pending, loading = false;
  let last = 0, raf = 0, dirty = true, moving = false;
  let view = 'body', wave = 0, eyeHeight = 1.68;
  let yaw = 0, goal = 0, drag = null;

  function setupScene() {
    camera = new THREE.PerspectiveCamera(PREVIEW_FOV, 1, .1, 50);
    scene = new THREE.Scene();
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.07;
    scene.add(new THREE.HemisphereLight('#fff8ed', '#927854', 2.15));
    const key = new THREE.DirectionalLight('#fff2e4', 2.35);
    key.position.set(2.2, 3, 3.4);
    const rim = new THREE.DirectionalLight('#ffe3b8', 1.5);
    rim.position.set(-3, 2.5, -2);
    shadow = sombraDibujada();
    scene.add(key, rim, shadow);
  }

  // Un solo montaje en curso. Si se recorren varias muestras, se conserva la última pendiente.
  async function mount() {
    loading = true;
    const look = pending;
    pending = null;
    try {
      if (char) {
        // La misma persona sigue respirando en el mismo punto del clip al probar una tela.
        const before = char.look.real;
        const pose = before.sexo === look.real.sexo && before.edad === look.real.edad ? char.motionState() : null;
        await char.setLook(look);
        if (pose) char.applyMotion(pose);
      } else {
        // Al probarse una prenda se ve seca incluso si está lloviendo en la partida.
        char = await createRealisticCharacter(look, { acabadoCivil: true, clothingMoisture: createClothingMoisture() });
        scene.add(char.group);
      }
      eyeHeight = char.eyePosition(eye)?.y ?? 1.68;
      if (!pending) espera.hidden = true;
      dirty = true;
    } catch (cause) {
      console.error('[Creador]', cause);
      if (pending) return;
      espera.textContent = 'No se pudo mostrar el personaje. Se puede seguir igual.';
      espera.hidden = false;
      renderer.clear();
    } finally {
      loading = false;
      if (char) char.group.visible = espera.hidden;
      if (!pending && !espera.hidden) canvas.setAttribute('aria-busy', 'false');
    }
  }

  const observer = new ResizeObserver(() => {
    if (!renderer || root.hidden) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(1.75, window.devicePixelRatio || 1);
    renderer.setDrawingBufferSize(width, height, ratio);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    resizeName();
    dirty = true;
  });
  observer.observe(canvas);

  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (pending && !loading) void mount();
    if (!char || !char.group.visible) return;
    // La pose en reposo no necesita el ritmo del monitor. Con movimiento reducido
    // basta un cuadro al cambiar de pieza, vista, giro o tamaño de ventana.
    if (!dirty && (reduced.matches || (!moving && now - last < 32))) return;
    const dt = Math.min(.05, Math.max(0, now - last) / 1000);
    last = now;
    const blend = reduced.matches ? 1 : 1 - Math.exp(-dt * 11);
    yaw += (goal - yaw) * blend;
    char.group.rotation.y = yaw;
    wave = Math.max(0, wave - dt);
    char.update(reduced.matches ? 0 : dt, { speed: 0, action: wave > 0 ? 'saludo' : null });
    const eyes = view === 'face' ? char.eyePosition(eye)?.y : eyeHeight;
    const { y, z } = previewFrame(view, eyes ?? eyeHeight, camera.aspect);
    position.set(0, y + (view === 'face' ? .015 : view === 'feet' ? .44 : .22), z);
    moving = Math.abs(goal - yaw) > .001 || Math.abs(camera.position.z - z) > .004;
    camera.position.lerp(position, blend);
    target.y += (y - target.y) * blend;
    camera.lookAt(target);
    // El achurado debe acabar dentro del cartón, aun al ver los pies de cerca.
    const size = Math.min(1, camera.position.z * camera.aspect * FRUSTUM / 1.85);
    shadow.scale.setScalar(size);
    shadow.position.x = .12 * size;
    renderer.render(scene, camera);
    if (dirty && !pending && !loading) canvas.setAttribute('aria-busy', 'false');
    dirty = false;
  }

  const views = el('div', { class: 'cr-views', role: 'group', 'aria-label': 'Encuadre' },
    Object.entries(VIEWS).map(([id, label]) => el('button', {
      type: 'button', class: 'cr-chip', 'data-vista': id, onclick: () => focus(id),
    }, label)));
  root.querySelector('.creator__intro').after(views);

  function turn(value) {
    goal = value;
    dirty = true;
  }

  function focus(id) {
    view = id;
    root.dataset.encuadre = id;
    wave = 0;
    if (id === 'face') turn(yaw - Math.atan2(Math.sin(yaw), Math.cos(yaw)));
    for (const button of views.children) {
      const selected = button.dataset.vista === id;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('elegido', selected);
    }
    dirty = true;
  }

  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, start: yaw };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    yaw = drag.start + (e.clientX - drag.x) * .012;
    turn(yaw);
  });
  canvas.addEventListener('lostpointercapture', () => { drag = null; });
  const step = Math.PI / 4;
  for (const [side, direction] of [['l', -1], ['r', 1]]) {
    const button = root.querySelector('#creator-rot-' + side);
    setIcon(button, 'rot' + side, { size: 20 });
    button.addEventListener('click', () => turn(goal + step * direction));
  }
  const front = el('button', {
    type: 'button', class: 'cinta cr-front',
    onclick: () => turn(yaw - Math.atan2(Math.sin(yaw), Math.cos(yaw))),
  }, icon('eye', { size: 18 }), 'De frente');
  root.querySelector('.creator__hint').before(front);
  root.querySelector('.creator__rot').addEventListener('keydown', e => {
    if (e.key === 'Home') front.click();
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turn(goal + (e.key === 'ArrowRight' ? step : -step));
    else return;
    e.preventDefault();
  });

  function update(look) {
    pending = look;
    canvas.setAttribute('aria-busy', 'true');
  }

  return {
    focus, update,
    open(look, initialView, greet) {
      if (!renderer) setupScene();
      if (char) {
        char.group.visible = false;
        renderer.clear();
      }
      espera.textContent = 'Un momentico';
      espera.hidden = false;
      update(look);
      focus(initialView);
      goal = yaw = .23;
      wave = greet && !reduced.matches ? 1.3 : 0;
      const { y, z } = previewFrame(view, eyeHeight, camera.aspect);
      target.y = y;
      camera.position.set(0, y + .22, z);
      last = performance.now();
      raf = requestAnimationFrame(loop);
    },
    close() {
      cancelAnimationFrame(raf);
      pending = drag = null;
    }
  };
}
