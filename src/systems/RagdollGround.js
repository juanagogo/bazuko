import { Body, ConvexPolyhedron, Heightfield, Plane, Quaternion, Vec3 } from 'cannon-es';

const cell = .5, radius = 7, centerStep = 3;
const contactTravel = .01, deckMargin = .18, maxContactSteps = 6;
const groundContext = { grounded: false };
const deckLayer = { layer: 'viaduct' };
const up = new Quaternion().setFromEuler(-Math.PI / 2, 0, 0);
// Cannon eleva Z local. Los dos ejes de su cuadrícula siguen Z y X del mundo,
// conservando la diagonal de los triángulos del terreno del lago.
const terrainRotation = new Quaternion(-.5, -.5, -.5, .5);
const deckFaces = [[0, 2, 1], [3, 4, 5], [2, 0, 3, 5], [1, 2, 5, 4], [0, 1, 4, 3]];
const solid = () => new Body({ mass: 0, collisionFilterGroup: 1, collisionFilterMask: 2 });

/** Terreno local de la caída. La calle inferior y las dos caras de cada losa existen al mismo tiempo. */
export class RagdollGround {
  constructor(world, player) {
    this.world = world;
    this.district = player.game?.world?.active;
    this.base = player.groundSurface?.height ?? player.position.y;
    this.support = { from: { x: 0, y: 0, z: 0 }, grounded: false, surface: deckLayer };
    this.deck = new Map();
    this.cx = this.cz = Infinity;
    this.update(player.position);
  }

  height(x, z) {
    const d = this.district;
    return d?.getPlayerGroundSurface?.(x, z, groundContext)?.height
      ?? d?.getMovementGroundHeight?.(x, z, this.base) ?? d?.getGroundHeight?.(x, z) ?? this.base;
  }

  beneath(pelvis) {
    const from = this.support.from;
    from.x = pelvis.x; from.y = pelvis.y; from.z = pelvis.z;
    return this.district?.getPlayerGroundSurface?.(from.x, from.z, this.support)
      ?? { height: this.height(from.x, from.z), layer: 'ground' };
  }

  /** Al aproximarse a la cara inferior, el extremo de una pieza también sube por el giro del cuerpo. */
  deckContactSteps(parts, dt) {
    if (!this.deck.size || this.beneath(parts[0].body.position).ceilingY == null) return 1;
    let steps = 1;
    for (const { body } of parts) {
      const radius = body.boundingRadius;
      const travel = dt * (body.velocity.y + radius * body.angularVelocity.length());
      if (travel <= steps * contactTravel) continue;
      const underside = this.beneath(body.position).ceilingY;
      if (underside == null || underside - body.position.y - radius >= deckMargin + travel) continue;
      steps = Math.min(maxContactSteps, Math.ceil(travel / contactTravel));
      if (steps === maxContactSteps) break;
    }
    return steps;
  }

  update(point) {
    if (Math.abs(point.x - this.cx) < centerStep && Math.abs(point.z - this.cz) < centerStep) return;
    const cx = this.cx = Math.round(point.x / cell) * cell, cz = this.cz = Math.round(point.z / cell) * cell;
    const x0 = cx - radius, z0 = cz - radius, x1 = cx + radius, z1 = cz + radius;
    let data, low = this.base, high = this.base;
    if (this.district) {
      data = [];
      low = Infinity; high = -Infinity;
      for (let z = z0; z <= z1; z += cell) {
        const row = [];
        for (let x = x0; x <= x1; x += cell) {
          const h = this.height(x, z);
          row.push(h); low = Math.min(low, h); high = Math.max(high, h);
        }
        data.push(row);
      }
    }
    if (!(low === high && low === this.planeY)) {
      if (this.floor) this.world.removeBody(this.floor);
      this.floor = solid();
      this.planeY = low === high ? low : null;
      if (low === high) {
        this.floor.addShape(new Plane());
        this.floor.position.y = low;
        this.floor.quaternion.copy(up);
      } else {
        this.floor.addShape(new Heightfield(data, { elementSize: cell, minValue: low, maxValue: high }));
        this.floor.position.set(x0, 0, z0);
        this.floor.quaternion.copy(terrainRotation);
      }
      this.world.addBody(this.floor);
    }

    const triangles = this.district?.getFallDeckTriangles?.(x0, z0, x1, z1);
    if (!triangles) return;
    for (const [triangle, body] of this.deck) if (!triangles.has(triangle)) {
      this.world.removeBody(body);
      this.deck.delete(triangle);
    }
    for (const triangle of triangles) {
      if (this.deck.has(triangle)) continue;
      const { p, q, r, thickness } = triangle;
      const body = solid();
      const x = (p.x + q.x + r.x) / 3, y = (p.y + q.y + r.y) / 3 - thickness / 2, z = (p.z + q.z + r.z) / 3;
      body.position.set(x, y, z);
      const vertices = [];
      for (const depth of [0, thickness]) for (const v of [p, q, r]) vertices.push(new Vec3(v.x - x, v.y - y - depth, v.z - z));
      body.addShape(new ConvexPolyhedron({ vertices, faces: deckFaces }));
      this.world.addBody(body);
      this.deck.set(triangle, body);
    }
  }
}
