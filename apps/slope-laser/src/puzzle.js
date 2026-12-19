/*
 * puzzle.js — Slope Laser's math: puzzle generation, answer parsing, checking.
 *
 * No DOM in here, so tools/test-slope-laser.js can run all of it in Node.
 *
 * A puzzle is a path of lattice points: the laser, one to three mirrors, the target.
 * (Version B, further down, starts with none and lets the student place them.)
 * Each consecutive pair is a "leg", and the student gives each leg's slope by filling
 * in  m = (y2 - y1) / (x2 - x1)  and working it out.
 *
 * Everything is exact integer arithmetic. A slope is a reduced fraction { n, d } with
 * d > 0, or { undef: true } for a vertical leg. Nothing is compared as a float.
 */
(function (SL) {
  'use strict';

  /* Level 0 is the measuring level: the same grid and path as Level 1, but each leg's
     rise and run are measured on the grid (app.js, board.js) instead of worked out
     from coordinates. It comes first. Its id is 0 so that scores saved for Levels 1 to 3
     before it existed still belong to them. */
  var LEVELS = [
    { id: 0, measure: true, mirrors: 1, min: 0, max: 10, label: 'Measure', detail: 'Rise and run', range: 'Quadrant I' },
    { id: 1, mirrors: 1, min: 0, max: 10, label: 'Level 1', detail: '1 mirror', range: 'Quadrant I' },
    { id: 2, mirrors: 2, min: -8, max: 8, label: 'Level 2', detail: '2 mirrors', range: 'All four quadrants' },
    { id: 3, mirrors: 3, min: -8, max: 8, label: 'Level 3', detail: '3 mirrors', range: 'All four quadrants' }
  ];

  /* How often a puzzle carries one special leg. The rest have none: every leg rises
     or falls and has a run. A puzzle never has more than one special leg. */
  var P_ZERO = 0.16;       // one horizontal leg, slope 0
  var P_UNDEFINED = 0.16;  // one vertical leg, slope undefined

  /* A known-good puzzle per level, used only if random generation fails 900 times in
     a row (it does not in practice; the test generates thousands). */
  var FALLBACK = {
    0: [[1, 2], [4, 8], [9, 3]],
    1: [[1, 2], [4, 8], [9, 3]],
    2: [[-6, -5], [-2, 3], [5, 6], [7, -4]],
    3: [[-7, 4], [-3, -4], [1, 1], [6, -2], [4, 6]]
  };

  function level(id) {
    for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === id) return LEVELS[i];
    return LEVELS[0];
  }

  /* ── integers and fractions ─────────────────────────────────────────────── */

  function gcd(a, b) {
    a = Math.abs(a); b = Math.abs(b);
    while (b) { var t = a % b; a = b; b = t; }
    return a;
  }
  function sign(n) { return n > 0 ? 1 : n < 0 ? -1 : 0; }

  /* n/d in lowest terms with a positive denominator. d must not be 0. */
  function reduce(n, d) {
    var g = gcd(n, d) || 1;
    if (d < 0) g = -g;
    return { n: n / g, d: d / g };
  }

  /* Typed minus signs come in several shapes; a phone keyboard often gives U+2212. */
  function tidy(s) {
    return String(s == null ? '' : s).replace(/[\u2212\u2012\u2013\u2014]/g, '-').trim();
  }

  /* A coordinate box: an integer, or null if it is empty or not one. */
  function parseInteger(s) {
    s = tidy(s);
    if (!/^[+-]?\d{1,3}$/.test(s)) return null;
    return parseInt(s, 10);
  }

  /*
   * The slope box. Accepts a whole number, a fraction (in any equal form, signs on
   * either part), a decimal, a mixed number, or the word undefined. Returns
   *   { n, d }                      a number, reduced
   *   { undef: true }               undefined
   * each with `simplest` (was it typed in lowest terms?), or null if it is not a slope.
   *
   * "6/0" is read as undefined: the student has worked out rise over run correctly and
   * the only thing left to say is that it has no value. "0/0" is not a slope at all.
   */
  function parseSlope(s) {
    s = tidy(s).toLowerCase().replace(/[()]/g, '').replace(/\s+/g, ' ');
    if (!s || s.length > 14) return null;
    if (/^(undefined|undef|und)\.?$/.test(s)) return { undef: true, simplest: true };

    var m = s.match(/^([+-]?\d{1,4}) ?\/ ?([+-]?\d{1,4})$/);
    if (m) {
      var n = parseInt(m[1], 10), d = parseInt(m[2], 10);
      if (d === 0) return n === 0 ? null : { undef: true, simplest: false, overZero: true };
      var r = reduce(n, d);
      r.simplest = d > 1 && gcd(n, d) === 1;
      return r;
    }
    m = s.match(/^([+-]?)(\d{1,3}) (\d{1,3}) ?\/ ?(\d{1,3})$/);   // mixed number: 1 1/2
    if (m) {
      var den = parseInt(m[4], 10);
      if (den === 0) return null;
      var num = parseInt(m[2], 10) * den + parseInt(m[3], 10);
      var mixed = reduce(m[1] === '-' ? -num : num, den);
      mixed.simplest = false;
      return mixed;
    }
    m = s.match(/^([+-]?)(\d{0,4})(?:\.(\d{1,4}))?$/);            // 3, -3, 1.5, .25
    if (m && (m[2] || m[3])) {
      var frac = m[3] || '';
      var whole = parseInt((m[2] || '0') + frac, 10);
      var dec = reduce(m[1] === '-' ? -whole : whole, Math.pow(10, frac.length));
      dec.simplest = true;
      return dec;
    }
    return null;
  }

  function sameSlope(a, b) {
    if (!a || !b) return false;
    if (a.undef || b.undef) return !!a.undef && !!b.undef;
    return a.n === b.n && a.d === b.d;
  }

  /* The true slope of a leg. */
  function legSlope(leg) {
    if (leg.dx === 0) return { undef: true };
    return reduce(leg.dy, leg.dx);
  }

  /* Display forms use a real minus sign (U+2212), as the page's type does. */
  function fmtNum(n) { return n < 0 ? '\u2212' + (-n) : String(n); }
  function fmtSlope(s) {
    if (!s) return '';
    if (s.undef) return 'undefined';
    return s.d === 1 ? fmtNum(s.n) : fmtNum(s.n) + '/' + s.d;
  }
  /* For a screen reader: "negative 3 over 4". */
  function saySlope(s) {
    if (!s) return '';
    if (s.undef) return 'undefined';
    var neg = s.n < 0 ? 'negative ' : '';
    return s.d === 1 ? neg + Math.abs(s.n) : neg + Math.abs(s.n) + ' over ' + s.d;
  }

  /* ── geometry on lattice points ─────────────────────────────────────────── */

  function dist2(a, b) { return (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y); }

  /* Squared distance from point p to the segment a–b. */
  function segDist2(p, a, b) {
    var vx = b.x - a.x, vy = b.y - a.y;
    var len2 = vx * vx + vy * vy;
    var t = len2 ? ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    var cx = a.x + t * vx - p.x, cy = a.y + t * vy - p.y;
    return cx * cx + cy * cy;
  }

  function orient(a, b, c) { return sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)); }
  function onSeg(a, b, p) {
    return Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) &&
           Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
  }
  /* Do segments a–b and c–d touch or cross anywhere? */
  function segsMeet(a, b, c, d) {
    var o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
    if (o1 !== o2 && o3 !== o4) return true;
    return (o1 === 0 && onSeg(a, b, c)) || (o2 === 0 && onSeg(a, b, d)) ||
           (o3 === 0 && onSeg(c, d, a)) || (o4 === 0 && onSeg(c, d, b));
  }

  /* ── generation ─────────────────────────────────────────────────────────── */

  var MIN_GAP2 = 8;          // any two points at least sqrt(8) apart, so nothing overlaps
  var MAX_STEP = 10;         // |rise| and |run| stay at most 10
  var CLEAR2 = 1.21;         // a point stays more than 1.1 units from any leg it is not on
  var COS_MIN_TURN = Math.cos(30 * Math.PI / 180);    // the beam turns by at least 30 degrees
  var COS_MAX_TURN = Math.cos(160 * Math.PI / 180);   // and never nearly doubles back

  /*
   * Can q be the next point after pts? `special` is what leg k must be:
   * 'zero', 'undefined', or 'plain' (it rises or falls and has a run).
   * Returns '' if it can, otherwise the reason (used by validate and the tests).
   */
  function reject(pts, q, special) {
    var k = pts.length - 1;
    var p = pts[k];
    var dx = q.x - p.x, dy = q.y - p.y;
    if (dx === 0 && dy === 0) return 'same point';
    if (special === 'zero' && dy !== 0) return 'leg is not horizontal';
    if (special === 'undefined' && dx !== 0) return 'leg is not vertical';
    if (special === 'plain' && (dx === 0 || dy === 0)) return 'unplanned special leg';
    if (Math.abs(dx) > MAX_STEP || Math.abs(dy) > MAX_STEP) return 'leg too long';
    if (dx * dx + dy * dy < (special === 'plain' ? 8 : 9)) return 'leg too short';

    var i;
    for (i = 0; i <= k; i++) if (dist2(pts[i], q) < MIN_GAP2) return 'points too close';

    var slope = legSlope({ dx: dx, dy: dy });
    for (i = 0; i < k; i++) {
      var prev = { dx: pts[i + 1].x - pts[i].x, dy: pts[i + 1].y - pts[i].y };
      if (sameSlope(slope, legSlope(prev))) return 'slope repeats';
    }

    if (k >= 1) {
      var ax = p.x - pts[k - 1].x, ay = p.y - pts[k - 1].y;
      if (ax * dy - ay * dx === 0) return 'beam does not turn';
      var cos = (ax * dx + ay * dy) / Math.sqrt((ax * ax + ay * ay) * (dx * dx + dy * dy));
      if (cos > COS_MIN_TURN) return 'turn too shallow';
      if (cos < COS_MAX_TURN) return 'turn doubles back';
    }

    // The new point keeps clear of every earlier leg, and the new leg keeps clear of
    // every earlier point and does not cross an earlier leg.
    for (i = 0; i < k; i++) {
      if (segDist2(q, pts[i], pts[i + 1]) < CLEAR2) return 'point on a leg';
      if (segDist2(pts[i], p, q) < CLEAR2) return 'leg over a point';
      if (i < k - 1 && segsMeet(pts[i], pts[i + 1], p, q)) return 'legs cross';
    }
    return '';
  }

  function randInt(rng, lo, hi) { return lo + Math.floor(rng() * (hi - lo + 1)); }

  function build(L, pts) {
    var nodes = [], legs = [];
    for (var i = 0; i < pts.length; i++) {
      var kind = i === 0 ? 'laser' : i === pts.length - 1 ? 'target' : 'mirror';
      var letter = kind === 'mirror' ? String.fromCharCode(64 + i) : '';
      nodes.push({
        kind: kind,
        x: pts[i].x, y: pts[i].y,
        short: kind === 'laser' ? 'Laser' : kind === 'target' ? 'Target' : letter,
        name: kind === 'laser' ? 'Laser' : kind === 'target' ? 'Target' : 'Mirror ' + letter
      });
    }
    for (i = 0; i < pts.length - 1; i++) {
      legs.push({ index: i, from: i, to: i + 1, dx: pts[i + 1].x - pts[i].x, dy: pts[i + 1].y - pts[i].y });
    }
    return { level: L.id, measure: !!L.measure, min: L.min, max: L.max, nodes: nodes, legs: legs };
  }

  function attempt(L, plan, rng) {
    var pts = [{ x: randInt(rng, L.min, L.max), y: randInt(rng, L.min, L.max) }];
    for (var k = 0; k < plan.length; k++) {
      var p = pts[k], placed = false;
      for (var c = 0; c < 40 && !placed; c++) {
        var q = { x: randInt(rng, L.min, L.max), y: randInt(rng, L.min, L.max) };
        if (plan[k] === 'zero') q.y = p.y;
        if (plan[k] === 'undefined') q.x = p.x;
        if (!reject(pts, q, plan[k])) { pts.push(q); placed = true; }
      }
      if (!placed) return null;
    }
    return pts;
  }

  /*
   * A new puzzle for a level. `rng` defaults to Math.random; the tests pass a seeded
   * one. opts.special forces 'none', 'zero' or 'undefined' (the first puzzle a
   * student ever sees is 'none').
   */
  function generate(levelId, rng, opts) {
    rng = rng || Math.random;
    var L = level(levelId);
    var nLegs = L.mirrors + 1;
    var special = opts && opts.special;
    if (!special) {
      var roll = rng();
      special = roll < P_ZERO ? 'zero' : roll < P_ZERO + P_UNDEFINED ? 'undefined' : 'none';
    }
    for (var tries = 0; tries < 900; tries++) {
      var plan = [];
      for (var i = 0; i < nLegs; i++) plan.push('plain');
      if (special !== 'none') plan[randInt(rng, 0, nLegs - 1)] = special;
      var pts = attempt(L, plan, rng);
      if (pts) return build(L, pts);
    }
    return build(L, FALLBACK[L.id].map(function (p) { return { x: p[0], y: p[1] }; }));
  }

  /* Every rule generate() promises, checked from scratch. '' means the puzzle is good. */
  function validate(puzzle) {
    var L = level(puzzle.level);
    var pts = puzzle.nodes.map(function (n) { return { x: n.x, y: n.y }; });
    if (pts.length !== L.mirrors + 2) return 'wrong number of points';
    var zeros = 0, undefs = 0, i;
    for (i = 0; i < pts.length; i++) {
      if (pts[i].x !== Math.round(pts[i].x) || pts[i].y !== Math.round(pts[i].y)) return 'not a lattice point';
      if (pts[i].x < L.min || pts[i].x > L.max || pts[i].y < L.min || pts[i].y > L.max) return 'point off the grid';
    }
    for (i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      var kind = dx === 0 ? 'undefined' : dy === 0 ? 'zero' : 'plain';
      if (kind === 'zero') zeros++;
      if (kind === 'undefined') undefs++;
      var why = reject(pts.slice(0, i), pts[i], kind);
      if (why) return 'leg ' + i + ': ' + why;
    }
    if (zeros + undefs > 1) return 'more than one special leg';
    return '';
  }

  /* ── checking a leg ─────────────────────────────────────────────────────── */

  function eq4(a, b) { return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]; }

  /*
   * Is the formula filled in correctly for the leg from P to Q?
   * v = { y2, y1, x2, x1 } as integers. Either point may be "point 2", as long as the
   * top and bottom rows use the same order.
   * Returns { ok, code, marks } where marks flags the boxes to look at again.
   */
  function checkFormula(P, Q, v) {
    var got = [v.y2, v.y1, v.x2, v.x1];
    var none = { y2: false, y1: false, x2: false, x1: false };
    var fwd = [Q.y, P.y, Q.x, P.x], rev = [P.y, Q.y, P.x, Q.x];
    if (eq4(got, fwd) || eq4(got, rev)) return { ok: true, code: '', marks: none };

    // x-values on top, y-values underneath: run over rise.
    if (eq4(got, [Q.x, P.x, Q.y, P.y]) || eq4(got, [P.x, Q.x, P.y, Q.y])) {
      return { ok: false, code: 'swapped-xy', marks: { y2: true, y1: true, x2: true, x1: true } };
    }
    // Right numbers in the right rows, but the two rows start from different points.
    if (eq4(got, [Q.y, P.y, P.x, Q.x]) || eq4(got, [P.y, Q.y, Q.x, P.x])) {
      return { ok: false, code: 'mixed-order', marks: { y2: false, y1: false, x2: true, x1: true } };
    }
    // Otherwise mark the boxes that differ from whichever order is the closer match.
    var fHits = 0, rHits = 0, i;
    for (i = 0; i < 4; i++) { if (got[i] === fwd[i]) fHits++; if (got[i] === rev[i]) rHits++; }
    var want = rHits > fHits ? rev : fwd;
    return {
      ok: false, code: 'wrong-numbers',
      marks: { y2: got[0] !== want[0], y1: got[1] !== want[1], x2: got[2] !== want[2], x1: got[3] !== want[3] }
    };
  }

  /* Why a wrong slope is wrong, as a code the UI turns into a sentence. */
  function slopeCode(entered, correct) {
    if (sameSlope(entered, correct)) return '';
    if (correct.undef) return !entered.undef && entered.n === 0 ? 'zero-for-undefined' : 'should-be-undefined';
    if (entered.undef) return correct.n === 0 ? 'undefined-for-zero' : 'not-undefined';
    if (entered.n === -correct.n && entered.d === correct.d) return 'sign';
    if (correct.n !== 0 && entered.n !== 0) {
      var flip = reduce(correct.d, correct.n);
      if (sameSlope(entered, flip)) return 'reciprocal';
      if (entered.n === -flip.n && entered.d === flip.d) return 'reciprocal';
    }
    return 'arithmetic';
  }

  /*
   * Everything known about one leg's entry.
   * entry = { y2, y1, x2, x1, slope } as typed strings.
   */
  function diagnose(puzzle, legIndex, entry) {
    var leg = puzzle.legs[legIndex];
    var P = puzzle.nodes[leg.from], Q = puzzle.nodes[leg.to];
    var v = {
      y2: parseInteger(entry.y2), y1: parseInteger(entry.y1),
      x2: parseInteger(entry.x2), x1: parseInteger(entry.x1)
    };
    var slope = parseSlope(entry.slope);
    var filled = v.y2 !== null && v.y1 !== null && v.x2 !== null && v.x1 !== null;
    var out = {
      complete: filled && !!slope,
      values: v,
      slope: slope,
      correct: legSlope(leg),
      formula: filled ? checkFormula(P, Q, v) : { ok: false, code: 'incomplete', marks: {} },
      slopeOk: false,
      slopeCode: '',
      matchesOwnFormula: false
    };
    if (slope) {
      out.slopeOk = sameSlope(slope, out.correct);
      out.slopeCode = slopeCode(slope, out.correct);
      if (filled) {
        // What the student's own formula works out to, right or wrong.
        var rise = v.y2 - v.y1, run = v.x2 - v.x1;
        var own = run === 0 ? (rise === 0 ? null : { undef: true }) : reduce(rise, run);
        out.matchesOwnFormula = !!own && sameSlope(slope, own);
      }
    }
    return out;
  }

  /*
   * The measuring level's version of diagnose(). The entry is a rise and a run, measured
   * on the grid or typed; the slope is simply rise over run, as measured, never
   * simplified. There are no formula boxes, so `formula` is always ok. `swapped` is set
   * when the two numbers are the leg's run and rise the wrong way round.
   */
  function diagnoseMeasure(puzzle, legIndex, entry) {
    var leg = puzzle.legs[legIndex];
    var rise = parseInteger(entry.rise), run = parseInteger(entry.run);
    var filled = rise !== null && run !== null && !(rise === 0 && run === 0);
    var slope = filled ? (run === 0 ? { undef: true } : reduce(rise, run)) : null;
    var out = {
      complete: filled, values: null, rise: rise, run: run, slope: slope,
      correct: legSlope(leg), formula: { ok: true, code: '', marks: {} },
      slopeOk: false, slopeCode: '', matchesOwnFormula: filled, swapped: false,
      // exactly this leg's rise and run, measured in either direction
      exact: filled && ((rise === leg.dy && run === leg.dx) || (rise === -leg.dy && run === -leg.dx))
    };
    if (slope) {
      out.slopeOk = sameSlope(slope, out.correct);
      out.slopeCode = slopeCode(slope, out.correct);
      out.swapped = !out.slopeOk && Math.abs(rise) === Math.abs(leg.dx) && Math.abs(run) === Math.abs(leg.dy);
    }
    return out;
  }

  /* ── firing ─────────────────────────────────────────────────────────────── */

  /*
   * A slope names a line, not a direction, so the laser fires along that line toward
   * the side the next point is on. Returns an integer direction vector { x, y }.
   */
  function aimVector(leg, slope) {
    if (slope.undef) return { x: 0, y: leg.dy < 0 ? -1 : 1 };
    var s;
    if (leg.dx !== 0) s = sign(leg.dx);
    else s = slope.n === 0 ? 1 : sign(slope.n) * sign(leg.dy);   // true leg is vertical
    return { x: s * slope.d, y: s * slope.n };
  }

  /*
   * What happens when the laser fires with these entries. Legs are followed in order
   * until one misses. Each step:
   *   { leg, outcome: 'hit' | 'miss' | 'blocked', from: {x,y}, end: {x,y},
   *     blocker (node index, when the beam ran into something out of order),
   *     near (it passed within 0.8 of where it was meant to go) }
   * `edge` is how far past the grid the beam is drawn before it leaves the board.
   */
  function shotPlan(puzzle, entries, edge) {
    var lo = puzzle.min - edge, hi = puzzle.max + edge;
    var steps = [];
    for (var i = 0; i < puzzle.legs.length; i++) {
      var leg = puzzle.legs[i];
      var P = puzzle.nodes[leg.from], Q = puzzle.nodes[leg.to];
      var slope = parseSlope(entries[i].slope);
      if (!slope) break;
      var from = { x: P.x, y: P.y };
      if (sameSlope(slope, legSlope(leg))) {
        // Version B: the right slope still has to get there. A wall, or another point
        // standing on the line, stops the beam short.
        var way = puzzle.mode === 'b' ? sight(puzzle, puzzle.nodes)[i] : null;
        if (way && !way.clear) {
          steps.push({
            leg: i, outcome: way.by === 'wall' ? 'wall' : 'blocked', blocker: way.node, aimed: true,
            from: from, end: way.hit, near: false
          });
          break;
        }
        steps.push({ leg: i, outcome: 'hit', from: from, end: { x: Q.x, y: Q.y } });
        continue;
      }
      var u = aimVector(leg, slope);
      // The first thing on the ray, if anything is: the beam stops there.
      var blocker = -1, best = Infinity;
      for (var k = 0; k < puzzle.nodes.length; k++) {
        if (k === leg.from) continue;
        var wx = puzzle.nodes[k].x - P.x, wy = puzzle.nodes[k].y - P.y;
        if (u.x * wy - u.y * wx !== 0) continue;
        var along = u.x * wx + u.y * wy;
        if (along > 0 && along < best) { best = along; blocker = k; }
      }
      var tx = u.x > 0 ? (hi - P.x) / u.x : u.x < 0 ? (lo - P.x) / u.x : Infinity;
      var ty = u.y > 0 ? (hi - P.y) / u.y : u.y < 0 ? (lo - P.y) / u.y : Infinity;
      var t = Math.min(tx, ty);
      var uu = u.x * u.x + u.y * u.y;
      // A wall on the ray (Version B), if it comes before anything else.
      var struck = puzzle.walls && puzzle.walls.length
        ? firstWall(puzzle.walls, P.x, P.y, P.x + u.x * t, P.y + u.y * t) : null;
      if (struck && blocker >= 0 && best / uu < struck.t * t) struck = null;
      if (blocker >= 0 && !struck) {
        var B = puzzle.nodes[blocker];
        steps.push({ leg: i, outcome: 'blocked', blocker: blocker, from: from, end: { x: B.x, y: B.y }, near: false });
        break;
      }
      // How close did it pass? Distance from Q to the ray, if Q is ahead of the laser.
      var qx = Q.x - P.x, qy = Q.y - P.y;
      var ahead = u.x * qx + u.y * qy > 0;
      var off = Math.abs(u.x * qy - u.y * qx) / Math.sqrt(uu);
      if (struck) {
        var tw = struck.t * t;
        steps.push({
          leg: i, outcome: 'wall', from: from, end: { x: P.x + u.x * tw, y: P.y + u.y * tw },
          near: ahead && off < 0.8 && (u.x * qx + u.y * qy) / uu <= tw
        });
        break;
      }
      var end = { x: P.x + u.x * t, y: P.y + u.y * t };
      steps.push({ leg: i, outcome: 'miss', from: from, end: end, near: ahead && off < 0.8 });
      break;
    }
    return steps;
  }

  /* ── Version B: walls in the way, and mirrors the student places ────────── */

  /*
   * Version B is the same game with one more job for the student. It starts with no
   * mirrors at all (aim straight at the target), then a wall blocks the straight shot
   * and the student decides where a mirror goes, then two mirrors, then three.
   *
   * A wall is a bar lying between two grid lines, so no grid point is ever inside one:
   *   { dir: 'v', at: 4.5, from: 2, to: 7 }   stands between x = 4 and x = 5, y from 2 to 7
   *   { dir: 'h', at: 4.5, from: 2, to: 7 }   lies between y = 4 and y = 5, x from 2 to 7
   * x0, y0, x1, y1 are its rectangle. It reaches a little past its end rows, so a beam
   * running along the last grid line it names is plainly stopped.
   *
   * A Version B puzzle is an ordinary puzzle (nodes and legs) plus
   *   mode: 'b', need (how many mirrors), walls, laser, target, ready (all mirrors placed)
   * Its nodes are the laser, the mirrors placed so far, and the target.
   */
  var STAGES = [
    // Stage 0, first in the run: a straight shot whose rise and run are measured on the grid.
    { id: 0, measure: true, mirrors: 0, min: 0, max: 10, label: 'Measure', detail: 'Rise and run', range: 'Quadrant I' },
    { id: 1, mirrors: 0, min: 0, max: 10, label: 'Stage 1', detail: 'Straight shot', range: 'Quadrant I' },
    { id: 2, mirrors: 1, min: 0, max: 10, label: 'Stage 2', detail: '1 mirror', range: 'Quadrant I' },
    { id: 3, mirrors: 2, min: -8, max: 8, label: 'Stage 3', detail: '2 mirrors', range: 'All four quadrants' },
    { id: 4, mirrors: 3, min: -8, max: 8, label: 'Stage 4', detail: '3 mirrors', range: 'All four quadrants' }
  ];
  var UNLOCK_HITS = 2;       // hits on a stage that open the next one
  var WALL_T = 0.16;         // half a wall's thickness
  var WALL_CAP = 0.3;        // how far a wall reaches past its end rows
  var MAX_WALLS = { 0: 0, 1: 0, 2: 3, 3: 3, 4: 4 };
  var MIN_ANSWERS = 12;      // a puzzle has at least this many different mirror layouts that work
  var EPS = 1e-9;

  /* Known-good puzzles, used only if generation fails (the tests check it does not). */
  var FALLBACK_B = {
    0: { path: [[2, 2], [8, 6]], walls: [] },
    1: { path: [[2, 2], [8, 6]], walls: [] },
    2: { path: [[1, 2], [4, 8], [9, 3]], walls: [['v', 5.5, 0, 5]] },
    3: { path: [[-2, 4], [0, 7], [4, -8], [6, 2]], walls: [['v', 0.5, -8, 4], ['v', 3.5, -5, 8]] },
    4: { path: [[0, -7], [-8, -5], [5, 1], [-8, 6], [8, 7]], walls: [['h', -3.5, -4, 8], ['h', 0.5, -8, 3], ['h', 5.5, -3, 8]] }
  };

  function stage(id) {
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i].id === id) return STAGES[i];
    return STAGES[0];
  }

  function wall(dir, at, from, to) {
    return dir === 'v'
      ? { dir: dir, at: at, from: from, to: to, x0: at - WALL_T, x1: at + WALL_T, y0: from - WALL_CAP, y1: to + WALL_CAP }
      : { dir: dir, at: at, from: from, to: to, x0: from - WALL_CAP, x1: to + WALL_CAP, y0: at - WALL_T, y1: at + WALL_T };
  }

  /* Where along a–b (0 to 1) the segment first meets rectangle r grown by `grow`, or -1.
     Touching counts as meeting. */
  function segEnter(ax, ay, bx, by, r, grow) {
    var dx = bx - ax, dy = by - ay, t0 = 0, t1 = 1;
    var p = [-dx, dx, -dy, dy];
    var q = [ax - (r.x0 - grow), (r.x1 + grow) - ax, ay - (r.y0 - grow), (r.y1 + grow) - ay];
    for (var i = 0; i < 4; i++) {
      if (p[i] === 0) { if (q[i] < 0) return -1; continue; }
      var t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return -1; if (t > t0) t0 = t; }
      else { if (t < t0) return -1; if (t < t1) t1 = t; }
    }
    return t0;
  }

  /* The first wall the segment a–b meets: { t, index }, or null. */
  function firstWall(walls, ax, ay, bx, by) {
    var out = null;
    for (var k = 0; k < walls.length; k++) {
      var t = segEnter(ax, ay, bx, by, walls[k], EPS);
      if (t >= 0 && (!out || t < out.t)) out = { t: t, index: k };
    }
    return out;
  }

  /* Is grid point c strictly between grid points a and b, on the line through them? */
  function inside(a, b, c) {
    var vx = b.x - a.x, vy = b.y - a.y, wx = c.x - a.x, wy = c.y - a.y;
    if (vx * wy - vy * wx !== 0) return 0;
    var dot = vx * wx + vy * wy, len2 = vx * vx + vy * vy;
    return dot > 0 && dot < len2 ? dot / len2 : 0;
  }

  /*
   * Can a beam get along each leg of the path pts? One entry per leg:
   *   { clear: true }
   *   { clear: false, by: 'wall' | 'node', hit: {x, y}, t, wall | node }
   * `node` is an index into pts: another point of the path standing on the leg.
   */
  function sight(puzzle, pts) {
    var out = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1], best = null;
      var w = firstWall(puzzle.walls || [], a.x, a.y, b.x, b.y);
      if (w) best = { clear: false, by: 'wall', t: w.t, wall: w.index };
      for (var k = 0; k < pts.length; k++) {
        if (k === i || k === i + 1) continue;
        var t = inside(a, b, pts[k]);
        if (t && (!best || t < best.t)) best = { clear: false, by: 'node', t: t, node: k };
      }
      if (best) best.hit = { x: a.x + (b.x - a.x) * best.t, y: a.y + (b.y - a.y) * best.t };
      out.push(best || { clear: true });
    }
    return out;
  }

  /*
   * The fewest legs from a to b, turning only at grid points, up to maxLegs.
   * Returns { legs, path } or { legs: Infinity }. With `rook`, every leg must be
   * horizontal or vertical (used to find paths that need no real slope work).
   */
  function reach(L, walls, a, b, maxLegs, rook) {
    var n = L.max - L.min + 1, seen = {}, frontier = [{ x: a.x, y: a.y, prev: null }];
    function key(p) { return (p.x - L.min) * n + (p.y - L.min); }
    function ok(f, p) {
      if (rook && f.x !== p.x && f.y !== p.y) return false;
      if (firstWall(walls, f.x, f.y, p.x, p.y)) return false;
      return !inside(f, p, a) && !inside(f, p, b);
    }
    function trace(f) {
      var path = [{ x: b.x, y: b.y }];
      for (; f; f = f.prev) path.unshift({ x: f.x, y: f.y });
      return path;
    }
    seen[key(a)] = true; seen[key(b)] = true;
    for (var depth = 1; depth <= maxLegs; depth++) {
      var i, next = [];
      for (i = 0; i < frontier.length; i++) if (ok(frontier[i], b)) return { legs: depth, path: trace(frontier[i]) };
      if (depth === maxLegs) break;
      for (i = 0; i < frontier.length; i++) {
        var f = frontier[i];
        for (var x = L.min; x <= L.max; x++) {
          for (var y = L.min; y <= L.max; y++) {
            var p = { x: x, y: y, prev: f };
            if (seen[key(p)] || !ok(f, p)) continue;
            seen[key(p)] = true;
            next.push(p);
          }
        }
      }
      frontier = next;
    }
    return { legs: Infinity };
  }

  /*
   * How many ways there are to do it with exactly `mirrors` mirrors (counting stops
   * mattering past a few dozen; this only has to tell "plenty" from "one or two").
   */
  function answers(L, walls, a, b, mirrors) {
    var layer = [{ x: a.x, y: a.y, ways: 1 }], i;
    function ok(f, p) {
      return !firstWall(walls, f.x, f.y, p.x, p.y) && !inside(f, p, a) && !inside(f, p, b);
    }
    for (var m = 0; m < mirrors; m++) {
      var next = [];
      for (var x = L.min; x <= L.max; x++) {
        for (var y = L.min; y <= L.max; y++) {
          if ((x === a.x && y === a.y) || (x === b.x && y === b.y)) continue;
          var p = { x: x, y: y, ways: 0 };
          for (i = 0; i < layer.length; i++) {
            if ((layer[i].x !== x || layer[i].y !== y) && ok(layer[i], p)) p.ways += layer[i].ways;
          }
          if (p.ways) next.push(p);
        }
      }
      layer = next;
    }
    var total = 0;
    for (i = 0; i < layer.length; i++) if (ok(layer[i], b)) total += layer[i].ways;
    return total;
  }

  function rectsNear(a, b, gap) {
    return a.x0 - gap < b.x1 && b.x0 - gap < a.x1 && a.y0 - gap < b.y1 && b.y0 - gap < a.y1;
  }

  /* A wall across one leg of `path` that leaves every leg of `keep` well clear. */
  function wallAcross(L, path, keep, walls, rng) {
    for (var tries = 0; tries < 40; tries++) {
      var k = randInt(rng, 0, path.length - 2), a = path[k], b = path[k + 1];
      var dx = b.x - a.x, dy = b.y - a.y;
      var dir = Math.abs(dx) > Math.abs(dy) ? 'v' : Math.abs(dx) < Math.abs(dy) ? 'h' : (rng() < 0.5 ? 'v' : 'h');
      var span = dir === 'v' ? Math.abs(dx) : Math.abs(dy);
      if (!span) continue;
      // The grid gap it stands in, and where the leg crosses that gap.
      var lo = dir === 'v' ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
      var at = lo + randInt(rng, 0, span - 1) + 0.5;
      if (at === -0.5) continue;                           // that gap holds an axis's numbers
      var cross = dir === 'v' ? a.y + dy * (at - a.x) / dx : a.x + dx * (at - a.y) / dy;
      var len = randInt(rng, 2, Math.max(3, Math.round((L.max - L.min) * 0.45)));
      var from = Math.round(cross) - randInt(rng, 0, len), to = from + len;
      if (rng() < 0.25) { if (rng() < 0.5) from = L.min; else to = L.max; }   // some walls run to the edge
      from = Math.max(L.min, from); to = Math.min(L.max, to);
      if (to - from < 2) continue;
      var w = wall(dir, at, from, to), i, bad = false;
      if (segEnter(a.x, a.y, b.x, b.y, w, EPS) < 0) continue;
      for (i = 0; i < keep.length - 1 && !bad; i++) {
        if (segEnter(keep[i].x, keep[i].y, keep[i + 1].x, keep[i + 1].y, w, 0.45) >= 0) bad = true;
      }
      for (i = 0; i < walls.length && !bad; i++) if (rectsNear(w, walls[i], 0.25)) bad = true;
      if (!bad) return w;
    }
    return null;
  }

  function buildB(L, laser, target, walls, mirrors) {
    var p = build(L, [laser].concat(mirrors).concat([target]));
    p.mode = 'b'; p.need = L.mirrors; p.walls = walls;
    p.laser = { x: laser.x, y: laser.y }; p.target = { x: target.x, y: target.y };
    p.ready = mirrors.length === L.mirrors;
    return p;
  }

  /* Put the student's mirrors (in order) into a Version B puzzle. */
  function setMirrors(puzzle, mirrors) {
    var q = build(stage(puzzle.level), [puzzle.laser].concat(mirrors).concat([puzzle.target]));
    puzzle.nodes = q.nodes; puzzle.legs = q.legs;
    puzzle.ready = mirrors.length === puzzle.need;
    return puzzle;
  }

  /*
   * One wall across the straight shot (Stage 2). Built backwards: first a good path
   * with one mirror, by Version A's rules, then walls across the straight shot and
   * across both square-corner routes (flat then straight up, or the other way round),
   * which would need no slope work. The path it started from proves there is an answer.
   */
  function oneWall(L, rng) {
    var pts = attempt(L, ['plain', 'plain'], rng);
    if (!pts) return null;
    var a = pts[0], b = pts[2], walls = [];
    for (;;) {
      var r = reach(L, walls, a, b, 1, false);
      if (r.legs === Infinity) r = reach(L, walls, a, b, 2, true);
      if (r.legs === Infinity) return { a: a, b: b, walls: walls, solution: [pts[1]] };
      if (walls.length >= MAX_WALLS[L.id]) return null;
      var w = wallAcross(L, r.path, pts, walls, rng);
      if (!w) return null;
      walls.push(w);
    }
  }

  /*
   * A run of long walls, each reaching from one edge of the grid and stopping short of
   * the other, with the laser before the first and the target past the last (Stages 3
   * and 4). The beam has to weave through the gaps. Whether a layout suits the stage is
   * then worked out exactly, by searching for the fewest mirrors that can do it.
   */
  function weave(L, rng) {
    var n = L.mirrors + (rng() < 0.3 ? 1 : 0), cuts = [], i, tries = 0;
    while (cuts.length < n && tries++ < 60) {
      var c = randInt(rng, L.min + 2, L.max - 3), far = c !== -1;   // -0.5 holds an axis's numbers
      for (i = 0; i < cuts.length; i++) if (Math.abs(cuts[i] - c) < 3) far = false;
      if (far) cuts.push(c);
    }
    if (cuts.length < n) return null;
    cuts.sort(function (p, q) { return p - q; });
    var dir = rng() < 0.5 ? 'v' : 'h', high = rng() < 0.5, walls = [];
    for (i = 0; i < n; i++) {
      var gap = randInt(rng, 2, 5);
      if (rng() < 0.8) high = !high;                       // gaps mostly alternate ends
      walls.push(high ? wall(dir, cuts[i] + 0.5, L.min, L.max - gap) : wall(dir, cuts[i] + 0.5, L.min + gap, L.max));
    }
    var p = { u: randInt(rng, L.min, cuts[0]), v: randInt(rng, L.min, L.max) };
    var q = { u: randInt(rng, cuts[n - 1] + 1, L.max), v: randInt(rng, L.min, L.max) };
    if (rng() < 0.5) { var swap = p; p = q; q = swap; }
    var a = dir === 'v' ? { x: p.u, y: p.v } : { x: p.v, y: p.u };
    var b = dir === 'v' ? { x: q.u, y: q.v } : { x: q.v, y: q.u };
    var r = reach(L, walls, a, b, L.mirrors + 1, false);
    if (r.legs !== L.mirrors + 1) return null;             // too few mirrors would do, or too many are needed
    if (reach(L, walls, a, b, L.mirrors + 1, true).legs !== Infinity) return null;
    if (answers(L, walls, a, b, L.mirrors) < MIN_ANSWERS) return null;   // not a needle in a haystack
    return { a: a, b: b, walls: walls, solution: r.path.slice(1, -1) };
  }

  /*
   * A new Version B puzzle for a stage. `solution` is one set of mirror spots that
   * works, kept so the tests can prove every puzzle has an answer; the student is free
   * to find any other. No puzzle can be done with fewer mirrors than its stage says,
   * or with flat and straight-up legs alone.
   */
  function generateB(stageId, rng, opts) {
    rng = rng || Math.random;
    var L = stage(stageId);
    if (L.mirrors === 0) {
      var special = opts && opts.special;
      if (!special) {
        var roll = rng();
        special = roll < P_ZERO ? 'zero' : roll < P_ZERO + P_UNDEFINED ? 'undefined' : 'none';
      }
      for (var k = 0; k < 900; k++) {
        var pts = attempt(L, [special === 'none' ? 'plain' : special], rng);
        if (pts) { var direct = buildB(L, pts[0], pts[1], [], []); direct.solution = []; return direct; }
      }
      return fallbackB(L);
    }
    for (var tries = 0; tries < 600; tries++) {
      var made = L.mirrors === 1 ? oneWall(L, rng) : weave(L, rng);
      if (!made) continue;
      var puzzle = buildB(L, made.a, made.b, made.walls, []);
      puzzle.solution = made.solution;
      return puzzle;
    }
    return fallbackB(L);
  }

  function fallbackB(L) {
    var F = FALLBACK_B[L.id];
    var pts = F.path.map(function (p) { return { x: p[0], y: p[1] }; });
    var puzzle = buildB(L, pts[0], pts[pts.length - 1], F.walls.map(function (w) { return wall(w[0], w[1], w[2], w[3]); }), []);
    puzzle.solution = pts.slice(1, -1);
    return puzzle;
  }

  /* Every rule generateB() promises, checked from scratch. '' means the puzzle is good. */
  function validateB(puzzle) {
    var L = stage(puzzle.level), i;
    var a = puzzle.laser, b = puzzle.target, walls = puzzle.walls;
    var ends = [a, b].concat(puzzle.solution);
    for (i = 0; i < ends.length; i++) {
      if (ends[i].x !== Math.round(ends[i].x) || ends[i].y !== Math.round(ends[i].y)) return 'not a lattice point';
      if (ends[i].x < L.min || ends[i].x > L.max || ends[i].y < L.min || ends[i].y > L.max) return 'point off the grid';
    }
    if (puzzle.need !== L.mirrors || puzzle.solution.length !== L.mirrors) return 'wrong number of mirrors';
    if (puzzle.nodes.length !== 2 || puzzle.ready !== (L.mirrors === 0)) return 'does not start with the mirrors unplaced';
    if (L.mirrors === 0) {
      if (walls.length) return 'a straight shot has a wall';
      var dx = b.x - a.x, dy = b.y - a.y;
      return reject([a], b, dx === 0 ? 'undefined' : dy === 0 ? 'zero' : 'plain');
    }
    if (!walls.length || walls.length > MAX_WALLS[L.id]) return 'wrong number of walls';
    for (i = 0; i < walls.length; i++) {
      var w = walls[i];
      if (w.at !== Math.floor(w.at) + 0.5 || w.from !== Math.round(w.from) || w.to !== Math.round(w.to)) return 'wall off the half-lines';
      if (w.to - w.from < 2 || w.from < L.min || w.to > L.max || w.at < L.min || w.at > L.max) return 'wall off the grid';
      if (w.at === -0.5) return 'wall over the axis numbers';
      for (var j = 0; j < i; j++) if (rectsNear(w, walls[j], 0.25)) return 'walls overlap';
    }
    var path = [a].concat(puzzle.solution).concat([b]);
    var s = sight(puzzle, path);
    for (i = 0; i < s.length; i++) if (!s[i].clear) return 'the kept solution is blocked';
    if (reach(L, walls, a, b, L.mirrors, false).legs !== Infinity) return 'can be done with fewer mirrors';
    if (reach(L, walls, a, b, L.mirrors + 1, true).legs !== Infinity) return 'can be done with flat and vertical legs only';
    if (L.mirrors > 1 && answers(L, walls, a, b, L.mirrors) < MIN_ANSWERS) return 'too few answers';
    return '';
  }

  SL.Puzzle = {
    LEVELS: LEVELS, level: level,
    STAGES: STAGES, stage: stage, UNLOCK_HITS: UNLOCK_HITS,
    generateB: generateB, validateB: validateB, setMirrors: setMirrors, sight: sight, reach: reach, answers: answers,
    wall: wall, FALLBACK_B: FALLBACK_B, fallbackB: fallbackB,
    generate: generate, validate: validate, FALLBACK: FALLBACK,
    parseInteger: parseInteger, parseSlope: parseSlope,
    legSlope: legSlope, sameSlope: sameSlope, reduce: reduce,
    fmtNum: fmtNum, fmtSlope: fmtSlope, saySlope: saySlope,
    checkFormula: checkFormula, diagnose: diagnose, diagnoseMeasure: diagnoseMeasure,
    aimVector: aimVector, shotPlan: shotPlan
  };
})(typeof module === 'object' && module.exports
  ? (module.exports = globalThis.SlopeLaser = globalThis.SlopeLaser || {})
  : (window.SlopeLaser = window.SlopeLaser || {}));
