import * as THREE from 'three';

/**
 * Relieve firmado a partir de las normales en reposo. Positivo en la cresta
 * de un pliegue, negativo en la cuenca del ojo o entre los dedos. Una pasada
 * por pieza de catálogo, un byte por vértice y ningún muestreo de textura.
 */
export function markSurfaceRelief(geometry) {
  const { index, attributes: { position, normal, streetRelief } } = geometry;
  if (streetRelief || !position || !normal || !index) return;
  const sum = new Float32Array(position.count), count = new Uint16Array(position.count);
  const edge = (i, j) => {
    const dx = position.getX(i) - position.getX(j);
    const dy = position.getY(i) - position.getY(j);
    const dz = position.getZ(i) - position.getZ(j);
    // El cambio de normal a lo largo de la arista da su curvatura. Las aristas
    // largas del cuerpo lejano pesan menos para no dibujar sus grandes triángulos.
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (length < .00001) return;
    const change = dx * (normal.getX(i) - normal.getX(j)) +
      dy * (normal.getY(i) - normal.getY(j)) + dz * (normal.getZ(i) - normal.getZ(j));
    const slope = THREE.MathUtils.clamp(change / (length * (1 + length * 35)), -.62, .62);
    sum[i] += slope;
    sum[j] += slope;
    count[i]++;
    count[j]++;
  };
  for (let k = 0; k < index.count; k += 3) {
    const a = index.getX(k), b = index.getX(k + 1), c = index.getX(k + 2);
    edge(a, b);
    edge(b, c);
    edge(c, a);
  }
  const relief = new Int8Array(position.count);
  for (let i = 0; i < relief.length; i++) {
    relief[i] = Math.round(127 * THREE.MathUtils.clamp(3.5 * sum[i] / (count[i] || 1), -1, 1));
  }
  geometry.setAttribute('streetRelief', new THREE.BufferAttribute(relief, 1, true));
}
