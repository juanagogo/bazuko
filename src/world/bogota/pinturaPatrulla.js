// Esquema blanco y verde del parque automotor presentado por la Policía Nacional en enero de 2026.
// Las siglas y el medallón de los cerros son propios del juego.
import * as THREE from 'three';

export const ESMALTE_PATRULLA = '#f2f4ef';
export const UNIDADES = ['014', '031', '052', '067', '083', '095'];
export const celdaPlacaPatrulla = i => [128 + i % UNIDADES.length * 64, 512];
export const ROTULOS_PATRULLA = {
  police: [128, 448, 392, 64],
  policeCerro: [524, 448, 64, 64],
  policeFlag: [592, 448, 44, 56],
  policeLed: [520, 516, 112, 56],
  // Se desplaza junto con la placa de cada patrulla. La matrícula ocupa 32 px, la sigla va justo debajo.
  policeUnit: [0, 32, 64, 32],
};

export function dibujarRotulosPatrulla(ctx) {
  ctx.save();
  const [wx, wy, ww, wh] = ROTULOS_PATRULLA.police;
  ctx.clearRect(wx, wy, ww, wh);
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 66px "Arial Black", Arial, sans-serif';
  ctx.fillText('POLICÍA', wx + ww / 2, wy + wh - 5, ww - 12);

  // Medallón ficticio del capó: sol y silueta de los cerros con el tricolor.
  const [bx, by, bw, bh] = ROTULOS_PATRULLA.policeCerro;
  ctx.clearRect(bx, by, bw, bh);
  ctx.save(); ctx.translate(bx + bw / 2, by + bh / 2);
  ctx.beginPath(); ctx.ellipse(0, 0, 25, 29, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#f3e6a6'; ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, 0, 19, 23, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#235840'; ctx.fill();
  ctx.beginPath(); ctx.arc(6, -9, 4, 0, Math.PI * 2); ctx.fillStyle = '#ffcd44'; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-16, 7); ctx.lineTo(-6, -6); ctx.lineTo(-1, 1); ctx.lineTo(4, -3); ctx.lineTo(14, 7);
  ctx.closePath(); ctx.fillStyle = '#d3ebe4'; ctx.fill();
  for (const [i, tone] of ['#ffd04b', '#4182d2', '#de544c'].entries()) {
    ctx.fillStyle = tone; ctx.fillRect(-11, 10 + i * 2.5, 22, 2.6);
  }
  ctx.restore();
  const [fx, fy, fw, fh] = ROTULOS_PATRULLA.policeFlag;
  ctx.fillStyle = '#ffd33d'; ctx.fillRect(fx, fy, fw, fh / 2);
  ctx.fillStyle = '#174aa4'; ctx.fillRect(fx, fy + fh / 2, fw, fh / 4);
  ctx.fillStyle = '#d83339'; ctx.fillRect(fx, fy + fh * .75, fw, fh / 4);

  for (let i = 0; i < UNIDADES.length; i++) {
    const [x, y] = celdaPlacaPatrulla(i);
    ctx.clearRect(x, y + 32, 64, 32);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 21px Arial, sans-serif';
    ctx.fillText('BZ-' + UNIDADES[i], x + 32, y + 55, 59);
  }

  // El cristal de la baliza comparte un dibujo de reflectores, separado del color de luz de cada extremo.
  const [x, y, w, h] = ROTULOS_PATRULLA.policeLed;
  const cristal = ctx.createLinearGradient(0, y, 0, y + h);
  for (const [t, c] of [[0, '#959dab'], [.12, '#f4f7ff'], [.24, '#6c788c'], [.47, '#c7d6df'], [.74, '#7e8d9c'], [1, '#3c4759']]) cristal.addColorStop(t, c);
  ctx.fillStyle = cristal; ctx.fillRect(x, y, w, h);
  for (let i = 0; i < 6; i++) {
    const cx = x + (i + .5) * w / 6;
    ctx.fillStyle = '#e7edf4'; ctx.fillRect(cx - 5, y + h * .37, 10, h * .23);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(cx - 3, y + h * .4, 6, 3);
    ctx.fillStyle = '#515a67'; ctx.fillRect(cx + 8, y + 5, 2, h - 10);
  }
  ctx.restore();
}

export const VERDE_PATRULLA = new THREE.Color('#087b41');

