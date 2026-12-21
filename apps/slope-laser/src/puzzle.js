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

  /* Measure is the measuring level: the same grid and path as Level 2, but each leg's
     rise and run are measured on the grid (app.js, board.js) instead of worked out
     from coordinates. Its id is 0 so that scores saved for the mirror levels before it
     existed still belong to them. */
  /* Pointing (asked for on 2026-12-21) is a straight shot, no mirrors, and nothing to
     type. The student points the laser with two drags on the grid, the rise and then the
     run, and the game fills in the formula from the point aimed at. Its id is -1 because
     0 was taken by Measure, and saved scores are kept by id. */
  /* Order and names (Dr. Cole, 2026-12-21): Measure is first in the menu and is where a
     new player starts; the numbered levels after it count from 1 (Pointing was Level 0,
     and the mirror levels were 1 to 3). The ids did not change, so saved scores stay put. */
  /* Every level's grid has all four quadrants, -8 to 8 on both axes (asked for on
     2026-12-21; Pointing, Measure and the one-mirror level were Quadrant I, 0 to 10, before that). */
  var LEVELS = [
    { id: 0, measure: true, mirrors: 1, min: -8, max: 8, label: 'Measure', detail: 'Rise and run', range: 'All four quadrants' },
    { id: -1, aim: true, mirrors: 0, min: -8, max: 8, label: 'Level 1', detail: 'Point the laser', range: 'All four quadrants' },
    { id: 1, mirrors: 1, min: -8, max: 8, label: 'Level 2', detail: '1 mirror', range: 'All four quadrants' },
    { id: 2, mirrors: 2, min: -8, max: 8, label: 'Level 3', detail: '2 mirrors', range: 'All four quadrants' },
    { id: 3, mirrors: 3, min: -8, max: 8, label: 'Level 4', detail: '3 mirrors', range: 'All four quadrants' }
  ];

  /* How often a puzzle carries one special leg. The rest have none: every leg rises
     or falls and has a run. A puzzle never has more than one special leg. */
  var P_ZERO = 0.16;       // one horizontal leg, slope 0
  var P_UNDEFINED = 0.16;  // one vertical leg, slope undefined

  /* A known-good puzzle per level, used only if random generation fails 900 times in
     a row (it does not in practice; the test generates thousands). */
  var FALLBACK = {
    '-1': [[-3, -2], [3, 2]],
    0: [[-4, -3], [-1, 3], [4, -2]],
    1: [[-4, -3], [-1, 3], [4, -2]],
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
    // A decimal is read as the exact fraction it names (0.33 is 33/100, not 1/3). Nothing
    // is rounded anywhere, so it is right only when it equals the slope exactly.
    m = s.match(/^([+-]?)(\d{0,4})(?:\.(\d{1,6}))?$/);            // 3, -3, 1.5, .25
    if (m && (m[2] || m[3])) {
      var frac = m[3] || '';
      var whole = parseInt((m[2] || '0') + frac, 10);
      var dec = reduce(m[1] === '-' ? -whole : whole, Math.pow(10, frac.length));
      dec.simplest = true;
      dec.places = frac.length;       // decimal places as typed
      return dec;
    }
    return null;
  }

  /*
   * Is a typed slope written in simplest form? (Asked for on 2026-12-20: a fraction
   * answer is always fully reduced.) The rule, as Dr. Cole set it:
   *   a fraction is in lowest terms, with any minus sign on top:  3/2, -3/4
   *   a slope that is a whole number is typed as one:             2, not 6/3; 0, not 0/5
   *   a decimal is accepted as it stands:                         1.5
   *   "undefined", and anything over 0, are left alone.
   * Returns { ok: true } or { ok: false, code, n, d, by }:
   *   'zero'           0 over something
   *   'two-negatives'  a minus sign on the top and on the bottom
   *   'whole'          the bottom divides the top (by = the bottom), whatever its sign
   *   'minus-bottom'   the minus sign is on the bottom (by = the largest shared factor)
   *   'reduce'         top and bottom share a factor (by = the largest)
   *   'mixed'          a mixed number
   * It says nothing about whether the slope is right: 6/4 needs reducing whether the
   * leg's slope is 3/2 or not, so being asked to reduce gives nothing away.
   */
  function slopeForm(s) {
    s = tidy(s).toLowerCase().replace(/[()]/g, '').replace(/\s+/g, ' ');
    var sl = parseSlope(s);
    if (!sl) return { ok: false, code: 'none' };
    if (sl.undef) return { ok: true };
    if (/^[+-]?\d{1,3} \d{1,3} ?\/ ?\d{1,3}$/.test(s)) return { ok: false, code: 'mixed' };
    var m = s.match(/^([+-]?\d{1,4}) ?\/ ?([+-]?\d{1,4})$/);
    if (!m) return { ok: true };                           // a whole number or a decimal
    var neg = /^-/, n = parseInt(m[1], 10), d = parseInt(m[2], 10);
    var out = { ok: false, code: '', n: n, d: d, by: 0 };
    if (n === 0) out.code = 'zero';
    else if (neg.test(m[1]) && neg.test(m[2])) out.code = 'two-negatives';
    else if (n % d === 0) { out.code = 'whole'; out.by = d; }
    // One minus sign may sit on the top or on the bottom: the answer box is a stacked
    // fraction, where 1 over -3 reads as clearly as -1 over 3 (Dr. Cole, 2026-12-21).
    else if (gcd(n, d) > 1) { out.code = 'reduce'; out.by = gcd(n, d); }
    else return { ok: true };
    return out;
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
    return { level: L.id, measure: !!L.measure, aim: !!L.aim, min: L.min, max: L.max, nodes: nodes, legs: legs };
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
    // A decimal that is the slope rounded or cut short: less than one unit in its last
    // place away. Whole-number arithmetic, so this is exact too.
    if (entered.places > 0 &&
        Math.abs(entered.n * correct.d - correct.n * entered.d) * Math.pow(10, entered.places) < entered.d * correct.d) return 'rounded';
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
      form: slopeForm(entry.slope),           // typed in simplest form? Fire waits for it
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
   * on the grid or typed, and the slope the student makes of them, typed in simplest
   * form (rise 6, run 4: the student types 3/2). The typed slope aims the beam, as
   * everywhere else. In place of formula boxes there is the measurement: `formula.ok`
   * is whether the rise and run give this leg's slope (measured in either direction),
   * and `swapped` is set when they are the leg's run and rise the wrong way round.
   */
  function diagnoseMeasure(puzzle, legIndex, entry) {
    var leg = puzzle.legs[legIndex];
    var rise = parseInteger(entry.rise), run = parseInteger(entry.run);
    var filled = rise !== null && run !== null && !(rise === 0 && run === 0);
    var measured = filled ? (run === 0 ? { undef: true } : reduce(rise, run)) : null;
    var slope = parseSlope(entry.slope), correct = legSlope(leg);
    var good = !!measured && sameSlope(measured, correct);
    var out = {
      complete: filled && !!slope, form: slopeForm(entry.slope),
      values: null, rise: rise, run: run, slope: slope, measured: measured,
      correct: correct,
      formula: !filled ? { ok: false, code: 'incomplete', marks: {} }
        : good ? { ok: true, code: '', marks: {} } : { ok: false, code: 'measure', marks: { measure: true } },
      measureCode: measured ? slopeCode(measured, correct) : '',
      slopeOk: false, slopeCode: '',
      matchesOwnFormula: !!slope && !!measured && sameSlope(slope, measured),
      swapped: !!measured && !good && Math.abs(rise) === Math.abs(leg.dx) && Math.abs(run) === Math.abs(leg.dy),
      // exactly this leg's rise and run, measured in either direction
      exact: filled && ((rise === leg.dy && run === leg.dx) || (rise === -leg.dy && run === -leg.dx))
    };
    if (slope) {
      out.slopeOk = sameSlope(slope, correct);
      out.slopeCode = slopeCode(slope, correct);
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

  /*
   * Level 1 (pointing): the laser is pointed by hand, so the beam goes the way it was pointed
   * (run across, rise up), not merely along a slope. It hits when the target is on
   * that ray. Same step shape as shotPlan().
   */
  function aimPlan(puzzle, run, rise, edge) {
    var P = puzzle.nodes[0], Q = puzzle.nodes[puzzle.nodes.length - 1];
    var from = { x: P.x, y: P.y };
    if (run === 0 && rise === 0) return [];
    var qx = Q.x - P.x, qy = Q.y - P.y;
    var along = run * qx + rise * qy;
    if (run * qy - rise * qx === 0 && along > 0) return [{ leg: 0, outcome: 'hit', from: from, end: { x: Q.x, y: Q.y } }];
    var lo = puzzle.min - edge, hi = puzzle.max + edge;
    var tx = run > 0 ? (hi - P.x) / run : run < 0 ? (lo - P.x) / run : Infinity;
    var ty = rise > 0 ? (hi - P.y) / rise : rise < 0 ? (lo - P.y) / rise : Infinity;
    var t = Math.min(tx, ty);
    var off = Math.abs(run * qy - rise * qx) / Math.sqrt(run * run + rise * rise);
    return [{ leg: 0, outcome: 'miss', from: from, end: { x: P.x + run * t, y: P.y + rise * t }, near: along > 0 && off < 0.8 }];
  }

  /* ── Version B: walls in the way, and mirrors the student places ────────── */

  /*
   * Version B is the same game with one more job for the student. It starts with no
   * mirrors at all (aim straight at the target), then a wall blocks the straight shot
   * and the student decides where a mirror goes, then two mirrors, then three. The walls
   * are laid so that slanted legs are what works (see "walls that ask for slanted legs").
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
    { id: 0, measure: true, mirrors: 0, min: -8, max: 8, label: 'Measure', detail: 'Rise and run', range: 'All four quadrants' },
    { id: 1, mirrors: 0, min: -8, max: 8, label: 'Stage 1', detail: 'Straight shot', range: 'All four quadrants' },
    { id: 2, mirrors: 1, min: -8, max: 8, label: 'Stage 2', detail: '1 mirror', range: 'All four quadrants' },
    { id: 3, mirrors: 2, min: -8, max: 8, label: 'Stage 3', detail: '2 mirrors', range: 'All four quadrants' },
    { id: 4, mirrors: 3, min: -8, max: 8, label: 'Stage 4', detail: '3 mirrors', range: 'All four quadrants' }
  ];
  var UNLOCK_HITS = 2;       // hits on a stage that open the next one
  var WALL_T = 0.16;         // half a wall's thickness
  var WALL_CAP = 0.3;        // how far a wall reaches past its end rows
  var MAX_WALLS = { 0: 0, 1: 0, 2: 2, 3: 6, 4: 8 };   // pieces: a wall with a window in it is two
  var MIN_ANSWERS = 12;      // a puzzle has at least this many different mirror layouts that work
  var P_WINDOW = 0.5;        // a long wall is, this often, edge to edge with a window in it
  var ENDS_TRIES = 30;       // places tried for the laser and target on one layout of walls
  var MIN_ANSWERS_B = { 1: 10, 2: 12, 3: 12 };  // by mirrors: layouts that work, at the least
  var MIN_SLANTED_B = { 1: 8, 2: 6, 3: 6 };     // and how many of those have every leg slanted
  var MAX_EASY_LEGS = 1;     // no answer to any puzzle has more flat or straight-up legs than this
  var P_ALL_SLANTED = { 1: 0.7, 2: 0.65, 3: 0.7 };   // by mirrors: how often it sets out to make one with none at all
  var HARD_TRIES = { 1: 60, 2: 16, 3: 12 };          // and how long it tries before settling for one (keeps a new puzzle quick)
  var EPS = 1e-9;

  /* Known-good puzzles, used only if generation fails (the tests check it does not). */
  var FALLBACK_B = {
    0: { path: [[-3, -2], [3, 2]], walls: [] },
    1: { path: [[-3, -2], [3, 2]], walls: [] },
    2: { path: [[-4, -3], [-1, 3], [4, -2]], walls: [['v', 0.5, -8, 0]] },
    3: { path: [[-2, 4], [0, 7], [4, -8], [6, 2]], walls: [['v', 0.5, -8, 4], ['v', 3.5, -5, 8]] },
    4: { path: [[7, -3], [1, -8], [-3, 8], [-6, -8], [-8, 2]], walls: [['v', -5.5, -3, 8], ['v', -2.5, -8, 5], ['v', 1.5, -6, 8]] }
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
    var dx = bx - ax, dy = by - ay, t0 = 0, t1 = 1, pi, qi, t;
    for (var i = 0; i < 4; i++) {
      if (i === 0) { pi = -dx; qi = ax - (r.x0 - grow); }
      else if (i === 1) { pi = dx; qi = (r.x1 + grow) - ax; }
      else if (i === 2) { pi = -dy; qi = ay - (r.y0 - grow); }
      else { pi = dy; qi = (r.y1 + grow) - ay; }
      if (pi === 0) { if (qi < 0) return -1; continue; }
      t = qi / pi;
      if (pi < 0) { if (t > t1) return -1; if (t > t0) t0 = t; }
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

  /* ── Version B: walls that ask for slanted legs ────────────────────────────
     Asked for on 2026-12-19: no rule against flat and straight-up legs; the obstacles
     themselves should mean a slanted leg is what works, most of the time. So the
     generator counts, for a layout of walls, every way of doing it, sorted by how many
     of its legs are flat or straight up, and keeps the layouts where the lazy ways are
     not there. */

  /* Sight between every pair of grid points, for one set of walls: see[i * N + j] is 1
     when a beam gets from point i to point j. Point i is (min + i div n, min + i mod n). */
  function sightMap(L, walls) {
    var n = L.max - L.min + 1, N = n * n, see = new Uint8Array(N * N);
    for (var i = 0; i < N; i++) {
      var ax = L.min + Math.floor(i / n), ay = L.min + i % n;
      for (var j = i + 1; j < N; j++) {
        var bx = L.min + Math.floor(j / n), by = L.min + j % n, clear = true;
        for (var k = 0; k < walls.length && clear; k++) if (segEnter(ax, ay, bx, by, walls[k], EPS) >= 0) clear = false;
        if (clear) { see[i * N + j] = 1; see[j * N + i] = 1; }
      }
    }
    return see;
  }

  /*
   * Every way from a to b with exactly `mirrors` mirrors, counted by how many of its
   * legs are flat or straight up: ways[k] is the number of ways with k such legs.
   *   { fewer: true }            fewer mirrors would do
   *   { ways, total, most, path }   most = the largest k with a way; path(k) = one way
   * Like answers(), it counts a way that uses one grid point for two mirrors; those are
   * few, and only make `most` err on the careful side.
   */
  function layouts(L, see, a, b, mirrors) {
    var n = L.max - L.min + 1, N = n * n, K = mirrors + 2;
    var ai = (a.x - L.min) * n + (a.y - L.min), bi = (b.x - L.min) * n + (b.y - L.min);
    var X = new Int16Array(N), Y = new Int16Array(N), i, k, f, p, ax, row;
    for (i = 0; i < N; i++) { X[i] = L.min + Math.floor(i / n); Y[i] = L.min + i % n; }
    /* Is c strictly between f and p on the line through them? (inside(), on numbers.) */
    function between(f, p, cx, cy) {
      var vx = X[p] - X[f], vy = Y[p] - Y[f], wx = cx - X[f], wy = cy - Y[f];
      if (vx * wy - vy * wx !== 0) return false;
      var dot = vx * wx + vy * wy;
      return dot > 0 && dot < vx * vx + vy * vy;
    }
    function open(f, p) {
      return see[f * N + p] === 1 && !between(f, p, a.x, a.y) && !between(f, p, b.x, b.y);
    }
    var cur = new Float64Array(N * K), active = [ai], preds = [];
    cur[ai * K] = 1;
    for (var m = 0; m < mirrors; m++) {
      for (i = 0; i < active.length; i++) if (open(active[i], bi)) return { fewer: true };
      var next = new Float64Array(N * K), pred = new Int32Array(N * K), on = [];
      for (i = 0; i < active.length; i++) {
        f = active[i]; row = f * N;
        for (p = 0; p < N; p++) {
          if (see[row + p] !== 1 || p === ai || p === bi) continue;
          if (between(f, p, a.x, a.y) || between(f, p, b.x, b.y)) continue;
          ax = X[f] === X[p] || Y[f] === Y[p] ? 1 : 0;
          for (k = 0; k + ax < K; k++) {
            if (cur[f * K + k] === 0) continue;
            if (next[p * K + k + ax] === 0) pred[p * K + k + ax] = f + 1;
            next[p * K + k + ax] += cur[f * K + k];
          }
        }
      }
      for (p = 0; p < N; p++) for (k = 0; k < K; k++) if (next[p * K + k] !== 0) { on.push(p); break; }
      cur = next; active = on; preds.push(pred);
    }
    var ways = [], last = [], total = 0, most = -1;
    for (k = 0; k < K; k++) { ways.push(0); last.push(-1); }
    for (i = 0; i < active.length; i++) {
      f = active[i];
      if (!open(f, bi)) continue;
      ax = X[f] === b.x || Y[f] === b.y ? 1 : 0;
      for (k = 0; k + ax < K; k++) {
        if (cur[f * K + k] === 0) continue;
        if (last[k + ax] < 0) last[k + ax] = f;
        ways[k + ax] += cur[f * K + k];
      }
    }
    for (k = 0; k < K; k++) { total += ways[k]; if (ways[k]) most = k; }
    return {
      ways: ways, total: total, most: most,
      /* One way with exactly k flat or straight-up legs: the mirrors, in order. */
      path: function (kk) {
        if (!ways[kk]) return null;
        var out = [], at = last[kk], px = b.x, py = b.y, left = kk;
        for (var mm = mirrors - 1; mm >= 0; mm--) {
          left -= X[at] === px || Y[at] === py ? 1 : 0;
          out.unshift({ x: X[at], y: Y[at] });
          px = X[at]; py = Y[at];
          at = preds[mm][at * K + left] - 1;
        }
        return out;
      }
    };
  }

  /*
   * Walls for a stage: a run of long walls across the grid, the laser before the first
   * and the target past the last. Each wall either reaches from one edge and stops short
   * of the other, or runs edge to edge with a window in it. A window has to be shot
   * through, and a beam through a window that is not level with where it started is a
   * slanted one.
   */
  function barriers(L, rng) {
    var n = Math.max(1, L.mirrors) + (L.mirrors > 1 && rng() < 0.3 ? 1 : 0), cuts = [], i, tries = 0;
    while (cuts.length < n && tries++ < 60) {
      var c = randInt(rng, L.min + 2, L.max - 3), far = c !== -1;   // -0.5 holds an axis's numbers
      for (i = 0; i < cuts.length; i++) if (Math.abs(cuts[i] - c) < 3) far = false;
      if (far) cuts.push(c);
    }
    if (cuts.length < n) return null;
    cuts.sort(function (p, q) { return p - q; });
    var dir = rng() < 0.5 ? 'v' : 'h', high = rng() < 0.5, walls = [];
    for (i = 0; i < n; i++) {
      var at = cuts[i] + 0.5;
      if (rng() < P_WINDOW) {
        var g = randInt(rng, 2, 3), lo = randInt(rng, L.min + 2, L.max - 2 - g);
        walls.push(wall(dir, at, L.min, lo), wall(dir, at, lo + g, L.max));
      } else {
        var gap = randInt(rng, 2, 5);
        if (rng() < 0.8) high = !high;                     // gaps mostly alternate ends
        walls.push(high ? wall(dir, at, L.min, L.max - gap) : wall(dir, at, L.min + gap, L.max));
      }
    }
    return { walls: walls, dir: dir, first: cuts[0], last: cuts[n - 1] };
  }

  /*
   * A Version B puzzle with walls: lay the walls, then look for a place for the laser
   * and a place for the target, on opposite sides, where the stage's number of mirrors
   * is what it takes and at most `allow` legs of any answer can be flat or straight up.
   */
  function craft(L, rng, allow) {
    var base = barriers(L, rng);
    if (!base) return null;
    var see = sightMap(L, base.walls), legs = L.mirrors + 1;
    for (var t = 0; t < ENDS_TRIES; t++) {
      var p = { u: randInt(rng, L.min, base.first), v: randInt(rng, L.min, L.max) };
      var q = { u: randInt(rng, base.last + 1, L.max), v: randInt(rng, L.min, L.max) };
      if (rng() < 0.5) { var swap = p; p = q; q = swap; }
      var a = base.dir === 'v' ? { x: p.u, y: p.v } : { x: p.v, y: p.u };
      var b = base.dir === 'v' ? { x: q.u, y: q.v } : { x: q.v, y: q.u };
      var r = layouts(L, see, a, b, L.mirrors);
      if (r.fewer || r.most < 0 || r.most >= legs || r.most > allow) continue;
      if (r.total < MIN_ANSWERS_B[L.mirrors] || r.ways[0] < MIN_SLANTED_B[L.mirrors]) continue;
      // The answer that is kept is one with every leg slanted.
      var solution = r.path(0), path = [a].concat(solution).concat([b]), clear = true, i, j;
      for (i = 0; i < path.length && clear; i++) for (j = 0; j < i; j++) if (path[i].x === path[j].x && path[i].y === path[j].y) clear = false;
      var s = clear ? sight({ walls: base.walls }, path) : [];
      for (i = 0; i < s.length; i++) if (!s[i].clear) clear = false;
      if (!clear) continue;
      return { a: a, b: b, walls: base.walls, solution: solution, most: r.most };
    }
    return null;
  }

  function rectsNear(a, b, gap) {
    return a.x0 - gap < b.x1 && b.x0 - gap < a.x1 && a.y0 - gap < b.y1 && b.y0 - gap < a.y1;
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
   * A new Version B puzzle for a stage. `solution` is one set of mirror spots that
   * works, kept so the tests can prove every puzzle has an answer; the student is free
   * to find any other. No puzzle can be done with fewer mirrors than its stage says.
   * In most (P_ALL_SLANTED) every answer there is has slanted legs only; in the rest
   * an answer can have one flat or straight-up leg, never more.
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
    var allow = rng() < P_ALL_SLANTED[L.mirrors] ? 0 : MAX_EASY_LEGS;
    for (var tries = 0; tries < 400; tries++) {
      if (tries === HARD_TRIES[L.mirrors]) allow = MAX_EASY_LEGS;   // taking too long: settle for one easy leg
      var made = craft(L, rng, allow);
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
    for (i = 0; i < path.length - 1; i++) if (path[i].x === path[i + 1].x || path[i].y === path[i + 1].y) return 'the kept solution has a flat or vertical leg';
    if (reach(L, walls, a, b, L.mirrors, false).legs !== Infinity) return 'can be done with fewer mirrors';
    if (reach(L, walls, a, b, L.mirrors + 1, true).legs !== Infinity) return 'can be done with flat and vertical legs only';
    if (L.mirrors > 1 && answers(L, walls, a, b, L.mirrors) < MIN_ANSWERS) return 'too few answers';
    var r = layouts(L, sightMap(L, walls), a, b, L.mirrors);
    if (r.fewer) return 'can be done with fewer mirrors';
    if (r.most > MAX_EASY_LEGS) return 'an answer can have ' + r.most + ' flat or vertical legs';
    if (r.total < MIN_ANSWERS_B[L.mirrors]) return 'too few answers';
    if (r.ways[0] < MIN_SLANTED_B[L.mirrors]) return 'too few answers with every leg slanted';
    return '';
  }

  SL.Puzzle = {
    LEVELS: LEVELS, level: level,
    STAGES: STAGES, stage: stage, UNLOCK_HITS: UNLOCK_HITS,
    generateB: generateB, validateB: validateB, setMirrors: setMirrors, sight: sight, reach: reach, answers: answers,
    sightMap: sightMap, layouts: layouts, craft: craft, barriers: barriers, MAX_EASY_LEGS: MAX_EASY_LEGS,
    wall: wall, FALLBACK_B: FALLBACK_B, fallbackB: fallbackB,
    generate: generate, validate: validate, FALLBACK: FALLBACK,
    parseInteger: parseInteger, parseSlope: parseSlope, slopeForm: slopeForm,
    legSlope: legSlope, sameSlope: sameSlope, slopeCode: slopeCode, reduce: reduce,
    fmtNum: fmtNum, fmtSlope: fmtSlope, saySlope: saySlope,
    checkFormula: checkFormula, diagnose: diagnose, diagnoseMeasure: diagnoseMeasure,
    aimVector: aimVector, shotPlan: shotPlan, aimPlan: aimPlan
  };
})(typeof module === 'object' && module.exports
  ? (module.exports = globalThis.SlopeLaser = globalThis.SlopeLaser || {})
  : (window.SlopeLaser = window.SlopeLaser || {}));
