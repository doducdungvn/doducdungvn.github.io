(function (global) {
  'use strict';

  var VLTK = (global.VLTK = global.VLTK || {});

  var STORE_KEY = 'vltk20_audio_prefs';
  var prefs = { music: true, sfx: true };
  try {
    var saved = localStorage.getItem(STORE_KEY);
    if (saved) {
      var parsed = JSON.parse(saved);
      if (typeof parsed.music === 'boolean') prefs.music = parsed.music;
      if (typeof parsed.sfx === 'boolean') prefs.sfx = parsed.sfx;
    }
  } catch (e) {}

  var ctx = null;
  var masterGain = null;
  var musicTimer = null;
  var stepIdx = 0;
  var currentMood = 'town'; // 'town' | 'combat' | 'tongkim'

  // Thang âm Ngũ Cung cổ phong (D minor pentatonic: D, F, G, A, C)
  var SCALE_TOWN = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 698.46, 587.33, 523.25, 440.0, 392.0, 349.23];
  var SCALE_COMBAT = [293.66, 440.0, 392.0, 523.25, 587.33, 440.0, 349.23, 440.0, 293.66, 392.0, 523.25, 698.46, 587.33, 440.0, 392.0, 349.23];

  function ensureCtx() {
    if (!ctx) {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.28;
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function savePrefs() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(prefs)); } catch (e) {}
  }

  function playPluck(freq, dur, vol, type) {
    var ac = ensureCtx();
    if (!ac) return;
    var t = ac.currentTime;
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    // slight pitch bend like guqin string
    osc.frequency.exponentialRampToValueAtTime(freq * 1.003, t + 0.04);
    osc.frequency.exponentialRampToValueAtTime(freq, t + dur);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function playDrum(lowFreq, dur, vol) {
    var ac = ensureCtx();
    if (!ac) return;
    var t = ac.currentTime;
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(lowFreq, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function scheduleMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
    if (!prefs.music) return;

    var interval = currentMood === 'town' ? 680 : (currentMood === 'tongkim' ? 320 : 420);
    musicTimer = setInterval(function () {
      if (!prefs.music || !ctx || ctx.state !== 'running') return;
      if (currentMood === 'town') {
        var note = SCALE_TOWN[stepIdx % SCALE_TOWN.length];
        playPluck(note, 1.15, 0.14, 'triangle');
        if (stepIdx % 4 === 0) playPluck(note * 0.5, 1.8, 0.08, 'sine');
      } else {
        var cNote = SCALE_COMBAT[stepIdx % SCALE_COMBAT.length];
        playPluck(cNote, 0.52, 0.12, 'triangle');
        if (stepIdx % 4 === 0) playDrum(currentMood === 'tongkim' ? 115 : 95, 0.22, currentMood === 'tongkim' ? 0.24 : 0.14);
        if (currentMood === 'tongkim' && stepIdx % 4 === 2) playDrum(150, 0.12, 0.14);
      }
      stepIdx++;
    }, interval);
  }

  VLTK.Audio = {
    isMusicOn: function () { return prefs.music; },
    isSfxOn: function () { return prefs.sfx; },
    unlock: function () {
      ensureCtx();
      if (prefs.music && !musicTimer) scheduleMusic();
    },
    setMood: function (mood) {
      if (currentMood === mood) return;
      currentMood = mood || 'town';
      if (prefs.music && ctx) scheduleMusic();
    },
    toggleMusic: function () {
      prefs.music = !prefs.music;
      savePrefs();
      ensureCtx();
      if (prefs.music) scheduleMusic();
      else if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
      return prefs.music;
    },
    toggleSfx: function () {
      prefs.sfx = !prefs.sfx;
      savePrefs();
      if (prefs.sfx) this.playClick();
      return prefs.sfx;
    },
    playClick: function () {
      if (!prefs.sfx) return;
      playPluck(660, 0.09, 0.16, 'sine');
    },
    playSkill: function (element, tier) {
      if (!prefs.sfx) return;
      var ac = ensureCtx();
      if (!ac) return;
      var base = { kim: 520, moc: 380, thuy: 640, hoa: 260, tho: 210 }[element] || 400;
      var t = ac.currentTime;
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = element === 'hoa' || element === 'tho' ? 'sawtooth' : (element === 'thuy' ? 'sine' : 'triangle');
      var mult = tier >= 4 ? 1.6 : (tier >= 3 ? 1.3 : 1);
      osc.frequency.setValueAtTime(base * mult, t);
      osc.frequency.exponentialRampToValueAtTime(base * 0.45, t + (tier >= 3 ? 0.34 : 0.18));
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (tier >= 3 ? 0.38 : 0.2));
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(t);
      osc.stop(t + 0.42);
      if (tier >= 3) playDrum(140, 0.26, 0.22);
    },
    playHit: function (isCrit) {
      if (!prefs.sfx) return;
      if (isCrit) {
        playPluck(880, 0.14, 0.2, 'sawtooth');
        playDrum(170, 0.14, 0.18);
      } else {
        playDrum(130, 0.07, 0.09);
      }
    },
    playPotion: function () {
      if (!prefs.sfx) return;
      playPluck(523.25, 0.14, 0.16, 'sine');
      setTimeout(function () { playPluck(659.25, 0.18, 0.16, 'sine'); }, 70);
    },
    playPickup: function (isGold) {
      if (!prefs.sfx) return;
      playPluck(isGold ? 880 : 740, 0.14, 0.18, 'triangle');
      if (isGold) {
        setTimeout(function () { playPluck(1174.66, 0.28, 0.2, 'triangle'); }, 80);
        setTimeout(function () { playPluck(1567.98, 0.35, 0.18, 'sine'); }, 160);
      }
    },
    playLevelUp: function () {
      if (!prefs.sfx) return;
      var notes = [440, 523.25, 659.25, 880];
      notes.forEach(function (n, i) {
        setTimeout(function () { playPluck(n, 0.42, 0.2, 'triangle'); }, i * 85);
      });
    },
    playBossSpawn: function () {
      if (!prefs.sfx) return;
      playDrum(90, 0.65, 0.38);
      setTimeout(function () { playPluck(196, 0.6, 0.22, 'sawtooth'); }, 120);
      setTimeout(function () { playDrum(75, 0.7, 0.36); }, 320);
    }
  };
})(window);
