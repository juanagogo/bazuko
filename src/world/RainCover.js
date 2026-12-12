import * as THREE from 'three';
import { withVisualRandom } from './bogota/VisualRandom.js';

const CELL = .25;

// La textura es conservadora para que no llueva por los cantos. Para una
// cabeza o un pie sí importa de qué lado del canto queda el punto exacto.
// Solo hay entradas donde hay cubierta. Se guarda la proyección de las caras,
// sin referencias a mallas que luego el distrito fusiona y libera.
class RainFaces {
  constructor(step) {
    this.step = step;
    this.cells = new Map();
    this.coefficients = [];
  }

  add(a, b, c, abx, abz, acx, acz, area) {
    const x0 = Math.floor(Math.min(a.x, b.x, c.x) / this.step);
    const x1 = Math.floor(Math.max(a.x, b.x, c.x) / this.step);
    const z0 = Math.floor(Math.min(a.z, b.z, c.z) / this.step);
    const z1 = Math.floor(Math.max(a.z, b.z, c.z) / this.step);
    // Inversa de la proyección XZ para interpolar Y en coordenadas baricéntricas.
    const ux = acz / area, uz = -acx / area, vx = -abz / area, vz = abx / area;
    // El viaducto cruza cientos de celdas con una sola cara. Guardarla una vez.
    const offset = this.coefficients.length;
    this.coefficients.push(a.x, a.z, a.y, ux, uz, vx, vz, b.y - a.y, c.y - a.y);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const id = x * 65536 + z;
      let offsets = this.cells.get(id);
      if (!offsets) this.cells.set(id, offsets = []);
      offsets.push(offset);
    }
  }

  above(x, z, y) {
    const offsets = this.cells.get(Math.floor(x / this.step) * 65536 + Math.floor(z / this.step));
    if (!offsets) return false;
    const f = this.coefficients;
    for (let j = 0; j < offsets.length; j++) {
      const i = offsets[j];
      const dx = x - f[i], dz = z - f[i + 1];
      const u = f[i + 3] * dx + f[i + 4] * dz;
      if (u < -1e-7 || u > 1.0000001) continue;
      const v = f[i + 5] * dx + f[i + 6] * dz;
      if (v >= -1e-7 && u + v <= 1.0000001 && f[i + 2] + u * f[i + 7] + v * f[i + 8] > y) return true;
    }
    return false;
  }
}

export const RAIN_COVER_GLSL = /* glsl */ `
  uniform sampler2D uRainCoverMap;
  uniform vec4 uRainCoverRect;
  uniform float uRainCoverHeight;

  float rainCoverAt(vec2 world) {
    if (uRainCoverHeight <= 0.0) return -1000.0;
    vec2 uv = (world - uRainCoverRect.xy) * uRainCoverRect.zw;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return -1000.0;
    float height = texture2D(uRainCoverMap, uv).r;
    return height > 0.0 ? height * uRainCoverHeight : -1000.0;
  }
`;

function rasterizeCover(data, grid, a, b, c) {
  const abx = b.x - a.x, abz = b.z - a.z;
  const acx = c.x - a.x, acz = c.z - a.z;
  const area = abx * acz - abz * acx;
  if (Math.abs(area) < 1e-8) return; // Las paredes verticales no cortan la caída.
  grid.faces.add(a, b, c, abx, abz, acx, acz, area);

  const loX = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - grid.x) / CELL));
  const hiX = Math.min(grid.width - 1, Math.ceil((Math.max(a.x, b.x, c.x) - grid.x) / CELL) - 1);
  const loZ = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - grid.z) / CELL));
  const hiZ = Math.min(grid.depth - 1, Math.ceil((Math.max(a.z, b.z, c.z) - grid.z) / CELL) - 1);
  // En el borde curvo cuenta la celda entera: si solo se usa su centro, pasa agua por el canto.
  const halfCell = (CELL * .5 - 1e-6) / Math.abs(area);
  const padU = halfCell * (Math.abs(acx) + Math.abs(acz));
  const padV = halfCell * (Math.abs(abx) + Math.abs(abz));
  const padW = halfCell * (Math.abs(acx - abx) + Math.abs(acz - abz));
  const minY = Math.min(a.y, b.y, c.y), maxY = Math.max(a.y, b.y, c.y);
  for (let z = loZ; z <= hiZ; z++) {
    const dz = grid.z + (z + .5) * CELL - a.z;
    for (let x = loX; x <= hiX; x++) {
      const dx = grid.x + (x + .5) * CELL - a.x;
      const u = (dx * acz - dz * acx) / area, v = (abx * dz - abz * dx) / area;
      if (u < -padU || v < -padV || u + v > 1 + padW) continue;
      const y = THREE.MathUtils.clamp(a.y + (b.y - a.y) * u + (c.y - a.y) * v, minY, maxY);
      if (y <= 0) continue;
      const pixel = z * grid.width + x;
      const value = Math.min(255, Math.max(1, Math.round(y / grid.metersPerByte)));
      if (grid.patch) grid.patch.set(pixel, Math.max(grid.patch.get(pixel) ?? 0, value));
      else data[pixel] = Math.max(data[pixel], value);
    }
  }
}

