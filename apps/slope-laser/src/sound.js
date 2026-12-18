/*
 * sound.js — Slope Laser's sounds, synthesised with the Web Audio API.
 *
 * No audio files: nothing to fetch or license, and it works from file://.
 * The AudioContext is created on the first play, which always follows a click or a
 * key press, so browsers' autoplay rules allow it. Any failure is silent, and sound
 * is never the only signal: every result is also shown and announced.
 */
(function (SL) {
  'use strict';

  var ctx = null, master = null, enabled = true;

  function context() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5;
        master.connect(ctx.destination);
      } catch (e) { ctx = null; return null; }
    }
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(function () {});
    return ctx;
  }

  /* One note: an oscillator through a gain envelope (quick attack, smooth decay). */
  function note(c, o) {
    var t = c.currentTime + (o.at || 0);
    var osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack || 0.012));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g); g.connect(o.out || master);
    osc.start(t); osc.stop(t + o.dur + 0.03);
  }

  /* A burst of filtered noise: the crackle in a zap, the dust in an impact. */
  function noise(c, o) {
    var len = Math.max(1, Math.floor(c.sampleRate * o.dur));
    var buf = c.createBuffer(1, len, c.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    var src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    var t = c.currentTime + (o.at || 0);
    src.buffer = buf;
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.f, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    g.gain.setValueAtTime(o.vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + o.dur + 0.02);
  }

  var SOUNDS = {
    // A leg's slope is in: a small two-note "ready".
    arm: function (c) {
      note(c, { type: 'triangle', f: 660, dur: 0.09, vol: 0.12 });
      note(c, { type: 'triangle', f: 990, at: 0.06, dur: 0.12, vol: 0.12 });
    },
    // The laser powering up: a rising whine.
    charge: function (c) {
      note(c, { type: 'sawtooth', f: 110, to: 880, dur: 0.42, vol: 0.09, attack: 0.2 });
      note(c, { type: 'sine', f: 220, to: 1760, dur: 0.42, vol: 0.1, attack: 0.25 });
    },
    // The shot: a fast falling sweep with a crackle on top.
    zap: function (c) {
      note(c, { type: 'sawtooth', f: 2200, to: 180, dur: 0.24, vol: 0.2 });
      note(c, { type: 'square', f: 1400, to: 90, dur: 0.2, vol: 0.07 });
      noise(c, { f: 4000, to: 900, dur: 0.16, vol: 0.12 });
    },
    // A mirror: a glassy ping that climbs a step with each bounce.
    bounce: function (c, n) {
      var f = 880 * Math.pow(2, (n || 0) * 4 / 12);
      note(c, { type: 'sine', f: f, dur: 0.38, vol: 0.24 });
      note(c, { type: 'triangle', f: f * 2.01, dur: 0.2, vol: 0.1 });
      note(c, { type: 'sine', f: f * 3, dur: 0.1, vol: 0.05 });
    },
    // The target: a thump, a burst, and a rising major arpeggio.
    hit: function (c) {
      note(c, { type: 'sine', f: 180, to: 50, dur: 0.32, vol: 0.4 });
      noise(c, { f: 1800, to: 300, dur: 0.35, vol: 0.2, filter: 'lowpass' });
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
        note(c, { type: 'triangle', f: f, at: 0.1 + i * 0.075, dur: 0.3 + (i === 4 ? 0.3 : 0), vol: 0.2 });
      });
    },
    // One star landing.
    star: function (c, n) {
      note(c, { type: 'triangle', f: 1046.5 * Math.pow(2, (n || 0) * 2 / 12), dur: 0.22, vol: 0.16 });
      note(c, { type: 'sine', f: 2093 * Math.pow(2, (n || 0) * 2 / 12), dur: 0.12, vol: 0.06 });
    },
    // A miss: the beam fizzles out. Soft and short, never a harsh buzzer.
    miss: function (c) {
      note(c, { type: 'sine', f: 420, to: 150, dur: 0.36, vol: 0.2 });
      noise(c, { f: 2600, to: 500, dur: 0.3, vol: 0.07 });
    },
    // Fire pressed before every leg has a slope.
    nudge: function (c) {
      note(c, { type: 'triangle', f: 300, dur: 0.08, vol: 0.12 });
      note(c, { type: 'triangle', f: 300, at: 0.11, dur: 0.08, vol: 0.12 });
    },
    // A button or a level.
    tick: function (c) {
      note(c, { type: 'triangle', f: 740, dur: 0.05, vol: 0.08 });
    }
  };

  function play(name, arg) {
    if (!enabled || !SOUNDS[name]) return false;
    try {
      var c = context();
      if (!c) return false;
      SOUNDS[name](c, arg);
      return true;
    } catch (e) {
      return false;
    }
  }

  SL.Sound = {
    play: play,
    setEnabled: function (on) { enabled = !!on; },
    NAMES: Object.keys(SOUNDS)
  };
})(window.SlopeLaser = window.SlopeLaser || {});
