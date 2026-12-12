import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Raycaster, Scene, Triangle, Vector3 } from 'three';
import { Car } from '../src/entities/Car.js';
import { agregarMarcos } from '../src/entities/marcoPuerta.js';
import { actualizarCompresion, comprimirPaneles } from '../src/systems/impactoCarro.js';
import { CAR_MODEL_IDS } from '../src/world/bogota/carModels.js';
import { getCarGeometry } from '../src/world/bogota/VehicleBody.js';

function crear(t, model) {
  const car = new Car(new Scene(), new Vector3(), 0, { kind: 'carro', model, variant: 2 });
  t.after(() => car.dispose());
  return car;
}

const golpe = (car, lado) => ({ u: car.length / 2, v: lado * car.width * .31, a: -1, b: -lado * .3, ancho: .7 });

// Muestras de las rendijas bajo el tablero y encima del eje en las vistas
// desde el andén y a la altura de las rodillas. Encuadre de 1440 x 900.
const vistas = {
  furgon: { anden: [[440, 452], [432, 536], [480, 576], [464, 600]],
    rodillas: [[209, 249], [224, 255], [318, 364], [332, 376], [381, 386], [723, 410]] },
  citadino: { anden: [[464, 448], [464, 456]], rodillas: [[270, 165], [292, 188]] },
  sedanNoventero: { anden: [[424, 488], [424, 506]], rodillas: [[292, 210], [292, 244]] },
  hatchPopular: { anden: [[416, 472]], rodillas: [[248, 166], [248, 210]] },
  pickup: { anden: [[400, 520], [400, 544]], rodillas: [[248, 254], [270, 386]] },
};

for (const [model, tomas] of Object.entries(vistas)) {
  test(model + ' cierra el costado de la cabina por ambas puertas antes y después del golpe', t => {
    const car = crear(t, model), { trimMesh, group } = car.vehicle;
    const { floor, seat, dash } = getCarGeometry(model).spec.interior;
    const y = floor - .08, b = car.width / 2;
    const luces = group.getObjectByName('Lámparas y placas');
    const rayo = new Raycaster();
    car.setPlayerDriver(true);
    for (const lado of [-1, 1]) {
      const camaras = {
        anden: [seat - .45, y + .63, lado * (b + 1.29), seat + .24, y + .46, lado * .37, 55],
        rodillas: [seat - .18, y + .3, lado * (b + .75), dash - .16, y + .12, lado * .27, 42],
      };
      for (const choque of [false, true]) {
        if (choque) { car.recibirChoque(golpe(car, lado), 1); car.update(.7); }
        const original = trimMesh.geometry;
        const puerta = car.abrirPuerta(lado);
        puerta.mover(1);
        car.group.updateMatrixWorld(true);
        for (const [nombre, muestras] of Object.entries(tomas)) {
          const plano = camaras[nombre], cam = new PerspectiveCamera(plano[6], 1.6, .024, 90);
          cam.position.set(...plano.slice(0, 3));
          cam.lookAt(...plano.slice(3, 6));
          cam.updateMatrixWorld();
          for (const [x, y] of muestras) {
            rayo.setFromCamera({ x: lado * (1 - x / 720), y: 1 - y / 450 }, cam);
            const borde = rayo.intersectObject(trimMesh, false)[0];
            const lugar = [lado, choque, nombre, x, y].join(' ');
            assert.ok(borde && borde.point.z * lado > .49, lugar);
            // La óptica se adelanta en el sombreador para quedar sobre el esmalte.
            const lente = rayo.intersectObject(luces, false)[0];
            if (lente) assert.ok(borde.distance < lente.distance * .9992 - .045, 'repetidor visible en ' + lugar);
          }
        }
        car.cerrarPuerta();
        assert.equal(trimMesh.geometry, original);
        if (choque) assert.ok(car.reparar());
      }
    }
  });
}

function plantilla(geo) {
  const datos = [];
  const { indices, puntos } = agregarMarcos(geo, [{ nombre: 'position', datos, n: 3 }]);
  return { indices, puntos, longitud: datos.length };
}

test('el umbral queda en el lote fijo, despeja las ruedas y desaparece al cerrar', t => {
  const tri = new Triangle(), q = new Vector3(), n = new Vector3();
  for (const model of CAR_MODEL_IDS.filter(id => id !== 'buseta')) {
    const car = crear(t, model), geo = getCarGeometry(model), { spec } = geo;
    const { trimMesh, bodyVisual } = car.vehicle, original = trimMesh.geometry;
    const { indices } = plantilla(geo);
    const eje = new Vector3(spec.axleF, spec.r, 0);
    const radio = Math.hypot(spec.r, spec.wheel.width / 2);
    const hijos = bodyVisual.children.length;
    for (const lado of [-1, 1]) {
      const puerta = car.abrirPuerta(lado);
      assert.equal(bodyVisual.children.length, hijos + 1);
      assert.equal(puerta.pivote.children.length, 5);
      const { index, attributes: a } = trimMesh.geometry;
      const longitud = indices[lado < 0 ? 0 : 1].length;
      assert.ok(longitud > 0 && longitud / 3 <= (model === 'furgon' ? 210 : 120));
      for (let i = index.count - longitud; i < index.count; i += 3) {
        tri.setFromAttributeAndIndices(a.position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
        assert.ok(tri.getNormal(n).dot(q.fromBufferAttribute(a.normal, index.getX(i))) > 0, model);
        for (const p of [tri.a, tri.b, tri.c]) {
          assert.ok(p.z * lado > .48, model);
          p.z = 0;
        }
        // La proyección completa de la llanta cabe en este círculo aun con giro.
        assert.ok(tri.closestPointToPoint(eje, q).distanceTo(eje) > radio, model);
      }
      car.cerrarPuerta();
      assert.equal(trimMesh.geometry, original);
      assert.equal(bodyVisual.children.length, hijos);
    }
  }
});

test('el canto del cortafuegos acompaña el pliegue y el arreglo también con la puerta abierta', t => {
  const car = crear(t, 'furgon'), reloj = {};
  const { puntos, longitud } = plantilla(getCarGeometry('furgon'));
  assert.ok(puntos.length > 0);
  const trim = car.vehicle.trimMesh, original = trim.geometry;
  comprimirPaneles(reloj, car, golpe(car, -1), 16, 1);
  const comprobar = () => {
    const datos = trim.geometry.attributes.position.array, inicio = datos.length - longitud;
    for (let i = 0; i < puntos.length; i += 2) {
      const k = inicio + puntos[i], j = puntos[i + 1];
      assert.deepEqual(datos.slice(k, k + 3), datos.slice(j, j + 3));
    }
    return datos.slice(inicio);
  };
  car.abrirPuerta(-1);
  const sano = comprobar();
  actualizarCompresion(reloj, .035);
  assert.notDeepEqual(comprobar(), sano);
  actualizarCompresion(reloj, 1);
  assert.ok(car.reparar(reloj._panelesActivos));
  car.abrirPuerta(-1);
  actualizarCompresion(reloj, .21);
  assert.notDeepEqual(comprobar(), sano);
  actualizarCompresion(reloj, .21);
  assert.deepEqual(comprobar(), sano);
  car.cerrarPuerta();
  assert.equal(trim.geometry, original);
});
