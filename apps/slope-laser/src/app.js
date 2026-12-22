/*
 * app.js — Slope Laser's screen: the leg tabs, the formula boxes, Fire, the result.
 *
 * The round goes: fill in the slope formula for every leg, then fire. The beam follows
 * the slopes as typed. If a leg misses, that leg opens with what went wrong and every
 * entry is kept, so the student fixes one thing and fires again. Nothing is ever lost
 * by being wrong; a miss only costs a star.
 *
 * The same file runs both versions of the game. Version A (the default) is the
 * original: the mirrors are already on the grid. Version B (index.html?mode=b, or
 * <html data-mode="b">) is a run of stages: a straight shot first, then walls, with
 * the student deciding where each mirror goes. Everything about formulas, slopes,
 * firing and feedback is shared; what Version B adds is marked "Version B" below.
 */
(function (SL) {
  'use strict';

  var P = SL.Puzzle, Store = SL.Store, Sound = SL.Sound;
  function $(id) { return document.getElementById(id); }

  var MODE = document.documentElement.getAttribute('data-mode') ||
    (/[?&]mode=b(&|$)/.test(window.location.search) ? 'b' : 'a');
  var B = MODE === 'b';
  document.documentElement.setAttribute('data-mode', MODE);

  var LEVELS = B ? P.STAGES : P.LEVELS;
  var LEVEL_IDS = LEVELS.map(function (l) { return l.id; });
  function levelInfo(id) { return B ? P.stage(id) : P.level(id); }
  var FIELDS = ['y2', 'y1', 'x2', 'x1', 'slope'];
  // slope is the slope box (the top of the fraction once / is typed); slopeD is the
  // box that opens under it. Both feed the one entry, "n" or "n/d".
  var inputs = { y2: $('inY2'), y1: $('inY1'), x2: $('inX2'), x1: $('inX1'), slope: $('inSlope'), slopeD: $('inSlopeD'),
    rise: $('inRise'), run: $('inRun') };            // the measuring level's two boxes
  var M_FIELDS = ['rise', 'run'];

  var board = SL.Board.create($('board'));
  var progress = Store.loadProgress(LEVEL_IDS, B ? 'b' : '');
  function saveProgress() { Store.saveProgress(progress, B ? 'b' : ''); }
  var settings = Store.loadSettings();
  var coarseQuery = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;

  var st = {
    level: progress.level, puzzle: null,
    entries: [],          // per leg: what is typed in each box
    legs: [],             // per leg: { state, misses, marks, msg, work }
    active: 0, shots: 0,
    phase: 'aim',         // 'aim' | 'firing' | 'won'
    lastField: 'y2', wonAt: 0, bannerTimer: 0, starTimers: [],
    // Version B
    placing: -1,          // which mirror (0 = A) is being put down or moved, or -1
    cursor: null,         // the grid point it would go on, while one is being tried
    sight: [],            // per leg: can the beam get along it? (puzzle.js sight)
    goNext: 0,            // the stage a hit has just opened, for the Next button
    msgOpen: true         // on a phone the leg's message lies over the number pad until it is put away
  };

  /* The measuring level (Measure, first in both versions): each leg's rise and run are measured on the
     grid with a drag, and the slope is rise over run as measured. No coordinates, no
     formula boxes. Everything else about a round is the same. */
  function M() { return !!(st.puzzle && st.puzzle.measure); }
  /* Level 1, pointing (asked for on 2026-12-21; it was Level 0 until the levels were renumbered): the laser is pointed by two drags on the grid, the
     rise and then the run, and the formula fills itself in. Nothing is typed. */
  function A() { return !!(st.puzzle && st.puzzle.aim); }

  /* Motion is on until the student turns on Reduced motion in Settings. It does not follow the
     device's reduce-motion setting (Dr. Cole, 2026-12-21): school-managed computers often have
     that on, which left the beam still on every student's screen. */
  function reduced() { return settings.motion === true; }
  function keypadOn() { return settings.keypad === null ? !!(coarseQuery && coarseQuery.matches) : settings.keypad; }
  function level() { return progress.levels[st.level]; }

  /* ── words ───────────────────────────────────────────────────────────── */

  function sayNum(n) { return n < 0 ? 'negative ' + (-n) : String(n); }
  function coordText(n) { return '(' + P.fmtNum(n.x) + ', ' + P.fmtNum(n.y) + ')'; }
  function ends(i) {
    var leg = st.puzzle.legs[i];
    return { leg: leg, from: st.puzzle.nodes[leg.from], to: st.puzzle.nodes[leg.to] };
  }
  /* (a) − (b): each substituted value in its own parentheses, exactly as in the boxes. */
  function sub(a, b) { return '(' + P.fmtNum(a) + ') \u2212 (' + P.fmtNum(b) + ')'; }
  function saySub(a, b) { return sayNum(a) + ' minus ' + sayNum(b); }

  function list(words) {
    if (words.length < 2) return words.join('');
    return words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
  }

  /* ── stacked fractions ───────────────────────────────────────────────── */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* A fraction the way it is written by hand: top over bottom with a bar, never a
     slash (Dr. Cole, 2026-12-19). A screen reader gets it as one phrase. */
  function fracEl(top, bottom, say, negative) {
    var f = el('span', 'sfrac');
    f.setAttribute('role', 'img');
    f.setAttribute('aria-label', say);
    if (negative) f.appendChild(el('span', 'sfrac-sign', '\u2212'));
    var stack = el('span', 'sfrac-stack');
    stack.appendChild(el('span', 'sfrac-n', top));
    stack.appendChild(el('span', 'sfrac-d', bottom));
    f.appendChild(stack);
    return f;
  }

  /* A slope value in simplest form: a whole number or "undefined" as text, a fraction stacked. */
  function slopeNode(sl) {
    if (sl.undef) return document.createTextNode('undefined');
    if (sl.d === 1) return document.createTextNode(P.fmtNum(sl.n));
    return fracEl(String(Math.abs(sl.n)), String(sl.d), P.saySlope(sl), sl.n < 0);
  }

  function slopeParts(str) {
    var cut = str.indexOf('/');
    return cut < 0 ? { frac: false, num: str, den: '' } : { frac: true, num: str.slice(0, cut), den: str.slice(cut + 1) };
  }
  function sayTyped(x) { return (x.charAt(0) === '-' ? 'negative ' : '') + x.replace(/^[+-]/, ''); }

  /* The slope exactly as the student typed it: 6 over 3 stays 6 over 3, so the game
     never does the simplifying for them. Returns { node, say }, or null if it is not a slope. */
  function typedSlope(str) {
    var sl = P.parseSlope(str);
    if (!sl) return null;
    var p = slopeParts(str);
    if (p.frac) {
      return {
        node: fracEl(p.num.replace(/-/g, '\u2212'), p.den.replace(/-/g, '\u2212'), sayTyped(p.num) + ' over ' + sayTyped(p.den)),
        say: sayTyped(p.num) + ' over ' + sayTyped(p.den)
      };
    }
    if (sl.undef) return { node: document.createTextNode('undefined'), say: 'undefined' };
    return { node: document.createTextNode(p.num.replace(/-/g, '\u2212')), say: sayTyped(p.num) };
  }

  /*
   * The worked line for a leg, every fraction stacked:
   *      (7) − (1)     6
   *  m = ───────── = ─ = 2
   *      (5) − (2)     3
   * Uses the student's own order of the two points when their formula was right, so it
   * matches their boxes. Returns { node, say, plain }: plain is one line of text, for the tests.
   */
  function worked(i, diag) {
    var e = ends(i);
    if (M()) return workedMeasure(e);
    var v = diag && diag.formula.ok ? diag.values : { y2: e.to.y, y1: e.from.y, x2: e.to.x, x1: e.from.x };
    var rise = v.y2 - v.y1, run = v.x2 - v.x1, simple = P.legSlope(e.leg);
    var top = sub(v.y2, v.y1), bottom = sub(v.x2, v.x1);
    var line = el('span', 'wline');
    line.appendChild(el('i', 'wline-m', 'm'));
    line.appendChild(el('span', 'wline-eq', '='));
    line.appendChild(fracEl(top, bottom, saySub(v.y2, v.y1) + ', over ' + saySub(v.x2, v.x1)));
    line.appendChild(el('span', 'wline-eq', '='));
    line.appendChild(fracEl(P.fmtNum(rise), P.fmtNum(run), sayNum(rise) + ' over ' + sayNum(run)));
    var say = 'm equals ' + saySub(v.y2, v.y1) + ', over ' + saySub(v.x2, v.x1) + ', which is ' + sayNum(rise) + ' over ' + sayNum(run);
    var plain = 'm = [' + top + '] / [' + bottom + '] = ' + P.fmtNum(rise) + '/' + P.fmtNum(run);
    if (run === 0) {
      line.appendChild(el('span', 'wline-note', 'and dividing by 0 is undefined'));
      say += ', and dividing by 0 is undefined';
      plain += ', and dividing by 0 is undefined';
    } else if (simple.d === 1 || simple.n !== rise || simple.d !== run) {
      line.appendChild(el('span', 'wline-eq', '='));
      line.appendChild(slopeNode(simple));
      say += ', which is ' + P.saySlope(simple);
      plain += ' = ' + P.fmtSlope(simple);
    }
    return { node: line, say: say, plain: plain };
  }
  /* The measuring level's worked line: m = rise over run = 6 over 3 = 2. */
  function workedMeasure(e) {
    var rise = e.leg.dy, run = e.leg.dx, simple = P.legSlope(e.leg);
    var line = el('span', 'wline');
    line.appendChild(el('i', 'wline-m', 'm'));
    line.appendChild(el('span', 'wline-eq', '='));
    line.appendChild(fracEl('rise', 'run', 'rise over run'));
    line.appendChild(el('span', 'wline-eq', '='));
    line.appendChild(fracEl(P.fmtNum(rise), P.fmtNum(run), sayNum(rise) + ' over ' + sayNum(run)));
    var say = 'm equals rise over run, which is ' + sayNum(rise) + ' over ' + sayNum(run);
    var plain = 'm = rise/run = ' + P.fmtNum(rise) + '/' + P.fmtNum(run);
    if (run === 0) {
      line.appendChild(el('span', 'wline-note', 'and dividing by 0 is undefined'));
      say += ', and dividing by 0 is undefined'; plain += ', and dividing by 0 is undefined';
    } else if (simple.d === 1 || simple.n !== rise || simple.d !== run) {
      line.appendChild(el('span', 'wline-eq', '='));
      line.appendChild(slopeNode(simple));
      say += ', which is ' + P.saySlope(simple); plain += ' = ' + P.fmtSlope(simple);
    }
    return { node: line, say: say, plain: plain };
  }
  function showWorked(host, w) {
    host.textContent = '';
    host.appendChild(w.node);
    host.setAttribute('data-plain', w.plain);
  }

  /* Where the beam went, compared with where it needed to go. */
  function aimNote(i, entered) {
    var e = ends(i), correct = P.legSlope(e.leg);
    if (correct.undef) {
      return 'Your beam tilted, but ' + e.to.name + ' is straight ' + (e.leg.dy > 0 ? 'above' : 'below') + ' the ' + lower(e.from.name) + '.';
    }
    if (entered.undef) return 'Your beam went straight up and down, but ' + e.to.name + ' is off to the side.';
    if (correct.n === 0) return 'Your beam tilted, but ' + e.to.name + ' is straight across.';
    if (entered.n === 0) return 'Your beam went flat, but ' + e.to.name + ' is ' + (e.leg.dy > 0 ? 'higher' : 'lower') + '.';
    if ((entered.n > 0) !== (correct.n > 0)) {
      return correct.n > 0
        ? 'Your beam fell from left to right. This leg rises from left to right.'
        : 'Your beam rose from left to right. This leg falls from left to right.';
    }
    var steeper = Math.abs(entered.n) * correct.d > Math.abs(correct.n) * entered.d;
    return steeper ? 'Your beam was too steep.' : 'Your beam was not steep enough.';
  }
  function lower(name) { return name === 'Laser' ? 'laser' : name; }

  var FORMULA_FIX = {
    'swapped-xy': 'Rise goes on top: put the y-values in the top row and the x-values underneath.',
    'mixed-order': 'Keep the two points in the same order. Whichever point comes first on top must come first on the bottom.',
    'wrong-numbers': 'Check the highlighted boxes against the two points.',
    'measure': 'The rise and run in your boxes are not this leg\u2019s. Measure it again, from one end to the other.'
  };

  /* The measuring level: what to look at next. The measurement first, then the slope
     made from it. */
  function measureFix(d, i) {
    var e = ends(i);
    if (!d.formula.ok) {
      if (d.swapped) return 'Rise is the up-and-down distance and run is the left-and-right distance. Yours are the other way round.';
      if (d.measureCode === 'sign') return 'The sizes of your rise and run are right. Check the signs: up and right are positive, down and left are negative.';
      if (d.correct.undef) return 'This leg goes straight up and down, so its run is 0.';
      if (d.correct.n === 0) return 'This leg is flat, so its rise is 0.';
      return 'Measure from ' + (e.from.kind === 'laser' ? 'the Laser' : e.from.name) + ' to ' + (e.to.kind === 'target' ? 'the Target' : e.to.name) +
        ': start exactly on one and let go exactly on the other.';
    }
    switch (d.slopeCode) {
      case 'zero-for-undefined': return 'Your rise and run are right, and the run is 0. You cannot divide by 0, so this slope is undefined, not 0.';
      case 'should-be-undefined': return 'Your rise and run are right, and the run is 0. You cannot divide by 0.';
      case 'undefined-for-zero': return 'Your rise and run are right. It is the rise that is 0, and 0 divided by a number is 0.';
      case 'not-undefined': return 'Your rise and run are right, and the run is not 0, so this slope is a number.';
      case 'sign': return 'Your rise and run are right, and so is the size of the slope. Check its sign.';
      case 'reciprocal': return 'Your rise and run are right, but that slope is run over rise. The rise goes on top.';
      case 'rounded': return 'Your rise and run are right, but that decimal is rounded, and a slope has to be exact. Type it as a fraction in simplest form.';
      default: return 'Your rise and run are right. Write rise over run, ' + sayNum(d.rise) + ' over ' + sayNum(d.run) + ', then reduce it carefully.';
    }
  }

  /* What to look at next. One thing at a time: the formula first, then the arithmetic. */
  function fixNote(diag, i) {
    if (M()) return measureFix(diag, i);
    if (!diag.formula.ok) return FORMULA_FIX[diag.formula.code] || FORMULA_FIX['wrong-numbers'];
    var v = diag.values;
    switch (diag.slopeCode) {
      case 'zero-for-undefined':
        return 'Your formula is right, and its bottom is 0. You cannot divide by 0, so this slope is undefined, not 0.';
      case 'should-be-undefined':
        return 'Your formula is right, and its bottom is 0. You cannot divide by 0.';
      case 'undefined-for-zero':
        return 'Your formula is right. It is the top that is 0, and 0 divided by a number is 0.';
      case 'not-undefined':
        return 'Your formula is right, and its bottom is not 0, so this slope is a number.';
      case 'sign':
        return 'Your formula is right, and so is the size of the slope. Check its sign' +
          (v.y1 < 0 || v.x1 < 0 ? ': subtracting a negative is the same as adding.' : '.');
      case 'reciprocal':
        return 'Your formula is right, but that slope is run over rise. Divide the top by the bottom.';
      case 'rounded':
        return 'Your formula is right, but that decimal is rounded, and a slope has to be exact. Type it as a fraction in simplest form.';
      default:
        return 'Your formula is right. Work out the top and the bottom again: ' +
          sub(v.y2, v.y1) + ' and ' + sub(v.x2, v.x1) + '.';
    }
  }

  /* ── announcing ──────────────────────────────────────────────────────── */

  var announceTimer = 0;
  function announce(text) {
    var el = $('announce');
    el.textContent = '';
    window.clearTimeout(announceTimer);
    announceTimer = window.setTimeout(function () { el.textContent = text; }, 60);
  }

  function describeBoard(extra) {
    var p = st.puzzle;
    var parts = p.nodes.map(function (n) {
      return n.name + ' at ' + sayNum(n.x) + ', ' + sayNum(n.y);
    });
    (p.walls || []).forEach(function (w) {
      parts.push(w.dir === 'v'
        ? 'A wall between x = ' + sayNum(w.at - 0.5) + ' and x = ' + sayNum(w.at + 0.5) + ', from y = ' + sayNum(w.from) + ' to y = ' + sayNum(w.to)
        : 'A wall between y = ' + sayNum(w.at - 0.5) + ' and y = ' + sayNum(w.at + 0.5) + ', from x = ' + sayNum(w.from) + ' to x = ' + sayNum(w.to));
    });
    if (B && !p.ready) parts.push('Mirrors still to place: ' + (p.need - (p.nodes.length - 2)));
    st.sight.forEach(function (w, i) { if (!w.clear) parts.push('Leg ' + (i + 1) + ' is blocked by ' + blockerName(i)); });
    renderPoints();
    $('board').setAttribute('aria-label',
      'Coordinate grid from ' + sayNum(p.min) + ' to ' + sayNum(p.max) + ' on both axes. ' +
      parts.join('. ') + '.' + (extra ? ' ' + extra : ''));
  }

  /* Large text: the grid's name tags drop their coordinates (at 18 point they would
     cover the grid), and the points are listed under the grid instead. */
  function renderPoints() {
    var host = $('pointsList'), show = settings.large && settings.coords && !!st.puzzle && !M();
    host.hidden = !show;
    if (!show) return;
    host.textContent = '';
    st.puzzle.nodes.forEach(function (n) {
      var li = el('li', 'points-item');
      li.appendChild(el('span', 'points-name', n.name));
      li.appendChild(document.createTextNode(' '));
      li.appendChild(el('span', 'points-at', coordText(n)));
      host.appendChild(li);
    });
  }

  /* ── state helpers ───────────────────────────────────────────────────── */

  function diag(i) {
    if (A()) return diagAim(i);
    return M() ? P.diagnoseMeasure(st.puzzle, i, st.entries[i]) : P.diagnose(st.puzzle, i, st.entries[i]);
  }
  /* Level 1's version: the boxes are the game's own, so there is nothing to mark. The
     laser is point 1, and point 2 is where the rise and then the run lead from it. Each
     is set by its own drag, the rise first (Dr. Cole, 2026-12-21): entry.aim holds
     { rise, run, riseSet, runSet }, where a number that is not yet set is the one under
     the finger, and null is no number at all. */
  function aimStep() {
    var a = st.entries[0].aim;
    return !a.riseSet ? 'rise' : !a.runSet ? 'run' : 'done';
  }
  /* What there is to show so far: the top of the formula once there is a rise, the
     bottom once there is a run. */
  function aimShown(i) {
    var a = st.entries[i].aim, L = st.puzzle.nodes[0];
    return {
      y2: a.rise === null ? null : L.y + a.rise, y1: a.rise === null ? null : L.y,
      x2: a.run === null ? null : L.x + a.run, x1: a.run === null ? null : L.x,
      rise: a.rise, run: a.run
    };
  }
  /* The laser as pointed: both set, and not both 0. `live` takes the run under the finger
     too, so the barrel and the chain can follow the second drag. */
  function aimOf(i, live) {
    var a = st.entries[i].aim, L = st.puzzle.nodes[0];
    if (!a || !a.riseSet || a.run === null || (!a.runSet && !live) || (a.rise === 0 && a.run === 0)) return null;
    return { x2: L.x + a.run, y2: L.y + a.rise, x1: L.x, y1: L.y, rise: a.rise, run: a.run, slope: a.run === 0 ? { undef: true } : P.reduce(a.rise, a.run) };
  }
  function diagAim(i) {
    var a = aimOf(i), correct = P.legSlope(st.puzzle.legs[i]);
    return {
      complete: !!a, form: { ok: true, code: '' },
      values: a ? { y2: a.y2, y1: a.y1, x2: a.x2, x1: a.x1 } : { y2: null, y1: null, x2: null, x1: null },
      slope: a ? a.slope : null, correct: correct,
      formula: a ? { ok: true, code: '', marks: {} } : { ok: false, code: 'incomplete', marks: {} },
      slopeOk: !!a && P.sameSlope(a.slope, correct),
      slopeCode: a ? P.slopeCode(a.slope, correct) : '',
      matchesOwnFormula: !!a
    };
  }
  /* Version B: a wall (or another point) stands on leg i, so no slope can get the beam along it. */
  function blocked(i) { return B && !!st.sight[i] && !st.sight[i].clear; }
  function blockerName(i) {
    var w = st.sight[i];
    return w.by === 'wall' ? 'a wall' : st.puzzle.nodes[w.node].name;
  }
  /* Ready to fire: every box filled, the slope written in simplest form, the way clear. */
  function complete(i) { var d = diag(i); return d.complete && d.form.ok && !blocked(i); }
  /* Everything is typed, but the slope is not in simplest form yet (6 over 4). Fire waits
     for it and nothing is counted against the student (Dr. Cole, 2026-12-20). */
  function needsForm(i) { var d = diag(i); return d.complete && !d.form.ok && !blocked(i); }
  /* What to say about a slope that is not in simplest form. It is about how the slope is
     written, never about whether it is right. */
  function formNote(i) {
    var f = diag(i).form, n = Math.abs(f.n), d = Math.abs(f.d), head = 'Leg ' + (i + 1) + ': ', body;
    switch (f.code) {
      case 'zero': head += 'simplify your slope.'; body = '0 divided by any number is 0. Type 0 on its own.'; break;
      case 'two-negatives': head += 'simplify your slope.'; body = 'A negative divided by a negative is positive. Take off both minus signs' + (n % d === 0 || P.reduce(n, d).d !== d ? ', then reduce.' : '.'); break;
      case 'whole': head += 'simplify your slope.'; body = f.d === 1 ? 'A number over 1 is just that number. Type it on its own.' : P.fmtNum(f.n) + ' divided by ' + P.fmtNum(f.d) + ' is a whole number. Type the whole number.'; break;
      case 'mixed': head += 'write one fraction.'; body = 'Type the slope as one fraction, top over bottom, not as a mixed number.'; break;
      default: head += 'reduce your fraction.'; body = n + ' and ' + d + ' can both be divided by ' + f.by + '. Write the slope in simplest form.';
    }
    return { tone: 'warn', head: head, body: body + ' Then fire.', form: true };
  }
  /* Put that note on the leg's card. */
  function askForm(i) {
    st.legs[i].msg = formNote(i);
    st.msgOpen = true;
    renderMessage(); scheduleFit();
    return st.legs[i].msg;
  }
  function locked(i) { return st.phase !== 'aim' || st.legs[i].state === 'hit' || blocked(i); }
  function firstIncomplete(from) {
    var n = st.puzzle.legs.length;
    for (var k = 0; k < n; k++) {
      var i = (from + k) % n;
      if (!complete(i)) return i;
    }
    return -1;
  }
  function firstEmptyField(i) {
    var entry = st.entries[i];
    if (M()) {
      var rise = P.parseInteger(entry.rise), run = P.parseInteger(entry.run);
      if (rise === null) return 'rise';
      if (run === null || (rise === 0 && run === 0)) return 'run';
    } else {
      for (var k = 0; k < FIELDS.length - 1; k++) if (P.parseInteger(entry[FIELDS[k]]) === null) return FIELDS[k];
    }
    if (P.parseSlope(entry.slope)) return '';
    var p = slopeParts(entry.slope);           // a fraction with its top typed still needs its bottom
    return p.frac && /\d/.test(p.num) ? 'slopeD' : 'slope';
  }

  function cleanInt(s) {
    s = String(s).replace(/[\u2212\u2012\u2013\u2014]/g, '-').replace(/[^0-9-]/g, '');
    var neg = s.charAt(0) === '-';
    return (neg ? '-' : '') + s.replace(/-/g, '').slice(0, 2);
  }
  /* The slope box before it is a fraction: a number, a decimal, the word undefined, or a
     / that is about to split it. */
  function cleanSlope(s) {
    return String(s).replace(/[\u2212\u2012\u2013\u2014]/g, '-').replace(/[^0-9a-zA-Z\-\/.]/g, '').slice(0, 12);
  }
  /* The top or the bottom of a typed fraction: an integer of up to three digits. */
  function cleanPart(s) {
    s = String(s).replace(/[\u2212\u2012\u2013\u2014]/g, '-').replace(/[^0-9-]/g, '');
    var neg = s.charAt(0) === '-';
    return (neg ? '-' : '') + s.replace(/-/g, '').slice(0, 3);
  }

  /* ── rendering ───────────────────────────────────────────────────────── */

  function renderHud() {
    var lv = level();
    $('hudHits').textContent = lv.hits;
    $('hudStreak').textContent = lv.streak;
    $('hudBest').textContent = lv.best;
    $('hudShots').textContent = st.shots;
    // The top bar names the level being played; the menu is where it is changed.
    $('levelNowText').textContent = levelInfo(st.level).label + ': ' + levelInfo(st.level).detail;
    Array.prototype.forEach.call($('levelBtns').querySelectorAll('.lvl'), function (b) {
      var id = Number(b.getAttribute('data-level'));
      b.setAttribute('aria-pressed', String(id === st.level));
      if (!B) return;
      var open = unlocked(id);               // Version B: a stage opens after two hits on the one before
      b.classList.toggle('shut', !open);
      b.setAttribute('aria-disabled', String(!open));
      b.querySelector('.lvl-d').textContent = open ? levelInfo(id).detail : 'Locked';
    });
  }

  /* What a leg tab says. `slope` is set when the tab shows the typed slope, which is
     drawn stacked if it is a fraction. */
  // "Mirror A" in a form the narrow layouts can shorten to "A" (still read out in full).
  function pointName(host, node) {
    host.textContent = '';
    if (node.kind === 'mirror') { host.appendChild(el('span', 'nm-long', 'Mirror ')); host.appendChild(document.createTextNode(node.short)); }
    else host.textContent = node.name;
  }

  function chipState(i) {
    var leg = st.legs[i], d = diag(i), t = typedSlope(st.entries[i].slope);
    if (blocked(i)) {
      return { cls: 'miss', text: '\u2717 blocked', say: 'blocked by ' + blockerName(i) };
    }
    // "m = undefined" does not fit a narrow tab, and in large text a tab is the leg's
    // number and its slope, with no room for "m =" either.
    var eq = settings.large || (t && t.say === 'undefined') ? '' : 'm =';
    if (leg.state === 'hit' && t) return { cls: 'hit', text: ('\u2713 ' + eq).trim(), slope: t, say: 'hit, slope ' + t.say };
    if (leg.state === 'slip') {
      return M() ? { cls: 'slip', text: '\u2713 check rise, run', say: 'hit, but check the rise and run' }
        : { cls: 'slip', text: '\u2713 check formula', say: 'hit, but check the formula' };
    }
    if (leg.state === 'miss') return { cls: 'miss', text: '\u2717 missed', say: 'missed' };
    if (d.complete && t && !d.form.ok) {     // typed, but not in simplest form: Fire waits
      return { cls: 'slip', text: 'reduce', slope: t, say: 'not in simplest form yet, ' + t.say };
    }
    if (d.complete && t) return { cls: 'armed', text: eq, slope: t, say: 'ready, slope ' + t.say };
    return { cls: 'todo', text: 'to do', say: 'to do' };
  }

  function renderChips() {
    var host = $('legChips');
    var n = st.puzzle.legs.length;
    host.style.setProperty('--legs', n);
    host.setAttribute('data-legs', n);
    if (host.children.length !== n) {
      host.textContent = '';
      for (var k = 0; k < n; k++) {
        var li = document.createElement('li');
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'chip';
        b.setAttribute('data-leg', k);
        b.style.setProperty('--leg', board.legColor(k));
        // Seen: "Laser → A" and "✓ m = 2". Spoken: "Laser to Mirror A, hit, slope 2".
        b.innerHTML = '<span class="chip-n"></span>' +
          '<span class="chip-path" aria-hidden="true"></span><span class="sr-only"></span>' +
          '<span class="chip-state" aria-hidden="true"></span><span class="sr-only"></span>';
        li.appendChild(b); host.appendChild(li);
      }
    }
    for (var i = 0; i < n; i++) {
      var btn = host.children[i].firstChild, e = ends(i), cs = chipState(i);
      btn.className = 'chip ' + cs.cls;
      btn.setAttribute('aria-pressed', String(i === st.active));
      btn.children[0].textContent = '';
      btn.children[0].appendChild(el('span', 'chip-leg', 'Leg '));
      btn.children[0].appendChild(document.createTextNode(String(i + 1)));
      btn.children[1].textContent = e.from.short + ' \u2192 ' + e.to.short;
      btn.children[2].textContent = ', ' + e.from.name + ' to ' + e.to.name + ', ';
      btn.children[3].textContent = '';
      btn.children[3].classList.toggle('is-undef', !!cs.slope && cs.slope.say === 'undefined');
      btn.children[3].appendChild(el('span', '', cs.text));
      if (cs.slope) btn.children[3].appendChild(cs.slope.node);
      btn.children[4].textContent = cs.say;
    }
  }

  function renderMessage() {
    var leg = st.legs[st.active], box = $('legMsg');
    var cut = blocked(st.active) && st.phase !== 'won';
    var show = cut || (!!leg.msg && st.phase !== 'won');
    box.hidden = !show;
    box.classList.toggle('closed', !st.msgOpen);       // only matters where it lies over the pad
    // Large text beside the grid: an open note takes the number pad's place until it is put away.
    $('aim').classList.toggle('msg-up', show && st.msgOpen && (cut || leg.msg.tone !== 'good'));
    $('slopeHelp').hidden = show || keypadOn() || A();   // a message, or the pad's own keys, take the hint's place
    $('measureHelp').hidden = !M() || show || keypadOn();
    if (!show) return;
    if (cut) {                               // Version B: nothing to work out until the leg is clear
      var e = ends(st.active), movable = [e.from, e.to].filter(function (n) { return n.kind === 'mirror'; });
      box.className = 'leg-msg miss' + (st.msgOpen ? '' : ' closed');
      $('legMsgHead').textContent = 'Leg ' + (st.active + 1) + ' runs into ' + blockerName(st.active) + '.';
      $('legMsgBody').textContent = 'Move ' + movable.map(function (n) { return n.name; }).join(' or ') +
        ' until the dotted line is clear. Choose the mirror in the list above, then a new grid point.';
      $('workBtn').hidden = true; $('workOut').hidden = true;
      return;
    }
    box.className = 'leg-msg ' + leg.msg.tone + (st.msgOpen ? '' : ' closed');
    $('legMsgHead').textContent = leg.msg.head;
    var body = $('legMsgBody');
    body.textContent = leg.msg.body;
    if (leg.msg.lock) {                      // "Locked in: m = " and the slope as typed
      var t = typedSlope(leg.msg.lock);
      body.textContent = '';
      body.appendChild(el('span', '', 'Locked in: m ='));
      if (t) body.appendChild(t.node);
    }
    var canWork = leg.misses >= 2 && leg.state !== 'hit';
    $('workBtn').hidden = !canWork || leg.work;
    $('workOut').hidden = !(canWork && leg.work);
    if (canWork && leg.work) showWorked($('workOut'), worked(st.active, null));
  }

  function renderCard() {
    var i = st.active, e = ends(i), leg = st.legs[i], entry = st.entries[i], isLocked = locked(i);
    var card = $('legCard');
    card.style.setProperty('--leg', board.legColor(i));
    card.classList.toggle('locked', leg.state === 'hit');
    card.classList.toggle('cut', blocked(i));
    $('legTitle').textContent = 'Leg ' + (i + 1) + ': ' + e.from.name + ' to ' + e.to.name;
    pointName($('pt1Name'), e.from);
    pointName($('pt2Name'), e.to);
    // With coordinates switched off, the student reads each point from the grid.
    $('pt1Coord').textContent = settings.coords ? coordText(e.from) : '(?, ?)';
    $('pt2Coord').textContent = settings.coords ? coordText(e.to) : '(?, ?)';
    $('pointsNote').hidden = settings.coords;
    var aiming = A();
    card.classList.toggle('aiming', aiming);
    $('aimHelp').hidden = !aiming;
    $('aimSteps').hidden = !aiming;
    if (aiming) {                            // Level 1: point 2 is wherever the laser is pointed
      var sh = aimShown(i);
      $('legTitle').textContent = 'Point the laser at the Target';
      $('pt2Name').textContent = 'Aim point';
      $('pt1Coord').textContent = coordText(e.from);
      $('pt2Coord').textContent = '(' + (sh.x2 === null ? '?' : P.fmtNum(sh.x2)) + ', ' + (sh.y2 === null ? '?' : P.fmtNum(sh.y2)) + ')';
      $('pointsNote').hidden = true;
      ['y2', 'y1', 'x2', 'x1'].forEach(function (f) { entry[f] = sh[f] === null ? '' : String(sh[f]); });
      renderChain(aimOf(i, true));
      renderAimSteps();
    }
    var m = M();
    card.classList.toggle('measuring', m);
    $('measure').hidden = !m;
    if (m) {
      $('measureHow').textContent = (coarseQuery && coarseQuery.matches ? 'Drag' : 'Click and drag') + ' from ' +
        (e.from.kind === 'laser' ? 'the Laser' : e.from.name) + ' to ' + (e.to.kind === 'target' ? 'the Target' : e.to.name) + ', then type the slope.';
      M_FIELDS.forEach(function (f) {
        var box = inputs[f];
        box.value = entry[f];
        box.readOnly = isLocked;
        box.setAttribute('inputmode', keypadOn() ? 'none' : 'numeric');
        box.classList.toggle('mark', !!leg.marks.measure);
        if (leg.marks.measure) box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
      });
    }
    $('undefAsk').textContent = m ? 'If the run is 0, the slope is' : 'If the bottom is 0, the slope is';
    FIELDS.concat('slopeD').forEach(function (f) {
      var box = inputs[f], key = f === 'slopeD' ? 'slope' : f;
      if (key !== 'slope') box.value = entry[f];
      box.readOnly = isLocked || aiming;
      if (aiming) box.tabIndex = -1; else box.removeAttribute('tabindex');
      box.setAttribute('inputmode', keypadOn() ? 'none' : 'text');
      var marked = !!leg.marks[key];
      box.classList.toggle('mark', marked);
      if (marked) box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
    });
    renderSlope();
    renderUndef();
    $('undefBtn').disabled = isLocked;
    renderMessage();
  }

  /* Level 1: what the filled-in formula comes to, as a chain of equals signs. The rise
     over the run first, exactly as the subtractions give it, and then, only when that
     can be simplified, the slope in simplest form:  = 6 over 4 = 3 over 2. */
  function renderChain(at) {
    var host = $('aimChain');
    host.textContent = '';
    if (!at) { host.removeAttribute('aria-label'); host.removeAttribute('role'); return; }
    host.setAttribute('role', 'img');
    var say = 'equals ' + sayNum(at.rise) + ' over ' + sayNum(at.run);
    host.appendChild(el('span', 'f-eq', '='));
    var rr = fracEl(P.fmtNum(at.rise), P.fmtNum(at.run), sayNum(at.rise) + ' over ' + sayNum(at.run));
    rr.classList.add('rise-run');                // coloured as the rise and the run (styles.css)
    host.appendChild(rr);
    var sl = at.slope;
    if (sl.undef) {
      host.appendChild(el('span', 'f-eq', '='));
      host.appendChild(el('span', 'chain-word', 'undefined'));
      say += ', which is undefined, because the bottom is 0';
    } else if (sl.d === 1 || sl.n !== at.rise || sl.d !== at.run) {
      host.appendChild(el('span', 'f-eq', '='));
      host.appendChild(sl.d === 1 ? el('span', 'chain-num', P.fmtNum(sl.n)) : slopeNode(sl));
      say += ', which is ' + P.saySlope(sl);
    }
    host.setAttribute('aria-label', say);
  }

  function renderUndef() {
    var sl = P.parseSlope(st.entries[st.active].slope);
    $('undefBtn').setAttribute('aria-pressed', String(!!(sl && sl.undef && !sl.overZero)));
  }

  /* The slope answer: one box, or a top box, a bar and a bottom box once it is a fraction. */
  function renderSlope() {
    var p = slopeParts(st.entries[st.active].slope);
    $('slopeField').classList.toggle('is-frac', p.frac);
    $('slopeBar').hidden = !p.frac;
    inputs.slopeD.hidden = !p.frac;
    if (inputs.slope.value !== p.num) inputs.slope.value = p.num;
    if (inputs.slopeD.value !== p.den) inputs.slopeD.value = p.den;
    inputs.slope.placeholder = p.frac ? '' : 'slope';
    inputs.slope.setAttribute('aria-label', p.frac ? 'Slope, top number' : 'Slope');
    inputs.slope.classList.toggle('word', /[a-z]/i.test(p.num));
  }

  function renderFire() {
    var n = st.puzzle.legs.length, ready = 0, i;
    for (i = 0; i < n; i++) if (complete(i)) ready++;
    var btn = $('fireBtn'), all = ready === n, firing = st.phase === 'firing';
    btn.classList.toggle('ready', all && !firing);
    btn.classList.toggle('firing', firing);
    btn.setAttribute('aria-disabled', String(!all || firing));
    btn.querySelector('.fire-label').textContent = firing ? 'Firing\u2026' : 'Fire laser';
    var pips = btn.querySelector('.pips');
    if (!pips) { pips = document.createElement('span'); pips.className = 'pips'; pips.setAttribute('aria-hidden', 'true'); btn.appendChild(pips); }
    pips.textContent = '';
    for (i = 0; i < n; i++) {
      var pip = document.createElement('span');
      pip.className = 'pip' + (complete(i) ? ' on' : '');
      pip.style.setProperty('--leg', board.legColor(i));
      pips.appendChild(pip);
    }
    var hint;
    if (firing) hint = 'The beam is on its way.';
    else if (A()) hint = all ? (st.shots ? 'Pointed. Fire again.' : 'Pointed. Fire when you are.') : aimNeeds();
    else if (all) hint = st.shots ? 'All ' + n + ' slopes ready. Fire again.' : 'All ' + n + ' slopes ready. Fire when you are.';
    else if (blocked(firstIncomplete(0))) hint = 'Leg ' + (firstIncomplete(0) + 1) + ' runs into ' + blockerName(firstIncomplete(0)) + '. Move a mirror first.';
    else hint = ready + ' of ' + n + ' slopes ready. Leg ' + (firstIncomplete(0) + 1) + ' ' + stillNeeds(firstIncomplete(0)) + '.';
    $('fireHint').textContent = hint;
    updateLive();
  }

  /* What leg i is waiting for, in a few words. */
  function stillNeeds(i) {
    if (needsForm(i)) return 'needs its slope in simplest form';
    if (A()) return 'still needs its rise and its run';
    var f = firstEmptyField(i);
    if (M()) return f === 'rise' || f === 'run' ? 'still needs measuring' : 'still needs its slope';
    return f === 'slope' || f === 'slopeD' ? 'still needs its slope' : 'still needs its formula';
  }

  function renderPanels() {
    var won = st.phase === 'won';
    var planning = B && !st.puzzle.ready;    // Version B: mirrors first, formulas after
    $('legChips').hidden = planning || A();   // Level 1 has one leg and nothing to choose
    $('legCard').hidden = won || planning;
    $('fireRow').hidden = won || planning;
    $('result').hidden = !won;
    $('keypad').hidden = won || planning || !keypadOn() || A();   // nothing is typed in Level 1
  }

  function renderAll() {
    renderHud(); renderTray(); renderChips(); renderCard(); renderFire(); renderPanels();
    scheduleFit();
  }

  /* ── one screen ──────────────────────────────────────────────────────────
     Regular play should never need scrolling (Dr. Cole, 2026-12-19). The style sheet
     makes everything around the grid as compact as the screen calls for; this gives the
     grid whatever height is left, as a square. If that would be too small to use, the
     grid keeps a least size and the page scrolls after all. */
  var fitQueued = false, MIN_GRID = 200;
  var MAX_GRID = 960, AIM_MIN = 470, AIM_MAX = 640, HUD_ROW = 54;   // the wide layout: grid, then the formula column
  var wideQuery = window.matchMedia ? window.matchMedia('(min-width: 880px)') : null;
  // Large text (asked for on 2026-12-21: one screen there too, on anything bigger than a
  // phone). The same two layouts, with the room 18 point type needs: a wider formula
  // column, and a grid that is never smaller than its own numbers can be read at.
  var LARGE_FIT_W = 700, LARGE_MIN_GRID = 300, LARGE_AIM_MIN = 560, LARGE_AIM_MAX = 760;
  // At 700px the formula column holds four leg tabs in a row, each point on one line and
  // "undefined" beside the answer, so it gets that much as long as the grid keeps 460.
  var LARGE_AIM_WANT = 700, LARGE_GRID_KEEP = 460;
  var largeWideQuery = window.matchMedia ? window.matchMedia('(min-width: 1000px)') : null;
  function scheduleFit() {
    if (fitQueued) return;
    fitQueued = true;
    (window.requestAnimationFrame || window.setTimeout)(function () { fitQueued = false; fitScreen(); });
  }
  function fitScreen() {
    var wrap = $('boardWrap'), stage = wrap.parentNode, aim = $('aim'), app = wrap.closest ? wrap.closest('.app') : document.body;
    var root = document.documentElement;
    var sr = stage.getBoundingClientRect(), ar = aim.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    var stacked = ar.top >= sr.bottom - 2;
    root.classList.toggle('stacked', stacked);
    // A wide screen (a laptop, a desktop, the site's frame): the grid starts right under
    // the header and is as tall as the window allows, the score row sits under Fire, and
    // the formula column takes the width the grid leaves, up to AIM_MAX.
    var large = settings.large, lfit = large && window.innerWidth >= LARGE_FIT_W;
    var wide = !stacked && (large ? lfit && !!(largeWideQuery && largeWideQuery.matches) : !!(wideQuery && wideQuery.matches));
    var hud = $('hud'), play = stage.parentNode;
    var minGrid = large ? LARGE_MIN_GRID : MIN_GRID, aimMin = large ? LARGE_AIM_MIN : AIM_MIN, aimMax = large ? LARGE_AIM_MAX : AIM_MAX;
    root.classList.toggle('wide', wide && !large);
    root.classList.toggle('lwide', wide && large);
    root.classList.toggle('lfit', lfit);
    // Where Fire's row starts, from the bottom of the column: the feedback that lies
    // over the number pad rests on it.
    var fireRow = $('fireRow');
    var fireH = fireRow.hidden ? 0 : Math.max(fireRow.offsetHeight, Math.round(ar.bottom - fireRow.getBoundingClientRect().top));
    if (aim.style.getPropertyValue('--fire-h') !== fireH + 'px') aim.style.setProperty('--fire-h', fireH + 'px');
    root.classList.toggle('narrow-aim', large && aim.clientWidth < 650);
    if (wide) {
      var hudRow = large ? hud.offsetHeight + 8 : HUD_ROW;
      var padB = parseFloat(window.getComputedStyle(app).paddingBottom) || 0;
      var playW = Math.floor(play.clientWidth), colGap = parseFloat(window.getComputedStyle(play).columnGap) || 0;
      var top = play.getBoundingClientRect().top + window.pageYOffset;
      var tall = Math.floor(window.innerHeight - top - padB);          // the most a grid could have
      var across = playW - colGap - aimMin;                            // and the most the width allows
      if (large) across = Math.max(playW - colGap - LARGE_AIM_WANT, Math.min(across, LARGE_GRID_KEEP));
      // Where the width is what limits the grid, the score row fits above it at no cost.
      // Otherwise it goes under Fire and the grid has the whole height.
      var hudUp = tall - across >= hudRow - 24;                        // or nearly none
      if (hudUp !== (hud.parentNode === stage)) { if (hudUp) stage.insertBefore(hud, wrap); else aim.appendChild(hud); }
      var wsize = Math.max(minGrid, Math.min(tall - (hudUp ? hudRow : 0), across, MAX_GRID));
      var aimW = Math.max(aimMin, Math.min(aimMax, playW - colGap - wsize));
      root.classList.toggle('roomy', !large && aimW >= 560);
      root.classList.toggle('fits', tall >= minGrid);
      if (large) { if (aim.style.getPropertyValue('--aim-h') !== tall + 'px') aim.style.setProperty('--aim-h', tall + 'px'); }
      else aim.style.removeProperty('--aim-h');
      if (play.style.getPropertyValue('--aim-w') !== aimW + 'px') play.style.setProperty('--aim-w', aimW + 'px');
      if (wrap.style.getPropertyValue('--fit') !== wsize + 'px') wrap.style.setProperty('--fit', wsize + 'px');
      return;
    }
    aim.style.removeProperty('--aim-h');
    if (hud.parentNode !== stage) {          // back above the grid
      stage.insertBefore(hud, wrap);
      play.style.removeProperty('--aim-w'); root.classList.remove('roomy');
      sr = stage.getBoundingClientRect(); ar = aim.getBoundingClientRect(); wr = wrap.getBoundingClientRect();
    }
    var vh = window.innerHeight, colW = Math.floor(stage.clientWidth);
    var cs = window.getComputedStyle(app), gap = parseFloat(window.getComputedStyle(aim.parentNode).rowGap) || 0;
    var pad = parseFloat(cs.paddingBottom) || 0;
    var below = (sr.bottom - wr.bottom) + pad + (stacked ? ar.height + gap : 0);
    var room = Math.floor(vh - (wr.top + window.pageYOffset) - below);
    // Large text on a phone: 18 point type cannot share that screen with a grid. The
    // grid keeps the size the style sheet gives it and the page scrolls.
    if (large && !lfit) { wrap.style.removeProperty('--fit'); root.classList.remove('fits'); return; }
    // Too little room even for a small grid (a very short phone): the grid keeps its
    // least size and the page scrolls by what is left over.
    var size = Math.min(colW, Math.max(minGrid, room));
    root.classList.toggle('fits', room >= minGrid);
    if (Math.abs(size - wr.width) >= 1 || !wrap.style.getPropertyValue('--fit')) wrap.style.setProperty('--fit', size + 'px');
  }

  /* ── the banner over the grid ────────────────────────────────────────── */

  function hideBanner() {
    window.clearTimeout(st.bannerTimer);
    st.starTimers.forEach(function (t) { window.clearTimeout(t); });
    st.starTimers = [];
    $('banner').hidden = true;
  }

  /* How much the banner would cover if it sat at the top (top = 14) or the bottom
     (top = null) of the grid: points under it count most, near misses a little. */
  function bannerClash(el, top) {
    var p = st.puzzle, size = $('boardWrap').clientWidth, span = p.max - p.min + 2 * board.edge();
    var w = el.offsetWidth, h = el.offsetHeight;
    var x0 = (size - w) / 2, y0 = top === null ? size - 14 - h : top, score = 0;
    p.nodes.forEach(function (n) {
      var x = (n.x - p.min + board.edge()) / span * size, y = (p.max + board.edge() - n.y) / span * size;
      var dx = Math.max(x0 - x, 0, x - (x0 + w)), dy = Math.max(y0 - y, 0, y - (y0 + h));
      var d = Math.sqrt(dx * dx + dy * dy);
      score += d === 0 ? 3 : d < 40 ? 2 : d < 90 ? 1 : 0;
    });
    return score;
  }

  function showBanner(kind, main, sub, stars) {
    hideBanner();
    var el = $('banner');
    el.className = 'banner ' + kind + (reduced() ? ' still' : '');
    $('bannerMain').textContent = main;
    $('bannerSub').textContent = sub || '';
    var host = $('bannerStars');
    host.textContent = '';
    host.hidden = !stars;
    for (var i = 0; i < 3 && stars; i++) {
      var s = document.createElement('span');
      s.className = 'star' + (i < stars ? ' on' : '');
      s.textContent = i < stars ? '\u2605' : '\u2606';
      if (i < stars && !reduced()) {
        s.style.animationDelay = (0.35 + i * 0.28) + 's';
        st.starTimers.push(window.setTimeout(Sound.play.bind(null, 'star', i), 350 + i * 280));
      }
      host.appendChild(s);
    }
    el.hidden = false;
    if (bannerClash(el, 14) > bannerClash(el, null)) el.classList.add('low');
    st.bannerTimer = window.setTimeout(function () { el.hidden = true; }, kind === 'win' ? 3200 : 2400);
  }

  /* ── moving around ───────────────────────────────────────────────────── */

  function ensureVisible(el) {
    var r = el.getBoundingClientRect();
    var h = window.innerHeight || document.documentElement.clientHeight;
    // On a wide screen the Fire row sticks to the bottom edge and covers what is under it.
    var fr = $('fireRow');
    if (el !== fr && !fr.hidden && window.getComputedStyle(fr).position === 'sticky' &&
        (el.compareDocumentPosition(fr) & 4)) h = Math.min(h, fr.getBoundingClientRect().top);
    if (r.top >= 0 && r.bottom <= h) return;
    var dy = (r.height > h || r.top < 0) ? r.top : r.bottom - h;
    window.scrollBy({ top: dy, behavior: reduced() ? 'auto' : 'smooth' });
  }

  /* Focusing a box on a touch screen opens the system keyboard, which hides the grid.
     So only move focus into a box when that will not happen. */
  function mayFocusBox() { return keypadOn() || !(coarseQuery && coarseQuery.matches); }

  /* `caret` puts the cursor at the end instead of selecting what is there: used when
     moving within the slope fraction, where the next key should add, not replace. */
  function focusField(f, force, caret) {
    st.lastField = f;
    if (force || mayFocusBox()) {
      var box = inputs[f];
      box.focus({ preventScroll: true });
      if (box.readOnly) return;
      if (caret && box.setSelectionRange) box.setSelectionRange(box.value.length, box.value.length);
      else if (box.select) box.select();
    }
  }

  function selectLeg(i, focus) {
    st.active = i;
    st.msgOpen = true;
    board.setActive(i);
    board.setReview(st.phase === 'won' || st.legs[i].work ? i : -1);
    renderChips(); renderCard(); updateLive();
    if (st.phase === 'won') {
      board.setSegment(null);
      Array.prototype.forEach.call($('resultList').children, function (li, k) { li.classList.toggle('on', k === i); });
      return;
    }
    board.setSegment(M() ? st.entries[i].seg : null);
    st.lastField = firstEmptyField(i) || 'slope';
    if (focus) focusField(st.lastField);
  }

  /* Enter (or the pad's Next key): on to the next empty box, the next leg, then Fire. */
  function advance() {
    var f = firstEmptyField(st.active);
    if (f && !locked(st.active)) { focusField(f, true); return; }
    // Enter or Next on a slope that is not in simplest form: stay, and say what to do.
    if (needsForm(st.active) && !locked(st.active)) {
      var note = askForm(st.active);
      Sound.play('nudge');
      focusField(slopeParts(st.entries[st.active].slope).frac ? 'slopeD' : 'slope', true);
      announce(note.head + ' ' + note.body);
      return;
    }
    var next = firstIncomplete((st.active + 1) % st.puzzle.legs.length);
    if (next >= 0) { selectLeg(next, false); focusField(firstEmptyField(next) || 'slope', true); return; }
    $('fireBtn').focus();
  }

  /* ── typing ──────────────────────────────────────────────────────────── */

  /*
   * A box changed. f is the box; `forced`, when given, is a whole new value for the
   * slope (the undefined button, or a fraction being taken apart again).
   * Typing / in the slope box splits it: what is there becomes the top of a stacked
   * fraction and the cursor drops into a new box underneath.
   */
  function onInput(f, forced) {
    var i = st.active, leg = st.legs[i], entry = st.entries[i];
    var key = f === 'slopeD' ? 'slope' : f, val, split = false;
    if (locked(i)) { if (key === 'slope') renderSlope(); else inputs[f].value = entry[f]; return; }
    if (key !== 'slope') {
      val = cleanInt(inputs[f].value);
      if (inputs[f].value !== val) inputs[f].value = val;
    } else if (forced !== undefined) {
      val = forced;
    } else if (slopeParts(entry.slope).frac) {
      val = cleanPart(inputs.slope.value) + '/' + cleanPart(inputs.slopeD.value);
    } else {
      var raw = cleanSlope(inputs.slope.value), cut = raw.indexOf('/');
      if (cut >= 0) { val = cleanPart(raw.slice(0, cut)) + '/' + cleanPart(raw.slice(cut + 1)); split = true; }
      else val = raw;
    }
    var was = complete(i);
    entry[key] = val;
    if (key === 'slope') renderSlope();
    if (key === 'slope' && leg.msg && leg.msg.form) { leg.msg = null; renderMessage(); scheduleFit(); }
    if (leg.state !== 'open') leg.state = 'open';
    if (leg.marks[key]) {
      leg.marks[key] = false;
      (key === 'slope' ? [inputs.slope, inputs.slopeD] : [inputs[f]]).forEach(function (box) {
        box.classList.remove('mark');
        box.removeAttribute('aria-invalid');
      });
    }
    if (!was && complete(i)) Sound.play('arm');
    updateAim(); renderUndef(); renderChips(); renderFire(); renderKeypadState();
    if (split) focusField('slopeD', true, true);
  }

  /* Backspace in an empty bottom box: the fraction goes back to being one box. */
  function unsplitSlope() {
    onInput('slope', slopeParts(st.entries[st.active].slope).num);
    focusField('slope', true, true);
  }

  /* Level 2 only (one mirror; Dr. Cole, 2026-12-21): the grid shows what the formula boxes say as
     they are filled in. Both y-values in: the rise they make, as an arrow from the point
     the leg starts at, labelled at its tip ("Rise 5", "Rise −5"). Both x-values in: the
     run, as an arrow from the end of the rise ("Run 3"). The numbers are the student's
     own, so a wrong box shows as an arrow that does not reach the next point. */
  function liveShown() { return !B && !!st.puzzle && st.puzzle.level === 1 && !M() && !A(); }
  function updateLive() {
    if (!liveShown() || st.phase === 'won') { board.setLive(null); return; }
    var e = st.entries[st.active];
    var y2 = P.parseInteger(e.y2), y1 = P.parseInteger(e.y1), x2 = P.parseInteger(e.x2), x1 = P.parseInteger(e.x1);
    var rise = y2 !== null && y1 !== null ? y2 - y1 : null, run = x2 !== null && x1 !== null ? x2 - x1 : null;
    board.setLive(rise === null && run === null ? null : { leg: st.active, rise: rise, run: run });
  }

  /* The barrel swings to leg 1's slope as soon as there is one. */
  function updateAim() {
    if (A()) { var at = aimOf(0, true); board.setAim(at ? { x: at.run, y: at.rise } : null); return; }
    var s = P.parseSlope(st.entries[0].slope);
    board.setAim(s ? P.aimVector(st.puzzle.legs[0], s) : null);
  }

  FIELDS.forEach(function (f) {
    var el = inputs[f];
    el.addEventListener('input', function () { onInput(f); });
    el.addEventListener('focus', function () { st.lastField = f; renderKeypadState(); });
    el.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); advance(); return; }
      // Up and down move between the top row and the bottom row of the fraction.
      var jump = { ArrowDown: { y2: 'x2', y1: 'x1' }, ArrowUp: { x2: 'y2', x1: 'y1' } }[ev.key];
      if (jump && jump[f]) { ev.preventDefault(); focusField(jump[f], true); return; }
      // In the slope fraction, down (or another /) goes to the bottom box.
      if (f === 'slope' && slopeParts(st.entries[st.active].slope).frac && (ev.key === 'ArrowDown' || ev.key === '/')) {
        ev.preventDefault(); focusField('slopeD', true, true);
      }
    });
  });
  inputs.slopeD.addEventListener('input', function () { onInput('slopeD'); });
  inputs.slopeD.addEventListener('focus', function () { st.lastField = 'slopeD'; renderKeypadState(); });
  inputs.slopeD.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') { ev.preventDefault(); advance(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); focusField('slope', true, true); }
    else if (ev.key === 'Backspace' && inputs.slopeD.value === '' && !locked(st.active)) { ev.preventDefault(); unsplitSlope(); }
  });

  /* ── the measuring level ─────────────────────────────────────────────── */

  /* The rise and run are measured (or typed). The slope the student makes of them is
     typed in the slope box, in simplest form: the game does not do that step for them
     (Dr. Cole, 2026-12-20). */
  function measureChanged(i, was) {
    var leg = st.legs[i];
    if (leg.state !== 'open') leg.state = 'open';
    if (leg.marks.measure) {
      leg.marks.measure = false;
      M_FIELDS.forEach(function (f) { inputs[f].classList.remove('mark'); inputs[f].removeAttribute('aria-invalid'); });
    }
    if (was === false && complete(i)) Sound.play('arm');
    renderChips(); renderFire();
  }
  /* A rise or run box was typed in: the other way to measure, for a keyboard. */
  function onMeasureInput(f) {
    var i = st.active, entry = st.entries[i];
    if (locked(i)) { inputs[f].value = entry[f]; return; }
    var val = cleanInt(inputs[f].value), was = complete(i);
    if (inputs[f].value !== val) inputs[f].value = val;
    entry[f] = val;
    entry.seg = null;                        // typed, so no measurement to draw
    board.setSegment(null);
    measureChanged(i, was);
  }
  M_FIELDS.forEach(function (f) {
    var box = inputs[f];
    box.addEventListener('input', function () { onMeasureInput(f); });
    box.addEventListener('focus', function () { st.lastField = f; });
    box.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); advance(); }
      else if (ev.key === 'ArrowDown' && f === 'rise') { ev.preventDefault(); focusField('run', true); }
      else if (ev.key === 'ArrowUp' && f === 'run') { ev.preventDefault(); focusField('rise', true); }
    });
  });

  /* The grid's measuring tool moved. Each change ticks; letting go keeps the measurement
     for this leg and moves on to the next leg that still needs one. */
  var wasMeasured = null;                     // was this leg complete before the drag began?
  board.onMeasure(function (m) {
    if (!M() || st.phase !== 'aim') return;
    var i = st.active, entry = st.entries[i];
    if (m.cancelled || locked(i)) { wasMeasured = null; board.setSegment(entry.seg); return; }
    if (m.anchor !== undefined) {            // the first of two taps, or that tap taken back
      Sound.play('click');
      if (m.anchor) announce('Start point ' + sayNum(m.anchor.x) + ', ' + sayNum(m.anchor.y) + '. Now choose the end point.');
      else { board.setSegment(entry.seg); announce('Start point cleared.'); }
      return;
    }
    if (wasMeasured === null) wasMeasured = complete(i);
    var was = wasMeasured;
    if (m.done) wasMeasured = null;
    entry.rise = String(m.rise); entry.run = String(m.run);
    entry.seg = { ax: m.ax, ay: m.ay, bx: m.bx, by: m.by };
    inputs.rise.value = entry.rise; inputs.run.value = entry.run;
    Sound.play('click');
    measureChanged(i, m.done ? was : null);
    if (!m.done) return;
    // Measured: the slope is the student's to write. The slope box is next.
    var next = !(m.rise === 0 && m.run === 0) && !P.parseSlope(entry.slope);
    announce('Rise ' + sayNum(m.rise) + ', run ' + sayNum(m.run) + '.' + (next ? ' Now type the slope, rise over run, in simplest form.' : ''));
    if (next) { st.lastField = 'slope'; if (mayFocusBox()) focusField('slope'); renderKeypadState(); }
  });

  /* ── Level 1: pointing the laser ─────────────────────────────────────── */

  /* Two steps, in order: the rise, then the run. Each is one drag on the grid (or the
     arrow keys and Enter, or the step's own button), and letting go sets it. A drag that
     goes nowhere sets 0: a flat shot is a rise of 0 and then a run, a shot straight up
     is a rise and then a run of 0. Rise over run, so the rise always comes first. */
  var DRAG = coarseQuery && coarseQuery.matches ? 'drag' : 'click and drag';
  function aimWord(step, n) {
    if (n === 0) return step === 'rise' ? 'no rise' : 'no run';
    return Math.abs(n) + (step === 'rise' ? (n > 0 ? ' up' : ' down') : (n > 0 ? ' right' : ' left'));
  }
  /* What Level 1 is waiting for, for the line under the Fire button. */
  function aimNeeds() {
    var a = st.entries[0].aim, step = aimStep();
    if (step === 'rise') return 'Step 1, the rise: ' + DRAG + ' up or down on the grid.';
    if (step === 'run') return 'Step 2, the run: ' + DRAG + ' left or right on the grid.';
    return a.rise === 0 && a.run === 0 ? 'A rise of 0 and a run of 0 go nowhere. Drag again, the rise first.' : '';
  }
  function renderAimSteps() {
    var a = st.entries[0].aim, step = aimStep();
    [['rise', 'aimRise', 'up or down', 'up and down'], ['run', 'aimRun', 'left or right', 'left and right']].forEach(function (r) {
      var name = r[0], btn = $(r[1] + 'Btn'), on = step === name, set = a[name + 'Set'], v = a[name];
      var waits = name === 'run' && step === 'rise';       // the run cannot come before the rise
      btn.classList.toggle('on', on);
      btn.classList.toggle('set', set);
      btn.setAttribute('aria-disabled', String(waits));
      $(r[1] + 'Val').textContent = v === null ? '' : P.fmtNum(v);
      $(r[1] + 'How').textContent = set ? 'set' : waits ? 'after the rise' : 'drag ' + r[2];
      // The rest, for a screen reader: the button's name is its words, its number, then this.
      $(r[1] + 'Say').textContent = set ? '. Press to set it again.' : waits ? '' :
        '. Drag on the grid, or use the ' + r[3] + ' arrow keys, then press Enter to set it.';
    });
  }
  /* Everything that follows the two numbers: the grid, the barrel, the card, Fire. */
  function aimSync() {
    var entry = st.entries[0], a = entry.aim, at = aimOf(0);
    // The slope as text, in simplest form, so the result and the notes can show it.
    entry.slope = !at ? '' : at.slope.undef ? 'undefined' : at.slope.d === 1 ? String(at.slope.n) : at.slope.n + '/' + at.slope.d;
    board.setAimState({ rise: a.rise, run: a.run, step: aimStep() });
    updateAim();
    renderCard(); renderFire(); scheduleFit();
  }
  /* A new try: the last shot's marks and its note have had their say. */
  function aimFresh() {
    var leg = st.legs[0];
    if (leg.state !== 'open') { leg.state = 'open'; leg.marks = {}; }
    leg.msg = null;
  }
  /* Set a step again. Setting the rise again takes the run with it: the order is the point. */
  function aimReopen(step) {
    var a = st.entries[0].aim;
    a.run = null; a.runSet = false;
    if (step === 'rise') { a.rise = null; a.riseSet = false; }
    aimFresh();
  }
  /* The number under the finger (or the arrow keys) for the step that is open: how far
     from the laser, kept on the grid. It is not set until the drag ends. */
  function aimMove(value) {
    var step = aimStep();
    if (step === 'done') return;
    var a = st.entries[0].aim, p = st.puzzle, L = p.nodes[0], base = step === 'rise' ? L.y : L.x;
    value = Math.max(p.min - base, Math.min(p.max - base, value));
    if (value !== (a[step] === null ? 0 : a[step])) Sound.play('click');
    a[step] = value;
    aimSync();
  }
  /* Letting go, Enter, or the step's button: the step is set, at 0 if nothing moved. */
  function aimCommit(fromKeys) {
    var step = aimStep();
    if (step === 'done') return;
    var a = st.entries[0].aim, L = st.puzzle.nodes[0];
    if (a[step] === null) a[step] = 0;
    a[step + 'Set'] = true;
    Sound.play('tick');
    aimSync();
    if (complete(0)) Sound.play('arm');
    if (step === 'rise') {
      announce('Rise set: ' + aimWord('rise', a.rise) + '. ' + saySub(L.y + a.rise, L.y) + ' is ' + sayNum(a.rise) + '. Step 2, the run: drag left or right.');
      if (fromKeys) $('aimRunBtn').focus({ preventScroll: true });
      return;
    }
    var at = aimOf(0);
    if (!at) { announce('Run set: no run. A rise of 0 and a run of 0 go nowhere. Set them again, the rise first.'); if (fromKeys) $('aimRiseBtn').focus({ preventScroll: true }); return; }
    announce('Run set: ' + aimWord('run', a.run) + '. m equals ' + saySub(at.y2, at.y1) + ', over ' + saySub(at.x2, at.x1) +
      ', ' + $('aimChain').getAttribute('aria-label') + '. Ready to fire.');
    if (fromKeys) $('fireBtn').focus({ preventScroll: true });
  }
  board.onAim(function (o) {
    if (!A() || st.phase !== 'aim') return;
    var a = st.entries[0].aim;
    if (o.phase === 'start') {               // a press on the grid: both set already means a new try
      if (aimStep() === 'done') aimReopen('rise');
      aimFresh();
      aimMove(0);
    } else if (o.phase === 'move') aimMove(o.value);
    else if (o.phase === 'end') aimCommit(false);
    else if (aimStep() !== 'done') { a[aimStep()] = null; aimSync(); }     // the drag was taken away: not set
  });
  $('aimRiseBtn').addEventListener('click', function () {
    if (!A() || st.phase !== 'aim') return;
    if (aimStep() === 'rise') { aimCommit(true); return; }
    aimReopen('rise'); Sound.play('tick'); aimSync();
    announce('Step 1, the rise: drag up or down.');
  });
  $('aimRunBtn').addEventListener('click', function () {
    if (!A() || st.phase !== 'aim') return;
    var step = aimStep();
    if (step === 'run') { aimCommit(true); return; }
    if (step === 'rise') { Sound.play('nudge'); announce('The rise comes first. Set the rise, then the run.'); return; }
    aimReopen('run'); Sound.play('tick'); aimSync();
    announce('Step 2, the run: drag left or right.');
  });
  /* The keyboard's way: up and down change the rise, Enter sets it; then left and right
     change the run, and Enter sets that. The other pair of arrows does nothing in a step. */
  document.addEventListener('keydown', function (ev) {
    if (!A() || st.phase !== 'aim' || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    var tag = ev.target && ev.target.tagName, step = aimStep();
    if (document.querySelector('dialog[open]')) return;
    if (ev.key === 'Enter') {                // off a button or a link, Enter sets the open step
      if (step === 'done' || tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'SUMMARY' || (tag === 'INPUT' && !ev.target.readOnly)) return;
      ev.preventDefault();
      aimCommit(true);
      return;
    }
    var move = { ArrowLeft: ['run', -1], ArrowRight: ['run', 1], ArrowUp: ['rise', 1], ArrowDown: ['rise', -1] }[ev.key];
    if (!move) return;
    if (tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'INPUT' && !ev.target.readOnly)) return;
    ev.preventDefault();
    if (step === 'done') { announce('The rise and the run are both set. Press Step 1 to set them again.'); return; }
    if (move[0] !== step) { announce(step === 'rise' ? 'The rise comes first: up or down.' : 'Now the run: left or right.'); return; }
    aimFresh();
    var a = st.entries[0].aim;
    aimMove((a[step] === null ? 0 : a[step]) + move[1]);
    announce((step === 'rise' ? 'Rise ' : 'Run ') + sayNum(st.entries[0].aim[step]) + '.');
  });

  /* The message goes away when the student says so, or starts typing again. Choosing the
     leg's tab brings it back. */
  function closeMessage() {
    if (!st.msgOpen) return;
    st.msgOpen = false;
    $('legMsg').classList.add('closed');
    $('aim').classList.remove('msg-up');
    scheduleFit();
  }
  $('msgHide').addEventListener('click', function () {
    closeMessage();
    if (mayFocusBox() && st.phase === 'aim') focusField(st.lastField, true);
  });
  Object.keys(inputs).forEach(function (f) {
    inputs[f].addEventListener('pointerdown', closeMessage);
    inputs[f].addEventListener('keydown', function (ev) { if (ev.key.length === 1 || ev.key === 'Backspace') closeMessage(); });
  });

  $('undefBtn').addEventListener('click', function () {
    if (locked(st.active)) return;
    var sl = P.parseSlope(st.entries[st.active].slope);
    onInput('slope', sl && sl.undef && !sl.overZero ? '' : 'undefined');
    st.lastField = 'slope';
    Sound.play('tick');
  });

  /* ── the number pad ──────────────────────────────────────────────────── */

  function buildKeypad() {
    var host = $('keypad');
    var keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '-', '0', '/'];
    keys.forEach(function (k) { host.appendChild(padKey(k, k === '-' ? '\u2212' : k, k === '-' ? 'minus' : k === '/' ? 'fraction bar' : k)); });
    host.appendChild(padKey('back', '\u232b', 'delete'));
    host.appendChild(padKey('undefined', 'undefined', 'undefined'));
    host.appendChild(padKey('next', 'Next \u25b8', 'next box'));
  }
  function padKey(key, text, label) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'key key-' + (key.length > 1 ? key : 'n');
    b.setAttribute('data-key', key);
    b.setAttribute('aria-label', label);
    b.textContent = text;
    // Keep focus in the box being typed into.
    b.addEventListener('pointerdown', function (ev) { ev.preventDefault(); });
    b.addEventListener('click', function () { padPress(key); });
    return b;
  }
  function padPress(key) {
    if (st.phase !== 'aim') return;
    closeMessage();
    if (key === 'next') { Sound.play('tick'); advance(); return; }
    if (locked(st.active)) return;
    var f = st.lastField || (M() ? 'rise' : 'y2'), box = inputs[f];
    var inFraction = slopeParts(st.entries[st.active].slope).frac;
    var typed = M_FIELDS.indexOf(f) >= 0 ? onMeasureInput : onInput;
    if (key === 'undefined') { onInput('slope', 'undefined'); st.lastField = 'slope'; }
    else if (key === '/') {
      if (f !== 'slope' || inFraction) return;         // only the slope takes a fraction bar, and only one
      box.value += '/';
      onInput('slope');
    }
    else if (key === 'back' && f === 'slopeD' && box.value === '') unsplitSlope();
    else {
      if (key === 'back') box.value = /[a-z]/i.test(box.value) ? '' : box.value.slice(0, -1);
      else box.value = (/[a-z]/i.test(box.value) ? '' : box.value) + key;
      typed(f);
    }
    Sound.play('tick');
    renderKeypadState();
  }
  function renderKeypadState() {
    var slash = $('keypad').querySelector('[data-key="/"]');
    if (!slash || !st.puzzle) return;
    var ok = st.lastField === 'slope' && !slopeParts(st.entries[st.active].slope).frac;
    slash.setAttribute('aria-disabled', String(!ok));
  }

  /* ── firing ──────────────────────────────────────────────────────────── */

  function nudgeFire(missing) {
    Sound.play('nudge');
    var btn = $('fireBtn');
    btn.classList.remove('shake');
    void btn.offsetWidth;                    // restart the animation
    if (!reduced()) btn.classList.add('shake');
    selectLeg(missing, false);
    if (A()) { announce('Not ready to fire. ' + (aimNeeds() || 'Set the rise, then the run.')); return; }
    if (blocked(missing)) {                  // Version B: the path itself has to change first
      ensureVisible($('legCard'));
      announce('Not ready to fire. Leg ' + (missing + 1) + ' runs into ' + blockerName(missing) + '. Move a mirror until the path is clear.');
      return;
    }
    if (needsForm(missing)) {                // all typed, but a slope is not in simplest form
      var note = askForm(missing);
      if (mayFocusBox()) focusField(slopeParts(st.entries[missing].slope).frac ? 'slopeD' : 'slope', true);
      ensureVisible($('legCard'));
      announce('Not ready to fire. ' + note.head + ' ' + note.body);
      return;
    }
    var empty = firstEmptyField(missing) || 'slope';
    if (!M() || mayFocusBox()) focusField(empty, true);
    ensureVisible($('legCard'));
    announce('Not ready to fire. Leg ' + (missing + 1) + ' ' + stillNeeds(missing) + '.');
  }

  function fire() {
    if (st.phase !== 'aim' || (B && !st.puzzle.ready)) return;
    if (st.placing >= 0) stopPlacing();
    var missing = firstIncomplete(0);
    if (missing >= 0) { nudgeFire(missing); return; }

    st.phase = 'firing';
    st.shots++;
    var pointed = A() ? aimOf(0) : null;     // Level 1: the beam goes the way it was pointed
    var steps = pointed ? P.aimPlan(st.puzzle, pointed.run, pointed.rise, board.edge()) : P.shotPlan(st.puzzle, st.entries, board.edge());
    hideBanner();
    renderHud(); renderTray(); renderCard(); renderFire();
    ensureVisible($('boardWrap'));

    // The sound of a shot: a surge as the laser fires, a sizzle while the beam is in the
    // air, a tinkle at each mirror. With reduced motion the board shows the whole path at
    // once, so the same sounds are played in order over about a second instead.
    var quick = reduced(), rung = 0;
    function after() { return 0.5 + rung * 0.1; }
    board.fire(steps, {
      onCharge: function () { Sound.play('surge'); },
      onLaunch: function () {
        if (quick) { Sound.play('surge'); Sound.play('fizz', null, 0.4); }
        else Sound.sizzle(true);
      },
      onBounce: function (i) {
        Sound.play('tinkle', i, quick ? after() : 0);
        rung++;
        st.legs[i].state = 'hit';            // the tab turns green as the mirror rings
        renderChips();
      },
      onTarget: function () { Sound.sizzle(false); Sound.play('hit', null, quick ? after() : 0); },
      onMiss: function () { Sound.sizzle(false); Sound.play('miss', null, quick ? after() : 0); },
      onDone: function () { Sound.sizzle(false); resolve(steps); }
    });
  }

  function resolve(steps) {
    var n = st.puzzle.legs.length;
    var last = steps[steps.length - 1];
    var won = last.outcome === 'hit' && last.leg === n - 1;
    var slips = 0;

    st.msgOpen = true;
    steps.forEach(function (step) {
      var i = step.leg, leg = st.legs[i], d = diag(i), e = ends(i);
      if (step.outcome === 'hit') {
        if (d.formula.ok) {
          leg.state = 'hit'; leg.marks = {};
          leg.msg = { tone: 'good', head: 'Leg ' + (i + 1) + ' hit ' + e.to.name + '.', body: 'Locked in.', lock: st.entries[i].slope };
        } else {
          slips++;
          leg.state = 'slip'; leg.marks = copy(d.formula.marks);
          leg.msg = {
            tone: 'warn', head: 'Leg ' + (i + 1) + (M() ? ' hit, but check the rise and run.' : ' hit, but check the formula.'),
            body: 'Your slope is right. ' + FORMULA_FIX[d.formula.code]
          };
        }
        return;
      }
      leg.state = 'miss';
      leg.misses++;
      leg.marks = d.formula.ok ? { slope: true } : copy(d.formula.marks);
      var head;
      if (step.outcome === 'blocked') {
        head = 'Leg ' + (i + 1) + ' ran into ' + st.puzzle.nodes[step.blocker].name + ' instead of ' + e.to.name + '.';
      } else if (step.outcome === 'wall') {
        head = (step.near ? 'So close! ' : '') + 'Leg ' + (i + 1) + ' hit a wall before it reached ' + e.to.name + '.';
      } else {
        head = (step.near ? 'So close! ' : '') + 'Leg ' + (i + 1) + (step.near ? ' just missed ' : ' missed ') + e.to.name + '.';
      }
      leg.msg = { tone: 'miss', head: head, body: aimNote(i, d.slope) + ' ' + fixNote(d, i), near: !!step.near, short: aimNote(i, d.slope) };
      if (A()) {                             // Level 1: nothing was typed, so the fix is on the grid
        leg.marks = {};
        var back = d.slopeOk;                // the right slope, pointed the wrong way
        leg.msg.short = back ? 'The slope is right, but the laser is pointed away from the Target.' : aimNote(i, d.slope);
        leg.msg.body = leg.msg.short + ' Set the rise and then the run again, so the dotted line runs through the Target, and fire again.';
      }
      if (step.aimed) {                      // the slope was right; the way was not clear
        leg.marks = {};
        leg.msg.body = 'Your slope is right, but the way is not clear. Move a mirror.';
      }
    });

    if (won) win(slips); else miss(last);
  }
  function copy(o) { var out = {}; for (var k in o) out[k] = o[k]; return out; }

  function miss(step) {
    var i = step.leg, leg = st.legs[i], lv = level();
    st.phase = 'aim';
    if (st.shots === 1 && lv.streak) { lv.streak = 0; saveProgress(); }
    showBanner('miss', leg.msg.near ? 'So close!' : 'Missed', A() ? 'Point it again and fire' : 'Leg ' + (i + 1) + ': fix it and fire again');
    selectLeg(i, false);
    renderAll();
    var marked = leg.marks.measure ? 'rise' : FIELDS.filter(function (f) { return leg.marks[f]; })[0] || 'slope';
    if (!A()) focusField(marked);
    describeBoard('Last shot: ' + leg.msg.head);
    announce(leg.msg.head + ' ' + leg.msg.body + (A() ? '' : ' Everything you typed is still here. Fix leg ' + (i + 1) + ' and fire again.'));
    window.setTimeout(function () { if (st.phase === 'aim') ensureVisible($('legCard')); }, reduced() ? 0 : 900);
  }

  function win(slips) {
    var lv = level(), n = st.puzzle.legs.length;
    var stars = st.shots === 1 ? 3 : st.shots === 2 ? 2 : 1;
    if (slips && stars > 2) stars = 2;
    st.phase = 'won';
    st.wonAt = Date.now();
    lv.hits++;
    lv.stars += stars;
    if (stars === 3) { lv.streak++; if (lv.streak > lv.best) lv.best = lv.streak; }
    else lv.streak = 0;
    saveProgress();

    // Version B: the second hit on a stage opens the next one, and offers to go there.
    var nextId = LEVEL_IDS[LEVEL_IDS.indexOf(st.level) + 1];
    st.goNext = B && nextId && lv.hits === P.UNLOCK_HITS ? nextId : 0;
    var opened = st.goNext && !settings.unlock ? levelInfo(nextId).label + ' is open.' : '';
    var toGo = B && nextId && !settings.unlock && lv.hits < P.UNLOCK_HITS
      ? 'One more hit opens ' + levelInfo(nextId).label + '.' : '';
    $('nextBtn').querySelector('.fire-label').textContent = st.goNext ? 'On to ' + levelInfo(nextId).label : 'Next puzzle';

    var note;
    if (stars === 3 && A()) note = 'First shot. The slope of your beam is worked out below.';
    else if (stars === 3) note = M() ? 'First shot, and every rise and run was measured right.' : 'First shot, and every formula was set up correctly.';
    else if (slips) note = M() ? 'The beam hit, but a rise or a run was off. Look for the note below.' : 'The beam hit, but a formula box was off. Look for the note below.';
    else if (st.shots === 2) note = 'Hit on your second shot.';
    else note = 'Hit on shot ' + st.shots + '. Every miss was something you fixed.';

    $('resultH').textContent = 'Target hit!';
    var starEl = $('resultStars');
    starEl.textContent = '';
    starEl.setAttribute('aria-label', stars + ' of 3 stars');
    for (var s = 0; s < 3; s++) {
      var span = document.createElement('span');
      span.className = 'star' + (s < stars ? ' on' : '');
      span.setAttribute('aria-hidden', 'true');
      span.textContent = s < stars ? '\u2605' : '\u2606';
      starEl.appendChild(span);
    }
    if (opened || toGo) note += ' ' + (opened || toGo);
    $('resultNote').textContent = note;

    var host = $('resultList');
    host.textContent = '';
    for (var i = 0; i < n; i++) {
      var d = diag(i), e = ends(i), li = document.createElement('li');
      li.style.setProperty('--leg', board.legColor(i));
      var head = document.createElement('span');
      head.className = 'worked-h';
      head.textContent = 'Leg ' + (i + 1) + ': ' + e.from.name + ' to ' + e.to.name;
      var line = document.createElement('span');
      line.className = 'worked-m';
      showWorked(line, worked(i, d));
      li.appendChild(head); li.appendChild(line);
      if (!d.formula.ok) {
        var slip = document.createElement('span');
        slip.className = 'worked-slip';
        slip.textContent = 'Your boxes had a slip. ' + FORMULA_FIX[d.formula.code] + ' The line above shows it set up correctly.';
        li.appendChild(slip);
      }
      host.appendChild(li);
    }

    // Stacked under the grid, the result takes the formula's place at the same height,
    // so the grid does not change size in the middle of the celebration.
    $('aim').style.minHeight = document.documentElement.classList.contains('stacked') ? $('aim').offsetHeight + 'px' : '';
    refreshSight();
    showBanner('win', 'Target hit!', opened ? levelInfo(nextId).label + ' unlocked!' : '', stars);
    selectLeg(0, false);                     // the result opens on leg 1's rise and run
    renderAll();
    describeBoard('The beam hit the target.');
    announce('Target hit! ' + stars + ' of 3 stars. ' + note);
    $('nextBtn').focus({ preventScroll: true });
    window.setTimeout(function () { if (st.phase === 'won') ensureVisible($('result')); }, reduced() ? 0 : 1300);
  }

  /* ── a new puzzle ────────────────────────────────────────────────────── */

  function newPuzzle(focus) {
    var seen = 0;
    LEVEL_IDS.forEach(function (id) { seen += progress.levels[id].hits; });
    // The very first puzzle a student meets has no zero or undefined slope in it.
    var gentle = seen === 0 && st.level <= 1 ? { special: 'none' } : null;
    st.puzzle = B ? P.generateB(st.level, Math.random, gentle) : P.generate(st.level, Math.random, gentle);
    resetLegs();
    st.active = 0; st.shots = 0; st.phase = 'aim'; st.lastField = M() ? 'rise' : 'y2';
    st.placing = -1; st.cursor = null; st.goNext = 0;
    $('aim').style.minHeight = '';
    st.msgOpen = true;
    hideBanner();
    board.setPuzzle(st.puzzle);
    board.setMeasure(M());
    board.setAimTool(A());
    board.setShowCoords((settings.coords || A()) && !M());     // measuring is counting squares, not reading coordinates
    board.setPlacing(false);
    if (A()) board.setAimState({ rise: null, run: null, step: 'rise' });
    if (B && !st.puzzle.ready) { st.placing = 0; board.setPlacing(true); }   // straight to placing Mirror A
    refreshSight();

    setMission();
    renderAll();
    describeBoard('');
    if (focus) {
      announce('New puzzle. ' + $('mission').textContent);
      if (B && !st.puzzle.ready) $('trayList').children[0].focus({ preventScroll: true });
      else if (A()) $('aimRiseBtn').focus({ preventScroll: true });
      else focusField(M() ? 'rise' : 'y2');
    }
  }

  function blankEntry() { return { y2: '', y1: '', x2: '', x1: '', slope: '', rise: '', run: '', seg: null, aim: { rise: null, run: null, riseSet: false, runSet: false } }; }
  function blankLeg() { return { state: 'open', misses: 0, marks: {}, msg: null, work: false }; }
  function resetLegs() {
    st.entries = st.puzzle.legs.map(blankEntry);
    st.legs = st.puzzle.legs.map(blankLeg);
  }

  function setMission() {
    var p = st.puzzle, text;
    if (A()) text = 'Point the laser at the Target in two drags on the grid: first the rise, up or down, then the run, left or right. Then fire.';
    else if (M()) {
      text = p.legs.length === 1
        ? 'Measure the rise and the run from the Laser to the Target, type the slope in simplest form, then fire.'
        : 'Measure the rise and the run of each leg, type each slope in simplest form, then fire.';
    }
    else if (B && !p.need) text = 'No mirrors needed. Aim the laser straight at the Target.';
    else if (B && !p.ready) {
      text = (p.walls.length === 1 ? 'A wall blocks' : 'Walls block') + ' the straight shot. Place ' +
        (p.need === 1 ? 'a mirror' : p.need + ' mirrors') + ' so the beam can bounce its way to the Target.';
    } else {
      var mirrors = p.nodes.filter(function (n) { return n.kind === 'mirror'; }).map(function (n) { return n.name; });
      text = 'Bounce the beam off ' + list(mirrors) + ', then hit the Target.';
    }
    $('mission').textContent = text;
  }

  /* ── Version B: stages, and mirrors the student places ───────────────── */

  function unlocked(id) {
    var k = LEVEL_IDS.indexOf(id);
    if (!B || k <= 0 || settings.unlock || progress.levels[LEVEL_IDS[k - 1]].hits >= P.UNLOCK_HITS) return true;
    // A stage already played stays open, whatever has been added in front of it since.
    return LEVEL_IDS.slice(k).some(function (later) { return progress.levels[later].hits > 0; });
  }

  function buildStages() {
    var host = $('levelBtns');
    $('levelsH').textContent = 'Stage';
    host.textContent = '';
    LEVELS.forEach(function (L) {
      var b = el('button', 'lvl');
      b.type = 'button';
      b.setAttribute('data-level', L.id);
      b.appendChild(el('span', 'lvl-n', L.label));
      b.appendChild(el('span', 'lvl-d', L.detail));
      host.appendChild(b);
    });
    document.title = 'Slope Laser, Version B \u2014 Dr. Cole\u2019s Math Lab';
  }

  function letter(k) { return String.fromCharCode(65 + k); }
  function same(a, b) { return a.x === b.x && a.y === b.y; }
  function mirrorsNow() {
    return st.puzzle.nodes.slice(1, -1).map(function (n) { return { x: n.x, y: n.y }; });
  }
  /* The path as it would be with mirror k on grid point c. */
  function pathWith(k, c) {
    var m = mirrorsNow();
    if (k < m.length) m[k] = c; else m.push(c);
    return [st.puzzle.laser].concat(m, [st.puzzle.target]);
  }
  /* A mirror cannot share a point with the laser, the target or another mirror. */
  function cellFree(c, k) {
    if (same(c, st.puzzle.laser) || same(c, st.puzzle.target)) return false;
    return !mirrorsNow().some(function (m, j) { return j !== k && same(m, c); });
  }

  /* Work out which legs are clear, and hand the board its dotted sight lines: the
     real path, or the path as it would be while a mirror is being tried somewhere. */
  function refreshSight() {
    if (!B) return;
    var p = st.puzzle, pts = p.nodes, k = st.placing, trying = false;
    st.sight = P.sight(p, p.nodes);
    var s = st.sight;
    if (k >= 0 && st.cursor && cellFree(st.cursor, k)) { pts = pathWith(k, st.cursor); s = P.sight(p, pts); trying = true; }
    board.setSight(p.need && st.phase !== 'won' ? s.map(function (w, i) {
      return {
        ax: pts[i].x, ay: pts[i].y, bx: pts[i + 1].x, by: pts[i + 1].y,
        hit: w.clear ? null : w.hit, color: board.legColor(i), preview: trying
      };
    }) : []);
    board.setCursor(k >= 0 && st.cursor ? { x: st.cursor.x, y: st.cursor.y, ok: cellFree(st.cursor, k) } : null);
  }

  function renderTray() {
    var tray = $('tray');
    var show = B && st.puzzle.need > 0 && st.phase !== 'won';
    tray.hidden = !show;
    if (!show) return;
    var host = $('trayList'), need = st.puzzle.need, m = mirrorsNow(), i;
    tray.classList.toggle('many', need > 2);
    tray.classList.toggle('idle', st.placing < 0);
    if (host.children.length !== need) {
      host.textContent = '';
      for (i = 0; i < need; i++) {
        var b = el('button', 'btn mirror-btn');
        b.type = 'button';
        b.setAttribute('data-mirror', i);
        b.setAttribute('aria-describedby', 'trayHint');
        var name = el('span', 'mirror-n');
        name.appendChild(el('span', 'mirror-word', 'Mirror '));
        name.appendChild(document.createTextNode(letter(i)));
        b.appendChild(name);
        b.appendChild(document.createTextNode(' '));      // so it is read "Mirror A, place it", not run together
        b.appendChild(el('span', 'mirror-at'));
        host.appendChild(b);
      }
    }
    for (i = 0; i < need; i++) {
      var btn = host.children[i], placed = i < m.length, on = st.placing === i;
      btn.setAttribute('aria-pressed', String(on));
      btn.disabled = i > m.length || st.phase !== 'aim';
      btn.children[1].textContent = placed ? (settings.coords ? coordText(m[i]) : 'placed') : on ? 'place it' : 'not placed';
    }
    var hint;
    if (st.placing >= 0) {
      hint = (st.placing < m.length ? 'Moving' : 'Placing') + ' Mirror ' + letter(st.placing) +
        ': choose a grid point. With a keyboard, the arrow keys move it and Enter sets it down.';
    } else hint = 'To move a mirror, choose it here, then choose a new grid point.';
    $('trayHint').textContent = hint;
  }

  function startPlacing(k) {
    if (st.phase !== 'aim' || k > mirrorsNow().length) return;
    st.placing = k; st.cursor = null;
    board.setPlacing(true);
    refreshSight(); renderTray();
  }
  function stopPlacing() {
    if (!st.puzzle.ready) return;            // the first mirrors have to go somewhere
    st.placing = -1; st.cursor = null;
    board.setPlacing(false);
    refreshSight(); renderTray();
  }

  /* What a spot would do to the two legs that meet at it, in words. */
  function spotNote(k, c) {
    if (!cellFree(c, k)) return 'Taken.';
    var pts = pathWith(k, c), s = P.sight(st.puzzle, pts);
    var before = k === 0 ? 'the laser' : 'Mirror ' + letter(k - 1);
    var after = k + 2 === pts.length - 1 ? 'the target' : 'Mirror ' + letter(k + 1);
    return 'From ' + before + ': ' + (s[k].clear ? 'clear' : 'blocked') + '. To ' + after + ': ' + (s[k + 1].clear ? 'clear' : 'blocked') + '.';
  }

  /* Somewhere sensible to start the keyboard cursor: where the mirror is, or halfway
     between its neighbours. */
  function startSpot(k) {
    var m = mirrorsNow(), p = st.puzzle;
    if (k < m.length) return m[k];
    var a = k === 0 ? p.laser : m[k - 1], b = p.target;
    return { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) };
  }
  function moveCursor(dx, dy) {
    var p = st.puzzle, c = st.cursor || startSpot(st.placing);
    if (st.cursor) c = { x: Math.max(p.min, Math.min(p.max, c.x + dx)), y: Math.max(p.min, Math.min(p.max, c.y + dy)) };
    st.cursor = c;
    refreshSight();
    announce(sayNum(c.x) + ', ' + sayNum(c.y) + '. ' + spotNote(st.placing, c));
  }

  function placeMirror(c) {
    var k = st.placing, p = st.puzzle;
    if (k < 0 || st.phase !== 'aim') return;
    if (!cellFree(c, k)) {
      Sound.play('nudge');
      announce('That point is taken. Choose another grid point.');
      return;
    }
    var m = mirrorsNow(), wasReady = p.ready, fromKeys = !!st.cursor;
    if (k < m.length && same(m[k], c)) { stopPlacing(); return; }   // set back down where it was
    if (k < m.length) m[k] = c; else m.push(c);
    P.setMirrors(p, m);
    // Only the legs that touch this mirror have changed. Everything else typed stays.
    if (wasReady) [k, k + 1].forEach(function (i) { st.entries[i] = blankEntry(); st.legs[i] = blankLeg(); });
    else resetLegs();

    board.setPuzzle(p);
    board.pop(c.x, c.y);
    Sound.play('tinkle', k);
    if (p.ready) { st.placing = -1; st.cursor = null; board.setPlacing(false); }
    else { st.placing = m.length; st.cursor = null; }
    refreshSight();
    setMission();

    var cut = -1, open = -1;
    st.sight.forEach(function (w, i) {
      if (!w.clear && cut < 0) cut = i;
      if (w.clear && open < 0 && !complete(i)) open = i;
    });
    st.active = Math.min(st.active, p.legs.length - 1);
    if (p.ready) selectLeg(cut >= 0 ? cut : open >= 0 ? open : 0, false);
    renderAll();
    updateAim();
    describeBoard('');

    var said = 'Mirror ' + letter(k) + ' is at ' + sayNum(c.x) + ', ' + sayNum(c.y) + '. ';
    if (!p.ready) said += 'Now place Mirror ' + letter(m.length) + '.';
    else if (cut >= 0) said += 'Leg ' + (cut + 1) + ' runs into ' + blockerName(cut) + '. Move a mirror until the path is clear.';
    else said += 'The path is clear. Fill in the slope formula for each leg.';
    announce(said);

    if (!p.ready) { if (fromKeys) $('trayList').children[st.placing].focus({ preventScroll: true }); }
    else if (cut < 0 && (fromKeys || mayFocusBox())) focusField(firstEmptyField(st.active) || 'slope', fromKeys);
  }

  $('trayList').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('.mirror-btn') : null;
    if (!b || b.disabled) return;
    var k = Number(b.getAttribute('data-mirror'));
    Sound.play('tick');
    if (st.placing === k) stopPlacing(); else startPlacing(k);
  });
  $('trayList').addEventListener('keydown', function (ev) {
    var b = ev.target.closest ? ev.target.closest('.mirror-btn') : null;
    if (!b || b.disabled) return;
    var k = Number(b.getAttribute('data-mirror'));
    var step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[ev.key];
    if (step) {
      ev.preventDefault();
      if (st.placing !== k) startPlacing(k);
      moveCursor(step[0], step[1]);
    } else if ((ev.key === 'Enter' || ev.key === ' ') && st.placing === k) {
      ev.preventDefault();                   // Enter sets it down; the first Enter brings up the cursor
      if (st.cursor) placeMirror(st.cursor); else moveCursor(0, 0);
    } else if (ev.key === 'Escape' && st.placing === k && st.puzzle.ready) {
      ev.preventDefault();
      stopPlacing();
    }
  });
  board.onCell(placeMirror);
  board.onHover(function (c) {
    if (st.placing < 0) return;
    st.cursor = c;
    refreshSight();
  });

  /* ── settings ────────────────────────────────────────────────────────── */

  function applySettings() {
    Sound.setEnabled(settings.sound);
    document.documentElement.classList.toggle('large', settings.large);
    board.setLarge(settings.large);
    $('largeBtn').setAttribute('aria-pressed', String(settings.large));
    $('largeBtnState').textContent = settings.large ? 'On' : 'Off';
    $('setLarge').checked = settings.large;
    board.setReduced(reduced());
    board.setShowCoords((settings.coords || A()) && !M());
    document.documentElement.classList.toggle('reduced', reduced());
    document.documentElement.classList.toggle('pad-on', keypadOn());
    $('setSound').checked = settings.sound;
    $('setMotion').checked = reduced();
    $('setCoords').checked = settings.coords;
    $('setKeypad').checked = keypadOn();
    $('setUnlock').checked = settings.unlock;
    if (st.puzzle) { renderHud(); renderTray(); renderChips(); renderCard(); renderPanels(); renderPoints(); }
    scheduleFit();
  }
  function bindSetting(id, key) {
    $(id).addEventListener('change', function () {
      settings[key] = this.checked;
      Store.saveSettings(settings);
      applySettings();
    });
  }
  bindSetting('setSound', 'sound');
  bindSetting('setMotion', 'motion');
  bindSetting('setCoords', 'coords');
  bindSetting('setKeypad', 'keypad');
  bindSetting('setUnlock', 'unlock');
  bindSetting('setLarge', 'large');
  $('largeBtn').addEventListener('click', function () {
    settings.large = !settings.large;
    Store.saveSettings(settings);
    applySettings();
    Sound.play('tick');
    announce('Large text ' + (settings.large ? 'on. Every word and number is at least 18 point.' : 'off.'));
  });

  /* ── dialogs ─────────────────────────────────────────────────────────── */

  function openDialog(dlg) {
    Sound.play('tick');
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function closeDialog(dlg) {
    if (!dlg.open && !dlg.hasAttribute('open')) return;
    if (dlg.close) dlg.close(); else { dlg.removeAttribute('open'); if (dlg.id === 'menuDlg') $('menuBtn').setAttribute('aria-expanded', 'false'); }
  }
  Array.prototype.forEach.call(document.querySelectorAll('dialog'), function (dlg) {
    dlg.addEventListener('click', function (ev) {
      if (ev.target === dlg || ev.target.hasAttribute('data-close')) closeDialog(dlg);
    });
  });
  /* The menu (the button in the top right corner): Large text, the levels, How to play
     and Settings. Choosing a level, or one of the two pages, closes it. */
  $('menuBtn').addEventListener('click', function () {
    $('menuNote').hidden = true;
    openDialog($('menuDlg'));
    $('menuBtn').setAttribute('aria-expanded', 'true');
  });
  $('menuDlg').addEventListener('close', function () { $('menuBtn').setAttribute('aria-expanded', 'false'); });
  $('howBtn').addEventListener('click', function () { closeDialog($('menuDlg')); openDialog($('howDlg')); });
  $('settingsBtn').addEventListener('click', function () { closeDialog($('menuDlg')); openDialog($('settingsDlg')); });

  /* ── buttons ─────────────────────────────────────────────────────────── */

  $('fireBtn').addEventListener('click', fire);
  $('newBtn').addEventListener('click', function () { Sound.play('tick'); newPuzzle(true); });
  $('nextBtn').addEventListener('click', function () {
    if (Date.now() - st.wonAt < 500) return;   // a second Enter meant for Fire must not skip the result
    Sound.play('tick');
    if (st.goNext) { st.level = progress.level = st.goNext; saveProgress(); }
    newPuzzle(true);
  });
  $('workBtn').addEventListener('click', function () {
    st.legs[st.active].work = true;
    board.setReview(st.active);
    renderMessage();
    announce('The work for leg ' + (st.active + 1) + ': ' + worked(st.active, null).say + '. Type it into the boxes.');
  });
  $('legChips').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('.chip') : null;
    if (!b) return;
    Sound.play('tick');
    selectLeg(Number(b.getAttribute('data-leg')), st.phase === 'aim');
  });
  $('levelBtns').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('.lvl') : null;
    if (!b) return;
    var id = Number(b.getAttribute('data-level'));
    if (id === st.level) { closeDialog($('menuDlg')); return; }
    if (!unlocked(id)) {                     // Version B
      var before = levelInfo(LEVEL_IDS[LEVEL_IDS.indexOf(id) - 1]);
      Sound.play('nudge');
      // Said in the menu itself (a status line there is read out), since the menu is open.
      $('menuNote').textContent = levelInfo(id).label + ' is locked. Hit the target ' + P.UNLOCK_HITS + ' times on ' + before.label + ' to open it.';
      $('menuNote').hidden = false;
      return;
    }
    st.level = id;
    progress.level = id;
    saveProgress();
    Sound.play('tick');
    closeDialog($('menuDlg'));
    newPuzzle(false);
    announce(levelInfo(id).label + ', ' + levelInfo(id).detail + '. ' + $('mission').textContent);
  });
  board.onPick(function (node) {
    if (st.phase === 'firing') return;
    selectLeg(Math.min(node, st.puzzle.legs.length - 1), false);
  });

  /* ── start ───────────────────────────────────────────────────────────── */

  if (B) {
    buildStages();
    while (!unlocked(st.level)) st.level = LEVEL_IDS[LEVEL_IDS.indexOf(st.level) - 1];
  }
  buildKeypad();
  applySettings();
  newPuzzle(false);
  renderKeypadState();
  if (window.ResizeObserver) {
    new ResizeObserver(function () { board.resize(); }).observe($('boardWrap'));
    var watch = new ResizeObserver(scheduleFit);
    [$('aim'), document.querySelector('header.bar'), $('pointsList')].forEach(function (n) { if (n) watch.observe(n); });
  }
  window.addEventListener('resize', function () { board.resize(); scheduleFit(); });
  if (window.visualViewport && window.visualViewport.addEventListener) window.visualViewport.addEventListener('resize', scheduleFit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleFit);
  board.resize();
  fitScreen();

  /* The pre-quiz comes before any practice (Dr. Cole, 2026-12-22): offered each time the game
     opens until there is a pre-quiz score or a hit. pageshow, because Back from the quiz can
     bring this page out of the browser's cache with the old scores on it. */
  if (!B) {
    var showQuizScores = function () {
      var quiz = Store.loadQuiz();
      function put(id, r, none) { $(id).textContent = r ? 'Score: ' + r.right + ' of ' + r.total : none; }
      put('preState', quiz.pre, 'Before you practice');
      put('postState', quiz.post, 'Check yourself');
      if (quiz.pre) closeDialog($('preDlg'));
      return quiz;
    };
    window.addEventListener('pageshow', showQuizScores);
    if (!showQuizScores().pre && !Store.practiced()) openDialog($('preDlg'));
  }

  SL.App = { state: st, mode: MODE, board: board };   // for the browser tests only
})(window.SlopeLaser = window.SlopeLaser || {});
