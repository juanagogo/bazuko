import { CIVIL_SKIN } from './civilianFinish.js';

// La luz cálida penetra algo más bajo la piel que la fría. Se usa la misma
// luz directa de Three, ya atenuada por sombras, fachadas y alcance de faroles.
export const SKIN_LIGHT = /* glsl */ `
  #if defined(USE_NORMALMAP) && defined(RE_Direct)
    void streetSkinLight(const in IncidentLight light, const in vec3 position,
      const in vec3 n, const in vec3 viewDir, const in vec3 coat,
      const in PhysicalMaterial skin, inout ReflectedLight result) {
      RE_Direct(light, position, n, viewDir, coat, skin, result);
      float terminator = max(0., 1. - abs(dot(n, light.direction)) * 2.55);
      vec3 wrap = vec3(.095, .045, .027) * (terminator * terminator);
      result.directDiffuse += light.color * skin.diffuseContribution * (RECIPROCAL_PI * wrap);
    }
    #undef RE_Direct
    #define RE_Direct streetSkinLight
  #endif
`;

export const SKIN_FINISH = /* glsl */ `
    vec3 eye = uStreetEyes.xyz;
    vec3 side = vec3(abs(p.x - eye.x), p.yz);
    float pixel = max(length(dFdx(p)), length(dFdy(p)));
    float face = smoothstep(eye.y - .088, eye.y - .066, p.y);
    float skinU = streetCheekU(p - eye);
    float cavity = max(-vStreetRelief, 0.);
    float crest = max(vStreetRelief, 0.);
    // Hay menos luz en los pliegues de párpados, labios, orejas y nudillos.
    diffuseColor.rgb *= (1. + .074 * crest) * (1. - cavity * vec3(.21, .26, .28));
    float mottle = .5;
    if (pixel < .004) {
      vec2 q = vec2(skinU, p.y - p.z * .33);
      float freckles = streetNoise(q * 246. + uStreetSeed);
      float grain = streetNoise(q * 604. - uStreetSeed);
      mottle = mix(freckles * .61 + grain * .39, .5, smoothstep(.0007, .004, pixel));
    }
    float blotch = streetNoise(vec2(skinU, p.y) * 95. + uStreetSeed);
    diffuseColor.rgb *= mix(vec3(.91, .87, .86), vec3(1.09, 1.13, 1.14), mottle);
    diffuseColor.rgb *= mix(vec3(1.036, .948, .94), vec3(.974, 1.042, 1.045), blotch);
    streetRoughness = .72 + (surfaceNoise - .5) * .07 + (mottle - .5) * .17 + cavity * .08;

    if (face > 0.) {
      vec3 local = side - eye;
      float faceFront = smoothstep(-.021, .002, local.z);
      float age = uStreetFaceProfile.w;
      diffuseColor.rgb *= mix(vec3(1.), uStreetFaceTint, face);
      // El sol de altura cae en nariz, frente y pómulos. Las pieles más oscuras
      // conservan su contraste en la sombra y se tuestan menos con el desgaste.
      float skinLum = dot(diffuse, vec3(.2126, .7152, .0722));
      float weathered = uStreetWear * mix(.35, 1., smoothstep(.15, .5, skinLum));
      float nose = streetSpot(local, vec3(0., -.019, .018), vec3(.013, .021, .019));
      float cheekbone = streetSpot(local, vec3(.027, -.017, .001), vec3(.021, .016, .023));
      float forehead = streetSpot(local, vec3(0., .028, .008), vec3(.043, .029, .035));
      float sun = max(nose, max(cheekbone, forehead * .8));
      diffuseColor.rgb *= mix(vec3(1.), vec3(.94, .77, .67), sun * (.22 + .4 * weathered) * (.72 + surfaceNoise * .56));
      diffuseColor.rgb *= mix(vec3(1.), vec3(.93, .88, .83), face * weathered * .7);
      // Variación rojiza en la aleta nasal y en el borde fino de la oreja.
      float ears = streetSpot(local, vec3(.05, -.011, -.053), vec3(.013, .023, .021));
      diffuseColor.rgb *= mix(vec3(1.), vec3(1.14, .91, .86), max(ears, nose * .44));
      float flush = max(nose, cheekbone) * (.48 + .38 * weathered);
      diffuseColor.rgb *= mix(vec3(1.), vec3(1.08, .971, .971), flush);

      // El labio de arriba queda más mate que el inferior. El atlas conserva
      // el surco de la boca y el arco del labio superior.
      float mouth = uStreetFaceProfile.x;
      float lips = streetSpot(local, vec3(0., mouth, uStreetFaceProfile.y), vec3(.017, .0075, .016));
      float lowerLip = lips * (1. - smoothstep(mouth - .002, mouth + .001, local.y));
      float lipLum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
      diffuseColor.rgb = mix(diffuseColor.rgb, lipLum * vec3(1.40, .89, .84), lips * .38);
      diffuseColor.rgb *= 1. + lowerLip * .12;

      // Ojeras y base del arco superciliar. El modelo lejano carece de cejas.
      float dx = local.x - uStreetEyes.w;
      float underEyes = streetSpot(local, vec3(uStreetEyes.w, -.0095, .005), vec3(.014, .0068, .013));
      diffuseColor.rgb *= mix(vec3(1.), vec3(.68, .74, .83), underEyes * (.19 + .22 * age + .14 * uStreetWear));
      float arch = uStreetFaceProfile.z + .0011 - 11. * (dx - .002) * (dx - .002);
      float brow = streetSpot(local, vec3(uStreetEyes.w + .002, arch, .006), vec3(.016, .0034, .024));
      diffuseColor.rgb = mix(diffuseColor.rgb, uStreetBrows.rgb, brow * uStreetBrows.a);

      // El nacimiento de la barba sigue los maxilares hasta las patillas.
      // Al alejar la cámara, el vello se funde en un tono continuo.
      if (uStreetStubble > 0.) {
        float fur = uStreetBeardTone.a;
        float jawY = mouth - .011 + smoothstep(.008, .046, local.x) * .039;
        float jaw = (1. - smoothstep(jawY - .006, jawY + .006, local.y + (mottle - .5) * .006))
          * smoothstep(-.078, -.062, local.y) * smoothstep(-.049, -.021, local.z);
        float upperLip = streetSpot(local, vec3(.006, mouth + .010 - local.x * .21, .014), vec3(.013, .0056, .014));
        float stubble = clamp(max(jaw, upperLip * faceFront) - lips * 1.4, 0., 1.);
        float bristles = .5;
        if (pixel < .00087 && stubble > 0.) {
          vec2 q = vec2(skinU * 1.19 + local.y * p.x * 5., local.y * .57);
          bristles = mix(streetNoise(q * 2640. + uStreetSeed), .5, smoothstep(.00014, .00087, pixel));
        }
        float density = stubble * clamp(.91 + (bristles - .5) * 1.04 + (surfaceNoise - .5) * .21, .28, 1.19);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.52, .53, .59), density * uStreetStubble * .81);
        diffuseColor.rgb = mix(diffuseColor.rgb, uStreetBeardTone.rgb * (.58 + bristles * .92), fur * density * (.50 + .24 * jaw));
        streetRoughness += density * .09;
      }
      float shine = max(nose, forehead * .81) * (1. - uStreetWear * .23);
      streetRoughness += age * .056 - shine * .16 - lowerLip * .19;
      ${CIVIL_SKIN}
      // La suciedad reciente cede al lavarse. No borra las pecas, la barba ni el bronceado.
      float smudge = max(cheekbone, forehead * .66) * uStreetHygiene * smoothstep(.34, .78, surfaceNoise);
      diffuseColor.rgb *= mix(vec3(1.), vec3(.58, .57, .54), smudge);
      streetRoughness += smudge * .1;
    }
    float hands = streetPair(p, uStreetLeftHand, uStreetRightHand, .085);
    float neck = (1. - smoothstep(eye.y - .07, eye.y - .05, p.y)) * smoothstep(eye.y - .155, eye.y - .1, p.y) * (1. - smoothstep(.065, .09, abs(p.x)));
    float soil = mix(.59 * uStreetWear, 1., uStreetHygiene);
    float dirt = max(hands, neck * .85) * soil * (.3 + .7 * surfaceNoise);
    diffuseColor.rgb *= mix(vec3(1.), vec3(.5, .44, .37), dirt);
    float feet = 1. - smoothstep(.018, .085, p.y);
    diffuseColor.rgb *= mix(vec3(1.), vec3(.42, .37, .31), feet * (.55 + .4 * soil) * (.55 + .6 * surfaceNoise));
    // Agua con brillo desigual, sin volver el rostro una superficie de plástico.
    streetRoughness = clamp(streetRoughness + hands * .05 + dirt * .08, .44, .94);
    diffuseColor.rgb *= 1. - uStreetWet * .048;
    streetRoughness = max(.34, streetRoughness * (1. - uStreetWet * (.19 + surfaceNoise * .22)));
`;
