// src/world/bogota/CityBackdrop.js
// Lo que se ve más allá del perímetro: ciudad instanciada, cerros y barrio en la ladera. No tiene
// colisiones ni sombras y cuesta unas pocas llamadas de dibujo, se mire hacia donde se mire.
// Las texturas se resuelven en el sombreador: ventanas, pisos y luz de noche salen de la escala de
// cada bloque. La niebla propia deja una silueta en vez de borrar lo que está lejos.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sinGastarAzar } from './concretoViaducto.js';
import { patchBackdropMist } from './BackdropMist.js';
import { FIGURE_ANGLE, PEAK_ANGLE, backdropCanopy, buildBackdropTerrain } from './BackdropTerrain.js';
import { makeHillsideStreets, planHillsideSettlement } from './HillsideSettlement.js';
import { BACKDROP_FRONTAGE_GLSL, dressBackdropFrontages, frontageOf, skylineLot } from './BackdropFacades.js';
import { PORTAL_GLSL, fachadaPortal, lotesDelPortal } from './BarrioPortal.js';
import { BACKDROP_STREET_GLSL, backdropStreetPlan, backdropTrees } from './BackdropStreets.js';
import { SUN_FIELD_SIDEWAYS, chainSunField, sunFieldUniforms } from './SunFieldShader.js';

