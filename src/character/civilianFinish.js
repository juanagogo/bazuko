// Aspereza en seco, relieve del hilo y concentración del lavado en el frente de la pierna.
const ALGODON = [.91, .032, 0];
const LANA = [.98, .028, 0];
const PUNTO = [.96, .052, 0];
const LONA = [.91, .040, .35];
const JEAN = [.86, .052, 1];
const FORRO = [.75, .025, 0];

export const KNIT_FINISH = { lana: LANA, punto: PUNTO };
export const CIVIL_TEXTILES = {
  chaqueta: [FORRO, JEAN],
  rayas: [ALGODON, JEAN],
  camisa: [LONA, LONA],
  buzo: [PUNTO, JEAN],
  camiseta: [ALGODON, JEAN],
  overol: [ALGODON, LONA],
  blusa: [ALGODON, JEAN],
  short: [ALGODON, JEAN],
  sudadera: [PUNTO, PUNTO],
  rota: [ALGODON, LONA],
  saco: [LANA, LONA]
};

// Canto de la suela en fracción de la estatura, aspereza del empeine y color de goma.
// En los atlas que admiten tinte, dye indica la luminancia del empeine y la
// fuerza del tinte. atlas distingue la lengüeta de cada modelo en el shader.
// El cuero usa su propio tratamiento, también en el editor.
export const CIVIL_SHOE_PROFILES = {
  tenis: { height: .010, roughness: .87, rubber: '#9a9384', dye: [.044, .90], atlas: 1 },
  'tenis-rotos': { height: .010, roughness: .88, rubber: '#645c50', dye: [.094, .79], atlas: 2 },
  zapatos: { height: .013, roughness: .65, rubber: '#302a25' },
  botas: { height: .018, roughness: .78, rubber: '#383532', dye: [.024, .86], atlas: 3 }
};

export const CIVIL_SKIN = /* glsl */ `
    if (uStreetCivil > .5) {
      // El rubor más difuso va en mejillas y orejas; nariz y frente reflejan más que las mejillas.
      float cheek = streetSpot(side, eye + vec3(.026, -.024, .004), vec3(.023, .019, .034));
      float warmth = max(cheek, max(ears * .62, nose * .28)) * (.8 - uStreetWear * .22);
      diffuseColor.rgb *= mix(vec3(1.), vec3(1.08, 1.018, .988), warmth);
      streetRoughness += cheek * .028 - shine * .062;
    }
`;

export const CIVIL_FABRIC_SHADE = /* glsl */ `
      if (uStreetCivil > .5) {
        // Llega a las sombras de costuras, bolsillos y herrajes que recortaba el límite de luminancia.
        // Las luces de los pliegues se comprimen para que conserven color y no parezcan pintura blanca.
        float relief = shade - 1.;
        relief *= mix(1.08, .64, step(0., relief));
        fabricShade = clamp(1. + relief / (1. + abs(relief) * .38), .24, 1.48);
      }
`;

