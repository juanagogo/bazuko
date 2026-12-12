// Estilos de calle del creador. Las muestras usan exactamente los tintes que recibe la prenda.
import { FABRIC, BOTTOMS, LEATHER, dyedOutfit } from './creatorWardrobe.js';

function outfit(real, arriba, abajo, patron = 'liso', patronColor, calzado) {
  return { ...real, tonos: dyedOutfit(real, { arriba, abajo, patron, patronColor, calzado }) };
}

export const STREET_PRESETS = [
  {
    id: 'sabio', label: 'El Sabio',
    desc: 'Melena y barba canosas. Chaqueta oscura curtida por los años de calle.',
    look: { piel: 2, peloColor: 5, ojos: 0, desgaste: 2,
      real: outfit({ sexo: 'hombre', edad: 'mayor', pelo: 'largo', barba: 'larga', ropa: 'chaqueta', calzado: 'zapatos' },
        FABRIC.carbón, BOTTOMS.índigo, 'liso', undefined, LEATHER.chocolate) }
  },
  {
    id: 'septima', label: 'La de la Séptima',
    desc: 'Pelo vinotinto, saco a cuadros y la mochila al hombro.',
    look: { piel: 3, peloColor: 7, ojos: 4, desgaste: 1, accesorios: ['mochila'],
      real: outfit({ sexo: 'mujer', edad: 'adulto', pelo: 'melena', barba: 'ninguna', ropa: 'saco', calzado: 'botas' },
        FABRIC.vino, BOTTOMS.negro, 'franela', FABRIC.carbón) }
  },
  {
    id: 'banca', label: 'Don de la banca',
    desc: 'Gorro de lana, barba blanca de varios días, chaqueta gruesa, botas y bastón.',
    look: { piel: 3, peloColor: 6, ojos: 5, desgaste: 2, accesorios: ['baston'],
      real: outfit({ sexo: 'hombre', edad: 'mayor', pelo: 'rapado', barba: 'descuidada', ropa: 'chaqueta', calzado: 'botas', cabeza: 'gorro-lana' },
        FABRIC.oliva, BOTTOMS.café) }
  },
  {
    id: 'parche', label: 'La del parche',
    desc: 'Pelo recogido, camiseta de rayas y tenis para caminar todo el día.',
    look: { piel: 4, peloColor: 1, ojos: 1, desgaste: 0,
      real: outfit({ sexo: 'mujer', edad: 'joven', pelo: 'cola', barba: 'ninguna', ropa: 'blusa', calzado: 'tenis' },
        FABRIC.mostaza, BOTTOMS.jean, 'rayas', FABRIC.carbón) }
  },
  {
    id: 'caminante', label: 'El Caminante',
    desc: 'Pelo revuelto entrecano, bigote, bastón y mochila. Recorre la ciudad descalzo.',
    look: { piel: 4, peloColor: 5, ojos: 0, desgaste: 2, accesorios: ['baston', 'mochila'],
      real: outfit({ sexo: 'hombre', edad: 'mayor', pelo: 'desordenado', barba: 'bigote', ropa: 'camisa', calzado: 'descalzo' },
        FABRIC.ladrillo, BOTTOMS.musgo, 'franela', FABRIC.carbón) }
  },
  {
    id: 'dona', label: 'La Doña',
    desc: 'Pelo largo canoso y saco de lana para aguantar las noches bogotanas.',
    look: { piel: 2, peloColor: 5, ojos: 2, desgaste: 2,
      real: outfit({ sexo: 'mujer', edad: 'mayor', pelo: 'largo', barba: 'ninguna', ropa: 'saco', calzado: 'botas' },
        FABRIC.morado, BOTTOMS.acero) }
  },
  {
    id: 'reciclador', label: 'El Reciclador',
    desc: 'Camiseta rota, cargo lleno de bolsillos y tenis que ya no dan más.',
    look: { piel: 3, peloColor: 0, ojos: 1, desgaste: 2,
      real: outfit({ sexo: 'hombre', edad: 'adulto', pelo: 'desordenado', barba: 'descuidada', ropa: 'rota', calzado: 'tenis-rotos' },
        FABRIC.crema, BOTTOMS.musgo) }
  },
  {
    id: 'boina', label: 'La Boina',
    desc: 'Boina sobre el pelo corto, saco a rayas y zapatos de cuero castaño.',
    look: { piel: 5, peloColor: 0, ojos: 0, desgaste: 1,
      real: outfit({ sexo: 'mujer', edad: 'adulto', pelo: 'corto', barba: 'ninguna', ropa: 'saco', calzado: 'zapatos', cabeza: 'boina' },
        FABRIC.oliva, BOTTOMS.tabaco, 'rayas', FABRIC.crema, LEATHER.castaño) }
  },
  {
    id: 'pelao', label: 'El Pelao',
    desc: 'Joven, crespo y con el buzo de siempre. Lleva poco en la calle.',
    look: { piel: 4, peloColor: 0, ojos: 0, desgaste: 1,
      real: outfit({ sexo: 'hombre', edad: 'joven', pelo: 'crespo', barba: 'ninguna', ropa: 'buzo', calzado: 'tenis' },
        FABRIC.azul, BOTTOMS.acero) }
  },
  {
    id: 'rueda', label: 'La Rueda',
    desc: 'Crespos azules y sudadera vinotinto. Todo lo que lleva cabe en la mochila.',
    look: { piel: 1, peloColor: 8, ojos: 3, desgaste: 1, accesorios: ['mochila'],
      real: outfit({ sexo: 'mujer', edad: 'adulto', pelo: 'crespo', barba: 'ninguna', ropa: 'sudadera', calzado: 'tenis' },
        FABRIC.vino, BOTTOMS.índigo) }
  }
];

/** Aplica un estilo de calle sin tocar la identidad (nombre y origen). */
export function applyStreetPreset(look, preset) {
  const { real, accesorios = [] } = preset.look;
  return { ...look, ...preset.look, real: { ...real, tonos: { ...real.tonos } }, accesorios: [...accesorios], v: 2 };
}

/** Las piezas se validan contra el catálogo antes de comparar. Un guardado reconstruye los objetos de tonos. */
export function matchesStreetPreset(look, preset, normalizedReal) {
  const { tonos, ...parts } = normalizedReal;
  const accessories = preset.look.accesorios ?? [];
  return Object.entries(parts).every(([key, value]) => look.real[key] === value)
    && ['arriba', 'abajo', 'patron', 'patronColor', 'calzado'].every(key => look.real.tonos?.[key] === tonos?.[key])
    && look.accesorios.length === accessories.length && accessories.every(id => look.accesorios.includes(id))
    && ['piel', 'peloColor', 'ojos', 'desgaste'].every(key => look[key] === preset.look[key]);
}
