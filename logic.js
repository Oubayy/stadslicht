/* Pure rekenlogica: timer, dagen, reeksen, rangen. Geen DOM, dus los te testen. */
(function (root) {
  'use strict';
  const MIN = 60000;
  const DEFAULT_CFG = { focus: 50, rest: 10, autoRest: true };

  const clone = o => JSON.parse(JSON.stringify(o));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pad = n => String(n).padStart(2, '0');

  /* ── Timer ───────────────────────────────────────────────
     Eén gedeeld object. Bij 'running' telt alleen endsAt, dus iedereen
     rekent zelf uit hoeveel tijd er over is en niemand loopt achter. */
  function idle(cfg, last) {
    const t = { phase: 'focus', status: 'idle', len: cfg.focus * MIN, left: cfg.focus * MIN, cfg: clone(cfg) };
    if (last) t.last = clone(last);
    return t;
  }
  const norm = t => (t && t.cfg ? t : idle(DEFAULT_CFG));
  const remaining = (t, now) => (t.status === 'running' ? Math.max(0, t.endsAt - now) : t.left);
  const elapsed = (t, now) => Math.max(0, t.len - remaining(t, now));

  function begin(t, now) {
    const n = clone(t);
    n.status = 'running';
    n.endsAt = now + n.left;
    delete n.left;
    return n;
  }
  function start(t, now, who) {
    t = norm(t);
    if (t.status !== 'idle') return undefined;
    const n = begin(t, now);
    if (n.phase === 'focus') {
      n.sid = who.sid; n.start = now; n.day = dayKey(now); n.joined = { [who.uid]: true };
    }
    return n;
  }
  function pause(t, now) {
    t = norm(t);
    if (t.status !== 'running') return undefined;
    const left = t.endsAt - now;
    if (left <= 0) return undefined;
    const n = clone(t);
    n.status = 'paused'; n.left = left; delete n.endsAt;
    return n;
  }
  function resume(t, now) {
    t = norm(t);
    return t.status === 'paused' ? begin(t, now) : undefined;
  }
  function adjust(t, now, delta) {
    t = norm(t);
    const n = clone(t);
    if (t.status === 'idle') {
      const key = t.phase === 'focus' ? 'focus' : 'rest';
      const m = clamp(Math.round(t.len / MIN + delta / MIN), 1, 180);
      n.len = n.left = m * MIN;
      n.cfg[key] = m;
      return n;
    }
    if (remaining(t, now) + delta < MIN || t.len + delta > 300 * MIN) return undefined;
    n.len += delta;
    if (t.status === 'running') n.endsAt += delta; else n.left += delta;
    return n;
  }
  function configure(t, cfg) {
    t = norm(t);
    const n = clone(t);
    n.cfg = Object.assign({}, t.cfg, cfg);
    if (t.status === 'idle') {
      n.len = n.left = (t.phase === 'focus' ? n.cfg.focus : n.cfg.rest) * MIN;
    }
    return n;
  }
  // 'at' zegt hoe zeker het einde is: tot dat moment weten we dat er echt gestudeerd werd.
  // Zonder account gebruikt p2p.js dat om te kiezen als twee toestellen iets anders bewaard hebben.
  function endFocus(t, end, len, at) {
    const last = { sid: t.sid, start: t.start, day: t.day, end, len, at, joined: clone(t.joined || {}) };
    const rest = t.cfg.rest * MIN;
    const n = { phase: 'break', status: 'idle', len: rest, left: rest, cfg: clone(t.cfg), last };
    return t.cfg.autoRest ? begin(n, end) : n;
  }
  const lastAct = t => (t.act && t.act.at) || t.start;
  function finish(t, now) {
    t = norm(t);
    if (t.phase !== 'focus' || t.status === 'idle') return undefined;
    const m = Math.floor(elapsed(t, now) / MIN);
    return m < 1 ? idle(t.cfg, t.last) : endFocus(t, now, m, t.status === 'paused' ? lastAct(t) : now);
  }
  const toIdle = t => { t = norm(t); return idle(t.cfg, t.last); };

  /* Zet de timer vooruit als er een fase voorbij is. Geeft hetzelfde object
     terug als er niets verandert, zodat je met === kan vergelijken. */
  function advance(t, now) {
    t = norm(t);
    if (t.status !== 'running' || now < t.endsAt) return t;
    // Pas later gemerkt dat de tijd om was? Dan was de site dicht en is dit maar een vermoeden
    if (t.phase === 'focus') return advance(endFocus(t, t.endsAt, Math.round(t.len / MIN), now - t.endsAt < 90000 ? t.endsAt : lastAct(t)), now);
    return idle(t.cfg, t.last);
  }

  /* ── Datums ────────────────────────────────────────────── */
  function dayKey(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function dayDate(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d, 12);
  }
  function shiftDay(key, n) {
    const d = dayDate(key);
    d.setDate(d.getDate() + n);
    return dayKey(d.getTime());
  }

  /* ── Sessies en statistiek ─────────────────────────────── */
  const isTime = v => Number.isFinite(v) && v >= 0 && v < 4102444800000; // tot het jaar 2100
  function sessionList(map) {
    const out = [];
    for (const [id, raw] of Object.entries(map || {})) {
      if (!raw || typeof raw !== 'object') continue;
      const s = raw.len || !raw.own ? raw : Object.assign({}, raw, raw.own), minutes = {};
      if (!isTime(s.start) || !Number.isInteger(s.len) || s.len < 1 || s.len > 600 || !/^\d{4}-\d\d-\d\d$/.test(s.day)) continue;
      for (const [u, v] of Object.entries(s.minutes || {})) if (Number.isFinite(v) && v >= 0) minutes[u] = Math.min(600, Math.round(v));
      if (!raw.len && !Object.keys(minutes).length) continue;
      // Studeerde één van jullie langer door dan de ander wist, dan telt de langste tijd
      const len = Math.max(s.len, ...Object.values(minutes)), full = s.start + len * MIN;
      out.push({ id, start: s.start, end: isTime(s.end) ? (len > s.len ? Math.max(s.end, full) : s.end) : full, len, day: s.day, joined: Object.assign({}, s.joined), minutes });
    }
    return out.sort((a, b) => a.start - b.start);
  }
  function days(list, uids) {
    const by = new Map();
    for (const s of list) {
      if (!by.has(s.day)) by.set(s.day, { day: s.day, sessions: [], total: {}, sum: 0 });
      by.get(s.day).sessions.push(s);
    }
    const out = [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    out.forEach((d, i) => {
      d.n = i + 1;
      for (const u of uids) d.total[u] = d.sessions.reduce((a, s) => a + (s.minutes[u] || 0), 0);
      d.sum = uids.reduce((a, u) => a + d.total[u], 0);
    });
    return out;
  }
  function streak(ds, uid, today) {
    const hit = new Set(ds.filter(d => d.total[uid] > 0).map(d => d.day));
    let k = hit.has(today) ? today : shiftDay(today, -1), n = 0;
    while (hit.has(k)) { n++; k = shiftDay(k, -1); }
    return n;
  }
  function stats(list, ds, uid, today) {
    const mine = list.filter(s => uid in s.minutes);
    const total = mine.reduce((a, s) => a + s.minutes[uid], 0);
    const possible = mine.reduce((a, s) => a + s.len, 0);
    const active = ds.filter(d => d.sessions.some(s => uid in s.minutes));
    const best = active.reduce((a, d) => (!a || d.total[uid] > a.total[uid] ? d : a), null);
    return {
      total, sessions: mine.length,
      avg: active.length ? Math.round(total / active.length) : 0,
      pct: possible ? Math.round((total / possible) * 100) : 0,
      best, bestSession: mine.reduce((a, s) => Math.max(a, s.minutes[uid]), 0),
      streak: streak(ds, uid, today)
    };
  }

  const RANKS = [
    [0, 'Gehucht'], [300, 'Dorp'], [1000, 'Stadje'], [2500, 'Stad'],
    [6000, 'Grootstad'], [12000, 'Metropool'], [25000, 'Wereldstad']
  ];
  function rank(total) {
    let i = 0;
    while (i + 1 < RANKS.length && total >= RANKS[i + 1][0]) i++;
    const next = RANKS[i + 1];
    return {
      i, name: RANKS[i][1], from: RANKS[i][0],
      next: next ? next[1] : null, at: next ? next[0] : RANKS[i][0],
      pct: next ? (total - RANKS[i][0]) / (next[0] - RANKS[i][0]) : 1
    };
  }
  const MILES = [100, 250, 500, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 30000];
  const milestone = (a, b) => MILES.filter(m => a < m && b >= m).pop() || 0;

  /* ── Gebouwen: één raam per minuut ─────────────────────── */
  const cols = len => (len <= 60 ? 5 : len <= 120 ? 8 : 10);

  /* ── Muziek ────────────────────────────────────────────── */
  function musicPos(m, now, dur) {
    const p = Math.max(0, (m.pos || 0) + (m.playing ? (now - m.at) / 1000 : 0));
    return dur > 0 ? p % dur : p;
  }
  function videoId(text) {
    const s = String(text || '').trim();
    if (/^[\w-]{11}$/.test(s)) return s;
    const m = s.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})(?![\w-])/);
    return m ? m[1] : null;
  }

  const slug = s => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '') || 'x';
  const cleanCode = s => String(s || '').toLowerCase().trim().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 40);

  root.Logic = {
    MIN, DEFAULT_CFG, isTime, lastAct, clamp, pad, idle, norm, remaining, elapsed, start, pause, resume, adjust, configure,
    finish, toIdle, advance, dayKey, dayDate, shiftDay, sessionList, days, streak, stats, rank, RANKS,
    milestone, cols, musicPos, videoId, slug, cleanCode
  };
  if (typeof module !== 'undefined') module.exports = root.Logic;
})(typeof window !== 'undefined' ? window : globalThis);