export const CIVIL_FABRIC = /* glsl */ `
    if (uStreetCivil > .5) {
      vec3 textile = mix(uStreetUpperCloth.xyz, uStreetLowerCloth, step(.5, vStreetZone));
      float lower = step(.5, vStreetZone);
      float bathed = max(0., vStreetRelief);
      float tucked = max(0., -vStreetRelief);
      // La luz recupera el relieve perdido en las prendas oscuras. Los bordes
      // salientes se desgastan primero y los pliegues hondos acumulan sombra.
      float edgeWear = smoothstep(.38, .94, bathed) * (.22 + .78 * uStreetWear);
      diffuseColor.rgb *= (1. - .35 * tucked) * (1. + .14 * edgeWear + .1 * (surfaceNoise - .5));
      diffuseColor.rgb += vec3(.018, .017, .015) * edgeWear;

      // Anillas de compresión junto a los codos, rodillas, cintura y empeine.
      // El pliegue avanza alrededor de cada articulación en el cuerpo de reposo.
      float foldFade = 1. - smoothstep(.005, .016, clothPixel);
      if (foldFade > 0.) {
        vec3 elbow = p - mix(uStreetRightElbow, uStreetLeftElbow, step(0., p.x));
        vec3 knee = p - mix(uStreetRightKnee, uStreetLeftKnee, step(0., p.x));
        float sleeve = dot(vec2(elbow.x * sign(p.x), elbow.y), uStreetArm.zw) + elbow.z * .24;
        float trouser = knee.y + knee.x * sign(p.x) * .27 - knee.z * .13;
        float torso = max(0., 1. - abs(p.y - .584) * 10.) * (1. - lower);
        float waist = p.y + abs(p.x) * (.17 + p.z * 1.8);
        float leg = max(knees, hem * .8) * lower;
        float bunch = max(leg, max(elbows, torso * .67));
        float phase = mix(mix(waist, trouser, lower), sleeve, step(.001, elbows));
        float arc = phase * 186. + 1.75 * surfaceNoise;
        float fold = (sin(arc) * .72 + sin(arc * 1.53 + .9) * .28) * bunch * foldFade;
        diffuseColor.rgb *= 1. + .135 * fold;
        streetHeight += fold * (.0011 + textile.y * .014);
      }
      // Una trama cruzada fina para algodón y lana, diagonal más visible en
      // el jean. El filtrado se aplica también sobre las prendas con mapa ORM.
      float yarn = 0.;
      if (clothPixel < .0023) {
        vec2 yarnUv = vec2(p.x + p.z * .71, p.y + p.z * .27);
        float warp = dot(yarnUv, vec2(.86, .51));
        float weft = dot(yarnUv, vec2(-.51, .86));
        float pitch = mix(.00284, .00348, textile.z);
        float visible = 1. - smoothstep(.19, .55, clothPixel / pitch);
        yarn = (sin(warp * 6.2831853 / pitch) * .72 + sin(weft * 7.23 / pitch) * .28) * visible;
        diffuseColor.rgb *= 1. + yarn * textile.y * 1.69;
        streetHeight += yarn * textile.y * .0021;
      }
      if (textile.z > 0.) {
        vec3 rise = vec3(0., .083, .018);
        vec3 leg = vec3(.052, .13, .063);
        float thigh = max(streetSpot(p, uStreetLeftKnee + rise, leg), streetSpot(p, uStreetRightKnee + rise, leg));
        float front = smoothstep(.01, .067, p.z);
        float washed = max(thigh, knees * .8) * front * textile.z * (.36 + .52 * uStreetWear) * (.57 + .58 * surfaceNoise);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.20 + vec3(.016, .018, .024), washed);
      }
      streetRoughness = clamp(textile.x + abrasion * .04 + dust * .07 + stains * .05 + yarn * .025, .68, .99);
    }
`;

