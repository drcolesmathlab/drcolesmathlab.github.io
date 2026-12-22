/*
 * store.js — what Slope Laser remembers between visits.
 *
 * Its localStorage keys, namespaced because every Math Lab app shares one storage
 * area (same-origin iframes):
 *   mathlab.slope-laser.progress   the level last played and each level's scores
 *   mathlab.slope-laser.progress-b the same for Version B's stages
 *   mathlab.slope-laser.quiz       the pre-quiz score (the first one) and the latest post-quiz score
 *   mathlab.slope-laser.settings   sound, motion, coordinates, keypad, open stages, large text
 *
 * Storage can be missing or blocked (private windows, some school policies), so every
 * read and write is guarded and the game simply forgets when it has to.
 */
(function (SL) {
  'use strict';

  var KEY_PROGRESS = 'mathlab.slope-laser.progress';
  var KEY_SETTINGS = 'mathlab.slope-laser.settings';

  var KEY_QUIZ = 'mathlab.slope-laser.quiz';

  function read(key) {
    try {
      var raw = window.localStorage.getItem(key);
      var val = raw ? JSON.parse(raw) : null;
      return val && typeof val === 'object' ? val : null;
    } catch (e) { return null; }
  }
  function write(key, val) {
    try { window.localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }
  function count(n) { return typeof n === 'number' && isFinite(n) && n > 0 ? Math.floor(n) : 0; }

  function blankLevel() { return { hits: 0, stars: 0, streak: 0, best: 0 }; }

  /* `suffix` is '' for Version A and 'b' for Version B, which keeps its own scores. */
  function keyFor(suffix) { return suffix ? KEY_PROGRESS + '-' + suffix : KEY_PROGRESS; }

  function loadProgress(levelIds, suffix) {
    var saved = read(keyFor(suffix)) || {};
    var out = { level: levelIds.indexOf(saved.level) >= 0 ? saved.level : levelIds[0], levels: {} };
    levelIds.forEach(function (id) {
      var s = (saved.levels && saved.levels[id]) || {};
      out.levels[id] = { hits: count(s.hits), stars: count(s.stars), streak: count(s.streak), best: count(s.best) };
    });
    return out;
  }

  /* motion and keypad are null until the student chooses. Null keypad follows the device;
     null motion means motion on (the device's reduce-motion setting is not used). */
  function loadSettings() {
    var s = read(KEY_SETTINGS) || {};
    return {
      sound: s.sound !== false,
      coords: s.coords !== false,
      motion: typeof s.motion === 'boolean' ? s.motion : null,
      keypad: typeof s.keypad === 'boolean' ? s.keypad : null,
      unlock: s.unlock === true,           // Version B: every stage open from the start
      large: s.large === true              // large text: nothing under 18 point
    };
  }

  /* Each result is { right, total, skills: { id: [right, total] }, practiced }, or null. */
  function loadQuiz() {
    var s = read(KEY_QUIZ) || {};
    function good(r) { return r && typeof r.right === 'number' && r.total > 0 && r.skills && typeof r.skills === 'object' ? r : null; }
    return { pre: good(s.pre), post: good(s.post) };
  }
  /* Has any target been hit in this browser, in either version? */
  function practiced() {
    return ['', 'b'].some(function (suffix) {
      var levels = (read(keyFor(suffix)) || {}).levels || {};
      return Object.keys(levels).some(function (id) { return levels[id] && count(levels[id].hits) > 0; });
    });
  }

  SL.Store = {
    loadQuiz: loadQuiz,
    saveQuiz: function (q) { return write(KEY_QUIZ, q); },
    practiced: practiced,
    loadProgress: loadProgress,
    saveProgress: function (p, suffix) { return write(keyFor(suffix), p); },
    loadSettings: loadSettings,
    saveSettings: function (s) { return write(KEY_SETTINGS, s); },
    blankLevel: blankLevel
  };
})(window.SlopeLaser = window.SlopeLaser || {});
