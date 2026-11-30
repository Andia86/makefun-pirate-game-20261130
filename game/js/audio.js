// GALETHIEF — synthesized sound: cannon, hits, pickups, bells and gusts,
// all built from WebAudio oscillators and a seeded noise table. No audio
// files, no network, no unseeded randomness anywhere.
(function () {
  var G = globalThis.Gale || (globalThis.Gale = {});

  // Fixed noise table, generated once from the seeded stream.
  var NOISE = null;
  function noiseTable() {
    if (NOISE) return NOISE;
    var rng = G.makeRng(77);
    NOISE = new Float32Array(4096);
    for (var i = 0; i < NOISE.length; i++) NOISE[i] = rng.range(-1, 1);
    return NOISE;
  }

  function AudioBank() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
  }

  AudioBank.prototype.ensure = function () {
    if (typeof window === 'undefined' || !window.AudioContext) return null;
    if (!this.ctx) {
      this.ctx = new window.AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  };

  AudioBank.prototype.tone = function (freq, dur, type, vol, slideTo) {
    if (this.muted) return;
    var ctx = this.ensure();
    if (!ctx) return;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start();
    osc.stop(ctx.currentTime + dur);
  };

  AudioBank.prototype.noise = function (dur, vol, lowpass) {
    if (this.muted) return;
    var ctx = this.ensure();
    if (!ctx) return;
    var table = noiseTable();
    var buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < data.length; i++) data[i] = table[i % table.length];
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass || 800;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
  };

  AudioBank.prototype.cannon = function () {
    this.noise(0.5, 0.7, 400);
    this.tone(90, 0.35, 'sine', 0.5, 40);
  };

  AudioBank.prototype.splash = function () {
    this.noise(0.3, 0.3, 900);
  };

  AudioBank.prototype.hit = function () {
    this.noise(0.25, 0.5, 1200);
    this.tone(220, 0.15, 'square', 0.18, 110);
  };

  AudioBank.prototype.pickup = function () {
    this.tone(660, 0.12, 'sine', 0.3);
    this.tone(990, 0.18, 'sine', 0.3);
  };

  AudioBank.prototype.bell = function () {
    this.tone(1180, 0.9, 'sine', 0.35);
    this.tone(1760, 0.7, 'sine', 0.15);
  };

  AudioBank.prototype.gust = function () {
    this.noise(1.2, 0.4, 2400);
  };

  AudioBank.prototype.click = function () {
    this.tone(520, 0.06, 'square', 0.15);
  };

  G.AudioBank = AudioBank;
  G.audio = new AudioBank();
})();
