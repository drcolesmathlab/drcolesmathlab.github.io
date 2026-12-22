/*
 * board.js — the coordinate grid: the laser, the mirrors, the target and the beam.
 *
 * Canvas 2D, drawn from scratch every frame. The board knows nothing about answers:
 * app.js hands it a list of beam segments (from puzzle.js's shotPlan) and it animates
 * them, calling back at each bounce, at the target or at a miss.
 *
 * World coordinates are the puzzle's own (x right, y up). The canvas shows the grid
 * plus EDGE units of margin on every side, which is where the axis numbers sit and
 * where a missed beam leaves the board.
 *
 * Version B adds three things, all of them idle in Version A: walls, dotted sight
 * lines along the planned path (marked where a wall cuts one), and a cursor for
 * putting a mirror down on a grid point.
 */
(function (SL) {
  'use strict';

  var EDGE = 0.7;
  /* One colour per leg, shared with the leg tabs so a beam and its formula match.
     Colour is never the only signal: legs are also numbered and named. */
  var LEG_COLORS = ['#00d4ff', '#ffcc00', '#c77dff', '#ff9500'];
  /* The rise (up and down) and the run (across) each have a colour of their own wherever
     they are drawn, so the two are never the same colour (asked for on 2026-12-21).
     Pink and lime differ in lightness and on the blue-yellow axis, so they stay apart
     for the common kinds of colour blindness; the names "Rise" and "Run" are there too. */
  var RISE_COLOR = '#ff6ec7', RUN_COLOR = '#b6f23a';
  var CONFETTI = ['#00d4ff', '#00ff7f', '#ffcc00', '#ff3355', '#bb55ff', '#ff9500', '#ffffff'];
  var SANS = "Nunito, 'Avenir Next', 'Segoe UI', sans-serif";
  var MONO = "'Space Mono', 'SF Mono', Consolas, monospace";
  var TAU = Math.PI * 2;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function unit(x, y) { var l = Math.sqrt(x * x + y * y) || 1; return { x: x / l, y: y / l }; }

  function create(canvas) {
    var ctx = canvas.getContext('2d');
    var P = SL.Puzzle;
    var S = {
      puzzle: null, size: 0, dpr: 1, scale: 1, lo: 0, hi: 1,
      active: -1, aim: null, aimNow: -Math.PI / 4,
      showCoords: true, reduced: false,
      shot: null, lit: [], ghost: null, review: -1, won: false, charge: 0,
      particles: [], rings: [], shake: 0, flash: 0, flashColor: '#ffffff',
      mirrors: {}, mirrorGlow: {}, labels: [],
      sight: [], cursor: null, placing: false, onCell: null, onHover: null, hover: '',
      // the measuring level: is the tool on, the measurement on show, a drag under way,
      // and the first of two taps (for measuring without dragging)
      measure: false, seg: null, drag: null, anchor: null, onMeasure: null,
      // Level 1: the laser is pointed in two drags, the rise and then the run. `pointing` is
      // what there is to draw ({ rise, run, step }), `aimDrag` the drag under way.
      aimTool: false, pointing: null, aimDrag: null, onAim: null,
      // Level 2: the rise and the run the student's own formula boxes make, drawn as arrows
      live: null,
      // what this frame has to write (TEXT, below), and the rise and run lines it keeps off
      taken: [], tags: [], avoid: [], boxes: [],
      large: false, root: 16, edge: EDGE,
      t: 0, last: 0, onPick: null
    };

    function sx(x) { return (x - S.lo) * S.scale; }
    function sy(y) { return (S.hi - y) * S.scale; }
    function nodeR() { return clamp(S.scale * 0.4, 8, 22); }
    /* Text on the canvas follows the page's root size (so a device's text-size setting
       scales it), and in large-text mode none of it is under 18 point (1.5rem). */
    function textMin() { return S.large ? 1.5 * S.root : 0; }
    function fontPx() { return Math.max(textMin(), clamp(S.size / 36, 11, 19) * S.root / 16); }
    function tickPx() { return Math.max(textMin(), clamp(S.scale * 0.4, 9, 15) * S.root / 16); }

    /* The margin round the grid, then the scale. In Quadrant I the axis numbers sit in
       the margin, so bigger numbers need a wider one. */
    function fit() {
      var p = S.puzzle, span = p.max - p.min;
      S.root = parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
      S.edge = EDGE;
      S.lo = p.min - EDGE; S.hi = p.max + EDGE;
      if (!S.size) return;
      S.scale = S.size / (S.hi - S.lo);
      var room = tickPx() * 1.7;
      if (p.min >= 0 && room > EDGE * S.scale && S.size > room * 3) {
        S.edge = Math.min(3, room * span / (S.size - 2 * room));
        S.lo = p.min - S.edge; S.hi = p.max + S.edge;
        S.scale = S.size / (S.hi - S.lo);
      }
    }

    /* ── geometry that depends on the puzzle or the size ─────────────────── */

    /* Each mirror is turned so the true path really does reflect off it: its normal
       bisects the way back to the last point and the way on to the next. */
    function placeMirrors() {
      S.mirrors = {};
      var n = S.puzzle.nodes;
      for (var i = 1; i < n.length - 1; i++) {
        var a = unit(n[i - 1].x - n[i].x, n[i - 1].y - n[i].y);
        var b = unit(n[i + 1].x - n[i].x, n[i + 1].y - n[i].y);
        var nm = unit(a.x + b.x, a.y + b.y);
        // A student can put a mirror in a straight line between its neighbours, where
        // there is no turn to bisect. Stand it across the path.
        if (Math.abs(a.x + b.x) < 1e-9 && Math.abs(a.y + b.y) < 1e-9) nm = { x: -a.y, y: a.x };
        S.mirrors[i] = { nx: nm.x, ny: -nm.y, tx: -nm.y, ty: -nm.x };   // screen space (y down)
      }
    }
    function mirrorHalf() { return clamp(S.scale * 0.62, 12, 30); }

    function labelText(node) {
      return {
        name: node.short,
        // In large text a tag carries the name only; app.js lists the coordinates under the grid.
        // On a small grid (a phone) too: the card under it gives the two points of the leg.
        coords: S.showCoords && !S.large && S.size >= 300 ? '(' + P.fmtNum(node.x) + ', ' + P.fmtNum(node.y) + ')' : ''
      };
    }

    function rectHitsSeg(r, x1, y1, x2, y2) {       // Liang–Barsky
      var dx = x2 - x1, dy = y2 - y1, t0 = 0, t1 = 1;
      var p = [-dx, dx, -dy, dy], q = [x1 - r.x, r.x + r.w - x1, y1 - r.y, r.y + r.h - y1];
      for (var i = 0; i < 4; i++) {
        if (p[i] === 0) { if (q[i] < 0) return false; continue; }
        var t = q[i] / p[i];
        if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
        else { if (t < t0) return false; if (t < t1) t1 = t; }
      }
      return true;
    }
    function wallRect(w) {
      return { x: sx(w.x0), y: sy(w.y1), w: (w.x1 - w.x0) * S.scale, h: (w.y1 - w.y0) * S.scale };
    }
    function rectsOverlap(a, b) {
      return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    }

    /* Put each name tag where it is out of the beam's way: start on the side facing
       away from the path and take the nearest spot that is on the board and clear. */
    function layout() {
      S.labels = [];
      if (!S.puzzle || !S.size) return;
      var nodes = S.puzzle.nodes, fs = fontPx(), r = nodeR(), half = mirrorHalf();
      var order = [0, nodes.length - 1];
      for (var m = 1; m < nodes.length - 1; m++) order.push(m);

      order.forEach(function (i) {
        var node = nodes[i], txt = labelText(node);
        ctx.font = '800 ' + fs + 'px ' + SANS;
        var wName = ctx.measureText(txt.name).width;
        ctx.font = 'bold ' + fs + 'px ' + MONO;
        var wNum = txt.coords ? ctx.measureText(txt.coords).width + fs * 0.4 : 0;
        var w = wName + wNum + fs * 0.9, h = fs * 1.55;
        var cx = sx(node.x), cy = sy(node.y);

        var pref;
        if (node.kind === 'mirror') pref = { x: -S.mirrors[i].nx, y: -S.mirrors[i].ny };
        else {
          var other = nodes[node.kind === 'laser' ? 1 : i - 1];
          pref = unit(node.x - other.x, -(node.y - other.y));
        }
        var base = Math.atan2(pref.y, pref.x), best = null;
        for (var far = 0; far < 4; far++) for (var k = 0; k < 16; k++) {   // close by first, then further out
          var turn = Math.ceil(k / 2) * (TAU / 16) * (k % 2 ? 1 : -1);
          var ang = base + turn, c = Math.cos(ang), s = Math.sin(ang);
          var reach = node.kind === 'mirror' ? 9 + half * Math.abs(c * S.mirrors[i].tx + s * S.mirrors[i].ty) : r + 7;
          reach += far * h * 0.7;
          var rect = { x: cx + c * (reach + w / 2) - w / 2, y: cy + s * (reach + h / 2) - h / 2, w: w, h: h };
          var cost = Math.abs(turn) / Math.PI * 30 + far * 40;
          var over = Math.max(0, 3 - rect.x) + Math.max(0, rect.x + w - (S.size - 3)) +
                     Math.max(0, 3 - rect.y) + Math.max(0, rect.y + h - (S.size - 3));
          if (over > 0) cost += 1000 + over;
          var pad = { x: rect.x - 4, y: rect.y - 4, w: w + 8, h: h + 8 }, j;
          for (j = 0; j < S.labels.length; j++) if (rectsOverlap(pad, S.labels[j].rect)) cost += 5000;
          for (j = 0; j < S.puzzle.legs.length; j++) {
            var A = nodes[S.puzzle.legs[j].from], B = nodes[S.puzzle.legs[j].to];
            if (rectHitsSeg(pad, sx(A.x), sy(A.y), sx(B.x), sy(B.y))) cost += 60;
          }
          for (j = 0; j < nodes.length; j++) {
            if (j === i) continue;
            var ox = sx(nodes[j].x), oy = sy(nodes[j].y), rr = Math.max(r, half) + 2;
            if (rectsOverlap(pad, { x: ox - rr, y: oy - rr, w: rr * 2, h: rr * 2 })) cost += 120;
          }
          var walls = S.puzzle.walls || [];
          for (j = 0; j < walls.length; j++) {
            var wr = wallRect(walls[j]);
            if (rectsOverlap(pad, wr)) cost += 45;
          }
          for (j = 0; j < S.sight.length; j++) {         // keep off the cross that marks a cut leg
            var cut = S.sight[j].hit;
            if (cut && rectsOverlap(pad, { x: sx(cut.x) - 9, y: sy(cut.y) - 9, w: 18, h: 18 })) cost += 90;
          }
          // Prefer not to sit on the axis numbers (the strips under and left of the axes).
          var tick = tickPx(), ax0 = sx(0), ay0 = sy(0);
          if (rectsOverlap(rect, { x: 0, y: ay0 + 2, w: S.size, h: tick * 1.7 })) cost += 22;
          if (rectsOverlap(rect, { x: ax0 - tick * 2.4, y: 0, w: tick * 2.4 - 2, h: S.size })) cost += 22;
          if (!best || cost < best.cost) best = { cost: cost, rect: rect };
        }
        S.labels.push({ node: i, rect: best.rect, name: txt.name, coords: txt.coords, wName: wName, fs: fs });
      });
    }

    function resize() {
      var box = canvas.getBoundingClientRect();
      var size = Math.round(box.width);
      if (!size) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      if (size !== S.size || dpr !== S.dpr) {
        S.size = size; S.dpr = dpr;
        canvas.width = Math.round(size * dpr);
        canvas.height = Math.round(size * dpr);
      }
      if (S.puzzle) { fit(); layout(); }
    }

    /* ── effects ─────────────────────────────────────────────────────────── */

    function spark(x, y, count, colors, speed, ttl, size) {
      if (S.reduced) return;
      for (var i = 0; i < count; i++) {
        var a = Math.random() * TAU, v = speed * (0.25 + Math.random() * 0.75);
        S.particles.push({
          x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
          life: 0, ttl: ttl * (0.5 + Math.random() * 0.7),
          color: colors[Math.floor(Math.random() * colors.length)],
          size: size * (0.5 + Math.random()), grav: 0, drag: 2.2
        });
      }
    }
    function confetti(x, y, count) {
      if (S.reduced) return;
      for (var i = 0; i < count; i++) {
        var a = Math.random() * TAU, v = S.size * (0.25 + Math.random() * 0.75);
        S.particles.push({
          x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - S.size * 0.25,
          life: 0, ttl: 0.9 + Math.random() * 0.9,
          color: CONFETTI[Math.floor(Math.random() * CONFETTI.length)],
          size: 2.5 + Math.random() * 3.5, grav: S.size * 0.9, drag: 1.6,
          spin: Math.random() * TAU, vspin: (Math.random() - 0.5) * 16, flake: true
        });
      }
    }
    function ring(x, y, color, speed, ttl, width) {
      if (S.reduced) return;
      S.rings.push({ x: x, y: y, r: 2, vr: speed, life: 0, ttl: ttl, color: color, width: width });
    }

    /* ── the shot ────────────────────────────────────────────────────────── */

    function segOf(step) {
      return {
        leg: step.leg, outcome: step.outcome, to: step.outcome === 'hit' ? S.puzzle.legs[step.leg].to : -1,
        ax: step.from.x, ay: step.from.y, bx: step.end.x, by: step.end.y,
        color: LEG_COLORS[step.leg % LEG_COLORS.length]
      };
    }

    function settle(segs) {
      S.lit = segs.filter(function (s) { return s.outcome === 'hit'; });
      var last = segs[segs.length - 1];
      S.ghost = last && last.outcome !== 'hit' ? last : null;
      S.shot = null;
      S.charge = 0;
    }

    function fire(steps, cb) {
      cb = cb || {};
      var segs = steps.map(segOf);
      S.ghost = null; S.lit = []; S.review = -1; S.won = false;
      S.particles = []; S.rings = [];
      if (!segs.length) { if (cb.onDone) cb.onDone(); return; }

      if (S.reduced) {                       // no travel: show where the beam went, at once
        if (cb.onLaunch) cb.onLaunch();
        segs.forEach(function (s, i) {
          if (s.outcome !== 'hit') { if (cb.onMiss) cb.onMiss(s.leg); }
          else if (i === S.puzzle.legs.length - 1) { S.won = true; if (cb.onTarget) cb.onTarget(); }
          else if (cb.onBounce) cb.onBounce(s.leg);
        });
        settle(segs);
        if (cb.onDone) cb.onDone();
        return;
      }
      S.shot = { segs: segs, i: 0, phase: 'charge', t: 0, head: 0, fade: 1, cb: cb };
      if (cb.onCharge) cb.onCharge();
    }

    function arrive(sh) {
      var s = sh.segs[sh.i], x = sx(s.bx), y = sy(s.by), cb = sh.cb;
      if (s.outcome === 'hit' && sh.i === S.puzzle.legs.length - 1) {
        S.won = true;
        confetti(x, y, 110);
        spark(x, y, 40, ['#ffffff', '#ffcc00', '#ff3355'], S.size * 0.9, 0.7, 2.6);
        ring(x, y, '#ffffff', S.size * 0.9, 0.5, 5);
        ring(x, y, '#ffcc00', S.size * 0.6, 0.7, 4);
        ring(x, y, '#00ff7f', S.size * 0.35, 0.9, 3);
        S.shake = 11; S.flash = 0.5; S.flashColor = '#ffffff';
        sh.phase = 'celebrate'; sh.t = 0;
        if (cb.onTarget) cb.onTarget();
      } else if (s.outcome === 'hit') {
        spark(x, y, 22, ['#ffffff', s.color, '#bfefff'], S.size * 0.55, 0.45, 2.2);
        ring(x, y, '#ffffff', S.size * 0.45, 0.35, 3);
        S.mirrorGlow[s.to] = 1;
        S.shake = Math.max(S.shake, 4);
        sh.phase = 'hold'; sh.t = 0;
        if (cb.onBounce) cb.onBounce(s.leg);
      } else {
        spark(x, y, 26, [s.color, '#8f97ba', '#ffffff'], S.size * 0.4, 0.6, 2);
        ring(x, y, s.color, S.size * 0.25, 0.45, 2);
        S.shake = Math.max(S.shake, 5);
        sh.phase = 'fizzle'; sh.t = 0;
        if (cb.onMiss) cb.onMiss(s.leg);
      }
    }

    function update(dt) {
      var i, p;
      // The barrel swings to the aim. With no slope yet it idles, slowly scanning.
      var want = S.aim !== null ? S.aim : -Math.PI / 4 + Math.sin(S.t * 1.1) * 0.35;
      var diff = Math.atan2(Math.sin(want - S.aimNow), Math.cos(want - S.aimNow));
      S.aimNow += S.reduced ? diff : diff * (1 - Math.exp(-dt * 9));

      for (i = S.particles.length - 1; i >= 0; i--) {
        p = S.particles[i];
        p.life += dt;
        if (p.life >= p.ttl) { S.particles.splice(i, 1); continue; }
        var k = Math.exp(-p.drag * dt);
        p.vx *= k; p.vy = p.vy * k + p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.flake) p.spin += p.vspin * dt;
      }
      for (i = S.rings.length - 1; i >= 0; i--) {
        p = S.rings[i];
        p.life += dt; p.r += p.vr * dt;
        if (p.life >= p.ttl) S.rings.splice(i, 1);
      }
      S.shake *= Math.exp(-dt * 9);
      S.flash *= Math.exp(-dt * 6);
      for (var key in S.mirrorGlow) S.mirrorGlow[key] *= Math.exp(-dt * 3.5);

      var sh = S.shot;
      if (!sh) return;
      sh.t += dt;
      if (sh.phase === 'charge') {
        S.charge = Math.min(1, sh.t / 0.42);
        if (sh.t >= 0.42) {
          sh.phase = 'travel'; sh.t = 0; sh.head = 0;
          S.shake = Math.max(S.shake, 3);
          if (sh.cb.onLaunch) sh.cb.onLaunch();
        }
      } else if (sh.phase === 'travel') {
        var s = sh.segs[sh.i];
        var len = Math.sqrt((s.bx - s.ax) * (s.bx - s.ax) + (s.by - s.ay) * (s.by - s.ay));
        sh.head = Math.min(1, sh.t / clamp(len / 22, 0.18, 0.55));
        var hx = sx(s.ax + (s.bx - s.ax) * sh.head), hy = sy(s.ay + (s.by - s.ay) * sh.head);
        spark(hx, hy, 2, [s.color, '#ffffff'], S.size * 0.12, 0.35, 1.6);
        if (sh.head >= 1) arrive(sh);
      } else if (sh.phase === 'hold') {
        if (sh.t >= 0.09) { sh.i++; sh.phase = 'travel'; sh.t = 0; sh.head = 0; }
      } else if (sh.phase === 'celebrate') {
        if (sh.t >= 0.95) { var done = sh.cb.onDone; settle(sh.segs); if (done) done(); }
      } else if (sh.phase === 'fizzle') {
        sh.fade = Math.max(0, 1 - sh.t / 0.65);
        if (sh.t >= 0.65) { var after = sh.cb.onDone; settle(sh.segs); if (after) after(); }
      }
    }

    /* ── drawing ─────────────────────────────────────────────────────────── */

    function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
    function crisp(v) { return Math.round(v) + 0.5; }

    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function drawGrid() {
      var p = S.puzzle, k;
      var g = ctx.createRadialGradient(S.size * 0.5, S.size * 0.42, S.size * 0.05, S.size * 0.5, S.size * 0.5, S.size * 0.8);
      g.addColorStop(0, '#101331'); g.addColorStop(1, '#060714');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S.size, S.size);

      ctx.lineWidth = 1;
      for (k = p.min; k <= p.max; k++) {
        ctx.strokeStyle = k % 5 === 0 ? 'rgba(143,151,186,.3)' : 'rgba(143,151,186,.15)';
        line(crisp(sx(k)), sy(p.max), crisp(sx(k)), sy(p.min));
        line(sx(p.min), crisp(sy(k)), sx(p.max), crisp(sy(k)));
      }

      // Axes, with an arrow wherever the plane carries on.
      var ext = 0.48, a = clamp(S.scale * 0.2, 4, 8);
      var x0 = sx(0), y0 = sy(0);
      var left = sx(p.min - (p.min < 0 ? ext : 0)), right = sx(p.max + ext);
      var bottom = sy(p.min - (p.min < 0 ? ext : 0)), top = sy(p.max + ext);
      ctx.strokeStyle = ctx.fillStyle = 'rgba(238,242,255,.82)';
      ctx.lineWidth = 2;
      line(left, crisp(y0) - 0.5, right, crisp(y0) - 0.5);
      line(crisp(x0) - 0.5, bottom, crisp(x0) - 0.5, top);
      function arrow(x, y, dx, dy) {
        ctx.beginPath();
        ctx.moveTo(x + dx * a, y + dy * a);
        ctx.lineTo(x - dy * a * 0.6, y + dx * a * 0.6);
        ctx.lineTo(x + dy * a * 0.6, y - dx * a * 0.6);
        ctx.closePath(); ctx.fill();
      }
      arrow(right, y0, 1, 0); arrow(x0, top, 0, -1);
      if (p.min < 0) { arrow(left, y0, -1, 0); arrow(x0, bottom, 0, 1); }
    }

    /* ── TEXT ────────────────────────────────────────────────────────────────
       All of it is drawn last, in front of the beams, the walls and everything else, and no
       two pieces ever overlap (Dr. Cole, 2026-12-22). The points' name tags are placed by
       layout(). The other tags (rise, run, a mirror's coordinates) are placed around those
       by place(). An axis number or name that a tag needs the room of is left out. */
    function drawText() {
      var i;
      S.boxes = S.taken.slice();
      drawNumbers();
      drawAxisNames();
      drawLabels();
      for (i = 0; i < S.tags.length; i++) S.tags[i]();
    }
    /* A bare number or letter on an axis: with a dark edge, so it reads in front of a beam. */
    function axisText(t, x, y, fs) {
      var w = ctx.measureText(t).width, left = ctx.textAlign === 'right' ? x - w : x - w / 2;
      var box = { x: left, y: y - fs * 0.45, w: w, h: fs * 0.9 }, r = nodeR();
      if (S.boxes.some(function (b) { return rectsOverlap(b, { x: box.x - 1, y: box.y - 1, w: w + 2, h: box.h + 2 }); })) return;
      // On top of the laser, a mirror or the target it could not be read, so it is left out.
      if (S.puzzle.nodes.some(function (n) { return Math.abs(sx(n.x) - left - w / 2) < r + w / 4 && Math.abs(sy(n.y) - y) < r + fs / 4; })) return;
      S.boxes.push(box);
      ctx.strokeText(t, x, y); ctx.fillText(t, x, y);
    }

    /* The numbers along the axes: every unit when there is room, every second one when
       there is not. */
    function drawNumbers() {
      var p = S.puzzle, k, x0 = sx(0), y0 = sy(0);
      var step = S.scale >= 30 ? 1 : 2;
      var fs = tickPx(), big = S.large || S.root !== 16, zero = true;
      ctx.font = 'bold ' + fs + 'px ' + MONO;
      if (big) {                             // bigger numbers: as many as fit without touching
        var wMin = ctx.measureText(P.fmtNum(p.min)).width, w0 = ctx.measureText('0').width;
        var widest = Math.max(wMin, ctx.measureText(P.fmtNum(p.max)).width);
        var need = Math.max(widest * 1.3, fs * 1.15);
        // With four quadrants the first number down the y-axis must clear the row of
        // numbers under the x-axis.
        if (p.min < 0) need = Math.max(need, fs * 1.8);
        step = S.scale >= need ? 1 : S.scale * 2 >= need ? 2 : S.scale * 4 >= need ? 4 : 5;
        // The 0 at the origin goes when it would run into the first negative number.
        if (p.min < 0) zero = step * S.scale - ctx.measureText(P.fmtNum(-step)).width / 2 - fs * 0.45 - w0 >= fs * 0.8;
      }
      ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(3, fs * 0.28); ctx.strokeStyle = '#090a1c';
      function put(t, x, y) { axisText(t, x, y, fs); }
      ctx.fillStyle = '#c3cae6';
      ctx.textBaseline = 'middle';
      for (k = p.min; k <= p.max; k++) {
        if (k === 0 || k % step !== 0) continue;
        ctx.textAlign = 'center';
        put(P.fmtNum(k), sx(k), y0 + fs * 0.95);
        ctx.textAlign = 'right';
        put(P.fmtNum(k), x0 - fs * 0.45, sy(k));
      }
      ctx.textAlign = 'right';
      if (zero) put('0', x0 - fs * 0.45, y0 + fs * 0.95);
    }

    /* The x and y at the ends of the axes. */
    function drawAxisNames() {
      var p = S.puzzle, ext = 0.48, a = clamp(S.scale * 0.2, 4, 8), fs = tickPx();
      var x0 = sx(0), y0 = sy(0), right = sx(p.max + ext), top = sy(p.max + ext);
      ctx.textBaseline = 'middle';
      ctx.font = 'italic 800 ' + (fs + 2) + 'px ' + SANS;
      ctx.fillStyle = '#eef2ff';
      ctx.textAlign = 'center';
      axisText('x', right - a, y0 - fs * 0.95, fs);
      axisText('y', x0 + fs * 0.95, Math.max(top + a, fs * 0.85 + 3), fs);
    }

    function beam(x1, y1, x2, y2, color, alpha) {
      var w = clamp(S.size / 560, 0.7, 1.5);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha * 0.2; ctx.lineWidth = 15 * w; line(x1, y1, x2, y2);
      ctx.globalAlpha = alpha * 0.5; ctx.lineWidth = 7 * w; line(x1, y1, x2, y2);
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = alpha; ctx.lineWidth = 2.4 * w; line(x1, y1, x2, y2);
      ctx.restore();
    }

    function drawBeams() {
      var i, s, sh = S.shot;
      if (S.ghost) {                         // where the last missed shot went
        s = S.ghost;
        ctx.save();
        ctx.strokeStyle = s.color; ctx.globalAlpha = 0.6; ctx.lineWidth = 2;
        ctx.setLineDash([3, 7]); ctx.lineCap = 'round';
        line(sx(s.ax), sy(s.ay), sx(s.bx), sy(s.by));
        ctx.setLineDash([]);
        var ex = sx(s.bx), ey = sy(s.by), c = 5;
        ex = clamp(ex, c + 2, S.size - c - 2); ey = clamp(ey, c + 2, S.size - c - 2);
        ctx.globalAlpha = 0.9; ctx.lineWidth = 2.5;
        line(ex - c, ey - c, ex + c, ey + c); line(ex - c, ey + c, ex + c, ey - c);
        ctx.restore();
      }
      var glow = S.won ? 0.82 + 0.14 * Math.sin(S.t * 3) : 0.5;
      for (i = 0; i < S.lit.length; i++) {
        s = S.lit[i];
        beam(sx(s.ax), sy(s.ay), sx(s.bx), sy(s.by), s.color, glow);
      }
      if (S.won && !S.reduced) {             // light running along the finished path
        for (i = 0; i < S.lit.length; i++) {
          s = S.lit[i];
          var f = (S.t * 0.9 + i * 0.37) % 1;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = '#ffffff'; ctx.shadowColor = s.color; ctx.shadowBlur = 12;
          ctx.beginPath();
          ctx.arc(sx(s.ax + (s.bx - s.ax) * f), sy(s.ay + (s.by - s.ay) * f), 3.2, 0, TAU);
          ctx.fill(); ctx.restore();
        }
      }
      if (sh && sh.phase !== 'charge') {
        for (i = 0; i <= sh.i && i < sh.segs.length; i++) {
          s = sh.segs[i];
          var h = i < sh.i ? 1 : sh.head;
          var hx = sx(s.ax + (s.bx - s.ax) * h), hy = sy(s.ay + (s.by - s.ay) * h);
          beam(sx(s.ax), sy(s.ay), hx, hy, s.color, sh.fade);
          if (i === sh.i && sh.phase === 'travel') {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = '#ffffff'; ctx.shadowColor = s.color; ctx.shadowBlur = 22;
            ctx.beginPath(); ctx.arc(hx, hy, 5, 0, TAU); ctx.fill();
            ctx.restore();
          }
        }
      }
    }

    /* Version B: a wall is a solid bar between two grid lines. Hatched as well as
       coloured, so it reads as solid without relying on colour. */
    function drawWalls() {
      var walls = S.puzzle.walls;
      if (!walls || !walls.length) return;
      walls.forEach(function (w) {
        var r = wallRect(w), rad = Math.min(r.w, r.h) / 2;
        ctx.save();
        ctx.shadowColor = 'rgba(5,6,16,.9)'; ctx.shadowBlur = 6;
        var g = ctx.createLinearGradient(r.x, r.y, r.x + (w.dir === 'v' ? r.w : 0), r.y + (w.dir === 'v' ? 0 : r.h));
        g.addColorStop(0, '#59629a'); g.addColorStop(1, '#343b6b');
        ctx.fillStyle = g;
        roundRect(r.x, r.y, r.w, r.h, rad); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = 'rgba(238,242,255,.34)'; ctx.lineWidth = 1.5;
        var step = clamp(S.scale * 0.3, 6, 11), span = r.w + r.h;
        for (var k = -span; k < span; k += step) line(r.x + k, r.y + r.h, r.x + k + r.h, r.y);
        ctx.restore();
        ctx.strokeStyle = '#dfe5ff'; ctx.lineWidth = 1.5;
        roundRect(r.x, r.y, r.w, r.h, rad); ctx.stroke();
        ctx.restore();
      });
    }

    function cross(x, y, c, color, width) {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
      line(x - c, y - c, x + c, y + c); line(x - c, y + c, x + c, y - c);
    }

    /* Version B: the planned path, as fine dots from point to point. A leg that a wall
       (or another point) cuts is drawn up to the cut and marked there with a cross. */
    function drawSight() {
      if (!S.sight.length || S.shot || S.won) return;
      ctx.save();
      ctx.lineCap = 'round';
      S.sight.forEach(function (s) {
        var ax = sx(s.ax), ay = sy(s.ay), bx = sx(s.bx), by = sy(s.by);
        ctx.setLineDash([1.5, 6]);
        if (!s.hit) {
          ctx.strokeStyle = s.color; ctx.globalAlpha = s.preview ? 0.95 : 0.7; ctx.lineWidth = 2;
          line(ax, ay, bx, by);
          return;
        }
        var hx = sx(s.hit.x), hy = sy(s.hit.y);
        ctx.strokeStyle = '#ffa733'; ctx.globalAlpha = 0.95; ctx.lineWidth = 2;
        line(ax, ay, hx, hy);
        ctx.strokeStyle = '#8f97ba'; ctx.globalAlpha = 0.45;
        line(hx, hy, bx, by);
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        cross(hx, hy, 6, '#050610', 6);
        cross(hx, hy, 5, '#ffa733', 3);
      });
      ctx.restore();
    }

    /* Version B: where the mirror being placed would go. */
    function drawCursor() {
      var c = S.cursor;
      if (!c || S.shot || S.won) return;
      var x = sx(c.x), y = sy(c.y), r = mirrorHalf() * 0.8, fs = fontPx();
      ctx.save();
      ctx.strokeStyle = c.ok === false ? '#ffa733' : '#ffffff'; ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 5]); ctx.lineDashOffset = -S.t * 14;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(x, y, 3.5, 0, TAU); ctx.fill();
      if (S.showCoords) {
        var text = '(' + P.fmtNum(c.x) + ', ' + P.fmtNum(c.y) + ')';
        var box = tagBox(text), away = r + box.h / 2 + 6, beside = r + box.w / 2 + 6;
        place(text, [[x, y - away], [x, y + away], [x + beside, y], [x - beside, y]], '', ctx.strokeStyle);
      }
      ctx.restore();
    }

    /* Rise and run for one leg, as the right triangle under it. */
    /* The rise and run of a leg, shown on the result and after "Show the work". */
    function drawTriangle(index) {
      var leg = S.puzzle.legs[index];
      if (!leg) return;
      var A = S.puzzle.nodes[leg.from], B = S.puzzle.nodes[leg.to];
      drawRiseRun(A.x, A.y, B.x, B.y, LEG_COLORS[index % LEG_COLORS.length], false, { riseFirst: !!S.puzzle.aim });
    }

    /* A small dark tag on the grid: a line of numbers, and over it, when there is one, a
       title ("Rise" over "(7) − (2) = 5"). tagBox is its size; drawTag draws it centred on
       (x, y), kept on the board. */
    function tagBox(text, title) {
      var fs = fontPx();
      ctx.font = 'bold ' + fs + 'px ' + MONO;
      var w = ctx.measureText(text).width;
      if (title) { ctx.font = '800 ' + fs + 'px ' + SANS; w = Math.max(w, ctx.measureText(title).width); }
      return { w: w + fs * 0.9, h: title ? fs * 2.7 : fs * 1.5 };
    }
    function drawTag(text, x, y, color, title) {
      var fs = fontPx(), box = tagBox(text, title), w = box.w, h = box.h;
      x = clamp(x, w / 2 + 3, S.size - w / 2 - 3); y = clamp(y, h / 2 + 3, S.size - h / 2 - 3);
      ctx.save();
      ctx.fillStyle = 'rgba(5,6,16,.92)';
      roundRect(x - w / 2, y - h / 2, w, h, 6); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (title) {
        ctx.fillStyle = color; ctx.font = '800 ' + fs + 'px ' + SANS;
        ctx.fillText(title, x, y - fs * 0.58);
      }
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold ' + fs + 'px ' + MONO;
      ctx.fillText(text, x, y + (title ? fs * 0.62 : 0.5));
      ctx.restore();
    }
    /* Finds a tag its place and queues it for drawText. `spots` are where it reads best, in
       order. It never goes on other text; it keeps off the points and the rise and run
       lines where it can. When none of its spots is clear, the rest of the board is tried,
       nearest first. */
    function hitArea(a, b, pad) {
      return Math.max(0, Math.min(a.x + a.w, b.x + b.w + pad) - Math.max(a.x, b.x - pad)) *
             Math.max(0, Math.min(a.y + a.h, b.y + b.h + pad) - Math.max(a.y, b.y - pad));
    }
    /* The free spot nearest its point, for a name tag that has to give up its room. */
    function moveLabel(l, wanted) {
      var others = S.taken.filter(function (t) { return t !== l.rect; }).concat([wanted]), n = S.puzzle.nodes[l.node];
      var w = l.rect.w, h = l.rect.h, best = null, r = nodeR();
      for (var y = 3; y <= S.size - h - 3; y += 4) {
        for (var x = 3; x <= S.size - w - 3; x += 4) {
          var rect = { x: x, y: y, w: w, h: h };
          if (others.some(function (t) { return hitArea(rect, t, 2) > 0; })) continue;
          var d = Math.hypot(x + w / 2 - sx(n.x), y + h / 2 - sy(n.y));
          S.puzzle.nodes.forEach(function (m) { if (hitArea(rect, { x: sx(m.x) - r, y: sy(m.y) - r, w: r * 2, h: r * 2 }, 0) > 0) d += 60; });
          if (!best || d < best.d) best = { d: d, rect: rect };
        }
      }
      if (!best) return;
      S.taken[S.taken.indexOf(l.rect)] = best.rect;
      l.rect = best.rect;
    }
    function place(text, spots, title, color) {
      var box = tagBox(text, title), w = box.w, h = box.h, r = nodeR(), best = null;
      function consider(x, y, cost) {
        x = clamp(x, w / 2 + 3, S.size - w / 2 - 3); y = clamp(y, h / 2 + 3, S.size - h / 2 - 3);
        if (best && cost >= best.cost) return;
        var rect = { x: x - w / 2, y: y - h / 2, w: w, h: h };
        S.taken.forEach(function (t, i) {      // a name tag can move over if it must; another tag cannot
          var a = hitArea(rect, t, 2);
          if (a > 0) cost += (i < S.labels.length ? 100000 : 1000000) + a;
        });
        S.puzzle.nodes.forEach(function (n) {
          var a = hitArea(rect, { x: sx(n.x) - r, y: sy(n.y) - r, w: r * 2, h: r * 2 }, 0);
          if (a > 0) cost += 300 + a;
        });
        S.avoid.forEach(function (l) { if (rectHitsSeg(rect, l[0], l[1], l[2], l[3])) cost += 120; });
        if (!best || cost < best.cost) best = { cost: cost, rect: rect, x: x, y: y };
      }
      spots.forEach(function (sp, i) { consider(sp[0], sp[1], i * 4); });
      if (best.cost >= 100) {
        var gap = clamp(h / 5, 4, 10), x0 = spots[0][0], y0 = spots[0][1];
        for (var y = h / 2 + 3; y <= S.size - h / 2; y += gap) {
          for (var x = w / 2 + 3; x <= S.size - w / 2; x += gap) {
            consider(x, y, 40 + Math.sqrt((x - x0) * (x - x0) + (y - y0) * (y - y0)));
          }
        }
      }
      // No room at all (large text on a phone): a point's name tag that is in the way moves over.
      if (best.cost >= 100000) S.labels.forEach(function (l) { if (hitArea(best.rect, l.rect, 2) > 0) moveLabel(l, best.rect); });
      S.taken.push(best.rect);
      S.tags.push(function () { drawTag(text, best.x, best.y, color, title); });
    }

    /* A run (flat) and a rise (straight up or down) from point a to point b, each with its
       number. `tool` is the measuring tool's own look: a mark at every unit, so the count
       can be seen, a dot at each end and a faint line from a to b.
       opt.riseFirst (Level 1) draws the rise from point a and the run after it, at b's
       height: up or down first, then across. opt.text ({ rise, run }, Level 1) is what to
       write on each: a part with no text gets no tag, and a part with text gets one even
       when it is 0. opt.endOnly leaves point a without a dot. */
    function drawRiseRun(wax, way, wbx, wby, color, tool, opt) {
      opt = opt || {};
      var dx = wbx - wax, dy = wby - way, fs = fontPx();
      var ax = sx(wax), ay = sy(way), bx = sx(wbx), by = sy(wby), k;
      var first = !!opt.riseFirst;
      var cx = first ? ax : bx, cy = first ? by : ay;        // the corner, where the two meet
      if (dx !== 0) S.avoid.push([ax, cy, bx, cy]);
      if (dy !== 0) S.avoid.push([cx, ay, cx, by]);
      ctx.save();
      if (tool && !opt.noLine && (dx !== 0 || dy !== 0)) {
        ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.5; ctx.setLineDash([3, 6]);
        line(ax, ay, bx, by);
      }
      ctx.lineWidth = tool ? 3.5 : 2.5; ctx.setLineDash(tool ? [] : [7, 5]); ctx.globalAlpha = 0.95;
      ctx.lineCap = 'round';
      ctx.strokeStyle = RUN_COLOR;
      if (dx !== 0) line(ax, cy, bx, cy);
      ctx.strokeStyle = RISE_COLOR;
      if (dy !== 0) line(cx, ay, cx, by);
      ctx.setLineDash([]);
      if (tool) {                            // one mark per unit
        var t = clamp(S.scale * 0.16, 3, 6);
        ctx.lineWidth = 2;
        ctx.strokeStyle = RUN_COLOR;
        for (k = 1; k < Math.abs(dx); k++) line(sx(wax + k * sign(dx)), cy - t, sx(wax + k * sign(dx)), cy + t);
        ctx.strokeStyle = RISE_COLOR;
        for (k = 1; k < Math.abs(dy); k++) line(cx - t, sy(way + k * sign(dy)), cx + t, sy(way + k * sign(dy)));
      }
      ctx.strokeStyle = '#ffffff';
      if (dx !== 0 && dy !== 0) {            // the right-angle mark
        var q = clamp(S.scale * 0.28, 5, 10);
        var ux = (dx > 0) === first ? 1 : -1, uy = (dy > 0) === first ? 1 : -1;   // from the corner, into the triangle
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx + ux * q, cy); ctx.lineTo(cx + ux * q, cy + uy * q); ctx.lineTo(cx, cy + uy * q);
        ctx.stroke();
      }
      if (tool) {
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = color; ctx.lineWidth = 2.5;
        (opt.endOnly ? [[bx, by]] : [[ax, ay], [bx, by]]).forEach(function (pt) { ctx.beginPath(); ctx.arc(pt[0], pt[1], clamp(S.scale * 0.2, 4, 7), 0, TAU); ctx.fill(); ctx.stroke(); });
      }
      ctx.restore();

      var gap = fs * 1.25;
      var runText = opt.text ? opt.text.run : 'run ' + P.fmtNum(dx);
      var riseText = opt.text ? opt.text.rise : 'rise ' + P.fmtNum(dy);
      if (tool && !opt.text && dx === 0 && dy === 0) return;
      // Level 1's differences are named on the grid: "Rise" over "(7) − (2) = 5", "Run" over its own.
      var riseTitle = opt.text ? 'Rise' : '', runTitle = opt.text ? 'Run' : '';
      var half = riseText ? tagBox(riseText, riseTitle).w / 2 : 0;
      if (first) {
        var r = nodeR();
        var riseH = tagBox(riseText || '0', riseTitle).h, runH = tagBox(runText || '0', runTitle).h;
        // The rise's tag goes on the side the run does not: with no run yet, the roomier side.
        var side = dx > 0 ? -1 : dx < 0 ? 1 : (ax > S.size / 2 ? -1 : 1);
        // Close to point a (a short rise, or none) it also has to clear what stands there.
        var clear = Math.abs(by - ay) / 2 < r + riseH / 2 ? r + fs * 0.5 : fs * 0.7;
        var out = (dy >= 0 ? -1 : 1) * (runH / 2 + fs * 0.5), midY = (ay + by) / 2;
        var under = r + riseH / 2 + fs * 0.55;                // a rise of 0 can also sit under or over its point
        if (riseText) place(riseText, [[ax + side * (half + clear), midY]].concat(dy === 0 ? [[ax, ay + under], [ax, ay - under]] : [], [[ax - side * (half + clear), midY]]), riseTitle, RISE_COLOR);
        if (runText) {
          var runHalf = tagBox(runText, runTitle).w / 2;
          var back = ax - sign(dx || 1) * (runHalf - fs);                                      // out past the corner
          place(runText, [[(ax + bx) / 2, by + out], [ax + (bx - ax) * 0.3, by + out], [(ax + bx) / 2, by - out], [ax + (bx - ax) * 0.3, by - out],
            [back, by + out], [back, by - out], [bx - (runHalf + r + 5), by], [bx + runHalf + r + 5, by]], runTitle, RUN_COLOR);                          // or beside its end
        }
        return;
      }
      // The run's tag outside the triangle, along its line; the rise's beside its line, also outside.
      var side2 = dy >= 0 ? 1 : -1, rw = tagBox(riseText).w / 2 + fs * 0.6, outX = dx >= 0 ? 1 : -1, third = (bx - ax) * 0.25, up3 = (by - ay) * 0.25;
      place(runText, [[(ax + bx) / 2, ay + side2 * gap], [(ax + bx) / 2 + third, ay + side2 * gap], [(ax + bx) / 2 - third, ay + side2 * gap],
        [(ax + bx) / 2, ay - side2 * gap], [(ax + bx) / 2 + third, ay - side2 * gap]], '', RUN_COLOR);
      place(riseText, [[bx + outX * rw, (ay + by) / 2], [bx + outX * rw, (ay + by) / 2 + up3], [bx + outX * rw, (ay + by) / 2 - up3],
        [bx - outX * rw, (ay + by) / 2], [bx - outX * rw, (ay + by) / 2 - up3]], '', RISE_COLOR);
    }

    /* Level 1: where the laser is pointed, built the way it is set. The rise first,
       straight up or down from the laser, with the subtraction that makes it ("(7) − (2) = 5").
       Then the run, across from the top of the rise. Once there is a run, a faint line
       from the laser through the point aimed at, on to the edge of the board. The step
       that is waiting for a drag shows which way to drag. */
    function drawAim() {
      var a = S.pointing;
      if (!S.aimTool || !a || S.shot || S.won) return;
      var L = S.puzzle.nodes[0], color = LEG_COLORS[0];
      var rise = a.rise === null ? 0 : a.rise, run = a.run === null ? 0 : a.run;
      var px = sx(L.x), py = sy(L.y + rise);               // the corner: the top of the rise
      var p = S.puzzle, lo = p.min - S.edge, hi = p.max + S.edge;
      if (a.step === 'rise' || a.step === 'run') {           // the way this drag goes
        var up = a.step === 'rise', far = nodeR() + clamp(S.scale * 0.5, 12, 22), w = clamp(S.scale * 0.2, 5, 8);
        var bob = S.reduced ? 0 : Math.sin(S.t * 3.2) * 3;
        ctx.save();
        ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.28; ctx.lineWidth = 1.5; ctx.setLineDash([2, 7]);
        if (up) line(px, sy(p.max), px, sy(p.min)); else line(sx(p.min), py, sx(p.max), py);
        ctx.setLineDash([]);
        if (a[a.step] === null && !S.aimDrag) {              // nothing dragged yet: two arrowheads
          ctx.globalAlpha = 0.95; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.strokeStyle = up ? RISE_COLOR : RUN_COLOR;
          [-1, 1].forEach(function (d) {
            var tip = far + bob;
            ctx.beginPath();
            if (up) { ctx.moveTo(px - w, py + d * (tip - w)); ctx.lineTo(px, py + d * tip); ctx.lineTo(px + w, py + d * (tip - w)); }
            else { ctx.moveTo(px + d * (tip - w), py - w); ctx.lineTo(px + d * tip, py); ctx.lineTo(px + d * (tip - w), py + w); }
            ctx.stroke();
          });
        }
        ctx.restore();
      }
      if (a.rise === null) return;
      if (a.run !== null && (run !== 0 || rise !== 0)) {
        var tx = run > 0 ? (hi - L.x) / run : run < 0 ? (lo - L.x) / run : Infinity;
        var ty = rise > 0 ? (hi - L.y) / rise : rise < 0 ? (lo - L.y) / rise : Infinity;
        var t = Math.min(tx, ty);
        ctx.save();
        ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.55; ctx.lineWidth = 2; ctx.setLineDash([4, 7]);
        line(sx(L.x), sy(L.y), sx(L.x + run * t), sy(L.y + rise * t));
        ctx.restore();
      }
      drawRiseRun(L.x, L.y, L.x + run, L.y + rise, color, true, {
        riseFirst: true, endOnly: true, noLine: true,
        text: {
          rise: diff(L.y + rise, L.y) + ' = ' + P.fmtNum(rise),
          run: a.run === null ? '' : diff(L.x + run, L.x) + ' = ' + P.fmtNum(run)
        }
      });
    }
    /* (a) − (b), each value in its own parentheses, as in the slope formula. */
    function diff(a, b) { return '(' + P.fmtNum(a) + ') \u2212 (' + P.fmtNum(b) + ')'; }
    function sign(n) { return n > 0 ? 1 : n < 0 ? -1 : 0; }

    /* Level 2 (Dr. Cole, 2026-12-21): what the student has typed so far, shown on the grid
       as they type it. Once both y-values are in, an arrow for the rise they make, up or
       down from the point the leg starts at, with "Rise 5" or "Rise −5" at its tip. Once
       both x-values are in, an arrow for the run, across from the end of the rise, with
       "Run 3" at its tip. They are the student's numbers, right or wrong: arrows that do
       not end on the next point are the feedback. */
    function arrow(x1, y1, x2, y2, color) {
      var ang = Math.atan2(y2 - y1, x2 - x1), head = clamp(S.scale * 0.34, 8, 14);
      ctx.save();
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      line(x1, y1, x2 - Math.cos(ang) * head * 0.7, y2 - Math.sin(ang) * head * 0.7);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - Math.cos(ang - 0.45) * head, y2 - Math.sin(ang - 0.45) * head);
      ctx.lineTo(x2 - Math.cos(ang + 0.45) * head, y2 - Math.sin(ang + 0.45) * head);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    function drawLive() {
      var v = S.live;
      if (!v || !S.puzzle || S.shot || S.won || S.review >= 0) return;
      var leg = S.puzzle.legs[v.leg];
      if (!leg) return;
      var A = S.puzzle.nodes[leg.from];
      var rise = v.rise === null ? 0 : v.rise, run = v.run === null ? 0 : v.run;
      var ax = sx(A.x), ay = sy(A.y), ty = sy(A.y + rise), tx = sx(A.x + run);
      var fs = fontPx(), r = nodeR();
      if (v.rise !== null && rise !== 0) S.avoid.push([ax, ay, ax, ty]);
      if (v.run !== null && run !== 0) S.avoid.push([ax, ty, tx, ty]);
      if (v.rise !== null && rise !== 0) arrow(ax, ay, ax, ty, RISE_COLOR);
      if (v.run !== null && run !== 0) arrow(ax, ty, tx, ty, RUN_COLOR);
      if (v.rise !== null) {                 // at the tip, past it; or beside it where that is taken
        var rt = 'Rise ' + P.fmtNum(rise), rb = tagBox(rt), up = rise >= 0 ? -1 : 1;
        var off = rise === 0 ? r + rb.h / 2 + 4 : rb.h / 2 + fs * 0.45, away = run > 0 ? -1 : run < 0 ? 1 : (ax > S.size / 2 ? -1 : 1);
        place(rt, [[ax, ty + up * off], [ax + away * (rb.w / 2 + fs * 0.6), ty + up * rb.h * 0.2], [ax - away * (rb.w / 2 + fs * 0.6), ty + up * rb.h * 0.2], [ax, ty + up * (off + r)],
          [ax + away * (rb.w / 2 + fs * 0.6), ty - up * rb.h * 1.2], [ax - away * (rb.w / 2 + fs * 0.6), ty - up * rb.h * 1.2]], '', RISE_COLOR);   // or a little back from the tip
      }
      if (v.run !== null) {
        var nt = 'Run ' + P.fmtNum(run), nb = tagBox(nt), dir = run >= 0 ? 1 : -1, vert = rise >= 0 ? -1 : 1;
        var past = nb.w / 2 + fs * 0.6;
        place(nt, [[tx + dir * past, ty], [tx + dir * (past + r), ty], [tx, ty + vert * (r + nb.h / 2 + 4)], [tx, ty - vert * (r + nb.h / 2 + 4)],
          [(ax + tx) / 2, ty + vert * (nb.h / 2 + fs * 0.5)], [(ax + tx) / 2, ty - vert * (nb.h / 2 + fs * 0.5)]], '', RUN_COLOR);
      }
    }

    /* The measuring level: the measurement being dragged or the one kept for this leg,
       and the first point of a tap-then-tap measurement. */
    function drawMeasure() {
      if (!S.measure || S.shot || S.won) return;
      var color = LEG_COLORS[Math.max(0, S.active) % LEG_COLORS.length];
      if (S.seg) drawRiseRun(S.seg.ax, S.seg.ay, S.seg.bx, S.seg.by, color, true);
      if (S.anchor && !S.drag) {
        var x = sx(S.anchor.x), y = sy(S.anchor.y), r = clamp(S.scale * 0.34, 7, 12);
        ctx.save();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 5]); ctx.lineDashOffset = -S.t * 14;
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
        ctx.setLineDash([]); ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x, y, 3.5, 0, TAU); ctx.fill();
        ctx.restore();
      }
    }

    function drawHalos() {
      if (S.active < 0 || S.shot || S.won) return;
      var leg = S.puzzle.legs[S.active];
      if (!leg) return;
      var color = LEG_COLORS[S.active % LEG_COLORS.length];
      [leg.from, leg.to].forEach(function (i) {
        var n = S.puzzle.nodes[i];
        var r = (n.kind === 'mirror' ? mirrorHalf() : nodeR()) + 7 + Math.sin(S.t * 3.2) * 2;
        ctx.save();
        ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.95;
        ctx.setLineDash([7, 6]); ctx.lineDashOffset = -S.t * 16;
        ctx.beginPath(); ctx.arc(sx(n.x), sy(n.y), r, 0, TAU); ctx.stroke();
        ctx.restore();
      });
    }

    function drawTarget(n) {
      var x = sx(n.x), y = sy(n.y), r = nodeR();
      ctx.save();
      if (S.won) { ctx.shadowColor = '#00ff7f'; ctx.shadowBlur = 24; }
      else { ctx.shadowColor = '#ff3355'; ctx.shadowBlur = 10 + 6 * Math.sin(S.t * 2.4); }
      var rings = [[1, '#ff3355'], [0.74, '#ffffff'], [0.48, '#ff3355'], [0.22, '#ffcc00']];
      rings.forEach(function (c, i) {
        ctx.fillStyle = c[1];
        ctx.beginPath(); ctx.arc(x, y, r * c[0], 0, TAU); ctx.fill();
        if (i === 0) ctx.shadowBlur = 0;
      });
      ctx.restore();
      ctx.strokeStyle = S.won ? '#00ff7f' : 'rgba(255,255,255,.9)';
      ctx.lineWidth = S.won ? 3 : 1.5;
      ctx.beginPath(); ctx.arc(x, y, r + (S.won ? 2 : 0), 0, TAU); ctx.stroke();
    }

    function drawMirror(n, i) {
      var m = S.mirrors[i], x = sx(n.x), y = sy(n.y), half = mirrorHalf();
      var glow = S.mirrorGlow[i] || 0;
      var x1 = x - m.tx * half, y1 = y - m.ty * half, x2 = x + m.tx * half, y2 = y + m.ty * half;
      var bx = -m.nx * 4, by = -m.ny * 4;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#6f78a8'; ctx.lineWidth = 2;        // hatching on the back
      for (var k = -2; k <= 2; k++) {
        var hx = x + m.tx * half * k * 0.42 + bx, hy = y + m.ty * half * k * 0.42 + by;
        line(hx, hy, hx - m.nx * 6 + m.tx * 4, hy - m.ny * 6 + m.ty * 4);
      }
      ctx.strokeStyle = '#4a5180'; ctx.lineWidth = 7;         // the backing
      line(x1 + bx, y1 + by, x2 + bx, y2 + by);
      var g = ctx.createLinearGradient(x1, y1, x2, y2);       // the glass
      g.addColorStop(0, '#9fdcff'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, '#9fdcff');
      ctx.strokeStyle = g; ctx.lineWidth = 5;
      ctx.shadowColor = 'rgba(170,232,255,.95)'; ctx.shadowBlur = 8 + glow * 26;
      line(x1, y1, x2, y2);
      ctx.restore();
    }

    function drawLaser(n) {
      var x = sx(n.x), y = sy(n.y), r = nodeR();
      var hot = S.charge;
      ctx.save();
      ctx.translate(x, y);
      ctx.save();                                              // the barrel
      ctx.rotate(S.aimNow);
      var bg = ctx.createLinearGradient(0, -r * 0.3, 0, r * 0.3);
      bg.addColorStop(0, '#dfe8ff'); bg.addColorStop(1, '#7c8ab8');
      ctx.fillStyle = bg;
      roundRect(0, -r * 0.27, r * 1.6, r * 0.54, r * 0.14); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#00d4ff'; ctx.shadowBlur = 8 + hot * 26;
      ctx.beginPath(); ctx.arc(r * 1.6, 0, r * (0.2 + hot * 0.22), 0, TAU); ctx.fill();
      ctx.restore();

      var body = ctx.createLinearGradient(-r, -r, r, r);       // the Math Lab mark
      body.addColorStop(0, '#00d4ff'); body.addColorStop(1, '#ff3355');
      ctx.fillStyle = body;
      ctx.shadowColor = '#00d4ff'; ctx.shadowBlur = 10 + hot * 24;
      ctx.beginPath();
      [[0, -1], [1, -0.24], [0.64, 1], [-0.64, 1], [-1, -0.24]].forEach(function (p, i) {
        if (i) ctx.lineTo(p[0] * r, p[1] * r); else ctx.moveTo(p[0] * r, p[1] * r);
      });
      ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.arc(0, r * 0.08, r * (0.22 + hot * 0.2), 0, TAU); ctx.fill();
      ctx.restore();
    }

    function drawLabels() {
      S.labels.forEach(function (L) {
        var n = S.puzzle.nodes[L.node], r = L.rect;
        ctx.fillStyle = 'rgba(5,6,16,.9)';
        roundRect(r.x, r.y, r.w, r.h, 6); ctx.fill();
        ctx.strokeStyle = n.kind === 'laser' ? '#00d4ff' : n.kind === 'target' ? '#ff6b84' : '#b9c4e6';
        ctx.lineWidth = 1.5; ctx.stroke();
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        ctx.font = '800 ' + L.fs + 'px ' + SANS;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(L.name, r.x + L.fs * 0.45, r.y + r.h / 2 + 0.5);
        if (L.coords) {
          ctx.font = 'bold ' + L.fs + 'px ' + MONO;
          ctx.fillStyle = '#eef2ff';
          ctx.fillText(L.coords, r.x + L.fs * 0.45 + L.wName + L.fs * 0.4, r.y + r.h / 2 + 0.5);
        }
      });
    }

    function drawEffects() {
      var i, p;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < S.rings.length; i++) {
        p = S.rings[i];
        ctx.globalAlpha = 1 - p.life / p.ttl;
        ctx.strokeStyle = p.color; ctx.lineWidth = p.width;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.stroke();
      }
      for (i = 0; i < S.particles.length; i++) {
        p = S.particles[i];
        ctx.globalAlpha = Math.min(1, (1 - p.life / p.ttl) * 1.6);
        ctx.fillStyle = p.color;
        if (p.flake) {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.spin);
          ctx.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size);
          ctx.restore();
        } else {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
      if (S.flash > 0.01) {
        ctx.save();
        ctx.globalAlpha = S.flash; ctx.fillStyle = S.flashColor;
        ctx.fillRect(0, 0, S.size, S.size);
        ctx.restore();
      }
    }

    function draw() {
      if (!S.puzzle || !S.size) return;
      ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
      ctx.clearRect(0, 0, S.size, S.size);
      ctx.save();
      if (S.shake > 0.3) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
      S.taken = S.labels.map(function (l) { return l.rect; }); S.tags = []; S.avoid = [];
      drawGrid();
      drawWalls();
      if (S.review >= 0) drawTriangle(S.review);
      drawSight();
      drawBeams();
      drawHalos();
      var nodes = S.puzzle.nodes;
      drawTarget(nodes[nodes.length - 1]);
      for (var i = 1; i < nodes.length - 1; i++) drawMirror(nodes[i], i);
      drawLaser(nodes[0]);
      drawCursor();
      drawMeasure();
      drawAim();
      drawLive();
      drawEffects();
      drawText();
      ctx.restore();
    }

    function frame(now) {
      var dt = S.last ? Math.min(0.05, (now - S.last) / 1000) : 0;
      S.last = now;
      if (!S.reduced) S.t += dt;
      if (S.puzzle) { update(dt); draw(); }
      window.requestAnimationFrame(frame);
    }

    /* ── pointer: click a point to jump to its leg ───────────────────────── */

    /* The grid point under the pointer, or null when it is off the grid. */
    function cellAt(e) {
      var box = canvas.getBoundingClientRect();
      var x = Math.round((e.clientX - box.left) / S.scale + S.lo);
      var y = Math.round(S.hi - (e.clientY - box.top) / S.scale);
      var p = S.puzzle;
      return x < p.min || x > p.max || y < p.min || y > p.max ? null : { x: x, y: y };
    }
    function hover(e) {
      if (!S.puzzle || !S.placing || !S.onHover) return;
      var c = e ? cellAt(e) : null, key = c ? c.x + ',' + c.y : '';
      if (key === S.hover) return;
      S.hover = key;
      S.onHover(c);
    }
    canvas.addEventListener('pointermove', function (e) { if (e.pointerType !== 'touch') hover(e); });
    canvas.addEventListener('pointerleave', function () { hover(null); });

    /* ── the measuring tool ─────────────────────────────────────────────
       Press on a grid point, drag, let go: the run and the rise from the first point to
       the second. Both ends snap to grid points, so every measurement is whole numbers.
       Or tap one point and then another, for anyone who cannot drag. */
    function gridAt(e) {
      var box = canvas.getBoundingClientRect(), p = S.puzzle;
      return {
        x: clamp(Math.round((e.clientX - box.left) / S.scale + S.lo), p.min, p.max),
        y: clamp(Math.round(S.hi - (e.clientY - box.top) / S.scale), p.min, p.max)
      };
    }
    function tell(done) {
      var d = S.drag;
      S.seg = { ax: d.a.x, ay: d.a.y, bx: d.b.x, by: d.b.y };
      if (S.onMeasure) S.onMeasure({ ax: d.a.x, ay: d.a.y, bx: d.b.x, by: d.b.y, run: d.b.x - d.a.x, rise: d.b.y - d.a.y, done: !!done });
    }
    /* ── Level 1: pointing the laser ─────────────────────────────────────
       Two drags, in order: the rise, then the run (Dr. Cole, 2026-12-21). A drag can
       start anywhere on the grid, and what counts is how far it goes along the one way
       its step allows, in whole grid squares: up or down for the rise, left or right
       for the run. The other way is ignored. A press that goes nowhere is a change of 0.
       app.js keeps the two numbers; this only says how far the drag has gone. */
    function aimSay(o) { if (S.onAim) S.onAim(o); }
    /* Where the grid is a tool for the finger (here and in the measuring level), a touch on
       it is the tool's alone. Without this the browser also reads a quick drag as a flick
       to scroll, and then swallows the next tap, the one on Fire, as "stop scrolling". */
    canvas.addEventListener('touchstart', function (e) {
      if ((S.aimTool || S.measure) && S.puzzle && !S.shot && !S.won && e.cancelable) e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('pointerdown', function (e) {
      if (!S.aimTool || !S.puzzle || S.shot || S.won || S.aimDrag || (e.button && e.pointerType === 'mouse')) return;
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* not capturable: still works */ }
      S.aimDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, v: 0 };
      aimSay({ phase: 'start' });
    });
    canvas.addEventListener('pointermove', function (e) {
      var d = S.aimDrag;
      if (!d || d.id !== e.pointerId || !S.aimTool || !S.pointing || S.shot || S.won) return;
      var v = S.pointing.step === 'rise' ? Math.round((d.y - e.clientY) / S.scale) : Math.round((e.clientX - d.x) / S.scale);
      if (v === d.v) return;
      d.v = v;
      aimSay({ phase: 'move', value: v });
    });
    function aimDrop(e, cancelled) {
      var d = S.aimDrag;
      if (!d || d.id !== e.pointerId) return;
      S.aimDrag = null;
      if (S.aimTool && !S.shot && !S.won) aimSay({ phase: cancelled ? 'cancel' : 'end' });
    }
    canvas.addEventListener('pointerup', function (e) { aimDrop(e, false); });
    canvas.addEventListener('pointercancel', function (e) { aimDrop(e, true); });

    canvas.addEventListener('pointerdown', function (e) {
      if (!S.measure || !S.puzzle || S.shot || S.won || (e.button && e.pointerType === 'mouse')) return;
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* not capturable: still works */ }
      var g = gridAt(e);
      S.drag = { id: e.pointerId, a: S.anchor || g, b: g, tapped: !!S.anchor };
      if (S.anchor) tell(false);             // second tap: the measurement runs from the first
    });
    canvas.addEventListener('pointermove', function (e) {
      var d = S.drag;
      if (!d || d.id !== e.pointerId) return;
      var g = gridAt(e);
      if (g.x === d.b.x && g.y === d.b.y) return;
      d.b = g; d.tapped = false;
      tell(false);
    });
    function drop(e, cancelled) {
      var d = S.drag;
      if (!d || d.id !== e.pointerId) return;
      S.drag = null;
      var still = d.a.x === d.b.x && d.a.y === d.b.y;
      if (cancelled) { S.seg = null; S.anchor = null; if (S.onMeasure) S.onMeasure({ cancelled: true }); return; }
      if (still) {                           // a tap: the first point of two, or off again
        var had = !!S.anchor;
        S.anchor = had ? null : d.a;
        S.seg = null;
        if (S.onMeasure) S.onMeasure({ anchor: S.anchor, cleared: had });
        return;
      }
      S.anchor = null;
      S.drag = d; tell(true); S.drag = null;
    }
    canvas.addEventListener('pointerup', function (e) { drop(e, false); });
    canvas.addEventListener('pointercancel', function (e) { drop(e, true); });

    canvas.addEventListener('click', function (e) {
      if (!S.puzzle) return;
      if (S.measure || S.aimTool) return;     // the grid is the measuring (or pointing) tool here
      if (S.placing) {                       // Version B: put the mirror on the grid point clicked
        var c = cellAt(e);
        if (c && S.onCell) S.onCell(c);
        return;
      }
      if (!S.onPick) return;
      var box = canvas.getBoundingClientRect();
      var px = e.clientX - box.left, py = e.clientY - box.top, best = -1, bestD = Infinity;
      S.puzzle.nodes.forEach(function (n, i) {
        var d = Math.sqrt(Math.pow(sx(n.x) - px, 2) + Math.pow(sy(n.y) - py, 2));
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best >= 0 && bestD < Math.max(30, S.scale * 1.2)) S.onPick(best);
    });

    window.requestAnimationFrame(frame);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { layout(); });

    return {
      EDGE: EDGE,
      resize: resize,
      setPuzzle: function (p) {
        S.puzzle = p;
        S.shot = null; S.lit = []; S.ghost = null; S.review = -1; S.won = false; S.charge = 0;
        S.particles = []; S.rings = []; S.mirrorGlow = {}; S.aim = null; S.active = 0;
        S.sight = []; S.cursor = null; S.hover = '';
        S.seg = null; S.drag = null; S.anchor = null; S.pointing = null; S.aimDrag = null; S.live = null;
        fit();
        placeMirrors(); layout(); resize();
      },
      setActive: function (i) { S.active = i; },
      /* Point the barrel along a direction vector in world space, or null to idle. */
      setAim: function (v) { S.aim = v ? Math.atan2(-v.y, v.x) : null; },
      setShowCoords: function (on) { S.showCoords = !!on; layout(); },
      setReduced: function (on) { S.reduced = !!on; if (on) { S.particles = []; S.rings = []; S.shake = 0; S.flash = 0; S.t = 0; } },
      setReview: function (i) { S.review = i; },
      fire: fire,
      busy: function () { return !!S.shot; },
      onPick: function (fn) { S.onPick = fn; },
      /* Large text: nothing drawn on the grid is under 18 point. */
      setLarge: function (on) { S.large = !!on; if (S.puzzle) { fit(); layout(); } },
      /* How far past the grid the board reaches, in grid units (wider when the axis numbers are big). */
      edge: function () { return S.edge; },
      /* For tests: the box of every piece of text on the grid right now. */
      textBoxes: function () { draw(); return S.boxes; },
      metrics: function () { return { label: fontPx(), tick: tickPx(), edge: S.edge, size: S.size, scale: S.scale }; },
      /* Version B. Sight lines: [{ ax, ay, bx, by, hit: {x, y} | null, color, preview }]. */
      setSight: function (segs) {
        var trying = segs && segs.length && segs[0].preview;
        S.sight = segs || [];
        if (!trying) layout();               // name tags keep clear of a marked cut
      },
      setCursor: function (c) { S.cursor = c; },
      setPlacing: function (on) { S.placing = !!on; S.hover = ''; canvas.style.cursor = on ? 'crosshair' : ''; },
      onCell: function (fn) { S.onCell = fn; },
      /* The measuring level. setMeasure turns the tool on or off; setSegment shows a kept
         measurement ({ ax, ay, bx, by } in grid units) or none; onMeasure hears about
         each change: { ax, ay, bx, by, run, rise, done }, { anchor }, or { cancelled }. */
      setMeasure: function (on) {
        S.measure = !!on; S.drag = null; S.anchor = null;
        if (!on) S.seg = null;
        canvas.style.cursor = on ? 'crosshair' : S.placing ? 'crosshair' : '';
        canvas.style.touchAction = on ? 'none' : '';
      },
      setSegment: function (seg) { if (!S.drag) { S.seg = seg ? { ax: seg.ax, ay: seg.ay, bx: seg.bx, by: seg.by } : null; S.anchor = null; } },
      onMeasure: function (fn) { S.onMeasure = fn; },
      /* Level 1. setAimTool turns pointing by drag on or off. setAimState says what to
         draw: { rise, run, step }, where rise and run are whole numbers or null (not
         there yet) and step is 'rise', 'run' or 'done'. onAim hears a drag on the grid:
         { phase: 'start' }, { phase: 'move', value } with how far it has gone along its
         step's way, then { phase: 'end' } or { phase: 'cancel' }. */
      setAimTool: function (on) {
        S.aimTool = !!on; S.aimDrag = null;
        if (!on) S.pointing = null;
        if (on) { canvas.style.cursor = 'crosshair'; canvas.style.touchAction = 'none'; }
      },
      setAimState: function (a) {
        S.pointing = a ? { rise: a.rise, run: a.run, step: a.step } : null;
        if (S.aimTool && a) canvas.style.cursor = a.step === 'run' ? 'ew-resize' : 'ns-resize';   // which way the next drag goes
      },
      onAim: function (fn) { S.onAim = fn; },
      /* Level 2: the rise and run typed so far for a leg, as arrows from its first point:
         { leg, rise, run }, each a whole number or null (not typed yet), or null for none. */
      setLive: function (v) { S.live = v ? { leg: v.leg, rise: v.rise, run: v.run } : null; },
      live: function () { return S.live ? { leg: S.live.leg, rise: S.live.rise, run: S.live.run } : null; },   // for tests
      /* For tests: where a grid point is on the canvas, in CSS pixels from its corner. */
      pointAt: function (x, y) { return { x: sx(x), y: sy(y) }; },
      onHover: function (fn) { S.onHover = fn; },
      /* A small flash where a mirror was set down. */
      pop: function (x, y) {
        spark(sx(x), sy(y), 16, ['#ffffff', '#9fdcff'], S.size * 0.35, 0.4, 2);
        ring(sx(x), sy(y), '#9fdcff', S.size * 0.3, 0.35, 2.5);
      },
      legColor: function (i) { return LEG_COLORS[i % LEG_COLORS.length]; }
    };
  }

  SL.Board = { create: create, LEG_COLORS: LEG_COLORS, EDGE: EDGE };
})(window.SlopeLaser = window.SlopeLaser || {});
