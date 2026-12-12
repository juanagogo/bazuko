// La mano que invita a avanzar se recoge hacia el hombro. Al entrar bajo
// el techo cambia a palma alta y después baja para revisar la orden.
export function indicarManiobra(rig, gesto) {
  const { guiar, alto, vaiven, lado, orden } = gesto;
  const brazo = Math.min(1, guiar + alto);
  if (brazo > .002) {
    const avance = guiar / brazo;
    const recoger = avance * (.5 + .5 * vaiven);
    rig._rotate('spine', .08 * avance, .15 * lado, .04 * lado, brazo);
    rig._aim('rightArm', -.46 - .23 * recoger, -.46 - .34 * recoger, .65 - .35 * recoger, brazo);
    rig._aim('rightForeArm', -.12 + .28 * recoger, 1 - .37 * avance, .12 + .83 * avance - 1.34 * recoger, brazo);
    rig._rotate('rightHand', .35 * avance - .63 * recoger, .12, -.18, brazo);
    rig._aim('leftArm', .34 + .21 * lado, -.85, .28, guiar);
    rig._aim('leftForeArm', -.33 - .5 * lado, -.11, .82, guiar);
  }
  if (orden > .002) {
    rig._rotate('spine', .15, -.05, -.075, orden);
    rig._aim('leftArm', .26, -.9, .37, orden);
    rig._aim('leftForeArm', -.63, .28, .74, orden);
    rig._aim('rightArm', -.4, -.75, .48, orden);
    rig._aim('rightForeArm', .59, .27 + vaiven * .08, .74, orden);
  }
}