// El mapa de desgaste del carro sigue siendo el mismo. La franja, la bandera y la tinta reciben los mismos
// reflejos, juntas, barro y lluvia que la lámina. Las puertas abiertas conservan estas coordenadas de carrocería.
export function aplicarPinturaPatrulla(material, body, atlas, atlasW, atlasH) {
  if (material.userData.libreaPatrulla) return;
  material.userData.libreaPatrulla = true;
  const { spec } = body;
  const [delantera, trasera] = spec.gaps?.doors ?? [[-.20, .98], [-1.20, -.20]];
  const medio = (delantera[1] + (trasera ?? delantera)[0]) / 2;
  const franja = body.belt(medio) - .38;
  const rotulo = new THREE.Vector4(medio, franja + .187, .224, Math.min(1.63, delantera[1] - (trasera ?? delantera)[0] - .13));
  const dimensiones = new THREE.Vector4(spec.L / 2, spec.W / 2, franja, spec.windshield[1]);
  const capot = spec.windshield[1] + .07, largoCapot = Math.max(.26, (spec.gaps?.hood ?? body.xNose - .15) - capot);
  const medallon = new THREE.Vector2(capot + .25 * largoCapot, .25 * largoCapot);
  const uv = ([x, y, w, h]) => new THREE.Vector4((x + 1) / atlasW, 1 - (y + h - 1) / atlasH, (w - 2) / atlasW, (h - 2) / atlasH);
  const anterior = material.onBeforeCompile, clave = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    anterior.call(material, shader, renderer);
    Object.assign(shader.uniforms, {
      uPatrullaAtlas: { value: atlas }, uPatrullaPalabra: { value: uv(ROTULOS_PATRULLA.police) },
      uPatrullaBandera: { value: uv(ROTULOS_PATRULLA.policeFlag) }, uPatrullaRotulo: { value: rotulo },
      uPatrullaChapa: { value: dimensiones }, uPatrullaVerde: { value: VERDE_PATRULLA },
      uPatrullaCerro: { value: uv(ROTULOS_PATRULLA.policeCerro) }, uPatrullaMedallon: { value: medallon },
    });
    shader.vertexShader = 'varying vec4 vPatrullaP;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vPatrullaP = vec4(position, normal.y);');
    shader.fragmentShader = `varying vec4 vPatrullaP;
      uniform sampler2D uPatrullaAtlas;
      uniform vec4 uPatrullaPalabra, uPatrullaBandera, uPatrullaRotulo, uPatrullaChapa, uPatrullaCerro;
      uniform vec2 uPatrullaMedallon;
      uniform vec3 uPatrullaVerde;
      vec4 tintaPatrulla(vec2 t, vec4 celda) {
        vec4 texel = texture2D(uPatrullaAtlas, celda.xy + clamp(t, 0., 1.) * celda.zw);
        texel.a *= float(all(greaterThanEqual(t, vec2(0.))) && all(lessThanEqual(t, vec2(1.))));
        return texel;
      }
      ` + shader.fragmentShader.replace('#include <map_fragment>', `
        float largo = vPatrullaP.x / uPatrullaChapa.x, ancho = abs(vPatrullaP.z) / uPatrullaChapa.y;
        // El filete sube suavemente hacia el portón y dobla sobre cada nicho de la defensa delantera.
        float lateral = uPatrullaChapa.z - .040 * largo + .066 * smoothstep(.24, .72, -largo);
        float nariz = uPatrullaChapa.z + .13 - .23 * smoothstep(.66, .86, ancho);
        float eje = mix(lateral, nariz, smoothstep(.74, .95, largo));
        float d = abs(vPatrullaP.y - eje), aa = max(fwidth(vPatrullaP.y - eje), .002);
        float tinta = 1. - smoothstep(.050 - aa, .050 + aa, d);
        // Dos líneas ahusadas en el capó. La normal evita que se proyecten verticalmente sobre la parrilla.
        if (vPatrullaP.x >= uPatrullaChapa.w && vPatrullaP.w > .40) {
          float t = clamp((vPatrullaP.x - uPatrullaChapa.w) / (uPatrullaChapa.x - uPatrullaChapa.w), 0., 1.);
          float linea = abs(abs(vPatrullaP.z) - mix(.19, .36, t));
          float filo = mix(.004, .023, t), suavidad = max(fwidth(linea), .001);
          tinta = max(tinta, smoothstep(.07, .20, t) * (1. - smoothstep(filo - suavidad, filo + suavidad, linea)));
        }
        vec3 librea = mix(vec3(1.), uPatrullaVerde, tinta);
        if (abs(vPatrullaP.x - uPatrullaMedallon.x) < .5 * uPatrullaMedallon.y && abs(vPatrullaP.z) < .105 && vPatrullaP.w > .40) {
          vec2 sello = vec2(.5 - vPatrullaP.z / .21, .5 + (vPatrullaP.x - uPatrullaMedallon.x) / uPatrullaMedallon.y);
          vec4 cerro = tintaPatrulla(sello, uPatrullaCerro);
          librea = mix(librea, cerro.rgb, cerro.a);
        }
        if (ancho > .72 && abs(vPatrullaP.x - uPatrullaRotulo.x) < 1.10) {
          float lectura = (vPatrullaP.x - uPatrullaRotulo.x) * sign(vPatrullaP.z) / uPatrullaRotulo.w;
          float altura = (vPatrullaP.y - uPatrullaRotulo.y) / uPatrullaRotulo.z;
          vec4 nombre = tintaPatrulla(vec2((lectura + .086) / .83 + .5, altura + .5), uPatrullaPalabra);
          vec4 bandera = tintaPatrulla(vec2((lectura - .419) / .15 + .5, altura / .56 + .5), uPatrullaBandera);
          librea = mix(mix(librea, uPatrullaVerde, nombre.a), bandera.rgb, bandera.a);
        }
        diffuseColor.rgb *= librea;
        #include <map_fragment>`);
  };
  material.customProgramCacheKey = () => clave + '|librea-patrulla';
}
