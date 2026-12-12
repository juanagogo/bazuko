import { Vector3 } from 'three';
import { Car } from '../entities/Car.js';
import { PoliceOfficer } from '../entities/PoliceOfficer.js';
import { PatrolCar } from '../entities/patrolCar.js';

export async function montarPatrulla(sala, modelo) {
  const centro = new Vector3(0, 0, -8);
  const carro = new Car(sala.scene, centro, 0, {
    traffic: true, kind: 'police', variant: 3, model: modelo === 'sedanPopular' ? modelo : 'todoterrenoPatrulla'
  });
  const cabina = new PatrolCar(carro);
  cabina.setPassengerInside(false);
  carro.marker.visible = false;
  for (const objeto of sala.scene.children) if (objeto.isGridHelper) objeto.visible = false;
  const agente = new PoliceOfficer(sala.scene, { role: 'acompanante', index: 1 });
  await agente.preload();
  agente.position.copy(centro).add(new Vector3(1.3, 0, 2));
  agente.root.position.copy(agente.position);
  agente.root.rotation.y = Math.PI / 2;
  agente.root.visible = true;

  const encuadres = {
    conjunto: { centro: centro.clone().add(new Vector3(.25, .87, .50)), distancia: new Vector3(5.8, 1.6, 6) },
    parrilla: { centro: centro.clone().add(new Vector3(.32, .95, 0)), distancia: new Vector3(4.85, .92, -3.65) },
    perfil: { centro: centro.clone().add(new Vector3(0, .98, 0)), distancia: new Vector3(0, .42, -5.35) },
    porton: { centro: centro.clone().add(new Vector3(-.18, .98, 0)), distancia: new Vector3(-4.65, 1.08, -3.78) },
    frente: { centro: agente.position.clone().add(new Vector3(0, 1.36, 0)), distancia: new Vector3(1.68, .14, .22) },
    espalda: { centro: agente.position.clone().add(new Vector3(0, 1.36, 0)), distancia: new Vector3(-1.68, .14, .22) }
  };
  let vista = encuadres.conjunto;
  const encuadrar = camera => {
    sala.player.root.visible = !vista;
    if (vista) {
      camera.position.copy(vista.distancia).multiplyScalar(1 / Math.min(1, camera.aspect)).add(vista.centro);
      camera.lookAt(vista.centro);
      camera.updateMatrixWorld();
    }
    agente._updateDetail(camera.position.distanceTo(agente.position));
  };
  let noche;
  let puertaAbierta = false;
  const actualizar = dt => {
    const oscuridad = sala.hour < 6 || sala.hour >= 18;
    if (noche !== oscuridad) {
      noche = oscuridad;
      carro.setNight(noche);
    }
    carro.update(dt);
    carro.animateDrive(0, false, { dt, speed: 0 });
    cabina.update(dt);
    agente.character.update(dt, { speed: 0 });
  };
  sala.beforeRender.add(encuadrar);
  sala.updaters.add(actualizar);
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    sala.beforeRender.delete(encuadrar);
    sala.updaters.delete(actualizar);
    agente.dispose();
    cabina.dispose();
    carro.dispose();
  });
  return {
    acciones: [
      { texto: 'Conjunto', hacer: () => { vista = encuadres.conjunto; } },
      { texto: 'Frente de la patrulla', hacer: () => { vista = encuadres.parrilla; } },
      { texto: 'Perfil de la patrulla', hacer: () => { vista = encuadres.perfil; } },
      { texto: 'Portón trasero', hacer: () => { vista = encuadres.porton; } },
      { texto: 'Abrir o cerrar puerta', hacer: () => {
        puertaAbierta = !puertaAbierta;
        cabina.setDoor(-1, puertaAbierta);
      } },
      { texto: 'Uniforme de frente', hacer: () => { vista = encuadres.frente; } },
      { texto: 'Uniforme de espalda', hacer: () => { vista = encuadres.espalda; } },
      { texto: 'Recorrer a pie', hacer: () => { vista = null; } }
    ]
  };
}