// Una malla compartida puede contener también bombillos, paredes, carteles o
// cuerdas. rainRanges indica solo los índices [inicio, fin) de la chapa o tela.
function projectMesh(data, grid, mesh, minY = null) {
  const { geometry, matrixWorld } = mesh;
  const { position } = geometry.attributes, { index } = geometry;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ranges = geometry.userData.rainRanges ?? [[0, index?.count ?? position.count]];
  for (const [start, end] of ranges) {
    for (let i = start; i < end; i += 3) {
      a.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrixWorld);
      b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(matrixWorld);
      c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(matrixWorld);
      if (minY !== null && Math.max(a.y, b.y, c.y) < minY) continue;
      rasterizeCover(data, grid, a, b, c);
    }
  }
}

const hasCover = mesh => mesh.geometry?.attributes.position && (mesh.userData.rainCover || mesh.geometry.userData.rainRanges);

/** Cuadrícula de las caras reales de cubierta. El último argumento opcional contiene los cuadriláteros de las lonas en coordenadas de mundo. */
export function buildRainCover(...roots) {
  const awnings = Array.isArray(roots.at(-1)) ? roots.pop() : [];
  const surfaces = [];
  const bounds = new THREE.Box3(), local = new THREE.Box3();
  for (const corners of awnings) for (const point of corners) bounds.expandByPoint(point);
  for (const root of roots) root.traverse(mesh => {
    if (!hasCover(mesh)) return;
    mesh.updateWorldMatrix(true, false);
    const { geometry } = mesh;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    bounds.union(local.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
    surfaces.push(mesh);
  });
  if (bounds.isEmpty()) return null;

  const x = Math.floor(bounds.min.x / CELL) * CELL, z = Math.floor(bounds.min.z / CELL) * CELL;
  const width = Math.max(1, Math.ceil((bounds.max.x - x) / CELL));
  const depth = Math.max(1, Math.ceil((bounds.max.z - z) / CELL));
  const maxHeight = Math.max(1, Math.ceil(bounds.max.y));
  const metersPerByte = maxHeight / 255;
  const grid = { x, z, width, depth, metersPerByte, faces: new RainFaces(2) };
  const data = new Uint8Array(width * depth);
  for (const [frontLeft, frontRight, backRight, backLeft] of awnings) {
    rasterizeCover(data, grid, frontLeft, frontRight, backRight);
    rasterizeCover(data, grid, frontLeft, backRight, backLeft);
  }
  for (const mesh of surfaces) projectMesh(data, grid, mesh);

  const texture = withVisualRandom(() => new THREE.DataTexture(data, width, depth, THREE.RedFormat));
  texture.name = 'Altura de las cubiertas contra lluvia';
  texture.needsUpdate = true;
  // Los puestos se montan después de la ciudad y el cambuche cambia al
  // construir. Solo se reserva copia de los píxeles afectados por esas piezas.
  const overlays = new Set(), original = new Map();
  const repaint = () => {
    for (const [pixel, value] of original) data[pixel] = value;
    original.clear();
    for (const { patch } of overlays) for (const [pixel, value] of patch) {
      if (!original.has(pixel)) original.set(pixel, data[pixel]);
      data[pixel] = Math.max(data[pixel], value);
    }
    texture.needsUpdate = true;
  };
  return {
    texture, maxHeight, metersPerByte,
    rect: new THREE.Vector4(x, z, 1 / (width * CELL), 1 / (depth * CELL)),
    heightAt(px, pz) {
      const ix = Math.floor((px - x) / CELL), iz = Math.floor((pz - z) / CELL);
      if (ix < 0 || ix >= width || iz < 0 || iz >= depth) return null;
      const byte = data[iz * width + ix];
      return byte ? byte * metersPerByte : null;
    },
    coversPoint(px, py, pz) {
      if (grid.faces.above(px, pz, py)) return true;
      for (const layer of overlays) if (layer.faces.above(px, pz, py)) return true;
      return false;
    },
    /** Añade superficies pequeñas a la textura existente hasta que se retire la pieza. */
    attach(objects, scan = null, minY = null) {
      const layer = { ...grid, patch: new Map(), faces: new RainFaces(CELL) };
      for (const root of objects) root?.traverse(mesh => {
        if (!hasCover(mesh)) return;
        mesh.updateWorldMatrix(true, false);
        projectMesh(data, layer, mesh);
      });
      scan?.traverse(mesh => {
        if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
        mesh.updateWorldMatrix(true, false);
        projectMesh(data, layer, mesh, minY);
      });
      if (!layer.patch.size) return null;
      overlays.add(layer);
      repaint();
      return () => { if (overlays.delete(layer)) repaint(); };
    },
    dispose() {
      overlays.clear();
      original.clear();
      grid.faces.cells.clear();
      grid.faces.coefficients.length = 0;
      texture.dispose();
    }
  };
}