const hash = (a, b, salt = 0) => {
  let h = Math.imul(Math.round(a) + 104729, 73856093) ^ Math.imul(Math.round(b) + 7919, 19349663) ^ Math.imul(salt + 1, 83492791);
  h = Math.imul(h ^ (h >>> 13), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// La cámara corta en 180-300 m. Se comprime lo que queda después de la niebla real, sin igualar
// las distancias: dos bloques lejanos se siguen tapando en el orden correcto. Lo que queda detrás
// de la cámara no se toca, para que el recorte del plano cercano siga cayendo donde debe.
const DEPTH_COMPRESS = /* glsl */`
  { float zn = gl_Position.z / gl_Position.w;
    float zc = zn > 0.9998 && gl_Position.w > 0. ? 0.9998 + (zn - 0.9998) * 0.14 : zn;
    gl_Position.z = zc * gl_Position.w; }
`;

// Del cielo sale cuánta luz hay: la misma niebla sigue la hora y el clima, sin código por cuadro.
const SKY_LIGHT = /* glsl */`
  float skyLum = dot(fogColor, vec3(.3, .6, .1));
  float light = clamp(skyLum * 1.42, .085, 1.);
  float night = 1. - smoothstep(.15, .40, skyLum);
  float hazeBoost = clamp(135. / fogFar, .8, 3.);
`;

function patchShared(shader) {
  patchBackdropMist(shader);
  shader.vertexShader = shader.vertexShader
    .replace('#include <project_vertex>', `#include <project_vertex>\n${DEPTH_COMPRESS}`);
}

/** @param {{ cx:number, cz:number, hx:number, hzNorth:number, hzSouth:number }} foot  Elipse del pie de los cerros. */
function createBlockMaterial(foot) {
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  material.name = 'Ciudad de fondo';
  const glsl = value => value.toFixed(2);
  material.onBeforeCompile = shader => {
    patchShared(shader);
    shader.uniforms.uSunFieldSun = sunFieldUniforms.uSunFieldSun;
    shader.uniforms.uSunLitFloor = sunFieldUniforms.uSunLitFloor;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec2 uSunFieldSun;
        varying vec2 vBlockSun;
        attribute vec2 instanceSettlement;
        attribute vec4 instanceFrontage;
        varying vec2 vSettlement;
        varying vec4 vBlockFrontage;
        varying vec3 vBlockMeters; varying vec3 vBlockNormal; varying float vBlockSeed; varying float vBlockHeight; varying float vBlockHill;
        varying vec2 vBlockSize;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vBlockFrontage = instanceFrontage;
          vec3 face = normal;
          if (instanceFrontage.x == -10. && instanceFrontage.y < .5) {
            // En viseras y balcones se ve la cara inferior. Giramos la caja para
            // dejar abierta la cara pegada al muro sin añadir índices a la ciudad.
            transformed.yz = vec2(position.z + .5, .5 - position.y);
            face.yz = vec2(normal.z, -normal.y);
          } else if (instanceFrontage.x == -12.) {
            float slope = instanceFrontage.y;
            transformed.x *= 1. - .586 * abs(slope) * (.5 + slope * position.z);
            face.z += abs(normal.x) * slope * .293 * sc.x / sc.z;
          }
          if (instanceFrontage.x > 3.5 && abs(instanceFrontage.z) > .5) {
            transformed.y *= .09 + .91 * (.5 + sign(instanceFrontage.z) * position.z);
            if (normal.y > .5) face.z = -.91 * sign(instanceFrontage.z) * sc.y / sc.z;
          }
          // La dirección se comparte con las calles. Cada manzana rota en su propio eje y
          // la inclinación de las tejas importa incluso desde una azotea distante.
          vec3 worldFace = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (face / sc));
          vec2 sun = uSunFieldSun / ${SUN_FIELD_SIDEWAYS.toFixed(2)};
          float altitude = sqrt(max(0., 1. - dot(sun, sun)));
          vBlockSun = vec2(dot(worldFace, vec3(sun.x, altitude, sun.y)), altitude);
          vec3 localMeters = instanceFrontage.x < -9.5 ? transformed : position;
          vBlockMeters = (localMeters + vec3(.5, 0., .5)) * sc;
          if (instanceFrontage.x > 4.5) {
            // La tapa y dos costados forman un octógono opaco orientado a la cámara.
            // Las demás caras quedan de espaldas, sin recorte alfa ni otra pasada.
            vec2 eye = cameraPosition.xz - instanceMatrix[3].xz;
            vec2 right = vec2(eye.y, -eye.x) / max(length(eye), .001);
            float across = position.x * mix(instanceFrontage.y, 1., position.y);
            float height = .5 - position.z * (1. - .47 * position.y);
            height = clamp(height + across * (instanceFrontage.w - .5) * .29, 0., 1.);
            transformed = vec3(right.x * across, height, right.y * across);
            vBlockMeters.xy = vec2(across, height - .5);
            vBlockSun.x = .31 + .35 * altitude;
          }
          vBlockSize = sc.xz;
          vSettlement = instanceSettlement;
          vBlockNormal = instanceFrontage.x < -9.5 ? face : normal;
          vBlockHeight = sc.y;
          vBlockSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
          // Lo que está del pie de los cerros hacia afuera es ladera: casitas y santuarios.
          vec2 fromCenter = instanceMatrix[3].xz - vec2(${glsl(foot.cx)}, ${glsl(foot.cz)});
          vBlockHill = step(1., length(fromCenter / vec2(${glsl(foot.hx)}, fromCenter.y > 0. ? ${glsl(foot.hzSouth)} : ${glsl(foot.hzNorth)}))); }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uSunLitFloor;
        varying vec2 vBlockSun;
        varying vec2 vSettlement;
        varying vec4 vBlockFrontage;
        varying vec3 vBlockMeters; varying vec3 vBlockNormal; varying float vBlockSeed; varying float vBlockHeight; varying float vBlockHill;
        varying vec2 vBlockSize;
        float blockHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float blockNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(blockHash(i), blockHash(i + vec2(1., 0.)), f.x), mix(blockHash(i + vec2(0., 1.)), blockHash(i + vec2(1., 1.)), f.x), f.y);
        }
        ${BACKDROP_FRONTAGE_GLSL}
        ${PORTAL_GLSL}`)
      .replace('#include <fog_fragment>', /* glsl */`
      #ifdef USE_FOG
        ${SKY_LIGHT}
        vec3 n = vBlockNormal;
        vec3 wall = vColor.rgb;
        vec3 col, glow = vec3(0.);
        // Colores casi blancos: iglesia del cerro, siempre iluminada de noche.
        float chapel = step(.92, min(wall.r, min(wall.g, wall.b)));
        float shed = step(1.5, vSettlement.y);
        float house = step(.5, vSettlement.y) * (1. - shed);
        if (vBlockFrontage.x < -5.5 && (n.y < .5 || vBlockFrontage.x < -9.5)) {
          col = portalFront(wall, n, night, glow);
        } else if (vBlockFrontage.x > 4.5) {
          vec2 u = vBlockMeters.xy;
          vec2 p = u * vec2(6.8, 8.9) + vBlockSeed * 63.;
          float grain = mix(blockNoise(p * 2.6), .5, smoothstep(.15, .47, length(fwidth(p))));
          float leaves = smoothstep(.23, .78, blockNoise(p) * .58 + grain * .42);
          float lightEdge = 1. - smoothstep(.21, .54, length(u - vec2(.07, .125)));
          col = wall * (.63 + .5 * leaves + .48 * u.y + .27 * lightEdge);
          n = vec3(0., .47, 0.);
        } else if (vBlockFrontage.x == 0. && vBlockFrontage.w > .5) {
          // Los hitos llevan sus propias molduras. Escalonamos la luz de la piedra y la cal
          // desde la plaza hasta los campanarios sin pintar ventanas sobre las esculturas.
          float wash = smoothstep(0., max(vBlockHeight, .1), vBlockMeters.y);
          col = wall * (.72 + .23 * wash + .07 * n.y);
          glow = vec3(1., .868, .652) * wall * chapel * night * (.57 + .46 * wash);
          if (vBlockFrontage.z > .5 && n.y < .5) {
            float panel = fract((abs(n.x) > .5 ? vBlockMeters.z : vBlockMeters.x) * .53);
            float pane = smoothstep(.03, .19, min(panel, 1. - panel));
            col *= .7 + .32 * pane;
            glow += vec3(.67, .41, .17) * pane * night;
          }
        } else if (vBlockFrontage.x > .5) {
          col = frontageColor(wall, n, night, glow);
        } else if (n.y > .5) {
          // Azotea: pretil con su sombra por dentro, losa manchada de agua y algún parche de manto oscuro.
          vec2 r = vBlockMeters.xz, rd = fwidth(r);
          float roofLod = clamp(max(rd.x, rd.y) * 1.2, 0., 1.);
          float edge = min(min(r.x, vBlockSize.x - r.x), min(r.y, vBlockSize.y - r.y));
          float parapet = 1. - smoothstep(.28, .28 + max(rd.x, rd.y), edge);
          float lee = smoothstep(.28, .4, edge) * (1. - smoothstep(.4, 1.3, edge));
          float damp = blockNoise(r / 4.3 + vBlockSeed * 37.) * .6 + blockNoise(r / 1.7 + vBlockSeed * 11.) * .4;
          vec2 panels = r / vec2(1.25, 2.71);
          float tar = step(.886, blockHash(floor(panels) + vBlockSeed * 53.)) * step(6., vBlockHeight);
          float joint = 1. - smoothstep(.019, .046 + rd.x, min(fract(panels.x), fract(panels.y)));
          vec3 slab = (wall * .62 + vec3(.03)) * (.88 + .2 * damp);
          slab = mix(slab, vec3(.15, .145, .14), tar * .38) * (1. - .116 * joint);
          slab *= 1. - .2 * lee;
          slab = mix(slab, wall * .72 + vec3(.04), parapet);
          col = mix(slab, wall * .62 + vec3(.03), max(roofLod, chapel));
          vec3 concrete = mix(vec3(.26, .25, .23), vec3(.43, .407, .365), vBlockSeed) * (.94 + .13 * mix(damp, .5, roofLod));
          col = mix(col, mix(concrete * (1. - .22 * lee), wall * .83, parapet), house);
          col = mix(col, wall * (.88 + .16 * mix(damp, .5, roofLod)), shed);
          glow = wall * chapel * .8 * night;
        } else if (shed > .5) {
          col = wall * (.71 + .16 * abs(n.z));
        } else if (house > .5) {
          // Las casas de ladera ocupan pocos píxeles. Se conserva el
          // paramento de ladrillo, la medianera y una luz por vano hasta su promedio.
          vec2 m = abs(n.x) > .5 ? vBlockMeters.zy : vBlockMeters.xy;
          float grade = m.y - vSettlement.x;
          vec2 cell = vec2(m.x / (2.24 + .63 * vBlockSeed), grade / 2.72);
          vec2 id = floor(cell), f = fract(cell), dd = max(fwidth(cell) * .56, vec2(.003));
          float lod = smoothstep(.083, .445, max(dd.x, dd.y));
          float roll = blockHash(id + vBlockSeed * 95.);
          float door = float(n.z > .5 && id.x == 0. && id.y == 0.);
          float side = abs(n.x) * step(.22, vBlockSeed);
          float win = facadeBand(f.x, .249, .751, dd.x) * facadeBand(f.y, .31 * (1. - door), .771, dd.y);
          float cover = mix(win, .214, lod) * (1. - side * .88);
          float coping = 1. - smoothstep(.16, .2 + fwidth(m.y), vBlockHeight - m.y);
          float slab = 1. - smoothstep(.025, .063 + dd.y, f.y);
          vec3 brick = wall * (1. - side * .165 - .18 * slab * (1. - lod));
          col = mix(brick, vec3(.147, .176, .18) * (.73 + .53 * roll), cover);
          col = mix(col, vec3(.56, .535, .45), coping * (1. - lod));
          float footing = 1. - smoothstep(-.11, .24, grade);
          col = mix(col, vec3(.234, .197, .18), footing) * (.69 + .31 * smoothstep(-.6, 4., grade));
          float room = step(.604, roll) * (.45 + .55 * fract(roll * 7.31)) * (1. - door);
          float lamps = mix(room, step(.45, vBlockSeed) * .61, lod);
          glow = vec3(1., .552, .251) * lamps * night * cover * (1. - footing);
        } else {
          col = cityWallColor(wall, n, night, glow);
        }
        // Vista desde lo alto: las ventanas prendidas se acaban antes de la línea del horizonte.
        float highView = smoothstep(18., 45., cameraPosition.y);
        glow *= 1. - highView * smoothstep(-.05, -.015, normalize(vSkyFogRay).y) * (1. - chapel);
        float sunStrength = (1. - night) * (1. - uSunLitFloor) * (1. - .81 * skyFogCloud.w);
        float facing = max(0., vBlockSun.x);
        vec3 beam = mix(vec3(1.19, .826, .55), vec3(1., .98, .93), smoothstep(.03, .63, vBlockSun.y));
        vec3 shade = vec3(.626, .696, .81) + .125 * n.y;
        col *= mix(vec3(.91), shade + beam * (.72 * facing), sunStrength);
        vec3 lit3 = col * light + glow;
        // Perspectiva aérea propia: el fondo se aleja aunque esté a pocos metros de la ciudad real.
        // La ladera se tapa menos: el ladrillo y el blanco de los santuarios llegan hasta la calle.
        float range = length(vSkyFogRay);
        float cap = 1. - pow(1. - mix(mix(.36, .27, vBlockHill), mix(.79, .64, vBlockHill), smoothstep(65., 900., range)), hazeBoost);
        float aerial = .6 * (1. - exp(-range / 227.));
        cap *= 1. - chapel * .49 * (1. - skyFogCloud.w);
        float haze = backdropEdgeMist(min(max(smoothstep(fogNear, fogFar, range), aerial), cap),
          vec2(${glsl(foot.cx)}, ${glsl(foot.cz)}));
        gl_FragColor.rgb = skyFogMix(lit3, haze) + glow * haze * .35;
      #endif
      `);
  };
  material.customProgramCacheKey = () => 'bogota-ciudad-fondo';
  return chainSunField(material);
}

function createTerrainMaterial(hills, foot, street) {
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, depthWrite: hills });
  material.name = hills ? 'Cerros de fondo' : 'Suelo de fondo';
  material.customProgramCacheKey = () => hills ? 'bogota-cerros-fondo' : 'bogota-suelo-fondo';
  const detail = hills ? { value: backdropCanopy() } : street;
  material.addEventListener('dispose', () => detail.value.dispose());
  material.onBeforeCompile = shader => {
    patchShared(shader);
    shader.uniforms.uSunFieldSun = sunFieldUniforms.uSunFieldSun;
    shader.uniforms.uSunLitFloor = sunFieldUniforms.uSunLitFloor;
    if (!hills) {
      shader.uniforms.uBackdropStreet = detail;
      // Los triángulos grandes del suelo quedan detrás de todo, igual que el cielo.
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vStreetOffset;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vStreetOffset = position.xz - vec2(${foot.cx.toFixed(2)}, ${foot.cz.toFixed(2)});`)
        .replace('#include <fog_vertex>', '#include <fog_vertex>\ngl_Position.z = gl_Position.w * .99999;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${BACKDROP_STREET_GLSL}`)
        .replace('#include <fog_fragment>', /* glsl */`
        #ifdef USE_FOG
          ${SKY_LIGHT}
          float range = length(vSkyFogRay);
          float cap = 1. - pow(1. - mix(.34, .69, smoothstep(110., 1100., range)), hazeBoost);
          float haze = backdropEdgeMist(min(max(smoothstep(fogNear, fogFar, range), .57 * (1. - exp(-range / 227.))), cap),
            vec2(${foot.cx.toFixed(2)}, ${foot.cz.toFixed(2)}));
          gl_FragColor.rgb = skyFogMix(distantStreet(vColor.rgb, light, night, skyFogCloud.w), haze);
        #endif
      `);
      return;
    }
    shader.uniforms.uBackdropCanopy = detail;
    const varyings = /* glsl */`
      varying vec3 vHillWorld;
      varying vec2 vHillCover;
      varying vec2 vHillLight;
      varying vec2 vHillFabric;
    `;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec2 terrainCover;
        uniform vec2 uSunFieldSun;
        ${varyings}`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vHillWorld = position;
        // Al mirar de frente se distingue la altura de cada copa. La coordenada radial
        // sigue la altura del cerro para no estirar los árboles sobre los farallones.
        vec2 radial = position.xz - vec2(${foot.cx.toFixed(2)}, ${foot.cz.toFixed(2)});
        vHillFabric = normalize(radial) * (525. + .16 * length(radial) + 1.21 * position.y);
        vHillCover = vec2(max(terrainCover.x, 0.), terrainCover.y);
        vec2 sun = uSunFieldSun / ${SUN_FIELD_SIDEWAYS.toFixed(2)};
        vec3 worldNormal = normalize(mat3(modelMatrix) * normal);
        vHillLight = vec2(worldNormal.y, dot(worldNormal, vec3(sun.x, sqrt(max(0., 1. - dot(sun, sun))), sun.y)));
      `)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        // Las vías van en el mismo lote, con un sesgo de profundidad solo en sus caras.
        if (terrainCover.x < -.5 && gl_Position.w > 0.) gl_Position.z -= gl_Position.w * .00000024;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${varyings}
        uniform float uSunLitFloor;
        uniform sampler2D uBackdropCanopy;
        float terrainHash(vec2 p) {
          vec3 v = fract(p.xyx * .1031);
          v += dot(v, v.yzx + 33.33);
          return fract((v.x + v.y) * v.z);
        }
        float terrainNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(terrainHash(i), terrainHash(i + vec2(1., 0.)), f.x),
                     mix(terrainHash(i + vec2(0., 1.)), terrainHash(i + vec2(1., 1.)), f.x), f.y);
        }`)
      .replace('#include <fog_fragment>', /* glsl */`
      #ifdef USE_FOG
        ${SKY_LIGHT}
        float range = length(vSkyFogRay);
        float distanceFade = smoothstep(690., 1250., range);
        float detail = (1. - vHillCover.y) * (1. - distanceFade);
        vec2 q = vHillWorld.xz;
        float slope = max(vHillLight.x, 0.);
        // La luz es la de la ciudad. Con cielo cubierto o de noche domina el relleno.
        float direct = (1. - uSunLitFloor) * (1. - .77 * skyFogCloud.w);
        float diffuse = mix(.72 + .32 * slope, .63 + 1.02 * max(0., vHillLight.y), direct);
        vec3 c = vColor.rgb * mix(1., diffuse, 1. - .54 * vHillCover.y);

        // Bosque por grupos de copas. El grano pequeño desaparece antes de que la cámara lo
        // vea de canto y se convierta en rayas. Las pendientes muy abiertas revelan arenisca.
        vec2 crowns = vHillFabric / 4.4;
        float crownSize = length(fwidth(crowns));
        float broad = terrainNoise(q / 59. + 4.6);
        float stand = terrainNoise(crowns * .205 + broad * .9);
        float fine = mix(terrainNoise(crowns), .5, smoothstep(.29, 1., crownSize));
        vec2 pines = vHillFabric / 139. + vec2(stand, broad) * .082;
        float tuft = texture2D(uBackdropCanopy, pines).r;
        float understory = texture2D(uBackdropCanopy, mat2(.815, 1.073, -1.073, .815) * pines).r;
        float forest = detail * vHillCover.x;
        // Las filas de pino oscuro abren claros amarillos en las cuchillas. Los tonos se
        // mantienen en el mundo al moverse y el grano de cada copa vuelve al promedio.
        float clearing = smoothstep(.57, .87, .4 * broad + .38 * stand + .22 * fine);
        float crown = smoothstep(.265, .735, fine);
        c = mix(c, vec3(.296, .345, .207) * diffuse, clearing * forest * .74);
        c *= 1. + forest * ((broad - .5) * .33 + (stand - .5) * .32
          + (crown - .5) * .258 + (tuft - .5) * .59 + (understory - .5) * .39);
        c += vec3(.019, .03, .034) * (1. - slope) * forest;
        float strata = terrainNoise(vec2((q.x + q.y * .42) / 36., vHillWorld.y / 11. + q.y / 79.));
        float rock = (1. - smoothstep(.56, .86, slope)) * smoothstep(.42, .76, strata + (fine - .5) * .34)
          * smoothstep(28., 71., vHillWorld.y) * detail;
        c = mix(c, vec3(.43, .385, .327) * diffuse, rock * .86);

        float cap = 1. - pow(1. - mix(mix(.235, .47, distanceFade), .72, vHillCover.y), hazeBoost);
        float haze = backdropMist(min(smoothstep(fogNear, fogFar, vFogDepth), cap), 0.);
        // La bruma se recoge dentro de los pliegues. Conserva el color atmosférico incluso al llover.
        float bank = exp(-max(vHillWorld.y, 0.) * skyFogLayer.x * .32);
        haze += (1. - haze) * (.14 * (1. - slope) * bank
          + skyFogLayer.w * (.1 + bank * detail * (.16 + .24 * broad)));
        gl_FragColor.rgb = skyFogMix(c * light, haze);
      #endif
      `);
  };
  return chainSunField(material);
}

const BACKDROP_SECTORS = 8, BACKDROP_VIEW_MARGIN = 60, ROOFTOP_RANGE = 220;

// Lejos sube la ciudad; cerca del borde queda baja para que los cerros se vean por encima.
function skylineCeiling(distance, direction) {
  const near = distance < 90 ? 11 : distance < 200 ? 16 : distance < 340 ? 24 : 34;
  return near * direction;
}
/** Oriente bajo y colonial hacia el cerro; el norte y el occidente, más edificios de centro. */
function directionalScale(x, z, width, height) {
  if (x > width) return .72;
  if (z < 0) return 1.5;
  if (x < 0) return 1.3;
  if (z > height) return .85;
  return 1;
}
const EAST_COLORS = [[.82, .78, .68], [.76, .62, .42], [.62, .36, .28], [.74, .71, .64], [.58, .46, .36], [.8, .74, .6]];
const BLOCK_COLORS = [
  [.54, .34, .26], [.60, .39, .30], [.47, .29, .22], [.62, .60, .55], [.70, .67, .60],
  [.52, .54, .54], [.74, .69, .58], [.43, .41, .38], [.57, .47, .38], [.64, .54, .45]
];

// Las piezas comparten los bloques instanciados del fondo. El eje de la cubierta y los brazos
// se inclinan en el espacio local del santuario.
function addSanctuary(entries, angle, x, y, z, parts) {
  const dx = Math.cos(angle), dz = Math.sin(angle), rotation = Math.PI / 2 - angle;
  for (const { across = 0, setback = 0, base, lit = false, ...part } of parts) {
    entries.push({ ...part, rotation, x: x + dz * across + dx * setback, z: z - dx * across + dz * setback,
      y: y + base, frontage: [0, 0, Number(lit), 1] });
  }
}

/**
 * Ciudad y cerros de fondo.
 * @param {{ width:number, height:number, corridors:Array, blocks:Array, excluded:Array }} options
 *   width y height en metros; corridors son calles que siguen tras un cierre; blocks, fachadas
 *   del perímetro que comparten material; excluded, rectángulos donde no se levanta nada.
 */
export function buildCityBackdrop({ width, height, corridors = [], blocks: edgeBlocks = [], excluded = [] }) {
  const group = new THREE.Group();
  group.name = 'Ciudad de fondo y cerros';
  group.userData.noMerge = true;
  group.userData.backdrop = true;

  const { geometry: terrainGeometry, surface, heightAt, forEachFrontTriangle, cx, cz, foot } = buildBackdropTerrain({ width, height, corridors });
  const hillMaterial = createTerrainMaterial(true, foot);
  // El suelo plano se pinta tras el cielo sin escribir profundidad; así nunca tapa una torre.
  const street = { value: null };
  const groundMaterial = sinGastarAzar(0x5e1f0d0, () => createTerrainMaterial(false, foot, street));
  const terrain = new THREE.Mesh(terrainGeometry, [groundMaterial, hillMaterial]);
  terrain.name = 'Suelo y cerros';
  terrain.frustumCulled = false;
  terrain.renderOrder = -999;
  terrain.matrixAutoUpdate = false;
  group.add(terrain);
  // Todo el fondo va antes que la ciudad y al terminar se borra su profundidad: comprimido, quedaba delante
  // de las torres reales que ya están cerca del plano lejano y les tapaba una franja.
  const pending = Array.isArray(terrain.material) ? terrainGeometry.groups.length : 1, drawn = new Set();
  terrain.onAfterRender = (renderer, scene, camera, geometry, material, part) => {
    drawn.add(part);
    if (drawn.size < pending) return;
    drawn.clear();
    renderer.clearDepth();
  };

  const entries = [...edgeBlocks];
  const margin = 2;
  const blocked = (x0, z0, x1, z1) =>
    (x1 > -margin && x0 < width + margin && z1 > -margin && z0 < height + margin) ||
    excluded.some(r => x1 > r.x0 && x0 < r.x1 && z1 > r.z0 && z0 < r.z1) ||
    corridors.some(c => x1 > c.x0 - 4 && x0 < c.x1 + 4 && z1 > c.z0 - 4 && z0 < c.z1 + 4);
  // Las calles que siguen tras un cierre llevan edificios a ambos lados: no son un vacío.
  for (const c of corridors) {
    const length = c.alongX ? c.x1 - c.x0 : c.z1 - c.z0;
    for (let d = 4, i = 0; d < length - 18; i++) {
      const front = 19 + hash(i, c.x0 + c.z0, 7) * 14, deep = 16 + hash(i, c.x0, 8) * 12;
      const scaleHere = directionalScale(c.x0, c.z0 < 0 ? -1 : c.z1, width, height);
      const palette = c.x0 >= width - 4 ? EAST_COLORS : BLOCK_COLORS;
      for (const side of [0, 1]) {
        const h = skylineCeiling(d, scaleHere) * (.62 + hash(i, side + c.z0, 9) * .5);
        const color = palette[Math.floor(hash(i * 3, side + c.x0, 10) * palette.length)];
        const along = c.outward > 0 ? (c.alongX ? c.x0 : c.z0) + d + front / 2 : (c.alongX ? c.x1 : c.z1) - d - front / 2;
        const x = c.alongX ? along : side ? c.x1 + 3 + deep / 2 : c.x0 - 3 - deep / 2;
        const z = c.alongX ? (side ? c.z1 + 3 + deep / 2 : c.z0 - 3 - deep / 2) : along;
        const w = c.alongX ? front : deep, dd = c.alongX ? deep : front;
        const hits = r => x + w / 2 > r.x0 && x - w / 2 < r.x1 && z + dd / 2 > r.z0 && z - dd / 2 < r.z1;
        if (!excluded.some(hits) && !hits({ x0: 0, x1: width, z0: 0, z1: height })) {
          const streetSide = c.alongX ? (side ? 0 : Math.PI) : (side ? Math.PI / 2 : -Math.PI / 2);
          entries.push({ x, z, w, d: dd, h, color, streetSide });
        }
      }
      d += front + 1;
    }
  }
  const SPAN = 640;
  for (let gz = -SPAN; gz < height + SPAN;) {
    const distanceZ = gz < 0 ? -gz : gz > height ? gz - height : 0;
    const stepZ = 30 + Math.min(1, distanceZ / 400) * 14;
    for (let gx = -SPAN; gx < width + SPAN;) {
      const distanceX = gx < 0 ? -gx : gx > width ? gx - width : 0;
      const distance = Math.max(distanceX, distanceZ);
      const stepX = 32 + Math.min(1, distance / 400) * 14;
      const gap = 9 + hash(gx, gz, 1) * 3;
      const x0 = gx + gap / 2, z0 = gz + gap / 2, w = stepX - gap, d = stepZ - gap;
      if (!blocked(x0, z0, x0 + w, z0 + d)) {
        // La ciudad se queda bajo el pie de los cerros.
        const angle = Math.atan2(z0 + d / 2 - cz, x0 + w / 2 - cx);
        const radius = Math.hypot(x0 + w / 2 - cx, z0 + d / 2 - cz);
        if (radius < surface(angle, .03).radius) {
          const tall = hash(gx, gz, 2);
          const direction = directionalScale(x0, z0, width, height);
          const towerZone = Math.exp(-(((x0 + 300) / 260) ** 2) - (((z0 - height / 2) / 300) ** 2)) * .28;
          const ceiling = skylineCeiling(distance, direction);
          // Torres sueltas solo lejos del borde, donde la bruma ya las aleja de la calle real.
          const isTower = distance > 170 && x0 < width && tall > .955 - towerZone;
          const h = ceiling * (.5 + hash(gx, gz, 3) ** 1.4 * .62) + (isTower ? 22 + hash(gx, gz, 4) * 40 : 0);
          const palette = x0 > width ? EAST_COLORS : BLOCK_COLORS;
          const color = palette[Math.floor(hash(gx, gz, 5) * palette.length)];
          const split = hash(gx, gz, 6);
          if (isTower) {
            entries.push(...skylineLot({ x: x0 + w / 2, z: z0 + d / 2, w, d, h, color }, hash));
          } else if (distance < 320) {
            // Cerca se reparte en varios predios: una manzana entera de una sola altura delata el truco.
            const cols = split < .4 ? 2 : split < .75 ? 3 : 2, rows = split < .4 ? 2 : split < .75 ? 1 : 2;
            for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
              const pw = w / cols, pd = d / rows, part = hash(c * 7 + gx, r * 5 + gz, 14);
              const partColor = palette[Math.floor(hash(c + gx, r + gz, 15) * palette.length)];
              entries.push({ x: x0 + pw * (c + .5), z: z0 + pd * (r + .5), w: pw - .35, d: pd - .35,
                h: Math.max(5.5, h * (.5 + part * .75)), color: partColor });
            }
          } else {
            entries.push({ x: x0 + w / 2, z: z0 + d / 2, w, d, h, color });
          }
        }
      }
      gx += stepX;
    }
    gz += stepZ;
  }

  const { houses, roofs, routes } = planHillsideSettlement({ cx, cz, surface, heightAt, blocks: entries });
  entries.push(...houses, ...roofs);
  terrain.geometry = sinGastarAzar(0x153cfa, () => {
    const roads = makeHillsideStreets(routes, forEachFrontTriangle);
    const combined = mergeGeometries([terrainGeometry, roads]);
    const ground = terrainGeometry.groups[0].count;
    combined.addGroup(0, ground, 0);
    combined.addGroup(ground, combined.index.count - ground, 1);
    return combined;
  });

  // Iglesia blanca y teleférico en el cerro del oriente.
  const top = surface(PEAK_ANGLE, 1), toX = (angle, r) => cx + Math.cos(angle) * r, toZ = (angle, r) => cz + Math.sin(angle) * r;
  const px = toX(PEAK_ANGLE, top.radius), pz = toZ(PEAK_ANGLE, top.radius), py = top.y - 1;
  const WHITE = [.97, .96, .92], ROOF = [.49, .24, .16], STONE = [.63, .59, .52], STEEL = [.2, .2, .2];
  // Basílica de Monserrate: terraza, nave blanca con cubierta de teja y un campanario sobre la fachada.
  addSanctuary(entries, PEAK_ANGLE, px, py, pz, [
    { base: -12, w: 33, d: 16, h: 12, color: STONE },
    { base: -1, w: 25, d: 12, h: 9, color: WHITE },
    { base: 7.8, w: 24.9, d: 9.1, h: 1.2, color: WHITE },
    { base: 8.9, w: 24.8, d: 4.6, h: 1.2, color: WHITE },
    { setback: -3.2, base: 9.1, w: 26, d: 7.2, h: .7, pitch: -.38, color: ROOF },
    { setback: 3.2, base: 9.1, w: 26, d: 7.2, h: .7, pitch: .38, color: ROOF },
    { setback: -6.2, base: -1.4, w: 6.1, d: 5.6, h: 17.2, color: WHITE },
    { setback: -9.07, base: 9.8, w: 2.3, d: .2, h: 4.8, color: STEEL },
    ...[-9, -5, 5, 9].map(across => ({ across, setback: -6.1, base: 1.2, w: 1.4, d: .22, h: 4.1, color: STEEL })),
    { setback: -6.2, base: 15.5, w: 6.7, d: 6.2, h: .9, color: ROOF },
    { setback: -6.2, base: 16, w: 4.4, d: 4.4, h: 4.1, color: WHITE },
    { setback: -8.44, base: 16.5, w: 1.35, d: .17, h: 2.55, color: STEEL },
    { setback: -6.2, base: 20.1, w: 4.9, d: 4.9, h: 1.1, color: ROOF },
    { setback: -6.2, base: 20.8, w: 3.4, d: 3.4, h: 1.18, color: WHITE },
    { setback: -6.2, base: 21.8, w: 1.9, d: 1.9, h: 1.45, color: WHITE },
    { setback: -6.2, base: 23, w: .55, d: .55, h: 2.2, color: STEEL },
    { setback: -6.2, base: 24.2, w: 1.7, d: .48, h: .45, color: STEEL },
    { setback: -14, base: -13, w: 10.4, d: 8.5, h: 21.3, color: STONE },
    { setback: -18.3, base: 3.4, w: 7.4, d: .3, h: 3.5, color: STEEL, lit: true },
    { setback: -14, base: 8.3, w: 10.9, d: 9, h: .8, color: ROOF }
  ]);
  // La capilla de Guadalupe hace de basamento de la estatua. El manto y los brazos caen hacia abajo.
  const crown = surface(FIGURE_ANGLE, 1), FIGURE = [.99, .98, .95];
  const fx = toX(FIGURE_ANGLE, crown.radius), fz = toZ(FIGURE_ANGLE, crown.radius), fy = crown.y - 1;
  addSanctuary(entries, FIGURE_ANGLE, fx, fy, fz, [
    { base: -8, w: 12, d: 10, h: 8, color: STONE },
    { across: -16.3, base: -11, w: 17.9, d: 9.8, h: 8.2, color: STONE },
    { across: 13, base: -6.3, w: 9.6, d: 7.6, h: 3, color: STONE },
    { base: -1, w: 10, d: 9, h: 11.7, color: WHITE },
    { setback: -4.5, base: 0, w: 2.8, d: .23, h: 5.6, color: STEEL },
    { base: 10, w: 11, d: 10, h: 1.45, color: WHITE },
    { base: 11.3, w: 6, d: 3.9, h: 5.1, color: FIGURE },
    { base: 16, w: 4.65, d: 3.55, h: 6.8, color: FIGURE },
    { base: 22.4, w: 3.5, d: 3.0, h: 3.8, color: FIGURE },
    { setback: -.45, base: 25.8, w: 2.7, d: 2.7, h: 3.1, color: FIGURE },
    { across: -4.25, base: 21.2, w: 6.2, d: 2.1, h: 2.35, roll: .37, color: FIGURE },
    { across: 4.25, base: 21.2, w: 6.2, d: 2.1, h: 2.35, roll: -.37, color: FIGURE },
    { across: -17, base: -4, w: 15, d: 9, h: 9.5, color: WHITE },
    { across: -17, setback: -4.6, base: -3, w: 2.4, d: .3, h: 6.5, color: STEEL },
    { across: -17, base: 5.5, w: 13.6, d: 7.4, h: 1.5, color: ROOF },
    { across: -23, base: -4, w: 3.2, d: 3.2, h: 14, color: WHITE },
    { across: 13, base: -5, w: 9, d: 7, h: 7, color: STONE }
  ]);
  // Las pilonas y la línea siguen la ladera; las cabinas son lo único que se alcanza a leer.
  const cable = [];
  const stationT = .34, cableAngle = PEAK_ANGLE - .012;
  const lower = surface(cableAngle, stationT);
  const a = new THREE.Vector3(toX(cableAngle, lower.radius), lower.y + 9, toZ(cableAngle, lower.radius));
  const b = new THREE.Vector3(px - 14 * Math.cos(PEAK_ANGLE), py + 9, pz - 14 * Math.sin(PEAK_ANGLE));
  addSanctuary(entries, cableAngle, a.x, a.y - 9, a.z, [
    { base: -10, w: 16, d: 10.5, h: 10.4, color: [.42, .385, .33] },
    { base: .3, w: 14, d: 9, h: 4.7, color: [.74, .63, .46] },
    { base: 5, w: 13, d: 8, h: 3.3, color: [.16, .217, .25], lit: true },
    { base: 8.3, w: 15, d: 9.6, h: .95, color: ROOF }
  ]);
  const axis = b.clone().sub(a);
  // La pendiente se proyecta casi de frente. Los dos cables separados y las cabinas
  // de ida y vuelta conservan su silueta desde las calles bajo el cerro.
  const lineOffset = new THREE.Vector3(-axis.z, 0, axis.x).normalize().multiplyScalar(2.55);
  for (const side of [-1, 1]) {
    cable.push({ position: a.clone().lerp(b, .5).addScaledVector(lineOffset, side),
      direction: axis.clone().normalize(), length: axis.length(), thick: .49 });
  }
  for (let i = 1; i < 5; i++) {
    const k = i / 5, tk = stationT + (1 - stationT) * k, s = surface(cableAngle, tk);
    const pylon = a.clone().lerp(b, k);
    addSanctuary(entries, cableAngle, pylon.x, pylon.y, pylon.z, [
      { base: Math.min(-14, s.y - pylon.y - 1), w: 1.4, d: 1.4, h: Math.max(14, pylon.y - s.y + 1), color: STEEL },
      { base: -.45, w: 6.6, d: .9, h: .9, color: STEEL }
    ]);
  }
  for (const k of [.27, .71]) {
    const cabin = a.clone().lerp(b, k).addScaledVector(lineOffset, k < .5 ? -1 : 1);
    addSanctuary(entries, cableAngle, cabin.x, cabin.y, cabin.z, [
      { base: -4.4, w: 3.4, d: 4.4, h: 1.8, color: [.92, .15, .08] },
      { base: -2.6, w: 3.2, d: 4.2, h: 1.6, color: [.11, .16, .18], lit: true },
      { base: -1, w: 3.4, d: 4.4, h: .84, color: [.76, .69, .55] }
    ]);
  }

  // Cuartos de máquinas y tanques en las azoteas: rompen la línea recta del horizonte. Más lejos
  // ya no se leen como volumen y solo gastarían triángulos.
  const rooftops = [], portal = lotesDelPortal(edgeBlocks, excluded);
  entries.forEach((entry, i) => {
    if (entry.rotation !== undefined || entry.y !== undefined || entry.h < 9 || frontageOf(entry, width, height) || hash(i, 3, 41) > .45) return;
    if (Math.max(-entry.x, entry.x - width, -entry.z, entry.z - height) > ROOFTOP_RANGE) return;
    const size = 2.2 + hash(i, 4, 41) * 2.4;
    const rise = 1.4 + hash(i, 8, 41) * 1.6;
    if (portal.has(entry)) {
      portal.get(entry).attic = rise - .05;
      return;
    }
    rooftops.push({ x: entry.x + (hash(i, 5, 41) - .5) * Math.max(0, entry.w - size), z: entry.z + (hash(i, 6, 41) - .5) * Math.max(0, entry.d - size),
      y: entry.h - .1, w: size, d: size * (.7 + hash(i, 7, 41) * .5), h: rise, color: [.36, .35, .33] });
  });
  entries.push(...rooftops);
  const streetscape = dressBackdropFrontages(entries, width, height, hash);
  street.value = backdropStreetPlan(streetscape, cx, cz);
  streetscape.push(...backdropTrees(street.value, foot, corridors, excluded, hash));
  // Sin tapa inferior: nadie ve la base de estos bloques.
  const unit = new THREE.BoxGeometry(1, 1, 1);
  unit.translate(0, .5, 0);
  unit.setIndex([...unit.index.array].filter((_, i) => i < 18 || i >= 24));
  const angles = new THREE.Euler(0, 0, 0, 'YXZ'), quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3(), place = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  // Partida por costados: desde la calle nunca se ve toda la corona a la vez, y cada costado fuera
  // de cuadro ahorra sus triángulos a cambio de una llamada más por los que sí se ven.
  const sectors = Array.from({ length: BACKDROP_SECTORS }, () => ({ items: [], bounds: new THREE.Box3() }));
  const sectorAt = (x, z) => sectors[Math.floor((Math.atan2(z - cz, x - cx) + Math.PI) / (Math.PI * 2) * BACKDROP_SECTORS) % BACKDROP_SECTORS];
  // Las siluetas de edificios reales van aparte: la isométrica abre el edificio para ver al jugador
  // y una caja de fondo seguiría tapándolo.
  const closedOnly = { items: [], bounds: new THREE.Box3(), closedOnly: true };
  const corner = new THREE.Vector3();
  // La calle, los árboles y sus sombras siguen usando las huellas originales.
  const dressed = portal.size ? streetscape.flatMap(entry => portal.has(entry) ? fachadaPortal(portal.get(entry)) : entry) : streetscape;
  for (const entry of dressed) {
    place.set(entry.x, entry.y ?? -.05, entry.z);
    const tilted = entry.pitch || entry.roll;
    if (tilted) quaternion.setFromEuler(angles.set(entry.pitch ?? 0, entry.rotation, entry.roll ?? 0));
    else quaternion.setFromAxisAngle(up, entry.rotation ?? 0);
    scale.set(entry.w, entry.h, entry.d);
    // Agrupar por predio impide que un alero active otra cuña. Los límites siguen incluyendo cada pieza.
    const origin = entry.sectorOrigin ?? entry;
    const sector = entry.closedOnly ? closedOnly : sectorAt(origin.x, origin.z);
    const reach = Math.hypot(entry.w, entry.d) / 2 + (tilted ? entry.h : 0), overhang = tilted ? reach : 0;
    sector.items.push({ matrix: new THREE.Matrix4().compose(place, quaternion, scale), color: entry.color,
      settlement: entry.settlement, frontage: entry.frontage });
    sector.bounds.expandByPoint(corner.set(entry.x - reach, place.y - overhang, entry.z - reach));
    sector.bounds.expandByPoint(corner.set(entry.x + reach, place.y + entry.h + overhang, entry.z + reach));
  }
  for (const line of cable) {
    quaternion.setFromUnitVectors(up, line.direction);
    scale.set(line.thick, line.length, line.thick);
    place.copy(line.position).addScaledVector(line.direction, -line.length / 2);
    const sector = sectorAt(line.position.x, line.position.z);
    sector.items.push({ matrix: new THREE.Matrix4().compose(place, quaternion, scale), color: [.1, .1, .1], frontage: [0, 0, 0, 1] });
    sector.bounds.expandByPoint(corner.copy(place));
    sector.bounds.expandByPoint(corner.copy(place).addScaledVector(line.direction, line.length));
  }
  const material = createBlockMaterial(foot);
  const parts = [];
  for (const [i, { items, bounds, closedOnly: onlyClosed = false }] of [...sectors, closedOnly].entries()) {
    if (!items.length) continue;
    const geometry = sinGastarAzar(0x41af0 + i, () => unit.clone());
    const settlement = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 2), 2);
    const frontage = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 4), 4);
    geometry.setAttribute('instanceSettlement', settlement);
    geometry.setAttribute('instanceFrontage', frontage);
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    mesh.name = 'Bloques de fondo';
    items.forEach((item, i) => {
      mesh.setMatrixAt(i, item.matrix);
      mesh.setColorAt(i, tint.setRGB(item.color[0], item.color[1], item.color[2], THREE.LinearSRGBColorSpace));
      if (item.settlement) settlement.setXY(i, ...item.settlement);
      if (item.frontage) frontage.setXYZW(i, ...item.frontage);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = -999.5;
    group.add(mesh);
    parts.push({ mesh, bounds, onlyClosed });
  }
  // El descarte normal no sirve: estos bloques están más allá del plano lejano y aun así se ven.
  // Solo cuentan los planos de los lados y el de la cámara. El cerro se dibuja siempre y avisa
  // antes de cada cuadro; el margen cubre el cuadro de retraso cuando la cámara gira rápido.
  const frustum = new THREE.Frustum(), viewProjection = new THREE.Matrix4();
  const outside = (bounds, plane) => plane.distanceToPoint(corner.set(
    plane.normal.x > 0 ? bounds.max.x : bounds.min.x,
    plane.normal.y > 0 ? bounds.max.y : bounds.min.y,
    plane.normal.z > 0 ? bounds.max.z : bounds.min.z)) < -BACKDROP_VIEW_MARGIN;
  terrain.onBeforeRender = (renderer, scene, camera) => {
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const [right, left, , , , near] = frustum.planes;
    const isometric = camera.userData.cameraMode === 'isometric';
    for (const { mesh, bounds, onlyClosed } of parts) {
      mesh.visible = !(onlyClosed && isometric) && !outside(bounds, right) && !outside(bounds, left) && !outside(bounds, near);
    }
  };
  group.userData.blockCount = dressed.length + cable.length;
  group.userData.peak = { x: px, z: pz, y: py };
  group.userData.figurePeak = { x: fx, z: fz, y: fy };
  group.userData.setNight = () => {}; // La luz sale del color del cielo.
  return group;
}
