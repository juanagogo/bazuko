// Alturas de apoyo medidas en mm sobre las dos mallas vestidas a talla 1.
// Cada par comparte pose. Cambiar de distancia no cambia el apoyo de la
// pelvis ni el de los zapatos. Las columnas son altura y avance de cadera,
// retroceso de pies, correcciones verticales de tobillo izquierdo y derecho
// y ajuste del apoyo de la palma sobre el tejido del muslo.
// La orientación de las rodillas también cambia cuánto asoma el pantalón
// sobre el canto del tablón. La chaqueta larga apoya antes que la camisa.
const fit = (height, hipZ, footSetback, left, right = left, palm = 0) => ({
  height: height / 1080, hipZ: hipZ / 1080, footSetback: footSetback / 1080,
  ankleLift: left / 1080, rightLift: right / 1080, palmLift: palm / 1080
});

export const BENCH_FITS = {
  'hombre-mayor': {
    parque: fit(627.5, -97, 0, -3, 1.5, -2),
    'parque-chaqueta': fit(654, -97, 0, -3, 2, -2)
  },
  'hombre-adulto': {
    parque: fit(624.5, -97, 0, 12, 11.5, 2),
    'parque-chaqueta': fit(652, -97, 0, 12, 11.5, 3)
  },
  'hombre-joven': {
    parque: fit(621, -97, 0, 14.5, 14, 5),
    'parque-chaqueta': fit(649, -97, 0, 14.5, 14, 5)
  },
  'mujer-joven': {
    parque: fit(632, 0, 0, 11, 8.5),
    'parque-blusa': fit(617, 0, 0, 11.5, 8.5, -12)
  },
  'mujer-adulta': {
    parque: fit(643, 0, 45, 14, 9.5),
    'parque-blusa': fit(649, -74, 75, 9.5, 7.5, -11),
    'parque-cuero': fit(648, 0, 90, 8, 1),
    'parque-cuero-blusa': fit(625.5, 0, 0, -5.5, -8, -12),
    portal: fit(668.5, 0, 90, 17.5, 14, 4),
    'portal-blusa': fit(650.5, -42, 75, 12.5, 8.5, -11),
    'portal-cuero': fit(672.5, 0, 90, 6.5, -.5, 4),
    'portal-cuero-blusa': fit(657, -18, 45, -2.5, -8, -8)
  },
  'mujer-mayor': {
    parque: fit(650.5, 0, 0, 7.5, 7),
    'parque-blusa': fit(636, -66, 60, 7.5, 7, -12),
    'parque-cuero': fit(656, 0, 60, -.5, -6.5),
    'parque-cuero-blusa': fit(655, -58, 60, -8, -9, -7),
    portal: fit(677.5, -10, 90, 14.5, 9.5),
    'portal-blusa': fit(688.5, -90, 90, 7, 7, -5),
    'portal-cuero': fit(681, 0, 75, .5, -6, 3),
    'portal-cuero-blusa': fit(666.5, -42, 60, -7.5, -9, -7)
  }
};

// El conjunto de apoyos se hornea por cuerpo. Solo se especializan las
// combinaciones que usan quienes tienen banca en el parque o en el Portal.
export function benchSupportFor(real, portal, paths) {
  const bench = portal ? 'portal' : 'parque';
  const leather = bench + '-cuero';
  const seat = real.calzado === 'zapatos' && paths?.[leather] ? leather : bench;
  const dressed = seat + '-' + real.ropa;
  return paths?.[dressed] ? dressed : seat;
}

export const benchStanceName = support => support === 'parque' ? 'banca' : 'banca-' + support;
