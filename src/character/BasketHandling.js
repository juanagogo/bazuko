import { Quaternion, Vector3 } from 'three';
import { BASKET_GRIP_HEIGHT, BASKET_GRIP_X, createFavorBasket } from './favorBasket.js';

const CONTACT = .48, DURATION = .96, STEP = .33, RELEASE = .23;
const ease = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};
const busy = p => p.isStunned || p.isSwimming || !p.isGrounded || p.atWheel || p.ridingBike
  || p.hasCart || p.sorting || p.attack || p.action || p.stats?.salud <= 0;

export class BasketHandling {
  constructor(player) {
    this.player = player;
    this.carrying = false;
    this.gesture = null;
    this.release = null;
    this.prop = null;
    this.parentQ = new Quaternion();
    this.center = new Vector3();
    this.contact = { left: new Vector3(), right: new Vector3(), yaw: 0, weight: 1, lean: 0, basket: true };
  }

  setCarry(carrying) {
    if (!this.transferring) this.interrupt();
    this.carrying = !!carrying;
    if (!this.carrying && this.prop) this.prop.visible = false;
    if (this.carrying && !this.transferring) this.update(0);
  }

  start(kind, anchor, onContact, yaw) {
    const p = this.player;
    if (this.gesture || this.release || busy(p) || !anchor?.isVector3 || typeof onContact !== 'function') return false;
    if (kind !== (this.carrying ? 'dropoff' : 'pickup')) return false;
    if (!Number.isFinite(yaw)) yaw = Math.atan2(anchor.x - p.position.x, anchor.z - p.position.z);
    this.gesture = {
      kind, anchor: anchor.clone(), yaw, onContact, approaching: true, walkTime: 0, elapsed: 0, touched: false,
      feet: new Vector3(anchor.x - Math.sin(yaw) * STEP, p.position.y, anchor.z - Math.cos(yaw) * STEP)
    };
    p.velocity?.set(0, 0, 0);
    p._faceYaw = yaw;
    return true;
  }

  interrupt() {
    if (this.gesture && this.player._faceYaw === this.gesture.yaw) this.player._faceYaw = null;
    this.gesture = null;
    this.release = null;
    this.player.character?.clearHandContact?.();
    if (this.prop) this.prop.visible = false;
  }

  /** Ofrece un paso al resolvedor habitual de colisiones. Teclado, golpe o un obstáculo devuelven el control. */
  approach(dt, delta, inputMoving) {
    const g = this.gesture;
    if (!g) return;
    const p = this.player;
    if (busy(p)) { this.interrupt(); return; }
    if (inputMoving) {
      // Se puede empezar a caminar sin que las manos vuelvan de golpe al vaivén de los brazos.
      if (!g.approaching && g.elapsed > 0) this.release = {
        center: this.center.clone(), yaw: this.contact.yaw,
        weight: this.contact.weight, lean: this.contact.lean, elapsed: 0
      };
      this.gesture = null;
      p._faceYaw = null;
      return;
    }
    if (!g.approaching) return;
    const dx = g.feet.x - p.position.x, dz = g.feet.z - p.position.z, distance = Math.hypot(dx, dz);
    g.walkTime += dt;
    if (distance < .025) { g.approaching = false; return; }
    if (g.walkTime > 2) { this.interrupt(); return; }
    const fraction = Math.min(1, 1.7 * dt / distance);
    delta.set(dx * fraction, 0, dz * fraction);
    p._faceYaw = g.yaw;
  }

  update(dt) {
    const p = this.player, g = this.gesture;
    if (!g && !this.release && !this.carrying) return;
    if (busy(p)) { this.interrupt(); return; }
    if (!p.character.carryGripCenter?.(this.center)) return;
    const pose = this.contact;
    pose.yaw = p.root.rotation.y;
    pose.weight = 1;
    pose.lean = -.09;
    if (g && !g.approaching) {
      g.elapsed += dt;
      if (!g.touched && g.elapsed >= CONTACT) {
        // Se dibuja al menos un cuadro en el punto de intercambio incluso con FPS bajos.
        g.elapsed = CONTACT;
        g.touched = true;
        this.transferring = true;
        try {
          if (g.onContact() !== false) this.carrying = g.kind === 'pickup';
        } finally {
          this.transferring = false;
        }
        if (this.carrying !== (g.kind === 'pickup')) { this.interrupt(); return; }
      }
      const pickup = g.kind === 'pickup';
      const travel = pickup ? 1 - ease((g.elapsed - CONTACT - .04) / .40) : ease(g.elapsed / (CONTACT - .05));
      pose.yaw += Math.atan2(Math.sin(g.yaw - pose.yaw), Math.cos(g.yaw - pose.yaw)) * travel;
      pose.weight = pickup ? ease(g.elapsed / (CONTACT - .05)) : 1 - ease((g.elapsed - CONTACT - .04) / .40);
      pose.lean += .49 * travel;
      this.center.lerp(g.anchor, travel);
      this.center.y += .074 * Math.sin(Math.PI * travel);
      if (g.elapsed >= DURATION) this.gesture = null;
    } else if (this.release) {
      const r = this.release;
      r.elapsed += dt;
      const blend = ease(r.elapsed / RELEASE);
      this.center.lerp(r.center, 1 - blend);
      pose.yaw = r.yaw + Math.atan2(Math.sin(pose.yaw - r.yaw), Math.cos(pose.yaw - r.yaw)) * blend;
      pose.weight = r.weight * (1 - blend) + (this.carrying ? blend : 0);
      pose.lean = r.lean * (1 - blend) + pose.lean * blend;
      if (r.elapsed >= RELEASE) this.release = null;
    } else if (!this.carrying) return;
    const x = Math.cos(pose.yaw) * BASKET_GRIP_X, z = -Math.sin(pose.yaw) * BASKET_GRIP_X;
    pose.left.copy(this.center); pose.left.x += x; pose.left.z += z;
    pose.right.copy(this.center); pose.right.x -= x; pose.right.z -= z;
    p.character.fitHandContact?.(pose);
    if (this.carrying) {
      if (!this.prop) {
        this.prop = createFavorBasket();
        p.root.add(this.prop);
      }
      this.prop.visible = true;
      // Las asas y las manos reciben el mismo punto mundial aun si el cuerpo se inclina al girar.
      this.prop.position.copy(this.center);
      this.prop.position.y -= BASKET_GRIP_HEIGHT;
      p.root.worldToLocal(this.prop.position);
      this.prop.rotation.set(0, pose.yaw, 0);
      this.prop.quaternion.premultiply(p.root.getWorldQuaternion(this.parentQ).invert());
    } else if (this.prop) this.prop.visible = false;
  }
}
