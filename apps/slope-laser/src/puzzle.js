/*
 * puzzle.js — Slope Laser's math: puzzle generation, answer parsing, checking.
 *
 * No DOM in here, so tools/test-slope-laser.js can run all of it in Node.
 *
 * A puzzle is a path of lattice points: the laser, one to three mirrors, the target.
 * Each consecutive pair is a "leg", and the student gives each leg's slope by filling
 * in  m = (y2 - y1) / (x2 - x1)  and working it out.
 *
 * Everything is exact integer arithmetic. A slope is a reduced fraction { n, d } with
 * d > 0, or { undef: true } for a vertical leg. Nothing is compared as a float.
 */
(function (SL) {
  'use strict';

  var LEVELS = [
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
    return { level: L.id, min: L.min, max: L.max, nodes: nodes, legs: legs };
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
      if (blocker >= 0) {
        var B = puzzle.nodes[blocker];
        steps.push({ leg: i, outcome: 'blocked', blocker: blocker, from: from, end: { x: B.x, y: B.y }, near: false });
        break;
      }
      var tx = u.x > 0 ? (hi - P.x) / u.x : u.x < 0 ? (lo - P.x) / u.x : Infinity;
      var ty = u.y > 0 ? (hi - P.y) / u.y : u.y < 0 ? (lo - P.y) / u.y : Infinity;
      var t = Math.min(tx, ty);
      var end = { x: P.x + u.x * t, y: P.y + u.y * t };
      // How close did it pass? Distance from Q to the ray, if Q is ahead of the laser.
      var qx = Q.x - P.x, qy = Q.y - P.y;
      var ahead = u.x * qx + u.y * qy > 0;
      var off = Math.abs(u.x * qy - u.y * qx) / Math.sqrt(u.x * u.x + u.y * u.y);
      steps.push({ leg: i, outcome: 'miss', from: from, end: end, near: ahead && off < 0.8 });
      break;
    }
    return steps;
  }

  SL.Puzzle = {
    LEVELS: LEVELS, level: level,
    generate: generate, validate: validate, FALLBACK: FALLBACK,
    parseInteger: parseInteger, parseSlope: parseSlope,
    legSlope: legSlope, sameSlope: sameSlope, reduce: reduce,
    fmtNum: fmtNum, fmtSlope: fmtSlope, saySlope: saySlope,
    checkFormula: checkFormula, diagnose: diagnose,
    aimVector: aimVector, shotPlan: shotPlan
  };
})(typeof module === 'object' && module.exports
  ? (module.exports = globalThis.SlopeLaser = globalThis.SlopeLaser || {})
  : (window.SlopeLaser = window.SlopeLaser || {}));
