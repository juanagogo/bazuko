// Tintes de calle en el orden de PALETTES.pelo. Conservan el color sorteado
// con matices de raíz y menos saturación bajo el sol que la muestra del editor.
const HAIR = [
  ['#181719', '#241e19', '#1d1714'], ['#362720', '#422d23', '#382b28'],
  ['#644731', '#725037', '#5d4032'], ['#804f35', '#936142', '#764431'],
  ['#a78965', '#ad8e68', '#9f7d56'], ['#888785', '#8b817b', '#888c92'],
  ['#b1aca9', '#b1a99d', '#b3b4b5'], ['#753342', '#692535', '#6b2c44'],
  ['#394e6b', '#364568', '#3f5266']
];
// También en las botas de cuero gastadas, mantener el color lo bastante
// apartado de las seis pieles para que se lea el calzado a distancia.
const WOOL = ['#3f4651', '#69645f', '#8b4759', '#45566e', '#5a6761', '#ada390', '#4a3944'];
const CAP = ['#d8cdc1', '#bcbfcd', '#93857b', '#b2baab'];
const UPPERS = {
  tenis: ['#41587e', '#773544', '#595d62', '#2a3340', '#45655f', '#938f81'],
  'tenis-rotos': ['#544c4b', '#4a535e', '#474a45', '#555052', '#3d4147'],
  botas: ['#493226', '#332d29', '#72451c', '#383739', '#6a3a26']
};
const SOLES = {
  tenis: ['#b6b1a6', '#82807b', '#a29b8f', '#63676d'],
  'tenis-rotos': ['#6a655f', '#565356', '#777268'],
  botas: ['#39352f', '#262526', '#413e3b']
};

/** Datos de acabado compartidos entre las dos distancias del mismo vecino. */
export function neighborFinish(id, real, hair, detail) {
  const { cabeza, calzado, edad, ropa } = real;
  const pick = (list, value) => list[value % list.length];
  const finish = { pelo: pick(HAIR[hair], detail >>> 8) };
  if (cabeza !== 'sin-sombrero') finish.gorro = pick(cabeza === 'boina' ? CAP : WOOL, detail >>> 4);
  if (UPPERS[calzado]) {
    finish.empeine = pick(UPPERS[calzado], detail >>> 10);
    finish.suela = pick(SOLES[calzado], detail);
  }
  const formal = id === 'oficinista' || edad === 'mayor';
  finish.escala = pick(formal ? [.48, .59, .72] : [.61, .78, .94, 1.06], detail >>> 5);
  if (ropa === 'saco' || ropa === 'buzo') finish.tejido = formal || detail % 3 === 0 ? 'lana' : 'punto';
  return finish;
}
