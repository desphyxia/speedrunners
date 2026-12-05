'use strict';
// A race track that loops: a closed circuit carved out of solid rock.
//
//   ┌──────────── upper route (runs back, drops down) ◄───────┐
//   │                                                          │ final climb
//   ▼ descent                                                  │
//   start ► lower route (runs forward, climbs up shafts) ──────┘
//
// Everything outside the track is solid, so nobody can fall out of the level.
// Each round gets a new random layout: number and length of legs, climb
// heights, shaft types, obstacles, colours, and it may be mirrored.
// Leader / lap tracking uses `dist`: the walking distance (in tiles) from the
// start line along the track, computed with a flood fill.

class Level {
  constructor(seed) {
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.anchors = [];
    this.boxes = [];
    this.crates = [];
    this.hue = this.r(360);
    this.bgStyle = this.r(3);
    this.build();
    if (this.chance(0.5)) this.mirror();
    this.boosts = [];
    for (let y = 0; y < this.H; y++)
      for (let x = 0; x < this.W; x++)
        if (isBoost(this.g[y * this.W + x])) this.boosts.push({ x, y, t: this.g[y * this.W + x] });
    this.computeTrack();
  }

  r(n) { return Math.floor(this.rng() * n); }
  rr(a, b) { return a + this.r(b - a + 1); }
  chance(p) { return this.rng() < p; }
  pick(list) { return list[this.r(list.length)]; }

