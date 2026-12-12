#!/bin/sh
# Desde la raíz del proyecto. El juego solo necesita el WebM ya generado.
set -eu
export ENTREGA="${ENTREGA:-work/intro}"
mkdir -p "$ENTREGA" public/intro
if [ "${1:-}" != "--codificar" ]; then
  python3 tools/intro/musica.py
  node tools/intro/fotos.mjs amanecer metro transmi lago mercado plaza buseta chato --todas --tinta
fi

# Una captura incompleta no puede reemplazar la película que ya funciona.
node --input-type=module <<'JS'
import { statSync } from 'node:fs';
import { CUADROS_INTRO } from './src/ui/planosIntro.js';
for (let i = 0; i < CUADROS_INTRO; i++) {
  const ruta = process.env.ENTREGA + '/recorrido/' + String(i).padStart(3, '0') + '.png';
  if (!statSync(ruta).size) throw new Error('Cuadro vacío en ' + ruta);
}
JS
codificar() {
  ffmpeg -hide_banner -loglevel error -y -threads 2 -filter_threads 2 -framerate 30 -i "$ENTREGA/recorrido/%03d.png" \
    -i "$ENTREGA/musica.wav" -t 26.4 -ar 48000 \
    -vf 'fade=in:d=0.18:color=0x14110c,fade=out:st=26.02:d=0.35:color=0x14110c,scale=1920:1080:out_color_matrix=bt709:flags=lanczos,format=yuv420p' \
    -colorspace bt709 -color_trc bt709 -color_primaries bt709 -g 108 -force_key_frames 2.4,6,9.6,12.6,16.2,19.8,22.2 "$@"
}
codificar -c:v libx264 -threads 4 -preset medium -crf 16 -c:a aac -b:a 192k -movflags +faststart "$ENTREGA/recorrido.mp4"
mv "$ENTREGA/recorrido.mp4" "$ENTREGA/Bazuko-Intro.mp4"
codificar -c:v libvpx-vp9 -deadline good -cpu-used 3 -row-mt 1 -tile-columns 2 -threads 4 \
  -crf 36 -b:v 4400k -c:a libopus -b:a 128k "$ENTREGA/bazuko.webm"
mv "$ENTREGA/bazuko.webm" public/intro/bazuko.webm
