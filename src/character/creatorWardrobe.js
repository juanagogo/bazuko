// Los nombres de las muestras corresponden a tintes del material de calle.
// Las dos zonas de una prenda se tiñen juntas. Sin tonos se conserva el glTF.
import { SHOE_TONES } from './archetypes.js';
import { GARMENTS } from './streetMaterials.js';

export const FABRIC = {
  carbón: '#27272b', azul: '#2f5f8a', oliva: '#4a5a3f', vino: '#8f2f4a',
  ladrillo: '#b5632f', mostaza: '#b7a453', morado: '#6a4c7d', crema: '#e8e3d6'
};

export const BOTTOMS = {
  negro: '#23272f', índigo: '#33405a', jean: '#2f4d75', acero: '#5e6b7a',
  musgo: '#4f6658', café: '#4a4238', tabaco: '#86622f', piedra: '#8f9aa5'
};

const LEATHERS = ['negro', 'ébano', 'chocolate', 'castaño', 'grafito', 'gris'];
export const LEATHER = Object.fromEntries(SHOE_TONES.map((color, i) => [LEATHERS[i], color]));
export const PRINTS = [{ id: 'liso', label: 'Liso' }, { id: 'rayas', label: 'Rayas' }, { id: 'franela', label: 'Cuadros' }];

export function dyeOptions({ ropa, calzado, tonos }) {
  if (!Object.hasOwn(GARMENTS, ropa)) return {};
  return {
    arriba: FABRIC,
    abajo: BOTTOMS,
    patronColor: tonos && tonos.patron !== 'liso' ? FABRIC : null,
    calzado: calzado === 'zapatos' ? LEATHER : null,
  };
}

export function dyedOutfit(real, patch = {}) {
  const { arriba = FABRIC.oliva, abajo = BOTTOMS.índigo, patron = 'liso', patronColor, calzado } = { ...real.tonos, ...patch };
  const tonos = { arriba, abajo, patron, patronColor: patronColor ?? FABRIC.crema };
  if (tonos.arriba === tonos.patronColor) {
    tonos.patronColor = arriba === FABRIC.crema ? FABRIC.carbón : FABRIC.crema;
  }
  if (real.calzado === 'zapatos' && calzado) tonos.calzado = calzado;
  return tonos;
}

/** El cuero puede conservar su tinte sin activar los dos tintes de la tela. */
export function selectDye(real, field, color) {
  const { tonos, tonoCalzado, ...next } = real;
  const leather = field === 'calzado' ? color : tonos?.calzado ?? tonoCalzado;
  if ((field === 'patron' && color === 'original') || (field === 'calzado' && !tonos)) {
    if (real.calzado === 'zapatos' && leather) next.tonoCalzado = leather;
  } else {
    next.tonos = dyedOutfit(real, { [field]: color, calzado: leather });
  }
  return next;
}

export function randomOutfit(real, random = Math.random) {
  if (!dyeOptions(real).arriba) return real;
  const pick = (palette) => {
    const colors = Object.values(palette);
    return colors[Math.floor(random() * colors.length)];
  };
  return { ...real, tonos: dyedOutfit(real, {
    arriba: pick(FABRIC), abajo: pick(BOTTOMS),
    patron: pick(['liso', 'liso', 'liso', 'rayas', 'franela']),
    patronColor: pick(FABRIC),
    calzado: pick(LEATHER)
  }) };
}
