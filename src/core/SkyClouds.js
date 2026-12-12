// Solo la cúpula lee estos estratos. El campo de sombras sigue usando su proyección de nube original.
export const daylightCloudShader = /* glsl */ `
  const float cloudHorizon = 0.065;
  const float cloudBaseHeight = 550.0;
  const float cloudTopHeight = 684.0;
  const float highCloudHeight = 1610.0;
  const float lowCloudScale = 1.0 / 3450.0;

  float cloudBody(vec2 uv) {
    vec2 field = texture2D(cloudNoise, uv).rg;
    return mix(field.r, field.g, 0.28);
  }

  // Erosión en el borde de cada cúmulo. Las dos rotaciones usan coeficientes enteros
  // para que al envolver el reloj de viento no se desplace ningún pliegue.
  float cloudEdge(vec2 uv, float body, float height) {
    if (octaves < 2.5) return body;
    vec2 curls = texture2D(cloudNoise, mat2(3., 4., -4., 3.) * uv + body * .04 + vec2(.043, -.22) * height).rg - .5;
    float edge = dot(curls, vec2(.187, .115));
    if (octaves > 3.5) {
      vec2 fine = texture2D(cloudNoise, mat2(13., -8., 8., 13.) * uv + curls * .05 + height * .42).rg - .5;
      edge += dot(fine, vec2(.099, .057));
    }
    return body + edge;
  }

  vec3 daylightClouds(vec3 sky, vec3 ray, float sunDot) {
    if (ray.y <= cloudHorizon) return sky;

    // Metros sobre la sabana. Intersectar el rayo desde la cámara da paralaje incluso al subir al viaducto.
    vec2 slope = ray.xz / ray.y;
    vec2 ground = cameraPosition.xz - cameraPosition.y * slope;
    float closed = smoothstep(0.68, 0.98, cloudCover);
    float lowVisibility = smoothstep(0.08, 0.29, ray.y);
    float highVisibility = smoothstep(0.12, 0.36, ray.y);

    // El velo alto es más delgado, tiene otra orientación y deriva a un ritmo propio.
    // Estos factores son múltiplos de 1/64 para repetir sin salto cuando cloudOffset vuelve a cero.
    vec2 highPoint = ground + highCloudHeight * slope;
    vec2 highUV = mat2(0.86, 0.50, -0.50, 0.86) * highPoint * vec2(1.0 / 5260.0, 1.0 / 3750.0)
      + vec2(0.68, 0.14) + cloudOffset.yx * vec2(0.046875, -0.03125);
    vec2 highField = texture2D(cloudNoise, highUV).rg;
    float veil = smoothstep(mix(0.63, 0.28, cloudCover), mix(0.88, 0.63, cloudCover),
      mix(highField.r, highField.g, 0.21));
    vec3 highColor = mix(cloudShadow, cloudLight, mix(0.64, 0.12, closed) + 0.1 * highField.r);

    // Con aguacero se cierra el azul entre estratos. Se conserva la difusión que ya tiene el horizonte.
    vec3 overcast = mix(bottomColor, mix(cloudShadow, topColor, 0.28), smoothstep(0.03, 0.43, ray.y));
    sky = mix(sky, overcast, closed * 0.89 * smoothstep(cloudHorizon, 0.17, ray.y));
    sky = mix(sky, highColor, veil * highVisibility * mix(0.25, 0.60, cloudCover));

    // Integrar el banco de abajo hacia arriba. La luz pierde fuerza al atravesar la
    // base y en las caras opuestas al sol. El borde del lomo todavía ve cielo abierto.
    vec2 drift = vec2(0.32, 0.69) + cloudOffset * 0.0625;
    vec2 startUV = ground * lowCloudScale + drift;
    vec2 slopeUV = slope * lowCloudScale;
    // Un mismo perfil a todas las alturas duplicaba el borde, sobre todo en los rayos rasantes.
    // El espesor y la dirección cambian lentamente dentro de cada banco.
    vec2 baseUV = startUV + cloudBaseHeight * slopeUV;
    float bend = texture2D(cloudNoise, baseUV + .31).r - .5;
    vec2 rise = slopeUV * (cloudTopHeight - cloudBaseHeight) * (1. + .24 * bend);
    rise += vec2(.008, -.016);
    // Junto al horizonte un solo paso abarcaba hasta una cuadra de nube. Integrar la
    // huella más ancha en el mipmap mantiene unido el borde sin aumentar el muestreo.
    float footprint = length(rise) * 256.0;
    vec2 lightStep = sunDirection.xz * mix(.032, .016, max(sunDirection.y, 0.0));
    float threshold = mix(.785, .34, cloudCover);
    float density = 0., brightness = 0., rim = 0.;
    int samples = octaves > 3.5 ? 6 : (octaves > 2.5 ? 4 : 3);
    float interval = 1. / float(samples - 1);
    float mip = log2(max(1., footprint * interval * .82));
    for (int i = 0; i < 6; ++i) {
      if (i >= samples) break;
      float t = float(i) * interval;
      vec2 uv = baseUV + rise * t;
      vec2 body = textureLod(cloudNoise, uv, mip).rg;
      float bulk = mix(body.r, body.g, .28);
      float shape = cloudEdge(uv, bulk, t);
      float profile = shape - threshold - .13 * t * t + .023 * sin(4. * t);
      float mist = smoothstep(-.09, .15, profile);
      float alpha = (1. - density) * mist * min(.97, 4.65 / float(samples));
      float light = .51;
      if (octaves > 2.5) {
        float behind = cloudBody(uv + lightStep * (1. - t * .75));
        light = smoothstep(-.13, .16, bulk - behind + .72 * (shape - bulk));
      }
      float side = 1. - smoothstep(.012, .17, profile);
      brightness += alpha * (.39 * t + .51 * light + .33 * side);
      rim += alpha * light * side;
      density += alpha;
    }
    float transmission = brightness / max(.001, density);
    transmission *= 1. - .81 * closed;
    vec3 lowerColor = mix(cloudShadow * mix(.69, .91, closed), cloudLight * 1.31, clamp(transmission, .02, 1.));
    float forwardLight = pow(sunDot, 14.) * (.26 + 1.1 * rim) + .24 * rim;
    lowerColor += sunGlowColor * forwardLight * sunGlowIntensity * (1. - closed);
    lowerColor += vec3(.75, .80, .95) * flash * (.32 + density * .7);

    // Los cuerpos lejanos pierden contraste antes de llegar al perfil de los cerros.
    lowerColor = mix(bottomColor, lowerColor, lowVisibility);
    return mix(sky, lowerColor, density * lowVisibility);
  }
`;
