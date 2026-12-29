/* De stad op canvas. Elke sessie is een gebouw, elk raam is één minuut, elk verlicht raam is een gefocuste minuut. */
(function () {
  'use strict';
  const L = window.Logic;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  /* ── Kleuren van de lucht: boven, midden, laag, horizon ── */
  const PAL = {
    dusk: ['#123f4e', '#2c6a75', '#b58a86', '#f2b088'],
    night: ['#07202b', '#0e3945', '#1b5560', '#3d7d80'],
    predawn: ['#0f3642', '#27606c', '#9a8a92', '#eaa98c'],
    dawn: ['#17596b', '#2b7a84', '#e2b88a', '#ffdba6'],
    pause: ['#12333c', '#224a52', '#3a6068', '#5b7f84']
  };
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const css = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const toPal = n => PAL[n].map(rgb);
  const mixPal = (a, b, t) => a.map((c, i) => mix(c, b[i], t));
  const smooth = (a, b, x) => { const t = L.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

  function skyFor(kind, p) {
    if (kind === 'focus') {
      const n = mixPal(toPal('dusk'), toPal('night'), smooth(0, 0.12, p));
      return mixPal(n, toPal('predawn'), smooth(0.9, 1, p));
    }
    if (kind === 'break') return mixPal(toPal('predawn'), toPal('dawn'), smooth(0, 0.25, p));
    return toPal(kind === 'pause' ? 'pause' : 'dusk');
  }

  /* ── Silhouetten op de achtergrond: trapgevels, torens, een kraan ── */
  function outline(ctx, b, base) {
    const { x, w, h, kind } = b, y = base - h;
    ctx.beginPath();
    if (kind === 'step') {
      const n = 4, sw = w / (n * 2 + 1), sh = Math.min(h * 0.09, sw * 1.1);
      ctx.moveTo(x, base); ctx.lineTo(x, y + n * sh);
      for (let i = 0; i < n; i++) { ctx.lineTo(x + sw * (i + 1), y + (n - i) * sh); ctx.lineTo(x + sw * (i + 1), y + (n - i - 1) * sh); }
      for (let i = 0; i < n; i++) { ctx.lineTo(x + w - sw * (n - i), y + i * sh); ctx.lineTo(x + w - sw * (n - i), y + (i + 1) * sh); }
      ctx.lineTo(x + w, y + n * sh); ctx.lineTo(x + w, base);
    } else if (kind === 'spire') {
      const c = x + w / 2, t = w * 0.62;
      ctx.moveTo(x, base); ctx.lineTo(x, y + h * 0.5); ctx.lineTo(c - t / 2, y + h * 0.42); ctx.lineTo(c - t / 2, y + h * 0.3);
      ctx.lineTo(c, y); ctx.lineTo(c + t / 2, y + h * 0.3); ctx.lineTo(c + t / 2, y + h * 0.42); ctx.lineTo(x + w, y + h * 0.5); ctx.lineTo(x + w, base);
    } else if (kind === 'roof') {
      ctx.moveTo(x, base); ctx.lineTo(x, y + w * 0.4); ctx.lineTo(x + w / 2, y); ctx.lineTo(x + w, y + w * 0.4); ctx.lineTo(x + w, base);
    } else if (kind === 'round') {
      ctx.moveTo(x, base); ctx.lineTo(x, y + w / 2); ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); ctx.lineTo(x + w, base);
    } else {
      ctx.rect(x, y, w, h);
    }
    ctx.closePath(); ctx.fill();
  }
  function row(w, seed, min, max, wmin, wmax, kinds) {
    const r = rng(seed), out = [];
    let x = -20;
    while (x < w + 20) {
      const bw = wmin + r() * (wmax - wmin), kind = kinds[Math.floor(r() * kinds.length)];
      const tall = kind === 'spire' ? 1.5 : 1;
      out.push({ x, w: kind === 'spire' ? bw * 0.75 : bw, h: (min + r() * (max - min)) * tall, kind });
      x += bw * (0.92 + r() * 0.2);
    }
    return out;
  }
  function crane(ctx, x, base, h) {
    ctx.lineWidth = Math.max(1.5, h * 0.018); ctx.beginPath();
    ctx.moveTo(x, base); ctx.lineTo(x, base - h);
    ctx.moveTo(x - h * 0.2, base - h * 0.86); ctx.lineTo(x + h * 0.55, base - h * 0.86);
    ctx.moveTo(x - h * 0.2, base - h * 0.86); ctx.lineTo(x, base - h); ctx.lineTo(x + h * 0.55, base - h * 0.86);
    ctx.moveTo(x + h * 0.42, base - h * 0.86); ctx.lineTo(x + h * 0.42, base - h * 0.6);
    ctx.stroke();
  }

  /* ── Een sessiegebouw ── */
  function towerSize(len, c) {
    const cols = L.cols(len), rows = Math.ceil(len / cols);
    return { cols, rows, w: cols * c + c * 0.9, h: rows * c * 1.2 + c * 1.1 };
  }
  function tower(ctx, x, base, t, c, color, pal) {
    const s = towerSize(t.len, c), y = base - s.h, r = rng(hash(t.id));
    const body = mix(rgb('#0a2029'), pal[1], 0.12);
    const roof = Math.floor(r() * 4);
    ctx.fillStyle = css(body);
    if (roof === 0) ctx.fillRect(x + s.w * 0.46, y - c * 2.6, Math.max(1, c * 0.16), c * 2.6);
    if (roof === 1) { ctx.fillRect(x + s.w * 0.2, y - c * 1.1, s.w * 0.32, c * 1.1); ctx.fillRect(x + s.w * 0.6, y - c * 0.6, s.w * 0.2, c * 0.6); }
    if (roof === 2) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + s.w, y - c * 1.5); ctx.lineTo(x + s.w, y); ctx.fill(); }
    if (roof === 3) ctx.fillRect(x + s.w * 0.15, y - c * 0.8, s.w * 0.7, c * 0.8);
    ctx.fillRect(x, y, s.w, s.h);
    ctx.fillStyle = css(mix(body, pal[2], 0.35)); ctx.fillRect(x, y, Math.max(1, c * 0.14), s.h);
    const lit = rgb(color), off = mix(body, [255, 255, 255], 0.1);
    for (let i = 0; i < t.len; i++) {
      const cx = x + c * 0.55 + (i % s.cols) * c, cy = base - c * 0.6 - (Math.floor(i / s.cols) + 1) * c * 1.2 + c * 0.3;
      const v = r();
      ctx.fillStyle = i < t.lit ? css(mix(lit, v > 0.5 ? [255, 255, 255] : body, v > 0.5 ? (v - 0.5) * 0.5 : (0.5 - v) * 0.35)) : css(off);
      ctx.fillRect(cx, cy, c * 0.66, c * 0.82);
    }
    return s;
  }
  function side(ctx, towers, from, dir, width, base, maxH, color, pal, drop, maxC) {
    if (!towers.length) return;
    let list = towers, c;
    const gap = c => c * 0.9;
    const fits = (l, c) => l.reduce((a, t) => a + towerSize(t.len, c).w + gap(c), 0) <= width;
    const top = Math.max(...towers.map(t => Math.ceil(t.len / L.cols(t.len)) * 1.2 + 3.7));
    for (;;) {
      c = Math.min(maxC || 13, maxH / top);
      while (c > 3.4 && !fits(list, c)) c -= 0.25;
      if (fits(list, c) || list.length < 2) break;
      list = list.slice(1);
    }
    let x = from;
    for (const t of list) {
      const s = towerSize(t.len, c);
      const left = dir > 0 ? x : x - s.w;
      let y = base;
      if (drop && drop.id === t.id) y -= drop.off;
      const g = ctx.createLinearGradient(0, base - s.h * 1.2, 0, base);
      g.addColorStop(0, css(rgb(color), 0)); g.addColorStop(1, css(rgb(color), 0.2 * (t.lit / t.len)));
      ctx.fillStyle = g; ctx.fillRect(left - c * 0.8, base - s.h * 1.2, s.w + c * 1.6, s.h * 1.2);
      tower(ctx, left, y, t, c, color, pal);
      x += dir * (s.w + gap(c));
    }
  }

  /* Tekent alles in één keer. Wordt ook gebruikt voor de dagkaart. */
  function paint(cv, w, h, dpr, o) {
    const ctx = cv.getContext('2d'), pal = o.pal;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const waterH = o.water === undefined ? L.clamp(h * 0.12, 70, 110) : o.water, base = h - waterH;
    const sky = ctx.createLinearGradient(0, 0, 0, base);
    [0, 0.45, 0.82, 1].forEach((p, i) => sky.addColorStop(p, css(pal[i])));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, base);

    const dark = 1 - L.clamp((pal[0][1] - 32) / 40, 0, 1), r = rng(7);
    for (let i = 0; i < 110; i++) {
      const x = r() * w, y = Math.pow(r(), 1.6) * base * 0.7, s = 0.5 + r() * 1.1;
      ctx.fillStyle = `rgba(240,246,240,${(0.12 + r() * 0.75) * (0.18 + dark * 0.82)})`;
      ctx.fillRect(x, y, s, s);
    }

    if (o.orb) {
      const p = o.orb.p, a = Math.PI * (1 - p);
      const rx = w * 0.42, top = o.orb.top || 0.13;
      const cx = w / 2 + Math.cos(a) * rx, cy = base * 0.62 - Math.sin(a) * base * (0.62 - top);
      const R = L.clamp(Math.min(w, h) * 0.034, 14, 30), sun = o.orb.kind === 'sun';
      ctx.fillStyle = 'rgba(246,238,216,.28)';
      for (let i = 0; i <= 50; i++) {
        const b = Math.PI * (1 - i / 50);
        ctx.globalAlpha = i / 50 <= p ? 1 : 0.45;
        ctx.beginPath(); ctx.arc(w / 2 + Math.cos(b) * rx, base * 0.62 - Math.sin(b) * base * (0.62 - top), i % 10 ? 1 : 2.1, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
      const glow = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 5);
      glow.addColorStop(0, sun ? 'rgba(255,214,140,.55)' : 'rgba(246,238,216,.32)'); glow.addColorStop(1, 'rgba(246,238,216,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, R * 5, 0, 7); ctx.fill();
      ctx.fillStyle = sun ? '#ffe2a3' : '#f6eed8'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
      if (!sun) {
        ctx.save(); ctx.clip(); ctx.fillStyle = 'rgba(150,150,140,.28)';
        [[-0.35, -0.2, 0.26], [0.3, 0.25, 0.32], [0.15, -0.5, 0.16], [-0.2, 0.55, 0.18]].forEach(([dx, dy, k]) => { ctx.beginPath(); ctx.arc(cx + dx * R, cy + dy * R, k * R, 0, 7); ctx.fill(); });
        ctx.beginPath(); ctx.arc(cx + R * 0.55, cy + R * 0.1, R * 1.25, 0, 7); ctx.fillStyle = 'rgba(20,50,60,.14)'; ctx.fill(); ctx.restore();
      }
    }

    const k = L.clamp(h / 850, 0.55, 1.15), tone = (t) => css(mix(mix(pal[3], pal[2], 0.45), rgb('#0c2731'), t));
    ctx.fillStyle = tone(0.34); row(w, 11, 90 * k, 200 * k, 34 * k, 78 * k, ['flat', 'spire', 'flat', 'roof', 'flat', 'round']).forEach(b => outline(ctx, b, base));
    ctx.strokeStyle = tone(0.45); crane(ctx, w * 0.12, base, 260 * k); crane(ctx, w * 0.79, base, 225 * k);
    ctx.fillStyle = tone(0.6); row(w, 29, 58 * k, 128 * k, 30 * k, 62 * k, ['step', 'step', 'roof', 'flat', 'step', 'spire']).forEach(b => outline(ctx, b, base));
    const near = row(w, 53, 26 * k, 74 * k, 26 * k, 54 * k, ['step', 'roof', 'flat', 'step', 'flat']);
    ctx.fillStyle = tone(0.8); near.forEach(b => outline(ctx, b, base));

    const mid = w / 2, maxH = o.maxH || base * 0.4, cg = Math.max(6, w * 0.012);
    side(ctx, o.sides[0].towers, mid - cg, -1, mid - cg - 12, base, maxH, o.sides[0].color, pal, o.drop, o.maxC);
    side(ctx, o.sides[1].towers, mid + cg, 1, mid - cg - 12, base, maxH, o.sides[1].color, pal, o.drop, o.maxC);

    // Kade en water, met de stad gespiegeld erin
    const ink = rgb('#0c2a33');
    ctx.fillStyle = css(mix(ink, pal[2], 0.25)); ctx.fillRect(0, base, w, waterH);
    ctx.save(); ctx.globalAlpha = 0.5; ctx.translate(0, base + waterH); ctx.scale(1, -1);
    ctx.drawImage(cv, 0, (base - waterH * 1.7) * dpr, w * dpr, waterH * 1.7 * dpr, 0, 0, w, waterH); ctx.restore();
    const q = rng(91);
    for (let i = 0; i < 46; i++) {
      const y = base + 3 + Math.pow(q(), 0.8) * (waterH - 4), lw = 30 + q() * w * 0.22;
      ctx.fillStyle = css(q() > 0.6 ? mix(ink, pal[3], 0.5) : ink, 0.3); ctx.fillRect(q() * w - lw / 2, y, lw, 1 + q() * 1.6);
    }
    const fade = ctx.createLinearGradient(0, base, 0, h);
    fade.addColorStop(0, css(ink, 0)); fade.addColorStop(1, css(ink, o.fade === false ? 0.35 : 1));
    ctx.fillStyle = fade; ctx.fillRect(0, base, w, waterH);
    ctx.fillStyle = css(mix(ink, pal[2], 0.12)); ctx.fillRect(0, base - 2, w, 3);
  }

  const bounce = t => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; };

  /* ── Het grote decor bovenaan ── */
  function hero(cv) {
    let st = { kind: 'idle', p: 0, sides: [{ towers: [], color: '#ffffff' }, { towers: [], color: '#ffffff' }] };
    let cur = skyFor('idle', 0), from = null, t0 = 0, drop = null, raf = 0, w = 0, h = 0;
    function frame(now) {
      raf = 0;
      let busy = false;
      const goal = skyFor(st.kind, st.p);
      if (from) {
        const t = Math.min(1, (now - t0) / 1800);
        cur = mixPal(from, goal, t * t * (3 - 2 * t));
        if (t < 1) busy = true; else from = null;
      } else cur = goal;
      let d = null;
      if (drop) {
        const t = Math.min(1, (now - drop.t0) / 900);
        d = { id: drop.id, off: (1 - bounce(t)) * h * 0.7 };
        if (!drop.hit && t > 0.36) { drop.hit = true; drop.onLand(); }
        if (t < 1) busy = true; else drop = null;
      }
      const dpr = Math.min(2, devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      if (w && h) paint(cv, w, h, dpr, {
        pal: cur, sides: st.sides, drop: d,
        orb: st.bare ? null : st.kind === 'idle' ? { p: 0.5, kind: 'moon' } : { p: st.p, kind: st.kind === 'break' || st.sun ? 'sun' : 'moon' }
      });
      if (busy) ask();
    }
    const ask = () => { if (!raf) raf = requestAnimationFrame(frame); };
    new ResizeObserver(() => { w = cv.clientWidth; h = cv.clientHeight; ask(); }).observe(cv);
    return {
      set(n) {
        if (n.kind !== st.kind && !still.matches) { from = cur; t0 = performance.now(); }
        st = n; ask();
      },
      drop(id, onLand) {
        if (still.matches) { onLand(); ask(); return; }
        drop = { id, t0: performance.now(), hit: false, onLand }; ask();
      }
    };
  }

  /* ── Regen op een eigen laag, zodat de stad niet steeds opnieuw getekend hoeft ── */
  function rain(cv) {
    let on = false, timer = 0, drops = [];
    function step() {
      const w = cv.clientWidth, h = cv.clientHeight, ctx = cv.getContext('2d');
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      if (!drops.length) for (let i = 0; i < 90; i++) drops.push({ x: Math.random(), y: Math.random(), v: 0.03 + Math.random() * 0.035 });
      ctx.clearRect(0, 0, w, h); ctx.strokeStyle = 'rgba(214,236,238,.3)'; ctx.lineWidth = 1; ctx.beginPath();
      for (const d of drops) {
        d.y += d.v; if (d.y > 1) { d.y = -0.05; d.x = Math.random(); }
        const x = d.x * w, y = d.y * h; ctx.moveTo(x, y); ctx.lineTo(x - 2, y + d.v * 420);
      }
      ctx.stroke();
    }
    const sync = () => {
      clearInterval(timer);
      if (on && !document.hidden && !still.matches) timer = setInterval(step, 40);
      else if (!on) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
    };
    document.addEventListener('visibilitychange', sync);
    return { set(v) { if (v !== on) { on = v; sync(); } } };
  }

  /* ── Vuurwerk en vliegende lichtjes, boven alles ── */
  function fx(cv) {
    let parts = [], raf = 0, prev = 0;
    const ctx = cv.getContext('2d');
    function size() { const d = Math.min(2, devicePixelRatio || 1); cv.width = innerWidth * d; cv.height = innerHeight * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
    function loop(now) {
      raf = 0;
      const dt = Math.min(0.05, (now - prev) / 1000 || 0.016); prev = now;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      parts = parts.filter(p => p.step(dt, now));
      if (parts.length) raf = requestAnimationFrame(loop); else ctx.clearRect(0, 0, innerWidth, innerHeight);
    }
    function add(p) {
      if (!parts.length) { size(); prev = performance.now(); }
      parts.push(p); if (!raf) raf = requestAnimationFrame(loop);
    }
    function burst(x, y, color, n = 60, power = 260) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.2, v = power * (0.35 + Math.random() * 0.75);
        let px = x, py = y, vx = Math.cos(a) * v, vy = Math.sin(a) * v, life = 0;
        const max = 0.9 + Math.random() * 0.8, c = Math.random() < 0.22 ? '#fff8e6' : color, s = 1.6 + Math.random() * 1.8;
        add({ step(dt) {
          life += dt; const ox = px, oy = py;
          vx *= 1 - 1.7 * dt; vy = vy * (1 - 1.7 * dt) + 190 * dt; px += vx * dt; py += vy * dt;
          const k = 1 - life / max; if (k <= 0) return false;
          ctx.globalAlpha = k; ctx.strokeStyle = c; ctx.lineWidth = s * k + 0.4; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(ox - vx * 0.02, oy - vy * 0.02); ctx.lineTo(px, py); ctx.stroke(); ctx.globalAlpha = 1; return true;
        } });
      }
    }
    return {
      burst: (...a) => { if (!still.matches) burst(...a); },
      rocket(x, y, color, onBoom) {
        if (still.matches) { onBoom && onBoom(); return; }
        const y0 = innerHeight + 10; let t = 0;
        const wob = (Math.random() - 0.5) * 60;
        add({ step(dt) {
          t += dt / 0.6; const e = 1 - Math.pow(1 - Math.min(1, t), 2), cy = y0 + (y - y0) * e, cx = x + wob * (1 - e);
          ctx.globalAlpha = 0.9; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, 7); ctx.fill();
          ctx.globalAlpha = 0.35; ctx.fillRect(cx - 0.8, cy, 1.6, 26 * (1 - e) + 4); ctx.globalAlpha = 1;
          if (t >= 1) { burst(x, y, color, 70, 300); onBoom && onBoom(); return false; } return true;
        } });
      },
      // Elke gefocuste minuut vliegt als lichtje naar je totaal
      fly(points, to, color, each, done) {
        const n = points.length;
        if (!n || still.matches) { points.forEach((_, i) => each(i)); done(); return; }
        const gap = Math.min(45, 1300 / n); let left = n;
        points.forEach((p, i) => {
          const t0 = performance.now() + i * gap, dur = 620, mx = (p.x + to.x) / 2 + (Math.random() - 0.5) * 160, my = Math.min(p.y, to.y) - 60 - Math.random() * 90;
          add({ step(dt, now) {
            const t = (now - t0) / dur; if (t < 0) return true;
            const e = t * t * (3 - 2 * t), a = 1 - e, x = a * a * p.x + 2 * a * e * mx + e * e * to.x, y = a * a * p.y + 2 * a * e * my + e * e * to.y;
            if (t >= 1) { each(i); if (!--left) done(); return false; }
            ctx.fillStyle = color; ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
            ctx.globalAlpha = 1; ctx.fillStyle = '#fff8e6'; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill(); return true;
          } });
        });
      }
    };
  }

  window.Scene = { hero, rain, fx, paint, skyFor, still };
})();
