/* Opslag en live sync. Drie smaken met dezelfde knoppen:
   - p2p.js: rechtstreeks van browser naar browser, zonder account (standaard).
   - Firebase: via een eigen database, als DATABASE_URL is ingevuld.
   - Lokaal: noodgeval, als de browser geen rechtstreekse verbinding kan maken. */
(function () {
  'use strict';
  const clean = o => (o === null || o === undefined ? null : JSON.parse(JSON.stringify(o)));

  function firebaseStore(url, code) {
    const F = window.FirebaseDB;
    const app = F.initializeApp({ databaseURL: url });
    const db = F.getDatabase(app);
    const room = p => F.ref(db, `rooms/${code}${p ? '/' + p : ''}`);
    let offset = 0, connected = false, onStat = () => {}, conn = null, uid = null;

    F.onValue(F.ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });

    function announce() {
      if (!connected || !uid) return;
      conn = F.push(room(`presence/${uid}`));
      F.onDisconnect(conn).remove();
      F.set(conn, true).catch(() => {});
    }
    F.onValue(F.ref(db, '.info/connected'), s => {
      connected = !!s.val();
      onStat(connected ? 'online' : 'offline');
      announce();
    });

    return {
      live: true,
      now: () => Math.round(Date.now() + offset),
      onStatus(cb) { onStat = cb; cb(connected ? 'online' : 'offline'); },
      onRoom(cb) { F.onValue(room(), s => cb(s.val() || {}), () => onStat('denied')); },
      update(paths) { return F.update(room(), clean(paths)); },
      txTimer(fn) {
        return F.runTransaction(room('timer'), cur => {
          const next = fn(cur);
          return next === undefined ? undefined : clean(next);
        });
      },
      enter(id) { uid = id; announce(); },
      isOn: v => !!v && Object.keys(v).length > 0
    };
  }

  function localStore(code) {
    const key = 'stadslicht:kamer:' + code;
    const chan = 'BroadcastChannel' in window ? new BroadcastChannel(key) : null;
    const read = () => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } };
    let cb = () => {};
    const cid = Math.random().toString(36).slice(2, 8);

    function write(tree) {
      localStorage.setItem(key, JSON.stringify(tree));
      if (chan) chan.postMessage(1);
      cb(tree);
    }
    function setPath(tree, path, val) {
      const parts = path.split('/');
      const leaf = parts.pop();
      let o = tree;
      for (const p of parts) o = o[p] && typeof o[p] === 'object' ? o[p] : (o[p] = {});
      if (val === null || val === undefined) delete o[leaf]; else o[leaf] = clean(val);
    }
    if (chan) chan.onmessage = () => cb(read());

    return {
      live: false,
      now: () => Date.now(),
      onStatus(f) { f('local'); },
      onRoom(f) { cb = f; setTimeout(() => cb(read()), 0); },
      update(paths) {
        const t = read();
        for (const [p, v] of Object.entries(paths)) setPath(t, p, v);
        write(t);
        return Promise.resolve();
      },
      txTimer(fn) {
        const t = read();
        const next = fn(t.timer || null);
        if (next === undefined) return Promise.resolve({ committed: false });
        t.timer = clean(next);
        write(t);
        return Promise.resolve({ committed: true });
      },
      enter(uid) {
        const beat = () => { const t = read(); setPath(t, `presence/${uid}/${cid}`, Date.now()); write(t); };
        beat();
        setInterval(beat, 4000);
        addEventListener('pagehide', () => { const t = read(); setPath(t, `presence/${uid}/${cid}`, null); write(t); });
      },
      isOn: v => !!v && Object.values(v).some(ts => Date.now() - ts < 10000)
    };
  }

  function fixUrl(u) {
    u = String(u || '').trim().replace(/\/+$/, '');
    if (u && !/^https?:\/\//.test(u)) u = 'https://' + u;
    return u;
  }
  const validUrl = u => /^https:\/\/[\w-]+(\.[\w-]+)*\.(firebaseio\.com|firebasedatabase\.app)$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1):\d+/.test(u);

  window.Sync = { firebaseStore, localStore, fixUrl, validUrl };
})();
