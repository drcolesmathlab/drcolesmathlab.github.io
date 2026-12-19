/*
 * sound.js — Slope Laser's sounds, synthesised with the Web Audio API.
 *
 * No audio files: nothing to fetch or license, and it works from file://.
 * Any failure is silent, and sound is never the only signal: every result is also
 * shown and announced.
 *
 * A shot is three sounds: a brief electrical surge as the laser fires, a sizzle for as
 * long as the beam is travelling, and a small glassy tinkle each time it meets a mirror.
 *
 * Phones: Safari on an iPhone only lets audio start from inside a tap or a key press,
 * and it pauses audio again after a call, a lock or a switch of app. So the first
 * touch or key anywhere on the page starts the audio (unlock, below), and any later
 * one restarts it if the phone has paused it. Sounds that begin outside a tap, like
 * the sizzle, then play. The phone's silent switch still mutes everything.
 */
(function (SL) {
  'use strict';

  var ctx = null, master = null, enabled = true;
  var shift = 0;                 // seconds added to every start time in the sound being built
  var sizzling = null;           // the sizzle that is playing now, if one is
  var fryBuf = null;             // the sizzle's noise, made once

  function wake() {
    // 'suspended' before the first tap; 'interrupted' is Safari's word for paused by the phone.
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed' && ctx.resume) {
      try { var p = ctx.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* stays silent */ }
    }
  }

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
    wake();
    return ctx;
  }

  /* Called from inside a touch, click or key press: make the audio, wake it, and play
     one silent sample, which is what older iPhones need before they will play anything. */
  function unlock() {
    if (!enabled) return;
    var had = !!ctx, c = context();
    if (!c || (had && c.state === 'running')) return;
    try {
      var src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, c.sampleRate);
      src.connect(c.destination);
      src.start(0);
    } catch (e) { /* stays silent */ }
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    ['pointerdown', 'touchend', 'mousedown', 'keydown', 'click'].forEach(function (type) {
      document.addEventListener(type, unlock, { capture: true, passive: true });
    });
  }

  /* One note: an oscillator through a gain envelope (quick attack, smooth decay). */
  function note(c, o) {
    var t = c.currentTime + shift + (o.at || 0);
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
    var t = c.currentTime + shift + (o.at || 0);
    src.buffer = buf;
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.f, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    g.gain.setValueAtTime(o.vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + o.dur + 0.02);
  }

  /* The sizzle's raw sound: a quiet hiss with some seventy sharp pops a second, like a hot pan.
     One and a half seconds of it, looped. */
  function fry(c) {
    if (fryBuf && fryBuf.sampleRate === c.sampleRate) return fryBuf;
    var sr = c.sampleRate, len = Math.floor(sr * 1.5);
    var buf = c.createBuffer(1, len, sr), d = buf.getChannelData(0);
    var pop = 0, decay = Math.exp(-1 / (0.005 * sr)), chance = 70 / sr, peak = 0, i;
    for (i = 0; i < len; i++) {
      if (Math.random() < chance) pop = 0.7 + Math.random() * 1.3;
      pop *= decay;
      d[i] = (Math.random() * 2 - 1) * (0.32 + pop);
      if (Math.abs(d[i]) > peak) peak = Math.abs(d[i]);
    }
    for (i = 0; i < len; i++) d[i] /= peak;
    fryBuf = buf;
    return buf;
  }

  /* A sizzle starting at time t. Open-ended when dur is 0: the caller stops it. */
  function sizzleAt(c, t, dur) {
    var src = c.createBufferSource(), hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), g = c.createGain();
    src.buffer = fry(c); src.loop = true;
    hp.type = 'highpass'; hp.frequency.value = 2800;
    lp.type = 'lowpass'; lp.frequency.value = 9500;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.03);
    src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(master);
    src.start(t, Math.random() * 1.2);
    var live = { src: src, gain: g, c: c };
    if (dur) fade(live, t + dur);
    return live;
  }
  function fade(live, t) {
    try {
      live.gain.gain.cancelScheduledValues(t);
      live.gain.gain.setValueAtTime(0.2, t);
      live.gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      live.src.stop(t + 0.15);
    } catch (e) { /* already stopped */ }
  }

  /* The sizzle while the beam travels: on at launch, off when the beam lands or dies.
     It also stops by itself after a few seconds, in case nothing ever turns it off. */
  function sizzle(on) {
    if (sizzling) {
      window.clearTimeout(sizzling.timer);
      fade(sizzling, sizzling.c.currentTime);
      sizzling = null;
    }
    if (!on || !enabled) return false;
    try {
      var c = context();
      if (!c) return false;
      sizzling = sizzleAt(c, c.currentTime, 0);
      sizzling.timer = window.setTimeout(function () { sizzle(false); }, 6000);
      return true;
    } catch (e) { sizzling = null; return false; }
  }

  var SOUNDS = {
    // A leg's slope is in: a small two-note "ready".
    arm: function (c) {
      note(c, { type: 'triangle', f: 660, dur: 0.09, vol: 0.12 });
      note(c, { type: 'triangle', f: 990, at: 0.06, dur: 0.12, vol: 0.12 });
    },
    // The laser firing: a brief electrical surge. Two saws a few hertz apart make the
    // mains buzz, climbing as the power comes up; arcs crackle over it, closer together
    // towards the end; and it lets go with a snap, which is when the beam leaves.
    surge: function (c) {
      note(c, { type: 'sawtooth', f: 58, to: 174, dur: 0.47, vol: 0.24, attack: 0.2 });
      note(c, { type: 'sawtooth', f: 61, to: 186, dur: 0.47, vol: 0.24, attack: 0.2 });
      note(c, { type: 'sawtooth', f: 60, dur: 0.16, vol: 0.2 });              // the kick as the switch closes
      note(c, { type: 'square', f: 116, to: 360, dur: 0.45, vol: 0.06, attack: 0.3 });
      [0.03, 0.12, 0.19, 0.25, 0.3, 0.34, 0.37].forEach(function (at) {
        noise(c, { filter: 'highpass', f: 3200, at: at + Math.random() * 0.015, dur: 0.02 + Math.random() * 0.015, vol: 0.16 });
      });
      noise(c, { filter: 'highpass', f: 1400, at: 0.4, dur: 0.07, vol: 0.3 });
      note(c, { type: 'square', f: 1900, to: 240, at: 0.4, dur: 0.08, vol: 0.1 });
    },
    // A sizzle of a fixed length, for when the whole shot is shown at once.
    fizz: function (c) {
      sizzleAt(c, c.currentTime + shift, 0.32);
    },
    // A mirror: a little run of glassy tinkles, high and quick, a step higher with
    // each bounce. The partials are not whole multiples, which is what makes it glass.
    tinkle: function (c, n) {
      var f = 2093 * Math.pow(2, (n || 0) * 2 / 12);
      noise(c, { filter: 'highpass', f: 6000, dur: 0.02, vol: 0.06 });
      [[1, 0, 0.3, 0.2], [1.5, 0.035, 0.22, 0.14], [2.26, 0.07, 0.18, 0.1], [1.19, 0.115, 0.2, 0.09], [2.76, 0.15, 0.14, 0.06]]
        .forEach(function (p) {
          note(c, { type: 'sine', f: f * p[0] * (1 + (Math.random() - 0.5) * 0.02), at: p[1], dur: p[2], vol: p[3], attack: 0.004 });
        });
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
    // The measuring tool moving one grid unit: a soft click, quieter than a button's tick.
    click: function (c) {
      note(c, { type: 'triangle', f: 1750, dur: 0.028, vol: 0.05, attack: 0.002 });
      noise(c, { filter: 'highpass', f: 5000, dur: 0.008, vol: 0.02 });
    },
    // A button or a level.
    tick: function (c) {
      note(c, { type: 'triangle', f: 740, dur: 0.05, vol: 0.08 });
    }
  };

  /* Play a sound now, or `at` seconds from now. */
  function play(name, arg, at) {
    if (!enabled || !SOUNDS[name]) return false;
    try {
      var c = context();
      if (!c) return false;
      shift = at || 0;
      SOUNDS[name](c, arg);
      shift = 0;
      return true;
    } catch (e) {
      shift = 0;
      return false;
    }
  }

  /* For the test only: build a sound into an offline context and hand back its samples,
     so a test can check that it is there, how long it is and roughly how it is pitched
     without anything having to be heard. Resolves to a Float32Array at 44.1 kHz. */
  function render(name, arg, seconds) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    var off = new OAC(1, Math.floor(44100 * (seconds || 1.5)), 44100);
    var keep = master;
    master = off.createGain(); master.gain.value = 0.5; master.connect(off.destination);
    try {
      if (name === 'sizzle') sizzleAt(off, 0, (seconds || 1.5) - 0.3);
      else SOUNDS[name](off, arg);
    } finally { master = keep; }
    return off.startRendering().then(function (buf) { return buf.getChannelData(0); });
  }

  SL.Sound = {
    play: play,
    sizzle: sizzle,
    setEnabled: function (on) { enabled = !!on; if (!enabled) sizzle(false); },
    unlock: unlock,
    state: function () { return ctx ? ctx.state : 'none'; },
    render: render,
    NAMES: Object.keys(SOUNDS)
  };
})(window.SlopeLaser = window.SlopeLaser || {});
