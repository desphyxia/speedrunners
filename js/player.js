'use strict';
const RUN = 330, JUMP_V = 640, AIR_JUMP_V = 560, WJ_X = 370, WJ_Y = 600;
const PW = 14, STAND_H = 34, SLIDE_H = 18, CRAWL = 110;
const HOOK_RANGE = 340, CEIL_HOOK_RANGE = 300, ROPE_MIN = 40, ROPE_MAX = 380, BOOST_V = 640;
const G_HOLD = 1900, G_FALL = 3000, MAX_FALL = 950;
const STEP_UP = 9; // px: small ledges are stepped up automatically

const CHARACTERS = [
  { name: 'VOLT', color: '#36e2ff', color2: '#1f6bff' },
  { name: 'EMBER', color: '#ff9a2e', color2: '#ff2d6a' },
];

class Player {
  constructor(idx, src) {
    const d = CHARACTERS[idx];
    this.idx = idx; this.src = src;
    this.name = d.name; this.color = d.color; this.color2 = d.color2;
    this.w = PW;
    this.spawn(0, 0);
  }
  spawn(x, y) {
    this.x = x; this.y = y; this.h = STAND_H; this.vx = 0; this.vy = 0;
    this.onGround = false; this.sliding = false; this.hook = null; this.ropeLen = 0; this.aim = null;
    this.stun = 0; this.turbo = 0; this.invuln = 0; this.coyote = 0; this.jumpBuf = 0;
    this.wall = 0; this.facing = 1; this.alive = true; this.runPhase = 0; this.trail = [];
    this.item = null; this.airT = 0; this.airJumps = 1; this.wallJumpT = 9; this.hookLock = false;
    this.lap = 0; this.lastDist = 0; this.progress = 0;
  }
  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  hits(level, x, y, w, h) {
    const x0 = Math.floor(x / T), x1 = Math.floor((x + w - 0.01) / T);
    const y0 = Math.floor(y / T), y1 = Math.floor((y + h - 0.01) / T);
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++)
        if (level.get(cx, cy) !== EMPTY) return true;
    return false;
  }
  tryStand(level) {
    if (!this.sliding) return true;
    const ny = this.y - (STAND_H - SLIDE_H);
    if (this.hits(level, this.x, ny, this.w, STAND_H)) return false;
    this.y = ny; this.h = STAND_H; this.sliding = false;
    return true;
  }
  wallContact(level) {
    if (this.hits(level, this.x + this.w, this.y + 4, 2, this.h - 8)) return 1;
    if (this.hits(level, this.x - 2, this.y + 4, 2, this.h - 8)) return -1;
    return 0;
  }
  releaseHook() {
    if (!this.hook) return;
    this.hook = null;
    if (Math.abs(this.vx) > 100) this.vx *= 1.06;
  }

  moveX(level, dx, game) {
    if (dx === 0) return;
    this.x += dx;
    const y0 = Math.floor(this.y / T), y1 = Math.floor((this.y + this.h - 0.01) / T);
    const c = dx > 0 ? Math.floor((this.x + this.w - 0.01) / T) : Math.floor(this.x / T);
    const fast = Math.abs(this.vx) > 270;
    let smashed = false, blockTop = null;
    for (let r = y0; r <= y1; r++) {
      const t = level.get(c, r);
      if (t === EMPTY) continue;
      if (t === CRATE && fast) { game.breakCrate(c, r); smashed = true; continue; }
      if (blockTop === null) blockTop = r * T;
    }
    if (blockTop !== null) {
      // Step up small ledges (only the feet are blocked and there's room above).
      const rise = this.y + this.h - blockTop;
      if (this.onGround && rise > 0 && rise <= STEP_UP && !this.hits(level, this.x, blockTop - this.h, this.w, this.h)) {
        this.y = blockTop - this.h;
        return;
      }
      this.x = dx > 0 ? c * T - this.w : (c + 1) * T;
      this.vx = 0;
      return;
    }
    if (smashed) { this.vx *= 0.45; game.shake(4); }
  }
  moveY(level, dy) {
    if (dy === 0) return false;
    this.y += dy;
    const x0 = Math.floor(this.x / T), x1 = Math.floor((this.x + this.w - 0.01) / T);
    const r = dy > 0 ? Math.floor((this.y + this.h - 0.01) / T) : Math.floor(this.y / T);
    for (let c = x0; c <= x1; c++) {
      if (level.get(c, r) === EMPTY) continue;
      if (dy > 0) { this.y = r * T - this.h; this.vy = 0; return true; }
      this.y = (r + 1) * T; this.vy = Math.max(this.vy, 0);
      return false;
    }
    return false;
  }

  attachHook(target, game) {
    this.hook = target;
    this.ropeLen = clamp(Math.hypot(this.cx - target.x, this.cy - target.y), ROPE_MIN, ROPE_MAX);
    this.airJumps = 1;
    this.sliding && this.tryStand(game.level);
    game.sfx('hook');
  }

  update(dt, inp, level, game) {
    const ctrl = this.stun <= 0;
    const ix = ctrl ? inp.x : 0;
    const down = ctrl && inp.down;
    if (this.stun > 0) this.stun -= dt;
    if (this.turbo > 0) this.turbo -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    this.wallJumpT += dt;
    const maxRun = RUN * (this.turbo > 0 ? 1.4 : 1);

    if (ctrl && inp.jumpP) this.jumpBuf = 0.12; else this.jumpBuf -= dt;
    if (this.onGround) { this.coyote = 0.1; this.airT = 0; this.airJumps = 1; }
    else { this.coyote -= dt; this.airT += dt; }

    // --- slide ---
    if (this.onGround && down && !this.sliding && !this.hook) {
      this.sliding = true;
      this.y += STAND_H - SLIDE_H; this.h = SLIDE_H;
      if (Math.abs(this.vx) > 150) { this.vx *= 1.1; game.sfx('slide'); }
    }
    if (this.sliding && (!down || !this.onGround)) this.tryStand(level);

    // --- horizontal movement ---
    if (this.hook) {
      this.vx += ix * 700 * dt;
    } else if (this.sliding) {
      if (this.onGround) this.vx = approach(this.vx, 0, 230 * dt);
      if (ix && Math.abs(this.vx) < CRAWL) this.vx = ix * CRAWL;
      if (this.vx) this.facing = Math.sign(this.vx);
    } else {
      const acc = (this.onGround ? 1800 : 1100) * (this.turbo > 0 ? 1.4 : 1);
      if (ix) {
        if (this.vx * ix < 0) this.vx += ix * (this.onGround ? 3200 : 1500) * dt;
        else if (Math.abs(this.vx) < maxRun) this.vx = ix > 0 ? Math.min(this.vx + acc * dt, maxRun) : Math.max(this.vx - acc * dt, -maxRun);
        else this.vx = approach(this.vx, ix * maxRun, (this.onGround ? 450 : 110) * dt);
        this.facing = ix;
      } else {
        this.vx = approach(this.vx, 0, (this.onGround ? 2200 : 260) * dt);
      }
    }

    // --- jumping ---
    // Ground (or just left it) -> normal jump. In the air, touching a wall -> wall jump,
    // but only once properly airborne: not on/near the floor, and not while still
    // rising fast from a jump (pressing again then is a double jump, straight up).
    // Otherwise -> double jump.
    if (this.jumpBuf > 0) {
      const w = this.wallContact(level);
      const nearFloor = this.hits(level, this.x, this.y + this.h, this.w, 6);
      const canWallJump = w && !this.onGround && !nearFloor && this.airT > 0.1 && (this.vy > -250 || this.wallJumpT < 0.45);
      if (this.hook) {
        this.releaseHook();
        this.hookLock = true;
        this.vy = Math.min(this.vy, -480);
        this.jumpBuf = 0;
        game.sfx('jump');
      } else if (this.onGround || this.coyote > 0) {
        if (this.tryStand(level)) {
          this.vy = -JUMP_V; this.onGround = false; this.coyote = 0; this.jumpBuf = 0;
          game.sfx('jump'); game.dust(this.cx, this.y + this.h, 5);
        }
      } else if (canWallJump) {
        this.vx = -w * WJ_X; this.vy = -WJ_Y; this.facing = -w; this.jumpBuf = 0;
        this.wallJumpT = 0; this.airJumps = 1;
        game.sfx('wallJump'); game.dust(w > 0 ? this.x + this.w : this.x, this.cy, 4);
      } else if (this.airJumps > 0) {
        this.airJumps--;
        this.vy = -AIR_JUMP_V; this.jumpBuf = 0;
        if (ix) this.vx = ix * Math.max(Math.abs(this.vx), RUN * 0.8);
        game.sfx('doubleJump'); game.ring(this.cx, this.y + this.h, this.color);
      }
    }

    // --- gravity / wall slide ---
    this.vy += (this.vy < 0 && ctrl && inp.jump ? G_HOLD : G_FALL) * dt;
    this.wall = this.onGround ? 0 : this.wallContact(level);
    if (this.wall && ix === this.wall && this.vy > 140 && !this.hook) {
      this.vy = 140;
      if (Math.random() < 0.3) game.dust(this.wall > 0 ? this.x + this.w : this.x, this.y + 6, 1);
    }
    if (this.vy > MAX_FALL) this.vy = MAX_FALL;

    // --- grappling hook: hold the button and it grabs the first ring or ceiling in reach ---
    if (!inp.hook) this.hookLock = false;
    this.aim = this.hook ? null : game.findHookTarget(this, ctrl && inp.up);
    if (ctrl && inp.hook && !this.hook && !this.hookLock && this.aim) this.attachHook(this.aim, game);
    if (this.hook && (!inp.hook || !ctrl)) this.releaseHook();
    if (this.hook) {
      // ↑ reels in, ↓ lets out; it also pulls in slowly by itself
      const reel = ctrl && inp.up ? 300 : ctrl && inp.down ? -160 : 70;
      this.ropeLen = clamp(this.ropeLen - reel * dt, ROPE_MIN, ROPE_MAX);
    }

    // --- integrate with collisions (sub-stepped) ---
    const wasGround = this.onGround, fallSpeed = this.vy;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(this.vx), Math.abs(this.vy)) * dt / 6));
    let landed = false;
    for (let i = 0; i < steps; i++) {
      this.moveX(level, this.vx * dt / steps, game);
      if (this.moveY(level, this.vy * dt / steps)) landed = true;
    }
    this.onGround = landed || (this.vy >= 0 && this.hits(level, this.x, this.y + this.h, this.w, 1));

    // rope constraint: keep within rope length, remove outward velocity
    if (this.hook) {
      const dx = this.cx - this.hook.x, dy = this.cy - this.hook.y, d = Math.hypot(dx, dy);
      if (d > this.ropeLen) {
        const nx = dx / d, ny = dy / d;
        const tx = this.hook.x + nx * this.ropeLen - this.w / 2, ty = this.hook.y + ny * this.ropeLen - this.h / 2;
        const ddx = tx - this.x, ddy = ty - this.y, n = Math.max(1, Math.ceil(Math.max(Math.abs(ddx), Math.abs(ddy)) / 6));
        for (let i = 0; i < n; i++) {
          this.moveX(level, ddx / n, game);
          if (this.moveY(level, ddy / n)) this.onGround = true;
        }
        const vr = this.vx * nx + this.vy * ny;
        if (vr > 0) { this.vx -= vr * nx; this.vy -= vr * ny; }
      }
    }

    if (this.onGround && !wasGround && fallSpeed > 450) { game.dust(this.cx, this.y + this.h, 6); game.sfx('land'); }

    // boost pads
    if (this.onGround) {
      const r = Math.floor((this.y + this.h + 1) / T);
      const a = level.get(Math.floor(this.x / T), r), b = level.get(Math.floor((this.x + this.w - 0.01) / T), r);
      const pad = isBoost(a) ? a : isBoost(b) ? b : 0;
      if (pad) {
        const dir = pad === BOOST_R ? 1 : -1;
        if (this.vx * dir < BOOST_V) {
          this.vx = dir * BOOST_V; this.facing = dir;
          game.sfx('boost'); game.sparks(this.cx, this.y + this.h, '#ffe14d', 10);
        }
      }
    }

    if (this.onGround && !this.sliding) this.runPhase += Math.abs(this.vx) * dt * 0.045;
    else if (!this.onGround) this.runPhase += dt * 6;

    if (ctrl && inp.itemP && this.item) game.useItem(this);
  }
}
