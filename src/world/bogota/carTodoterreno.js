// Camioneta cerrada de patrulla. Las cotas de la carrocería están en metros, con la trompa hacia +X.
import { RECT } from './carAtlas.js';
import { addGrid, COLOR, PATCH_FLAG, patchOutline } from './carParts.js';

function frontal(k) {
  const toma = (outline, rect, off) => patchOutline(k.b.trim, k.body, 'nose', {
    outline, rect, color: [1, 1, 1], metal: .20, off, rows: 2,
  });
  // La rejilla superior se estrecha hacia abajo. Dos aletas cromadas nacen bajo las ópticas
  // y bajan por sus flancos hasta el canto del parachoques.
  k.optic('todoterrenoPatrullaGrille', { rows: 2, off: .015 });
  // Canto doblado frente a las lamas. La cara angosta, la cara que refleja la calle y su junta
  // oscura miran en direcciones distintas y siguen leyéndose contra el esmalte blanco.
  const diagonales = [[.319, .853], [.347, .936], [.396, 1.041], [.455, 1.116], [.511, 1.151]];
  addGrid(k.b.trim, diagonales.length - 1, 2, (i, j) => {
    const [a, y] = diagonales[i];
    return k.body.around('nose', a + [-.013, 0, .009][j], y, [.017, .032, .018][j]);
  }, { color: (u, v) => v < .4 ? COLOR.dark : v < .9 ? COLOR.chrome : COLOR.silver, metal: PATCH_FLAG + .63, out: [1, 0, .3] });
  k.chrome('nose', [[0, 1.151], [.47, 1.154], [.80, 1.177], [.99, 1.196]], .014, .021);
  k.optic('todoterrenoPatrullaHead', { rows: 2, off: .017 });
  // Las exploradoras ocupan dos nichos verticales aislados; abajo corre otra óptica estrecha.
  k.optic('todoterrenoPatrullaFog', { rows: 2, off: .015 });
  k.panel('nose', [[.631, .552], [.652, .573], [.917, .582], [.916, .556], [.889, .540], [.653, .534]], { color: COLOR.trim, off: .014 });
  k.chrome('nose', [[.637, .572], [.803, .575], [.918, .584]], .012, .022);
  // Rejilla inferior, labios pintados a sus lados y protector que vuelve hacia las ruedas.
  toma([[0, .466], [0, .728], [.290, .728], [.378, .696], [.523, .526], [.546, .473]], RECT.grilleLamas, .010);
  k.panel('nose', [[0, .402], [0, .474], [.525, .478], [.636, .504], [.865, .518], [.907, .543],
    [.880, .469], [.675, .453], [.485, .424]], { color: COLOR.plastic, off: .008 });
  k.chrome('nose', [[0, .736], [.269, .736], [.346, .713], [.510, .527], [.577, .504], [.864, .520]], .023, .017);
  k.plateFront(.645, .156, .324, .033);
}

function porton(k) {
  // El filo de los pilotos sigue por el costado, separado por la junta del portón.
  k.optic('todoterrenoPatrullaTail', { rows: 2, off: .015 });
  k.panel('tail', [[0, 1.118], [0, 1.160], [.316, 1.163], [.391, 1.172], [.380, 1.148], [.290, 1.124]],
    { color: COLOR.chrome, metal: .78, off: .013 });
  k.seam('tail', [[.681, 1.327], [.690, 1.249], [.685, 1.129], [.653, 1.047], [.628, .805], [.587, .748], [.515, .725], [0, .725]], .007);
  k.platePocket('tail', .844, .154, .407);
  k.plateRear(.844, .154, .324, .019);
  k.panel('tail', [[0, .456], [0, .563], [.560, .567], [.726, .592], [.950, .640],
    [.944, .558], [.819, .508], [.598, .466]], { color: COLOR.plastic, off: .008 });
  k.panel('tail', [[0, .450], [0, .489], [.442, .489], [.535, .507], [.507, .469]], { color: COLOR.silver, metal: .48, off: .014 });
  k.reflex(.687, .891, .610, .639);
  k.rearWiper();
  k.spoiler(-1.971, -2.181, .681, 1.783, .032);
}

function estribos(k) {
  // El estribo sale de debajo de las puertas; las tapas de las puntas se recogen hacia los arcos.
  const estaciones = [[-.996, .029], [-.935, .087], [-.780, .103], [.790, .103], [.930, .083], [.992, .030]];
  const seccion = [[0, .367], [.77, .367], [1, .385], [.94, .413], [.67, .426], [.12, .426], [0, .414]];
  addGrid(k.b.trim, estaciones.length - 1, seccion.length - 1, (i, j) => {
    const [x, ancho] = estaciones[i], [canto, y] = seccion[j];
    return [x, y, .864 + ancho * canto];
  }, { color: (u, v) => v > .68 ? COLOR.plasticLight : COLOR.plastic, out: [0, 1, .4], metal: .15 });
  for (const z of [.901, .928]) {
    addGrid(k.b.trim, 3, 1, (i, j) => [[-.899, -.81, .81, .899][i], .427, z + .006 * j],
      { color: COLOR.trim, out: [0, 1, 0] });
  }
}

