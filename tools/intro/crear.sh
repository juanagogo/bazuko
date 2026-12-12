#!/bin/sh
# Desde la raíz del proyecto. El juego solo necesita el WebM ya generado.
set -eu
mkdir -p work/intro public/intro
if [ "${1:-}" != "--codificar" ]; then
  python3 tools/intro/musica.py
  for plano in amanecer metro transmi lago mercado plaza buseta chato; do
    node tools/intro/fotos.mjs "$plano" --todas --tinta
  done
fi

# Una captura incompleta no puede reemplazar la película que ya funciona.
node --input-type=module <<'JS'
import { statSync } from 'node:fs';
import { CUADROS_INTRO } from './src/ui/planosIntro.js';
for (let i = 0; i < CUADROS_INTRO; i++) {
  const ruta = 'work/intro/recorrido/' + String(i).padStart(3, '0') + '.png';
  if (!statSync(ruta).size) throw new Error('Cuadro vacío en ' + ruta);
}
JS
codificar() {
  ffmpeg -hide_banner -loglevel error -y -framerate 30 -i work/intro/recorrido/%03d.png \
    -i work/intro/musica.wav -t 26.4 -ar 48000 \
    -vf 'fade=in:d=0.18:color=0x14110c,fade=out:st=26.02:d=0.35:color=0x14110c,scale=1920:1080:out_color_matrix=bt709:flags=lanczos,format=yuv420p' \
    -colorspace bt709 -color_trc bt709 -color_primaries bt709 -g 108 -force_key_frames 2.4,6,9.6,12.6,16.2,19.8,22.2 "$@"
}
codificar -c:v libx264 -preset medium -crf 16 -c:a aac -b:a 192k -movflags +faststart work/intro/recorrido.mp4
mv work/intro/recorrido.mp4 work/intro/Bazuko-Intro.mp4
codificar -c:v libvpx-vp9 -deadline good -cpu-used 3 -row-mt 1 -tile-columns 2 -threads 8 \
  -crf 36 -b:v 4400k -c:a libopus -b:a 128k work/intro/bazuko.webm
mv work/intro/bazuko.webm public/intro/bazuko.webm
