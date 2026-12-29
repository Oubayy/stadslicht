/* Alle geluiden worden hier live gemaakt met Web Audio, er zijn geen geluidsbestanden. */
(function () {
  'use strict';
  let ctx, master, wet, rainGain, muted = false, vol = 0.8;
  const PENTA = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3];
  const hz = i => 293.66 * PENTA[((i % 5) + 5) % 5] * Math.pow(2, Math.floor(i / 5));

  function boot() {
    if (ctx) { if (ctx.state !== 'running') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : vol;
    master.connect(comp); comp.connect(ctx.destination);
    // Zachte galm, zodat alles klinkt alsof het buiten over de stad gaat
    const len = ctx.sampleRate * 2.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    wet = ctx.createGain(); wet.gain.value = 0.32;
    wet.connect(conv); conv.connect(master);
  }
  const ok = () => ctx && ctx.state === 'running' && !muted;

  function tone(f, { at = 0, dur = 0.3, type = 'sine', g = 0.2, to = 0, rev = 1, attack = 0.004 } = {}) {
    if (!ok()) return;
    const t = ctx.currentTime + at, o = ctx.createOscillator(), a = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(g, t + attack);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(a); a.connect(master);
    if (rev) a.connect(wet);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function bell(f, { at = 0, g = 0.16, dur = 2.4 } = {}) {
    [[1, 1, 1], [2, 0.5, 0.7], [2.76, 0.35, 0.5], [5.4, 0.16, 0.25]].forEach(([r, a, d]) => tone(f * r, { at, g: g * a, dur: dur * d }));
  }
  function noise({ at = 0, dur = 0.4, g = 0.2, from = 2000, to = 400, q = 0.8, type = 'bandpass' } = {}) {
    if (!ok()) return;
    const t = ctx.currentTime + at, n = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(); s.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const a = ctx.createGain();
    a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(a); a.connect(master); a.connect(wet);
    s.start(t);
  }

  let lastTick = 0;
  const S = {
    boot,
    setMuted(m) { muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : vol, ctx.currentTime, 0.02); },
    setVolume(v) { vol = v; if (master && !muted) master.gain.setTargetAtTime(v, ctx.currentTime, 0.02); },

    click() { tone(660, { dur: 0.07, g: 0.07, type: 'triangle', rev: 0 }); },
    start() { [0, 2, 4].forEach((n, i) => tone(hz(n), { at: i * 0.09, dur: 0.5, g: 0.14, type: 'triangle' })); },
    pause() { tone(hz(4), { dur: 0.3, g: 0.12, type: 'triangle' }); tone(hz(1), { at: 0.1, dur: 0.45, g: 0.12, type: 'triangle' }); },

    // Eén raam gaat aan: hoe voller het gebouw, hoe hoger de toon. Elke volle verdieping krijgt een extra klank.
    lamp(i, len, floorDone) {
      const now = performance.now();
      if (now - lastTick < 22) return;
      lastTick = now;
      const n = Math.floor((i / Math.max(1, len)) * 14);
      tone(hz(n), { dur: 0.16, g: 0.11, type: 'triangle' });
      tone(hz(n) * 4, { dur: 0.05, g: 0.025, rev: 0 });
      if (floorDone) { tone(hz(n) * 2, { dur: 0.5, g: 0.07 }); tone(hz(n + 2), { dur: 0.4, g: 0.06 }); }
    },
    lampOff() {
      const now = performance.now();
      if (now - lastTick < 30) return;
      lastTick = now;
      tone(220, { dur: 0.07, g: 0.06, type: 'triangle', to: 150, rev: 0 });
    },
    // Het grote moment na het invullen, groter naarmate je meer gefocust hebt
    confirm(ratio) {
      const n = 3 + Math.round(ratio * 5);
      tone(73.4, { dur: 1.6, g: 0.3, attack: 0.02 });
      tone(146.8, { dur: 1.4, g: 0.16, type: 'triangle', attack: 0.02 });
      for (let i = 0; i < n; i++) tone(hz(i + 2), { at: 0.05 + i * 0.055, dur: 0.9, g: 0.12, type: 'triangle' });
      noise({ dur: 0.9, g: 0.05, from: 900, to: 7000 });
    },
    coin(i, n) {
      const s = 5 + Math.floor((i / Math.max(1, n)) * 10);
      tone(hz(s), { dur: 0.12, g: 0.09 }); tone(hz(s) * 1.5, { at: 0.035, dur: 0.16, g: 0.06 });
    },
    land() {
      tone(150, { to: 38, dur: 0.5, g: 0.5, rev: 0 });
      noise({ dur: 0.35, g: 0.22, from: 700, to: 90, type: 'lowpass' });
      [7, 9, 12].forEach((k, i) => tone(hz(k), { at: 0.12 + i * 0.06, dur: 0.8, g: 0.05 }));
    },
    fill(dur) { tone(220, { to: 880, dur, g: 0.06, type: 'triangle', attack: 0.05 }); },
    badge(i) { bell(hz(5 + i * 2), { g: 0.13, dur: 1.5 }); },
    fanfare() {
      [[0, 0], [2, 0.12], [3, 0.24], [5, 0.38], [7, 0.38], [8, 0.38]].forEach(([k, at]) => {
        tone(hz(k), { at, dur: 0.9, g: 0.13, type: 'sawtooth', attack: 0.02 });
        tone(hz(k) / 2, { at, dur: 0.9, g: 0.1, type: 'triangle' });
      });
    },
    friend() { bell(hz(5), { g: 0.12, dur: 1.4 }); bell(hz(8), { at: 0.13, g: 0.12, dur: 1.8 }); },
    rocket() { tone(320, { to: 1500, dur: 0.55, g: 0.05 }); noise({ dur: 0.55, g: 0.05, from: 600, to: 3500 }); },
    boom() {
      tone(110, { to: 34, dur: 0.6, g: 0.34 });
      noise({ dur: 0.7, g: 0.2, from: 1800, to: 120, type: 'lowpass' });
      for (let i = 0; i < 9; i++) noise({ at: 0.18 + Math.random() * 0.7, dur: 0.04, g: 0.05, from: 5200, to: 3000 });
    },
    focusDone() { [0, 3, 5].forEach((k, i) => bell(hz(k), { at: i * 0.55, g: 0.24, dur: 3.4 })); },
    restDone() { [5, 3, 5, 7].forEach((k, i) => bell(hz(k), { at: i * 0.22, g: 0.18, dur: 1.8 })); },

    // Regen: gefilterde ruis in een lus, alleen op je eigen toestel
    rain(level) {
      if (!ctx) return;
      if (!rainGain) {
        const n = ctx.sampleRate * 6, b = ctx.createBuffer(2, n, ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
          const d = b.getChannelData(c);
          let p = 0;
          for (let i = 0; i < n; i++) {
            const w = Math.random() * 2 - 1;
            p = 0.97 * p + 0.03 * w;
            d[i] = p * 2.2 + w * 0.09 + (Math.random() < 0.0007 ? w * 0.6 : 0);
          }
          for (let i = 0; i < 2000; i++) d[i] = d[i] * (i / 2000) + d[n - 2000 + i] * (1 - i / 2000);
        }
        const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.loopEnd = (n - 2000) / ctx.sampleRate;
        const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 220;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7500;
        rainGain = ctx.createGain(); rainGain.gain.value = 0;
        s.connect(hp); hp.connect(lp); lp.connect(rainGain); rainGain.connect(ctx.destination);
        s.start();
      }
      rainGain.gain.setTargetAtTime(level * 0.55, ctx.currentTime, 0.4);
    }
  };
  window.Sound = S;
})();