export const TODOTERRENO_PATRULLA = {
  id: 'todoterrenoPatrulla', L: 4.795, W: 1.855, H: 1.835, wb: 2.745, front: .990, r: .388, archGap: .073,
  // Las dos unidades llevan el mismo blanco. El tiempo de servicio se nota en la laca, las gomas y el acrílico.
  patrolFinishes: [
    { age: .20, mounts: COLOR.plastic, lens: [.56, .62, .67], doorSeal: .027 },
    { age: .14, mounts: COLOR.rubber, lens: [.63, .70, .75], doorSeal: .036 },
  ],
  // El parabrisas nace sobre la rueda delantera y el techo conserva la altura hasta el tercer cristal.
  top: [[-2.3975, 1.200], [-2.310, 1.329], [-2.193, 1.492], [-2.030, 1.724], [-1.918, 1.779], [-1.60, 1.805],
    [-.70, 1.817], [-.08, 1.814], [.248, 1.785], [.377, 1.738], [.710, 1.532], [1.115, 1.301], [1.42, 1.292],
    [1.85, 1.266], [2.10, 1.229], [2.295, 1.202], [2.3975, 1.165]],
  edge: [[-2.3975, 1.179], [-2.310, 1.299], [-2.193, 1.451], [-2.030, 1.662], [-1.90, 1.715], [-1.53, 1.744],
    [-.63, 1.755], [-.04, 1.750], [.247, 1.716], [.377, 1.669], [.748, 1.456], [1.115, 1.253], [1.56, 1.246],
    [1.91, 1.232], [2.238, 1.198], [2.3975, 1.151]],
  // El borde inferior sube detrás de la puerta trasera y vuelve a correr horizontal debajo del cristal de custodia.
  belt: [[-2.3975, 1.158], [-2.17, 1.335], [-2.03, 1.392], [-1.63, 1.405], [-1.47, 1.411], [-1.37, 1.405],
    [-1.295, 1.375], [-1.145, 1.282], [-1.00, 1.266], [-.26, 1.242], [.58, 1.222], [.95, 1.224],
    [1.115, 1.232], [1.70, 1.197], [2.3975, 1.127]],
  shoulder: [[-2.3975, .955], [-2.08, 1.131], [-1.66, 1.168], [-1.36, 1.169], [-.79, 1.114],
    [.01, 1.093], [.70, 1.071], [1.14, 1.107], [1.48, 1.139], [1.81, 1.131], [2.3975, 1.013]],
  bottom: [[-2.3975, .445], [-2.03, .426], [-1.58, .393], [-1.0, .402], [.91, .402], [1.55, .392], [1.91, .420], [2.3975, .407]],
  lowLine: [[-2.3975, .66], [-1.98, .723], [-1.66, .866], [-1.36, .895], [-.93, .566], [-.61, .542], [.59, .518],
    [.95, .565], [1.18, .862], [1.43, .907], [1.82, .82], [2.17, .824], [2.3975, .841]],
  plan: [[-2.3975, .930], [-2.00, .970], [-1.3375, .994], [-.79, .973], [.68, .970], [1.4075, .989], [1.82, .981], [2.3975, .925]],
  edgeZ: [[-2.3975, .72], [-2.31, .764], [-1.99, .692], [-1.58, .677], [-.4, .667], [.25, .671],
    [.75, .747], [1.115, .796], [1.72, .807], [2.17, .774], [2.3975, .685]],
  bow: [[-2.3975, 0], [-2.31, -.030], [-2.03, -.028], [-1.65, 0], [.21, .028], [1.11, .057], [1.63, .013], [2.3975, 0]],
  // Los pies de B y C siguen sus puertas; arriba C avanza sobre la segunda fila y define el quiebre.
  windows: [[-2.0545, -1.3375], [-1.235, -.32], [-.205, .9465]], frameMargin: 0, beltTrim: 'chrome',
  pillarSweep: [[-2.31, 0], [-2.09, .107], [-1.325, .239], [-1.235, .235], [-.53, -.012], [-.32, -.059], [-.205, -.06], [.22, 0]],
  windshield: [.328, 1.115], backlight: [-2.3083, -1.9996], backlightFrit: .0549, windshieldFrit: .028,
  noseLen: .566, noseN: 3.65, tailLen: .343, tailN: 3.80,
  noseRake: [.168, .741, .93], tailRake: [.098, .693, .78], noseSteps: [[.84, .012]], tailSteps: [[.728, .014]],
  flare: .030, rearFlare: .036, flareShoulder: .43, crease: .006, lowDepth: .011, rocker: .076, tuck: .963, sillCut: .077,
  hoodPress: { root: .81, tip: .58, depth: .023 }, mirror: { x: .888, y: 1.292, cap: [.82, .84, .80] }, wiper: 2,
  wheel: { rim: 'rimAleacion', width: .265, depth: .035, spokes: 6, rimRatio: .615 },
  gaps: { doors: [[-.25, .94], [-1.265, -.25]], hood: 2.262, hatch: [-2.310, -2.018], fuel: [-1.810, 1.065] },
  interior: { dash: .855, seat: .135, rear: -.816, floor: .515, belt: 1.234, hw: .835, height: .603, wheelZ: .435 },
  driver: { x: .16, z: -.435, h: 1.630 },
  parts(k) {
    frontal(k);
    porton(k);
    estribos(k);
    k.skirt(-.93, .95, .073, COLOR.plastic);
    k.archTrim(.023, COLOR.plastic, .008);
    k.handle(-.13, 1.18, 'chrome'); k.handle(-1.12, 1.205, 'chrome');
    k.roofRails(-1.85, .22, .584, .041);
    k.exhaust(-2.22, .387, -.504);
  },
};
