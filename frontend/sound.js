// Small synthesised sound effects (Web Audio, no audio files).
// Nothing plays until the user interacts, and everything respects the header's sound toggle.
(() => {
  const STORAGE_KEY = 'rc-sound';
  let ctx = null;
  let master = null;
  let noiseBuffer = null;

  function isEnabled() {
    try {
      return localStorage.getItem(STORAGE_KEY) !== 'off';
    } catch {
      return true;
    }
  }

  function setEnabled(on) {
    try {
      localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    } catch {
      // storage unavailable: the toggle just won't persist
    }
  }

  function audio() {
    if (!isEnabled()) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
      master = ctx.createGain();
      master.gain.value = 0.25;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function noise(c) {
    if (!noiseBuffer) {
      noiseBuffer = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    return noiseBuffer;
  }

  // A filtered burst of noise with a fast attack and exponential decay
  function burst(c, at, { duration, frequency, q = 1, gain = 1, type = 'bandpass' }) {
    const src = c.createBufferSource();
    src.buffer = noise(c);
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    src.connect(filter).connect(env).connect(master);
    src.start(at, Math.random() * 0.5);
    src.stop(at + duration + 0.02);
  }

  // Camera shutter: blade open, blade close
  function shutter() {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    burst(c, t, { duration: 0.03, frequency: 4200, q: 0.9, gain: 0.9 });
    burst(c, t, { duration: 0.025, frequency: 1100, q: 2, gain: 0.45 });
    burst(c, t + 0.07, { duration: 0.045, frequency: 3000, q: 0.8, gain: 0.75 });
    burst(c, t + 0.07, { duration: 0.035, frequency: 800, q: 2, gain: 0.4 });
  }

  // Graphite scratch: a few tiny, uneven strokes
  function pencil() {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    for (let i = 0; i < 5; i++) {
      burst(c, t + i * 0.018 + Math.random() * 0.006, {
        duration: 0.022,
        frequency: 2600 + Math.random() * 900,
        q: 3,
        gain: 0.18 + Math.random() * 0.14,
      });
    }
  }

  // Rubber stamp: a dull thump on the table
  function stamp() {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(50, t + 0.14);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(env).connect(master);
    osc.start(t);
    osc.stop(t + 0.18);
    burst(c, t, { duration: 0.07, frequency: 650, type: 'lowpass', gain: 0.55 });
  }

  // A light tap of a fingertip on card: for ordinary clicks
  function tap() {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    burst(c, t, { duration: 0.018, frequency: 2400, q: 1.6, gain: 0.32 });
    burst(c, t, { duration: 0.03, frequency: 420, type: 'lowpass', gain: 0.22 });
  }

  // A page sliding over paper: for switching tabs and pages
  function tab() {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = noise(c);
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(3800, t + 0.13);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.32, t + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    src.connect(filter).connect(env).connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.18);
  }

  // Two dice rattling and settling: quick clatter, then slower, quieter bounces
  function dice() {
    const c = audio();
    if (!c) return;
    let at = c.currentTime;
    let gap = 0.03;
    let gain = 0.75;
    for (let i = 0; i < 9; i++) {
      burst(c, at, { duration: 0.016, frequency: 1800 + Math.random() * 1600, q: 4, gain });
      at += gap + Math.random() * 0.012;
      gap *= 1.22;
      gain *= 0.8;
    }
  }

  window.sfx = { shutter, pencil, stamp, dice, tap, tab, isEnabled, setEnabled };
})();
