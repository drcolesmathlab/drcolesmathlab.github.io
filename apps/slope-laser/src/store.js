/*
 * store.js — what Slope Laser remembers between visits.
 *
 * Two localStorage keys, namespaced because every Math Lab app shares one storage
 * area (same-origin iframes):
 *   mathlab.slope-laser.progress   the level last played and each level's scores
 *   mathlab.slope-laser.settings   sound, motion, coordinates, keypad
 *
 * Storage can be missing or blocked (private windows, some school policies), so every
 * read and write is guarded and the game simply forgets when it has to.
 */
(function (SL) {
  'use strict';

  var KEY_PROGRESS = 'mathlab.slope-laser.progress';
  var KEY_SETTINGS = 'mathlab.slope-laser.settings';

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

  function loadProgress(levelIds) {
    var saved = read(KEY_PROGRESS) || {};
    var out = { level: levelIds.indexOf(saved.level) >= 0 ? saved.level : levelIds[0], levels: {} };
    levelIds.forEach(function (id) {
      var s = (saved.levels && saved.levels[id]) || {};
      out.levels[id] = { hits: count(s.hits), stars: count(s.stars), streak: count(s.streak), best: count(s.best) };
    });
    return out;
  }

  /* motion and keypad are null until the student chooses: null follows the device. */
  function loadSettings() {
    var s = read(KEY_SETTINGS) || {};
    return {
      sound: s.sound !== false,
      coords: s.coords !== false,
      motion: typeof s.motion === 'boolean' ? s.motion : null,
      keypad: typeof s.keypad === 'boolean' ? s.keypad : null
    };
  }

  SL.Store = {
    loadProgress: loadProgress,
    saveProgress: function (p) { return write(KEY_PROGRESS, p); },
    loadSettings: loadSettings,
    saveSettings: function (s) { return write(KEY_SETTINGS, s); },
    blankLevel: blankLevel
  };
})(window.SlopeLaser = window.SlopeLaser || {});
