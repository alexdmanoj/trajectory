/**
 * Lets the cursor knock particles about. Each one flies off with the speed it was hit at, falls, bounces on the floor and
 * the walls, and is then pulled back to where it belongs, a little past it and back.
 */
export interface Knock {
  /** Where the cursor was at the last step and where it is now, px. */
  fromX: number; fromY: number; x: number; y: number;
}
export interface Room { left: number; right: number; floor: number }

const GRAVITY = 1500, PULL = 130, TOP_SPEED = 950, FLOOR = 0.58, WALL = 0.7;
/** How wide the cursor hits, px: a still one touches nothing, so the picture comes back together under it. */
export const hitRadius = (speed: number) => (speed < 25 ? 0 : Math.min(38, 9 + speed * 0.035));

export class Bounce {
  /** How far each particle is from its place: x, y pairs, px. */
  off = new Float32Array(0);
  private vel = new Float32Array(0);
  /** Seconds each one still flies freely before it is pulled home. */
  private free = new Float32Array(0);
  /** True while anything is away from its place. */
  busy = false;

  /** For a picture of `n` particles. What is in the air stays there: particle i of n is the same spot as particle j of m at the same fraction. */
  fit(n: number) {
    const m = this.free.length;
    if (n === m) return;
    const { off, vel, free } = this;
    this.off = new Float32Array(n * 2); this.vel = new Float32Array(n * 2); this.free = new Float32Array(n);
    if (!this.busy || !m) return;
    for (let i = 0; i < n; i++) {
      const j = Math.floor((i * m) / n);
      this.off[i * 2] = off[j * 2]!; this.off[i * 2 + 1] = off[j * 2 + 1]!; this.vel[i * 2] = vel[j * 2]!; this.vel[i * 2 + 1] = vel[j * 2 + 1]!; this.free[i] = free[j]!;
    }
  }

  clear() { if (!this.busy) return; this.off.fill(0); this.vel.fill(0); this.free.fill(0); this.busy = false; }

  /** One frame. `home` is where the particles belong; leave out `knock` when the cursor can't touch them. */
  step(dt: number, home: Float32Array, room: Room, knock?: Knock) {
    const { off, vel, free } = this, n = free.length;
    const mx = knock ? knock.x - knock.fromX : 0, my = knock ? knock.y - knock.fromY : 0, far2 = mx * mx + my * my;
    const speed = Math.sqrt(far2) / dt, r = knock ? hitRadius(speed) : 0, slow = Math.min(1, TOP_SPEED / Math.max(speed, 1));
    const cx = (mx / dt) * slow, cy = (my / dt) * slow; // the cursor's speed, within reason
    if (!r && !this.busy) return;
    const drag = Math.exp(-0.7 * dt), settle = Math.exp(-7.5 * dt);
    let busy = false;
    for (let i = 0; i < n; i++) {
      const ix = i * 2, iy = ix + 1, hx = home[ix]!, hy = home[iy]!;
      let ox = off[ix]!, oy = off[iy]!, vx = vel[ix]!, vy = vel[iy]!, f = free[i]!;
      if (r) {
        // the nearest the cursor came on its way here, so a quick flick doesn't jump over anything
        const px = hx + ox - knock!.fromX, py = hy + oy - knock!.fromY, u = far2 ? Math.min(1, Math.max(0, (px * mx + py * my) / far2)) : 1;
        const dx = px - mx * u, dy = py - my * u, d2 = dx * dx + dy * dy, own = (i * 0.61803398875) % 1, reach = r * (0.45 + 0.55 * own);
        if (d2 < reach * reach) {
          const d = Math.sqrt(d2) || 0.01, nx = dx / d, ny = dy / d, into = (vx - cx) * nx + (vy - cy) * ny;
          if (into < 0 || !f) {
            // bounced off the cursor, each a little differently so they scatter instead of moving as a block
            const other = (i * 0.7548776662) % 1, kick = 0.35 + 0.75 * other, turn = (own - 0.5) * 1.1, c = Math.cos(turn), s = Math.sin(turn);
            const bx = cx * 0.55 + nx * (60 + Math.abs(into) * 0.6), by = cy * 0.55 + ny * (60 + Math.abs(into) * 0.6);
            vx = (bx * c - by * s) * kick; vy = (bx * s + by * c) * kick;
            const v = Math.hypot(vx, vy); if (v > TOP_SPEED) { vx *= TOP_SPEED / v; vy *= TOP_SPEED / v; }
            f = 0.45 + 0.75 * other;
          }
        }
      }
      if (!f && !ox && !oy && !vx && !vy) continue;
      if (f > 0) {
        f = Math.max(0, f - dt); vx *= drag; vy = vy * drag + GRAVITY * dt;
      } else {
        vx = (vx - ox * PULL * dt) * settle; vy = (vy - oy * PULL * dt) * settle;
      }
      ox += vx * dt; oy += vy * dt;
      const floor = Math.max(room.floor, hy) - hy;
      if (oy > floor && vy > 0) { oy = floor; vy *= -FLOOR; vx *= 0.8; }
      if (hx + ox < room.left && vx < 0) { ox = room.left - hx; vx *= -WALL; } else if (hx + ox > room.right && vx > 0) { ox = room.right - hx; vx *= -WALL; }
      if (!f && Math.abs(ox) + Math.abs(oy) < 0.25 && Math.abs(vx) + Math.abs(vy) < 6) { ox = oy = vx = vy = 0; } else busy = true;
      off[ix] = ox; off[iy] = oy; vel[ix] = vx; vel[iy] = vy; free[i] = f;
    }
    this.busy = busy;
  }
}
