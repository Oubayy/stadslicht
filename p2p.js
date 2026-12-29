/* Samen zonder account of database. De browsers praten rechtstreeks met elkaar (Trystero, WebRTC).
   Elk toestel bewaart zelf alles. Zodra jullie contact hebben, worden de versies samengevoegd. */
(function (root) {
  'use strict';
  const L = root.Logic || (typeof require !== 'undefined' ? require('./logic.js') : null);
  const clean = o => (o === null || o === undefined ? null : JSON.parse(JSON.stringify(o)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const okPath = p => typeof p === 'string' && p.length < 200 && p.split('/').every(s => /^[\w-][\w.-]*$/.test(s) && s !== '__proto__');

  const okEntry = (p, x) => okPath(p) && Array.isArray(x) && L.isTime(x[1]);
  const okTimer = t => {
    const v = t && t.v, n = Number.isFinite;
    return !!(v && v.cfg && t.vv && n(t.adv) && n(t.ts) && n(v.len) && n(v.cfg.focus) && n(v.cfg.rest) && ['focus', 'break'].includes(v.phase)
      && (v.status === 'running' ? L.isTime(v.endsAt) : ['idle', 'paused'].includes(v.status) && n(v.left)));
  };

  /* ── Het document ────────────────────────────────────────
     Elk gegeven onthoudt wanneer en door welk toestel het geschreven is; het nieuwste wint.
     Wissen laat een grafsteen achter, zodat iets niet terugkomt via een toestel dat offline was.
     De timer heeft eigen regels, want daar mag een oude versie nooit een lopende sessie stoppen. */
  function makeDoc(dev, saved) {
    const e = new Map(Object.entries((saved && saved.e) || {}));
    for (const [k, x] of e) if (!okEntry(k, x)) e.delete(k);
    let timer = saved && okTimer(saved.t) ? saved.t : null, top = 0;
    for (const x of e.values()) top = Math.max(top, x[1]);

    const newer = (a, b) => a[1] !== b[1] ? a[1] > b[1] : a[2] !== b[2] ? a[2] > b[2] : JSON.stringify(a[0]) > JSON.stringify(b[0]);
    function covered(path, ts) {
      const p = path.split('/');
      while (p.pop() && p.length) { const up = e.get(p.join('/')); if (up && up[1] >= ts) return true; }
      return false;
    }
    function put(path, x) {
      if (!okEntry(path, x)) return false;
      const cur = e.get(path);
      if ((cur && !newer(x, cur)) || covered(path, x[1])) return false;
      e.set(path, x); top = Math.max(top, x[1]);
      if (x[0] === null || typeof x[0] === 'object') for (const [k, v] of e) if (k.startsWith(path + '/') && v[1] <= x[1]) e.delete(k);
      return true;
    }
    const order = (a, b) => {
      const ks = new Set([...Object.keys(a), ...Object.keys(b)]); let g = false, l = false;
      for (const k of ks) { const x = a[k] || 0, y = b[k] || 0; if (x > y) g = true; if (x < y) l = true; }
      return g && l ? 'los' : g ? 'na' : l ? 'voor' : 'gelijk';
    };
    // Los van elkaar bediend: lopende focus wint van gepauzeerde, en van twee lopende sessies degene die het eerst begon
    function pick(a, b, now) {
      const live = x => { const t = L.advance(x.v, now); return t.status === 'idle' ? 0 : t.phase !== 'focus' ? 1 : t.status === 'paused' ? 2 : 3; };
      const la = live(a), lb = live(b);
      if (la !== lb) return la > lb ? a : b;
      if (la >= 2 && a.v.start !== b.v.start) return a.v.start < b.v.start ? a : b;
      if (a.ts !== b.ts) return a.ts > b.ts ? a : b;
      return JSON.stringify(a.v) > JSON.stringify(b.v) ? a : b;
    }
    function mergeTimer(x, now) {
      if (!okTimer(x)) return false;
      if (!timer) { timer = clean(x); return true; }
      const before = JSON.stringify(timer), o = order(x.vv, timer.vv);
      if (o === 'na') timer = clean(x);
      else if (o === 'gelijk') {
        if (x.adv > timer.adv || (x.adv === timer.adv && JSON.stringify(x.v) > JSON.stringify(timer.v))) timer = clean(x);
      } else if (o === 'los') {
        const w = clean(pick(x, timer, now)), vv = Object.assign({}, timer.vv);
        for (const k in x.vv) vv[k] = Math.max(vv[k] || 0, x.vv[k]);
        timer = Object.assign(w, { vv });
      }
      return JSON.stringify(timer) !== before;
    }
    function setTimer(v, act, now) {
      const t = timer || { vv: {}, adv: 0, ts: 0 };
      timer = act ? { v: clean(v), vv: Object.assign({}, t.vv, { [dev]: (t.vv[dev] || 0) + 1 }), adv: 0, ts: now } : { v: clean(v), vv: t.vv, adv: t.adv + 1, ts: t.ts };
    }
    // Past een handeling toe. Vanzelf aflopen telt niet als handeling, anders draait een oud toestel nieuwe keuzes terug
    function tx(fn, now) {
      const cur = tree().timer || null, next = fn(cur);
      if (next === undefined || (cur && same(next, cur))) return false;
      setTimer(next, !cur || (!!next.act && !same(next.act, cur.act)), now);
      return true;
    }
    /* Had je zonder verbinding doorgestudeerd, terwijl de ander intussen stopte of iets anders begon?
       Dan bewaren we jouw extra minuten als eigen sessie. 'present' is hoelang de site echt open stond. */
    function rescue(was, uid, now, present) {
      if (!was || was.phase !== 'focus' || was.status === 'idle' || !timer) return false;
      const w = L.advance(timer.v, now), l = w.last, act = w.phase === 'focus' && w.status !== 'idle';
      const had = act && (w.sid === was.sid || (w.status === 'running' && w.start <= was.start)) ? L.elapsed(w, now) : l && l.sid === was.sid ? l.len * L.MIN : 0;
      const run = was.status === 'running', len = Math.floor(((run ? Math.min(L.elapsed(was, now), present) : L.elapsed(was, now)) - had) / L.MIN);
      if (!(len >= 2)) return false;
      const end = run ? now : L.lastAct(was), k = `sessions/${was.sid}-${uid}-${timer.ts.toString(36)}`;
      if (e.has(k + '/len') || covered(k + '/len', 0)) return false;
      const ts = (top = Math.max(top + 1, now));
      for (const [f, v] of Object.entries({ start: end - len * L.MIN, end, len, day: was.day, ['joined/' + uid]: true })) put(`${k}/${f}`, [v, ts, dev]);
      return true;
    }
    function tree() {
      const out = {};
      for (const [path, x] of [...e].sort((a, b) => a[0].split('/').length - b[0].split('/').length)) {
        if (x[0] === null) continue;
        const parts = path.split('/'), leaf = parts.pop(); let o = out;
        for (const p of parts) o = o[p] && typeof o[p] === 'object' ? o[p] : (o[p] = {});
        o[leaf] = clean(x[0]);
      }
      if (timer) {
        out.timer = clean(timer.v);
        const j = out.joined && out.timer.sid && out.joined[out.timer.sid];
        if (j) out.timer.joined = Object.assign({}, out.timer.joined, j);
      }
      delete out.joined;
      return out;
    }
    const live = path => !path.startsWith('joined/') || (timer && path.startsWith(`joined/${timer.v.sid}/`));
    return {
      tree, put, mergeTimer, setTimer, tx, rescue,
      get timer() { return timer; },
      get size() { return e.size + (timer ? 1 : 0); },
      stamp: now => (top = Math.max(top + 1, now)),
      dump() { const o = {}; for (const [k, v] of e) if (live(k)) o[k] = v; return { e: o, t: timer }; },
      merge(d, now) {
        let ch = false;
        if (d && d.t) ch = mergeTimer(d.t, now) || ch;
        for (const [k, v] of Object.entries((d && d.e) || {})) ch = put(k, v) || ch;
        return ch;
      },
      sum() {
        let h = 5381; const add = s => { for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; };
        for (const k of [...e.keys()].filter(live).sort()) { const x = e.get(k); add(`${k}|${x[1]}|${x[2]};`); }
        if (timer) add(JSON.stringify([Object.entries(timer.vv).sort(), timer.adv, timer.v]));
        return h;
      }
    };
  }

  /* ── De winkel: zelfde knoppen als de Firebase-versie ── */
  function p2pStore(code, opt) {
    const key = 'stadslicht:p2p:' + code, T = root.Trystero;
    const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (x) { return null; } };
    const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (x) { /* vol of privévenster */ } };
    let dev = read('stadslicht:toestel');
    if (!dev) { dev = Math.random().toString(36).slice(2, 10); write('stadslicht:toestel', dev); }
    /* De echte tijd komt van de webserver zelf. Zo werkt alles ook als de klok van een toestel fout staat.
       StadsKlok geeft die correctie door aan Trystero, want doorgeefluiken weigeren berichten met een oude tijd. */
    let off = read('stadslicht:klok') || 0, base = null;
    const now = () => Math.round(Date.now() + off); // altijd hele milliseconden: sessienamen worden hiervan gemaakt
    const setOff = v => { off = v; root.StadsKlok = v; write('stadslicht:klok', v); };
    root.StadsKlok = off;
    const klok = (async () => {
      const a = Date.now(), stop = new AbortController(); setTimeout(() => stop.abort(), 2000);
      const r = await fetch(`${location.pathname}?t=${a}`, { method: 'HEAD', cache: 'no-store', signal: stop.signal }), d = Date.parse(r.headers.get('date'));
      if (!d) return;
      base = d + 500 - (a + Date.now()) / 2;
      if (Math.abs(base - off) > 2000) setOff(base);
    })().catch(() => {});

    const doc = makeDoc(dev, read(key));
    if (!doc.size) { // minuten uit de vroegere proefmodus meenemen
      const old = read('stadslicht:kamer:' + code);
      if (old) {
        for (const [id, s] of Object.entries(old.sessions || {})) doc.put('sessions/' + id, [s, s.end || s.start || 0, dev]);
        for (const [id, x] of Object.entries(old.tracks || {})) doc.put('tracks/' + id, [x, x.at || 0, dev]);
      }
    }
    let onRoom = () => {}, onStat = () => {}, uid = null, stat = 'zoekt', send = null, failed = 0;
    // Tot het eerste contact (of 6 seconden) wachten knoppen even, zodat je niet op een oude stand drukt
    let ready = false, done; const settled = new Promise(r => { done = r; });
    const settle = () => { if (!ready) { ready = true; done(); emit(); } };
    const peers = new Map(), tabs = 'BroadcastChannel' in root ? new BroadcastChannel(key) : null;

    const view = () => {
      const t = doc.tree(); t.presence = {};
      for (const [id, p] of peers) if (p.uid && !p.away) (t.presence[p.uid] = t.presence[p.uid] || {})[id] = true;
      return t;
    };
    const emit = () => onRoom(view());
    function save() { doc.merge(read(key), now()); write(key, doc.dump()); } // een ander tabblad kan ook geschreven hebben
    function status(s) { if (s !== stat) { stat = s; onStat(s); } }
    const share = d => { if (send) for (const [id, p] of peers) if (p.ready) send(Object.assign({ k: 'st' }, d), id); if (tabs) tabs.postMessage(d); };
    function take(d, first) {
      const at = now(), was = first && uid && doc.timer ? L.advance(doc.timer.v, at) : null;
      if (!doc.merge(d, at)) return;
      if (was) doc.rescue(was, uid, at, present(was.sid));
      save(); emit();
    }
    // Houdt per sessie bij hoelang de site op dit toestel echt open stond
    const AW = 'stadslicht:aanwezig';
    const present = sid => { const x = read(AW); return x && x.sid === sid ? x.ms : 0; };
    function attend() {
      const v = doc.timer && doc.timer.v; if (!v || v.phase !== 'focus' || v.status !== 'running') return;
      const x = read(AW), n = now();
      write(AW, x && x.sid === v.sid ? { sid: v.sid, at: n, ms: x.ms + L.clamp(n - x.at, 0, 90000) } : { sid: v.sid, at: n, ms: L.clamp(n - v.start, 0, 90000) });
    }
    if (tabs) tabs.onmessage = m => take(m.data);

    /* Klokken gelijkzetten: één toestel is de baas, het andere schuift mee. Wie al een sessie
       had lopen is de baas, zodat zijn timer niet verspringt. */
    const busy = () => { const x = doc.timer && L.advance(doc.timer.v, now()); return !!x && x.status === 'running'; };
    const follows = p => (p.sure !== (base !== null) ? p.sure : p.busy !== p.mine ? p.busy : p.dev < dev) && p.dev !== dev;
    function clock(p, m) {
      const rtt = Date.now() - m.a; p.seen = Date.now();
      p.hits.push({ rtt, d: m.b + rtt / 2 - now() }); if (p.hits.length > 8) p.hits.shift();
      const best = p.hits.reduce((x, y) => (y.rtt < x.rtt ? y : x));
      if (follows(p) && Math.abs(best.d) > 4 && (base === null || Math.abs(off + best.d - base) < 5000)) { setOff(off + best.d); p.hits.forEach(x => { x.d -= best.d; }); }
    }
    const beat = id => send && send({ k: 'ck', a: Date.now() }, id);

    const other = () => [...peers.values()].some(p => p.uid && p.uid !== uid);
    async function hello(id) {
      const p = { uid: null, dev: '', busy: false, sure: false, got: false, mine: busy(), hits: [], seen: Date.now(), ready: false, away: false };
      peers.set(id, p);
      send({ k: 'hi', uid, dev, busy: p.mine, sure: base !== null }, id);
      for (let i = 0; i < 5; i++) { beat(id); await new Promise(r => setTimeout(r, 120)); }
      if (!peers.has(id)) return;
      p.ready = true; send(Object.assign({ k: 'st' }, doc.dump()), id);
    }
    function receive(m, id) {
      const p = peers.get(id); if (!p || !m || typeof m !== 'object') return;
      p.seen = Date.now(); if (p.away) { p.away = false; emit(); }
      if (m.k === 'hi') { p.uid = String(m.uid || ''); p.dev = String(m.dev || ''); p.busy = !!m.busy; p.sure = !!m.sure; if (p.uid !== uid) status('online'); emit(); }
      else if (m.k === 'ck') send({ k: 'ca', a: m.a, b: now() }, id);
      else if (m.k === 'ca') clock(p, m);
      else if (m.k === 'st') { const first = !p.got; p.got = true; take(m, first); if (p.dev !== dev) settle(); }
      else if (m.k === 'sum' && p.ready && m.h !== doc.sum()) send(Object.assign({ k: 'st' }, doc.dump()), id);
    }

    async function connect() {
      await klok;
      const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
      // De doorgeefluiken op internet zien nooit de kamercode zelf, alleen een traag te kraken afgeleide
      const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
      const id = hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('stadslicht-kamer'), iterations: 600000 }, k, 128));
      const relays = opt && opt.relays;
      const room = T.joinRoom({ appId: 'oubayy.github.io/stadslicht', password: code, identity: 'none', relayConfig: relays ? { urls: relays } : { redundancy: 8 } }, id);
      const act = room.makeAction('s');
      send = (m, to) => { act.send(m, { target: to }).catch(() => {}); };
      act.onMessage((m, c) => receive(m, c.peerId));
      room.onPeerJoin(({ peerId }) => { hello(peerId); });
      room.onPeerLeave(({ peerId }) => { peers.delete(peerId); if (stat === 'online' && !other()) status('zoekt'); emit(); });
      room.onError(x => { if (x.code === 'peer-connect-failed' && !other()) { failed = Date.now(); status('geblokkeerd'); } });
      addEventListener('pagehide', () => { attend(); room.leave(); });
      addEventListener('pageshow', x => { if (x.persisted) location.reload(); }); // terug via de browserknop: opnieuw verbinden
      const born = Date.now(); let n = 0;
      setInterval(() => {
        n++;
        for (const [pid, p] of peers) {
          beat(pid);
          if (p.ready && n % 4 === 0) send({ k: 'sum', h: doc.sum() }, pid);
          if (!p.away && Date.now() - p.seen > 17000) { p.away = true; emit(); }
        }
        if (stat === 'geblokkeerd' && Date.now() - failed > 120000) status('zoekt');
        if (!other() && Date.now() - born > 9000) {
          const up = Object.values(T.getRelaySockets()).some(s => s.readyState === 1);
          if (!up) status('los'); else if (stat === 'los') status('zoekt');
        }
      }, 5000);
    }

    return {
      live: true, p2p: true, now, settled, get ready() { return ready; },
      onStatus(f) { onStat = f; f(stat); },
      onRoom(f) { onRoom = f; klok.then(emit); },
      update(paths, at) {
        // Nooit stil iets weigeren: wat niet bewaard kan worden, moet de site weten
        const bad = Object.keys(paths).find(p => !okPath(p)); if (bad) return Promise.reject(new Error('Kan dit niet bewaren: ' + bad));
        const d = { e: {} }, ts = at || doc.stamp(now()); let ch = false;
        const put = (p, v) => { const x = [clean(v), ts, dev]; if (doc.put(p, x)) { d.e[p] = x; ch = true; } };
        for (const [p, v] of Object.entries(paths)) {
          if (p === 'timer/last') { if (doc.timer) { const v2 = clean(doc.timer.v); delete v2.last; doc.setTimer(v2, true, now()); d.t = doc.timer; ch = true; } }
          else if (p.startsWith('timer/joined/')) { if (doc.timer && doc.timer.v.sid) put(`joined/${doc.timer.v.sid}/${p.slice(13)}`, v); }
          else put(p, v);
        }
        if (ch) { save(); share(d); emit(); }
        return Promise.resolve();
      },
      txTimer(fn) {
        if (!doc.tx(fn, now())) return Promise.resolve({ committed: false });
        attend(); save(); share({ e: {}, t: doc.timer }); emit();
        return Promise.resolve({ committed: true });
      },
      enter(id) {
        uid = id; setTimeout(settle, navigator.onLine === false ? 0 : 6000); setInterval(attend, 5000);
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        connect().catch(x => { console.warn('Verbinden lukt niet:', x); status('los'); });
      },
      isOn: v => !!v && Object.keys(v).length > 0
    };
  }

  const can = () => !!(root.Trystero && root.RTCPeerConnection && root.crypto && root.crypto.subtle);
  root.P2P = { makeDoc, p2pStore, can };
  if (typeof module !== 'undefined') module.exports = root.P2P;
})(typeof window !== 'undefined' ? window : globalThis);
