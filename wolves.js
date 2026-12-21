// Dithered scenes in the two margins beside the text, fixed in the window.
// Left: a wolf sitting among a few small pines, breathing and blinking. Right: a second wolf asleep under the moon.
// Right: the moon and stars over a pine ridge.
// Each scene is drawn as soft grey shapes on an offscreen canvas, then redrawn as a grid of
// halftone squares in the theme's art colour.
(function () {
  const elL = document.getElementById("den-l"), elR = document.getElementById("den-r");
  if (!elL || !elR) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // details that can be switched off one at a time
  const FX = {
    moonlight: true,   // a bright edge on each wolf's moon-facing side, and a soft shadow on the snow
    breath: true,      // the sitting wolf's breath shows now and then in the cold
    snowyPines: true,  // snow resting on the pine branches
    treeline: true,    // tiny far pines along the distant hills
    moonRing: true,    // a faint wide ring of light around the moon
  };
  const CELL = 2;                                   // css px per pixel square
  const COLUMN = 760;                               // the page's text column (body max-width)
  let ctx;                                          // the offscreen context currently being drawn

  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = t => t < 0 ? 0 : t > 1 ? 1 : t;
  const ease = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
  // Wolves are drawn in grey and scenery in the red channel; the halftone pass only reads the red.
  const g = v => { const c = Math.round(clamp01(v) * 255); return `rgb(${c},${c},${c})`; };
  const ge = v => `rgb(${Math.round(clamp01(v) * 255)},0,0)`;
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => v / 16 - 0.47);

  // one margin: a visible canvas plus its offscreen source at 2x the cell grid
  function panel(el) {
    const src = document.createElement("canvas");
    return { el, out: el.getContext("2d"), src, ctx: src.getContext("2d", { willReadFrequently: true }), cssW: 0, cssH: 0, cols: 0, rows: 0, W: 0, H: 0 };
  }
  const elB = document.getElementById("den-b");
  const L = panel(elL), R = panel(elR), B = panel(elB);
  let narrow = false;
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
    // too little room for the margins: show the scene as a banner above the name instead
    // (a page can also ask for the banner at a set height with data-h, e.g. the 404 page)
    const fixedH = +elB.dataset.h || 0;
    narrow = fixedH > 0 || L.cssW < 160;
    elB.parentElement.style.display = narrow ? "block" : "none";
    const bw = narrow ? elB.parentElement.clientWidth : 0;
    size(B, bw, fixedH || Math.round(Math.min(230, Math.max(150, bw * .42))));
  }
  function size(p, w, h) {
    p.cssW = w; p.cssH = h;
    p.el.style.width = w + "px"; p.el.style.height = h + "px";
    p.el.width = Math.round(w * dpr); p.el.height = Math.round(h * dpr);
    p.cols = Math.floor(w / CELL); p.rows = Math.floor(h / CELL);
    p.W = p.cols * 2; p.H = p.rows * 2;
    p.src.width = Math.max(1, p.W); p.src.height = Math.max(1, p.H);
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
    { const m = ctx.getTransform(); st.nose = [m.a * 30 + m.c * .5 + m.e, m.b * 30 + m.d * .5 + m.f, Math.hypot(m.a, m.b)]; }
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
    const pc = (t + 2) % 11.4; st.puff = pc < 2.4 ? pc / 2.4 : 0;   // one breath in two shows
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

  // Draws a wolf on its own layer, then adds moonlight: a soft shadow on the snow away from
  // the moon, and a bright rim along the edges that face it. d is the light direction in pixels.
  //
  // The fur is thousands of strokes, so finished drawings are kept and reused. Breathing moves the
  // wolf by less than a pixel, so it is rounded to a few steps, one stored drawing for each; ear
  // and tail movements are brief and always drawn afresh.
  const STEPS = 8;                                  // breathing steps either side of rest
  function litWolf(p, st, draw, d, shadow) {
    const main = ctx, [sx, sy, rx, ry] = shadow;
    if (!p.wolves || p.wolves.W !== p.W || p.wolves.H !== p.H) p.wolves = { W: p.W, H: p.H, kept: new Map() };
    if (FX.moonlight) {
      main.save(); main.setTransform(1, 0, 0, 1, 0, 0);
      main.translate(sx, sy); main.scale(1, ry / rx);
      const gr = main.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, "rgba(0,0,0,.75)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      main.fillStyle = gr; main.beginPath(); main.arc(0, 0, rx, 0, Math.PI * 2); main.fill();
      main.restore();
    }
    st.breath = Math.round(st.breath * STEPS) / STEPS;
    const key = st.ear || st.flick ? null : [st.lie, st.eyes, st.breath].join();
    let pic = p.wolves.kept.get(key);
    if (!pic) {
      // only the part of the panel the wolf can reach
      const x0 = Math.max(0, Math.floor(sx - rx * 1.6)), y0 = Math.max(0, Math.floor(sy - rx * 2.6));
      const w = Math.min(p.W, Math.ceil(sx + rx * 1.8)) - x0, h = Math.min(p.H, Math.ceil(sy + rx * .3)) - y0;
      const layer = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
      const body = layer(), rim = layer();
      ctx = body.getContext("2d"); ctx.translate(-x0, -y0); draw(st); ctx = main;
      if (st.nose) st.nose = [st.nose[0] + x0, st.nose[1] + y0, st.nose[2]];
      const rc = rim.getContext("2d");
      rc.drawImage(body, 0, 0);
      rc.globalCompositeOperation = "destination-out"; rc.drawImage(body, -d[0], -d[1]);
      rc.globalCompositeOperation = "source-in"; rc.fillStyle = "#fff"; rc.fillRect(0, 0, w, h);
      pic = { body, rim, x0, y0, nose: st.nose };
      if (key) p.wolves.kept.set(key, pic);
    }
    st.nose = pic.nose;
    main.save(); main.setTransform(1, 0, 0, 1, 0, 0);
    main.drawImage(pic.body, pic.x0, pic.y0);
    if (FX.moonlight) { main.globalCompositeOperation = "lighter"; main.globalAlpha = .38; main.drawImage(pic.rim, pic.x0, pic.y0); }
    main.restore();
  }
  // a small cloud of breath drifting up from the nose and fading
  function puff(st) {
    if (!FX.breath || !st.puff || !st.nose) return;
    const [x, y, k] = st.nose, u = st.puff;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < 4; i++) {
      const v = (1 - u) * (.85 - i * .15);
      if (v <= 0) continue;
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      const px = x + k * (1 + u * 10 + i * 2.5), py = y - k * (u * 7 + i * 1.6), r = k * (1.6 + u * 4 + i * .8);
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = ge(v); ctx.fill();
    }
    ctx.restore();
  }

  // the moon, with soft craters
  function moon(x, y, r, v) {
    if (v <= .01) return;
    if (FX.moonRing) {
      const ring = ctx.createRadialGradient(x, y, r, x, y, r * 3);
      ring.addColorStop(0, ge(.16)); ring.addColorStop(.55, ge(.1)); ring.addColorStop(.72, ge(.13)); ring.addColorStop(1, ge(0));
      ctx.beginPath(); ctx.arc(x, y, r * 3, 0, Math.PI * 2); ctx.fillStyle = ring; ctx.fill();
    }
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
      if (FX.snowyPines) {                          // snow resting along the top of each tier of branches
        ctx.fillStyle = ge(Math.min(1, v * 2.4));
        for (let k = 0; k < 6; k++) {
          const a = .15 + .7 * hash(seed + 7, i * 13 + k), side = k % 2 ? 1 : -1;
          const px = x + side * w * a * .9, py = lerp(y1 + h * .05, y0, a) - h * .012;
          ctx.beginPath(); ctx.ellipse(px, py, w * .14 * (1 - a * .4) + 1, Math.max(1, h * .014), side * .5, 0, Math.PI * 2); ctx.fill();
        }
      }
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
  function stars(W, H, t, v) {
    for (let i = 0; i < 46; i++) {
      const x = hash(i, 3) * W, y = hash(i, 7) * H * .55, tw = .55 + .45 * Math.sin(t * (.6 + hash(i, 11)) + i);
      const r = hash(i, 13) > .85 ? 2.2 : 1.3;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = g(v * tw * (.55 + .45 * hash(i, 17))); ctx.fill();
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








  // a long flat band of cloud with a stepped, pixel-ragged top, drifting very slowly
  function strata(W, x, y, w, h, v, seed) {
    const span = W + w * 2; x = ((x % span) + span) % span - w;
    const step = 3;
    for (let i = 0; i * step < w; i++) {
      const u = i * step / w, env = Math.sin(u * Math.PI);
      const top = h * env * (.55 + .45 * hash(seed, i >> 2)), bot = h * .25 * env;
      if (top < 1) continue;
      ctx.fillStyle = ge(v * (.75 + .25 * env)); ctx.fillRect(x + i * step, y - top, step, top + bot);
      ctx.fillStyle = ge(v * 1.25); ctx.fillRect(x + i * step, y - top, step, Math.min(2, top));   // lit top edge
    }
  }
  // a full-width range of hills sitting on the horizon; further ranges are taller and fainter
  function range(W, base, peak, v, seed) {
    ctx.beginPath(); ctx.moveTo(0, base);
    for (let x = 0; x <= W; x += 4) {
      // bumps are spaced in pixels, so wide banners get more hills rather than stretched ones
      const y = base - peak * (.55 + .25 * Math.sin(x / 51 + seed) + .2 * Math.sin(x / 20.6 + seed * 2));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, base); ctx.closePath(); ctx.fillStyle = ge(v); ctx.fill();
  }
  // tiny pines standing along the top of a far range
  function treeline(W, base, peak, v, seed) {
    if (!FX.treeline) return;
    ctx.fillStyle = ge(v);
    for (let x = 2, i = 0; x < W; x += 3 + 6 * hash(seed, i++)) {
      if (hash(seed + 1, i) < .3) continue;
      const y = base - peak * (.55 + .25 * Math.sin(x / 51 + seed) + .2 * Math.sin(x / 20.6 + seed * 2));
      const h = 4 + 5 * hash(seed + 2, i), w = h * .32;
      ctx.beginPath(); ctx.moveTo(x - w, y + 1); ctx.lineTo(x, y - h); ctx.lineTo(x + w, y + 1); ctx.closePath(); ctx.fill();
    }
  }
  // a soft glow along the horizon
  function haze(W, y, h, v) {
    const gr = ctx.createLinearGradient(0, y - h, 0, y); gr.addColorStop(0, ge(0)); gr.addColorStop(1, ge(v));
    ctx.fillStyle = gr; ctx.fillRect(0, y - h, W, h);
  }
  // the meadow: rows of dry grass through the snow, small and sparse far off, tall and dense up close
  function field(W, H, y0, from, to, t, v, seed) {
    const rows = 26;
    ctx.lineWidth = 1;
    for (let r = 0; r < rows; r++) {
      const u = r / (rows - 1), y = y0 + (H - y0) * Math.pow(u, 1.5) + 2;
      if (y < from || y >= to) continue;
      const sp = lerp(7, 4, u), h = lerp(2, 15, u * u), lum = lerp(.6, 1.1, u) * v;
      for (let x = hash(seed, r) * sp, i = 0; x < W; x += sp * (.6 + .8 * hash(seed + r, i++))) {
        const sway = Math.sin(t * .5 + x * .04 + r) * h * .12, hh = h * (.6 + .6 * hash(seed + 3, r * 97 + i));
        ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + sway * .4, y - hh * .5, x + sway, y - hh);
        ctx.strokeStyle = ge(lum * (.7 + .5 * hash(seed + 5, i))); ctx.stroke();
      }
    }
  }

  // ---------- halftone ----------
  function present(p) {
    const { out, cols, rows, W } = p;
    out.setTransform(dpr, 0, 0, dpr, 0, 0);
    out.clearRect(0, 0, p.cssW, p.cssH);
    const img = p.ctx.getImageData(0, 0, p.W, p.H).data;
    out.fillStyle = getComputedStyle(p.el).color;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i0 = (r * 2 * W + c * 2) * 4;
      let v = (img[i0] + img[i0 + 4] + img[i0 + W * 4] + img[i0 + W * 4 + 4]) / 1020;
      if (v < .04) continue;
      v = Math.pow(v, 2.1);                    // spread the coat's tones apart so shading reads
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

  // The hills, trees and far grass never move, so each panel draws them once onto its own
  // transparent layer and reuses it until the panel changes size.
  function still(p, paint) {
    if (!p.still || p.still.width !== p.W || p.still.height !== p.H) {
      p.still = document.createElement("canvas"); p.still.width = p.W; p.still.height = p.H;
      const main = ctx;
      ctx = p.still.getContext("2d"); paint(); ctx = main;
    }
    ctx.drawImage(p.still, 0, 0);
  }

  const start = performance.now();
  let lastL = 0, lastR = 0;
  function frame(now) {
    if (!calm) requestAnimationFrame(frame);
    if (document.hidden) return;
    const t = (now - start) / 1000, st = behave(t);
    if (narrow) {
      // the banner: both wolves in one wide scene, the moon over the sleeping one
      if (now - lastL < 90 || !B.cssW) return;
      lastL = now;
      begin(B);
      const { W, H } = B, gy = H * .66;
      stars(W, H * 1.4, t, .4);
      moon(W * .8, H * .2, H * .1, .78);
      strata(W, W * .05 + t * .6, H * .16, W * .4, H * .05, .2, 11);
      strata(W, W * .55 + t * .4, H * .36, W * .3, H * .03, .18, 12);
      const base = gy + H * .03;
      still(B, () => {
        range(W, gy, H * .22, .2, 15);
        treeline(W, gy, H * .22, .24, 15);
        haze(W, gy - H * .05, H * .08, .14);
        range(W, gy, H * .11, .3, 16);
        ground(W, H, gy, .22, 10);
        pine(W * .07, gy + H * .01, H * .4, .32, 3);
        pine(W * .15, gy - H * .004, H * .24, .28, 4);
        pine(W * .55, gy, H * .3, .3, 5);
        pine(W * .94, gy + H * .01, H * .34, .3, 7);
        field(W, H, gy, 0, base, 0, .36, 63);
      });
      snow(W, H, t, .75, 33);
      const s = Math.min(W * .32 / 125, H * .55 / 90);
      litWolf(B, st, () => wolf(W * .32, base, s, st), [3, -3], [W * .32 - s * 12, base + s, s * 50, s * 6]);
      puff(st);
      const s3 = s * .78;
      litWolf(B, sleeper(t), z => { ctx.translate(W * .76, 0); ctx.scale(-1, 1); wolf(0, base, s3, z); },
        [1, -4], [W * .76 - s3 * 10, base + s3, s3 * 62, s3 * 6]);
      field(W, H, gy, base, H, t, .36, 63);
      present(B);
      return;
    }
    const groundY = L.H * .74;

    // Each side is one continuous landscape, layered by depth like a painted backdrop:
    // sky with bands of cloud at several heights, receding hill ranges on the horizon,
    // then a meadow whose grass grows taller toward the bottom edge.
    function sky(W, H, seed) {
      stars(W, H, t, .4);
      strata(W, W * .1 + t * .6, H * .12, W * .7, H * .03, .22, seed + 1);
      strata(W, W * .6 + t * .45, H * .31, W * .55, H * .022, .2, seed + 2);
      strata(W, W * .2 + t * .3, H * .47, W * .45, H * .014, .18, seed + 3);
      strata(W, W * .7 + t * .2, H * .58, W * .35, H * .008, .16, seed + 4);
    }
    function hills(W, H, seed) {
      range(W, groundY, H * .13, .2, seed + 5);
      treeline(W, groundY, H * .13, .24, seed + 5);
      haze(W, groundY - H * .03, H * .05, .14);
      range(W, groundY, H * .065, .3, seed + 6);
      ground(W, H, groundY, .22, seed);
    }

    // left: the sitting wolf, ~11 fps (its idle is slow)
    if (now - lastL >= 90) {
      lastL = now;
      begin(L);
      const { W, H } = L;
      const base = groundY + H * .02;
      sky(W, H, 20);
      still(L, () => {
        hills(W, H, 20);
        pine(W * .08, groundY + H * .01, H * .19, .32, 3);
        pine(W * .19, groundY - H * .004, H * .11, .28, 4);
        pine(W * .94, groundY + H * .006, H * .15, .3, 5);
        field(W, H, groundY, 0, base, 0, .36, 61);
      });
      snow(W, H, t, .75, 31);
      const s = Math.min(W * .82 / 125, H * .3 / 90);
      litWolf(L, st, () => wolf(W * .52, base, s, st), [3, -3], [W * .52 - s * 12, base + s, s * 50, s * 6]);
      puff(st);
      field(W, H, groundY, base, H, t, .36, 61);
      present(L);
    }
    // right: the sleeping wolf under the moon, ~6 fps
    if (now - lastR >= 160) {
      lastR = now;
      begin(R);
      const { W, H } = R;
      const base = groundY + H * .018;
      moon(W * .58, H * .2, Math.min(W, H) * .1, .78);
      sky(W, H, 40);
      still(R, () => {
        hills(W, H, 40);
        pine(W * .1, groundY + H * .008, H * .14, .3, 6);
        pine(W * .8, groundY - H * .002, H * .21, .34, 7);
        pine(W * .93, groundY + H * .01, H * .12, .28, 8);
        field(W, H, groundY, 0, base, 0, .36, 62);
      });
      snow(W, H, t, .75, 32);
      const s2 = Math.min(W * .62 / 125, H * .22 / 90);
      litWolf(R, sleeper(t), z => { ctx.translate(W * .46, 0); ctx.scale(-1, 1); wolf(0, base, s2, z); },
        [2, -4], [W * .46 - s2 * 10, base + s2, s2 * 62, s2 * 6]);
      field(W, H, groundY, base, H, t, .36, 62);
      present(R);
    }
  }

  measure();
  addEventListener("resize", () => { measure(); lastL = lastR = 0; if (calm) frame(performance.now()); });
  requestAnimationFrame(frame);
})();
