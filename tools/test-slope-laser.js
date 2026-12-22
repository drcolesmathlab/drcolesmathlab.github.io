#!/usr/bin/env node
/*
 * test-slope-laser.js — checks Slope Laser's math and colours without a browser.
 *
 *   1. Answer parsing: every form a student can type for a slope.
 *   2. Formula checking: both orders of the two points, and each named mistake.
 *   3. Generation: thousands of puzzles per level, each validated from scratch.
 *   4. Firing: a correct slope always lands exactly; a wrong one never does.
 *   5. Version B: walls and sight lines, the fewest-mirrors search, beams that meet
 *      a wall, and thousands of generated puzzles each validated from scratch.
 *   6. Contrast: every text and boundary pair in apps/slope-laser/styles.css
 *      against WCAG 2.1 AA (4.5:1 text, 3:1 large text and control boundaries).
 *
 * Lives in tools/, which the site does not publish.
 *
 * Usage:  node tools/test-slope-laser.js      (exit 0 = all passed)
 */

'use strict';

const path = require('path');
const { Puzzle: P } = require(path.join('..', 'apps', 'slope-laser', 'src', 'puzzle.js'));

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; return; }
  failed++;
  console.error('  ✗ ' + msg);
}
function eq(got, want, msg) {
  ok(JSON.stringify(got) === JSON.stringify(want), `${msg}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}

/* Seeded generator (mulberry32), so a failure can be reproduced. */
function rngFrom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ── 1. parsing ──────────────────────────────────────────────────────────── */

function slope(s) {
  const r = P.parseSlope(s);
  if (!r) return null;
  return r.undef ? 'undef' : r.n + '/' + r.d;
}
eq(slope('2'), '2/1', 'whole number');
eq(slope('-3'), '-3/1', 'negative whole number');
eq(slope('\u22123'), '-3/1', 'unicode minus');
eq(slope('6/3'), '2/1', 'unsimplified fraction');
eq(slope('3/4'), '3/4', 'fraction');
eq(slope('-3/4'), '-3/4', 'negative fraction');
eq(slope('3/-4'), '-3/4', 'minus on the bottom');
eq(slope('-6/-8'), '3/4', 'two minus signs');
eq(slope(' 6 / 8 '), '3/4', 'spaces');
eq(slope('(-6)/(8)'), '-3/4', 'brackets');
eq(slope('0'), '0/1', 'zero');
eq(slope('0/5'), '0/1', 'zero over a number');
eq(slope('0/-5'), '0/1', 'zero over a negative');
eq(slope('1.5'), '3/2', 'decimal');
eq(slope('-0.25'), '-1/4', 'negative decimal');
eq(slope('.5'), '1/2', 'decimal with no leading zero');
eq(slope('1 1/2'), '3/2', 'mixed number');
eq(slope('-2 1/4'), '-9/4', 'negative mixed number');
eq(slope('undefined'), 'undef', 'undefined');
eq(slope('Undefined'), 'undef', 'Undefined, capitalised');
eq(slope('und'), 'undef', 'und');
eq(slope('5/0'), 'undef', 'a number over zero reads as undefined');
eq(slope('0/0'), null, 'zero over zero is not a slope');
eq(slope(''), null, 'empty');
eq(slope('-'), null, 'a lone minus');
eq(slope('/'), null, 'a lone slash');
eq(slope('3/'), null, 'unfinished fraction');
eq(slope('abc'), null, 'letters');
eq(slope('no slope'), null, '"no slope" is ambiguous, so it is not accepted');
eq(slope('1/2/3'), null, 'two slashes');
ok(P.parseSlope('3/4').simplest === true, '3/4 is in lowest terms');
ok(P.parseSlope('6/8').simplest === false, '6/8 is not in lowest terms');
ok(P.parseSlope('4/1').simplest === false, '4/1 is not the simplest form');

eq(P.parseInteger('7'), 7, 'integer');
eq(P.parseInteger('-7'), -7, 'negative integer');
eq(P.parseInteger('\u22127'), -7, 'integer with unicode minus');
eq(P.parseInteger('0'), 0, 'zero');
eq(P.parseInteger(''), null, 'empty box');
eq(P.parseInteger('-'), null, 'lone minus in a box');
eq(P.parseInteger('1.5'), null, 'a decimal is not a coordinate');
eq(P.parseInteger('3/4'), null, 'a fraction is not a coordinate');

eq(P.fmtSlope(P.parseSlope('-6/8')), '\u22123/4', 'display of a negative fraction');
eq(P.fmtSlope(P.parseSlope('4/2')), '2', 'display of a whole number');
eq(P.fmtSlope(P.parseSlope('0/3')), '0', 'display of zero (never -0)');
eq(P.fmtSlope(P.parseSlope('0/-3')), '0', 'display of zero from a negative bottom');
eq(P.fmtSlope({ undef: true }), 'undefined', 'display of undefined');
eq(P.saySlope(P.parseSlope('-3/4')), 'negative 3 over 4', 'spoken form');

/* ── 2. formula and slope checking ───────────────────────────────────────── */

// Laser (2, 1) -> Mirror A (5, 7) -> Target (9, 3).   Slopes: 6/3 = 2, then -4/4 = -1.
const demo = {
  level: 1, min: 0, max: 10,
  nodes: [
    { kind: 'laser', name: 'Laser', short: 'Laser', x: 2, y: 1 },
    { kind: 'mirror', name: 'Mirror A', short: 'A', x: 5, y: 7 },
    { kind: 'target', name: 'Target', short: 'Target', x: 9, y: 3 }
  ],
  legs: [{ index: 0, from: 0, to: 1, dx: 3, dy: 6 }, { index: 1, from: 1, to: 2, dx: 4, dy: -4 }]
};
function entry(y2, y1, x2, x1, s) { return { y2: String(y2), y1: String(y1), x2: String(x2), x1: String(x1), slope: s }; }

let d = P.diagnose(demo, 0, entry(7, 1, 5, 2, '2'));
ok(d.complete && d.formula.ok && d.slopeOk, 'leg 1, formula forwards, slope 2');
d = P.diagnose(demo, 0, entry(1, 7, 2, 5, '6/3'));
ok(d.formula.ok && d.slopeOk, 'leg 1, points in the other order, slope 6/3');
d = P.diagnose(demo, 0, entry(1, 7, 2, 5, '-6/-3'));
ok(d.formula.ok && d.slopeOk, 'leg 1, the other order, slope typed as -6/-3');
d = P.diagnose(demo, 0, entry(5, 2, 7, 1, '1/2'));
ok(!d.formula.ok && d.formula.code === 'swapped-xy' && !d.slopeOk && d.slopeCode === 'reciprocal' && d.matchesOwnFormula,
  'leg 1, x over y: named as swapped, slope named as the reciprocal');
d = P.diagnose(demo, 0, entry(7, 1, 2, 5, '-2'));
ok(!d.formula.ok && d.formula.code === 'mixed-order' && d.slopeCode === 'sign' && d.matchesOwnFormula,
  'leg 1, mixed order: named, and the sign error it causes is named');
eq(d.formula.marks, { y2: false, y1: false, x2: true, x1: true }, 'mixed order marks the bottom row');
d = P.diagnose(demo, 0, entry(7, 1, 5, 3, '2'));
ok(!d.formula.ok && d.formula.code === 'wrong-numbers' && d.slopeOk, 'leg 1, one wrong number but the right slope');
eq(d.formula.marks, { y2: false, y1: false, x2: false, x1: true }, 'only the wrong box is marked');
d = P.diagnose(demo, 0, entry(7, 1, 5, 2, '3'));
ok(d.formula.ok && !d.slopeOk && d.slopeCode === 'arithmetic', 'leg 1, right formula, wrong arithmetic');
d = P.diagnose(demo, 1, entry(3, 7, 9, 5, '1'));
ok(d.formula.ok && !d.slopeOk && d.slopeCode === 'sign', 'leg 2, sign error');
d = P.diagnose(demo, 1, entry(3, 7, 9, 5, '-1'));
ok(d.formula.ok && d.slopeOk, 'leg 2, slope -1');
d = P.diagnose(demo, 0, entry(7, 1, 5, '', '2'));
ok(!d.complete, 'an empty box means the leg is not ready');
d = P.diagnose(demo, 0, entry(7, 1, 5, 2, ''));
ok(!d.complete, 'no slope means the leg is not ready');

// A vertical leg and a horizontal leg.
const special = {
  level: 2, min: -8, max: 8,
  nodes: [
    { kind: 'laser', name: 'Laser', short: 'Laser', x: -3, y: -4 },
    { kind: 'mirror', name: 'Mirror A', short: 'A', x: -3, y: 5 },
    { kind: 'mirror', name: 'Mirror B', short: 'B', x: 4, y: 5 },
    { kind: 'target', name: 'Target', short: 'Target', x: 6, y: -2 }
  ],
  legs: [
    { index: 0, from: 0, to: 1, dx: 0, dy: 9 },
    { index: 1, from: 1, to: 2, dx: 7, dy: 0 },
    { index: 2, from: 2, to: 3, dx: 2, dy: -7 }
  ]
};
d = P.diagnose(special, 0, entry(5, -4, -3, -3, 'undefined'));
ok(d.formula.ok && d.slopeOk, 'vertical leg: undefined');
d = P.diagnose(special, 0, entry(5, -4, -3, -3, '9/0'));
ok(d.slopeOk, 'vertical leg: 9/0 is accepted as undefined');
d = P.diagnose(special, 0, entry(5, -4, -3, -3, '0'));
ok(!d.slopeOk && d.slopeCode === 'zero-for-undefined', 'vertical leg: 0 is named as the zero/undefined mix-up');
d = P.diagnose(special, 0, entry(5, -4, -3, -3, '9'));
ok(!d.slopeOk && d.slopeCode === 'should-be-undefined', 'vertical leg: a number is wrong');
d = P.diagnose(special, 1, entry(5, 5, 4, -3, '0'));
ok(d.formula.ok && d.slopeOk, 'horizontal leg: 0');
d = P.diagnose(special, 1, entry(5, 5, 4, -3, '0/7'));
ok(d.slopeOk, 'horizontal leg: 0/7');
d = P.diagnose(special, 1, entry(5, 5, 4, -3, 'undefined'));
ok(!d.slopeOk && d.slopeCode === 'undefined-for-zero', 'horizontal leg: undefined is named as the mix-up');
d = P.diagnose(special, 2, entry(-2, 5, 6, 4, '-7/2'));
ok(d.formula.ok && d.slopeOk, 'negative coordinates: (-2 - 5)/(6 - 4) = -7/2');
d = P.diagnose(special, 2, entry(-2, 5, 6, 4, '-3.5'));
ok(d.slopeOk, 'the same slope as a decimal');
d = P.diagnose(special, 2, entry(-2, 5, 6, 4, '-2/7'));
ok(!d.slopeOk && d.slopeCode === 'reciprocal', 'reciprocal of a negative slope');

/* ── 2a. simplest form: a fraction answer is fully reduced (Dr. Cole, 2026-12-20) ── */
{
  const form = (t) => { const f = P.slopeForm(t); return f.ok ? 'ok' : f.code; };
  // accepted as written
  ['3/2', '-3/4', '1/7', '-13/16', '2', '-2', '0', '1.5', '-0.25', '.5', 'undefined', '5/0'].forEach((t) => eq(form(t), 'ok', `simplest form: ${t} is accepted`));
  // a common factor
  eq(P.slopeForm('6/4'), { ok: false, code: 'reduce', n: 6, d: 4, by: 2 }, 'simplest form: 6/4 shares a factor of 2');
  eq(P.slopeForm('-9/12').by, 3, 'simplest form: -9/12 shares a factor of 3');
  ['2/4', '10/8', '-6/9', '12/16'].forEach((t) => eq(form(t), 'reduce', `simplest form: ${t} must be reduced`));
  // a whole number written as a fraction
  ['6/3', '-8/2', '5/1', '-4/4', '7/7', '4/-1', '6/-3'].forEach((t) => eq(form(t), 'whole', `simplest form: ${t} is a whole number`));
  ['0/5', '0/-3', '-0/2'].forEach((t) => eq(form(t), 'zero', `simplest form: ${t} is 0`));
  // one minus sign may be on the top or on the bottom (2026-12-21); it still has to be reduced
  ['3/-4', '1/-2', '-3/4', '-1/2'].forEach((t) => eq(form(t), 'ok', `simplest form: ${t} is accepted, wherever its one minus sign is`));
  eq(P.slopeForm('6/-4'), { ok: false, code: 'reduce', n: 6, d: -4, by: 2 }, 'simplest form: 6/-4 must still be reduced');
  ok(P.sameSlope(P.parseSlope('1/-3'), P.parseSlope('-1/3')), '1/-3 and -1/3 are the same slope');
  ['-3/-4', '-6/-4', '-6/-3'].forEach((t) => eq(form(t), 'two-negatives', `simplest form: ${t} has two minus signs`));
  eq(form('1 1/2'), 'mixed', 'simplest form: a mixed number is not one fraction');
  eq(form(''), 'none', 'simplest form: nothing typed'); eq(form('abc'), 'none', 'simplest form: not a slope');
  // every reduced form of every slope a puzzle can have is accepted, and every multiple of it is not
  let wrong = 0;
  for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
    if (dx === 0) continue;
    const r = P.reduce(dy, dx), best = r.d === 1 ? String(r.n) : r.n + '/' + r.d;
    if (form(best) !== 'ok') wrong++;
    if (!P.sameSlope(P.parseSlope(best), P.legSlope({ dx, dy }))) wrong++;
    if (r.d !== 1 && form(2 * r.n + '/' + 2 * r.d) !== 'reduce') wrong++;
    if (r.d !== 1 && r.n > 0 && form(-r.n + '/' + -r.d) === 'ok') wrong++;      // two minus signs
    const flip = -r.n + '/' + -r.d;                      // the same reduced fraction with its sign on the bottom
    if (r.d !== 1 && r.n < 0 && form(flip) !== 'ok') wrong++;
    if (dy + '/' + dx !== best && dy + '/' + dx !== flip && form(dy + '/' + dx) === 'ok') wrong++;
  }
  eq(wrong, 0, 'simplest form: for every rise and run from -10 to 10, only the reduced form passes, with one minus sign on the top or the bottom');
  // Decimals (asked for on 2026-12-20: accepted only when exact, no rounding of any sort).
  // For every slope a puzzle can have: its exact decimal, if it has one, is that slope;
  // every rounding and every cut-short version to 1..6 places is not, is named 'rounded',
  // and a shot fired with it misses.
  let exactBad = 0, roundedHit = 0, roundedCode = 0, tried = 0, exactSeen = 0;
  for (let dy = -10; dy <= 10; dy++) for (let dx = 1; dx <= 10; dx++) {
    const correct = P.legSlope({ dx, dy }), r = P.reduce(dy, dx);
    // the two points of the leg, placed so that both are on a 0..20 grid
    const pz = { min: -10, max: 30, nodes: [{ x: 5, y: 10, kind: 'laser' }, { x: 5 + dx, y: 10 + dy, kind: 'target' }], legs: [{ from: 0, to: 1, dx, dy }] };
    for (let k = 1; k <= 6; k++) {
      const scale = Math.pow(10, k), num = dy * scale, whole = Number.isInteger(num / dx);
      const forms = whole ? [num / dx] : [Math.floor(num / dx), Math.ceil(num / dx), Math.round(num / dx)];
      forms.forEach((v) => {
        const neg = v < 0, a = Math.abs(v), text = (neg ? '-' : '') + Math.floor(a / scale) + '.' + String(a % scale).padStart(k, '0');
        const typed = P.parseSlope(text), same = P.sameSlope(typed, correct);
        if (whole) { exactSeen++; if (!same || P.slopeForm(text).ok !== true) exactBad++; return; }
        tried++;
        if (same) roundedHit++;
        if (P.slopeCode(typed, correct) !== 'rounded') roundedCode++;
        if (P.shotPlan(pz, [{ slope: text }], 2)[0].outcome === 'hit') roundedHit++;
      });
    }
  }
  ok(exactSeen > 300 && exactBad === 0, `decimals: an exact decimal is the slope it names (${exactSeen} checked)`);
  eq(roundedHit, 0, "decimals: sweep found no rounded decimal that hits"); ok(tried > 1000 && roundedHit === 0, `decimals: no rounded or cut-short decimal equals the slope or hits (${tried} checked, 1 to 6 places)`);
  eq(roundedCode, 0, 'decimals: every one of them is named as rounded');
  eq(P.slopeCode(P.parseSlope('0.6'), P.parseSlope('1/2')), 'arithmetic', 'decimals: 0.6 for 1/2 is a wrong answer, not a rounding');
  eq(P.slopeCode(P.parseSlope('1.5'), P.parseSlope('5/3')), 'arithmetic', 'decimals: 1.5 for 5/3 is a wrong answer, not a rounding');
  eq(P.slopeCode(P.parseSlope('0.33'), P.parseSlope('1/3')), 'rounded', 'decimals: 0.33 for 1/3 is rounded');
  eq(P.slopeCode(P.parseSlope('0.67'), P.parseSlope('2/3')), 'rounded', 'decimals: 0.67 for 2/3 is rounded');
  eq(P.slopeCode(P.parseSlope('-0.333333'), P.parseSlope('-1/3')), 'rounded', 'decimals: six places of thirds is still rounded');
  eq(P.slopeCode(P.parseSlope('1/3'), P.parseSlope('1/3')), '', 'decimals: the fraction itself is right');
  // diagnose carries it, and it has nothing to do with being right
  const d = P.diagnose({ legs: [{ from: 0, to: 1, dx: 4, dy: 6 }], nodes: [{ x: 2, y: 1 }, { x: 6, y: 7 }] }, 0, { y2: '7', y1: '1', x2: '6', x1: '2', slope: '6/4' });
  ok(d.complete && d.slopeOk && !d.form.ok && d.form.code === 'reduce', 'diagnose: 6/4 for a slope of 3/2 is right but not in simplest form');
  const w = P.diagnose({ legs: [{ from: 0, to: 1, dx: 4, dy: 6 }], nodes: [{ x: 2, y: 1 }, { x: 6, y: 7 }] }, 0, { y2: '7', y1: '1', x2: '6', x1: '2', slope: '4/6' });
  ok(w.complete && !w.slopeOk && !w.form.ok, 'diagnose: a wrong slope that is not reduced is flagged the same way');
}

/* ── 2b. the measuring level: rise and run counted off the grid, slope typed ──── */
{
  // one leg from (2, 1) to (6, 7): rise 6, run 4, slope 3/2
  const pz = { legs: [{ from: 0, to: 1, dx: 4, dy: 6 }], nodes: [{ x: 2, y: 1 }, { x: 6, y: 7 }] };
  const m = (rise, run, slope) => P.diagnoseMeasure(pz, 0, { rise: String(rise), run: String(run), slope: slope === undefined ? '' : slope });
  ok(!m(6, 4).complete, 'measure: a measurement alone is not complete: the slope has to be typed');
  ok(m(6, 4, '3/2').complete && m(6, 4, '3/2').slopeOk && m(6, 4, '3/2').form.ok && m(6, 4, '3/2').formula.ok && m(6, 4, '3/2').exact, 'measure: rise 6, run 4, slope 3/2 is right');
  ok(m(6, 4, '6/4').complete && m(6, 4, '6/4').slopeOk && !m(6, 4, '6/4').form.ok, 'measure: the slope as measured, 6/4, is right but has to be reduced');
  ok(m(-6, -4, '3/2').formula.ok && m(-6, -4, '3/2').exact, 'measure: the same leg measured backwards is right');
  ok(m(3, 2, '3/2').formula.ok && !m(3, 2, '3/2').exact, 'measure: an equal slope from other numbers is accepted but is not the leg itself');
  ok(!m(4, 6, '2/3').formula.ok && m(4, 6, '2/3').swapped && m(4, 6, '2/3').matchesOwnFormula, 'measure: rise and run swapped is named as swapped');
  ok(!m(6, -4, '-3/2').formula.ok && m(6, -4, '-3/2').measureCode === 'sign', 'measure: a wrong sign in the measurement is named');
  ok(m(6, 4, '-3/2').formula.ok && !m(6, 4, '-3/2').slopeOk && m(6, 4, '-3/2').slopeCode === 'sign' && !m(6, 4, '-3/2').matchesOwnFormula, 'measure: right measurement, wrong sign on the slope');
  ok(m(5, 4, '3/2').slopeOk && !m(5, 4, '3/2').formula.ok && m(5, 4, '3/2').formula.marks.measure, 'measure: the right slope on a wrong measurement hits, with the measurement marked');
  ok(!m('', 4, '3/2').complete && !m(6, '', '3/2').complete, 'measure: a missing rise or run is not complete');
  ok(!m(0, 0, '0').complete, 'measure: 0 over 0 is not a measurement');
  ok(m(5, 0, 'undefined').complete && m(5, 0, 'undefined').measured.undef && !m(5, 0, 'undefined').slopeOk, 'measure: run 0 is an undefined slope');
  eq([m(6, 4, '3/2').rise, m(6, 4, '3/2').run], [6, 4], 'measure: rise and run are kept as measured');
  // a straight-up leg and a flat one
  const up = { legs: [{ from: 0, to: 1, dx: 0, dy: 5 }], nodes: [{ x: 3, y: 1 }, { x: 3, y: 6 }] };
  ok(P.diagnoseMeasure(up, 0, { rise: '5', run: '0', slope: 'undefined' }).slopeOk, 'measure: a straight-up leg takes run 0 and undefined');
  const flat = { legs: [{ from: 0, to: 1, dx: 4, dy: 0 }], nodes: [{ x: 1, y: 2 }, { x: 5, y: 2 }] };
  ok(P.diagnoseMeasure(flat, 0, { rise: '0', run: '4', slope: '0' }).slopeOk, 'measure: a flat leg takes rise 0 and a slope of 0');
  ok(!P.diagnoseMeasure(flat, 0, { rise: '0', run: '4', slope: '0/4' }).form.ok, 'measure: 0 over 4 has to be typed as 0');
  ok(P.level(0).measure && P.stage(0).measure && !P.level(1).measure && !P.stage(1).measure, 'measure: id 0 is the measuring one in both versions');
}

/* ── 3 and 4. generation and firing ──────────────────────────────────────── */

const ROUNDS = 4000;
P.LEVELS.forEach((L) => {
  const rng = rngFrom(1000 + L.id);
  let zero = 0, undef = 0, negCoord = 0, negSlope = 0, bad = 0, fallback = 0;
  const quads = [0, 0, 0, 0];   // puzzles with a point in Quadrant I, II, III, IV
  const fb = JSON.stringify(P.FALLBACK[L.id]);
  for (let r = 0; r < ROUNDS; r++) {
    const pz = P.generate(L.id, rng);
    const why = P.validate(pz);
    if (why) { bad++; if (bad <= 3) console.error(`  ✗ level ${L.id} round ${r}: ${why} ${JSON.stringify(pz.nodes.map((n) => [n.x, n.y]))}`); continue; }
    if (JSON.stringify(pz.nodes.map((n) => [n.x, n.y])) === fb) fallback++;
    if (pz.nodes.length !== L.mirrors + 2 || pz.legs.length !== L.mirrors + 1) bad++;
    if (pz.nodes.some((n) => n.x < 0 || n.y < 0)) negCoord++;
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([qx, qy], k) => { if (pz.nodes.some((n) => n.x * qx > 0 && n.y * qy > 0)) quads[k]++; });

    // Right answers land exactly, in every accepted form; the plan ends on the target.
    const right = pz.legs.map((leg) => {
      const A = pz.nodes[leg.from], B = pz.nodes[leg.to];
      const s = P.legSlope(leg);
      if (s.undef) undef++; else if (s.n === 0) zero++; else if (s.n < 0) negSlope++;
      const typed = leg.dx === 0 ? 'undefined' : leg.dy + '/' + leg.dx;   // unsimplified, signs as they fall
      return entry(B.y, A.y, B.x, A.x, typed);
    });
    const plan = P.shotPlan(pz, right, 0.7);
    const last = plan[plan.length - 1];
    if (plan.length !== pz.legs.length || plan.some((s) => s.outcome !== 'hit') ||
        last.end.x !== pz.nodes[pz.nodes.length - 1].x || last.end.y !== pz.nodes[pz.nodes.length - 1].y) {
      bad++; if (bad <= 3) console.error(`  ✗ level ${L.id} round ${r}: correct slopes did not hit`);
    }
    for (let i = 0; i < pz.legs.length; i++) {
      const dg = P.diagnose(pz, i, right[i]);
      if (!dg.complete || !dg.formula.ok || !dg.slopeOk) { bad++; break; }
      // The same leg with the two points the other way round.
      const flip = entry(right[i].y1, right[i].y2, right[i].x1, right[i].x2, P.fmtSlope(P.legSlope(pz.legs[i])).replace('\u2212', '-'));
      const df = P.diagnose(pz, i, flip);
      if (!df.formula.ok || !df.slopeOk) { bad++; break; }
    }

    // A wrong slope on each leg in turn: the beam stops there and never reaches the target.
    for (let i = 0; i < pz.legs.length; i++) {
      const s = P.legSlope(pz.legs[i]);
      const wrongs = s.undef ? ['0', '1', '-3/2'] : ['undefined', (s.n + 1) + '/' + s.d, (-s.n - 1) + '/' + s.d];
      for (const w of wrongs) {
        const tryIt = right.map((e, k) => (k === i ? Object.assign({}, e, { slope: w }) : e));
        const p2 = P.shotPlan(pz, tryIt, 0.7);
        const end = p2[p2.length - 1];
        const lo = pz.min - 0.7, hi = pz.max + 0.7;
        if (p2.length !== i + 1 || end.outcome === 'hit') { bad++; continue; }
        if (end.outcome === 'miss') {
          const onEdge = [end.end.x - lo, hi - end.end.x, end.end.y - lo, hi - end.end.y].some((v) => Math.abs(v) < 1e-9);
          const inside = end.end.x >= lo - 1e-9 && end.end.x <= hi + 1e-9 && end.end.y >= lo - 1e-9 && end.end.y <= hi + 1e-9;
          if (!onEdge || !inside) { bad++; if (bad <= 3) console.error(`  ✗ level ${L.id}: a missed beam did not end on the board edge`); }
        } else if (end.blocker === pz.legs[i].to) { bad++; }
      }
    }
  }
  const legs = ROUNDS * (L.mirrors + 1);
  ok(bad === 0, `level ${L.id}: ${bad} bad puzzles or shots in ${ROUNDS}`);
  ok(fallback < ROUNDS * 0.002, `level ${L.id}: fell back to the fixed puzzle ${fallback} times`);
  ok(zero > ROUNDS * 0.1 && zero < ROUNDS * 0.22, `level ${L.id}: horizontal legs in ${zero} of ${ROUNDS} puzzles (want about 16%)`);
  ok(undef > ROUNDS * 0.1 && undef < ROUNDS * 0.22, `level ${L.id}: vertical legs in ${undef} of ${ROUNDS} puzzles (want about 16%)`);
  ok(negSlope > legs * 0.25, `level ${L.id}: negative slopes on ${negSlope} of ${legs} legs`);
  // Every level has all four quadrants (asked for on 2026-12-21). With only two points
  // (Level 0) about 1 puzzle in 13 lands wholly in Quadrant I by chance.
  ok(L.min < 0 && L.max > 0, `level ${L.id}: the grid has all four quadrants`);
  ok(negCoord > ROUNDS * (L.mirrors === 0 ? 0.85 : 0.95), `level ${L.id}: negative coordinates in ${negCoord} of ${ROUNDS} puzzles`);
  ok(quads.every((q) => q > ROUNDS * 0.2), `level ${L.id}: a point in each quadrant, I to IV: ${quads.join(', ')} of ${ROUNDS} puzzles`);
  console.log(`  level ${L.id}: ${ROUNDS} puzzles — slope 0 in ${(zero / ROUNDS * 100).toFixed(1)}%, undefined in ${(undef / ROUNDS * 100).toFixed(1)}%, ` +
    `negative slope on ${(negSlope / legs * 100).toFixed(0)}% of legs, fallback ${fallback}`);
});

// The first puzzle a student ever sees has no special leg.
{
  const rng = rngFrom(7);
  let specialLegs = 0;
  for (let r = 0; r < 500; r++) {
    const pz = P.generate(1, rng, { special: 'none' });
    if (pz.legs.some((l) => l.dx === 0 || l.dy === 0)) specialLegs++;
  }
  ok(specialLegs === 0, 'special: none never gives a horizontal or vertical leg');
}

// The fixed fallback puzzles obey the same rules.
P.LEVELS.forEach((L) => {
  const pz = { level: L.id, nodes: P.FALLBACK[L.id].map((p) => ({ x: p[0], y: p[1] })) };
  eq(P.validate(pz), '', `fallback puzzle for level ${L.id}`);
});

// The self-check quiz: every question has one right answer, and its own answer grades as right.
{
  const { Quiz: Q } = require(path.join('..', 'apps', 'slope-laser', 'src', 'quiz.js'));
  const rng = rngFrom(2212), orders = new Set();
  let bad = 0;
  for (let i = 0; i < 1000; i++) {
    const qs = Q.build(rng);
    orders.add(qs.map((q) => q.type).join());
    if (qs.map((q) => q.type).sort().join() !== Q.PLAN.slice().sort().join()) bad++;
    qs.forEach((q) => {
      if (Q.grade(q, null) || Q.grade(q, '')) bad++;
      if (q.input === 'choice') {
        if (q.choices.length !== 4 || q.choices.filter((c, k) => Q.grade(q, k)).length !== 1) bad++;
        if (new Set(q.choices.map((c) => JSON.stringify([c.setup, c.rise, c.run]))).size !== 4) bad++;
        return;
      }
      const right = P.fmtSlope(q.answer);
      if (!Q.grade(q, right) || Q.formNote(q, right)) bad++;
      if (Q.grade(q, '77')) bad++;
      if (q.type === 'zero' && right !== '0') bad++;
      if ((q.type === 'undefined') !== (right === 'undefined')) bad++;
    });
  }
  eq(Q.formNote({ input: 'slope' }, '1.5') + Q.formNote({ input: 'slope' }, '-3/4') + Q.formNote({ input: 'slope' }, '-2'), '', 'quiz: integers, simplified fractions and exact decimals are taken');
  ok(Q.formNote({ input: 'slope' }, '5/0') !== '' && Q.formNote({ input: 'slope' }, '1 1/2') !== '', 'quiz: 5/0 and 1 1/2 are asked to be finished');
  ok(!Q.grade({ input: 'slope', answer: { n: 1, d: 3 } }, '0.33'), 'quiz: a rounded decimal is not right');
  {
    const qs = Q.build(rng), t = Q.tally(qs, qs.map((q) => (q.input === 'choice' ? q.choices.findIndex((c) => c.right) : P.fmtSlope(q.answer))));
    eq([t.right, Object.values(t.skills).reduce((n, r) => n + r[1], 0)], [10, 10], 'quiz: a perfect quiz tallies 10, every question in one skill');
  }
  eq(bad, 0, 'quiz: 1000 quizzes, every question sound');
  ok(orders.size > 900, 'quiz: the order is random');
  ok(Q.formNote({ input: 'slope' }, '6/4') !== '', 'quiz: 6/4 is asked to be simplified');
}

// The beam's direction when the true leg is vertical and a number was typed.
// Level 1 (pointing): the beam goes the way it is pointed, and hits when the target is on that ray.
{
  const pz = { min: 0, max: 10, nodes: [{ x: 2, y: 2 }, { x: 8, y: 6 }], legs: [{ dx: 6, dy: 4 }] };
  ok(P.level(-1).aim && P.level(-1).mirrors === 0, 'pointing (id -1) has no mirrors');
  ok(P.LEVELS[0].id === 0 && P.LEVELS[0].measure, 'Measure is first in the menu, where a new player starts');
  eq(P.LEVELS.map((L) => L.label), ['Measure', 'Level 1', 'Level 2', 'Level 3', 'Level 4'], 'the numbered levels count from 1');
  eq(P.LEVELS.map((L) => L.id), [0, -1, 1, 2, 3], 'ids are unchanged, so saved scores stay with their level');
  eq(P.aimPlan(pz, 6, 4, 0.7)[0].outcome, 'hit', 'aim: pointed at the target hits');
  eq(P.aimPlan(pz, 3, 2, 0.7)[0].outcome, 'hit', 'aim: pointed at a nearer point on the same line hits');
  eq(P.aimPlan(pz, -3, -2, 0.7)[0].outcome, 'miss', 'aim: the right slope pointed away from the target misses');
  eq(P.aimPlan(pz, 6, 5, 0.7)[0].outcome, 'miss', 'aim: a different slope misses');
  eq(P.aimPlan(pz, 0, 0, 0.7).length, 0, 'aim: pointed nowhere is no shot');
}
eq(P.aimVector({ dx: 0, dy: 5 }, P.parseSlope('2')), { x: 1, y: 2 }, 'vertical leg up, slope 2: fires up and right');
eq(P.aimVector({ dx: 0, dy: -5 }, P.parseSlope('2')), { x: -1, y: -2 }, 'vertical leg down, slope 2: fires down and left');
eq(P.aimVector({ dx: -4, dy: 2 }, P.parseSlope('1/2')), { x: -2, y: -1 }, 'leg to the left, slope 1/2: fires left');
eq(P.aimVector({ dx: 4, dy: 0 }, P.parseSlope('undefined')), { x: 0, y: 1 }, 'horizontal leg, undefined: fires straight up');

/* ── 5. Version B: walls, sight lines, placed mirrors ────────────────────── */


// A wall and the lines that do and do not get past it.
{
  const w = P.wall('v', 5.5, 0, 5);      // between x = 5 and x = 6, y from 0 to 5
  eq([w.x0, w.x1, w.y0, w.y1].map((v) => Math.round(v * 100) / 100), [5.34, 5.66, -0.3, 5.3], 'a wall is a thin bar that reaches a little past its end rows');
  const pz = { walls: [w] };
  const clear = (pts) => P.sight(pz, pts.map((p) => ({ x: p[0], y: p[1] }))).map((x) => x.clear);
  eq(clear([[1, 2], [9, 3]]), [false], 'a wall across the straight shot blocks it');
  eq(clear([[1, 2], [4, 8], [9, 3]]), [true, true], 'over the top of the wall is clear');
  eq(clear([[1, 2], [7, 1], [9, 3]]), [false, true], 'a mirror behind the wall: the first leg is cut, the second is not');
  eq(clear([[5, 5], [6, 5]]), [false], 'along the last row the wall names: blocked');
  eq(clear([[5, 6], [6, 6]]), [true], 'one row past the wall: clear');
  eq(clear([[0, 0], [5, 0], [5, 9]]), [true, true], 'up to the wall and along it without crossing');
  const hit = P.sight(pz, [{ x: 1, y: 2 }, { x: 9, y: 3 }])[0];
  ok(hit.by === 'wall' && Math.abs(hit.hit.x - 5.34) < 1e-6, 'the cut is marked on the near face of the wall');
  const through = P.sight({ walls: [] }, [{ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 2, y: 2 }, { x: 9, y: 0 }]);
  ok(!through[0].clear && through[0].by === 'node' && through[0].node === 2, 'a leg that passes through another point of the path is blocked by it');
}

// These search tests are worked on a 0-to-10 grid of their own (the stages are -8 to 8).
const GRID10 = Object.assign({}, P.stage(2), { min: 0, max: 10 });

// Fewest mirrors, worked out by search.
{
  const L = GRID10, w = [P.wall('v', 5.5, 0, 5)];
  eq(P.reach(L, [], { x: 1, y: 2 }, { x: 9, y: 3 }, 3, false).legs, 1, 'no wall: one leg');
  eq(P.reach(L, w, { x: 1, y: 2 }, { x: 9, y: 3 }, 1, false).legs, Infinity, 'one wall: no straight shot');
  eq(P.reach(L, w, { x: 1, y: 2 }, { x: 9, y: 3 }, 3, false).legs, 2, 'one wall: one mirror does it');
  const full = [P.wall('v', 5.5, 0, 10)];
  eq(P.reach(L, full, { x: 1, y: 2 }, { x: 9, y: 3 }, 4, false).legs, Infinity, 'a wall right across the grid cannot be passed');
}

// A beam that meets a wall stops there.
{
  const pz = P.fallbackB(P.stage(2));    // laser (-4, -3), target (4, -2), wall between x = 0 and 1 from y = -8 to 0
  P.setMirrors(pz, [{ x: -1, y: 3 }]);
  ok(pz.ready && pz.nodes.length === 3 && pz.legs.length === 2 && pz.nodes[1].name === 'Mirror A', 'setMirrors rebuilds the path');
  let steps = P.shotPlan(pz, [{ slope: '2' }, { slope: '-1' }], 0.7);
  eq(steps.map((x) => x.outcome), ['hit', 'hit'], 'the right slopes get round the wall');
  steps = P.shotPlan(pz, [{ slope: '2' }, { slope: '-3' }], 0.7);
  eq(steps.map((x) => x.outcome), ['hit', 'wall'], 'a wrong slope that meets the wall');
  ok(Math.abs(steps[1].end.x - 0.34) < 1e-6 && Math.abs(steps[1].end.y + 1.02) < 1e-6, 'the beam ends on the face of the wall');
  steps = P.shotPlan(pz, [{ slope: '2' }, { slope: '1' }], 0.7);
  eq(steps.map((x) => x.outcome), ['hit', 'miss'], 'a wrong slope that misses the wall leaves the board as before');
  P.setMirrors(pz, [{ x: 2, y: -4 }]);
  steps = P.shotPlan(pz, [{ slope: '-1/6' }, { slope: '1' }], 0.7);
  ok(steps.length === 1 && steps[0].outcome === 'wall' && steps[0].aimed, 'the right slope along a cut leg still stops at the wall');
}

// layouts(): every answer, counted by its flat and straight-up legs, against brute force.
{
  const brute = (L, walls, a, b, m) => {
    const pts = []; for (let x = L.min; x <= L.max; x++) for (let y = L.min; y <= L.max; y++) if (!(x === a.x && y === a.y) && !(x === b.x && y === b.y)) pts.push({ x, y });
    const clear = (f, p) => P.sight({ walls }, [a, f, p, b].filter((q, i, all) => all.indexOf(q) === i)).length && P.sight({ walls }, [f, p])[0].clear &&
      ![a, b].some((c) => c !== f && c !== p && (p.x - f.x) * (c.y - f.y) === (p.y - f.y) * (c.x - f.x) && (c.x - f.x) * (c.x - p.x) + (c.y - f.y) * (c.y - p.y) < 0);
    const flat = (f, p) => (f.x === p.x || f.y === p.y ? 1 : 0), ways = Array(m + 2).fill(0);
    const go = (f, left, k) => {
      if (left === 0) { if (clear(f, b)) ways[k + flat(f, b)]++; return; }
      for (const p of pts) if (p !== f && clear(f, p)) go(p, left - 1, k + flat(f, p));
    };
    go(a, m, 0);
    return ways;
  };
  const L2 = GRID10, w2 = [P.wall('v', 5.5, 0, 5)], a2 = { x: 1, y: 2 }, b2 = { x: 9, y: 3 };
  ok(P.layouts(L2, P.sightMap(L2, []), a2, b2, 1).fewer, 'layouts: with no wall, one mirror is one too many');
  eq(P.layouts(L2, P.sightMap(L2, w2), a2, b2, 1).ways, brute(L2, w2, a2, b2, 1), 'layouts: one mirror round one wall, counted two ways');
  const win = [P.wall('v', 4.5, 0, 3), P.wall('v', 4.5, 5, 10)], a3 = { x: 1, y: 9 }, b3 = { x: 8, y: 0 };
  eq(P.layouts(L2, P.sightMap(L2, win), a3, b3, 1).ways, brute(L2, win, a3, b3, 1), 'layouts: one mirror and a wall with a window');
  const two = [P.wall('v', 2.5, 0, 7), P.wall('v', 6.5, 3, 10)], a4 = { x: 0, y: 1 }, b4 = { x: 9, y: 9 };
  const got = P.layouts(L2, P.sightMap(L2, two), a4, b4, 2);
  eq(got.ways, brute(L2, two, a4, b4, 2), 'layouts: two mirrors through two walls, counted two ways');
  const one = got.path(got.most);
  ok(one.length === 2 && P.sight({ walls: two }, [a4, one[0], one[1], b4]).every((x) => x.clear), 'layouts: the path it hands back is a real answer');
  eq([a4, one[0], one[1], b4].reduce((k, p, i, all) => k + (i && (p.x === all[i - 1].x || p.y === all[i - 1].y) ? 1 : 0), 0), got.most, 'layouts: and has the number of flat or vertical legs it was asked for');
}

// Generation: every puzzle validated from scratch, its kept answer fired, and a few
// rules checked by brute force.
P.STAGES.forEach((L) => {
  const ROUNDS = L.mirrors < 2 ? 1500 : 200;
  const rng = rngFrom(900 + L.id);
  let bad = 0, fallback = 0, walls = 0, special = 0, allSlanted = 0, windows = 0;
  const F = P.fallbackB(L);
  for (let r = 0; r < ROUNDS; r++) {
    const pz = P.generateB(L.id, rng);
    const why = P.validateB(pz);
    if (why) { bad++; if (bad <= 3) console.error(`  ✗ stage ${L.id}: ${why}`); continue; }
    if (L.mirrors && JSON.stringify([pz.laser, pz.target, pz.walls]) === JSON.stringify([F.laser, F.target, F.walls])) fallback++;
    walls += pz.walls.length;
    // Before any mirror is placed, the straight shot is cut (or is the whole puzzle).
    const first = P.sight(pz, pz.nodes);
    if (first.length !== 1 || first[0].clear !== (L.mirrors === 0)) { bad++; continue; }
    // The kept answer, with the true slopes, hits.
    P.setMirrors(pz, pz.solution);
    const entries = pz.legs.map((l) => ({ slope: l.dx === 0 ? 'undefined' : l.dy + '/' + l.dx }));
    const steps = P.shotPlan(pz, entries, 0.7);
    if (steps.length !== pz.legs.length || steps.some((x) => x.outcome !== 'hit')) { bad++; if (bad <= 3) console.error(`  ✗ stage ${L.id}: the kept answer did not hit`); }
    if (pz.legs.some((l) => l.dx === 0 || l.dy === 0)) special++;
    if (L.mirrors) {
      // How lazy can an answer be? Counted here by layouts(); checked against brute force below.
      const r = P.layouts(L, P.sightMap(L, pz.walls), pz.laser, pz.target, L.mirrors);
      if (r.most === 0) allSlanted++;
      if (r.most > P.MAX_EASY_LEGS) { bad++; if (bad <= 3) console.error(`  ✗ stage ${L.id}: an answer with ${r.most} flat or vertical legs`); }
      if (pz.walls.some((w, i) => pz.walls.some((v, j) => j !== i && v.dir === w.dir && v.at === w.at))) windows++;
    }
    // Stage 2 by brute force: no single mirror gives two legs with no slope work.
    if (L.mirrors === 1) {
      for (const c of [{ x: pz.laser.x, y: pz.target.y }, { x: pz.target.x, y: pz.laser.y }]) {
        if (P.sight(pz, [pz.laser, c, pz.target]).every((x) => x.clear)) { bad++; if (bad <= 3) console.error(`  ✗ stage 2: a square corner works`); }
      }
    }
  }
  ok(bad === 0, `stage ${L.id}: ${bad} bad puzzles in ${ROUNDS}`);
  ok(fallback <= ROUNDS * 0.01, `stage ${L.id}: fell back to the fixed puzzle ${fallback} times`);
  if (L.mirrors === 0) ok(special > ROUNDS * 0.22 && special < ROUNDS * 0.42, `stage 1: flat or vertical shots in ${special} of ${ROUNDS} (want about 32%)`);
  if (L.mirrors) {
    // Asked for on 2026-12-19: the walls make slanted legs what works, most of the time.
    // No answer to any puzzle has more than one flat or straight-up leg (checked above);
    // in most puzzles no answer has even one.
    const share = allSlanted / ROUNDS, want = { 1: [0.55, 0.85], 2: [0.5, 0.85], 3: [0.38, 0.72] }[L.mirrors];
    ok(share >= want[0] && share <= want[1], `stage ${L.id}: every answer is all slanted legs in ${(100 * share).toFixed(0)}% of puzzles (want ${want[0] * 100} to ${want[1] * 100}%)`);
    ok(special === 0, `stage ${L.id}: the kept answer has a flat or vertical leg in ${special} puzzles`);
    ok(windows > ROUNDS * 0.2, `stage ${L.id}: only ${windows} of ${ROUNDS} puzzles have a wall with a window`);
    console.log(`  stage ${L.id}: every answer all slanted in ${(100 * share).toFixed(0)}% of puzzles; a window in ${(100 * windows / ROUNDS).toFixed(0)}%`);
  }
  console.log(`  stage ${L.id}: ${ROUNDS} puzzles, ${(walls / ROUNDS).toFixed(2)} walls on average, fallback ${fallback}`);
  eq(P.validateB(F), '', `stand-by puzzle for stage ${L.id}`);
});
{
  const rng = rngFrom(11);
  let special = 0;
  for (let r = 0; r < 300; r++) { const pz = P.generateB(1, rng, { special: 'none' }); if (pz.legs[0].dx === 0 || pz.legs[0].dy === 0) special++; }
  ok(special === 0, 'Version B: the first straight shot is never flat or vertical');
}

/* ── 6. contrast ─────────────────────────────────────────────────────────── */

function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
const css = require('fs').readFileSync(path.join(__dirname, '..', 'apps', 'slope-laser', 'styles.css'), 'utf8');
const tok = {};
css.replace(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g, (m, k, v) => { if (!(k in tok)) tok[k] = v; return m; });
const surfaces = ['--bg', '--panel', '--panel-2', '--well'];
const pairs = [];
['--ink', '--ink-soft', '--ink-faint', '--brand', '--good', '--gold', '--miss'].forEach((fg) => {
  surfaces.forEach((bg) => pairs.push([fg, bg, 4.5]));
});
surfaces.forEach((bg) => pairs.push(['--line-strong', bg, 3]));
pairs.push(['--on-brand', '--brand', 4.5], ['--on-brand', '--good', 4.5]);
// Literal colours used outside the tokens: hover and state surfaces, canvas text, leg colours.
const literal = [
  ['#ff6ec7', '#050610', 4.5, 'the rise colour on a grid tag'], ['#b6f23a', '#050610', 4.5, 'the run colour on a grid tag'],
  ['#ff6ec7', '#101331', 3, 'the rise line on the grid'], ['#b6f23a', '#101331', 3, 'the run line on the grid'],
  ['#ff6ec7', '#0c0b1d', 4.5, 'the rise colour in the formula'], ['#b6f23a', '#0c0b1d', 4.5, 'the run colour in the formula'],
  ['#ff6ec7', '#141328', 4.5, 'the Rise step button'], ['#b6f23a', '#141328', 4.5, 'the Run step button'],
  ['#04202b', '#ff6ec7', 4.5, 'the Rise step number, lit'], ['#04202b', '#b6f23a', 4.5, 'the Run step number, lit'],
  ['#ffffff', '#1d1c3a', 4.5, 'button hover'], ['#a2aacb', '#1d1c3a', 4.5, 'faint text on hover'],
  ['#ffffff', '#231d05', 4.5, 'a marked box'], ['#ffcc00', '#231d05', 3, 'a marked box border'],
  ['#eef2ff', '#071a13', 4.5, 'a locked box'], ['#2f7d5b', '#0c0b1d', 3, 'a locked box border'],
  ['#ffffff', '#10283a', 4.5, 'the Next key'],
  ['#9aa3c7', '#101331', 4.5, 'axis numbers, grid centre'], ['#9aa3c7', '#060714', 4.5, 'axis numbers, grid edge'],
  ['#c77dff', '#0c0b1d', 4.5, 'leg 3 violet on a panel'], ['#c77dff', '#141328', 4.5, 'leg 3 violet on a raised panel'],
  ['#ff9500', '#0c0b1d', 4.5, 'leg 4 orange on a panel'], ['#ff9500', '#141328', 4.5, 'leg 4 orange on a raised panel'],
  ['#04202b', '#c77dff', 4.5, 'undefined pressed, violet'], ['#04202b', '#ff9500', 4.5, 'undefined pressed, orange'],
  ['#04202b', '#ffcc00', 4.5, 'undefined pressed, gold'],
  ['#7077a6', '#060714', 3, 'box border in the well'],
  ['#04202b', '#ffffff', 4.5, 'Version B: the mirror being placed'], ['#a2aacb', '#050610', 4.5, 'Version B: a locked stage'],
  ['#04202b', '#00d4ff', 4.5, 'Large text button, on'], ['#c3cae6', '#101331', 4.5, 'large text: numbers on the grid'],
  ['#c3cae6', '#090a1c', 4.5, 'large text: a number against the dark edge that keeps it clear of a wall']
];
pairs.forEach(([fg, bg, min]) => {
  ok(tok[fg] && tok[bg], `token ${fg} or ${bg} missing from styles.css`);
  if (tok[fg] && tok[bg]) {
    const r = ratio(tok[fg], tok[bg]);
    ok(r >= min, `contrast ${fg} ${tok[fg]} on ${bg} ${tok[bg]} is ${r.toFixed(2)}:1, needs ${min}:1`);
  }
});
literal.forEach(([fg, bg, min, what]) => {
  const r = ratio(fg, bg);
  ok(r >= min, `contrast for ${what}: ${fg} on ${bg} is ${r.toFixed(2)}:1, needs ${min}:1`);
});

console.log(`\n${failed ? '✗' : '✓'} Slope Laser: ${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