  get(cx, cy) {
    if (cx < 0 || cy < 0 || cx >= this.W || cy >= this.H) return SOLID;
    return this.g[cy * this.W + cx];
  }
  set(cx, cy, t) { if (cx >= 0 && cy >= 0 && cx < this.W && cy < this.H) this.g[cy * this.W + cx] = t; }
  fill(x0, y0, x1, y1, t = SOLID) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.set(x, y, t);
  }
  open(x0, y0, x1, y1) { this.fill(x0, y0, x1, y1, EMPTY); }
  isAir(cx, cy) { const t = this.get(cx, cy); return t === EMPTY || t === CRATE; }
  anchor(cx, cy) { this.anchors.push({ x: cx * T + T / 2, y: cy * T + T / 2 }); }
  box(cx, cy) { this.boxes.push({ x: cx * T + T / 2, y: cy * T + T / 2, cd: [0, 0] }); }
  row(z) { return this.base - z; } // floor tile row for floor height z

  // ------------------------------------------------------------ layout
  build() {
    const B = 2;     // rock border
    const BOT = 6;   // rock below the lowest floor (room for trenches)
    const GAP = 6;   // rock between the lower and the upper route
    const wd = this.rr(4, 6); // descent shaft (left) width

    // Lower route: legs going right, joined by climbing shafts.
    const nF = this.rr(2, 4);
    const fwd = [], shafts = [];
    let x = B, z = 0;
    for (let i = 0; i < nF; i++) {
      const h = this.rr(6, 8);
      const len = i === 0 ? wd + this.rr(26, 36) : this.rr(18, 34);
      fwd.push({ x0: x, x1: x + len - 1, z, h, dir: 1 });
      x += len;
      if (i < nF - 1) {
        const climb = this.rr(5, 9);
        const kind = this.pick(climb <= 8 ? ['chimney', 'ledges', 'grapple', 'stairs'] : ['ledges', 'grapple', 'stairs']);
        const w = kind === 'chimney' ? 3 : kind === 'stairs' ? this.rr(8, 10) : this.rr(6, 8);
        shafts.push({ x0: x, x1: x + w - 1, kind, lo: fwd[i], hi: null, exit: 1 });
        x += w;
        z += climb;
      }
    }
    for (let i = 0; i < shafts.length; i++) shafts[i].hi = fwd[i + 1];
    const last = fwd[fwd.length - 1];
    const finalKind = this.pick(['ledges', 'grapple', 'stairs']);
    const wR = finalKind === 'stairs' ? this.rr(8, 10) : this.rr(6, 8);
    const xR = x;
    this.W = xR + wR + B;

    // How high the lower route reaches at each column (its open space's top).
    const topF = new Array(this.W).fill(0);
    for (const l of fwd) for (let c = l.x0; c <= l.x1; c++) topF[c] = l.z + l.h;
    for (const s of shafts) for (let c = s.x0; c <= s.x1; c++) topF[c] = s.hi.z + s.hi.h;
    const need = (a, b) => { let m = 0; for (let c = Math.max(a, B + wd); c <= Math.min(b, xR - 1); c++) m = Math.max(m, topF[c] + GAP); return m; };

    // Upper route: legs going left, joined by drops. It stays above the lower route.
    const zt = need(0, this.W) + this.rr(0, 2);
    const drops = [];
    const nD = this.rr(0, 2);
    for (let i = 0; i < nD; i++) drops.push(this.rr(B + wd + 14, xR - 16));
    drops.sort((a, b) => b - a);
    const ret = [];
    let right = xR + wR - 1, zr = zt, hr = this.rr(6, 8);
    const dropShafts = [];
    for (let i = 0; i < drops.length; i++) {
      const xd = drops[i], wdp = this.rr(3, 5);
      if (right - xd < 14) continue;
      const nextLeft = i + 1 < drops.length ? drops[i + 1] : B;
      const zLow = need(nextLeft, xd + wdp - 1) + this.rr(0, 1);
      if (zLow > zr - 3) continue;
      const hi = { x0: xd, x1: right, z: zr, h: hr, dir: -1 };
      ret.push(hi);
      const hLow = this.rr(6, 8);
      dropShafts.push({ x0: xd, x1: xd + wdp - 1, hi, zLow, hLow });
      right = xd + wdp - 1; zr = zLow; hr = hLow;
    }
    ret.push({ x0: B, x1: right, z: zr, h: hr, dir: -1 });
    for (const d of dropShafts) d.lo = ret[ret.indexOf(d.hi) + 1];

    const maxTop = Math.max(...ret.map(l => l.z + l.h));
    this.H = BOT + maxTop + B + 1;
    this.base = this.H - BOT;
    this.g = new Uint8Array(this.W * this.H).fill(SOLID);

    // ---- carve
    const carveLeg = l => this.open(l.x0, this.row(l.z) - l.h, l.x1, this.row(l.z) - 1);
    fwd.forEach(carveLeg);
    ret.forEach(carveLeg);
    for (const s of shafts) this.open(s.x0, this.row(s.hi.z) - s.hi.h, s.x1, this.row(s.lo.z) - 1);
    // final climb: from the last lower leg up into the first upper leg
    this.open(xR, this.row(ret[0].z) - ret[0].h, xR + wR - 1, this.row(last.z) - 1);
    for (const d of dropShafts) this.open(d.x0, this.row(d.hi.z) - d.hi.h, d.x1, this.row(d.lo.z) - 1);
    // descent (left): from the last upper leg down to the start
    const lastRet = ret[ret.length - 1];
    this.open(B, this.row(lastRet.z) - lastRet.h, B + wd - 1, this.row(0) - 1);

    // ---- decorate
    fwd.forEach((l, i) => this.decorateLeg(l, i === 0 ? wd + 9 : 3, 4, BOT - 2));
    ret.forEach((l, i) => this.decorateLeg(l, i === 0 ? wR + 3 : dropShafts[i - 1].x1 - dropShafts[i - 1].x0 + 4,
      i === ret.length - 1 ? wd + 3 : (dropShafts[i].x1 - dropShafts[i].x0 + 4), GAP - 2));
    for (const s of shafts) this.decorateShaft(s.x0, s.x1, this.row(s.hi.z), this.row(s.lo.z), this.row(s.lo.z) - s.lo.h, s.kind, 1);
    this.decorateShaft(xR, xR + wR - 1, this.row(ret[0].z), this.row(last.z), this.row(last.z) - last.h, finalKind, -1);
    for (const d of dropShafts) if (this.chance(0.6)) this.box(Math.floor((d.x0 + d.x1) / 2), this.row(d.lo.z) - this.rr(4, 6));
    if (this.chance(0.7)) this.box(B + Math.floor(wd / 2), this.row(0) - this.rr(6, 9));

    // start line just right of where the descent shaft lands
    this.cut = B + wd;
    this.cutRows = [this.row(0) - fwd[0].h, this.row(0) - 1];
    this.spawnX = (this.cut + 2) * T;
    this.spawnY = this.row(0) * T;
  }

  // Obstacles along a horizontal leg. u = tiles from the leg's start in its running direction.
  decorateLeg(l, startSafe, endSafe, maxDepth) {
    const len = l.x1 - l.x0 + 1, fr = this.row(l.z), cr = fr - l.h;
    const X = u => (l.dir > 0 ? l.x0 + u : l.x1 - u);
    const boost = l.dir > 0 ? BOOST_R : BOOST_L;
    let u = startSafe + this.rr(0, 2), prev = null;
    const feats = [['hurdle', 3], ['wall', 2], ['tunnel', 2], ['trench', 3], ['platform', 2], ['boost', 2],
      ['weave', 2], ['lowceil', 1], ['box', 2], ['swing', 2]];
    const total = feats.reduce((s, f) => s + f[1], 0);
    while (true) {
      let roll = this.rng() * total, kind = feats[0][0];
      for (const [k, w] of feats) { roll -= w; if (roll <= 0) { kind = k; break; } }
      if (kind === prev) continue;
      const need = { hurdle: 2, wall: 2, tunnel: 10, trench: 10, platform: 7, boost: 3, weave: 7, lowceil: 11, box: 1, swing: 14 }[kind];
      if (u + need > len - endSafe) break;
      prev = kind;
      switch (kind) {
        case 'hurdle': {
          const ht = this.rr(1, 2), w = this.rr(1, 2);
          for (let i = 0; i < w; i++) this.fill(X(u + i), fr - ht, X(u + i), fr - 1);
          u += w; break;
        }
        case 'wall':
          this.fill(X(u), fr - 3, X(u + 1), fr - 1);
          if (this.chance(0.5)) this.box(X(u + 1), fr - 5);
          u += 2; break;
        case 'tunnel': {
          const tl = this.rr(5, 8);
          if (this.chance(0.6)) this.set(X(u), fr, boost);
          for (let i = 3; i < 3 + tl; i++) this.fill(X(u + i), cr, X(u + i), fr - 2);
          u += 3 + tl; break;
        }
        case 'trench': {
          const tl = this.rr(6, 10), depth = this.rr(2, maxDepth);
          for (let i = 0; i < tl; i++) this.open(X(u + i), fr, X(u + i), fr + depth - 1);
          if (tl >= 8 && this.chance(0.6)) this.anchor(X(u + Math.floor(tl / 2)), cr + 1);
          u += tl; break;
        }
        case 'swing': {
          const tl = this.rr(11, 14), depth = Math.min(maxDepth, 4);
          for (let i = 0; i < tl; i++) this.open(X(u + i), fr, X(u + i), fr + depth - 1);
          this.anchor(X(u + 3), cr + 1); this.anchor(X(u + tl - 4), cr + 1);
          u += tl; break;
        }
        case 'platform': {
          const pl = this.rr(4, 6);
          for (let i = 0; i < pl; i++) this.set(X(u + 1 + i), fr - 3, SOLID);
          if (l.h >= 7) this.box(X(u + 1 + Math.floor(pl / 2)), fr - 5);
          u += pl + 2; break;
        }
        case 'boost':
          this.set(X(u), fr, boost);
          if (this.chance(0.5)) this.set(X(u + 1), fr, boost);
          u += 2; break;
        case 'weave':
          this.set(X(u + 1), fr - 1, SOLID);
          this.fill(X(u + 4), cr, X(u + 4), fr - 4);
          this.set(X(u + 6), fr - 1, SOLID);
          u += 7; break;
        case 'lowceil': {
          const ll = this.rr(8, 11);
          for (let i = 0; i < ll; i++) this.fill(X(u + i), cr, X(u + i), fr - 5);
          this.set(X(u + Math.floor(ll / 2)), fr - 1, SOLID);
          u += ll; break;
        }
        case 'box':
          this.box(X(u), fr - 2);
          break;
      }
      u += this.rr(3, 6);
    }
  }

  // Climbing aids in an upward shaft. top = floor row of the exit leg, bottom = floor row
  // of the shaft, entryTop = the ceiling row of the leg that enters at the bottom.
  // exit: +1 leaves at the top to the right, -1 to the left.
  decorateShaft(x0, x1, top, bottom, entryTop, kind, exit) {
    const w = x1 - x0 + 1, mid = Math.floor((x0 + x1) / 2);
    if (kind === 'chimney') {
      if (this.chance(0.5)) this.box(mid, bottom - 3);
      return;
    }
    if (kind === 'grapple') {
      for (let y = top - 1; y < bottom - 3; y += 5) this.anchor(mid, y);
      const ly = Math.floor((top + bottom) / 2) + 1;
      this.fill(exit > 0 ? x1 - 1 : x0, ly, exit > 0 ? x1 : x0 + 1, ly);
      return;
    }
    // ledges: alternate walls; stairs: floating platforms zig-zagging
    let n = 0;
    for (let y = bottom - 3; y > top + 1; y -= 3) n++;
    // n ledges, alternating; start on the side that puts the last one on the exit side
    let side = n % 2 ? exit : -exit;
    for (let y = bottom - 3; y > top + 1; y -= 3) {
      const lw = kind === 'stairs' ? 3 : (w >= 7 ? 3 : 2);
      let a, b;
      if (kind === 'stairs') { a = side > 0 ? x1 - lw : x0 + 1; b = a + lw - 1; }
      else { a = side > 0 ? x1 - lw + 1 : x0; b = a + lw - 1; }
      this.fill(a, y, b, y);
      if (this.chance(0.2)) this.box(Math.floor((a + b) / 2), y - 2);
      side = -side;
    }
  }

  mirror() {
    const W = this.W;
    for (let y = 0; y < this.H; y++) {
      const rowv = this.g.subarray(y * W, y * W + W);
      rowv.reverse();
      for (let x = 0; x < W; x++) if (rowv[x] === BOOST_R) rowv[x] = BOOST_L; else if (rowv[x] === BOOST_L) rowv[x] = BOOST_R;
    }
    for (const a of this.anchors) a.x = W * T - a.x;
    for (const b of this.boxes) b.x = W * T - b.x;
    this.cut = W - 1 - this.cut;
    this.spawnX = W * T - this.spawnX - PW;
    this.mirrored = true;
  }

  // Progress along the lap for every open tile. Two flood fills: distance walked from
  // the start line, and distance still to go to the finish (the same line, from
  // behind). Their average ignores dead-end pockets, which add to both.
  computeTrack() {
    const W = this.W, H = this.H, step = this.mirrored ? -1 : 1, cut = this.cut, [r0, r1] = this.cutRows;
    const flood = from => {
      const d = new Int32Array(W * H).fill(-1), q = [];
      for (let y = r0; y <= r1; y++) d[y * W + cut] = -2; // the line itself is a wall during the fill
      for (let y = r0; y <= r1; y++) if (this.isAir(from, y)) { d[y * W + from] = 0; q.push(y * W + from); }
      for (let i = 0; i < q.length; i++) {
        const k = q[i], x = k % W, y = (k - x) / W, n = d[k] + 1;
        if (x > 0 && d[k - 1] === -1 && this.isAir(x - 1, y)) { d[k - 1] = n; q.push(k - 1); }
        if (x < W - 1 && d[k + 1] === -1 && this.isAir(x + 1, y)) { d[k + 1] = n; q.push(k + 1); }
        if (y > 0 && d[k - W] === -1 && this.isAir(x, y - 1)) { d[k - W] = n; q.push(k - W); }
        if (y < H - 1 && d[k + W] === -1 && this.isAir(x, y + 1)) { d[k + W] = n; q.push(k + W); }
      }
      return d;
    };
    const fromStart = flood(cut + step), toGo = flood(cut - step);
    let len = 0;
    for (let y = r0; y <= r1; y++) len = Math.max(len, fromStart[y * W + cut - step]);
    const dist = new Int32Array(W * H).fill(-1);
    for (let i = 0; i < dist.length; i++) {
      if (fromStart[i] === -2) dist[i] = len + 1;
      else if (fromStart[i] >= 0 && toGo[i] >= 0) dist[i] = Math.round((fromStart[i] + len - toGo[i]) / 2);
    }
    this.dist = dist;
    this.toGo = toGo;
    this.lapLen = len + 2;
  }
  distAt(px, py) {
    const cx = Math.floor(px / T), cy = Math.floor(py / T);
    if (cx < 0 || cy < 0 || cx >= this.W || cy >= this.H) return -1;
    return this.dist[cy * this.W + cx];
  }
}
