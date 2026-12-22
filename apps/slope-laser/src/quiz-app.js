/*
 * quiz-app.js — the self-check quiz's page: one question at a time, then the score and a
 * worked solution for every question. quiz.html?quiz=pre is the pre-quiz, taken once, before
 * practice; quiz.html is the post-quiz. Both scores are kept in this browser (store.js) and
 * shown side by side. Nothing is sent anywhere.
 */
(function (SL) {
  'use strict';
  var P = SL.Puzzle, Q = SL.Quiz;
  function $(id) { return document.getElementById(id); }
  var settings = SL.Store.loadSettings();
  document.documentElement.classList.toggle('large', settings.large);

  var PRE = /[?&]quiz=pre(&|$)/.test(window.location.search);
  var NAME = PRE ? 'Pre-quiz' : 'Post-quiz';
  $('qTitle').textContent = NAME;
  document.title = NAME + ' \u2014 Slope Laser \u2014 Dr. Cole\u2019s Math Lab';
  var saved = SL.Store.loadQuiz();

  var questions = [], given = [], at = 0, warned = false;

  /* ── small pieces ─────────────────────────────────────────────────────── */
  function el(tag, cls, kids) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    [].concat(kids === undefined ? [] : kids).forEach(function (k) {
      n.appendChild(typeof k === 'object' ? k : document.createTextNode(k));
    });
    return n;
  }
  var num = P.fmtNum;
  function say(n) { return n < 0 ? 'negative ' + (-n) : String(n); }
  /* Stacked, never a slash, as in the game. */
  function frac(top, bottom, spoken, negative) {
    var f = el('span', 'sfrac', (negative ? [el('span', 'sfrac-sign', '\u2212')] : []).concat(
      el('span', 'sfrac-stack', [el('span', 'sfrac-n', top), el('span', 'sfrac-d', bottom)])));
    f.setAttribute('role', 'img');
    f.setAttribute('aria-label', spoken);
    return f;
  }
  function slopeEl(s) {
    if (s.undef || s.d === 1) return el('span', 'mono', P.fmtSlope(s));
    return frac(String(Math.abs(s.n)), String(s.d), P.saySlope(s), s.n < 0);
  }
  function setupEl(v) {
    function sub(a, b) { return '(' + num(a) + ') \u2212 (' + num(b) + ')'; }
    return frac(sub(v[0], v[1]), sub(v[2], v[3]),
      say(v[0]) + ' minus ' + say(v[1]) + ', over ' + say(v[2]) + ' minus ' + say(v[3]));
  }
  function coords(p) { return '(' + num(p.x) + ', ' + num(p.y) + ')'; }
  function choiceEl(c) {
    return c.setup ? setupEl(c.setup) : el('span', 'mono', 'rise ' + num(c.rise) + ', run ' + num(c.run));
  }
  /* What was typed. A decimal stays as typed; a fraction is stacked. */
  function givenEl(q, g) {
    if (Q.blank(g)) return el('span', '', 'No answer');
    if (q.input === 'choice') return choiceEl(q.choices[g]);
    var s = P.parseSlope(g);
    return s && String(g).indexOf('/') >= 0 ? slopeEl(s) : el('span', 'mono', String(g).trim().replace(/-/g, '\u2212'));
  }

  /* ── the grid ─────────────────────────────────────────────────────────── */
  function graph(q) {
    var NS = 'http://www.w3.org/2000/svg', U = 20, C = 180;
    // Large text on a phone: the grid is drawn small, so its labels are larger to stay 18 point.
    var big = settings.large && window.innerWidth < 700;
    function s(tag, at, text) {
      var n = document.createElementNS(NS, tag);
      Object.keys(at).forEach(function (k) { n.setAttribute(k, at[k]); });
      if (text) n.textContent = text;
      svg.appendChild(n);
      return n;
    }
    function X(x) { return C + x * U; }
    function Y(y) { return C - y * U; }
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 360 360');
    svg.setAttribute('class', big ? 'q-graph big' : 'q-graph');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Coordinate grid. ' + q.points.map(function (p) {
      return p.name + ' is at ' + say(p.x) + ', ' + say(p.y);
    }).join('. ') + '.');
    for (var i = -8; i <= 8; i++) {
      var cls = i === 0 ? 'axis' : 'grid';
      s('line', { x1: X(i), y1: Y(-8), x2: X(i), y2: Y(8), 'class': cls });
      s('line', { x1: X(-8), y1: Y(i), x2: X(8), y2: Y(i), 'class': cls });
    }
    q.points.forEach(function (p, k) {
      var n = q.points[k + 1];
      if (n) s('line', { x1: X(p.x), y1: Y(p.y), x2: X(n.x), y2: Y(n.y), 'class': k === q.leg ? 'beam on' : 'beam' });
    });
    q.points.forEach(function (p) { s('circle', { cx: X(p.x), cy: Y(p.y), r: 5, 'class': 'dot' }); });

    // Text goes on last, in front of the lines, and no two pieces overlap. The names are
    // placed first, clear of the numbers wherever they can be; a number that a name still
    // needs the room of is left out.
    var th = big ? 22 : 11, tw = big ? 16 : 7.5, nh = big ? 28 : 16, ticks = [], names = [];
    function hits(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
    for (i = -8; i <= 8; i += 2) {
      if (!i) continue;
      var w = num(i).length * tw, base = Y(0) + (big ? 24 : 14), side = Y(i) + (big ? 9 : 4);
      ticks.push({ t: num(i), x: X(i) - w / 2, y: base - th, w: w, h: th + 2, tx: X(i), ty: base, a: 'middle' });
      ticks.push({ t: num(i), x: X(0) - 5 - w, y: side - th, w: w, h: th + 2, tx: X(0) - 5, ty: side, a: 'end' });
    }
    q.points.forEach(function (p, k) {
      var w = p.name.length * (big ? 16.5 : 9.4) + (big ? 12 : 8), best = null, dx = 0, dy = 0;
      [q.points[k - 1], q.points[k + 1]].forEach(function (o) {   // away from the lines that meet here
        if (!o) return;
        var len = Math.hypot(o.x - p.x, o.y - p.y);
        dx -= (o.x - p.x) / len; dy += (o.y - p.y) / len;
      });
      for (var far = 0; far < 6; far++) for (var a = 0; a < 16; a++) {
        var turn = Math.ceil(a / 2) * Math.PI / 8 * (a % 2 ? 1 : -1), ang = Math.atan2(dy, dx) + turn;
        var cx = X(p.x) + Math.cos(ang) * (9 + w / 2 + far * 12), cy = Y(p.y) + Math.sin(ang) * (9 + nh / 2 + far * 12);
        var box = { x: Math.max(1, Math.min(359 - w, cx - w / 2)), y: Math.max(1, Math.min(359 - nh, cy - nh / 2)), w: w, h: nh };
        var cost = Math.abs(turn) * 4 + far * 14;
        names.forEach(function (n) { if (hits(box, n)) cost += 1000; });
        ticks.forEach(function (t) { if (hits(box, t)) cost += 40; });
        q.points.forEach(function (o, m) {
          if (hits(box, { x: X(o.x) - 6, y: Y(o.y) - 6, w: 12, h: 12 })) cost += 60;
          var n = q.points[m + 1];
          for (var f = 0; n && f <= 60; f++) {
            var lx = X(o.x + (n.x - o.x) * f / 60), ly = Y(o.y + (n.y - o.y) * f / 60);
            if (lx > box.x && lx < box.x + w && ly > box.y && ly < box.y + nh) { cost += 30; break; }
          }
        });
        if (!best || cost < best.cost) { best = box; best.cost = cost; }
      }
      best.name = p.name;
      names.push(best);
    });
    ticks.forEach(function (t) {
      if (names.some(function (n) { return hits(n, { x: t.x - 2, y: t.y - 2, w: t.w + 4, h: t.h + 4 }); })) return;
      s('text', { x: t.tx, y: t.ty, 'class': 'tick', 'text-anchor': t.a }, t.t);
    });
    names.forEach(function (n) {
      s('text', { x: n.x + n.w / 2, y: n.y + nh * 0.82, 'class': 'name', 'text-anchor': 'middle' }, n.name);
    });
    return svg;
  }

  /* ── one question ─────────────────────────────────────────────────────── */
  function named(p) { return p.name === 'Laser' || p.name === 'Target' ? 'the ' + p.name.toLowerCase() : p.name; }
  function prompt(q) {
    var a = named(q.from), b = named(q.to);
    if (q.type === 'riserun') return 'Going from ' + a + ' to ' + b + ', what are the rise and the run?';
    if (q.type === 'setup') return 'Which one is set up correctly to find the slope of the line through ' + a + ' ' + coords(q.from) + ' and ' + b + ' ' + coords(q.to) + '?';
    if (q.type === 'path') return 'The laser bounces off mirrors A and B. What is the slope of the bright leg, from ' + a + ' to ' + b + '?';
    if (q.graph) return 'What is the slope of the line from ' + a + ' to ' + b + '?';
    return 'What is the slope of the line through ' + a + ' ' + coords(q.from) + ' and ' + b + ' ' + coords(q.to) + '?';
  }

  function note(text) { $('qNote').textContent = text; }

  function preview() {
    var q = questions[at], out = $('qPreview'), s = P.parseSlope(given[at]);
    out.textContent = '';
    var m = q.input === 'slope' && s && String(given[at]).replace(/[\u2212\u2013\u2014]/g, '-').match(/^\s*([+-]?\d+)\s*\/\s*([+-]?\d+)\s*$/);
    if (m) {
      out.appendChild(document.createTextNode('Your answer: '));
      out.appendChild(frac(num(Number(m[1])), num(Number(m[2])), say(Number(m[1])) + ' over ' + say(Number(m[2]))));
    }
    $('qUndef').setAttribute('aria-pressed', String(!!(s && s.undef)));
  }

  function show(focus) {
    var q = questions[at];
    $('qCount').textContent = 'Question ' + (at + 1) + ' of ' + questions.length;
    $('qBar').value = at + 1;
    $('qPrompt').textContent = prompt(q);
    $('qFigure').textContent = '';
    $('qFigure').hidden = !q.graph;
    if (q.graph) $('qFigure').appendChild(graph(q));
    $('qTyped').hidden = q.input !== 'slope';
    $('qChoices').hidden = q.input !== 'choice';
    $('qInput').value = q.input === 'slope' ? given[at] || '' : '';
    var list = $('qChoiceList');
    list.textContent = '';
    (q.choices || []).forEach(function (c, i) {
      var r = el('input');
      r.type = 'radio'; r.name = 'choice'; r.value = i; r.checked = given[at] === i;
      r.addEventListener('change', function () { given[at] = i; warned = false; note(''); });
      list.appendChild(el('label', 'q-choice', [r, choiceEl(c)]));
    });
    $('qBack').disabled = at === 0;
    $('qNext').textContent = at === questions.length - 1 ? 'Finish and see my score' : 'Next question';
    warned = false;
    note('');
    preview();
    if (focus) { $('qPrompt').focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }

  function start(focus) {
    questions = Q.build();
    given = questions.map(function () { return null; });
    at = 0;
    $('results').hidden = true;
    $('quiz').hidden = false;
    show(focus);
  }

  function next() {
    var fix = Q.formNote(questions[at], given[at]);
    if (fix) { note(fix + ' This does not count against you.'); $('qInput').focus(); return; }
    if (at < questions.length - 1) { at++; show(true); return; }
    var empty = [];
    given.forEach(function (g, i) { if (Q.blank(g)) empty.push(i + 1); });
    if (empty.length && !warned) {
      warned = true;
      note('No answer yet for question' + (empty.length > 1 ? 's ' : ' ') + empty.join(', ') +
        '. Use Back to answer, or press Finish again to see your score.');
      return;
    }
    finish();
  }

  /* ── the score and the solutions ──────────────────────────────────────── */
  function count(n, plus, minus) { return n === 0 ? '0' : (n > 0 ? plus : minus) + ' ' + Math.abs(n); }
  function solution(q) {
    var box = el('div', 'q-work');
    if (q.graph) {
      box.appendChild(el('p', '', 'From ' + named(q.from) + ' ' + coords(q.from) + ' to ' + named(q.to) + ' ' + coords(q.to) +
        ': the rise is ' + count(q.rise, 'up', 'down') + ', and the run is ' + count(q.run, 'right', 'left') + '.'));
    }
    if (q.type === 'riserun') {
      box.appendChild(el('p', '', 'Up and right are positive; down and left are negative. So the rise is ' + num(q.rise) + ' and the run is ' + num(q.run) + '.'));
      return box;
    }
    if (q.type === 'setup') {
      box.appendChild(el('p', '', 'The y-values go on top and the x-values go underneath, with both starting from the same point.'));
    }
    var line = el('p', 'q-line', [el('i', '', 'm'), ' = ', setupEl([q.to.y, q.from.y, q.to.x, q.from.x]), ' = ',
      frac(num(q.rise), num(q.run), say(q.rise) + ' over ' + say(q.run))]);
    var same = !q.answer.undef && q.answer.d !== 1 && q.answer.n === q.rise && q.answer.d === q.run;
    if (!same && !q.answer.undef) { line.appendChild(document.createTextNode(' = ')); line.appendChild(slopeEl(q.answer)); }
    box.appendChild(line);
    if (q.answer.undef) box.appendChild(el('p', '', 'You cannot divide by 0, so the slope of a vertical line is undefined.'));
    else if (q.answer.n === 0) box.appendChild(el('p', '', 'There is no rise, so the slope of a horizontal line is 0.'));
    return box;
  }

  function finish() {
    var result = Q.tally(questions, given), list = $('rList');
    result.practiced = SL.Store.practiced();
    saved = SL.Store.loadQuiz();             // another tab may have saved since this one opened
    if (!PRE) saved.post = result;
    else if (!saved.pre) saved.pre = result; // the first pre-quiz is the one that counts
    SL.Store.saveQuiz(saved);
    list.textContent = '';
    questions.forEach(function (q, i) {
      var good = Q.grade(q, given[i]);
      var state = good ? '\u2713 Correct' : Q.blank(given[i]) ? 'No answer' : '\u2717 Not correct';
      var item = el('li', 'q-card ' + (good ? 'good' : 'miss'), [
        el('h3', '', ['Question ' + (i + 1) + ' ', el('span', 'q-state', state)]),
        el('p', 'q-ask', prompt(q))]);
      if (q.graph) item.appendChild(graph(q));
      item.appendChild(el('p', 'q-line', ['Your answer: ', givenEl(q, given[i])]));
      if (!good) {
        item.appendChild(el('p', 'q-line', ['Correct answer: ',
          q.input === 'choice' ? choiceEl(q.choices.filter(function (c) { return c.right; })[0]) : slopeEl(q.answer)]));
      }
      item.appendChild(el('h4', '', 'Solution'));
      item.appendChild(solution(q));
      list.appendChild(item);
    });
    showResults(NAME + ': you got ' + score(result), 'A worked solution for each question is below.');
  }

  function score(r) { return r.right + ' out of ' + r.total + ' (' + Math.round(100 * r.right / r.total) + '%)'; }

  /* The two scores side by side, by skill. */
  function showResults(title, text) {
    var rows = $('rRows'), pre = saved.pre, post = saved.post;
    rows.textContent = '';
    function row(cls, label, a, b) {
      var th = el('th', '', label);
      th.scope = 'row';
      rows.appendChild(el('tr', cls, [th, el('td', '', a), el('td', '', b)]));
    }
    Q.SKILLS.forEach(function (k) {
      function cell(r) { return r && r.skills[k.id] ? r.skills[k.id][0] + ' of ' + r.skills[k.id][1] : '\u2014'; }
      row('', k.label, cell(pre), cell(post));
    });
    row('total', 'Total', pre ? pre.right + ' of ' + pre.total : 'Not taken', post ? post.right + ' of ' + post.total : 'Not taken yet');
    if (pre && pre.practiced) text += ' The pre-quiz was taken after some practice in the game.';
    if (post) text += ' The post-quiz column is the latest try.';
    $('rNote').textContent = text;
    $('rScore').textContent = title;
    $('again').hidden = PRE && !post;
    $('quiz').hidden = true;
    $('results').hidden = false;
    $('rScore').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  $('qForm').addEventListener('submit', function (ev) { ev.preventDefault(); next(); });
  $('qBack').addEventListener('click', function () { if (at > 0) { at--; show(true); } });
  $('qInput').addEventListener('input', function () { given[at] = this.value; warned = false; note(''); preview(); });
  $('qUndef').addEventListener('click', function () {
    var on = this.getAttribute('aria-pressed') === 'true';
    given[at] = $('qInput').value = on ? '' : 'undefined';
    warned = false;
    note(''); preview();
  });
  $('again').addEventListener('click', function () {
    if (PRE) window.location.href = 'quiz.html'; else start(true);
  });
  $('clearBtn').addEventListener('click', function () {
    if (!window.confirm('Clear the pre-quiz and post-quiz scores in this browser? This cannot be undone.')) return;
    SL.Store.saveQuiz({ pre: null, post: null });
    window.location.href = 'quiz.html?quiz=pre';
  });
  if (PRE && saved.pre) showResults('Pre-quiz: you got ' + score(saved.pre), 'You have already taken the pre-quiz.');
  else start(false);
})(window.SlopeLaser);
