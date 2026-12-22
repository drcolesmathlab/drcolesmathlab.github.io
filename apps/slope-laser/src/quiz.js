/*
 * quiz.js — the self-check quiz's questions, grading and worked solutions.
 *
 * No DOM in here, so tools/test-slope-laser.js can run all of it in Node. The page is
 * quiz.html and quiz-app.js. Answers are read by puzzle.js, so the quiz accepts exactly
 * what the game accepts (simplest form, exact decimals, "undefined").
 *
 * Every quiz is ten new questions, one per entry in PLAN, in a random order.
 * A question: { type, input: 'slope' | 'choice', from, to, points, leg, graph, answer, choices }
 */
(function (SL) {
  'use strict';
  var P = SL.Puzzle;

  var PLAN = ['graph', 'graph', 'path', 'points', 'points', 'points', 'zero', 'undefined', 'setup', 'riserun'];

  function shuffle(a, rng) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1)), t = a[i];
      a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pt(n, name) { return { x: n.x, y: n.y, name: name }; }
  function value(top, bottom) {
    if (bottom === 0) return top === 0 ? 'none' : 'undefined';
    return P.fmtSlope(P.reduce(top, bottom));
  }

  /* The four ways to fill in the formula: right, upside down, x's in the other order,
     and each point's own two numbers paired up. Each is [top a, top b, bottom a, bottom b]. */
  function setups(a, b) {
    return [[b.y, a.y, b.x, a.x], [b.x, a.x, b.y, a.y], [b.y, a.y, a.x, b.x], [b.y, b.x, a.y, a.x]];
  }
  function distinct(list) { return list.every(function (v, i) { return list.indexOf(v) === i; }); }

  function make(type, rng) {
    var special = type === 'zero' || type === 'undefined' ? type : 'none';
    for (;;) {
      var nodes = P.generate(type === 'path' ? 2 : -1, rng, { special: special }).nodes;
      var q = { type: type, input: 'slope', graph: true, leg: 0 };
      if (type === 'path') {
        q.leg = Math.floor(rng() * 3);
        q.points = nodes.map(function (n, i) { return pt(n, ['Laser', 'A', 'B', 'Target'][i]); });
      } else {
        q.points = [pt(nodes[0], 'P'), pt(nodes[1], 'Q')];
        q.graph = type === 'graph' || type === 'riserun' || (special !== 'none' && rng() < 0.5);
      }
      q.from = q.points[q.leg]; q.to = q.points[q.leg + 1];
      q.rise = q.to.y - q.from.y; q.run = q.to.x - q.from.x;
      q.answer = P.legSlope({ dx: q.run, dy: q.rise });

      if (type === 'setup') {
        var s = setups(q.from, q.to);
        // No wrong setup may happen to come out to the right slope, or to match another.
        if (!distinct(s.map(function (v) { return value(v[0] - v[1], v[2] - v[3]); }))) continue;
        q.input = 'choice';
        q.choices = shuffle(s.map(function (v, i) { return { setup: v, right: i === 0 }; }), rng);
      }
      if (type === 'riserun') {
        if (Math.abs(q.rise) === Math.abs(q.run)) continue;
        q.input = 'choice';
        q.choices = shuffle([[q.rise, q.run], [q.run, q.rise], [-q.rise, q.run], [q.rise, -q.run]]
          .map(function (v, i) { return { rise: v[0], run: v[1], right: i === 0 }; }), rng);
      }
      return q;
    }
  }

  function key(q) { return [q.from.x, q.from.y, q.to.x, q.to.y].join(); }

  function build(rng) {
    rng = rng || Math.random;
    var used = {};
    return shuffle(PLAN, rng).map(function (type) {
      var q;
      do { q = make(type, rng); } while (used[key(q)]);
      used[key(q)] = true;
      return q;
    });
  }

  /* `given` is the typed text, or the index of the choice (null when none is picked). */
  function blank(given) { return given === null || given === undefined || String(given).trim() === ''; }
  function grade(q, given) {
    if (blank(given)) return false;
    if (q.input === 'choice') return !!q.choices[given].right;
    return P.sameSlope(P.parseSlope(given), q.answer);
  }

  /* What to fix about how a slope is written, or ''. Says nothing about right or wrong. */
  function formNote(q, given) {
    if (q.input === 'choice' || blank(given)) return '';
    var f = P.slopeForm(given), s = P.parseSlope(given);
    // An answer is an integer, a simplified fraction, an exact decimal, or the word (Dr. Cole, 2026-12-22).
    if (s && s.overZero) return 'A fraction with 0 on the bottom is not a finished answer. Say what that slope is.';
    if (f.ok) return '';
    if (f.code === 'none') return 'That is not a slope yet. Type a whole number, a simplified fraction, an exact decimal, or undefined.';
    if (f.code === 'mixed') return 'Write it as one fraction, not a mixed number.';
    if (f.code === 'two-negatives') return 'There is a minus sign on the top and on the bottom. Simplify the signs.';
    if (f.code === 'zero' || f.code === 'whole') return 'Your fraction can be written as a whole number.';
    return 'Your fraction is not in simplest form yet.';
  }

  /* The rows of the pre-quiz and post-quiz table, and the question types in each. */
  var SKILLS = [
    { id: 'riserun', label: 'Rise and run', types: ['riserun'] },
    { id: 'graph', label: 'Slope from a graph', types: ['graph', 'path'] },
    { id: 'setup', label: 'Setting up the formula', types: ['setup'] },
    { id: 'points', label: 'Slope from two points', types: ['points'] },
    { id: 'zero', label: 'Horizontal line', types: ['zero'] },
    { id: 'undefined', label: 'Vertical line', types: ['undefined'] }
  ];
  function tally(questions, given) {
    var out = { right: 0, total: questions.length, skills: {} };
    SKILLS.forEach(function (k) {
      var row = out.skills[k.id] = [0, 0];
      questions.forEach(function (q, i) {
        if (k.types.indexOf(q.type) < 0) return;
        row[1]++;
        if (grade(q, given[i])) { row[0]++; out.right++; }
      });
    });
    return out;
  }

  SL.Quiz = { SKILLS: SKILLS, tally: tally, PLAN: PLAN, build: build, make: make, grade: grade, blank: blank, formNote: formNote };
})(typeof module === 'object' && module.exports
  ? (module.exports = globalThis.SlopeLaser = globalThis.SlopeLaser || {})
  : (window.SlopeLaser = window.SlopeLaser || {}));
