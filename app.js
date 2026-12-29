/* De pagina zelf: tekent alles op basis van de gedeelde kamer en stuurt acties naar de sync. */
(function () {
  'use strict';
  const L = window.Logic, S = window.Sound, M = window.Music, MIN = L.MIN;
  const $ = id => document.getElementById(id);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const mem = {
    get(k, d) { try { const v = localStorage.getItem('stadslicht:' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('stadslicht:' + k, JSON.stringify(v)); } catch (e) { /* privévenster */ } }
  };
  // Bouwt elementen met tekst als tekst, dus namen en titels kunnen nooit code worden
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style') for (const [a, b] of Object.entries(v)) e.style.setProperty(a, b);
      else if (k === 'class') e.className = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
    return e;
  }
  function icon(id) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    u.setAttribute('href', '#i-' + id); s.append(u); s.setAttribute('aria-hidden', 'true'); return s;
  }
  const swapIcon = (b, id) => b.querySelector('use').setAttribute('href', '#i-' + id);
  const seen = {};
  const memo = (k, v, fn) => { const s = JSON.stringify(v); if (seen[k] !== s) { seen[k] = s; fn(); } };

  /* ── Instellingen uit config.js ─────────────────────────── */
  const C = window.STADSLICHT;
  const LIGHT = ['#ffc25e', '#8ad4ff'], BAR = ['#cf8a10', '#3a9bd6'];
  const names = (C && Array.isArray(C.NAMEN) ? C.NAMEN : []).concat(['OB', 'Yilmaz']).slice(0, 2);
  const P = names.map((n, i) => ({ id: L.slug(n) + (i && L.slug(n) === L.slug(names[0]) ? '2' : ''), name: String(n), i, light: LIGHT[i], bar: BAR[i] }));
  const UIDS = P.map(p => p.id);
  const BUILTIN = ((C && C.MUZIEK) || []).map((m, i) => (m.bestand ? { id: 'nr' + (i + 1), title: m.naam, file: m.bestand } : { id: L.videoId(m.youtube), title: m.naam, yt: L.videoId(m.youtube) })).filter(t => t.id);

  let me, pal, store, room = null, t = null, sessions = [], days = [], today = '', conn = '', scene, rain, fx;
  let seenEnd = null, prev = null, seenAct = 0, seenSpark = 0, advancing = false, joinedByCode = false;
  const recorded = new Set(), snoozed = new Set();

  /* ── Datum en tijd in het Nederlands ────────────────────── */
  const fmt = (o) => new Intl.DateTimeFormat('nl-BE', o);
  const fTime = fmt({ hour: '2-digit', minute: '2-digit' }), fShort = fmt({ weekday: 'short', day: 'numeric', month: 'short' }), fLong = fmt({ weekday: 'long', day: 'numeric', month: 'long' }), fAxis = fmt({ day: 'numeric', month: 'numeric' }), fWk = fmt({ weekday: 'short' });
  const num = n => new Intl.NumberFormat('nl-BE').format(n);
  const mins = n => `${num(n)} ${n === 1 ? 'minuut' : 'minuten'}`;
  const hm = n => (n < 60 ? '' : `${Math.floor(n / 60)} u ${L.pad(n % 60)}`);
  const clockText = s => (s >= 3600 ? `${Math.floor(s / 3600)}:${L.pad(Math.floor(s / 60) % 60)}` : `${Math.floor(s / 60)}`) + `:${L.pad(Math.floor(s) % 60)}`;

  function toast(text, ms) {
    const e = h('p', { class: 'toast' }, text);
    $('toasts').append(e);
    while ($('toasts').children.length > 2) $('toasts').firstChild.remove();
    setTimeout(() => e.remove(), ms || 3800);
  }

  /* ── Lagen (dialogen) ───────────────────────────────────── */
  let openLayer = null, lastFocus = null;
  function show(id) {
    if (openLayer && openLayer !== id) $(openLayer).hidden = true;
    if (!openLayer) lastFocus = document.activeElement;
    openLayer = id; $(id).hidden = false; $(id).scrollTop = 0; $('app').inert = true; document.body.style.overflow = 'hidden';
  }
  function hide(id) {
    if (openLayer !== id) return;
    $(id).hidden = true; openLayer = null; $('app').inert = false; document.body.style.overflow = '';
    if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true });
  }
  addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (openLayer === 'recap' || openLayer === 'sheet') hide(openLayer);
      else if (openLayer === 'checkin') laterCheckin();
    }
    if (e.code === 'Space' && !openLayer && store && !/^(INPUT|BUTTON|A)$/.test(document.activeElement.tagName)) { e.preventDefault(); $('b-main').click(); }
  });
  addEventListener('pointerdown', () => { S.boot(); applyRain(); }, { capture: true });
  // Op een telefoon telt pas loslaten als tik; zonder dit blijft de bel aan het einde stil
  for (const ev of ['pointerup', 'click', 'keydown']) addEventListener(ev, () => S.boot(), { capture: true });

  /* ── Binnenkomen ────────────────────────────────────────── */
  const WORDS = 'maan ster brug tram gracht toren fiets lamp regen kade plein dak nacht licht molen haven wolk raam poort stoep klok lift kraan boot'.split(' ');
  function newCode() {
    const r = crypto.getRandomValues(new Uint32Array(5));
    return [0, 1, 2, 3].map(i => WORDS[r[i] % WORDS.length]).join('-') + '-' + (1000 + (r[4] % 9000));
  }
  function joinScreen(code, invited) {
    let pick = P.findIndex(p => p.id === mem.get('uid', ''));
    const draw = () => $('join-names').replaceChildren(...P.map(p => h('button', {
      type: 'button', 'aria-pressed': String(p.i === pick), style: { '--c': p.light },
      onclick: () => { pick = p.i; S.click(); draw(); $('join-names').children[p.i].focus(); }
    }, h('span', { class: 'lamp' }), p.name)));
    draw();
    $('code').value = code || '';
    $('b-newcode').hidden = invited;
    if (invited) $('code-hint').textContent = 'Deze code kwam mee met je uitnodiging. Je hoeft niets te doen.';
    else if (!code) $('code-hint').textContent = 'Heeft je vriend al een kamer? Plak hier jullie kamercode of de uitnodigingslink. Nog geen kamer? Tik op Nieuwe code.';
    $('b-newcode').onclick = () => { $('code').value = newCode(); };
    $('join-form').onsubmit = e => {
      e.preventDefault();
      const v = $('code').value, c = L.cleanCode((v.match(/kamer=([^&\s]+)/) || [0, v])[1]), err = $('join-error');
      err.hidden = true;
      if (pick < 0) { err.textContent = 'Kies eerst wie je bent.'; err.hidden = false; return; }
      if (!c) { err.textContent = 'Plak jullie kamercode of de uitnodigingslink, of tik op Nieuwe code.'; err.hidden = false; return; }
      if (c.length < 8) { err.textContent = 'De kamercode moet minstens 8 tekens lang zijn.'; err.hidden = false; return; }
      joinedByCode = invited || c !== code;
      S.boot(); hide('join'); enter(P[pick], c);
      setTimeout(() => S.start(), 80);
    };
    document.body.classList.add('out'); show('join');
  }
  addEventListener('hashchange', () => { if (/kamer=/.test(location.hash)) location.reload(); }); // uitnodiging geplakt in een open tabblad
  function boot() {
    scene = window.Scene.hero($('scene')); rain = window.Scene.rain($('rain')); fx = window.Scene.fx($('fx'));
    S.setMuted(mem.get('muted', false)); S.setVolume(mem.get('sfx', 0.8));
    const fail = msg => { $('join-error').textContent = msg; $('join-error').hidden = false; };
    if (!C) { joinScreen('', false); fail('Er staat een typfout in config.js. Kijk of alle aanhalingstekens en komma\u2019s er nog staan.'); return; }
    const url = window.Sync.fixUrl(C.DATABASE_URL), inv = L.cleanCode((location.hash.match(/kamer=([^&]+)/) || [])[1]);
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    const code = inv || mem.get('code', ''), who = P.find(p => p.id === mem.get('uid', ''));
    if (who && code && (!inv || inv === mem.get('code', '')) && (!url || window.Sync.validUrl(url))) enter(who, code);
    else {
      joinScreen(code, !!inv);
      if (url && !window.Sync.validUrl(url)) fail('De DATABASE_URL in config.js klopt niet. Hij eindigt op firebasedatabase.app of firebaseio.com.');
    }
  }
  function enter(who, code) {
    const url = window.Sync.fixUrl(C && C.DATABASE_URL);
    document.body.classList.remove('out');
    me = who; pal = P[1 - who.i];
    mem.set('uid', me.id); mem.set('code', code);
    store = url && window.Sync.validUrl(url) ? window.Sync.firebaseStore(url, code) : window.P2P.can() ? window.P2P.p2pStore(code, { relays: C && C.RELAYS }) : window.Sync.localStore(code);
    store.code = code;
    M.init({
      audio: $('audio'), host: $('yt'), now: () => store.now(), change: drawMusic,
      title: (id, title) => { const x = (room.tracks || {})[id]; if (x && x.title !== title) store.update({ [`tracks/${id}/title`]: title.slice(0, 200) }); },
      userPlay: () => setMusic({ playing: true })
    });
    M.volume(mem.get('vol', 0.5));
    let slow = 0;
    store.onStatus(s => {
      conn = s; clearTimeout(slow);
      if (s === 'geblokkeerd') toast(`${pal.name} is gevonden, maar dit netwerk laat geen rechtstreekse verbinding toe. Probeer een ander netwerk of een hotspot.`, 9000);
      if (s === 'offline') slow = setTimeout(() => { if (!room) toast('Geen verbinding. Kijk of de DATABASE_URL in config.js juist is.'); }, 9000);
      drawConn();
    });
    store.onRoom(onRoom);
    store.enter(me.id);
    ticker();
    drawAll();
  }

  /* ── Hartslag: loopt in een worker, zodat hij ook in een achtergrondtab blijft tikken ── */
  function ticker() {
    try {
      const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),250)'], { type: 'text/javascript' })));
      w.onmessage = tick; w.onerror = () => setInterval(tick, 250);
    } catch (e) { setInterval(tick, 250); }
  }

  function onRoom(r) {
    const first = !room;
    room = r;
    if (first) {
      const raw = L.norm(r.timer);
      seenEnd = raw.last ? raw.last.sid : null; seenAct = raw.act ? raw.act.at : 0; seenSpark = r.spark ? r.spark.at : 0;
      if (!r.meta && !store.p2p) {
        if (joinedByCode) toast('Nieuwe kamer geopend. Deel je code met ' + pal.name + '.');
        store.update({ 'meta/created': store.now() }).catch(() => {});
      }
    }
    const nt = r.timer;
    if (prev && nt && prev.phase === 'focus' && prev.status !== 'idle' && nt.phase === 'focus' && nt.status !== 'idle' && nt.sid !== prev.sid && nt.act && nt.act.by !== me.id && nt.act.at <= seenAct + 1) toast(`Je doet nu mee met de sessie van ${pal.name}`);
    sessions = L.sessionList(r.sessions).filter(s => !(nt && nt.sid === s.id)); // een lopende sessie is nog niet klaar
    days = L.days(sessions, UIDS);
    saveLast();
    tick();
    drawAll();
    M.apply(music(), track());
    if (r.spark && r.spark.at > seenSpark) { seenSpark = r.spark.at; if (r.spark.by !== me.id && store.now() - r.spark.at < 15000) launch(P.find(p => p.id === r.spark.by) || pal); }
    if (ci && ci.stage === 'ask' && !ci.edit) { // intussen op een ander toestel ingevuld, verwijderd of ingekort
      const s = sessions.find(x => x.id === ci.s.id);
      if (!s || me.id in s.minutes) closeCheckin(); else if (s.len !== ci.s.len) { closeCheckin(); openCheckin(s); }
    }
    if (openLayer === 'checkin') friendUpdate();
    else if (!openLayer) autoCheckin();
    if (openLayer === 'recap') memo('recap', [rcDay, sessions], () => drawRecap(false));
  }
  // Een afgelopen sessie wordt één keer in de geschiedenis gezet, door wie er ook online is
  function saveLast() {
    const l = room.timer && room.timer.last;
    if (!l || !l.sid || recorded.has(l.sid + l.end) || (room.sessions && room.sessions[l.sid] && room.sessions[l.sid].end === l.end)) return;
    recorded.add(l.sid + l.end);
    const k = `sessions/${l.sid}/`, u = { [k + 'start']: l.start, [k + 'end']: l.end, [k + 'len']: l.len, [k + 'day']: l.day };
    // Sessies met een punt in de naam werden door een fout niet bewaard, en wie meedeed ook niet. Vraag het daarom aan allebei
    const who = l.sid.includes('.') ? UIDS : Object.keys(l.joined || {});
    for (const id of who) u[`${k}joined/${id}`] = true;
    store.update(u, l.at || l.end).catch(() => recorded.delete(l.sid + l.end));
  }

  function tick() {
    if (!room) return;
    const now = store.now(), raw = L.norm(room.timer);
    t = L.advance(raw, now);
    if (t !== raw && !advancing) {
      advancing = true;
      store.txTimer(c => { if (!c) return undefined; const n = L.advance(c, store.now()); return n === c ? undefined : n; })
        .then(r => { if (r.committed && raw.phase === 'focus' && follow() && !store.p2p) stopMusicAt(raw.endsAt); })
        .catch(() => {}).finally(() => { advancing = false; });
    }
    if (t.phase === 'focus' && t.status !== 'idle' && raw.sid === t.sid && !(t.joined || {})[me.id]) {
      t.joined = Object.assign({}, t.joined, { [me.id]: true });
      store.update({ [`timer/joined/${me.id}`]: true }).catch(() => {});
    }
    // Iets afgelopen?
    const lastSid = t.last ? t.last.sid : null;
    if (lastSid !== seenEnd) { seenEnd = lastSid; if (lastSid && now - t.last.end < 90000) focusEnded(t.last); }
    if (prev && prev.phase === 'break' && prev.status === 'running' && t.phase === 'focus' && now >= prev.endsAt - 300) restEnded();
    prev = t;
    if (t.act && t.act.at > seenAct) { seenAct = t.act.at; if (t.act.by !== me.id && now - t.act.at < 15000) remoteAct(t.act.what); }
    if (L.dayKey(now) !== today) { today = L.dayKey(now); drawAll(); }
    drawClock(now);
    M.apply();
    drawSeek(now);
  }

  function notify(title, body) {
    if (!document.hidden || !mem.get('notify', false) || !('Notification' in window) || Notification.permission !== 'granted') return;
    try { new Notification(title, { body, icon: 'icon.png' }); } catch (e) { /* Android laat dit niet altijd toe */ }
  }
  function focusEnded(last) {
    S.focusDone();
    notify('Sessie klaar', `${last.len} minuten voorbij. Hoeveel daarvan was je gefocust?`);
    setTimeout(() => autoCheckin(), 1200);
  }
  function restEnded() { S.restDone(); toast('De pauze is voorbij. Klaar voor de volgende?'); notify('Pauze voorbij', 'Klaar voor de volgende sessie?'); }
  function remoteAct(what) {
    const text = { start: 'heeft de sessie gestart', pause: 'heeft gepauzeerd', resume: 'gaat weer verder', rest: 'heeft de pauze gestart', skip: 'heeft de pauze overgeslagen', finish: 'heeft de sessie afgerond', drop: 'heeft de sessie gestopt', more: 'heeft 5 minuten toegevoegd', less: 'heeft er 5 minuten af gehaald', cfg: 'heeft de tijden aangepast' }[what];
    if (text) toast(`${pal.name} ${text}`);
    if (what === 'start' || what === 'resume' || what === 'rest') S.start(); else if (what === 'pause') S.pause();
  }

  /* ── Timer bedienen ─────────────────────────────────────── */
  async function act(what, fn, play) {
    if (!room) return false;
    if (store.ready === false) { $('b-main').disabled = true; $('b-main').textContent = 'Even verbinden\u2026'; await store.settled; $('b-main').disabled = false; delete seen.state; }
    try {
      const r = await store.txTimer(c => {
        const n = fn(c, store.now());
        if (!n) return undefined;
        n.act = { by: me.id, what, at: store.now() };
        return n;
      });
      if (r.committed && play !== undefined && follow() && (!!music0().playing !== play || !!music().playing !== play)) setMusic({ playing: play });
      return r.committed;
    } catch (e) { toast('Dat lukte niet. Controleer je verbinding.'); return false; }
  }
  const newSid = () => store.now().toString(36) + Math.random().toString(36).slice(2, 6);
  $('b-main').onclick = () => {
    if (!t) return;
    if (t.status === 'running') { S.pause(); act('pause', L.pause, t.phase === 'focus' ? false : undefined); }
    else if (t.status === 'paused') { S.start(); act('resume', L.resume, t.phase === 'focus' ? true : undefined); }
    else {
      S.start();
      const focus = t.phase === 'focus', sid = newSid();
      act(focus ? 'start' : 'rest', (c, now) => L.start(c, now, { uid: me.id, sid }), focus ? true : undefined);
    }
  };
  const nudge = d => () => { S.click(); act(d > 0 ? 'more' : 'less', (c, now) => L.adjust(c, now, d * 5 * MIN)).then(ok => { if (!ok) toast('Korter dan dit kan niet.'); }); };
  $('b-more').onclick = nudge(1); $('b-less').onclick = nudge(-1);

  function dropSession() {
    const sid = t.sid, at = t.status === 'paused' ? L.lastAct(t) : undefined;
    act('drop', c => (c && c.sid === sid ? L.toIdle(c) : undefined), false).then(ok => { if (ok && sid && store.p2p) store.update({ [`sessions/${sid}`]: null }, at); });
  }
  function stopSheet() {
    const m = Math.floor(L.elapsed(t, store.now()) / MIN);
    sheet('Sessie stoppen?',
      h('p', { class: 'lead' }, m < 1 ? 'Er is nog geen volle minuut voorbij, dus er valt niets op te slaan.' : `Jullie zijn ${mins(m)} bezig. Dit geldt voor jullie allebei.`),
      h('div', { class: 'set' },
        m >= 1 && h('button', { class: 'moon wide', onclick: () => { hide('sheet'); act('finish', L.finish, false); } }, `Afronden met ${m} min`),
        h('button', { class: 'btn danger', onclick: () => { hide('sheet'); dropSession(); } }, 'Weggooien'),
        h('button', { class: 'btn', onclick: () => hide('sheet') }, 'Verder studeren')));
  }
  function timesSheet() {
    const c = L.norm(room.timer).cfg;
    const f = h('input', { type: 'number', id: 'set-f', min: 1, max: 180, value: c.focus, inputmode: 'numeric' }), r = h('input', { type: 'number', id: 'set-r', min: 1, max: 60, value: c.rest, inputmode: 'numeric' });
    sheet('Eigen tijden', h('form', { class: 'set', onsubmit: e => {
      e.preventDefault(); setTimes(L.clamp(Math.round(+f.value) || c.focus, 1, 180), L.clamp(Math.round(+r.value) || c.rest, 1, 60)); hide('sheet');
    } }, h('div', { class: 'nums' }, h('label', {}, 'Focus (min)', f), h('label', {}, 'Pauze (min)', r)), h('button', { class: 'moon wide' }, 'Instellen')));
    f.select();
  }
  const setTimes = (focus, rest) => { S.click(); act('cfg', c => L.configure(c, { focus, rest })); };

  function drawClock(now) {
    const left = Math.ceil(L.remaining(t, now) / 1000), txt = `${L.pad(Math.floor(left / 60))}:${L.pad(left % 60)}`;
    memo('time', txt, () => {
      $('time').replaceChildren(...[...txt].map(c => h('i', { class: c === ':' ? 'c' : '' }, c)));
      $('time').setAttribute('aria-label', `${Math.floor(left / 60)} minuten en ${left % 60} seconden`);
    });
    const focus = t.phase === 'focus', st = t.status;
    const end = st === 'running' ? fTime.format(t.endsAt) : '';
    memo('state', [t.phase, st, end, t.cfg, today && days.filter(d => d.day === today).map(d => d.sessions.length)], () => {
      const n = (days.find(d => d.day === today) || { sessions: [] }).sessions.length + 1;
      $('phase').textContent = st === 'idle' ? (focus ? `Klaar voor sessie ${n} van vandaag` : 'Tijd voor pauze') : st === 'paused' ? 'Gepauzeerd' : focus ? `Focus, sessie ${n}` : 'Pauze';
      $('sub').textContent = st === 'running' ? `Tot ${end}` : st === 'paused' ? 'De klok staat voor jullie allebei stil' : focus ? `Daarna ${t.cfg.rest} minuten pauze` : 'Even weg van je scherm';
      $('b-main').textContent = st === 'running' ? 'Pauzeer' : st === 'paused' ? 'Hervat' : focus ? 'Start' : 'Start pauze';
      const pill = (txt, on, fn) => h('button', { class: 'pill', 'aria-pressed': on === null ? null : String(on), onclick: fn }, txt);
      const ex = [];
      if (focus && st === 'idle') {
        const sets = [[25, 5], [50, 10], [90, 20]], cur = ([a, b]) => t.cfg.focus === a && t.cfg.rest === b;
        ex.push(...sets.map(s => pill(`${s[0]} / ${s[1]}`, cur(s), () => setTimes(...s))));
        const own = !sets.some(cur);
        ex.push(pill(own ? `Eigen: ${t.cfg.focus} / ${t.cfg.rest}` : 'Eigen', own, timesSheet));
      } else if (focus) ex.push(pill('Sessie stoppen', null, stopSheet));
      else ex.push(pill(st === 'idle' ? 'Sla pauze over' : 'Stop de pauze', null, () => { S.click(); act('skip', c => (c && c.phase === 'break' ? L.toIdle(c) : undefined)); }));
      $('extra').replaceChildren(...ex);
      drawWho();
    });
    memo('title', [txt, t.phase, st], () => { document.title = st === 'idle' ? 'Stadslicht' : `${txt} ${st === 'paused' ? 'gepauzeerd' : focus ? 'focus' : 'pauze'}`; });
    const p = st === 'idle' ? 0 : Math.round(L.elapsed(t, now) / t.len * 1000) / 1000;
    const bare = !!ci; // tijdens het invullen: alleen lucht en silhouet
    memo('scene', [t.phase, st, p, seenTowers(), bare], () => {
      scene.set({ kind: st === 'idle' ? (focus ? 'idle' : 'break') : st === 'paused' ? 'pause' : t.phase, sun: !focus, p, bare, sides: bare ? P.map(x => ({ color: x.light, towers: [] })) : sides(today) });
    });
    wakeLock(focus && st === 'running');
  }
  const sides = (day, list) => P.map(p => ({ color: p.light, towers: (list || sessions).filter(s => s.day === day && p.id in s.minutes && !(held && held.id === s.id && held.uid === p.id)).map(s => ({ id: s.id, len: s.len, lit: s.minutes[p.id] })) }));
  let held = null; // net ingevuld gebouw dat nog uit de lucht moet vallen
  const seenTowers = () => [sessions.filter(s => s.day === today).map(s => [s.id, s.minutes]), held && held.id];

  let lock = null;
  function wakeLock(want) {
    want = want && mem.get('awake', true) && !document.hidden;
    if (want && !lock && navigator.wakeLock) {
      lock = 'wacht';
      navigator.wakeLock.request('screen').then(l => { lock = l; l.addEventListener('release', () => { lock = null; }); }).catch(() => { lock = 'nee'; });
    } else if (!want && lock && lock.release) { lock.release(); lock = null; }
  }

  /* ── Wie is er ──────────────────────────────────────────── */
  const isOn = p => p === me ? store.p2p || (conn !== 'offline' && conn !== 'denied') : store.isOn((room.presence || {})[p.id]);
  function drawWho() {
    if (!room || !t) return;
    P.forEach(p => {
      const on = isOn(p), focus = t.phase === 'focus' && t.status === 'running', d = days.find(x => x.day === today);
      const st = !on ? 'Niet hier' : focus && (t.joined || {})[p.id] ? 'Studeert' : t.phase === 'break' ? 'Heeft pauze' : 'Is er';
      const task = ((room.people || {})[p.id] || {}).task || '', n = d ? d.total[p.id] : 0, box = $('who-' + p.i);
      memo('who' + p.i, [on, st, p === me ? 0 : task, n], () => {
        const old = box.querySelector('input'), had = old && document.activeElement === old, val = old ? old.value : task;
        box.className = `who${p.i ? ' right' : ''}${on ? ' on' : ''}`; box.style.setProperty('--c', p.light);
        const inp = p === me && h('input', { class: 'task', id: 'task', type: 'text', maxlength: 80, placeholder: 'Waar werk je aan?', 'aria-label': 'Waar werk je aan?', autocomplete: 'off',
          onchange: e => store.update({ [`people/${me.id}/task`]: e.target.value.trim() }), onkeydown: e => { if (e.key === 'Enter') e.target.blur(); } });
        box.replaceChildren(h('h3', {}, h('span', { class: 'lamp' }), p.name), h('p', { class: 'st' }, st), h('p', { class: 'n' }, num(n)), h('p', {}, n === 1 ? 'minuut gefocust vandaag' : 'minuten gefocust vandaag'), inp || (task ? h('p', { class: 'task' }, task) : ''));
        if (inp) { inp.value = val; if (had) inp.focus(); }
      });
    });
  }
  function drawConn() {
    $('conn').textContent = { local: 'Proefmodus, alleen op dit toestel', offline: 'Verbinden\u2026', denied: 'Geen toegang tot de database', zoekt: `${pal.name} zoeken\u2026`, los: 'Geen verbinding', geblokkeerd: 'Netwerk blokkeert' }[conn] || '';
    clearTimeout(drawConn.t);
    if (conn === 'zoekt') drawConn.t = setTimeout(() => { $('conn').textContent = ''; }, 25000); // daarna zegt "Niet hier" genoeg
    if (conn === 'denied') toast('Firebase weigert toegang. Plak de regels uit firebase-regels.json in het tabblad Regels.');
    drawWho();
  }

  /* ── Muziek ─────────────────────────────────────────────── */
  const tracks = () => BUILTIN.concat(Object.entries((room && room.tracks) || {}).filter(([id]) => !BUILTIN.some(b => b.id === id)).map(([id, x]) => ({ id, title: x.title || 'YouTube-video', yt: id, own: true })));
  // Zonder account schrijft niemand op dat de muziek stopt aan het einde: dat volgt uit de timer zelf
  const music = () => {
    const m = music0(), l = store && store.p2p && room && room.timer && room.timer.last;
    return l && m.playing && m.follow !== false && l.end > m.at ? Object.assign({}, m, { playing: false, pos: L.musicPos(m, l.end, 0), at: l.end }) : m;
  };
  const music0 = () => (room && room.music) || { id: BUILTIN[0] ? BUILTIN[0].id : '', playing: false, pos: 0, at: 0, follow: true };
  const track = () => tracks().find(x => x.id === music().id) || tracks()[0] || null;
  const follow = () => music().follow !== false;
  async function setMusic(ch) {
    if (store.ready === false) { $('d-title').textContent = 'Even verbinden\u2026'; await store.settled; delete seen.music; }
    const m = music(), now = store.now();
    const next = Object.assign({ id: m.id, playing: !!m.playing, pos: L.musicPos(m, now, M.duration()), at: now, follow: follow() }, ch);
    if (!next.id) return;
    return store.update({ music: next });
  }
  function stopMusicAt(at) {
    const m = music(); if (!m.playing || m.at > at) return;
    store.update({ music: { id: m.id, playing: false, pos: L.musicPos(m, at, M.duration()), at, follow: follow() } }, at);
  }
  function skipTrack() { const l = tracks(), i = l.findIndex(x => x.id === (track() || {}).id); if (l.length) setMusic({ id: l[(i + 1) % l.length].id, pos: 0 }); }
  const toggleMusic = () => { S.click(); const i = M.info(); if (music().playing && (i.paused || i.blocked)) M.rejoin(); else setMusic({ playing: !music().playing }); };
  $('d-play').onclick = toggleMusic; $('d-next').onclick = () => { S.click(); skipTrack(); };
  $('d-vol').value = mem.get('vol', 0.5) * 100;
  const paintRange = e => e.style.setProperty('--p', `${((e.value - e.min) / (e.max - e.min)) * 100}%`);
  $('d-vol').oninput = e => { paintRange(e.target); M.volume(e.target.value / 100); mem.set('vol', e.target.value / 100); };
  $('m-follow').onchange = e => setMusic({ follow: e.target.checked });
  let seeking = false;
  $('m-seek').oninput = e => { seeking = true; paintRange(e.target); $('m-pos').textContent = clockText((e.target.value / 1000) * M.duration()); };
  $('m-seek').onchange = e => { seeking = false; const d = M.duration(); if (d) setMusic({ pos: (e.target.value / 1000) * d }); };
  $('add').onsubmit = e => {
    e.preventDefault();
    const id = L.videoId($('add-url').value);
    if (!id) { toast('Dat lijkt geen YouTube-link.'); return; }
    $('add-url').value = '';
    if (!BUILTIN.some(b => b.id === id)) store.update({ [`tracks/${id}`]: { title: 'YouTube-video', at: store.now() } });
    setMusic({ id, pos: 0, playing: true });
  };
  function drawMusic() {
    if (!room) return;
    const m = music(), tr = track(), inf = M.info(), list = tracks();
    memo('music', [m.id, m.playing, m.follow, inf, list], () => {
      const mine = m.playing && !inf.paused && !inf.blocked;
      swapIcon($('d-play'), mine ? 'pause' : 'play');
      $('d-play').setAttribute('aria-label', mine ? 'Muziek pauzeren voor jullie allebei' : 'Muziek afspelen voor jullie allebei');
      $('d-title').textContent = $('m-title').textContent = tr ? tr.title : 'Geen muziek';
      $('m-note').textContent = m.playing ? 'Speelt bij jullie allebei' : 'Staat stil';
      $('m-follow').checked = follow();
      const yt = tr && !!tr.yt; $('yt').hidden = !yt; $('eq').hidden = yt;
      const a = $('m-alert');
      a.hidden = !(inf.error || inf.blocked || inf.paused);
      a.replaceChildren(inf.error || (inf.blocked ? (yt ? 'Je browser wacht op jou. Tik op de video om mee te luisteren.' : 'Je browser wacht op jou. ') : 'Alleen bij jou gepauzeerd. '), !inf.error && !(inf.blocked && yt) ? h('button', { onclick: M.rejoin }, 'Luister weer mee') : '');
      $('tracks').replaceChildren(...list.map(x => h('li', { class: x.id === (tr || {}).id ? 'now' : '' },
        h('button', { class: 't', onclick: () => { S.click(); setMusic({ id: x.id, pos: 0, playing: true }); } }, x.title),
        x.own && h('button', { class: 'icon', 'aria-label': `Verwijder ${x.title}`, onclick: () => { if (x.id === m.id) skipTrack(); store.update({ [`tracks/${x.id}`]: null }); } }, icon('close')))));
    });
  }
  const EQ = 14;
  $('eq').append(...Array.from({ length: EQ }, () => h('div', {}, Array.from({ length: 9 }, () => h('i')))));
  function drawSeek(now) {
    drawMusic();
    const m = music(), d = M.duration(), pos = L.musicPos(m, now, d);
    if (!seeking) { $('m-seek').value = d ? (pos / d) * 1000 : 0; paintRange($('m-seek')); $('m-pos').textContent = clockText(pos); }
    $('m-dur').textContent = d ? clockText(d) : '';
    if (document.hidden || $('eq').hidden) return;
    const inf = M.info(), live = m.playing && !inf.paused && !inf.blocked, beat = Math.floor(pos * 2);
    memo('eq', [live, live ? beat : 0], () => [...$('eq').children].forEach((col, i) => {
      const v = live ? 3.6 + 2.4 * Math.sin(beat * 0.7 + i * 0.9) + 2 * Math.sin(beat * 0.37 + i * 2.1) : [2, 4, 3, 6, 4, 7, 5, 8, 4, 6, 3, 5, 2, 3][i] * 0.6;
      const tall = [6, 8, 5, 9, 7, 9, 6, 8, 9, 7, 5, 9, 6, 7][i];
      [...col.children].forEach((w, j) => { w.hidden = j >= tall; w.className = j < Math.min(tall, v) ? 'l' : ''; });
    }));
  }
  let rainOn = false;
  function applyRain() { S.rain(rainOn ? mem.get('rain', 0.5) : 0); rain.set(rainOn); $('d-rain').setAttribute('aria-pressed', String(rainOn)); $('m-rain').value = rainOn ? mem.get('rain', 0.5) * 100 : 0; paintRange($('m-rain')); }
  $('d-rain').onclick = () => { rainOn = !rainOn; applyRain(); };
  $('m-rain').oninput = e => { const v = e.target.value / 100; rainOn = v > 0; if (v) mem.set('rain', v); applyRain(); };

  /* ── Vuurpijlen ─────────────────────────────────────────── */
  function launch(p) {
    const n = 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) setTimeout(() => { S.rocket(); fx.rocket(innerWidth * (p.i ? 0.55 + Math.random() * 0.35 : 0.1 + Math.random() * 0.35), innerHeight * (0.15 + Math.random() * 0.25), p.light, S.boom); }, i * 320);
    if (p !== me) toast(`${p.name} steekt een vuurpijl af`);
  }
  let lastRocket = 0;
  $('d-rocket').onclick = () => {
    if (t && t.phase === 'focus' && t.status === 'running') { toast('Vuurpijlen zijn voor in de pauze. Eerst focussen.'); return; }
    if (Date.now() - lastRocket < 700) return;
    lastRocket = Date.now(); launch(me); store.update({ spark: { by: me.id, at: store.now() } });
  };

  /* ── Invullen: hoeveel minuten was je echt gefocust? ────── */
  let ci = null;
  const pendingList = () => sessions.filter(s => s.joined[me.id] && !(me.id in s.minutes));
  function autoCheckin() {
    if (openLayer || !room || store.ready === false) return;
    if (t && t.phase === 'focus' && t.status === 'running') return; // niet storen tijdens het focussen, de herinnering blijft staan
    const p = pendingList().filter(s => !snoozed.has(s.id) && store.now() - s.end < 12 * 60 * MIN).pop();
    if (p) openCheckin(p);
  }
  function lampTower(len, color, extra) {
    const e = h('div', Object.assign({ class: 'tw', style: { '--cols': L.cols(len), '--c': color } }, extra), Array.from({ length: len }, () => h('i')));
    return e;
  }
  function sizeTower() {
    if (!ci) return;
    const rows = Math.ceil(ci.s.len / L.cols(ci.s.len)), small = innerWidth <= 700;
    const c = Math.max(6, Math.min(36, ((small ? Math.min(330, innerHeight * (innerHeight < 700 ? 0.31 : 0.35)) : Math.min(560, innerHeight - 250)) - 30) / (rows * 1.2), (Math.min(innerWidth, 980) * (small ? 0.42 : 0.26)) / L.cols(ci.s.len)));
    document.querySelectorAll('#checkin .tw').forEach(x => x.style.setProperty('--cell', c + 'px'));
  }
  addEventListener('resize', sizeTower);
  function laterCheckin() { if (!ci) return; if (ci.stage === 'ask' && !ci.edit) { snoozed.add(ci.s.id); drawToday(); } closeCheckin(); }

  function openCheckin(s, edit) {
    const len = s.len, start = edit ? s.minutes[me.id] || 0 : 0;
    ci = { s, edit: !!edit, n: start, shown: 0, stage: 'ask', timer: 0, y: scrollY };
    document.body.classList.add('filling'); scrollTo({ top: 0, behavior: 'instant' });
    const tw = lampTower(len, me.light, { id: 'ci-tw', role: 'slider', tabindex: 0, 'aria-label': 'Gefocuste minuten', 'aria-valuemin': 0, 'aria-valuemax': len });
    const inp = h('input', { id: 'ci-n', type: 'text', inputmode: 'numeric', maxlength: 3, 'aria-label': 'Gefocuste minuten', autocomplete: 'off' });
    const quick = [...new Set([0.2, 0.4, 0.6, 0.8].map(x => Math.round((len * x) / 5) * 5).filter(x => x > 0 && x < len))];
    $('checkin').replaceChildren(h('div', { class: 'ci' },
      h('div', { class: 'ci-top' }, h('h2', { id: 'ci-h' }, 'Hoeveel lampen gaan er aan?'),
        h('p', {}, `Sessie van ${len} minuten, ${fTime.format(s.start)} tot ${fTime.format(s.end)}. Elk raam is een minuut dat je echt gefocust was.`)),
      h('div', { class: 'ci-tow', id: 'ci-tow' }, h('div', { class: 'block' }, tw, h('p', {}, me.name))),
      h('div', { class: 'ci-side', id: 'ci-side' },
        h('div', { class: 'ci-num' }, inp, h('span', {}, `van de ${len} minuten`)),
        h('p', { class: 'ci-line', id: 'ci-line', 'aria-live': 'polite' }),
        h('div', { class: 'quick' }, quick.map(q => h('button', { class: 'pill', onclick: () => sweep(q) }, String(q))), h('button', { class: 'pill', onclick: () => sweep(len) }, `Alle ${len}`)),
        h('button', { class: 'moon wide', id: 'ci-go', onclick: submit }, 'Leg vast'),
        h('div', {}, h('button', { class: 'link', onclick: laterCheckin }, edit ? 'Laat zoals het was' : 'Straks invullen'), ' ',
          !edit && h('button', { class: 'link', onclick: () => { store.update({ [`sessions/${s.id}/joined/${me.id}`]: null }); snoozed.add(s.id); closeCheckin(); } }, 'Ik deed niet mee')))));
    show('checkin'); sizeTower();
    tick();
    ci.tw = tw; ci.inp = inp; ci.wins = [...tw.children];
    paintLamps(0, true); inp.value = start || '';
    if (start) sweep(start);

    const at = e => {
      const r = tw.getBoundingClientRect(), c = parseFloat(getComputedStyle(tw).getPropertyValue('--cell')), cols = L.cols(len);
      const fl = Math.floor((r.bottom - c * 0.3 - e.clientY) / (c * 1.2)), col = Math.floor((e.clientX - r.left - c * 0.35) / c);
      return fl < 0 ? 0 : L.clamp(fl * cols + L.clamp(col + 1, 0, cols), 0, len);
    };
    let down = false;
    tw.addEventListener('pointerdown', e => { if (ci.stage !== 'ask') return; down = true; try { tw.setPointerCapture(e.pointerId); } catch (x) { /* ok */ } sweep(at(e)); });
    tw.addEventListener('pointermove', e => { if (down && ci && ci.stage === 'ask') { const n = at(e); if (n !== ci.n) sweep(n, 8); } });
    ['pointerup', 'pointercancel'].forEach(k => tw.addEventListener(k, () => { down = false; }));
    tw.addEventListener('keydown', e => {
      const d = { ArrowUp: L.cols(len), ArrowRight: 1, ArrowDown: -L.cols(len), ArrowLeft: -1 }[e.key];
      if (ci.stage !== 'ask') return;
      if (d) { e.preventDefault(); sweep(L.clamp(ci.n + d, 0, len)); }
      if (e.key === 'Enter') submit();
    });
    inp.addEventListener('input', () => {
      const raw = inp.value.replace(/\D/g, ''), v = +raw || 0;
      if (v > len) { inp.value = len; toast(`De sessie duurde ${len} minuten.`); } else inp.value = raw;
      sweep(Math.min(v, len), 0, true);
    });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    if (matchMedia('(hover: hover)').matches) inp.focus();
  }
  // Laat de ramen één voor één aan- of uitgaan tot aan n
  function sweep(n, step, typed) {
    const c = ci; c.n = n; if (!typed) c.inp.value = n || (n === 0 ? '0' : '');
    line();
    clearTimeout(c.timer);
    const gap = step || L.clamp(700 / Math.max(1, Math.abs(n - c.shown)), 14, 55);
    let last = performance.now() - gap;
    const go = () => {
      if (ci !== c || c.shown === c.n) return;
      // Op een traag toestel gaan er meer ramen per stap aan, zodat het even lang duurt
      const now = performance.now(), k = Math.min(Math.abs(c.n - c.shown), Math.max(1, Math.round((now - last) / gap))); last = now;
      const up = c.n > c.shown; paintLamps(c.shown + (up ? k : -k));
      if (up) { S.lamp(c.shown, c.s.len, c.shown % L.cols(c.s.len) === 0); if (navigator.vibrate) navigator.vibrate(c.shown % L.cols(c.s.len) ? 6 : 16); } else S.lampOff();
      if (c.shown === c.s.len && up) { c.tw.classList.remove('pulse'); void c.tw.offsetWidth; c.tw.classList.add('pulse'); }
      c.timer = setTimeout(go, gap);
    };
    go();
  }
  function paintLamps(n) {
    ci.shown = n; ci.wins.forEach((w, i) => w.classList.toggle('l', i < n));
    ci.tw.style.setProperty('--r', (n / ci.s.len).toFixed(3)); ci.tw.setAttribute('aria-valuenow', n);
  }
  function line() {
    const r = ci.n / ci.s.len, n = ci.n;
    $('ci-line').textContent = n === 0 ? 'Nul mag ook. Eerlijk invullen telt, morgen is er weer een.' : r < 0.35 ? 'Een begin is een begin. Deze lampen branden wel.' : r < 0.6 ? 'Goed bezig, er zit licht in het gebouw.' : r < 0.85 ? 'Sterk. Het grootste deel van het gebouw brandt.' : r < 1 ? 'Bijna alles aan. Indrukwekkend.' : 'Elk raam brandt. Volledige focus.';
    $('ci-go').textContent = n ? `Leg ${n} min vast` : 'Leg vast';
  }

  async function submit() {
    const c = ci; if (!c || c.stage !== 'ask') return;
    c.stage = 'reward'; clearTimeout(c.timer); paintLamps(c.n);
    const s = c.s, n = c.n, old = s.minutes[me.id] || 0, r = n / s.len;
    const tot = list => { const ds = L.days(list, UIDS), d = ds.find(x => x.day === s.day); return { day: d ? d.total[me.id] : 0, all: ds.reduce((a, x) => a + x.sum, 0), st: L.stats(list, ds, me.id, today), n: ds.length }; };
    const strip = sessions.map(x => (x.id === s.id ? Object.assign({}, x, { minutes: Object.fromEntries(Object.entries(x.minutes).filter(([u]) => u !== me.id)) }) : x));
    const base = tot(strip), after = tot(strip.map(x => (x.id === s.id ? Object.assign({}, x, { minutes: Object.assign({}, x.minutes, { [me.id]: n }) }) : x)));
    if (!c.edit) held = { id: s.id, uid: me.id };
    store.update(Object.assign({ [`sessions/${s.id}/minutes/${me.id}`]: n, [`sessions/${s.id}/joined/${me.id}`]: true }, store.p2p ? { [`sessions/${s.id}/own`]: { start: s.start, end: s.end, len: s.len, day: s.day } } : {})).catch(() => toast('Opslaan lukte niet. Controleer je verbinding.'));
    if (c.edit) { S.confirm(r); toast(`Aangepast van ${old} naar ${mins(n)}`); closeCheckin(); return; }

    // 1. Het gebouw klinkt en gloeit
    S.confirm(r); c.tw.classList.remove('pulse'); void c.tw.offsetWidth; c.tw.classList.add('pulse');
    if (navigator.vibrate) navigator.vibrate([20, 40, 30, 40, 60]);
    c.tw.removeAttribute('role'); c.tw.removeAttribute('tabindex'); c.tw.style.cursor = 'default';
    const rk0 = L.rank(base.all), rk1 = L.rank(after.all);
    const total = h('div', { class: 'tot', id: 'rw-tot' }, num(base.day)), fill = h('i', { style: { width: rk0.pct * 100 + '%' } }), rkName = h('span', {}, rk0.name), rkNext = h('span', {}, rk0.next ? `${num(rk0.at - base.all)} min tot ${rk0.next}` : ''), badges = h('ul', { class: 'badges', style: { '--c': me.light } });
    const isToday = s.day === today;
    $('ci-h').textContent = n ? `${mins(n)} erbij` : 'Eerlijk ingevuld';
    $('checkin').querySelector('.ci-top p').textContent = '';
    $('ci-side').replaceChildren(h('div', { class: 'rw' }, h('div', {}, total, h('p', { class: 'cap' }, isToday ? 'minuten gefocust vandaag' : `minuten gefocust op ${fLong.format(L.dayDate(s.day))}`)), badges,
      h('div', {}, h('div', { class: 'rk' }, h('span', {}, 'Jullie stad: ', rkName), rkNext), h('div', { class: 'prog' }, fill)),
      h('button', { class: 'moon wide', id: 'rw-done', onclick: closeCheckin }, t && t.phase === 'break' ? 'Door naar de pauze' : 'Verder')));
    $('rw-done').focus({ preventScroll: true });
    friendTower(); sizeTower(); friendUpdate();
    await wait(420); if (ci !== c) return;

    // 2. Elke minuut vliegt als lichtje naar je dagtotaal
    const to = total.getBoundingClientRect(), target = { x: to.left + Math.min(to.width / 2, 90), y: to.top + to.height / 2 };
    const pts = c.wins.slice(0, n).map(w => { const q = w.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; });
    let got = 0;
    await new Promise(res => fx.fly(pts, target, me.light, () => {
      if (ci !== c) return; got++; total.textContent = num(base.day + got); S.coin(got, n);
      if (got % 2) { total.classList.remove('bump'); void total.offsetWidth; total.classList.add('bump'); }
    }, res));
    if (ci !== c) return;
    total.textContent = num(after.day);

    // 3. Vuurwerk, groter naarmate er meer lampen branden
    const booms = n ? 1 + Math.round(r * 4) : 0;
    for (let i = 0; i < booms; i++) setTimeout(() => { if (ci === c) { S.rocket(); fx.rocket(innerWidth * (0.12 + Math.random() * 0.76), innerHeight * (0.1 + Math.random() * 0.28), i % 2 ? '#f6eed8' : me.light, S.boom); } }, i * 260);
    await wait(n ? 500 : 100); if (ci !== c) return;

    // 4. Wat heb je hiermee bereikt?
    const aw = [];
    if (n && n === s.len) aw.push('Alle ramen aan, volledige focus');
    if (n && base.st.sessions && n > base.st.bestSession) aw.push(`Je langste focus ooit: ${n} minuten`);
    if (n && base.n > 1 && base.st.best && base.st.best.day !== s.day && after.day > base.st.best.total[me.id] && base.day <= base.st.best.total[me.id]) aw.push(`Nieuw dagrecord: ${after.day} minuten`);
    if (after.st.streak > base.st.streak && after.st.streak > 1) aw.push(`${after.st.streak} dagen op rij`);
    const ms = L.milestone(base.st.total, after.st.total); if (ms) aw.push(`Je bent voorbij de ${num(ms)} minuten in totaal`);
    for (let i = 0; i < Math.min(3, aw.length); i++) { badges.append(h('li', {}, aw[i])); S.badge(i); await wait(380); if (ci !== c) return; }

    // 5. De stad groeit
    if (n) S.fill(0.9);
    if (rk1.i > rk0.i) {
      fill.style.width = '100%'; await wait(1150); if (ci !== c) return;
      S.fanfare(); rkName.textContent = `${rk1.name}!`; $('ci-h').textContent = `Jullie stad is nu een ${rk1.name.toLowerCase()}`; fill.style.transition = 'none'; fill.style.width = '0'; void fill.offsetWidth; fill.style.transition = '';
      for (let i = 0; i < 4; i++) setTimeout(() => fx.burst(innerWidth * (0.2 + i * 0.2), innerHeight * 0.25, i % 2 ? pal.light : me.light, 70, 320), i * 160);
    }
    fill.style.width = rk1.pct * 100 + '%'; rkNext.textContent = rk1.next ? `${num(rk1.at - after.all)} min tot ${rk1.next}` : '';
  }
  function friendTower() {
    const s = sessions.find(x => x.id === ci.s.id) || ci.s;
    if (!s.joined[pal.id] && !(pal.id in s.minutes)) return;
    ci.fw = lampTower(s.len, pal.light, { 'aria-hidden': 'true' }); ci.fw.classList.add('friend'); ci.fl = h('p', {}, pal.name);
    const b = h('div', { class: 'block' }, ci.fw, ci.fl); $('ci-tow')[pal.i ? 'append' : 'prepend'](b);
  }
  async function friendUpdate() {
    const c = ci; if (!c || !c.fw || c.friendDone) return;
    const s = sessions.find(x => x.id === c.s.id); if (!s) return;
    if (!(pal.id in s.minutes)) { c.fl.textContent = `${pal.name} vult nog in`; return; }
    c.friendDone = true; const n = s.minutes[pal.id], w = [...c.fw.children];
    c.fl.textContent = `${pal.name}: ${n}`; S.friend(); c.fw.style.setProperty('--r', (n / s.len).toFixed(3));
    for (let i = 0; i < n; i++) { w[i].classList.add('l'); await wait(18); if (ci !== c) return; }
    const mineN = s.minutes[me.id]; if (mineN !== undefined && c.stage === 'reward') $('checkin').querySelector('.ci-top p').textContent = `Samen ${mins(mineN + n)} in deze sessie`;
  }
  function closeCheckin() {
    const c = ci; ci = null; if (c) clearTimeout(c.timer);
    hide('checkin'); $('checkin').replaceChildren(); document.body.classList.remove('filling');
    if (held) { // het nieuwe gebouw valt in de stad
      const id = held.id; held = null; tick();
      scene.drop(id, () => { S.land(); if (navigator.vibrate) navigator.vibrate(40); });
    } else if (c) scrollTo({ top: c.y, behavior: 'instant' });
    drawAll();
  }

  // Voor als er een keer iets misging: een sessie die niet in de lijst staat alsnog toevoegen
  function addSheet() {
    const n = h('input', { type: 'number', id: 'add-n', min: 1, max: 300, value: 50, inputmode: 'numeric' });
    const loc = ts => { const d = new Date(ts); return `${L.dayKey(ts)}T${L.pad(d.getHours())}:${L.pad(d.getMinutes())}`; };
    const w = h('input', { type: 'datetime-local', id: 'add-w', value: loc(store.now() - 60 * MIN), max: loc(store.now()) });
    sheet('Sessie toevoegen', h('form', { class: 'set', onsubmit: e => {
      e.preventDefault();
      const len = L.clamp(Math.round(+n.value) || 50, 1, 300), at = new Date(w.value).getTime(), start = Math.min(at || Infinity, store.now() - len * MIN), id = newSid(), k = `sessions/${id}/`;
      hide('sheet');
      store.update({ [k + 'start']: start, [k + 'end']: start + len * MIN, [k + 'len']: len, [k + 'day']: L.dayKey(start), [k + 'joined/' + P[0].id]: true, [k + 'joined/' + P[1].id]: true })
        .catch(() => toast('Opslaan lukte niet. Controleer je verbinding.'));
    } }, h('p', { class: 'lead' }, 'Is er een sessie niet bewaard? Voeg hem hier toe. Daarna vullen jullie allebei je gefocuste minuten in.'),
      h('label', {}, 'Hoe lang duurde de sessie? (min)', n), h('label', {}, 'Wanneer begon hij, ongeveer?', w), h('button', { class: 'moon wide' }, 'Voeg toe')));
    n.select();
  }

  /* ── Vandaag, dagen, stad ───────────────────────────────── */
  function meterRows(s, edit) {
    return h('div', { class: 'meters' }, P.map(p => {
      const has = p.id in s.minutes, n = s.minutes[p.id] || 0, own = p === me && edit;
      const txt = has ? `${n} van ${s.len}` : p === me && s.joined[p.id] ? 'Vul in' : s.joined[p.id] ? 'Vult nog in' : own ? 'Vul in' : 'Niet mee';
      return h('div', { class: 'meter', style: { '--k': p.bar } }, h('b', {}, p.name), h('span', { class: 'bar' }, h('i', { style: { width: `${(n / s.len) * 100}%` } })),
        own ? h('button', { class: 'val', 'aria-label': `${txt}, aanpassen`, onclick: () => openCheckin(s, has) }, txt) : h('span', { class: 'val' }, txt));
    }));
  }
  const sessRow = (s, extra) => h('div', { class: 'sess' }, h('div', {}, h('time', {}, `${fTime.format(s.start)}\u2013${fTime.format(s.end)}`), h('span', { class: 'muted' }, `${s.len} min`), extra), meterRows(s, true));
  function drawToday() {
    const list = sessions.filter(s => s.day === today), p = pendingList();
    memo('today', [today, list, p.map(x => x.id), openLayer === 'checkin'], () => {
      $('b-recap').hidden = !days.length;
      $('pending').replaceChildren(...(p.length && openLayer !== 'checkin' ? [h('div', { class: 'todo' }, p.length === 1 ? `Je sessie van ${fTime.format(p[0].start)} wacht nog op je minuten` : `${p.length} sessies wachten nog op je minuten`, h('button', { class: 'btn', onclick: () => openCheckin(p[0]) }, 'Vul in'))] : []));
      $('today').replaceChildren(...(list.length ? list.slice().reverse().map(s => sessRow(s)) : [h('p', { class: 'empty' }, 'Nog geen sessie vandaag. Zodra de eerste klaar is, staat hier jullie eerste gebouw.')]));
    });
  }
  if ($('b-addsess')) $('b-addsess').onclick = () => { if (room) addSheet(); };
  let range = mem.get('range', 7);
  $('range').onclick = e => { const b = e.target.closest('button'); if (!b) return; range = +b.dataset.r; mem.set('range', range); drawDays(); };
  function slots() {
    const by = new Map(days.map(d => [d.day, d])), out = [];
    let n = range || (days.length ? Math.round((L.dayDate(today) - L.dayDate(days[0].day)) / 864e5) + 1 : 7);
    n = Math.max(7, Math.min(n, 400));
    for (let i = n - 1; i >= 0; i--) { const k = L.shiftDay(today, -i); out.push(by.get(k) || { day: k, n: 0, sum: 0, total: {}, sessions: [] }); }
    return out;
  }
  function drawDays() {
    const w = $('chart').clientWidth; if (!w || !today) return;
    [...$('range').children].forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.r === range)));
    memo('days', [range, days, w, today], () => {
      $('legend').replaceChildren(...P.map(p => h('span', { style: { '--k': p.bar } }, h('i'), p.name)));
      drawChart(w);
      const cut = range ? L.shiftDay(today, -(range - 1)) : '', rows = days.filter(d => d.day >= cut).reverse();
      $('table').replaceChildren(rows.length ? h('table', {}, h('thead', {}, h('tr', {}, ['Dag', 'Datum', P[0].name, P[1].name, 'Samen'].map(x => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, rows.map(d => h('tr', { onclick: () => openRecap(d.day) }, h('td', {}, h('button', { class: 'link' }, `Dag ${d.n}`)), h('td', {}, d.day === today ? 'Vandaag' : fShort.format(L.dayDate(d.day))), P.map(p => h('td', {}, num(d.total[p.id]))), h('td', { class: 'sum' }, num(d.sum))))))
        : h('p', { class: 'empty' }, days.length ? 'In deze periode is er niet gestudeerd.' : 'Na jullie eerste sessie verschijnt hier dag 1, met de datum en ieders minuten.'));
    });
  }
  function drawChart(w) {
    const data = slots(), H = 260, T = 24, B = 40, Lf = 44, svgNS = 'http://www.w3.org/2000/svg';
    const el = (n, a, tx) => { const e = document.createElementNS(svgNS, n); for (const k in a) e.setAttribute(k, a[k]); if (tx !== undefined) e.textContent = tx; return e; };
    const band = Math.max((w - Lf - 4) / data.length, data.length > 7 ? 21 : 38), W = Math.max(w, Lf + band * data.length + 4);
    const max = Math.max(60, ...data.flatMap(d => UIDS.map(u => d.total[u] || 0))), step = [15, 30, 60, 120, 180, 240, 300].find(s => max / s <= 4) || 360, top = Math.ceil(max / step) * step;
    const y = v => H - B - (v / top) * (H - B - T), svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Gefocuste minuten per dag. Dezelfde cijfers staan in de tabel eronder.' });
    for (let v = 0; v <= top; v += step) { svg.append(el('line', { x1: Lf, x2: W, y1: y(v) + 0.5, y2: y(v) + 0.5, stroke: v ? '#1f4a55' : '#4a737c', 'stroke-width': 1 }), el('text', { x: Lf - 10, y: y(v) + 4.5, 'text-anchor': 'end' }, num(v))); }
    const bw = Math.min(24, Math.max(4, (band - 8) / 2 - 1)), every = data.length <= 7 ? 1 : Math.ceil(46 / band);
    const best = data.flatMap((d, i) => P.map(p => ({ i, p, v: d.total[p.id] || 0 }))).reduce((a, b) => (b.v > a.v ? b : a), { v: 0 });
    data.forEach((d, i) => {
      const cx = Lf + band * i + band / 2;
      P.forEach((p, k) => {
        const v = d.total[p.id] || 0; if (!v) return;
        const x = k ? cx + 1 : cx - 1 - bw, r = Math.min(4, bw / 2, H - B - y(v)), yy = y(v);
        svg.append(el('path', { fill: p.bar, d: `M${x} ${H - B}V${yy + r}Q${x} ${yy} ${x + r} ${yy}H${x + bw - r}Q${x + bw} ${yy} ${x + bw} ${yy + r}V${H - B}Z` }));
        if (best.v && best.i === i && best.p === p) svg.append(el('text', { class: 'cap', x: x + bw / 2, y: yy - 7, 'text-anchor': 'middle' }, num(v)));
      });
      const dt = L.dayDate(d.day);
      if ((data.length - 1 - i) % every === 0) svg.append(el('text', { x: cx, y: H - B + 18, 'text-anchor': 'middle' }, data.length <= 7 ? fWk.format(dt) : fAxis.format(dt)));
      if (data.length <= 7) svg.append(el('text', { x: cx, y: H - B + 34, 'text-anchor': 'middle' }, d.n ? `dag ${d.n}` : ''));
      const hit = el('rect', { class: 'hit', x: Lf + band * i, y: T - 14, width: band, height: H - T - B + 14, rx: 4 });
      if (d.n) { hit.setAttribute('tabindex', 0); hit.setAttribute('role', 'button'); hit.setAttribute('aria-label', `Dag ${d.n}, ${P.map(p => p.name + ' ' + d.total[p.id]).join(', ')}`); hit.onclick = () => openRecap(d.day); hit.onkeydown = e => { if (e.key === 'Enter') openRecap(d.day); }; }
      const tip = () => { const r = hit.getBoundingClientRect(), tp = $('tip'); tp.replaceChildren(h('b', {}, `${d.n ? `Dag ${d.n}, ` : ''}${fLong.format(dt)}`), ...(d.n ? P.map(p => h('div', { style: { '--k': p.bar } }, h('i'), `${p.name}: ${mins(d.total[p.id])}`)) : ['Niet gestudeerd'])); tp.hidden = false; tp.style.left = L.clamp(r.left + r.width / 2 - tp.offsetWidth / 2, 8, innerWidth - tp.offsetWidth - 8) + 'px'; tp.style.top = Math.max(8, r.top - tp.offsetHeight + 6) + 'px'; };
      hit.onpointerenter = tip; hit.onfocus = tip; hit.onpointerleave = hit.onblur = () => { $('tip').hidden = true; };
      svg.append(hit);
    });
    svg.style.width = W + 'px'; $('chart').replaceChildren(svg); $('chart').scrollLeft = W;
  }
  new ResizeObserver(() => { if (room) drawDays(); }).observe($('chart'));

  function drawCity() {
    memo('city', [days, today], () => {
      const all = days.reduce((a, d) => a + d.sum, 0), rk = L.rank(all), st = P.map(p => L.stats(sessions, days, p.id, today));
      $('rank').replaceChildren(h('div', {}, h('p', { class: 'big' }, 'Jullie stad is nu een'), h('h2', {}, rk.name)),
        h('div', {}, h('p', { class: 'big' }, `${mins(all)} samen gefocust${hm(all) ? `, dat is ${hm(all)}` : ''}`), h('div', { class: 'prog' }, h('i', { style: { width: rk.pct * 100 + '%' } })), h('p', { class: 'muted', style: { 'margin-top': '8px', color: '#d5e6e3' } }, rk.next ? `Nog ${mins(rk.at - all)} tot ${rk.next}` : 'Groter dan dit wordt een stad niet')));
      const row = (l, f) => h('tr', {}, h('th', { scope: 'row' }, l), st.map(s => { const [a, b] = [].concat(f(s)); return h('td', {}, h('b', {}, a), b ? h('small', {}, b) : ''); }));
      $('compare').replaceChildren(h('table', { class: 'cmp' }, h('thead', {}, h('tr', {}, h('th', {}), P.map(p => h('th', { scope: 'col' }, p.name)))), h('tbody', {},
        row('Totaal gefocust', s => [`${num(s.total)} min`, hm(s.total)]), row('Gemiddeld per dag', s => `${num(s.avg)} min`),
        row('Beste dag', s => (s.best && s.best.total ? bestOf(s) : 'Nog geen')), row('Langste focus in één sessie', s => `${s.bestSession} min`),
        row('Deel van de tijd gefocust', s => `${s.pct}%`), row('Dagen op rij', s => String(s.streak)))));
      function bestOf(s) { const p = P[st.indexOf(s)]; return [`${num(s.best.total[p.id])} min`, `dag ${s.best.n}, ${fShort.format(L.dayDate(s.best.day))}`]; }
    });
  }
  function drawAll() { if (!room || !today) return; drawWho(); drawToday(); drawDays(); drawCity(); drawMusic(); }

  /* ── Dagsamenvatting ────────────────────────────────────── */
  let rcDay = null;
  $('b-recap').onclick = () => openRecap((days.find(d => d.day === today) || days[days.length - 1]).day);
  function openRecap(day) { rcDay = day; $('tip').hidden = true; show('recap'); drawRecap(true); S.confirm(0.5); }
  const sentence = d => {
    const [a, b] = d.total[UIDS[1]] > d.total[UIDS[0]] ? [P[1], P[0]] : [P[0], P[1]];
    return `Op dag ${d.n} heeft ${a.name} ${mins(d.total[a.id])} gefocust kunnen studeren en ${b.name} ${mins(d.total[b.id])}.`;
  };
  const paintDay = (cv, d, w, hh, dpr, o) => { cv.width = w * dpr; cv.height = hh * dpr; window.Scene.paint(cv, w, hh, dpr, Object.assign({ pal: window.Scene.skyFor('focus', 0.05), sides: sides(d.day), orb: { p: 0.72, kind: 'moon', top: 0.16 } }, o)); };
  function drawRecap(fresh) {
    const i = days.findIndex(d => d.day === rcDay), d = days[i];
    if (!d) { hide('recap'); return; }
    const p0 = days[i - 1], diff = p0 ? d.sum - p0.sum : 0, len = d.sessions.reduce((a, s) => a + s.len, 0);
    const go = k => () => { S.click(); rcDay = days[i + k].day; drawRecap(true); };
    const cv = h('canvas', { 'aria-hidden': 'true' }), cnt = P.map(p => h('b', {}, num(fresh ? 0 : d.total[p.id])));
    const keep = $('recap').scrollTop;
    $('recap').replaceChildren(h('div', { class: 'sheet wide' }, cv,
      h('div', { class: 'rc-nav' }, h('button', { class: 'icon', 'aria-label': 'Vorige dag', disabled: i === 0, onclick: go(-1) }, icon('left')), h('button', { class: 'icon', 'aria-label': 'Volgende dag', disabled: i === days.length - 1, onclick: go(1) }, icon('right'))),
      h('button', { class: 'icon x', 'aria-label': 'Sluiten', onclick: () => hide('recap') }, icon('close')),
      h('div', { class: 'rc' }, h('div', { class: 'rc-h' }, h('h2', { id: 'rc-h' }, `Dag ${d.n}`), h('p', {}, fLong.format(L.dayDate(d.day)))),
        h('div', { class: 'rc-n on' }, P.map((p, k) => h('div', { style: { '--c': p.light } }, h('h3', {}, h('span', { class: 'lamp' }), p.name), cnt[k], 'minuten gefocust'))),
        h('p', { class: 'lead' }, `${sentence(d)} Dat is samen ${mins(d.sum)} in ${d.sessions.length} ${d.sessions.length === 1 ? 'sessie' : 'sessies'} (${num(len)} minuten op de klok).`, p0 && diff > 0 ? ` ${num(diff)} meer dan op dag ${p0.n}.` : ''),
        h('div', { class: 'rc-edit' }, d.sessions.map(s => sessRow(s, h('button', { class: 'del', onclick: () => removeSheet(s) }, 'Verwijder')))),
        h('button', { class: 'moon wide', onclick: () => poster(d) }, 'Bewaar als afbeelding'))));
    $('recap').scrollTop = fresh ? 0 : keep;
    const w = cv.clientWidth; paintDay(cv, d, w, cv.clientHeight, Math.min(2, devicePixelRatio || 1), { fade: false, water: 40, maxH: cv.clientHeight * 0.6 });
    if (fresh) {
      const t0 = performance.now(), still = window.Scene.still.matches;
      (function up(now) {
        const x = still ? 1 : Math.min(1, (now - t0) / 1100), e = 1 - Math.pow(1 - x, 3);
        P.forEach((p, k) => { cnt[k].textContent = num(Math.round(d.total[p.id] * Math.max(0, e))); });
        if (x < 1 && cnt[0].isConnected) requestAnimationFrame(up);
      })(t0);
    }
  }
  function removeSheet(s) {
    sheet('Sessie verwijderen?', h('p', { class: 'lead' }, `De sessie van ${fTime.format(s.start)} verdwijnt voor jullie allebei, met alle ingevulde minuten.`),
      h('div', { class: 'acts' }, h('button', { class: 'btn danger', onclick: () => {
        recorded.add(s.id + s.end); const u = { [`sessions/${s.id}`]: null };
        if (room.timer && room.timer.last && room.timer.last.sid === s.id) { u['timer/last'] = null; seenEnd = null; }
        if (music0().playing && !music().playing) u.music = music();
        store.update(u); hide('sheet');
      } }, 'Verwijder'), h('button', { class: 'btn', onclick: () => openRecap(s.day) }, 'Toch niet')));
  }
  async function poster(d) {
    try { await Promise.all([document.fonts.load('900 200px "Big Shoulders Display"'), document.fonts.load('600 40px "Hanken Grotesk"')]); } catch (e) { /* valt terug op systeemletter */ }
    const cv = document.createElement('canvas'), W = 1080, H = 1350; paintDay(cv, d, W, H, 1, { fade: false, water: 130, maxH: 470, maxC: 27, orb: { p: 0.8, kind: 'moon', top: 0.06 } });
    const x = cv.getContext('2d'), big = s => `${s}px "Big Shoulders Display", Impact, sans-serif`, txt = s => `600 ${s}px "Hanken Grotesk", sans-serif`;
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#eef5f0'; x.textBaseline = 'alphabetic';
    x.font = '900 ' + big(150); x.fillText(`Dag ${d.n}`, 72, 210); x.font = txt(36); x.fillText(fLong.format(L.dayDate(d.day)), 76, 292);
    P.forEach((p, i) => {
      const X = i ? 580 : 72; x.fillStyle = p.light; x.fillRect(X, 372, 24, 32); x.fillStyle = '#eef5f0'; x.font = '800 ' + big(58); x.fillText(p.name, X + 40, 408, 400);
      x.font = '900 ' + big(210); x.fillText(num(d.total[p.id]), X - 4, 590, 440); x.font = txt(34); x.fillText('minuten gefocust', X, 642);
    });
    x.font = '800 ' + big(40); x.fillText('Stadslicht', 72, H - 44); x.font = txt(30); x.textAlign = 'right'; x.fillText(`Samen ${mins(d.sum)}`, W - 72, H - 46);
    cv.toBlob(async b => {
      const name = `stadslicht-dag-${d.n}.png`, f = new File([b], name, { type: 'image/png' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      const a = h('a', { href: URL.createObjectURL(b), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Afbeelding bewaard');
    }, 'image/png');
  }

  /* ── Kleine vensters ────────────────────────────────────── */
  function sheet(title, ...kids) {
    $('sheet').replaceChildren(h('div', { class: 'sheet' }, h('h2', { id: 'sh-h' }, title), h('button', { class: 'icon x', 'aria-label': 'Sluiten', onclick: () => hide('sheet') }, icon('close')), ...kids));
    show('sheet');
  }
  $('b-invite').onclick = () => {
    if (!store) return;
    const link = `${location.origin === 'null' ? 'file://' : location.origin}${location.pathname}#kamer=${store.code}`;
    const inp = h('input', { type: 'text', id: 'inv', readonly: true, value: link, 'aria-label': 'Uitnodigingslink' });
    sheet(`Nodig ${pal.name} uit`, h('p', { class: 'lead' }, store.live ? `Stuur deze link naar ${pal.name}. Wie hem opent, komt meteen in jullie kamer.${store.p2p ? ' Jullie zien elkaar als jullie de site allebei open hebben.' : ''}` : 'Deze browser kan geen verbinding maken met je vriend, dus alles blijft op dit toestel. Probeer een recente versie van Chrome, Edge, Firefox of Safari.'),
      inp, h('button', { class: 'moon wide', onclick: async () => {
        if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Stadslicht', url: link }); return; } catch (e) { if (e.name === 'AbortError') return; } }
        try { await navigator.clipboard.writeText(link); } catch (e) { inp.select(); document.execCommand('copy'); }
        toast('Link gekopieerd'); S.click();
      } }, 'Kopieer link'), h('p', { class: 'muted' }, `Kamercode: ${store.code}`));
  };
  $('b-settings').onclick = () => {
    if (!store || !t) return;
    const chk = (label, on, fn) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, onchange: e => fn(e.target) }), label);
    const vol = h('input', { type: 'range', min: 0, max: 100, value: mem.get('sfx', 0.8) * 100, oninput: e => { paintRange(e.target); mem.set('sfx', e.target.value / 100); S.setVolume(e.target.value / 100); }, onchange: () => S.start() });
    paintRange(vol);
    sheet('Instellingen', h('div', { class: 'set' },
      chk('Pauze begint vanzelf na een sessie (voor jullie allebei)', t.cfg.autoRest !== false, e => act('auto', c => L.configure(c, { autoRest: e.checked }))),
      chk('Geluiden van de site', !mem.get('muted', false), e => { mem.set('muted', !e.checked); S.setMuted(!e.checked); }),
      h('label', { class: 'slider' }, 'Volume van de geluiden', vol),
      chk('Scherm aan laten tijdens een sessie', mem.get('awake', true), e => mem.set('awake', e.checked)),
      !/Android/i.test(navigator.userAgent) && chk('Melding als een sessie of pauze voorbij is', mem.get('notify', false) && 'Notification' in window && Notification.permission === 'granted', async e => {
        if (!e.checked) { mem.set('notify', false); return; }
        const ok = 'Notification' in window && (await Notification.requestPermission()) === 'granted';
        mem.set('notify', ok); e.checked = ok; if (!ok) toast('Je browser laat geen meldingen toe.');
      })),
      h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: timesSheet }, 'Eigen tijden'),
        h('button', { class: 'btn', onclick: () => { mem.set('uid', ''); location.reload(); } }, 'Wissel van persoon'),
        h('button', { class: 'btn', onclick: () => { mem.set('code', ''); mem.set('uid', ''); location.reload(); } }, 'Verlaat kamer')),
      h('p', { class: 'muted' }, `Je bent ${me.name} in kamer ${store.code}. ` + (store.p2p ? `Je geschiedenis staat in deze browser en in die van ${pal.name}.` : 'Je geschiedenis blijft bewaard zolang je de code kent.')));
  };
  document.querySelectorAll('.over').forEach(o => o.addEventListener('pointerdown', e => { if (e.target === o && (o.id === 'recap' || o.id === 'sheet')) hide(o.id); }));

  paintRange($('d-vol'));
  boot();
})();
