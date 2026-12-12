import { azarDeVoces } from './voces/azar.js';

// Dos tomas mono de 460 ms compartidas por la flota. Una sola fuente por
// cruce, incluidas las gotas que terminan de caer detrás del neumático.
export function wheelSplashBuffer(ctx, variant) {
  const rate = 20000, buffer = ctx.createBuffer(1, .46 * rate, rate);
  const data = buffer.getChannelData(0), random = azarDeVoces(variant ? 0x37e5 : 0xcba2);
  let spray = 0, water = 0, low = 0, grain = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate, noise = 2 * random() - 1;
    spray += (.68 - .83 * t) * (noise - spray);
    water += .127 * (spray - water);
    low += .028 * (water - low);
    grain += .019 * (random() - .5 - grain);
    // La rueda desplaza el agua grave de golpe. El abanico de agua fina
    // tarda unas centésimas en abrirse y pierde brillo al volver al piso.
    const contact = Math.min(1, t / .009) * Math.max(0, 1 - t / .145) ** 2;
    const fan = Math.min(1, t / .052) * (1 - i / (data.length - 1)) ** 2;
    data[i] = 1.9 * contact * (water - low) + .99 * fan * (1 + 6 * grain) * (spray - water);
  }

  // Pequeños impactos irregulares, más espaciados al final de la estela.
  for (let j = 0; j < 72; j++) {
    const t = .054 + .382 * random() ** 1.7;
    const offset = Math.round(t * rate), hz = 580 + 2950 * random() ** 2;
    const n = Math.round(290 - .05 * hz), level = (.048 + .17 * random()) * (1 - t);
    for (let i = 0; i < n; i++) {
      const u = i / n, phase = 2 * Math.PI * hz * i / rate * (1 + .14 * u);
      data[offset + i] += level * Math.min(1, i / 8) * (1 - u) ** 3 * (Math.sin(phase) + random() - .5);
    }
  }
  return buffer;
}
