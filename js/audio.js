// Fully synthesized audio engine (WebAudio). No samples are used: every sound is
// generated from oscillators, filtered noise and envelopes, routed through a
// convolution reverb that models a large metallic chamber.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.volume = 0.8;
  }

  async start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await this.ctx.resume(); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4;
    comp.attack.value = 0.005; comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(3.2, 2.6);
    this.reverbSend = ctx.createGain(); this.reverbSend.gain.value = 0.32;
    this.reverbSend.connect(this.reverb).connect(this.master);

    this.dry = ctx.createGain(); this.dry.gain.value = 1;
    this.dry.connect(this.master);
    this.dry.connect(this.reverbSend);

    this.noiseBuf = this._noiseBuffer(4);
    this.brownBuf = this._noiseBuffer(4, 'brown');
    this.enabled = true;
    this._startAmbience();
    this._startEngine();
    this._startExterior();
    this._prepareTravel();
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  get t() { return this.ctx.currentTime; }

  _impulse(seconds, decay) {
    const ctx = this.ctx, rate = ctx.sampleRate, len = Math.floor(seconds * rate);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // early reflections cluster + diffuse tail with metallic coloration
        const early = i < rate * 0.08 && Math.random() < 0.012 ? (Math.random() * 2 - 1) * 0.9 : 0;
        d[i] = (early + (Math.random() * 2 - 1) * Math.pow(1 - t, decay)) * (1 + 0.25 * Math.sin(i * 0.031 + ch));
      }
    }
    return buf;
  }

  _noiseBuffer(seconds, type = 'white') {
    const ctx = this.ctx, len = Math.floor(seconds * ctx.sampleRate);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }

  _noise(type = 'white', loop = true) {
    const s = this.ctx.createBufferSource();
    s.buffer = type === 'brown' ? this.brownBuf : this.noiseBuf;
    s.loop = loop;
    s.loopStart = Math.random() * 2;
    return s;
  }

  _out(pan = 0, reverb = true) {
    const g = this.ctx.createGain();
    let node = g;
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); node = p;
    }
    node.connect(reverb ? this.dry : this.master);
    return g;
  }

  _env(param, t, a, peak, d, sustain = 0, r = 0) {
    param.cancelScheduledValues(t);
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    param.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), t + a + d);
    if (r) param.exponentialRampToValueAtTime(0.0001, t + a + d + r);
  }

  // ---------------- continuous layers ----------------
  _startAmbience() {
    const ctx = this.ctx;
    this.ambGain = ctx.createGain(); this.ambGain.gain.value = 0.0;
    this.ambGain.connect(this.dry);
    this.ambGain.gain.setTargetAtTime(0.22, this.t, 2);
    // deep drone: detuned oscillators through a lowpass
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; lp.Q.value = 0.7;
    lp.connect(this.ambGain);
    const freqs = [41.2, 55, 82.4, 110.3, 164.8];
    this.droneOsc = freqs.map((f, i) => {
      const o = ctx.createOscillator(); o.type = i % 2 ? 'sine' : 'triangle'; o.frequency.value = f;
      o.detune.value = (Math.random() - 0.5) * 12;
      const g = ctx.createGain(); g.gain.value = [0.5, 0.35, 0.12, 0.1, 0.04][i];
      o.connect(g).connect(lp); o.start();
      return o;
    });
    // slow breathing LFO on drone level
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.06;
    lfo.connect(lfoG).connect(this.ambGain.gain); lfo.start();
    // airy room tone
    const n = this._noise('brown');
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 400; bp.Q.value = 0.4;
    const ng = ctx.createGain(); ng.gain.value = 0.12;
    n.connect(bp).connect(ng).connect(this.ambGain); n.start();
    // electrical hum (mains-like) with harmonics, very quiet
    const hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 100;
    const humF = ctx.createBiquadFilter(); humF.type = 'lowpass'; humF.frequency.value = 500;
    const humG = ctx.createGain(); humG.gain.value = 0.012;
    hum.connect(humF).connect(humG).connect(this.ambGain); hum.start();
    this.ambLP = lp;
  }

  // In-flight engine: rhythmic rotor breathing + rumble. intensity 0..1, turbulence 0..1
  _startEngine() {
    const ctx = this.ctx;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0; this.engGain.connect(this.dry);
    const n = this._noise('white');
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 3.5;
    const bpG = ctx.createGain(); bpG.gain.value = 0.35;
    n.connect(bp).connect(bpG).connect(this.engGain); n.start();
    this.engLFO = ctx.createOscillator(); this.engLFO.frequency.value = 0.55;
    const lfoDepth = ctx.createGain(); lfoDepth.gain.value = 320;
    this.engLFO.connect(lfoDepth).connect(bp.frequency);
    const ampLFO = ctx.createGain(); ampLFO.gain.value = 0.25;
    this.engLFO.connect(ampLFO).connect(bpG.gain);
    this.engLFO.start();
    // groan
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 48;
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 48.7;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; lp.Q.value = 4;
    const og = ctx.createGain(); og.gain.value = 0.25;
    o1.connect(lp); o2.connect(lp); lp.connect(og).connect(this.engGain);
    const lpDepth = ctx.createGain(); lpDepth.gain.value = 90;
    this.engLFO.connect(lpDepth).connect(lp.frequency);
    o1.start(); o2.start();
    // turbulence rumble
    this.turbGain = ctx.createGain(); this.turbGain.gain.value = 0; this.turbGain.connect(this.dry);
    const rn = this._noise('brown');
    const rlp = ctx.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 120;
    rn.connect(rlp).connect(this.turbGain); rn.start();
    this.engOsc = [o1, o2];
  }

  setEngine(intensity, turbulence = 0, rate = 0.55) {
    if (!this.enabled) return;
    const t = this.t;
    this.engGain.gain.setTargetAtTime(intensity * 0.32, t, 0.4);
    this.turbGain.gain.setTargetAtTime(turbulence * 0.9, t, 0.15);
    this.engLFO.frequency.setTargetAtTime(rate, t, 0.5);
    for (const o of this.engOsc) o.detune.setTargetAtTime(intensity * 300 + turbulence * 150, t, 0.6);
  }

  setAmbience(level = 1, lowpass = 260) {
    if (!this.enabled) return;
    this.ambGain.gain.setTargetAtTime(0.22 * level, this.t, 0.4);
    this.ambLP.frequency.setTargetAtTime(lowpass, this.t, 0.4);
  }

  // Exterior ambience heard through open doors. Different profiles mix filtered noise.
  _startExterior() {
    const ctx = this.ctx;
    this.extGain = ctx.createGain(); this.extGain.gain.value = 0; this.extGain.connect(this.dry);
    const mk = (type, filterType, freq, q) => {
      const n = this._noise(type);
      const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      n.connect(f).connect(g).connect(this.extGain); n.start();
      return { g, f };
    };
    this.extLayers = {
      wind: mk('brown', 'bandpass', 380, 0.6),
      gust: mk('white', 'bandpass', 900, 1.5),
      rain: mk('white', 'highpass', 2500, 0.3),
      city: mk('brown', 'lowpass', 300, 0.5),
      surf: mk('brown', 'lowpass', 700, 0.4),
      vortex: mk('white', 'bandpass', 220, 2),
    };
    // gust LFOs
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lg = ctx.createGain(); lg.gain.value = 300;
    lfo.connect(lg).connect(this.extLayers.gust.f.frequency); lfo.start();
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.08;
    const lg2 = ctx.createGain(); lg2.gain.value = 260;
    lfo2.connect(lg2).connect(this.extLayers.surf.f.frequency); lfo2.start();
    const lfo3 = ctx.createOscillator(); lfo3.frequency.value = 0.7;
    const lg3 = ctx.createGain(); lg3.gain.value = 150;
    lfo3.connect(lg3).connect(this.extLayers.vortex.f.frequency); lfo3.start();
  }

  setExterior(open, profile = {}) {
    if (!this.enabled) return;
    const t = this.t;
    this.extGain.gain.setTargetAtTime(open * 0.9, t, 0.3);
    for (const [k, layer] of Object.entries(this.extLayers)) {
      layer.g.gain.setTargetAtTime(profile[k] || 0, t, 0.5);
    }
  }

  // ---------------- one-shots ----------------
  click(pan = 0, pitch = 1) {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    const n = this._noise('white', false);
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 3200 * pitch; hp.Q.value = 1.2;
    const g = this._out(pan);
    this._env(g.gain, t, 0.001, 0.5, 0.03);
    n.connect(hp).connect(g); n.start(t); n.stop(t + 0.08);
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1800 * pitch;
    const og = this._out(pan); this._env(og.gain, t, 0.001, 0.05, 0.015);
    o.connect(og); o.start(t); o.stop(t + 0.05);
  }

  toggle(pan = 0, on = true) {
    if (!this.enabled) return;
    this.click(pan, on ? 1 : 0.8);
    const t = this.t, ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(on ? 420 : 300, t);
    o.frequency.exponentialRampToValueAtTime(on ? 200 : 150, t + 0.05);
    const g = this._out(pan); this._env(g.gain, t, 0.002, 0.25, 0.07);
    o.connect(g); o.start(t); o.stop(t + 0.12);
  }

  tick(pan = 0, pitch = 1) {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    const n = this._noise('white', false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 5000 * pitch; bp.Q.value = 4;
    const g = this._out(pan); this._env(g.gain, t, 0.0005, 0.22, 0.012);
    n.connect(bp).connect(g); n.start(t); n.stop(t + 0.03);
  }

  clunk(pan = 0, weight = 1) {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(140 / weight, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    const g = this._out(pan); this._env(g.gain, t, 0.002, 0.9 * Math.min(1.2, weight), 0.22);
    o.connect(g); o.start(t); o.stop(t + 0.3);
    const n = this._noise('white', false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 2;
    const ng = this._out(pan); this._env(ng.gain, t, 0.001, 0.45, 0.06);
    n.connect(bp).connect(ng); n.start(t); n.stop(t + 0.1);
    // metallic ring
    [523, 1187, 1733].forEach((f, i) => {
      const r = ctx.createOscillator(); r.frequency.value = f * (0.95 + Math.random() * 0.1);
      const rg = this._out(pan); this._env(rg.gain, t, 0.001, 0.05 / (i + 1), 0.4);
      r.connect(rg); r.start(t); r.stop(t + 0.5);
    });
  }

  ratchet(pan = 0) { this.tick(pan, 0.6 + Math.random() * 0.15); }

  beep(freq = 880, dur = 0.08, pan = 0, vol = 0.12, type = 'sine') {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = this._out(pan); this._env(g.gain, t, 0.004, vol, dur);
    o.connect(g); o.start(t); o.stop(t + dur + 0.05);
  }

  chirp(up = true) {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(up ? 600 : 1300, t); o.frequency.exponentialRampToValueAtTime(up ? 1300 : 500, t + 0.15);
    const g = this._out(0); this._env(g.gain, t, 0.005, 0.1, 0.16);
    o.connect(g); o.start(t); o.stop(t + 0.25);
  }

  error() { this.beep(220, 0.18, 0, 0.18, 'square'); setTimeout(() => this.beep(180, 0.25, 0, 0.18, 'square'), 200); }

  pump(pan = 0) {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    const n = this._noise('white', false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.5;
    bp.frequency.setValueAtTime(400, t); bp.frequency.exponentialRampToValueAtTime(1800, t + 0.25);
    const g = this._out(pan); this._env(g.gain, t, 0.03, 0.35, 0.25);
    n.connect(bp).connect(g); n.start(t); n.stop(t + 0.35);
    this.clunk(pan, 0.6);
  }

  crankTick(pan = 0) { this.tick(pan, 0.45); }

  sparks(pan = 0, dur = 0.7) {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    for (let i = 0; i < 14; i++) {
      const st = t + Math.random() * dur;
      const n = this._noise('white', false);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500 + Math.random() * 4000;
      const g = this._out(pan + (Math.random() - 0.5) * 0.3);
      this._env(g.gain, st, 0.0005, 0.35 + Math.random() * 0.4, 0.02 + Math.random() * 0.05);
      n.connect(hp).connect(g); n.start(st); n.stop(st + 0.1);
    }
    // electrical buzz
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 120;
    const og = this._out(pan); this._env(og.gain, t, 0.01, 0.1, dur);
    o.connect(og); o.start(t); o.stop(t + dur + 0.1);
  }

  explosion() {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    const n = this._noise('brown', false);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, t); lp.frequency.exponentialRampToValueAtTime(80, t + 1.4);
    const g = this._out(0); this._env(g.gain, t, 0.005, 1.4, 1.6);
    n.connect(lp).connect(g); n.start(t); n.stop(t + 2);
    this.clunk(0, 2);
  }

  // Inharmonic bell partials: the ship's alarm bell.
  // Uses sample if available, otherwise synthesizes.
  bell(strike = 1) {
    if (!this.enabled) return;
    const buf = this.sampleBufs && this.sampleBufs['cloister bell SunoAI'];
    if (buf) {
      const t = this.t, ctx = this.ctx;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain(); g.gain.value = strike * 0.6;
      src.connect(g).connect(this.dry);
      src.start(t);
      return;
    }
    // fallback: synthesized bell
    const t = this.t, ctx = this.ctx;
    const base = 98;
    const partials = [[0.5, 0.5], [1, 1], [1.183, 0.6], [1.506, 0.45], [2, 0.4], [2.514, 0.25], [2.662, 0.2], [3.011, 0.15], [4.166, 0.09]];
    const bus = this._out(0);
    bus.gain.value = 0.18 * strike;
    for (const [ratio, amp] of partials) {
      const o = ctx.createOscillator(); o.frequency.value = base * ratio * 2;
      const g = ctx.createGain();
      const decay = 4.5 / Math.sqrt(ratio);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(amp, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(bus); o.start(t); o.stop(t + decay + 0.1);
    }
  }

  // Sonic screwdriver sample sound
  screwdriver() {
    if (!this.enabled) return;
    const buf = this.sampleBufs && this.sampleBufs['screwdriver SunoAI'];
    if (buf) {
      const t = this.t, ctx = this.ctx;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain(); g.gain.value = 0.5;
      src.connect(g).connect(this.dry);
      src.start(t);
    }
  }

  // Rotor hum sample sound
  rotorHum(duration = 1.5) {
    if (!this.enabled) return;
    const buf = this.sampleBufs && this.sampleBufs['rotor hum SunoAI'];
    if (buf) {
      const t = this.t, ctx = this.ctx;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain(); g.gain.value = 0.4;
      src.connect(g).connect(this.dry);
      src.start(t);
      src.stop(t + duration);
    }
  }

  // Vortex sample sound
  vortexSound(duration = 2) {
    if (!this.enabled) return;
    const buf = this.sampleBufs && this.sampleBufs['vortex SunoAI'];
    if (buf) {
      const t = this.t, ctx = this.ctx;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain(); g.gain.value = 0.3;
      src.connect(g).connect(this.dry);
      src.start(t);
      src.stop(t + duration);
    }
  }

  doorCreak(opening = true) {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    // stick-slip creak: pulse train through a resonant filter
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(opening ? 38 : 55, t); o.frequency.linearRampToValueAtTime(opening ? 62 : 32, t + 1.2);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 9;
    bp.frequency.setValueAtTime(opening ? 700 : 950, t); bp.frequency.linearRampToValueAtTime(opening ? 1100 : 650, t + 1.2);
    const g = this._out(0); this._env(g.gain, t, 0.15, 0.18, 1.1);
    o.connect(bp).connect(g); o.start(t); o.stop(t + 1.5);
    setTimeout(() => this.clunk(0, opening ? 0.5 : 1.1), opening ? 50 : 1150);
  }

  // Grinding failure noise (e.g. trying to dematerialise with the brake on).
  // pneumatic sliding door: a short hiss with a soft thud at the end
  slide(open) {
    if (!this.enabled) return;
    const ctx = this.ctx, t = this.t;
    const n = this._noise('white', false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(open ? 2400 : 1400, t); bp.frequency.exponentialRampToValueAtTime(open ? 900 : 2600, t + 0.45);
    const g = this._out(0); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    n.connect(bp).connect(g); n.start(t); n.stop(t + 0.55);
    setTimeout(() => this.clunk(0, 0.35), 420);
  }

  grind(dur = 1.6) {
    if (!this.enabled) return;
    const t = this.t, ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 37;
    const am = ctx.createOscillator(); am.frequency.value = 17;
    const amG = ctx.createGain(); amG.gain.value = 0.5;
    const g = this._out(0);
    am.connect(amG).connect(g.gain);
    this._env(g.gain, t, 0.05, 0.5, dur);
    const n = this._noise('white', false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 6;
    const ng = this._out(0); this._env(ng.gain, t, 0.05, 0.25, dur);
    o.connect(g); n.connect(bp).connect(ng);
    o.start(t); am.start(t); n.start(t); o.stop(t + dur + 0.1); am.stop(t + dur + 0.1); n.stop(t + dur + 0.1);
  }

  // Dematerialisation / materialisation: an original "breathing" mechanical wheeze.
  // ---- take-off / landing wheeze
  // Rendered once in a worker (see travelsound.js), then played through a
  // tape-style echo and a long chamber reverb. A sound file of your own in
  // sounds/demat.mp3 or sounds/mat.mp3 replaces the synthesized version.
  _prepareTravel() {
    this.travelBufs = {};
    this._travelWaiting = {};
    const want = [['demat', 9], ['mat', 9], ['mat', 3]];
    try {
      this._worker = new Worker(new URL('./travelworker.js', import.meta.url), { type: 'module' });
      this._worker.onmessage = (e) => {
        const { key, L, R } = e.data;
        const buf = this.ctx.createBuffer(2, L.length, this.ctx.sampleRate);
        buf.copyToChannel(L, 0); buf.copyToChannel(R, 1);
        this.travelBufs[key] = buf;
        const w = this._travelWaiting[key]; if (w) { delete this._travelWaiting[key]; w(); }
      };
      for (const [kind, duration] of want) this._worker.postMessage({ key: `${kind}:${duration}`, kind, duration, sampleRate: this.ctx.sampleRate });
    } catch (err) { console.warn('travel sound worker unavailable', err); }
    // optional user-supplied recordings
    this.userTravel = {};
    for (const kind of ['demat', 'mat']) {
      fetch(`sounds/${kind}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((ab) => ab && this.ctx.decodeAudioData(ab))
        .then((buf) => { if (buf) { this.userTravel[kind] = buf; console.info(`using sounds/${kind}.mp3`); } }).catch(() => {});
    }
    // load SunoAI sample sounds
    this.sampleBufs = {};
    const samples = ['cloister bell SunoAI', 'rotor hum SunoAI', 'screwdriver SunoAI', 'vortex SunoAI'];
    for (const name of samples) {
      fetch(`sounds/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((ab) => ab && this.ctx.decodeAudioData(ab))
        .then((buf) => { if (buf) { this.sampleBufs[name] = buf; console.info(`loaded sounds/${name}.mp3`); } }).catch(() => {});
    }
  }

  _travelChain() {
    const ctx = this.ctx;
    const input = ctx.createGain();
    // tape echo: slightly wobbling delay with darkening repeats
    const delay = ctx.createDelay(2); delay.delayTime.value = 0.34;
    const wob = ctx.createOscillator(); wob.frequency.value = 0.7;
    const wobG = ctx.createGain(); wobG.gain.value = 0.004;
    wob.connect(wobG).connect(delay.delayTime); wob.start();
    const fb = ctx.createGain(); fb.gain.value = 0.42;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 2600;
    const echoOut = ctx.createGain(); echoOut.gain.value = 0.5;
    input.connect(delay); delay.connect(tone).connect(fb).connect(delay); tone.connect(echoOut);
    // extra-long send into the room reverb for that huge, hollow space
    const wet = ctx.createGain(); wet.gain.value = 0.9;
    const out = ctx.createGain();
    input.connect(out); echoOut.connect(out);
    out.connect(this.dry); out.connect(wet).connect(this.reverbSend);
    return { input, stop: (at) => { wob.stop(at + 6); } };
  }

  // Length of a phase when a recording is in use, so the landing ends with the sound.
  travelLength(kind, fallback) {
    const u = this.userTravel && this.userTravel[kind];
    return u ? Math.max(fallback, u.duration - 0.3) : fallback;
  }

  stopTravel(fade = 0.6) {
    const c = this._travelCur; this._travelCur = null;
    if (!c || !this.ctx) return;
    const t = this.t;
    c.g.gain.cancelScheduledValues(t); c.g.gain.setValueAtTime(c.g.gain.value, t);
    c.g.gain.linearRampToValueAtTime(0.0001, t + fade);
    try { c.src.stop(t + fade + 0.05); } catch { /* already stopped */ }
    if (c.timer) clearTimeout(c.timer);
  }

  travel(kind = 'demat', duration = 9) {
    if (!this.enabled) return;
    this.stopTravel(0.5);
    const ctx = this.ctx;
    const user = this.userTravel && this.userTravel[kind];
    const key = `${kind}:${duration}`;
    const play = () => {
      const buf = user || this.travelBufs[key];
      if (!buf) return false;
      const t = this.t;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain(); g.gain.value = user ? 1 : 0.85;
      const cur = { src, g, timer: 0 };
      this._travelCur = cur;
      src.onended = () => { if (this._travelCur === cur) this._travelCur = null; };
      if (user) {
        // a recording already has its own echo: play it straight into the room.
        // A landing shorter than the recording uses its final part, so the
        // landing still ends with the recording's ending.
        src.connect(g).connect(this.dry);
        const offset = kind === 'mat' ? Math.max(0, buf.duration - duration - 0.3) : 0;
        src.start(t, offset);
      } else {
        const chain = this._travelChain();
        src.connect(g).connect(chain.input);
        src.start(t);
        chain.stop(t + buf.duration);
        if (kind === 'mat') cur.timer = setTimeout(() => this.clunk(0, 1.4), (duration - 0.05) * 1000);
      }
      return true;
    };
    if (play()) return;
    // not rendered yet (only possible in the first second or so): play as soon as it is
    if (this._worker) {
      if (!this._travelWaiting[key]) this._worker.postMessage({ key, kind, duration, sampleRate: ctx.sampleRate });
      this._travelWaiting[key] = () => play();
    }
  }

  telepathic(on) {
    if (!this.enabled) return;
    if (on) {
      if (this._tele) return;
      const ctx = this.ctx;
      const g = this._out(0); g.gain.value = 0; g.gain.setTargetAtTime(0.08, this.t, 0.3);
      const os = [220, 277.2, 329.6, 440].map((f) => {
        const o = ctx.createOscillator(); o.frequency.value = f; o.detune.value = Math.random() * 8;
        const lfo = ctx.createOscillator(); lfo.frequency.value = 3 + Math.random() * 3;
        const lg = ctx.createGain(); lg.gain.value = 6;
        lfo.connect(lg).connect(o.detune); lfo.start();
        o.connect(g); o.start(); return [o, lfo];
      });
      this._tele = { g, os };
    } else if (this._tele) {
      const { g, os } = this._tele; this._tele = null;
      g.gain.setTargetAtTime(0, this.t, 0.15);
      setTimeout(() => os.forEach(([o, l]) => { o.stop(); l.stop(); }), 800);
    }
  }
}

export const audio = new AudioEngine();
