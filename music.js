/* Gedeelde muziek. De kamer bewaart: welk nummer, speelt het, en vanaf welke seconde op welk moment.
   Elk toestel rekent daaruit zelf de juiste plek uit en stuurt zichzelf bij. */
(function () {
  'use strict';
  const L = window.Logic;
  let audio, host, on = {}, vol = 0.6, st = null, track = null, clock = () => Date.now();
  let blocked = false, paused = false, error = '', yt = null, ytReady = false, ytLoad = null, ytId = '', lastCmd = 0, lastSeek = 0, tries = 0, lead = 0.05;

  const wrap = (d, dur) => (dur > 0 ? (d > dur / 2 ? d - dur : d < -dur / 2 ? d + dur : d) : d);
  const isFile = () => track && track.file;

  function init(o) {
    audio = o.audio; host = o.host; on = o; clock = o.now;
    audio.loop = true; audio.volume = vol;
    audio.addEventListener('pause', () => { if (st && st.playing && isFile() && Date.now() - lastCmd > 800 && !audio.ended) { paused = true; on.change(); } });
    audio.addEventListener('playing', () => { blocked = false; on.change(); });
    audio.addEventListener('loadedmetadata', () => apply());
    audio.addEventListener('error', () => { if (isFile()) { error = 'Het muziekbestand is niet gevonden. Staat het mee op GitHub?'; on.change(); } });
    // Niet bij de afspeelknop zelf: die regelt het, en zou anders de muziek voor allebei stoppen
    addEventListener('pointerup', x => { if (blocked && !(x.target.closest && x.target.closest('#d-play'))) { blocked = false; tries = 0; apply(); } });
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.setActionHandler('play', () => rejoin());
        navigator.mediaSession.setActionHandler('pause', () => { paused = true; apply(); on.change(); });
      } catch (e) { /* oudere browser */ }
    }
  }

  function loadYT() {
    if (ytLoad) return ytLoad;
    ytLoad = new Promise((res, rej) => {
      if (location.protocol === 'file:') return rej(new Error('file'));
      window.onYouTubeIframeAPIReady = () => {
        const el = document.createElement('div'); host.replaceChildren(el);
        yt = new window.YT.Player(el, {
          width: '100%', height: '100%',
          playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: () => { ytReady = true; yt.setVolume(vol * 100); res(); apply(); },
            onError: e => {
              error = { 100: 'Deze video bestaat niet meer.', 101: 'De maker laat deze video niet op andere sites afspelen. Kies een ander nummer.', 150: 'De maker laat deze video niet op andere sites afspelen. Kies een ander nummer.' }[e.data] || 'YouTube kan deze video hier niet afspelen.';
              on.change();
            },
            onStateChange: e => {
              if (isFile() || !st) return;
              const own = Date.now() - lastCmd < 1500;
              if (e.data === 1) {
                blocked = false; tries = 0; error = '';
                const d = yt.getVideoData && yt.getVideoData();
                if (d && d.title && d.video_id === ytId) on.title(ytId, d.title);
                if (!st.playing && !own) on.userPlay();
              }
              if (e.data === 2 && st.playing && !own && !blocked) paused = true;
              on.change();
            }
          }
        });
      };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => rej(new Error('net'));
      document.head.append(s);
    });
    ytLoad.catch(e => {
      ytLoad = null;
      error = e.message === 'file' ? 'YouTube werkt pas als de site online staat, niet vanaf een bestand op je computer.' : 'YouTube is niet bereikbaar.';
      on.change();
    });
    return ytLoad;
  }

  function applyFile(now) {
    if (yt && ytReady && [1, 3].includes(yt.getPlayerState())) { lastCmd = Date.now(); yt.pauseVideo(); }
    if (audio.dataset.src !== track.file) { audio.dataset.src = track.file; audio.src = track.file; error = ''; }
    if (!(audio.duration > 0)) { if (st.playing && !paused && audio.paused && !blocked) play(); return; }
    const want = L.musicPos(st, now, audio.duration), diff = wrap(audio.currentTime - want, audio.duration);
    if (!st.playing || paused) {
      if (!audio.paused) { lastCmd = Date.now(); audio.pause(); }
      if (!st.playing && Math.abs(diff) > 0.3) audio.currentTime = want;
      return;
    }
    if (audio.paused) { if (!blocked) { audio.currentTime = want; play(); } return; }
    if (audio.seeking || audio.readyState < 3) return;
    // Grote afwijking: springen. Kleine afwijking: onhoorbaar iets sneller of trager lopen.
    if (Math.abs(diff) > 0.35) {
      if (Date.now() - lastSeek < 1200) return;
      if (Date.now() - lastSeek < 6000) lead = L.clamp(lead - diff, 0, 1.5);
      lastSeek = Date.now(); audio.playbackRate = 1; audio.currentTime = (want + lead) % audio.duration;
    } else if (Math.abs(diff) > 0.05 || (audio.playbackRate !== 1 && Math.abs(diff) > 0.015)) {
      audio.playbackRate = 1 - L.clamp(diff * 0.2, -0.02, 0.02);
    } else if (audio.playbackRate !== 1) audio.playbackRate = 1;
  }
  function play() {
    lastCmd = Date.now();
    const p = audio.play();
    if (p) p.catch(e => { if (e.name === 'NotAllowedError') { blocked = true; on.change(); } });
  }

  function applyYT(now) {
    if (!audio.paused) { lastCmd = Date.now(); audio.pause(); }
    if (!yt || !ytReady) { if (!error) loadYT().catch(() => {}); return; }
    if (ytId !== track.yt) {
      ytId = track.yt; error = ''; tries = 0; lastCmd = Date.now();
      const o = { videoId: ytId, startSeconds: L.musicPos(st, now, 0) };
      if (st.playing && !paused) yt.loadVideoById(o); else yt.cueVideoById(o);
      return;
    }
    const s = yt.getPlayerState(), dur = yt.getDuration() || 0, want = L.musicPos(st, now, dur);
    if (st.playing && !paused) {
      if (s === 1) {
        const live = (yt.getVideoData() || {}).isLive, diff = wrap(yt.getCurrentTime() - want, dur);
        if (!live && Math.abs(diff) > 1.5 && Date.now() - lastSeek > 4000) { lastSeek = Date.now(); lastCmd = Date.now(); yt.seekTo(want + 0.3, true); }
      } else if (s !== 3 && !blocked && !error) {
        lastCmd = Date.now(); if (s === 0) yt.seekTo(want, true); yt.playVideo();
        if (++tries > 4) { blocked = true; on.change(); }
      }
    } else if (s === 1 || s === 3) { lastCmd = Date.now(); yt.pauseVideo(); }
  }

  function apply(state, tr) {
    if (state !== undefined) {
      const was = st && st.playing;
      if (!state || !state.playing || !was || (track && tr && track.id !== tr.id)) paused = state && state.playing && was ? paused : false;
      st = state; track = tr;
    }
    if (!st || !track) return;
    const now = clock();
    if (isFile()) applyFile(now); else applyYT(now);
  }
  const rejoin = () => { paused = false; blocked = false; tries = 0; apply(); on.change(); };

  window.Music = {
    init, apply, rejoin,
    volume(v) { vol = v; if (audio) audio.volume = v; if (yt && ytReady) yt.setVolume(Math.round(v * 100)); },
    duration: () => (isFile() ? audio.duration || 0 : yt && ytReady && track && ytId === track.yt ? yt.getDuration() || 0 : 0),
    info: () => ({ blocked, paused, error, file: !!isFile() }),
    _debug: () => ({ t: audio.currentTime, rate: audio.playbackRate, paused: audio.paused, dur: audio.duration })
  };
})();
