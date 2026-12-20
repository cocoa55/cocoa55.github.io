// Dithered scenes in the two margins beside the text, fixed in the window.
// Left: a wolf sitting among a few small pines, breathing and blinking. Right: a second wolf asleep under the moon or sun.
// Right: the moon and stars in the dark theme, the sun in the light theme, over a pine ridge.
// Each scene is drawn as soft grey shapes on an offscreen canvas, then redrawn as a grid of
// halftone squares in the theme's art colour.
(function () {
  const elL = document.getElementById("den-l"), elR = document.getElementById("den-r");
  if (!elL || !elR) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const CELL = 2;                                   // css px per pixel square
  const COLUMN = 760;                               // the page's text column (body max-width)
  let ctx;                                          // the offscreen context currently being drawn

  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = t => t < 0 ? 0 : t > 1 ? 1 : t;
  const ease = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
  // Wolves are drawn in grey; scenery (sky, trees, ground) only in the red channel. That lets the
  // light theme invert the wolves' shading (dark fur = more ink) while scenery keeps its own.
  const g = v => { const c = Math.round(clamp01(v) * 255); return `rgb(${c},${c},${c})`; };
  const ge = v => `rgb(${Math.round(clamp01(v) * 255)},0,0)`;
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => v / 16 - 0.47);

  // one margin: a visible canvas plus its offscreen source at 2x the cell grid
  function panel(el) {
    const src = document.createElement("canvas");
    return { el, out: el.getContext("2d"), src, ctx: src.getContext("2d", { willReadFrequently: true }), cssW: 0, cssH: 0, cols: 0, rows: 0, W: 0, H: 0 };
  }
  const L = panel(elL), R = panel(elR);
  let dpr = 1;
  function measure() {
    // keep the art to a narrow strip at each outer edge, well clear of the text column
    const gutter = (innerWidth - COLUMN) / 2;
    dpr = devicePixelRatio || 1;
    for (const p of [L, R]) {
      p.cssW = Math.max(0, Math.floor(Math.min(gutter - 48, 270)));
      p.cssH = innerHeight;
      p.el.style.width = p.cssW + "px"; p.el.style.height = p.cssH + "px";
      p.el.width = Math.round(p.cssW * dpr); p.el.height = Math.round(p.cssH * dpr);
      p.cols = Math.floor(p.cssW / CELL); p.rows = Math.floor(p.cssH / CELL);
      p.W = p.cols * 2; p.H = p.rows * 2;
      p.src.width = Math.max(1, p.W); p.src.height = Math.max(1, p.H);
    }
  }

  // ---------- shape helpers (model units, local transform already set) ----------
  function smooth(p) {
    const n = p.length / 2, mx = i => (p[2 * (i % n)] + p[2 * ((i + 1) % n)]) / 2, my = i => (p[2 * (i % n) + 1] + p[2 * ((i + 1) % n) + 1]) / 2;
    ctx.beginPath(); ctx.moveTo(mx(n - 1), my(n - 1));
    for (let i = 0; i < n; i++) ctx.quadraticCurveTo(p[2 * i], p[2 * i + 1], mx(i), my(i));
    ctx.closePath();
  }
  function inside(p, x, y) {
    let c = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function bbox(p) {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.min(b, p[i + 1]); c = Math.max(c, p[i]); d = Math.max(d, p[i + 1]); }
    return [a, b, c, d];
  }
  // hairs sticking out along the outline, combed in the direction of `flow`
  function edgeHair(p, seed, lenAt, lumAt, flow, step = 0.9) {
    const n = p.length / 2; let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += p[2 * i]; cy += p[2 * i + 1]; }
    cx /= n; cy /= n;
    let k = 0;
    ctx.lineWidth = 0.6;
    for (let i = 0; i < n; i++) {
      const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * ((i + 1) % n)], by = p[2 * ((i + 1) % n) + 1];
      const L = Math.hypot(bx - ax, by - ay) || 1, m = Math.max(1, Math.round(L / step));
      let nx = (by - ay) / L, ny = -(bx - ax) / L;
      if (((ax + bx) / 2 - cx) * nx + ((ay + by) / 2 - cy) * ny < 0) { nx = -nx; ny = -ny; }
      for (let j = 0; j < m; j++) {
        const u = (j + .5) / m, x = lerp(ax, bx, u) - nx * .8, y = lerp(ay, by, u) - ny * .8;
        const r = hash(seed, k++), len = lenAt(x, y) * (.45 + r * .9);
        if (len < .4) continue;
        let dx = nx * .75 + flow[0] * .65, dy = ny * .75 + flow[1] * .65; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
        ctx.beginPath(); ctx.moveTo(x - nx * 1.5, y - ny * 1.5);
        ctx.quadraticCurveTo(x + dx * len * .55, y + dy * len * .55, x + dx * len + flow[0] * len * .35, y + dy * len + flow[1] * len * .35);
        ctx.strokeStyle = g(lumAt(x, y) * (.8 + .4 * hash(k, seed + 1))); ctx.stroke();
      }
    }
  }
  // short strands through the coat for texture
  function coat(p, seed, count, lumAt, flow, len) {
    const [x0, y0, x1, y1] = bbox(p);
    ctx.lineWidth = 0.65;
    for (let i = 0; i < count; i++) {
      const x = lerp(x0, x1, hash(seed, i * 2)), y = lerp(y0, y1, hash(seed, i * 2 + 1));
      if (!inside(p, x, y)) continue;
      const r = hash(i, seed), l = len * (.5 + r);
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + flow[0] * l * .5 + .4, y + flow[1] * l * .5, x + flow[0] * l, y + flow[1] * l);
      ctx.strokeStyle = g(lumAt(x, y) * (.72 + .5 * hash(seed, i + 999))); ctx.stroke();
    }
  }
  function fill(p, style) { smooth(p); ctx.fillStyle = typeof style === "number" ? g(style) : style; ctx.fill(); }
  function vgrad(y0, y1, stops) {
    const gr = ctx.createLinearGradient(0, y0, 0, y1);
    stops.forEach((v, i) => gr.addColorStop(i / (stops.length - 1), g(v))); return gr;
  }
  // a limb as a tapered outline around a chain of joints
  function limbPoly(ch, wd) {
    const n = ch.length / 2, L = [], R = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let dx = ch[2 * b] - ch[2 * a], dy = ch[2 * b + 1] - ch[2 * a + 1]; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      L.push([ch[2 * i] - dy * wd[i] / 2, ch[2 * i + 1] + dx * wd[i] / 2]);
      R.push([ch[2 * i] + dy * wd[i] / 2, ch[2 * i + 1] - dx * wd[i] / 2]);
    }
    return L.concat(R.reverse()).flat();
  }

  // ---------- poses (facing right, ground y = 0) ----------
  // torso: 16 outline points, rump top clockwise round to rump back
  const STAND = {
    torso: [-40,-48, -30,-52, -10,-53, 8,-55, 20,-58, 30,-63, 40,-68, 47,-60, 45,-48, 39,-39, 30,-31, 16,-32, 0,-36, -16,-39, -30,-35, -45,-41],
    head: [38, -66, -0.12], ear: 0,
    hfN: [32,-38, 31,-24, 32,-9, 34,0], hfF: [25,-38, 24,-24, 25,-9, 27,0],
    hrN: [-31,-42, -23,-27, -35,-11, -32,0], hrF: [-37,-42, -29,-27, -41,-11, -38,0],
    tail: [-43,-46, -52,-36, -56,-24, -55,-13],
  };
  const SNIFF = Object.assign({}, STAND, {
    torso: [-40,-49, -30,-53, -10,-53, 8,-54, 20,-55, 30,-55, 40,-50, 46,-42, 44,-34, 38,-30, 30,-28, 16,-31, 0,-36, -16,-39, -30,-35, -45,-42],
    head: [42, -44, 1.25], ear: .15,
    hfN: [32,-34, 33,-21, 33,-8, 35,0], hfF: [25,-34, 26,-21, 26,-8, 28,0],
    tail: [-43,-47, -54,-43, -60,-35, -63,-27],
  });
  const ALERT = Object.assign({}, STAND, { head: [39, -69, -0.38], ear: -.12, tail: [-43,-46, -53,-38, -58,-27, -58,-16] });
  const LIE = {
    torso: [-36,-25, -26,-31, -10,-33, 4,-32, 14,-30, 22,-31, 30,-30, 35,-23, 35,-15, 31,-8, 25,-3, 14,-1, 0,-1, -14,-1, -28,-2, -42,-13],
    head: [27, -23, 0.62], ear: .35,
    hfN: [26,-10, 34,-5.5, 42,-4, 50,-3], hfF: [22,-11, 30,-7, 38,-5.5, 46,-4.5],
    hrN: [-30,-17, -15,-11, -25,-4, -11,-2.5], hrF: [-36,-15, -22,-9, -32,-3.5, -18,-2],
    tail: [-40,-15, -52,-6, -46,0, -26,-1],
  };
  // Sitting: the standing torso tipped up about the hip, rump on the ground,
  // front legs straight down, hind legs folded under, tail laid along the ground.
  const SIT = (() => {
    const A = -1.0, PX = -34, PY = -40, SX = .72;
    const R = (x, y) => { const dx = (x - PX) * SX, dy = y - PY, c = Math.cos(A), s = Math.sin(A); return [PX + dx * c - dy * s, PY + dx * s + dy * c]; };
    const tor = []; for (let i = 0; i < STAND.torso.length; i += 2) tor.push(...R(STAND.torso[i], STAND.torso[i + 1]));
    let maxY = -1e9; for (let i = 1; i < tor.length; i += 2) maxY = Math.max(maxY, tor[i]);
    const dy = -2 - maxY; for (let i = 1; i < tor.length; i += 2) tor[i] += dy;
    const P = (x, y) => { const r = R(x, y); return [r[0], r[1] + dy]; };
    const sN = P(31, -36), sF = P(24, -36), hN = P(-30, -40), hF = P(-36, -40), tb = P(-43, -46), hd = P(38, -66);
    const front = (sp) => [sp[0] - 6, sp[1] + 3, sp[0] - 4.5, lerp(sp[1], 0, .45), sp[0] - 3.5, lerp(sp[1], 0, .86), sp[0] - 1, 0];
    return {
      torso: tor, head: [hd[0] + 3, hd[1] + 6, -0.1], ear: 0,
      hfN: front(sN), hfF: front(sF),
      hrN: [hN[0] + 4, hN[1] + 4, hN[0] + 16, -9, hN[0] + 6, -3, hN[0] + 19, -1.5],
      hrF: [hF[0] + 4, hF[1] + 4, hF[0] + 15, -10, hF[0] + 5, -3.5, hF[0] + 17, -2],
      tail: [tb[0], tb[1], tb[0] - 9, -5, tb[0] - 3, 0, tb[0] + 12, -1],
    };
  })();

  function mix(a, b, t) {
    const o = {};
    for (const k in a) o[k] = Array.isArray(a[k]) ? a[k].map((v, i) => lerp(v, b[k][i], t)) : lerp(a[k], b[k], t);
    return o;
  }
  function rot(pt, cx, cy, a) { const dx = pt[0] - cx, dy = pt[1] - cy, c = Math.cos(a), s = Math.sin(a); return [cx + dx * c - dy * s, cy + dx * s + dy * c]; }
  // walking: swing the leg about the hip, and fold the lower leg while it travels forward
  function stride(ch, a, fold) {
    const o = ch.slice();
    for (let i = 1; i < 4; i++) { const r = rot([o[2 * i], o[2 * i + 1]], o[0], o[1], a); o[2 * i] = r[0]; o[2 * i + 1] = r[1]; }
    for (let i = 2; i < 4; i++) { const r = rot([o[2 * i], o[2 * i + 1]], o[2], o[3], fold); o[2 * i] = r[0]; o[2 * i + 1] = r[1]; }
    return o;
  }

  function drawLimb(ch, wd, base, seed) {
    const p = limbPoly(ch, wd);
    fill(p, base);
    coat(p, seed, 130, () => base, [0, 1], 2.2);
    edgeHair(p, seed + 5, (x, y) => 1.6, () => base + .05, [0, 1]);
    ctx.beginPath(); ctx.ellipse(ch[6] + 2, ch[7] - 1.3, 3.4, 1.9, 0, 0, Math.PI * 2); ctx.fillStyle = g(base + .08); ctx.fill();
  }

  function wolf(x, y, s, st) {
    const P = mix(SIT, LIE, st.lie);
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    const bob = st.gait * Math.abs(Math.sin(st.phase)) * 1.2;
    const up = (ch) => ch.map((v, i) => i % 2 && i < 2 ? v - bob : v);
    const sw = .34 * st.gait, ph = st.phase;
    const legs = {
      hfN: stride(up(P.hfN), Math.sin(ph) * sw, Math.max(0, Math.cos(ph)) * .7 * st.gait),
      hrF: stride(up(P.hrF), Math.sin(ph) * sw, -Math.max(0, Math.cos(ph)) * .5 * st.gait),
      hfF: stride(up(P.hfF), -Math.sin(ph) * sw, Math.max(0, -Math.cos(ph)) * .7 * st.gait),
      hrN: stride(up(P.hrN), -Math.sin(ph) * sw, -Math.max(0, -Math.cos(ph)) * .5 * st.gait),
    };
    const FW = [12, 7, 4.4, 3.8], HW = [14, 8.5, 4.8, 4];

    // far legs, in shadow
    drawLimb(legs.hrF, HW, .42, 11); drawLimb(legs.hfF, FW, .5, 12);
    // sitting, the shaded belly and inner thigh fill the space between foreleg and haunch
    if (st.lie < .5) {
      const f = legs.hfN, h = legs.hrN;
      const belly = [f[0] - 3, f[1] - 2, f[2] - 2, f[3], f[4] - 2, f[5], f[6] - 3, -1, h[6], -1, h[2] + 2, h[3] - 2, h[0] + 6, h[1] - 4];
      fill(belly, .3);
      coat(belly, 41, 220, () => .34, [-.3, 1], 2.4);
    }
    // near foreleg sits under the chest, so the ruff covers where it joins
    drawLimb(legs.hfN, FW, .8, 14);

    // tail: bushy, carried low, dark tip
    const T = P.tail.slice(); T[6] += st.flick * 3; T[7] -= st.flick * 3;
    for (let i = 1; i < 8; i += 2) T[i] -= bob;
    const tp = limbPoly(T, [6, 11, 10, 4]);
    const tdir = (() => { const dx = T[6] - T[0], dy = T[7] - T[1], d = Math.hypot(dx, dy) || 1; return [dx / d, dy / d]; })();
    fill(tp, .55);
    coat(tp, 21, 360, (px, py) => Math.hypot(px - T[6], py - T[7]) < 8 ? .25 : .6, tdir, 3.5);
    edgeHair(tp, 22, () => 3.6, (px, py) => Math.hypot(px - T[6], py - T[7]) < 8 ? .3 : .62, tdir, 1.1);

    // torso: dark saddle, lighter flanks, cream chest and belly, a thick mane at the neck
    const tor = P.torso.map((v, i) => i % 2 ? v - bob + st.breath * (i > 1 && i < 12 ? -.5 : 0) : v);
    const [, ty0, tx1, ty1] = bbox(tor), mid = (ty0 + ty1) / 2;
    const lumT = (px, py) => {
      const t = (py - ty0) / (ty1 - ty0 || 1);
      let v = t < .32 ? .36 : t < .72 ? lerp(.5, .78, (t - .32) / .4) : .9;
      if (px > tx1 - 20) v = Math.max(v, lerp(.55, .9, clamp01((px - tx1 + 20) / 16)) - (t < .2 ? .2 : 0));   // cream chest
      if (px < -30 && t < .6) v -= .06;
      return v;
    };
    fill(tor, vgrad(ty0, ty1, [.38, .45, .7, .88]));
    coat(tor, 31, 2000, lumT, [-.85, .4], 3.2);
    edgeHair(tor, 32, (px, py) => {
      if (px > 16 && py < mid + 6) return 6.5;          // mane
      if (px > 24) return 5;                            // chest ruff
      if (py > mid) return 3.4;                         // shaggy belly
      return 2.2;
    }, lumT, [-.7, .5]);

    // near legs
    drawLimb(legs.hrN, HW, .7, 13);

    // head
    const Hd = P.head;
    ctx.save();
    ctx.translate(Hd[0], Hd[1] - bob + st.breath * .3 * st.lie);
    ctx.rotate(Hd[2]);
    const ear = P.ear + st.ear * .35;
    // lying down, the chin sinks into the fluff of the forelegs: fill that gap so it doesn't read as an open mouth
    if (st.lie > .3) {
      ctx.globalAlpha = clamp01((st.lie - .3) / .5);
      ctx.beginPath(); ctx.ellipse(15, 8.5, 15, 5.5, -.05, 0, Math.PI * 2); ctx.fillStyle = g(.82); ctx.fill();
      ctx.globalAlpha = 1;
    }
    // far ear
    ctx.save(); ctx.translate(4, -7); ctx.rotate(ear - .15);
    const fe = [-3.5, 0, -1.2, -11.5, 4.2, -.5]; fill(fe, .38); ctx.restore();
    const head = [-4,3, -3,-5, 2,-8.5, 9,-9, 14,-6.5, 20,-4.2, 26,-2.8, 29.5,-.8, 29,2.4, 24,4.2, 18,5.2, 11,7.8, 4,10, -2,8.5];
    const lumH = (px, py) => py < -5 ? .48 : px > 15 ? .9 : py > 3 ? .9 : .66;
    fill(head, .66);
    coat(head, 41, 560, lumH, [-.9, .3], 2);
    fill([14,-3.2, 26,-1.8, 28.6,1.4, 24,4, 14,5, 9,3], .9);             // pale muzzle
    fill([-3,2, 6,3.5, 12,7.5, 4,10.5, -4,9], .9);                         // cheek ruff
    edgeHair(head, 42, (px, py) => px < 8 && py > -2 ? 4.2 : 1.3, lumH, [-.8, .45]);
    ctx.beginPath(); ctx.ellipse(6.5, -6.6, 6, 1.8, -.1, 0, Math.PI * 2); ctx.fillStyle = g(.4); ctx.fill();   // dark brow
    ctx.beginPath(); ctx.ellipse(11.6, -6.1, 2.1, .65, -.2, 0, Math.PI * 2); ctx.fillStyle = g(.95); ctx.fill(); // light eyebrow mark
    if (st.eyes > .5) {
      ctx.beginPath(); ctx.ellipse(12.4, -4.3, 1.8, .75, -.25, 0, Math.PI * 2); ctx.fillStyle = g(.02); ctx.fill();
      ctx.beginPath(); ctx.ellipse(12.9, -4.5, .4, .3, 0, 0, Math.PI * 2); ctx.fillStyle = g(.85); ctx.fill();
    } else {
      ctx.beginPath(); ctx.moveTo(10.6, -4); ctx.quadraticCurveTo(12.4, -3.1, 14.2, -4.4);
      ctx.lineWidth = .7; ctx.strokeStyle = g(.05); ctx.stroke();
    }
    ctx.beginPath(); ctx.ellipse(28.6, .5, 1.9, 1.5, 0, 0, Math.PI * 2); ctx.fillStyle = g(.03); ctx.fill();   // nose
    ctx.beginPath(); ctx.moveTo(lerp(18, 22, st.lie), 4.7); ctx.quadraticCurveTo(24, 4.3, 27.4, 2.8); ctx.lineWidth = .5; ctx.strokeStyle = g(lerp(.3, .6, st.lie)); ctx.stroke();
    // near ear: dark rim, pale inner fur
    ctx.save(); ctx.translate(5.5, -8); ctx.rotate(ear);
    const ne = [-3.8, .5, -.6, -12.5, 4.6, -.2];
    fill(ne, .42); fill([-2.2, 0, -.5, -8.5, 3, -.4], .82);
    edgeHair(ne, 43, () => 1.1, () => .4, [0, -1]);
    ctx.restore();
    ctx.restore();

    ctx.restore();
  }

  // ---------- behaviour ----------
  // Afterward only slow breathing, the odd ear twitch and a rare stir of the tail tip.
  // the sitting wolf's one idle: it breathes, blinks, and now and then twitches an ear or stirs its tail
  function behave(t) {
    const st = { lie: 0, gait: 0, phase: 0, eyes: 1, breath: 0, ear: 0, flick: 0 };
    if (calm) return st;
    st.breath = Math.sin(t * 1.1);
    if ((t + .7) % 5.3 < .14) st.eyes = 0;
    const ec = (t + 4) % 9.7; st.ear = ec < .35 ? Math.sin(ec / .35 * Math.PI) * .6 : 0;
    const fc = (t + 9) % 13.1; st.flick = fc < .9 ? Math.sin(fc / .9 * Math.PI) * .3 : 0;
    return st;
  }

  // the second wolf's state: asleep throughout, breathing on its own rhythm
  function sleeper(t) {
    const st = { lie: 1, gait: 0, phase: 0, eyes: 0, breath: 0, ear: 0, flick: 0 };
    if (calm) return st;
    st.breath = Math.sin(t * .85 + 2);
    const ec = (t + 7) % 13.9; st.ear = ec < .35 ? Math.sin(ec / .35 * Math.PI) * .6 : 0;
    return st;
  }

  // the moon, with soft craters
  function moon(x, y, r, v) {
    if (v <= .01) return;
    const gr = ctx.createRadialGradient(x - r * .3, y - r * .3, r * .1, x, y, r);
    gr.addColorStop(0, g(.8 * v)); gr.addColorStop(1, g(.5 * v));
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = gr; ctx.fill();
    for (const [cx, cy, cr] of [[-.3, -.2, .22], [.25, .2, .16], [.05, -.45, .1], [-.1, .38, .12]]) {
      ctx.beginPath(); ctx.arc(x + cx * r, y + cy * r, cr * r, 0, Math.PI * 2); ctx.fillStyle = g(.42 * v); ctx.fill();
    }
  }

  // ---------- scenery ----------
  // a small pine: a thin trunk and stacked, ragged tiers of needles
  function pine(x, base, h, v, seed) {
    ctx.fillStyle = ge(v * .8); ctx.fillRect(x - h * .025, base - h * .16, h * .05, h * .16);
    const tiers = 5;
    for (let i = 0; i < tiers; i++) {
      const u = i / tiers, w = h * lerp(.34, .07, u), y0 = base - h * lerp(.1, .78, u), y1 = y0 - h * .3;
      ctx.beginPath(); ctx.moveTo(x - w, y0);
      const n = 7;
      for (let k = 1; k < n; k++) {                 // ragged lower edge of the tier
        const px = lerp(x - w, x + w, k / n);
        ctx.lineTo(px, y0 + (k % 2 ? h * .025 : -h * .01) * (1 + hash(seed, i * 9 + k)));
      }
      ctx.lineTo(x + w, y0); ctx.lineTo(x + w * .15, y1 + h * .05); ctx.lineTo(x, y1); ctx.lineTo(x - w * .15, y1 + h * .05);
      ctx.closePath();
      ctx.fillStyle = ge(v * (.85 + .3 * hash(seed, i))); ctx.fill();
      ctx.lineWidth = Math.max(1, h * .012);
      for (let k = 0; k < 10; k++) {                // a few needle strokes for texture
        const px = lerp(x - w * .8, x + w * .8, hash(seed + i, k)), py = lerp(y0, y1 + h * .08, hash(k, seed + i));
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + (px < x ? -1 : 1) * h * .04, py + h * .03);
        ctx.strokeStyle = ge(v * 1.25); ctx.stroke();
      }
    }
  }
  // a gentle snowy rise along the bottom of a margin
  function ground(W, H, y, v, seed) {
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += W / 24) ctx.lineTo(x, y + Math.sin(x / W * 3 + seed) * H * .012 + hash(seed, x | 0) * 2);
    ctx.lineTo(W, H); ctx.closePath();
    const gr = ctx.createLinearGradient(0, y, 0, y + H * .05); gr.addColorStop(0, ge(v)); gr.addColorStop(1, ge(0));
    ctx.fillStyle = gr; ctx.fill();
  }
  function sun(x, y, r, v, t) {
    const halo = ctx.createRadialGradient(x, y, r * .8, x, y, r * 2.6);
    halo.addColorStop(0, ge(.5 * v)); halo.addColorStop(1, ge(0));
    ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, Math.PI * 2); ctx.fillStyle = halo; ctx.fill();
    ctx.lineWidth = r * .09; ctx.lineCap = "round";
    for (let i = 0; i < 12; i++) {                  // rays, turning very slowly
      const a = i / 12 * Math.PI * 2 + t * .03;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r * 1.3, y + Math.sin(a) * r * 1.3);
      ctx.lineTo(x + Math.cos(a) * r * (i % 2 ? 1.65 : 1.9), y + Math.sin(a) * r * (i % 2 ? 1.65 : 1.9));
      ctx.strokeStyle = ge(.75 * v); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = ge(.95 * v); ctx.fill();
  }
  function stars(W, H, t, v) {
    for (let i = 0; i < 46; i++) {
      const x = hash(i, 3) * W, y = hash(i, 7) * H * .55, tw = .55 + .45 * Math.sin(t * (.6 + hash(i, 11)) + i);
      const r = hash(i, 13) > .85 ? 2.2 : 1.3;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = g(v * tw * (.55 + .45 * hash(i, 17))); ctx.fill();
    }
  }
  // a far mountain ridge with snowy peaks, very faint, behind everything
  function ridge(W, H, y, v, seed) {
    ctx.beginPath(); ctx.moveTo(0, y);
    const n = 9; let px = 0;
    for (let i = 0; i <= n; i++) {
      const x = i / n * W, peak = hash(seed, i) * H * .09 + H * .02;
      ctx.lineTo(x - W / n * .5, y - peak * (.55 + .4 * hash(seed, i + 40))); ctx.lineTo(x, y - peak); px = x;
    }
    ctx.lineTo(W, y); ctx.closePath(); ctx.fillStyle = ge(v); ctx.fill();
    for (let i = 0; i <= n; i++) {                       // snowcaps
      const x = i / n * W, peak = hash(seed, i) * H * .09 + H * .02;
      if (peak < H * .06) continue;
      ctx.beginPath(); ctx.moveTo(x, y - peak); ctx.lineTo(x - peak * .22, y - peak * .78); ctx.lineTo(x + peak * .2, y - peak * .8);
      ctx.closePath(); ctx.fillStyle = ge(v * 1.9); ctx.fill();
    }
  }
  // a low boulder, lit from the top
  function rock(x, y, w, v, seed) {
    const p = [];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI + i / 10 * Math.PI, r = .8 + .3 * hash(seed, i);
      p.push(x + Math.cos(a) * w * r, y + Math.sin(a) * w * .55 * r);
    }
    smooth(p);
    const gr = ctx.createLinearGradient(0, y - w * .6, 0, y); gr.addColorStop(0, ge(v * 1.4)); gr.addColorStop(1, ge(v * .6));
    ctx.fillStyle = gr; ctx.fill();
  }
  // tufts of dry grass poking through the snow
  function tufts(W, y, v, seed, n) {
    ctx.lineWidth = .8;
    for (let i = 0; i < n; i++) {
      const x = hash(seed, i) * W, h = 3 + 5 * hash(seed, i + 9);
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath(); ctx.moveTo(x + k, y + 1); ctx.quadraticCurveTo(x + k * 1.6, y - h * .6, x + k * 2.4, y - h);
        ctx.strokeStyle = ge(v); ctx.stroke();
      }
    }
  }
  // a few slow snowflakes drifting down: sparse enough to barely notice
  function snow(W, H, t, v, seed) {
    for (let i = 0; i < 24; i++) {
      const sp = 6 + 7 * hash(seed, i), y = (hash(seed, i + 3) * H + t * sp) % H;
      const x = (hash(seed, i + 6) * W + Math.sin(t * .3 + i) * 6 + W) % W;
      const big = hash(seed, i + 8) > .6;
      ctx.beginPath(); ctx.arc(x, y, big ? 2.6 : 1.8, 0, Math.PI * 2); ctx.fillStyle = ge(v * (big ? 1 : .8)); ctx.fill();
    }
  }

  // a soft cloud drifting very slowly across the light sky
  function cloud(W, x, y, w, v) {
    x = ((x % (W + w * 2)) + W + w * 2) % (W + w * 2) - w;
    for (const [dx, dy, r] of [[0, 0, .32], [.3, -.12, .26], [.55, .02, .24], [-.28, .04, .22]]) {
      ctx.beginPath(); ctx.ellipse(x + dx * w, y + dy * w, r * w, r * w * .62, 0, 0, Math.PI * 2); ctx.fillStyle = ge(v); ctx.fill();
    }
  }
  // a rocky ledge jutting in from the outer edge, with a small pine growing on it
  function ledge(W, H, y, fromLeft, v, seed) {
    const w = W * .42, x0 = fromLeft ? 0 : W, d = fromLeft ? 1 : -1, p = [x0, y - H * .01];
    for (let i = 1; i <= 6; i++) p.push(x0 + d * w * i / 6, y - H * .012 * hash(seed, i));
    p.push(x0 + d * w * .9, y + H * .02, x0 + d * w * .55, y + H * .045, x0 + d * w * .25, y + H * .07, x0, y + H * .09);
    smooth(p);
    const gr = ctx.createLinearGradient(0, y, 0, y + H * .09); gr.addColorStop(0, ge(v * 1.6)); gr.addColorStop(.15, ge(v)); gr.addColorStop(1, ge(0));
    ctx.fillStyle = gr; ctx.fill();
    pine(x0 + d * w * .55, y - H * .004, H * .1, v * 1.1, seed + 3);
  }
  // a faint aurora: two soft bands that shimmer very slowly
  function aurora(W, H, t, v) {
    for (let b = 0; b < 2; b++) {
      for (let x = 0; x < W; x += 3) {
        const u = x / W, y = H * (.08 + b * .07) + Math.sin(u * 4 + b * 2 + t * .05) * H * .03;
        const a = v * (.5 + .5 * Math.sin(u * 7 + t * .12 + b)) * Math.sin(u * Math.PI);
        const gr = ctx.createLinearGradient(0, y, 0, y + H * .09); gr.addColorStop(0, ge(a)); gr.addColorStop(1, ge(0));
        ctx.fillStyle = gr; ctx.fillRect(x, y, 3, H * .09);
      }
    }
  }
  // a few birds far off, gliding very slowly
  function birds(W, H, t, v, seed) {
    ctx.lineWidth = 1.2; ctx.strokeStyle = ge(v);
    for (let i = 0; i < 3; i++) {
      const x = ((hash(seed, i) * W + t * (2 + hash(seed, i + 4))) % (W + 40)) - 20, y = H * (.3 + .1 * hash(seed, i + 2));
      const f = 2.5 + Math.sin(t * .8 + i * 2) * .8, w = 5 + 2 * hash(seed, i + 6);
      ctx.beginPath(); ctx.moveTo(x - w, y - f); ctx.quadraticCurveTo(x - w * .4, y - f * .3, x, y); ctx.quadraticCurveTo(x + w * .4, y - f * .3, x + w, y - f); ctx.stroke();
    }
  }
  // the foreground: a drift of snow along the bottom with the tops of two near pines
  function foreground(W, H, v, seed, fromLeft) {
    const y = H * .9;
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let i = 0; i <= 8; i++) ctx.lineTo(i / 8 * W, y + Math.sin(i * 1.3 + seed) * H * .015 - hash(seed, i) * H * .01);
    ctx.lineTo(W, H); ctx.closePath();
    const gr = ctx.createLinearGradient(0, y - H * .02, 0, H); gr.addColorStop(0, ge(v * 1.3)); gr.addColorStop(1, ge(v * .5));
    ctx.fillStyle = gr; ctx.fill();
    const xs = fromLeft ? [W * .14, W * .3] : [W * .86, W * .7];
    pine(xs[0], H * 1.04, H * .2, v * 1.15, seed + 1);
    pine(xs[1], H * 1.02, H * .13, v, seed + 2);
  }
  // paw prints in the snow, leading from the edge to where the wolf sits
  function prints(x0, y0, x1, y1, v) {
    const n = 7;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), x = lerp(x0, x1, u), y = lerp(y0, y1, u) + (i % 2 ? 3 : -3), r = lerp(1.6, 2.6, u);
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.2, r * .7, 0, 0, Math.PI * 2); ctx.fillStyle = ge(v); ctx.fill();
    }
  }
  // a frozen pond: a flat pale sheen with a few streaks
  function pond(W, H, y, v) {
    ctx.beginPath(); ctx.ellipse(W * .5, y, W * .38, H * .022, 0, 0, Math.PI * 2);
    ctx.fillStyle = ge(v); ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = ge(v * 1.8);
    for (const [a, b, c] of [[.3, .45, -.005], [.5, .62, .006], [.38, .5, .012]]) {
      ctx.beginPath(); ctx.moveTo(W * a, y + H * c); ctx.lineTo(W * b, y + H * c); ctx.stroke();
    }
  }
  const isLight = () => {
    const t = document.documentElement.dataset.theme;
    return t === "light" || (t !== "dark" && matchMedia("(prefers-color-scheme: light)").matches);
  };

  // ---------- halftone ----------
  function present(p) {
    const { out, cols, rows, W } = p, light = isLight();
    out.setTransform(dpr, 0, 0, dpr, 0, 0);
    out.clearRect(0, 0, p.cssW, p.cssH);
    const img = p.ctx.getImageData(0, 0, p.W, p.H).data;
    out.fillStyle = getComputedStyle(p.el).color;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i0 = (r * 2 * W + c * 2) * 4;
      let v = (img[i0] + img[i0 + 4] + img[i0 + W * 4] + img[i0 + W * 4 + 4]) / 1020;
      if (v < .04) continue;
      if (light && img[i0 + 1] + img[i0 + 5] + img[i0 + W * 4 + 1] + img[i0 + W * 4 + 5] > 40)
        v = .22 + .78 * Math.pow(1 - v, .75);       // wolf on the light theme: dark fur takes the most ink
      else v = Math.pow(v, 2.1);                    // spread the coat's tones apart so shading reads
      v = clamp01(v + BAYER[(r & 3) * 4 + (c & 3)] * .22);
      const lvl = Math.round(v * 6) / 6;
      if (lvl <= 0) continue;
      const sz = CELL * (.4 + .6 * lvl);            // true halftone: dot size follows brightness
      out.globalAlpha = .3 + lvl * .7;
      out.fillRect(c * CELL + (CELL - sz) / 2, r * CELL + (CELL - sz) / 2, sz, sz);
    }
    out.globalAlpha = 1;
  }
  function begin(p) {
    ctx = p.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, p.W, p.H);
  }

  const start = performance.now();
  let lastL = 0, lastR = 0;
  function frame(now) {
    if (!calm) requestAnimationFrame(frame);
    if (document.hidden) return;
    if (L.cssW < 160) { for (const p of [L, R]) p.out.clearRect(0, 0, p.el.width, p.el.height); return; }
    const t = (now - start) / 1000, st = behave(t);
    const groundY = L.H * .74;

    // left: pines behind, then the sitting wolf, ~11 fps (its idle is slow)
    if (now - lastL >= 90) {   // ~11 fps
      lastL = now;
      begin(L);
      const { W, H } = L;
      const light = isLight();
      if (light) { cloud(W, W * .3 + t * 1.2, H * .16, W * .34, .24); birds(W, H, t, .35, 71); }
      else { stars(W, H, t, .32); aurora(W, H, t, .16); }
      ledge(W, H, H * .46, true, .24, 81);
      ridge(W, H, groundY, .2, 21);
      ground(W, H, groundY, .2, 1);
      if (!light) snow(W, H, t, .75, 31);
      pine(W * .08, groundY + H * .01, H * .19, .24, 3);
      pine(W * .19, groundY - H * .004, H * .11, .2, 4);
      pine(W * .94, groundY + H * .006, H * .15, .22, 5);
      const s = Math.min(W * .82 / 125, H * .3 / 90);
      rock(W * .86, groundY + H * .02, W * .07, .4, 51);
      wolf(W * .52 + lerp(16, 0, st.lie) * s, groundY + H * .02, s, st);
      tufts(W, groundY + H * .022, .45, 61, 7);
      prints(W * .04, H * .86, W * .36, groundY + H * .05, .3);
      foreground(W, H, .22, 91, true);
      present(L);
    }
    // right: the sky barely moves, so ~6 fps is plenty
    if (now - lastR >= 160) {
      lastR = now;
      begin(R);
      const { W, H } = R;
      const light = isLight();
      if (light) sun(W * .58, H * .2, Math.min(W, H) * .085, .85, t);
      else { stars(W, H, t, .55); moon(W * .58, H * .2, Math.min(W, H) * .1, .78); }
      if (light) { cloud(W, W * .1 + t * .9, H * .34, W * .28, .2); birds(W, H, t + 30, .32, 72); }
      ledge(W, H, H * .52, false, .22, 82);
      ridge(W, H, groundY, .2, 22);
      ground(W, H, groundY, .2, 2);
      if (!light) snow(W, H, t, .75, 32);
      pine(W * .1, groundY + H * .008, H * .14, .22, 6);
      pine(W * .8, groundY - H * .002, H * .21, .26, 7);
      pine(W * .93, groundY + H * .01, H * .12, .2, 8);
      // a second wolf, already asleep, curled the other way
      const s2 = Math.min(W * .62 / 125, H * .22 / 90);
      ctx.save(); ctx.translate(W * .46, 0); ctx.scale(-1, 1);
      wolf(0, groundY + H * .018, s2, sleeper(t));
      ctx.restore();
      rock(W * .66, groundY + H * .022, W * .05, .4, 52);
      tufts(W, groundY + H * .022, .45, 62, 6);
      pond(W, H, H * .83, .2);
      foreground(W, H, .22, 92, false);
      present(R);
    }
  }

  measure();
  addEventListener("resize", () => { measure(); lastL = lastR = 0; if (calm) frame(performance.now()); });
  requestAnimationFrame(frame);
})();