export const CIVIL_SHOES = /* glsl */ `
    if (uStreetCivil > .5) {
      // El canto sigue la curva de la talonera y sube en la puntera. La planta sigue siendo caucho oscuro.
      float rubberEdge = uStreetShoeFinish.x + smoothstep(.071, .128, p.z) * .004;
      float aa = clamp(fwidth(p.y - rubberEdge) * .65, .0008, .006);
      float rubber = 1. - smoothstep(-aa, aa, p.y - rubberEdge);
      float tread = 1. - smoothstep(-aa, aa, p.y - rubberEdge + .006);
      float welt = (1. - smoothstep(.0008, aa + .001, abs(p.y - rubberEdge))) * (1. - underside);
      vec3 rubberColor = uStreetRubber * (.66 + surfaceNoise * .35) * (1. - uStreetWear * .38) * (1. - tread * .49);
      diffuseColor.rgb = mix(diffuseColor.rgb, rubberColor, rubber * (1. - underside) * .82);
      diffuseColor.rgb *= 1. - welt * .21;
      streetRoughness = mix(uStreetShoeFinish.y + use * .08, .91, rubber) + (surfaceNoise - .5) * .06;
      #ifdef USE_MAP
        // Los dos zapatos de cuero comparten el atlas shoes01. El pespunte
        // rodea la puntera, con tres pares de ojales en la lengüeta.
        if (uStreetTint > .5) {
          vec2 uv = vMapUv;
          float px = max(length(dFdx(uv)), length(dFdy(uv)));
          float nearShoe = 1. - smoothstep(.011, .034, px);
          if (nearShoe > 0. && uv.y > .36 && uv.x < .53) {
            float blur = clamp(px * .64, .00075, .013);
            float side = uv.y - .617;
            vec2 rim = abs(vec2(uv.x - .29, side)) - vec2(.123, .022 + (uv.x - .14) * .21);
            float edge = length(max(rim, vec2(0.))) + min(max(rim.x, rim.y), 0.) - .029;
            float vamp = nearShoe * (1. - smoothstep(.388, .422, uv.x));
            float seam = (1. - smoothstep(.003, .006 + blur, abs(edge))) * vamp;
            float stitch = (1. - smoothstep(.001, .002 + blur, abs(edge - .009))) * vamp;
            float cord = abs(fract((uv.x - .449 + .1 * side) / .029 + .5) - .5) * .029;
            float holes = length(vec2(cord, abs(side) - .044));
            float tongue = nearShoe * (1. - smoothstep(.036, .041 + blur, abs(uv.x - .449)));
            float brass = tongue * (1. - smoothstep(.002, .004 + blur, abs(holes - .0068)));
            float lace = tongue * (1. - smoothstep(.043, .049 + blur, abs(side)))
              * (1. - smoothstep(.003, .006 + blur, cord));
            diffuseColor.rgb *= 1. - .63 * seam;
            diffuseColor.rgb += vec3(.079, .057, .035) * stitch * (1. - .56 * use);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19, .116, .047), brass * .86);
            diffuseColor.rgb = mix(diffuseColor.rgb, uStreetTop * .23, lace * .94);
            float polish = (1. - smoothstep(-.024, .0, edge)) * vamp * (1. - use * .65);
            streetRoughness += .19 * lace - .21 * brass - .18 * polish;
            streetHeight = .0018 * lace + .0008 * brass - .0012 * seam + .0006 * stitch;
          }
        } else if (uStreetShoeFinish.z > .5) {
          // Lengüeta de los tres atlas. En las botas va girada. Usar el
          // mismo relieve en ambos pies, incluso mientras se doblan al andar.
          vec2 uv = vMapUv;
          float px = max(length(dFdx(uv)), length(dFdy(uv)));
          float closeUp = 1. - smoothstep(.010, .032, px);
          if (closeUp > 0. && uv.y > .42) {
            bool boot = uStreetShoeFinish.z > 2.5;
            bool worn = !boot && uStreetShoeFinish.z > 1.5;
            float blur = clamp(px * .6, .0007, .012);
            vec2 q = boot ? vec2(uv.y - .746 + .446 * uv.x, .403 - uv.x)
              : uv - (worn ? vec2(.495, .549) : vec2(.5, .573));
            float pitch = boot ? .044 : (worn ? .0345 : .048);
            float last = pitch * (worn || boot ? 5. : 4.);
            float width = boot ? .044 : (worn ? .063 - q.y * .149 : .093 - q.y * .067);
            float leg = abs(q.x) - width;
            float end = abs(q.y - .5 * last) - .5 * last;
            float tongue = closeUp * (1. - smoothstep(.002, .009 + blur, max(leg, end)));
            if (max(leg, end) < .032) {
              float row = q.y / pitch;
              float hole = length(vec2(leg, pitch * (fract(row + .5) - .5)));
              float metal = closeUp * (1. - smoothstep(.0008, .0025 + blur, abs(hole - (boot ? .0068 : .0085))))
                * (1. - smoothstep(.01, .014, end));
              vec2 line = pitch * abs(fract(row + vec2(-.5, .5) * q.x / width) - .5);
              float crossLace = min(min(line.x, line.y), abs(q.y - last));
              float lace = tongue * (1. - smoothstep(.0025, .006 + blur, crossLace));
              float shade = tongue * (1. - smoothstep(.006, .011 + blur, crossLace));
              vec3 cord = boot ? vec3(.026, .019, .014)
                : mix(uStreetTop * .35, uStreetRubber, worn ? .27 : .51);
              float over = 1. - smoothstep(.002, .006 + blur, line.x);
              cord *= .93 + .17 * over - .25 * smoothstep(.001, .005 + blur, crossLace);
              diffuseColor.rgb *= 1. - tongue * .25 - shade * .48;
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.21, .166, .113), metal * (boot ? .71 : .35));
              diffuseColor.rgb = mix(diffuseColor.rgb, cord * (.78 + .44 * surfaceNoise), .92 * lace);
              streetHeight = lace * (.0014 + .0005 * over) + metal * .0006;
              streetRoughness = mix(streetRoughness, .53, metal);
            }
            if (boot) {
              // Se compensa la expansión del UV en los flancos de la puntera.
              float side = uv.y - .69;
              float cap = uv.x - .151 + 3.1 * side * side;
              float seam = closeUp * (1. - smoothstep(.001, .004 + blur, abs(cap)));
              float stitch = closeUp * (1. - smoothstep(.0008, .002 + blur, abs(cap - .006)));
              diffuseColor.rgb *= 1. - seam * .65 - .19 * (1. - smoothstep(-blur, blur, cap));
              diffuseColor.rgb += vec3(.08, .051, .029) * stitch * (1. - .54 * use);
              streetHeight += .0006 * stitch - .001 * seam;
            }
          }
        }
      #endif
    }
`;
