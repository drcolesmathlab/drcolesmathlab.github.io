/*
 * app.js — Slope Laser's screen: the leg tabs, the formula boxes, Fire, the result.
 *
 * The round goes: fill in the slope formula for every leg, then fire. The beam follows
 * the slopes as typed. If a leg misses, that leg opens with what went wrong and every
 * entry is kept, so the student fixes one thing and fires again. Nothing is ever lost
 * by being wrong; a miss only costs a star.
 */
(function (SL) {
  'use strict';

  var P = SL.Puzzle, Store = SL.Store, Sound = SL.Sound;
  function $(id) { return document.getElementById(id); }

  var LEVEL_IDS = P.LEVELS.map(function (l) { return l.id; });
  var FIELDS = ['y2', 'y1', 'x2', 'x1', 'slope'];
  // slope is the slope box (the top of the fraction once / is typed); slopeD is the
  // box that opens under it. Both feed the one entry, "n" or "n/d".
  var inputs = { y2: $('inY2'), y1: $('inY1'), x2: $('inX2'), x1: $('inX1'), slope: $('inSlope'), slopeD: $('inSlopeD') };

  var board = SL.Board.create($('board'));
  var progress = Store.loadProgress(LEVEL_IDS);
  var settings = Store.loadSettings();
  var motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var coarseQuery = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;

  var st = {
    level: progress.level, puzzle: null,
    entries: [],          // per leg: what is typed in each box
    legs: [],             // per leg: { state, misses, marks, msg, work }
    active: 0, shots: 0,
    phase: 'aim',         // 'aim' | 'firing' | 'won'
    lastField: 'y2', wonAt: 0, bannerTimer: 0, starTimers: []
  };

  function reduced() { return settings.motion === null ? !!(motionQuery && motionQuery.matches) : settings.motion; }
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
    'wrong-numbers': 'Check the highlighted boxes against the two points.'
  };

  /* What to look at next. One thing at a time: the formula first, then the arithmetic. */
  function fixNote(diag) {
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
    $('board').setAttribute('aria-label',
      'Coordinate grid from ' + sayNum(p.min) + ' to ' + sayNum(p.max) + ' on both axes. ' +
      parts.join('. ') + '.' + (extra ? ' ' + extra : ''));
  }

  /* ── state helpers ───────────────────────────────────────────────────── */

  function diag(i) { return P.diagnose(st.puzzle, i, st.entries[i]); }
  function complete(i) { return diag(i).complete; }
  function locked(i) { return st.phase !== 'aim' || st.legs[i].state === 'hit'; }
  function firstIncomplete(from) {
    var n = st.puzzle.legs.length;
    for (var k = 0; k < n; k++) {
      var i = (from + k) % n;
      if (!complete(i)) return i;
    }
    return -1;
  }
  function firstEmptyField(i) {
    for (var k = 0; k < FIELDS.length; k++) {
      var f = FIELDS[k], val = st.entries[i][f];
      if (f !== 'slope') { if (P.parseInteger(val) === null) return f; continue; }
      if (P.parseSlope(val)) continue;
      var p = slopeParts(val);                 // a fraction with its top typed still needs its bottom
      return p.frac && /\d/.test(p.num) ? 'slopeD' : 'slope';
    }
    return '';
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
    Array.prototype.forEach.call($('levelBtns').querySelectorAll('.lvl'), function (b) {
      b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-level')) === st.level));
    });
  }

  /* What a leg tab says. `slope` is set when the tab shows the typed slope, which is
     drawn stacked if it is a fraction. */
  function chipState(i) {
    var leg = st.legs[i], d = diag(i), t = typedSlope(st.entries[i].slope);
    if (leg.state === 'hit' && t) return { cls: 'hit', text: '\u2713 m =', slope: t, say: 'hit, slope ' + t.say };
    if (leg.state === 'slip') return { cls: 'slip', text: '\u2713 check formula', say: 'hit, but check the formula' };
    if (leg.state === 'miss') return { cls: 'miss', text: '\u2717 missed', say: 'missed' };
    if (d.complete && t) return { cls: 'armed', text: 'm =', slope: t, say: 'ready, slope ' + t.say };
    return { cls: 'todo', text: 'to do', say: 'to do' };
  }

  function renderChips() {
    var host = $('legChips');
    var n = st.puzzle.legs.length;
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
      btn.children[0].textContent = 'Leg ' + (i + 1);
      btn.children[1].textContent = e.from.short + ' \u2192 ' + e.to.short;
      btn.children[2].textContent = ', ' + e.from.name + ' to ' + e.to.name + ', ';
      btn.children[3].textContent = '';
      btn.children[3].appendChild(el('span', '', cs.text));
      if (cs.slope) btn.children[3].appendChild(cs.slope.node);
      btn.children[4].textContent = cs.say;
    }
  }

  function renderMessage() {
    var leg = st.legs[st.active], box = $('legMsg');
    var show = !!leg.msg && st.phase !== 'won';
    box.hidden = !show;
    $('slopeHelp').hidden = show || keypadOn();   // a message, or the pad's own keys, take the hint's place
    if (!show) return;
    box.className = 'leg-msg ' + leg.msg.tone;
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
    $('legTitle').textContent = 'Leg ' + (i + 1) + ': ' + e.from.name + ' to ' + e.to.name;
    $('pt1Name').textContent = e.from.name;
    $('pt2Name').textContent = e.to.name;
    // With coordinates switched off, the student reads each point from the grid.
    $('pt1Coord').textContent = settings.coords ? coordText(e.from) : '(?, ?)';
    $('pt2Coord').textContent = settings.coords ? coordText(e.to) : '(?, ?)';
    $('pointsNote').hidden = settings.coords;
    FIELDS.concat('slopeD').forEach(function (f) {
      var box = inputs[f], key = f === 'slopeD' ? 'slope' : f;
      if (key !== 'slope') box.value = entry[f];
      box.readOnly = isLocked;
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
    else if (all) hint = st.shots ? 'All ' + n + ' slopes ready. Fire again.' : 'All ' + n + ' slopes ready. Fire when you are.';
    else hint = ready + ' of ' + n + ' slopes ready. Leg ' + (firstIncomplete(0) + 1) + ' still needs its formula.';
    $('fireHint').textContent = hint;
  }

  function renderPanels() {
    var won = st.phase === 'won';
    $('legCard').hidden = won;
    $('fireRow').hidden = won;
    $('result').hidden = !won;
    $('keypad').hidden = won || !keypadOn();
  }

  function renderAll() {
    renderHud(); renderChips(); renderCard(); renderFire(); renderPanels();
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
    var p = st.puzzle, size = $('boardWrap').clientWidth, span = p.max - p.min + 2 * board.EDGE;
    var w = el.offsetWidth, h = el.offsetHeight;
    var x0 = (size - w) / 2, y0 = top === null ? size - 14 - h : top, score = 0;
    p.nodes.forEach(function (n) {
      var x = (n.x - p.min + board.EDGE) / span * size, y = (p.max + board.EDGE - n.y) / span * size;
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
    board.setActive(i);
    board.setReview(st.phase === 'won' || st.legs[i].work ? i : -1);
    renderChips(); renderCard();
    if (st.phase === 'won') {
      Array.prototype.forEach.call($('resultList').children, function (li, k) { li.classList.toggle('on', k === i); });
      return;
    }
    st.lastField = firstEmptyField(i) || 'slope';
    if (focus) focusField(st.lastField);
  }

  /* Enter (or the pad's Next key): on to the next empty box, the next leg, then Fire. */
  function advance() {
    var f = firstEmptyField(st.active);
    if (f && !locked(st.active)) { focusField(f, true); return; }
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

  /* The barrel swings to leg 1's slope as soon as there is one. */
  function updateAim() {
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
    if (key === 'next') { Sound.play('tick'); advance(); return; }
    if (locked(st.active)) return;
    var f = st.lastField || 'y2', box = inputs[f];
    var inFraction = slopeParts(st.entries[st.active].slope).frac;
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
      onInput(f);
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
    focusField(firstEmptyField(missing) || 'slope', true);
    ensureVisible($('legCard'));
    announce('Not ready to fire. Leg ' + (missing + 1) + ' still needs its formula and slope.');
  }

  function fire() {
    if (st.phase !== 'aim') return;
    var missing = firstIncomplete(0);
    if (missing >= 0) { nudgeFire(missing); return; }

    st.phase = 'firing';
    st.shots++;
    var steps = P.shotPlan(st.puzzle, st.entries, board.EDGE);
    hideBanner();
    renderHud(); renderCard(); renderFire();
    ensureVisible($('boardWrap'));

    board.fire(steps, {
      onCharge: function () { Sound.play('charge'); },
      onLaunch: function () { Sound.play('zap'); },
      onBounce: function (i) {
        Sound.play('bounce', i);
        st.legs[i].state = 'hit';            // the tab turns green as the mirror rings
        renderChips();
      },
      onTarget: function () { Sound.play('hit'); },
      onMiss: function () { Sound.play('miss'); },
      onDone: function () { resolve(steps); }
    });
  }

  function resolve(steps) {
    var n = st.puzzle.legs.length;
    var last = steps[steps.length - 1];
    var won = last.outcome === 'hit' && last.leg === n - 1;
    var slips = 0;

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
            tone: 'warn', head: 'Leg ' + (i + 1) + ' hit, but check the formula.',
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
      } else {
        head = (step.near ? 'So close! ' : '') + 'Leg ' + (i + 1) + (step.near ? ' just missed ' : ' missed ') + e.to.name + '.';
      }
      leg.msg = { tone: 'miss', head: head, body: aimNote(i, d.slope) + ' ' + fixNote(d), near: !!step.near, short: aimNote(i, d.slope) };
    });

    if (won) win(slips); else miss(last);
  }
  function copy(o) { var out = {}; for (var k in o) out[k] = o[k]; return out; }

  function miss(step) {
    var i = step.leg, leg = st.legs[i], lv = level();
    st.phase = 'aim';
    if (st.shots === 1 && lv.streak) { lv.streak = 0; Store.saveProgress(progress); }
    showBanner('miss', leg.msg.near ? 'So close!' : 'Missed', 'Leg ' + (i + 1) + ': fix it and fire again');
    selectLeg(i, false);
    renderAll();
    var marked = FIELDS.filter(function (f) { return leg.marks[f]; })[0] || 'slope';
    focusField(marked);
    describeBoard('Last shot: ' + leg.msg.head);
    announce(leg.msg.head + ' ' + leg.msg.body + ' Everything you typed is still here. Fix leg ' + (i + 1) + ' and fire again.');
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
    Store.saveProgress(progress);

    var note;
    if (stars === 3) note = 'First shot, and every formula was set up correctly.';
    else if (slips) note = 'The beam hit, but a formula box was off. Look for the note below.';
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

    showBanner('win', 'Target hit!', '', stars);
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
    st.puzzle = P.generate(st.level, Math.random, seen === 0 && st.level === 1 ? { special: 'none' } : null);
    st.entries = st.puzzle.legs.map(function () { return { y2: '', y1: '', x2: '', x1: '', slope: '' }; });
    st.legs = st.puzzle.legs.map(function () { return { state: 'open', misses: 0, marks: {}, msg: null, work: false }; });
    st.active = 0; st.shots = 0; st.phase = 'aim'; st.lastField = 'y2';
    hideBanner();
    board.setPuzzle(st.puzzle);
    board.setShowCoords(settings.coords);

    var mirrors = st.puzzle.nodes.filter(function (n) { return n.kind === 'mirror'; }).map(function (n) { return n.name; });
    $('mission').textContent = 'Bounce the beam off ' + list(mirrors) + ', then hit the Target.';
    renderAll();
    describeBoard('');
    if (focus) {
      announce('New puzzle. ' + $('mission').textContent);
      focusField('y2');
    }
  }

  /* ── settings ────────────────────────────────────────────────────────── */

  function applySettings() {
    Sound.setEnabled(settings.sound);
    board.setReduced(reduced());
    board.setShowCoords(settings.coords);
    document.documentElement.classList.toggle('reduced', reduced());
    $('setSound').checked = settings.sound;
    $('setMotion').checked = reduced();
    $('setCoords').checked = settings.coords;
    $('setKeypad').checked = keypadOn();
    if (st.puzzle) { renderCard(); renderPanels(); }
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
  if (motionQuery && motionQuery.addEventListener) motionQuery.addEventListener('change', applySettings);

  /* ── dialogs ─────────────────────────────────────────────────────────── */

  function openDialog(dlg) {
    Sound.play('tick');
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function closeDialog(dlg) {
    if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
  }
  Array.prototype.forEach.call(document.querySelectorAll('dialog'), function (dlg) {
    dlg.addEventListener('click', function (ev) {
      if (ev.target === dlg || ev.target.hasAttribute('data-close')) closeDialog(dlg);
    });
  });
  $('howBtn').addEventListener('click', function () { openDialog($('howDlg')); });
  $('settingsBtn').addEventListener('click', function () { openDialog($('settingsDlg')); });

  /* ── buttons ─────────────────────────────────────────────────────────── */

  $('fireBtn').addEventListener('click', fire);
  $('newBtn').addEventListener('click', function () { Sound.play('tick'); newPuzzle(true); });
  $('nextBtn').addEventListener('click', function () {
    if (Date.now() - st.wonAt < 500) return;   // a second Enter meant for Fire must not skip the result
    Sound.play('tick');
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
    if (id === st.level) return;
    st.level = id;
    progress.level = id;
    Store.saveProgress(progress);
    Sound.play('tick');
    newPuzzle(false);
    announce(P.level(id).label + ', ' + P.level(id).detail + '. ' + $('mission').textContent);
  });
  board.onPick(function (node) {
    if (st.phase === 'firing') return;
    selectLeg(Math.min(node, st.puzzle.legs.length - 1), false);
  });

  /* ── start ───────────────────────────────────────────────────────────── */

  buildKeypad();
  applySettings();
  newPuzzle(false);
  renderKeypadState();
  if (window.ResizeObserver) new ResizeObserver(function () { board.resize(); }).observe($('boardWrap'));
  window.addEventListener('resize', function () { board.resize(); });
  board.resize();

  SL.App = { state: st };                    // for the browser tests only
})(window.SlopeLaser = window.SlopeLaser || {});
